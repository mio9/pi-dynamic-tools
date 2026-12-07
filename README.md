# pi-dynamic-tools

> You need that extension, you need their tools, but not in every run and every time

Problem: As you install extensions, your system prompt gets longer with all those extra tools definitions.
But you do not need *all* of them, *all* the time (e.g., openwiki), but they jack up your system prompt anyways.

The fix? don't load them in until you need it

The goal: trim out unused tool definitions for extenisons and tools you do not need to use now, pass them 
to the models only when you need them.

## How it works

The extension registers a `search_tools` tool and keeps only the core builtins
(`read`, `bash`, `powershell`, `edit`, `write`, `grep`, `find`, `ls`) and
`search_tools` active at session start. Every other registered tool (built-in,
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

## Install

```json
{
  "packages": ["./pi-dynamic-tools"]
}
```

or `pi --extension ./extensions/index.ts` for a one-off run.

## Develop

```sh
npm install
npx tsc --noEmit
```
