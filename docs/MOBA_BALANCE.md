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

## December 2026 playtest

We played fixtures 0–3 three times on Rifted_V2 with Recoil 2026.09.03. The baseline used the original expanded roster and shop. The first revision adjusted sustain, bot vision, sieges and turret targeting. The final pass also changed Juggernaut's attack range and damage, Seismic Slam, Icefall's radius, Storm Prism's price and the recommended builds.

### At 20 minutes

Each round contributed four games and 40 champion observations. The table totals kills, deaths and creep score across all appearances of each champion. Creep score counts last hits credited by the game. The fixed checkpoint avoids giving longer matches more weight.

| Class | Picks per round | Baseline K/D | First revision K/D | Final K/D | Baseline CS | Final CS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Juggernaut | 6 | 19/1 | 16/3 | 19/6 | 823 | 705 |
| Battle Mage | 4 | 2/2 | 1/6 | 0/5 | 487 | 481 |
| Marksman | 8 | 9/20 | 22/17 | 13/18 | 468 | 552 |
| Marshal | 6 | 5/17 | 5/20 | 3/11 | 406 | 575 |
| Reaper | 6 | 7/20 | 10/13 | 5/18 | 377 | 620 |
| Vanguard Support | 6 | 1/18 | 1/28 | 6/17 | 258 | 394 |
| Tempest | 4 | 2/2 | 0/4 | 2/2 | 295 | 349 |

- **Top lane** matched Juggernaut against Marshal twice and Reaper twice. Juggernaut's top-lane picks went from 15 kills and no deaths to 14 and zero after the first pass, then 9 and 3. Opposing top picks went from 0 and 16 to 2 and 10. The mean creep-score gap dropped from 103.25 to 39.25. These totals include fights outside the assigned lane.
- **Sustain** was especially strong with Field Kit on Juggernaut. Class regeneration plus one kit fell from 43 to 30 HP per second. Nano-Siphon now heals for 7% against lane minions and still heals for 14% against champions. Field Kit appeared in 18 final inventories versus six at baseline after adding it to Reaper and Marshal recommendations.
- **Caster purchases** lagged behind. Only three of eight Mage and Tempest picks owned Storm Prism by 20 minutes in each of the first two rounds. All eight had it in the final round after the change from 1,650 to 1,400 gold and Tempest's build adjustment.
- **Limits** include the small number of drafts and the use of programmed builds. Class, lane, opponents and item choices vary together. Bot purchases measure affordability and build timing. Human counterplay, item preference and the remaining Juggernaut advantage need more games. Battle Mage's low kills and Reaper's deaths are worth tracking across more lane combinations before further changes.

### Match results

Each cell gives the winning side, elapsed game time to the nearest second, and kills in blue–red order. Two baseline games reached the original 60-minute test limit. Those games remain unscored. Subsequent rounds allowed 90 minutes. No game awarded victory based on time, kills or remaining structures.

| Fixture | Baseline | First revision | Final |
| --- | --- | --- | --- |
| 0 | Blue 58:40 (41–31) | Blue 32:49 (23–4) | Blue 61:01 (35–43) |
| 1 | Timeout 60:00 (28–30) | Red 39:09 (9–23) | Red 56:20 (32–26) |
| 2 | Red 37:44 (5–33) | Red 30:10 (6–21) | Red 34:30 (17–12) |
| 3 | Timeout 60:00 (45–29) | Blue 42:49 (26–21) | Red 48:08 (24–36) |

All four final fixtures ended through Nexus destruction. Using a common 60-minute cutoff, two of four baseline games, four of four first-revision games and three of four final games finished. The final median was 52:14. Neither the two timeouts nor the difference in cutoffs should be treated as wins for the team ahead in kills.
