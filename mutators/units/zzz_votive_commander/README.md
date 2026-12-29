# The Order of the Last Toll

[Illustrated faction guide](../../../docs/ORDER_OF_THE_LAST_TOLL.md) · [Your first match](../../../docs/ORDER_OF_THE_LAST_TOLL.md#your-first-match) · [Compare openings](#choose-a-production-route) · [Model gallery](#artwork) · [Back to Custom Factions](../../../README.md#custom-factions)

## The Shift Eternal

At 06:00 the first bronze bell summoned the workers of Saint Vesper to their stations. Seventeen minutes later, the siege began. The Keeper of the Second Bell died in the attack. Foreman Enoch Varr ordered the furnaces relit. Six centuries later, the shift continues.

The Order still wears the foundry’s pressure suits under layers of battleship plate. Look for the golden bell on each breastplate and the words of the Creed around the shoulders. Every suit carries a tuning fork forged from the hull of Saint Vesper. When the High Cantor strikes the command bell, each fork must answer in tune. Those who fail inspection lead the assault.

The [command bell](sounds/zzz_votive_bell.wav) marks the High Cantor’s arrival. A [shorter toll](sounds/zzz_votive_hall.wav) announces a finished factory. Select a [suit](sounds/zzz_votive_suit.wav), a [Choir member](sounds/zzz_votive_choir.wav) or a [ship](sounds/zzz_votive_ship.wav) to hear its reply. Only your own units answer. Rapid orders share a short pause between replies.

## Take command

In Standard, Hell Raptors, Glasswake or Scavenger Siege, enable **The Order of the Last Toll** under **Extra factions**. Choose **Order** in the pregame picker, or **The Order of the Last Toll** if both extra factions are enabled. Standard supports Quick Start. Standard and Scavenger Siege support [Tier Start](../../../README.md#tier-start). Bots and **Random** use stock factions.

For compatibility, leave **Commander Drones** and **Evolving Commanders** off.

1. Send the **High Cantor** to build a **Tithe** on a metal spot and a **Solar Shrine** for power. Add more as you expand.
2. Build a **Chapel** with room in front for troops to march out. Train a **Deacon** to build advanced facilities, then send a **Runner** to find the enemy.
3. Hold ground with **Cantors** and put a **Watchtower** near exposed metal spots. Bring **Chimes** if you see aircraft. Their missiles only track air targets.
4. Use the Deacon to set up **Vigil** radar. Once your economy can support a **Forge**, train **Tollers** to lead the assault. Keep the **Organs** behind them and send the Runner ahead to spot for the barrage.

After a fight, send the Deacon to repair surviving suits and reclaim the wreckage. The Order takes attendance by weight.

## Choose a production route

The Order fields 92 units and buildings, including the High Cantor. Listen for the shift bell when a factory finishes construction. Your first factory determines which builder you can send out first.

| First factory | Builder | Next orders |
| --- | --- | --- |
| Chapel | Deacon | Build a Forge for heavy infantry. Train a Prelate there to build the Basilica and strategic defenses. |
| Arsenal | Tinker | Escort Pilgrim tanks with a Confessor radar rover and Reliquary air defense. Use the Tinker to add a Forge or an Aerie. |
| Spire | Acolyte | Scout with a Mote while the Acolyte builds an Aerie. An Archon from the Aerie can fly out to build a Basilica. |
| Dock | Warden | Protect your Warden with an Abbot and a Psalm while it builds a Harbor in deep water. Launch a Bishop there to expand offshore. |

An Arsenal also produces the **Ferryman** and **Crusader**. Both can cross the seabed. Escort a Ferryman to the far shore to build a Harbor behind the enemy fleet.

## Field the Psionic Choir

The Choir can hear the shift bell in a vacuum. The Order pays them a noise allowance.

- Train a **Husher** at the Chapel to stop a light raider in its tracks. Pair it with a Cantor to finish the job while the raider is stunned.
- Train a **Mantle** at the Forge and order it to guard a slow column. Keep the infantry inside its shield to absorb plasma fire. The shield needs energy to recharge.
- Train an **Augur** at the Forge to strike ground targets with lightning. Keep it behind your front line and focus on the toughest vehicle in range.

## Sustain a siege

- Train a **Prelate** or **Archon** for Deep Tithes and Votive Reactors. A **Bishop** can also upgrade offshore mines. Reserve a full Solar Shrine's output for each Deep Tithe. An Alms Mill or Mint converts surplus energy into metal. Keep a Vault near the base for storage.
- Send Swift or Seraph interceptors ahead of bombers. Seraph missiles catch nearby aircraft in the blast. Against spread-out fighters, fight over friendly flak. Park **Exarch** flak walkers near your artillery and use an Oracle to watch for incoming raids.
- The **Basilica** builds three siege units. Send Sextons into close combat, pick off heavy targets with Requiem beam tanks and bombard fortifications with Carillons from behind the line.
- A **Pall** absorbs plasma shells. Stockpile **Aegis** interceptors to stop nuclear missiles. If the enemy has missile defenses, use the Matins plasma cannon to shell them before launching a Relic warhead.

## Development

The [build plans](gamedata/zzz_votive_plans.lua) list each constructor and factory menu. The [source folder](source/) contains the model generators and multi-angle previews. See the [faction guide](../../../docs/CUSTOM_FACTION_AGENT_GUIDE.md) for integration and isolated engine checks.

### Artwork

| Branch | Model previews |
| --- | --- |
| Command | [Concept sheet](source/concept.png) · [High Cantor and Deacon](source/command.jpg) |
| Infantry | [Line infantry](source/infantry.jpg) · [Specialists](source/brothers.jpg) · [Heavy infantry](source/elite.jpg) |
| Psionic Choir | [Concept art](source/psions.png) · [Husher, Mantle and Augur](source/psions.jpg) |
| Armor | [Vehicles](source/armor.jpg) · [Support](source/support.jpg) · [Heavy walkers and tanks](source/titans.jpg) · [Basilica concept](source/basilica.png) |
| Aviation | [Fighter and gunship](source/air.jpg) · [Light aircraft](source/flight.jpg) · [Advanced aircraft](source/wing.jpg) |
| Fleet | [Cutter and Diver](source/navy.jpg) · [Escorts and support](source/flotilla.jpg) · [Advanced warships](source/fleet.jpg) |
| Production | [Factories](source/factories.jpg) · [Additional halls](source/halls.jpg) · [Infrastructure](source/base.jpg) · [Industry](source/industry.jpg) |
| Defenses | [Fortifications](source/defenses.jpg) · [Coastal structures](source/coast.jpg) · [Strategic weapons and defenses](source/strategy.jpg) |

The red enamel in previews shows team color. Each sheet has a matching Python generator in [source](source/). The shared [castings](source/regalia.py) define the hollow bell, fork, breastplate seal and arch. [Vestments](source/vestments.py) supplies pressure suit parts. [Votive](source/votive.py) builds the texture atlas, icons and contact sheets. Install NumPy and Pillow and run from this faction folder. The generators use Noto Sans Bold when available.

```sh
python3 source/votive.py
for sheet in source/*.jpg
do
  python3 "${sheet%.jpg}.py" || exit 1
done
python3 source/sounds.py
```

The [sound generator](source/sounds.py) creates 16 local cues and 14 spatial weapon effects. The [widget](luaui/widgets/zzz_votive_bell.lua) handles local feedback and respects the unit sound setting. Weapon definitions use BAR’s sound names from the weapons directory. The disintegrator and nuclear warnings keep their familiar sounds.

#### Blender studio

[Studio](source/studio.py) reads the shipped S3O meshes and packs both texture maps. From the repository root with Blender 5.3, run the following command. For Flatpak, replace `blender` with `flatpak run org.blender.Blender` and use an output directory that the app can access.

```sh
blender --background --factory-startup --python-exit-code 1 \
  --python mutators/units/zzz_votive_commander/source/studio.py -- \
  --out "$PWD/.test-sandbox/vesper" --save --render commander augur basilica
```

Open `Saint Vesper.blend` and use Blender’s scene selector to switch units. Each model has an individual portrait camera and shares the same studio lights. The camera framing and scale are for inspection. The original piece names are stored in each object’s `piece` property. To change the game models, edit the Python builders and regenerate. Saving a Blender scene does not write back to the game.

### Isolated matches

After building the workspace, run the checks from the repository root. The sea, fleet and broadsides checks use Supreme Isthmus v2.1. The others use Full Metal Plate 1.7. Install both maps alongside BAR, Recoil and stable BARb.

```sh
npm run verify:factions -- --votive
for scenario in picker roster combat psions air sea fleet strategy
do
  npm run verify:factions -- --votive "--$scenario" || exit 1
done
npm run verify:factions -- --both
npm run verify:factions -- --both --picker
npm run verify:factions -- --balance
for trial in openings matchups raids dogfights broadsides interceptors escort
do
  npm run verify:factions -- "--$trial" || exit 1
done
npm run verify:factions -- --barb
npm run verify:factions -- --campaign
npm run verify:factions -- --campaign --reverse
npm run verify:factions -- --campaign --ajax
npm run verify:factions -- --campaign --ajax --reverse
```

The production checks supply resources to exercise factories and weapons. The two-player runs connect separate headless clients on loopback. The solo picker check sends the selection message directly. The two-player picker check simulates drawing and clicks inside the packaged widget. Look for Order in the stock pregame picker and the full faction name when several extra factions are enabled.

The balance run uses normal starting resources on Full Metal Plate 1.7. In an uncontested opening, the first Toller rolled out at 6:42. The Prelate added a reactor, four Deep Tithes and a Vault with help from the High Cantor and Deacon. The Basilica finished at 14:10 and its first Carillon at 16:48. Timings depend on the map, build order and game version.

Seven separate combat trials follow the opening. The AA and artillery tests use spotted targets with return fire disabled.

### Comparing the five factions

The openings trial issues the same vehicle build order to all five commanders. It compares completed army costs at five minutes without extra resources. The combat trials spawn squads and use scripted orders. Reported margins compare the share of each side's metal left on the field, weighting each survivor by its remaining health. A positive margin favors the Order. A small lead at the time limit can reflect a single shot.

| Trial | What it compares |
| --- | --- |
| matchups | 16 ground formations against each rival at two distances, swapping sides. Metal costs differ by at most 6.5%. Extra energy keeps weapons supplied. |
| raids | Five tower lines budgeted at 350 metal each, rounded to whole towers. Two mirrored waves each of Grunts and Flashes. |
| dogfights | Tight and wide formations of fighters, mirrored in pairs. Each sortie lasts 16 seconds. Legion fields two different advanced fighters. |
| broadsides | Mixed T1 fleets and spotted T2 batteries on Supreme Isthmus v2.1. As in the dogfights, whole-unit costs match within 1%. |
| interceptors | 16 Seraph sorties each against Ajax and Venator at four starting distances, in two formations and two directions. Four more each against Needle, Hawk and Vamp. |
| escort | 16 raids with fighter escorts and defending patrols plus four unopposed controls. Both sides attack a known factory. Attack and defense aircraft budgets match within 5% by metal. Energy is supplied and costs are logged separately. |

These trials isolate production and combat. They cannot predict player win rates, scouting, kiting or the effects of terrain in a full match.

### Full matches against Legion

Both modes use Full Metal Plate 1.7, normal starting resources and commander death victory. The test issues orders without spawning reinforcements or granting resources. A pass requires the engine to declare a winner and the losing commander to die. A loss by the Order is a valid result. The time limit is 35 game minutes.

- `--barb` puts the Order's scripted ground opening up against the installed stable Legion BARb. The opponent must produce a factory and armed mobile units.
- `--campaign` runs two scripted commanders. Each builds an air plant, construction aircraft, advanced air plant, fighters and bombers. They attack at 9:30 and every 150 seconds thereafter, adding ground forces from 11:30. Each side must complete fighters and bombers. The log gives production and loss counts in fighter, bomber, tank order. Use `--ajax` to replace Venators with Ajax fighters and `--reverse` to swap starting positions. Add `--late` to hold the first attack until 11:00, allowing more aircraft to finish.

See the [Standard faction trials](../../../docs/NORMAL_FACTION_BALANCE.md) for the latest ground changes. The observations below predate the reduction from 48 to 45 damage per Cantor shot.

### Balance observations

Recoil 2026.09.03 with BAR test-32317-cc6cdd6, December 2026. Each comparison uses the same scenario before and after tuning. Target selection and missile hits can vary between runs.

| First pass | Before | After |
| --- | --- | --- |
| Ground margin across the original 224 engagements | +4.0 points | +1.6 points |
| Order tower value left after four raids, averaged at 360 metal | 13% | 53% |
| Advanced fleet margin across 16 engagements | +32.5 points | +9.8 points |
| Unopposed first Carillon | 17:11 | 16:48 |

At five minutes the Order fielded a Courier and nine Pilgrims worth 2,244 metal. Dust Column fielded 2,340, Armada 2,281, Cortex 2,141 and Legion 2,123. All five reached the same resource income at three minutes. The early vehicle economy stayed intact. The upgrade to advanced mines and reactors now goes through a second-tier constructor.

The second pass added tank destroyers fighting unsupported and Requiems screened by Sextons. For this expanded set, the first pass averaged −3.5 points in one run. The tuned army averaged +3.0 in two runs. The table gives mean differences in percentage points. Each opponent contributes 128 ground fights, eight Swift sorties and eight Seraph sorties, with eight additional Seraph sorties against Legion's second fighter.

| Second pass | Dust Column | Armada | Cortex | Legion |
| --- | ---: | ---: | ---: | ---: |
| Ground | −2.4 | +10.5 | −0.5 | +4.3 |
| Swift | +8.5 | −4.8 | −2.9 | +1.4 |
| Seraph | +24.5 | +2.5 | −13.2 | −19.2 |

The Lancers lost all 16 initial trials. With longer reach and stronger beams, they won 12 of 16 long starts and none of 16 close starts. Keep them behind Pilgrims. The Seraph's single heavy missile improved its average margin against stock aircraft from −22.1 to −12.3 points, but Legion's Venator still won all eight of its sorties. Pair interceptors with ground-based anti-air when facing that matchup.

### Third pass against Legion aircraft

A Seraph now deals splash damage within 55 elmos of a missile explosion. Direct anti-air damage fell from 390 to 375 and range from 795 to 780. The production change from 11,000 to 13,000 build work adds about 3.3 seconds at a single unassisted Aerie. Price, flight speed and armor are unchanged.

On BAR test-32317-cc6cdd6, the interceptor test ran once before tuning and twice afterward, with 44 sorties per run. Both revised runs count equally. Margins are percentage points of health-weighted metal remaining at 16 seconds.

| Opponent | Before | After | Order wins / draws / losses after |
| --- | ---: | ---: | ---: |
| Legion Venator | −26.7 | +0.1 | 11 / 5 / 16 |
| Legion Ajax | −6.5 | +13.4 | 17 / 0 / 15 |
| Dust Needle | +25.9 | +26.6 | 8 / 0 / 0 |
| Armada Hawk | −12.0 | +13.9 | 4 / 0 / 4 |
| Cortex Vamp | +2.5 | +2.5 | 3 / 0 / 5 |

Formation mattered more than the averages suggest. In the tighter lines the Seraph won 27 and drew five against Legion. It lost 31 of 32 wide engagements. Both sides change spacing together in this test. The small non-Legion samples are useful checks for large shifts, especially against Dust where the Order still has an advantage.

In the escort test, seven of twelve Eclipse bombers reached the last 512 elmos against Venator patrols, up from zero. Both sides destroyed two of four target factories in this matchup after tuning. In the Ajax matchups, both sides stopped every raid. The patrol spends its entire metal budget on fighters while the attacking force also pays for bombers.

The table gives the winner and engine end time for each full air match. Both controllers launched all available aircraft together. Each row swaps ends of the map. Only games where both factions completed advanced fighters and bombers count.

| Seraph | First wave | Legion fighter | Order starts west | Order starts east |
| --- | --- | --- | --- | --- |
| Previous | 9:30 | Venator | Order 12:49 | Legion 13:16 |
| Previous | 9:30 | Ajax | Order 10:40 | Legion 13:04 |
| Revised | 9:30 | Venator | Order 10:20 | Order 10:20 |
| Revised | 9:30 | Ajax | Order 10:21 | Order 10:21 |
| Revised | 11:00 | Venator | Legion 11:53 | Legion 12:02 |
| Revised | 11:00 | Ajax | Order 12:00 | Order 11:59 |

The earlier attack favors the Order. Its advanced plant finished about 40 seconds sooner and it sent three Eclipse bombers against one Phoenix. At 11:00 Legion sent two Phoenix bombers and won both games with Venator escorts. Ajax lost all four revised matches, although dedicated Ajax patrols stopped bombers in the escort test. Every air campaign ended with a bomber killing the enemy commander. These results cover one build order on a flat, metal-rich map.

In three separate games against Legion BARb, the ground opening won at 10:39, 7:57 and 6:05. Pilgrims killed all three Legion commanders. Only the last game used the revised Seraph settings. These games check the ground opening and provide no evidence about advanced air combat.
