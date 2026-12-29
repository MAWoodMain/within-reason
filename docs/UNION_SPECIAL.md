# Union specialist trials

Run these from a built workspace with local BAR and Recoil. The [observer](../scripts/verify-union-special.lua) uses Full Metal Plate 1.7 for land and air and Supreme Isthmus v2.1 for water. Each invocation creates an isolated profile inside `.test-sandbox/`. On our shared Linux host, we use a common lock and wait for more than 30 GiB available before each test.

```sh
(
  flock 9 || exit 1
  for water in '' --sea; do
    while [ "$(awk '/MemAvailable/ {print $2}' /proc/meminfo)" -le 31457280 ]; do sleep 5; done
    npm run verify:factions -- --union --special ${water:+"$water"} || exit 1
  done
) 9>/tmp/within-reason-recoil.lock
```

## What the fights measure

Each cell below averages four engagements against the same opponent, two approach distances with each played from both ends. Direction also reverses creation order. Spring handles sight, movement, aiming and target selection. Each squad starts fully built with ample energy. There are no commanders fighting, reinforcements or production bonuses in the test lanes.

The observer rounds to whole units near a target metal budget. Every output row includes actual spending, time and each side’s remaining percentage of starting metal, weighted by health. Crashing aircraft count as lost. The score is the attacking percentage minus the defending percentage, in points. Positive scores favor the attacker. Fights stop three seconds after an elimination or at 55 seconds. Cross-lane damage and fights without contact fail the run.

- Roombas drive through the opposing line. As expendable units, their useful measure is damage inflicted before the last detonation. A mutual wipe scores zero.
- Toasters and Cold Reception close on tanks. The same tank challenge for Armada Bulls measures how the stock heavy chassis handles a numerical disadvantage. Industrial Blenders face T3 assault units at 320 and 1,250 range. Both sides get a fight order on hold position, then repeat the test with maneuver enabled. These frontal orders leave out kiting and combined arms.
- Four Air Fryers or four Armada Brawlers attack stationary tanks. In the guarded test, one advanced flak tower replaces most of the defending metal. Both gunships face the same force. There are no fighters.
- Dishwasher squadrons approach rival destroyers bow first without external spotting. These trials isolate surface fighting and exclude anti-submarine work.

| Opponent | Tank | Heavy | Flak tower | Destroyer |
| --- | --- | --- | --- | --- |
| Armada | armstump | armraz | armflak | armroy |
| Cortex | corraid | cordemon | corflak | corroy |
| Legion | leggat | legkeres | legflak | legnavydestro |
| Order | Pilgrim | Sexton | Choir | Abbot |
| Dust Column | Scorpion | Iron Caravan | Hailstorm | Dredger |

## December 2026 results

Recoil 2026.09.03 and BAR test-32317-cc6cdd6. Each row represents 20 fights. Whole-unit rounding changes the budget ratio by up to 10.7%, most in the guarded air trials. The air controls use identical spending to the Air Fryers. The observer prints the actual amounts alongside each result.

### Surface engagements

| Attacker | Armada | Cortex | Legion | Order | Dust Column |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dishwasher | 0.0 | −13.9 | −8.0 | +37.5 | +5.8 |

At 420 and 870 range the Dishwashers won six battles, lost ten and traded down to zero on both sides in all four Armada fights. The mean margin was +4.3 points. Four Dishwashers cost 3,520 metal against 3,840 for four Cortex destroyers, 3,500 for four Legion ships and 3,375 for five Abbots. Dust faced three Dishwashers against four Dredgers. The Order result merits a mixed-fleet check before changing a weapon that otherwise traded near parity.

### Ground and air

The initial Cold Reception, with 5,100 health and 255 damage every 1.2 seconds, lost all 20 frontal fights against massed T1 tanks by an average of 62.5 points. The smaller Blender squads at 660 damage per hit averaged +2.9 points against heavy units, with a range from +58.6 against Armada to −44.2 against Dust. The [larger formations](UNION_ARENA.md) also informed the changes to both machines.

| Attacker | Armada | Cortex | Legion | Order | Dust Column |
| --- | ---: | ---: | ---: | ---: | ---: |
| Roomba of Doom | −28.1 | −36.3 | −44.9 | −46.6 | −17.5 |
| The Toaster | +40.6 | +39.7 | −23.0 | +29.9 | +39.2 |
| Cold Reception | +25.1 | +4.7 | −36.4 | −10.0 | +17.3 |
| Bull control | +2.0 | −11.6 | −0.1 | −10.5 | +10.8 |
| Industrial Blender, hold | +55.0 | −22.8 | +20.9 | −21.4 | −50.3 |
| Industrial Blender, maneuver | +52.6 | +48.7 | +35.7 | +50.3 | +47.0 |
| Air Fryer, open | +98.9 | +99.1 | +81.3 | +100.0 | +100.0 |
| Brawler control, open | +98.7 | +98.6 | +73.0 | +99.7 | +99.9 |
| Air Fryer, guarded | −63.3 | −62.1 | −72.6 | −33.9 | −53.3 |
| Brawler control, guarded | −76.3 | −73.7 | −82.4 | −72.2 | −57.1 |

This 200-fight pass used 6,100 health and a 300-damage coolant bolt every 1.1 seconds for Cold Reception. It won 12 of 20 fights and averaged +0.1 against the same tank groups that gave the stock Bull −1.9. The observer also saw the target's maximum speed fall to 70% under the frost effect.

At 590 damage per hit, four to six Blenders averaged −3.7 points on hold position and +46.9 on maneuver. The latter squads wiped out the opposition in 19 fights. Three hold fights and one maneuver fight reached the time limit with survivors on both sides, all against Legion. This difference makes movement orders crucial when assessing a melee weapon. Consult the [arena record](UNION_ARENA.md) for subsequent tuning.

Roombas spent themselves to remove an average of 65.3% of the enemy force. Toasters won 16 of 20 battles, losing all four to Legion. The engine recorded contact detonations, melee damage and hits from both flame weapons. The Air Fryer swept the unguarded tanks but won just once in 20 fights with a flak tower present. The Brawler won all 20 open fights and lost all 20 guarded fights.

These 220 specialist trials include 60 stock control engagements. A separate 160-fight baseline provided the early comparisons above. That baseline completed the engine checks but the wrapper reported a sound warning with audio disabled. The later pass checked the bundled clip and passed. The specialist script leaves the random seed to the engine, so individual results can vary. These samples measure frontal combat on two maps and cannot predict human win rates.
