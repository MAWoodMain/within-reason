# MOBA 5v5 bot matches

## Run a match

Install BAR with Rifted_V2, then run `npm run build`. Pick a fixture below. Run one match at a time so each engine has enough memory.

```bash
npm run verify:moba -- --match 0
npm run verify:moba -- --match 1
```

Each run creates an isolated directory in `.test-sandbox/moba/` and starts a spectator and ten synced MOBA bots. The two hidden lane teams run the structures and waves. A test-only archive fixes the champion picks. Bots handle movement, shopping, farming and combat with the normal match rules. Game speed is accelerated without skipping simulation frames. Each team lists top, jungle, mid, bot and support in order.

| Index | Blue | Red |
| --- | --- | --- |
| 0 | Juggernaut, Reaper, Mage, Marksman, Support | Marshal, Juggernaut, Tempest, Marksman, Support |
| 2 | Reaper, Marshal, Tempest, Marksman, Support | Juggernaut, Reaper, Mage, Marksman, Marshal |
| 4 | Marshal, Reaper, Mage, Tempest, Support | Juggernaut, Marshal, Tempest, Marksman, Support |
| 6 | Juggernaut, Marshal, Mage, Marksman, Support | Reaper, Juggernaut, Tempest, Marksman, Marshal |

Add one to the index to swap sides. For example, 3 reverses 2. The index fixes the lineup and role assignments. Individual matches can still play out differently.

## Read the results

The runner verifies the ten selected champions and requires a destroyed Nexus. A timeout at 90 simulated minutes fails verification and has no winner. The local `match.log` contains these space-separated records after the `RIFT5` marker. Divide frames by 30 for game seconds. Teams 0–4 play blue and 5–9 play red.

| Record | Fields |
| --- | --- |
| stats | Frame, team, class, level, kills, deaths, assists, creep score, damage to opposing player teams, structure damage, other damage, estimated Q/W/R cast counts, unspent gold, comma-separated inventory |
| gear | Frame, team, inventory after a change |
| fall | Frame, losing side, structure type |
| position | Frame, team, unit type, X, Z, current HP |
| winner | Frame, victorious side (0 blue or 1 red) |
| timeout | Frame reached without a winner |

The observer samples cooldowns and equipment once per game second. Checkpoints are at frame 90, each full minute and the final Nexus hit. Damage includes overkill and is useful for comparisons across similar roles. Use `npm run verify:moba` without the match option to test individual spell effects and all ten levels.
