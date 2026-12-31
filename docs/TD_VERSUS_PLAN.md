# Tower Defense Versus implementation plan

**Historical plan.** Versus has shipped. The four-lane proposal below was superseded by one lane per defender for 2–16 players. See [current rules and sabotage](../README.md#tower-defense-versus) and the [TD catalog](../shared/src/tdCatalog.ts) for live settings.

**Goal** — Two to four players each defend their own lane against identical base waves. Each player has their own lives and metal. At zero lives they are eliminated and can watch the rest of the match. The last player standing wins.

Keep Versus inside the existing TD pack. Existing rooms and replays default to co-op. The following defaults are proposals for the first release.

- Use one fixed arena with four identical lanes. Activate one lane per participant. Spectators consume no lanes.
- Use endless waves and a shared timed preparation phase. Disable manual sends, early-send bonuses and mid-match prep changes. Clearing early gives more building time while the remaining lanes finish.
- Resolve all leaks in the same simulation frame before checking for a winner. During a wave, allow one second for the last defender to fall and tie for first with the players eliminated on the preceding elimination frame. Earlier eliminations on the same frame also share placement.
- A disconnected player's towers continue defending. Reconnecting restores the same lane and balance. No late entries or lane reassignment. Explicit resignation counts as elimination.

## 1. Prove four lanes fit and play fairly

Start with a headless prototype on Full Metal Plate 1.7. In `zzz_td_layouts.lua` and `zzz_td_arena.lua`, translate one lane template into four quadrants, preserving path length, turns, terrain, build tiles and spawn-to-exit distance. Mark boundaries and assign each build tile a lane ID. Validate the entire snapped tower footprint. Keep unused quadrants inactive.

Measure travel time for every supported movement class and test the largest tower footprints, longest ranges and splash effects. Use native movement and check mirrored spawns on the same navigation tick. Compare leak times across quadrants with identical defenses. If the map cannot accommodate equivalent lanes with useful build space, choose a larger map before locking the lobby layout. Start with tested built-in content and enable additional packs after they pass these checks.

## 2. Add room selection and stable ownership

- Add `td_variant=coop|versus` in `shared/src/tdCatalog.ts`. Expose it in `CreateRoom.ts`, `ModOptionsPanel.ts` and lobby summaries. Update the TD option allowlist in `web/src/customLobbyLogic.ts`. Explain the lives, starting metal and win condition before launch.
- In `server/src/rooms/roomManager.ts`, validate room edits, seat changes and launch. Require 2–4 active humans at launch, with no bots or handicaps. Enforce the layout, map, endless preset and timed prep server-side. Reject incompatible settings and prevent switching variants from silently removing players.
- Co-op currently assigns everyone to team 0. For Versus, create one engine team per player on defender ally team 0 and retain the hostile NullAI creep team on ally team 1. Generate the team-to-lane mapping from occupied slots in stable order at launch. Overwrite client-supplied mapping options. Validate the mapping in synced Lua and fail clearly if invalid.
- Prove that empty teams survive startup, a departing host does not stop creep spawning and eliminated players can keep watching. Retain the TD never-end engine setting until the TD rules declare the result.

## 3. Isolate money, controls and combat

In `zzz_td_core.lua`, store each lane's team, lives, metal, cooldowns, owned units, statistics and elimination frame under `GG.TD`. Keep the catalog, difficulty, wave number and clock global. Preserve the existing co-op path.

- Use a synced metal balance per lane so allied resource sharing cannot change purchasing power. Initialize once. Charge builds and upgrades only on success. Route refunds, bounties and clear bonuses to the owning lane exactly once. Block transfers and stock commands that bypass TD rules.
- Resolve the sender's team from engine player information on every Lua message. Reject spectators, eliminated players and actions against another lane's tiles or units. Apply the same checks to abilities in `zzz_td_abilities.lua`, including cooldowns and area effects.
- Tag towers, creeps and spawned children with their lane. Filter weapon targets before firing and guard damage, splash, paralysis, stealth detection, XP and kill credit separately. Test projectiles still airborne after a tower is sold or its owner is eliminated. Distance between lanes alone cannot guarantee isolation.

## 4. Synchronize waves and resolve eliminations

In `zzz_td_waves.lua`, replace round-robin distribution for Versus only. Generate one complete wave schedule, including random choices, stats, rewards and spawn offsets. Copy it to every active lane using the same start frame. Keep future wave choices independent of kill order and survivor count. For example, a 30-creep wave with four players schedules 120 creeps. After one elimination, the next 30-creep wave schedules 90.

1. Deduct each leak's lives cost from its lane only, clamping at zero. Immediately block further actions at zero.
2. At frame end, mark all newly eliminated lanes together. Cancel their queues and remove remaining units without generating kills, children, leaks or refunds. Keep their final statistics available.
3. With one survivor and creeps still active or queued, wait up to 30 simulation frames before declaring the winner. End the wait early if the wave clears. Preserve the actual elimination frames and defer final placements until the result is known. With none, record a draw among the final tied players. Otherwise start the next prep period once all active queues and creeps are empty. Pay one clear bonus per surviving lane.
4. Publish standings before the existing delayed engine game-over call. Engine victory identifies an ally team, so use the recorded lane winner for individual results. Verify draw handling and prevent the co-op zero-lives defeat rule from overriding Versus results.

## 5. Optional sabotage (default off)

Add a host-controlled **Allow sabotage** toggle to Versus room creation and lobby settings. Show everyone the setting before launch and lock it at match start. Use `td_sabotage=0` by default. Only an explicit `1` in Versus enables it. Missing settings, older rooms and co-op games keep it off. Hide send controls and reject send commands when disabled.

With sabotage enabled, players can spend their own tower metal to send extra creeps down one opponent’s lane. For example, spending 60 of 200 metal on a raid leaves 140 for building and upgrades. Prices are illustrative pending playtests.

### Proposed first-release rules

- During timed prep, choose a surviving opponent and one creep group from a short list. Show its composition, cost, arrival wave and remaining metal before purchase. Offer only groups compatible with the active creep pack, enabled domains and available defenses.
- Allow one purchase per sender per prep period. Accept at most two groups per target per wave to limit pile-ons. Show remaining slots and notify the defender of incoming groups. Playtest these limits at 2, 3 and 4 players.
- In synced Lua, validate the setting, phase, sender, target, group, limits and balance together. Resolve prices from the synced catalog. Debit the same balance used for towers exactly once when queuing a valid order. Reject self-targets, spectators, eliminated players and excess orders without charge. Cancel and refund unspawned orders if the target resigns before wave start.
- Spawn purchased groups at the target’s normal entrance just after the first scheduled spawn. Keep their queue separate from the base wave so they never replace, delay or reroll normal creeps. Count them toward lane clearance. Tag them and their children with target lane and sender for cleanup and reporting. Committed sends persist if the sender falls while the target is still active and the match continues.
- Apply normal leak damage to the target only. Award no sabotage bounty, extra clear bonus or sender payout. The sender gains pressure at the cost of weaker defenses. Track costs, sends and leaks separately to tune prices.

## 6. Show and record the result

Update `gui_td_builder.lua` and `gui_td_hud.lua` to focus the local lane at start, show its balance, lives, cooldowns and build bounds, and display a compact standings list with names, lives and elimination status. Show one wave preview and timer. On elimination, disable controls and offer camera jumps to surviving lanes. Show final placements, waves survived and the winner or tie.

Extend the shared reporting types, TD telemetry and `server/src/orchestrator/matchReportingSession.ts` with optional variant, lane results, elimination frames and winner identity. Keep older archives readable and separate Versus statistics from co-op balance summaries.

## Release checks

| Check | Passing result |
| --- | --- |
| Lobby and launch tests | 2, 3 and 4 players launch with unique lanes. Reject 1 or 5 active players. Spectators, seat gaps and reconnects preserve assignments. |
| Isolated Recoil tests | Compare actual spawn frames, types, HP, speed and rewards across lanes. Identical builds produce equal outcomes. One undefended lane loses lives independently. |
| Adversarial controls | Cross-lane build, sell, upgrade, targeting, splash, abilities, transfers and spectator commands have no effect. Verify exact balances after each transaction. |
| Sabotage off | New Versus rooms default to off. Missing options and co-op keep it disabled. Forged send commands cannot spend metal or spawn units. |
| Sabotage on | Verify shared spending with tower purchases, simultaneous orders at the target cap, invalid targets, insufficient funds, refunds, no bonus income and identical base schedules. Confirm only the selected lane receives extra units and leak damage. |
| Endgame tests | Cover mid-wave elimination, queued spawns, simultaneous final leaks, resignation and disconnect. Confirm one result in HUD and archive and no stalled wave. |
| Four-player playtest | Run a busy late wave with four real clients, check responsiveness and simulation speed, and compare replay results. Verify lane readability, camera controls and elimination flow. |
| Regression | Run npm run build, npm run typecheck, npm test and the existing npm run verify:td suite. Extend [Versus scenarios](../scripts/verify/td/versus.mjs). Keep all engine writes inside .test-sandbox/. |

Ship the lobby selector once the four-player checks pass. Additional layouts, larger matches and alternate victory rules can follow independently.
