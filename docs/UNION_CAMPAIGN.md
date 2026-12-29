# Union commander matches

The Union won six of twelve scripted Standard games. Six reached the 15-minute limit with both commanders alive after combat. There were no Union losses. The two wins against Legion follow the same pattern as the stock controls. Before changing the line bonus, test a wider range of openings and maps, especially against opponents that can punish the Union for repeating one vehicle.

## How to repeat the opening

Install BAR with Recoil and Full Metal Plate 1.7, then run these commands in a dedicated worktree. Allow disk space for a separate isolated profile per game under `.test-sandbox/`.

```sh
npm run build
node scripts/normal-campaign.mjs --home=union --seed=101
node scripts/normal-campaign.mjs --home=union --away=pelagic --seed=101
node scripts/normal-campaign.mjs --home=armada --seed=101
node scripts/normal-campaign.mjs --home=cortex --seed=101
```

The [driver](../scripts/normal-campaign.mjs) plays each opponent twice, switching map ends. The first Union command covers the original five opponents. The second adds the Pelagic Assembly. Add `--away=dust`, `--away=order`, `--away=armada`, `--away=cortex` or `--away=legion` to isolate a Union matchup. Each JSON line records one game. The team field `firstFiveTanks` lists completion times in game seconds, excluding the scout.

## What these games test

Recoil 2026.09.03 ran BAR test-32317-cc6cdd6 with commander death as the victory condition. Each team began with a single commander on normal resources. For Dust Column, the Order and the Pelagic Assembly, the [controller](../scripts/normal-campaign.lua) selected the opponent's commander before BAR spawned it because the in-game picker only serves human players. NullAI left both teams' orders to the controller.

The controller issued construction orders for extractors, solar generators and one vehicle factory, then ordered the commander to assist that factory. The factory queued one scout followed by the same tank for the rest of the match. The Union used Spin Cycle. The opening leaves the production line uninterrupted while resource stalls, assistance and damage can still change output.

Armies started 4,096 elmos apart. Waves advanced every 90 seconds from 150 seconds and focused the enemy commander when visible. A valid result required both factories to produce units and enemies to deal damage. A game still running at 900 seconds counted as a timeout. The script gives no credit for surviving metal at the deadline.

These games measure a single rush. Neither team retreats, rebuilds its factory, switches counters or chooses a higher tier. The same seed and paired starts help compare the openings but cannot establish player win rates. See the [earlier Standard campaign](NORMAL_FACTION_BALANCE.md#direct-commander-games) for the same plan with other factions.

## Union results

The result is from the Union's perspective. Times are game seconds, and vehicle counts include the scout. In every matchup the Union finished one more tank before the second wave when starting in the east. Four of its six victories came from that end of the map.

| Opponent | Union starts west | Union starts east | Vehicles completed by 240 seconds, Union vs opponent, west / east |
| --- | --- | --- | --- |
| Dust Column | Timeout 900 | Win 691.1 | 9 vs 10 / 10 vs 10 |
| The Order of the Last Toll | Timeout 900 | Timeout 900 | 9 vs 8 / 10 vs 8 |
| Armada | Timeout 900 | Win 596.8 | 9 vs 9 / 10 vs 8 |
| Cortex | Timeout 900 | Timeout 900 | 9 vs 8 / 10 vs 8 |
| Legion | Win 469.7 | Win 419.3 | 9 vs 6 / 10 vs 6 |
| Pelagic Assembly | Win 527.9 | Win 390.1 | 9 vs 8 / 10 vs 8 |

In the two games added when both factions became available, the fifth Spin Cycle finished at 192.2 and 191.5 seconds. The fifth Mudskipper finished at 215.1 seconds both times. The [ground trials](UNION_ARENA.md#pelagic-assembly) also favored Spin Cycles on land. Neither opening used the Assembly’s ability to attack from water.

The first Spin Cycle finished at 111.4–111.9 seconds, and the fifth at 191.0–193.5 seconds. The timing reflects resource supply and commander assistance as well as the production bonus. It cannot isolate how much the bonus saved.

The Dust Column timeout ended with 63 Union vehicles produced for 13,981 metal and 77 Dust vehicles for 14,180 metal. The Armada timeout also yielded 63 Union vehicles against Armada's 62. Comparing the number of units alone can hide very similar spending.

During testing, the experimental Blender's damage changed and the factory display gained a model indicator. Neither touched the vehicles or production rates in this opening. We excluded setup failures and interrupted runs. In particular, the engine shortened the Union's name to 31 bytes in team information and originally spawned an Armada commander. The [faction gadget](../mutators/features/factions/luarules/gadgets/zzz_wr_factions.lua) now recognizes an unambiguous shortened name. Each counted match checked both opening commanders.

## Stock controls

Six games with stock teams used the same seed and plan. The first team starts west, then east. Times are seconds to victory or the time limit.

| Pair | West start | East start |
| --- | --- | --- |
| Armada vs Cortex | Timeout 900 | Armada 777.6 |
| Armada vs Legion | Armada 385.5 | Armada 371.4 |
| Cortex vs Legion | Cortex 358.3 | Cortex 359.3 |

Legion lost all four controls. A sweep against Legion alone provides weak evidence for tuning a new faction. In the Armada matches, Legion completed its fifth tank at 234.2 and 234.7 seconds, roughly 40 seconds after Armada. At 240 seconds both sides send their second wave.
