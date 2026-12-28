# The Order of the Last Toll

The first shift bell rang aboard an orbital foundry six centuries ago. The second bell was supposed to send everyone home. While the priesthood investigates the delay, the Order continues to report for duty.

Each suit of powered armor carries a tuning fork cut from the hull of that first foundry. Before a drop, the High Cantor strikes the bell and listens for a perfect chord. Anyone out of tune goes down first.

## Take command

In a Standard lobby, turn Tier Start, Commander Drones and Evolving Commanders off, enable **The Order of the Last Toll** under **Extra factions** and choose it on your player slot. The Order has its own production tree. Bots and Random still use the stock factions.

1. Send the **High Cantor** to build a **Tithe** on a metal spot and a **Solar Shrine** for power. Add more as you expand.
2. Build a **Chapel** with room in front for troops to march out. Train a **Deacon** to build advanced facilities, then send a **Runner** to find the enemy.
3. Hold ground with **Cantors** and put a **Watchtower** near exposed metal spots. Bring **Chimes** if you see aircraft. Their missiles only track air targets.
4. Use the Deacon to set up **Vigil** radar. Once your economy can support a **Forge**, train **Tollers** to lead the assault. Keep the **Organs** behind them and send the Runner ahead to spot for the barrage.

After a fight, send the Deacon to repair surviving suits and reclaim the wreckage. The Order takes attendance by weight.

## Beyond the front line

| Goal | Orders |
| --- | --- |
| Fund a second production line | Use a Deacon to upgrade a Tithe to a Deep Tithe. Reserve a full Solar Shrine's output for each upgraded mine. A Votive Reactor supplies power for larger bases. |
| Protect the advance from aircraft | Have a Deacon build a Spire and send Swift interceptors ahead of Vesper gunships. |
| Contest a coastline | Build a Dock in deep water. Use Cutters to shell the shore and Divers to hunt submarines. Tide Mills supply power on maps with strong tides. |

## Development

The [build plans](gamedata/zzz_votive_plans.lua) list each constructor and factory menu. The [source folder](source/) contains the model generators and multi-angle previews. See the [faction guide](../../../docs/CUSTOM_FACTION_AGENT_GUIDE.md) for integration and isolated engine checks.

### Artwork

[Concept sheet](source/concept.png) · [Command](source/command.jpg) · [Infantry](source/infantry.jpg) · [Heavy infantry](source/elite.jpg) · [Aircraft](source/air.jpg) · [Navy](source/navy.jpg) · [Factories](source/factories.jpg) · [Infrastructure](source/base.jpg)

Run each Python model generator in source/ with NumPy and Pillow installed. The shared votive.py module sets the color palette, writes the texture atlas and renders the icons and contact sheets. Run it directly to refresh an existing atlas after a palette change.

### Isolated matches

From the repository root with local BAR data installed, run these after building the workspace.

```sh
npm run verify:factions -- --votive
npm run verify:factions -- --votive --picker
npm run verify:factions -- --votive --sea
npm run verify:factions -- --both
npm run verify:factions -- --both --picker
npm run verify:factions -- --balance
```

The production checks supply resources to exercise factories and weapons. The two-player runs connect separate headless clients on loopback. The solo picker check sends the selection message directly. The two-player picker check simulates drawing and clicks inside the packaged widget. Look for Order in the stock pregame picker and the full faction name when several extra factions are enabled.

The balance run uses normal starting resources on Full Metal Plate 1.7. It measures an opening through the first Toller, then spawns separate combat trials. The AA and artillery tests use spotted targets with return fire disabled. These results depend on the map and game version.
