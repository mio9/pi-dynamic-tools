import { getAgentDir, type ExtensionAPI, type ToolDefinition, type ToolInfo } from "@earendil-works/pi-coding-agent";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Type } from "typebox";

// Tools that stay declared to the model at startup. Everything else is
// registered but inactive until search_tools loads it.
const CORE_TOOLS = new Set([
  "read", "bash", "powershell", "edit", "write", "grep", "find", "ls",
]);

// Extensions whose tools are never folded, and why.
const EXCLUDED_EXTENSIONS: { source: string; reason: string }[] = [
  {
    source: "billion-context",
    reason:
      "Runs the session's own context management; folding it interferes with context management and degrades model output (potentially breaking outputs).",
  },
];

const searchToolsParams = Type.Object({
  query: Type.String({ description: "Capability or task to search for" }),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })),
});

// Whitelist of tools (or whole extensions) that are never folded.
interface FoldConfig {
  tools: string[];
  extensions: string[];
}

function configPath(): string {
  return join(getAgentDir(), "pi-dynamic-tools.json");
}

function loadConfig(): FoldConfig {
  try {
    const parsed = JSON.parse(readFileSync(configPath(), "utf8"));
    return {
      tools: Array.isArray(parsed.tools) ? parsed.tools.filter((x: unknown): x is string => typeof x === "string") : [],
      extensions: Array.isArray(parsed.extensions) ? parsed.extensions.filter((x: unknown): x is string => typeof x === "string") : [],
    };
  } catch {
    return { tools: [], extensions: [] };
  }
}

function saveConfig(config: FoldConfig): void {
  const path = configPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
}

