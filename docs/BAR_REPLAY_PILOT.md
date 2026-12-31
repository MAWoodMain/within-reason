# Public BAR replay pilot · 31 December 2026

**Use completed build sequences to design Standard test opponents.** The first six minutes of ten ranked duels supplied 20 openings from 15 distinct players. Only one opening came from the top decile. Collect more independent high-skill players before setting competitive timing targets.

## What we recovered

| Milestone | Earliest | Median | Latest |
| --- | ---: | ---: | ---: |
| Third metal extractor | 0:23 | 0:31 | 2:26 |
| First factory | 0:53 | 1:07 | 1:19 |
| First armed mobile unit from a factory, including scouts | 1:01 | 1:26 | 2:10 |
| First damage dealt to the opponent, including by static defences | 1:44 | 3:06 | 4:01 |

Times are elapsed simulation minutes and seconds, rounded after aggregation across player appearances. At three minutes the median player had completed four extractors, with a range of three to seven. This counts construction even if an extractor was later lost.

Every opening began with two extractors. Five players finished a factory before their third extractor. When each distinct player counts equally, that route rises from 25% to 33%. The most common pre-factory economy sequence was three extractors, one solar collector and two wind turbines. It appeared seven times but accounted for just 27% after equal player weighting. One participant appeared four times.

**Map context mattered in this sample.** Five of eight Canis River openings used vehicle plants. Ten of twelve Ravaged Remake openings used bot labs. Players and maps overlap unevenly, so this does not isolate a terrain effect.

### Two observed openings worth testing

- **Early scouts on Ravaged Remake.** Armada finished two extractors and four wind turbines, a bot lab at 0:58, Fleas at 1:01 and 1:04, then a construction bot at 1:31. Its third extractor finished at 2:05. Test whether a new faction can protect its expansion from that early contact.
- **Constructor first on Canis River.** The top-decile Cortex player finished three extractors, one solar collector, two wind turbines and a bot lab at 1:06. A construction bot finished at 1:33 and the first armed bot at 1:42. Six extractors were complete by 3:00. Test whether a new faction can keep up economically or punish the delay.

Completion order supports these descriptions. First damage alone cannot establish scouting intent, an attack target or whether a raid succeeded. No resource-stall, income or win-rate conclusions follow from this pass.

## How the sample was checked

1. Join [BAR's public tables](https://github.com/beyond-all-reason/data-processing) on match ID. Require ranked public Duel, no deleted participants, two historical ratings, duration over 300 seconds, Recoil 2026.09.03 and BAR test-32317-cc6cdd6. Select four Canis River v1.4 and six Ravaged Remake v1.2 matches from 21–22 December. This was a feasibility sample with varied rating gaps. Newer games screened beforehand fell outside the available rating dump and their exact game package could not be retrieved.
2. Cross-check [public replay](https://www.beyondallreason.info/replays) metadata against the embedded start script. All 210 game options agreed in each pair. Across matches only date fields and the map start-box selection varied. All 13 multipliers were 1, starting metal and energy were 1,000 each, Quick Start was default, tweak strings were empty, and no handicap, bots or map overrides were present. Games ended normally. Cosmetic holiday units were filtered out. For larger samples compare every option against a reviewed baseline per build and map. Quarantine unknown differences, modded economies, special rules, unusual starting positions and resource-rich custom maps even when ranked.
3. Match active seats by account ID, excluding spectators. Use the official pregame old_skill and old_uncertainty values. Compute [BAR match rating](https://www.beyondallreason.info/microblogs/136) as max(0, skill minus uncertainty). Replay header and replay-site values agreed for 20/20 seats. Against the historical table, uncertainty agreed to two decimals for all 20 and displayed rating for 18. Two displayed ratings were lower by 0.50 and 0.10. The cause is unknown. Prefer the historical table and flag discrepancies. Never subtract uncertainty twice.
4. Benchmark against 2,108 distinct public ranked duel players using each player's latest available pregame values from 21 November through 20 December UTC, excluding matches with deleted players. Median and 90th percentile were 18.37 and 31.59. The sample ranged from 15.45 to 34.08, with 1 below median, 18 in the middle band and 1 in the top decile. This rolling reference spans patches. It cannot support a skill comparison here.
5. Play the original demos in isolated headless Recoil using a sandbox copy of the matching game package with an observation gadget. Record creation, completion and first opposing damage at 30 frames per second. Compare the ordered events and five-second snapshots through frame 10,800 on two passes. The observer changes the package checksum and controls playback speed. Repeated traces test reproducibility, without independently proving fidelity to the original live simulation.

## Validation and next step

All ten pairs produced identical event and snapshot sequences through six minutes after cosmetic filtering. No desync warning appeared in the retained passes.

All 60 milestones checked (third extractor, first factory and first armed production unit for each player) appeared fully built in the next five-second state sample. This automated check replaces the [planned manual comparison](BAR_REPLAY_PLAN.md) for this pilot. It cannot certify the proposed two-second visual tolerance. Before scaling, review a small visual sample, collect movement and damage targets, and stratify by map and historical rating while limiting repeat players. Keep the [existing faction controls](NORMAL_FACTION_BALANCE.md) for comparison.
