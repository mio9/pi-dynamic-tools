// One-shot measurement: print system-prompt size, tool active count and
// tool-definition size at the start of the first turn. Prints to stderr.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.on("before_agent_start", (event) => {
    const all = pi.getAllTools();
    const active = pi.getActiveTools();
    const byName = new Map(all.map((t) => [t.name, t]));
    const toolChars = active.reduce((sum, name) => {
      const t = byName.get(name);
      return t ? sum + JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }).length : sum;
    }, 0);
    console.error(
      `PROBE systemPrompt=${event.systemPrompt.length} chars | tools registered=${all.length} | active=${active.length} [${active.join(",")}] | tool-definition chars=${toolChars}`,
    );
  });
}
