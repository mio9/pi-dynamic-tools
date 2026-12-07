# pi-dynamic-tools

> You need that extension, you need their tools, but not in every run and every time

Problem: As you install extensions, your system prompt gets longer with all those extra tools definitions.
But you do not need *all* of them, *all* the time (e.g., openwiki), but they jack up your system prompt anyways.

the fix? don't load them in until you need it

the goal: trim out unused tool definitions for extenisons and tools you do not need to use now, pass them 
to the models only when you need them.
## How it works

The extension registers a `search_tools` tool and keeps only the core builtins
(`read`, `bash`, `powershell`, `edit`, `write`, `grep`, `find`, `ls`) and
`search_tools` active at session start. Every other registered tool (built-in,
extension, MCP) is registered but inactive. The model calls `search_tools`
with a query, the extension keyword-matches against tool names and
descriptions, activates matches via `pi.setActiveTools()`, and the model
gets the complete updated loadout on the next request.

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
