// Self-check for the folded-tool rescue in extensions/index.ts.
// Runs the real extension against a fake ExtensionAPI and asserts the
// tool_execution_end handler activates folded tools and nudges the model.
import extension from "../extensions/index.ts";

type Handler = (event: any, ctx: any) => void | Promise<void>;

const handlers = new Map<string, Handler>();
const sent: { content: string }[] = [];
let active: string[] = [];

const pi = {
  registerTool: () => {},
  on: (event: string, handler: Handler) => void handlers.set(event, handler),
  registerCommand: () => {},
  getAllTools: () => [{ name: "read" }, { name: "subagent" }],
  getActiveTools: () => active,
  setActiveTools: (names: string[]) => {
    active = names;
  },
  sendMessage: (message: { content: string }) => void sent.push(message),
};

extension(pi as any);

const rescue = handlers.get("tool_execution_end")!;
const notFound = (toolName: string) => ({
  type: "tool_execution_end",
  toolCallId: "1",
  toolName,
  result: { content: [{ type: "text", text: `Tool ${toolName} not found` }], details: {} },
  isError: true,
});

let failures = 0;
function check(label: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
  if (!ok) failures++;
}

// 1. Folded tool failure: activate the tool and nudge once.
active = ["read"];
await rescue(notFound("subagent"), {});
check("activates folded tool", active.includes("subagent"));
check("nudges the model", sent.length === 1 && sent[0].content.includes("subagent"));

// 2. Already active (an earlier call in the same batch loaded it): no second nudge.
await rescue(notFound("subagent"), {});
check("no duplicate nudge when already active", sent.length === 1);

// 3. Unknown tool (not registered): leave the error alone.
active = ["read"];
await rescue(notFound("nope"), {});
check("unknown tool untouched", active.length === 1 && sent.length === 1);

// 4. Other errors (aborted, executed-and-failed): no rescue.
await rescue({ ...notFound("subagent"), result: { content: [{ type: "text", text: "Operation aborted" }] } }, {});
await rescue({ ...notFound("subagent"), durationMs: 12 }, {});
check("non-not-found errors untouched", active.length === 1 && sent.length === 1);

// 5. Successful call: no rescue.
await rescue({ ...notFound("subagent"), isError: false, durationMs: 5 }, {});
check("successful calls untouched", sent.length === 1);

if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("all checks passed");