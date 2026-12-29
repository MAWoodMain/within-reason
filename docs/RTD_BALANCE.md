# Reverse Tower Defense balance trials

Run `npm run verify:rtd:balance` from the repository root. For one experiment, append `-- route`, `-- campaigns`, `-- matrix`, `-- counters`, `-- tactics` or `-- versus`. The command uses Lua if available, with the server tests’ Python 3 and liblua bridge as a fallback. A standalone Lua installation can also run `lua scripts/rtd-balance.lua` directly. For separate Recoil integration checks, use `npm run verify:rtd`.

The [harness](../scripts/rtd-balance.lua) ran 6,388 battles using the [shipped combat simulation](../mutators/reverse-td/luarules/configs/zzz_rtd_combat.lua) at ten ticks per game second. Each battle is a single assault. The totals include repeated setups and failed attempts. These deterministic fixtures measure the specified strategies. They cannot predict human win rates, planning time or network performance.

## Campaigns

The 132 co-op campaigns started with three lives. A failed attempt costs a life and triggers a move to the next lane. The scripts start in the middle, use a wedge and launch immediately. They repeat a fixed shopping list, skip locked purchases and cycle Armor, Guns and Drives as upgrades unlock. A tower kill adds three credits to each attacker's next budget, capped at 20% of the base allowance. The harness simulates the campaign rules and checks purchases against each budget.

Each cell shows the last round cleared for one, two, three and four attackers in that order. The campaigns finished before the test limit of 30 rounds, after 1,300 assaults.

| Approach | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Auto-fill | 15 / 17 / 17 / 17 | 8 / 12 / 9 / 8 | 3 / 6 / 6 / 6 |
| Tanks only | 5 / 8 / 5 / 5 | 1 / 5 / 3 / 3 | 1 / 3 / 3 / 3 |
| Tanks, shields, artillery and scouts | 15 / 15 / 16 / 15 | 11 / 12 / 12 / 9 | 5 / 9 / 8 / 7 |
| Scouts screening shielded artillery and tanks | 17 / 19 / 18 / 18 | 11 / 14 / 13 / 13 | 3 / 8 / 8 / 8 |
| Switch to drones, EMP and transports at round four | 8 / 14 / 13 / 8 | 5 / 5 / 5 / 5 | 5 / 5 / 5 / 5 |
| Tanks, shields, artillery and scouts with split lanes, line formation and Armor first | 17 / 18 / 19 / 19 | 11 / 13 / 15 / 14 | 5 / 11 / 12 / 13 |

The separate ten-battle `route` check verifies a solo Hard clear with no retries. It uses Armor first, switches between three ground compositions and changes lane, formation and deployment timing. This route was selected by searching for successful plans. It demonstrates feasibility for an informed player.

## Fortresses and tactics

The 2,268 checkpoint battles pair nine shopping lists and three lanes with all difficulties, one through four attackers and rounds 1, 4, 6, 10, 14, 18 and 24. There is no prior bounty in these standalone trials. The output shows breaches per sample, mean core damage as a percentage, mean tower kills, mean battle seconds and mean credits spent per player. Several lists coincide before specialists unlock. None of the 324 round-24 checkpoint assaults succeeded.

The 972 fortress trials use Normal, rounds 4, 6 and 10, one to three attackers and three lanes. Each cell counts successful breaches in 27 assaults with the specified defense.

| Attack | Default | Guns | Flak | Mortars |
| --- | ---: | ---: | ---: | ---: |
| Drones | 6 | 25 | 0 | 27 |
| Tanks, shields, artillery and scouts | 11 | 21 | 26 | 0 |
| Scout screen | 12 | 22 | 26 | 0 |
| Drones, EMP and transports | 8 | 27 | 5 | 27 |

The 972 tactics trials vary one choice at a time at three attackers across all difficulties, lanes and rounds 4, 6 and 10. Splitting armored groups across lanes improved breaches from 12 to 24 of 27. Armor upgrades first yielded 16 breaches, against 9 with Guns first and 11 with Drives first. For the drone, bomber and transport attack, concurrent launch yielded 14 breaches. Waiting two, four or six seconds between groups yielded 10, 7 and 5 respectively. Long delays can leave the bombers and transport exposed after the screen dies.

## Versus

The 866 competitive assaults use the [actual game loop](../mutators/reverse-td/luarules/configs/zzz_rtd_game.lua), including purchases, readiness, rotation, points and victory checks. In an early build, identical plans could score 19 / 17 / 17 / 17 over six Normal rotations because bounties changed between turns. The game now distributes the average bounty at the end of each rotation. All 27 symmetric matches drew with equal budgets at every seat. All nine Endless matches stopped after three consecutive full rotations without a breach.

In nine additional six-rotation Normal matches, one architect placed only mortars and the others retained the default layout. Everyone used ground Auto-fill attacks. The mortar architect won from every starting seat at every player count, scoring 7–5 with two players, 14–6–6 with three and 18–10–10–10 with four. The air counter in the fortress trials illustrates why attackers should adapt when an architect repeatedly builds the same defense.
