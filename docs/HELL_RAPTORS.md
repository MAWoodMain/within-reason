# Hell Raptors

![A Raptor queen and her swarm charge a line of automated guns](../web/public/hell-raptors.webp)

Choose **Create lobby → Hell Raptors**. Play solo or invite friends to defend the west. Everyone controls a separate commander and economy. The server adds the Raptor opponent at launch and distributes the game rules and HUD. No chat commands or separate widget installation are needed.

## First match

1. The lobby creator starts on **Easy**. Try it first, including in co-op. Keep Full Metal Plate or choose another map in the lobby. Pick one with space to build in the west and land for hives in the east.
2. Optionally enable [custom factions](../README.md#custom-factions) under **Extra factions**. Launch the match, pick a faction and choose a position in the western zone before pressing **Ready**. Each defender starts with 10,000 metal and 10,000 energy. Build your economy and a defensive line before the grace timer expires. Leave room for anti-air.
3. Watch queen anger and the next bonus wave on the Hell Raptors panel. Drag its title to move it, collapse it with the minus button, or hover for the rules. Destroying hives can bring the queens out early.
4. Kill every queen to win. Protect your commanders. Losing the last allied commander ends the defense.

### A first defense on Full Metal Plate

Spend the starting stockpile on power, metal extractors and construction capacity. An Armada Bot Lab can lead into advanced constructors, stronger extractors and fusion. Cover the approaches with radar, overlapping ground defenses and anti-air. Both gunships and bombers are vulnerable to flak. Coordinate with allies to cover the gaps between bases.

Keep commanders behind the line. Their D-guns do little damage against queens. Mix weapon types as queens build resistance, and save a Repair charge for when several structures are damaged.

## Choosing a challenge

| Preset | BAR difficulty | Queens | Starting modifiers |
| --- | --- | ---: | --- |
| Easy | Normal | 3 | 1.5× income and build speed, regular health |
| Normal | Epic | 12 | 1.3× Raptor and queen health |
| Hard | Epic | 20 | Normal preset health, 2× wave size |
| Insane | Epic | 100 | Normal preset health, 3× wave size |
| Evolving | Epic | 12 | Normal preset health, rising income |

Hosts and editors can tune the settings before launch. Switching presets replaces previous adjustments. Save up to three setups in the current browser and load them into another Hell Raptors lobby. Each lobby shares its current rules with all players.

- **Match settings** let you adjust the grace period from 1 to 12 minutes, set 1 to 100 queens, and tune queen health, ordinary Raptor health, wave size, income, build speed and build range. Higher income can also increase native Raptor pressure. Evolving adds 5% of production each minute until it doubles. Enabling nukes also permits anti-nukes and Raptor meteor turrets.
- **Bonus waves** rotate among the enabled attacks. Swarm unlocks at 0% anger, Air Raid at 15%, Assault at 30%, Artillery at 45%, Matriarch at 60% and Bombers at 75%. The first attack is due 45 seconds after grace ends or the first selected wave unlocks, whichever comes later. Subsequent attacks are 90 seconds apart when hives have room to spawn them. Switch all six off to keep only BAR's regular waves.
- **Support** charges separately for each defender over 100 seconds. Repair restores up to 25% of maximum health to each of your completed units and buildings. Supply grants up to 500 metal and 5,000 energy, limited by storage. An action that cannot help spends no charge.

The [NuttyB CE configurator](https://nuttyb-community.github.io/nuttyb/configurator) inspired the setup. Hell Raptors uses BAR's native Raptors and an original set of bonus attacks and support powers. Custom code, individual custom units, Tier Start and additional bots are unavailable in this mode.

## Verification

Install BAR and Full Metal Plate 1.7. Run one scenario at a time. The scripts build the production mode pack, then layer test observers on top in isolated directories under `.test-sandbox/`. The observer code never ships with a match.

| Command | Checks |
| --- | --- |
| `npm run verify:siege` | Shortened grace, flak damage, hives, swarm orders, health, both support powers and a forced two-queen victory |
| `npm run verify:siege -- --multiplayer` | Dedicated server and two local headless clients, Armada and Cortex, with separate support actions and matching results |
| `npm run verify:siege:graphics -- 1920` | 1080p Recoil window with a scripted ally, screenshots and input checks on the shipped widget. Use 1280 for 720p. |
| `npm run verify:siege:balance -- normal 2 4703 standard` | Play to a natural result on the selected preset with a 120-minute game-time cutoff. A timeout is a failed run. |

For balance runs, choose `easy`, `normal`, `hard`, `insane` or `evolving`, then 2 or 4 teams, a numeric seed and a `standard` or `advanced` defense. The test uses a single engine with separate allied Armada economies. Units cost their normal resources and use 80% of pooled construction capacity. Completed units fight normally. The simulation omits builder travel, unfinished structures, reclaim, repairs and human control. Treat results as comparisons between build orders and presets. A single run cannot establish a player win rate.

The test records one sample per game minute and the final result in `summary.txt` under the printed run directory. The spawn count includes all Raptor units, including hives. Bonus kills count losses directly attributed to bonus-wave units.
