# pi-dynamic-tools

> You need that extension, you need their tools, but not in every run and every time

Problem: pi let you build your own harness that suits you, but you are capable, you install extensions to help, your system prompt gets huge with all those extra tools definitions.
But you do not need *all* of them, *all* the time (e.g., openwiki), but they jack up your system prompt anyways.

... and, a "hello" now costs 32k tokens of context. Wasted input size, wasted prefill and prefix if you're doing local LLM.

The fix? don't load them in until you need it

The goal: trim out unused tool definitions for extensions and tools you do not need to use now, pass them 
to the models only when you (and your model) need them.

## Install

```sh
pi install npm:pi-dynamic-tools
```

That installs the extension from npm into your global pi settings
(`~/.pi/agent/settings.json`), available in every project.

Verify with `pi list`; remove with `pi remove <source>`; update with
`pi update --extensions`.

For local installation (and hack on a checkout instead), clone it and install the path locally:

```sh
git clone https://github.com/mio9/pi-dynamic-tools.git
pi install /absolute/path/to/pi-dynamic-tools
```

A local path is used in place (no copy), so keep the checkout — moving or
deleting it removes the extension.

## How it works

The extension registers a `search_tools` tool and keeps only the core builtins
(`read`, `bash`, `powershell`, `edit`, `write`, `grep`, `find`, `ls`),
`search_tools`, and the billion-context tools (`compress`, `decompress`,
`search_context`, …) active at session start. Excluded extensions are never
folded (mirrors `EXCLUDED_EXTENSIONS` in code, each entry with its reason):

- **billion-context** — runs the session's own context management; folding it
  interferes with context management and degrades model output (potentially
  breaking outputs).

Every other registered tool (built-in,
extension, MCP) is registered but inactive. The model calls `search_tools`
with a query, the extension keyword-matches against tool names and
descriptions, activates matches via `pi.setActiveTools()`, and the model
gets the complete updated loadout on the next request.

> [!NOTE]
> Rules and skills are out of scope: pi already handles skills dynamically
> (name + description advertised, full SKILL.md read on demand), and rule files
> ( project instructions, AGENTS.md) are not dynamically loaded by this extension —
> they remain in the prompt as pi rules; Rules are rules with a reason. Only tools are dynamically loaded here.

Benefits: the prompt and per-turn re-send stop paying for tool definitions you
never use — e.g. a code-review run skips a large MCP surface (one connection
can expose dozens of tools, each with a enormous description and schema), a
docs-only task skips an openwiki tools set, and sessions without subagent or
delegation features skip their whole tool family. Every turn re-pays the full
definition of every active tool, so each trimmed definition is saved on every
request.

## Configuration

Run `/dynamic-tools` in the TUI to open the config UI. It lets you whitelist
tools so they are never folded — whitelisted tools stay active at session start
alongside the core builtins:

- **Whitelist a tool by name** — type a tool name; it is validated against the
  registered tools before being added.
- **Whitelist all tools from an extension** — pick an extension (grouped by its
  package source); every tool it registers stays unfolded.
- **Remove a whitelist entry**.

The whitelist is stored in `~/.pi/agent/pi-dynamic-tools.json` as
`{ "tools": [...], "extensions": [...] }` and applies across all projects.
Whitelisting a tool takes effect immediately (it is added to the active set);
the folded-tool list in `search_tools`'s description is refreshed on change and
re-folded at each session start.

## Proof

Measured on this machine (first turn, session start) with an instrumented
probe (`scripts/measure.ts`), an empty prompt, fresh session:

| |Baseline|+extension|
|---|---|---|
|Active tools|39|17|
|Tool definitions sent|49,413 chars|20,265 chars|
|System prompt|22,407 chars|18,584 chars|

That is **56% fewer active tools**, **59% fewer tool-definition characters**
and **17% smaller system prompt**. ~4 chars per token, so that is roughly
~7,000 fewer tokens of tool definitions per turn (roughly 1,000 tokens of
system prompt) — saved on every request.

Reproduce:

```sh
pi --mode json -p "Reply with exactly OK" -e ./scripts/measure.ts 2>&1 | grep PROBE
pi --mode json -p "Reply with exactly OK" -e ./scripts/measure.ts -e ./extensions/index.ts 2>&1 | grep PROBE
```

Caveats — numbers vary with your installed extensions and tools; extra 8
tools (web_search and family, subagent, contact_supervisor, bg_wait) remain
active at first turn because other extensions (pi-web-access, pi-subagents)
activate their own tools at session start; measurements are chars, not
tokens, taken on the first turn of a fresh session. Activation is
load-once per session: tools stay active after first search. Benefits most 
on pi packages that add huge tool definitions. The table above predates the
billion-context default: with billion-context installed, its context tools
(compress, decompress, search_context, …) also stay active, so the folded
tool count is a few higher.


## Develop

```sh
npm install
npx tsc --noEmit
```