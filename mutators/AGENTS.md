# Game content

- Read the [unit](../docs/CUSTOM_UNIT_AGENT_GUIDE.md), [faction](../docs/CUSTOM_FACTION_AGENT_GUIDE.md) or [Tier Start](../docs/TIER_START_GUIDE.md) guide before changing that system. Follow the [root safety rules](../AGENTS.md#standing-safety-rules) for IDs, generated files and engine isolation.
- Keep synchronized gameplay deterministic in LuaRules. Read published game state in LuaUI. Separate rules and data with `VFS.Include`, as in the [Last Toll director](last-toll/luarules/gadgets/zzz_lt_director.lua). Check VFS path casing in packaged content.
- For mode packs, align `pack.json` with the [shared registry](../shared/src/gameModes.ts). From the root run `npm test -- server/tests/gameModes server/tests/mutatorService` plus the mode tests. Exercise gameplay with the matching [verification command](../package.json) when BAR is available. Keep all engine writes inside the task worktree's `.test-sandbox/`.
