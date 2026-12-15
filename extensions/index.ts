import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

// Tools that stay declared to the model at startup. Everything else is
// registered but inactive until search_tools loads it.
const CORE_TOOLS = new Set([
  "read", "bash", "powershell", "edit", "write", "grep", "find", "ls",
]);

const searchToolsParams = Type.Object({
  query: Type.String({ description: "Capability or task to search for" }),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })),
});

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
  pi.on("session_start", () => {
    const all = pi.getAllTools();
    const keep = all
      .map((tool) => tool.name)
      .filter((name) => CORE_TOOLS.has(name) || name === "search_tools");
    pi.setActiveTools(keep);
    // Folded tools' declarations leave the prompt with them, so their
    // capabilities ride on search_tools's description, the one tool always declared.
    const folded = all
      .filter((tool) => !keep.includes(tool.name))
      .map((tool) => tool.name)
    pi.registerTool({
      ...searchToolsDef,
      description: folded
        ? `${searchToolsDef.description}\nFolded tools, load one with search_tools when a task needs it:\n${folded}`
        : searchToolsDef.description,
    });
  });
}
