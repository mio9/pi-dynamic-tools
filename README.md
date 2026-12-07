# pi-dynamic-tools

motivation: As you install extensions, your system prompt gets longer with all those extra tools definitions.
But you do not need *all* of them, *all* the time (e.g., openwiki), but they jack up your system prompt anyways.

the fix: don't load them in until you need it

the goal: trim out unused tool definitions for extenisons and tools you do not need to use now, pass them 
to the models only when you need them.