export default function (pi: ExtensionAPI) {
  const searchToolsDef: ToolDefinition<
    typeof searchToolsParams,
    { matches: string[]; added: string[] }
  > = {
    name: "search_tools",
    label: "Search Tools",
    description:
      "Search for and enable tools relevant to a task. Matches tool names and descriptions; matched tools become active for the next request.",
    promptSnippet: "Search for additional tools when the active tools cannot perform the task",
    promptGuidelines: [
      "Use search_tools when a task requires a capability that is not currently available.",
    ],
    parameters: searchToolsParams,
    async execute(_toolCallId, params) {
      const terms = params.query.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 0);
      const matches = pi
        .getAllTools()
        .filter((tool) => tool.name !== "search_tools")
        .map((tool) => ({
          tool,
          score: terms.reduce(
            (score, term) =>
              score + (`${tool.name} ${tool.description}`.toLowerCase().includes(term) ? 1 : 0),
            0,
          ),
        }))
        .filter((match) => match.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, params.limit ?? 3)
        .map((match) => match.tool.name);

      if (matches.length === 0) {
        return {
          content: [{ type: "text", text: `No tools found for: ${params.query}` }],
          details: { matches: [] as string[], added: [] as string[] },
        };
      }

      const active = pi.getActiveTools();
      const added = matches.filter((name) => !active.includes(name));
      if (added.length > 0) {
        pi.setActiveTools([...new Set([...active, ...added])]);
      }

      return {
        content: [
          {
            type: "text",
            text:
              added.length > 0
                ? `Loaded tools: ${added.join(", ")}`
                : `Matching tools already active: ${matches.join(", ")}`,
          },
        ],
        details: { matches, added },
      };
    },
  };
  pi.registerTool(searchToolsDef);

  // Recompute the fold from the whitelist. fullFold=true (session start) replaces
  // the active set; false (config change) only adds whitelisted tools, never
  // yanking tools the model already loaded via search_tools.
  // Excluded-extension tools stay declared by default; match any source form
  // (npm: string, file path, baseDir).
  function isExcludedExtensionTool(tool: ToolInfo): boolean {
    const { path, source, baseDir } = tool.sourceInfo;
    return EXCLUDED_EXTENSIONS.some(
      (excluded) => [path, source, baseDir].some((value) => value?.includes(excluded.source) ?? false),
    );
  }
  function applyFolding(fullFold: boolean): void {
    const config = loadConfig();
    const all = pi.getAllTools();
    const isWhitelisted = (tool: ToolInfo) =>
      config.tools.includes(tool.name) ||
      config.extensions.includes(tool.sourceInfo.source) ||
      isExcludedExtensionTool(tool);
    const keep = all
      .filter((tool) => CORE_TOOLS.has(tool.name) || tool.name === "search_tools" || isWhitelisted(tool))
      .map((tool) => tool.name);
    if (fullFold) {
      pi.setActiveTools(keep);
    } else {
      const toAdd = all.filter(isWhitelisted).map((tool) => tool.name);
      pi.setActiveTools([...new Set([...pi.getActiveTools(), ...toAdd])]);
    }
    // Folded tools' declarations leave the prompt with them, so their names ride
    // on search_tools's description, the one tool always declared.
    const folded = all.filter((tool) => !keep.includes(tool.name)).map((tool) => tool.name);
    pi.registerTool({
      ...searchToolsDef,
      description:
        folded.length > 0
          ? `${searchToolsDef.description}\nFolded tools, load one with search_tools when a task needs it:\n${folded.join(", ")}`
          : searchToolsDef.description,
    });
  }

  pi.on("session_start", () => applyFolding(true));

  // A model-issued call to a folded tool fails in the agent loop before the tool
  // runs: "Tool <name> not found", isError, no durationMs. Detect it, activate
  // the tool, and steer the model to re-issue the same call.
  pi.on("tool_execution_end", (event) => {
    if (!event.isError || event.durationMs !== undefined) return;
    const parts = (event.result?.content ?? []) as { type?: string; text?: string }[];
    const text = parts.filter((part) => part.type === "text").map((part) => part.text ?? "").join(" ");
    if (!/^Tool .+ not found$/.test(text)) return;
    const name = event.toolName;
    // Only rescue tools that exist but were folded; truly unknown names stay an error.
    if (!pi.getAllTools().some((tool) => tool.name === name)) return;
    const active = pi.getActiveTools();
    // Already active (an earlier call in this batch loaded it): the first failure nudged.
    if (active.includes(name)) return;
    pi.setActiveTools([...active, name]);
    // Activation can be refused (hidden, not activatable); only nudge on success.
    if (!pi.getActiveTools().includes(name)) return;
    pi.sendMessage(
      {
        customType: "pi-dynamic-tools",
        content: `Tool "${name}" was folded and not declared, so the call failed. It is now active. Re-issue the same tool call with the same arguments.`,
        display: true,
      },
      { triggerTurn: true },
    );
  });

  pi.registerCommand("dynamic-tools", {
    description: "Whitelist tools or extensions so they are never folded",
    async handler(_args, ctx) {
      if (!ctx.hasUI) {
        ctx.ui.notify("dynamic-tools needs an interactive UI", "warning");
        return;
      }
      const config = loadConfig();
      for (;;) {
        const action = await ctx.ui.select("Fold config", [
          "Whitelist a tool by name",
          "Whitelist all tools from an extension",
          "Remove a whitelist entry",
          "Done",
        ]);
        if (!action || action === "Done") break;
        if (action === "Whitelist a tool by name") {
          const name = (await ctx.ui.input("Tool name to whitelist:"))?.trim();
          if (!name) continue;
          if (!pi.getAllTools().some((tool) => tool.name === name)) {
            ctx.ui.notify(`No tool named "${name}"`, "warning");
            continue;
          }
          if (!config.tools.includes(name)) config.tools.push(name);
          saveConfig(config);
          applyFolding(false);
        } else if (action === "Whitelist all tools from an extension") {
          const sources = [...new Set(pi.getAllTools().map((tool) => tool.sourceInfo.source))];
          const source = await ctx.ui.select("Extension to whitelist:", sources);
          if (source && !config.extensions.includes(source)) {
            config.extensions.push(source);
            saveConfig(config);
            applyFolding(false);
          }
        } else if (action === "Remove a whitelist entry") {
          const entries = [
            ...config.tools.map((name) => `tool: ${name}`),
            ...config.extensions.map((source) => `extension: ${source}`),
          ];
          if (entries.length === 0) {
            ctx.ui.notify("Whitelist is empty", "info");
            continue;
          }
          const pick = await ctx.ui.select("Remove which entry?", entries);
          if (!pick) continue;
          if (pick.startsWith("tool: ")) config.tools = config.tools.filter((name) => name !== pick.slice("tool: ".length));
          else if (pick.startsWith("extension: ")) config.extensions = config.extensions.filter((source) => source !== pick.slice("extension: ".length));
          saveConfig(config);
          applyFolding(false);
        }
      }
    },
  });
}