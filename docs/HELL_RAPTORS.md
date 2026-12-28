# Hell Raptors

![A Raptor queen and her swarm charge a line of automated guns](../web/public/hell-raptors.webp)

Choose **Create lobby → Hell Raptors**. Play solo or invite friends to defend the west. Everyone controls a separate commander and economy. The server adds the Raptor opponent at launch and distributes the game rules and HUD. No chat commands or separate widget installation are needed.

## First match

1. Start with **Easy** for a solo game. Keep Full Metal Plate or choose another map in the lobby. Pick one with space to build in the west and land for hives in the east.
2. Mark ready, start the match and choose a position in the western zone. Each defender starts with 10,000 metal and 10,000 energy. Build your economy and a defensive line before the grace timer expires. Leave room for anti-air.
3. Watch queen anger and the next bonus wave on the Hell Raptors panel. Drag its title to move it, collapse it with the minus button, or hover for the rules. Destroying hives can bring the queens out early.
4. Kill every queen to win. Protect your commanders. Losing the last allied commander ends the defense.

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

The [NuttyB CE configurator](https://nuttyb-community.github.io/nuttyb/configurator) inspired the setup. Hell Raptors uses BAR's native Raptors and an original set of bonus attacks and support powers. Custom code, extra factions, Tier Start and additional bots are unavailable in this mode.

## Verification

Run `npm run verify:siege` with BAR and Full Metal Plate 1.7 installed. The isolated headless scenario uses fixed starts, a short grace period and early hive destruction to exercise the basic wave, both support powers and the two-queen victory condition. Use a full match for balance testing.
