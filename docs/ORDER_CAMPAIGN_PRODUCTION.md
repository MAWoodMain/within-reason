# The Forty-First Answer · Battlefields and systems

[Plot and cast](ORDER_CAMPAIGN.md) · [Scenario scripts](ORDER_CAMPAIGN_MISSIONS.md) · [Objective display](#guiding-the-player) · [Enemy AI](#the-assessors-forces) · [First playable mission](#first-playable-mission)

This is a production proposal. The artwork below is for review. No maps, unit definitions or gameplay scripts have been installed.

## Nine new maps

![Nine proposed battlefields, showing starts, routes, objectives and attack directions](images/last-toll/mercy-atlas.svg)

Build nine separate maps on the same industrial world. The first act follows the tramway downhill. The second circles the basin’s seaward rim. The third follows the archive railway back to the mill and the streets beneath it. Use the red draught mark, bronze inspection plates and the school clock to connect places across cuts. The waterline changes between scenarios. During a battle, show rising water on gauges, spill channels and windows so the player can rely on the terrain.

| Map | Proposed size in elmos | Terrain and construction test |
| --- | --- | --- |
| Muster Yard | 4,096 × 4,096 | Two lamp pads around hot and cold vats. Keep both side roads passable after building on every marked plot. |
| The Switchback | 6,144 × 4,096 | A steep river gorge with two flat bridge decks. Give the slow train a clear turning area and keep a path around the repair station. |
| Copper Weir | 5,120 × 5,120 | A spillway separates the pads. Leave a dry loop around the north starter for repair crews, with raiders entering from higher roads. |
| Needle Strait | 8,192 × 6,144 | Sheltered western Dock, spotter island, southern seabed shelf and deep eastern bay. Check continuous underwater grades, a level 12 × 12 Harbor footprint at depth 30 or more, and room for a Cathedral to launch and turn. |
| The Hush | 5,120 × 4,096 | Terraced ridges wrap a listening pit. Give each ridge a ramp, a level radar site and a different angle on the well. Keep the center reachable by the slowest escort. |
| Kite Steps | 6,144 × 5,120 | Two climbable shoulders protect an isolated school shelf. Trial landings with the Belfry already built and a rescue plane on approach. |
| The Carbon Vault | 6,144 × 5,120 | Broken sight lines across staggered gun terraces. Provide a safe artillery position, a close flank and a level rail exit for the Clerk. |
| The Long Pour | 8,192 × 6,144 | Two broad spill channels branch at a casting hall. Fit a full dredger turn, the molten spill warning and an escape lane on each fork. |
| Mercy Basin | 6,144 × 6,144 | A dry inner ring around the school gate and three outer pump courts. Each needs two build plots clear of the Night Car’s turning circle. |

### Muster Yard study

![Muster Yard terrain study, with two southern deployment pads, twelve metal spots, two lamp routes and a northern freight lift](images/last-toll/muster-yard-study.png)

The study reserves two adjacent 664 × 684 elmo aprons with three deposits apiece and six more along the loop. Solo can use the spare apron. The hot vat gives a distinct east landmark, even with the camera rotated. The four combinations of start and lamp passed a **schematic** 112-elmo clearance check with all deposits occupied. That assumes flush rails and level shoulders. Validate actual factory exits, simultaneous columns, slope limits and congestion in Recoil before committing to the road width.

## One-off units and buildings

Each row introduces one bespoke mobile unit and one building design exclusive to that scenario. The active unit appears once at a time. The Heart Pump has three instances. Other maps may show an earlier prop in a cutscene. Keep all 18 designs out of ordinary matches and retain the Order’s existing [92-unit build tree](../mutators/units/zzz_votive_commander/gamedata/zzz_votive_plans.lua).

| # | Mobile unit | Building | Interaction and recovery |
| --- | --- | --- | --- |
| 1 | **Forty-One**, empty training armor with a dented left glove and a spanner | **Freight Lift**, two cable drums under a command bell | Repair the knee to get the route. The suit walks only along cleared paths. If blocked, it waits and broadcasts the next marker. Hold the lift to finish. |
| 2 | **Turnspit**, low brass locomotive with an exposed rack drive | **Fare House**, tram depot with a mechanical ticket counter | Choose a track and dispatch. A Scribe can service the engine at the bridge. Reopen the route to release the brakes. |
| 3 | **Copper Jack**, player-directed cable drum on articulated tracks | **Weigh Switch**, a pivoting arm between two glazed copper coils | A Vault unlocks one free drum. Connect pad rings in either order. A severed feed pauses the starter until repairs. Completed connections stay credited. |
| 4 | **Plumb**, a survey sub with a retractable lead weight | **Needle Eye**, a rotating island rangefinder | Sound the cable or shell the tower. Lose the sub and a replacement is available at the Dock after 30 seconds. The submerged path remains charted. |
| 5 | **Still Sister**, a mobile tuning fork on shock mounts | **Listening Well**, a buried horn with a brass dial | Park the rig and guard it. The needle shows how much signal has been recorded. Repairs resume the sample. |
| 6 | **Kite**, twin-boom rescue plane with a detachable classroom cradle | **Windlass School**, a cliff school with a folding roof dock | Dispatch from a completed Spire. The pilot turns back on critical damage. A repaired craft retries only the unfinished trip. |
| 7 | **The Clerk**, armored microfilm trolley with twin paper spools | **Carbon Vault**, shuttered archive cut into the rock | Reopen damaged shutters, collect the copy and take it to the aerial. A disabled trolley retains the copy through repairs. |
| 8 | **The Assessor**, walking bucket dredger with two cable winches | **Casting Hall**, a double-spouted ladle on a turntable | Arm one channel, lure the dredger and pour. A dry run cools down for 30 seconds. Telegraph the next path and reissue the lure. |
| 9 | **Night Car**, a two-ended tram with an illuminated passenger count | **Heart Pump**, paired flywheels and a left-handed valve | Refit each court, then exchange crews. A blocked car stops at the last dry siding. Preserve passengers and completed trips through repairs. |

### Freight Lift study

![Blender study of a black steel loading platform with brass command bell, red enamel columns, winches and lamps](images/last-toll/freight-lift-concept.jpg)

The Blender study establishes materials, scale cues and the silhouette. In the game version, separate the deck, drums, gate, lamps and clapper for animation. Illuminate one column per powered yard. The two cable drums turn together as the deck rises. Check visibility at tactical zoom, then export an optimized model with collision and yard maps. The deck animation plays after the secure condition so a moving platform never needs to carry live pathfinding units.

## Building the base

Every mission requires construction. Grant enough builders, resources and buildable space for the first expansion. Count completed structures from either ally exactly once, including work done ahead of the prompt. Mark broad legal plots. Keep industrial bonuses separate from the player’s regular economy. The mission should reward an early investment in production, scouting and defense.

| # | Inherited position | Required work | A useful further investment |
| --- | --- | --- | --- |
| 1 | Bare yard | Tithe, Solar Shrine, Chapel, then both yard Shrines | Watchtower on the road to the lift |
| 2 | Rail camp, Tinker and tanks | Arsenal and a Scribe within repair range of a chosen bridge signal | Reliquaries on the south road, Lancers on the north |
| 3 | Two hammers drawing bonus power, Deacon and Chapel | Two replacement Solar Shrines and a Vault at the switch | Scribe within 400 elmos of the starter |
| 4 | Beachhead, Arsenal and Ferryman | Western Dock and forward Harbor | Submarine screen and air cover for spotters |
| 5 | Mining camp, Deacon and a small heavy detachment | Forge on the approach and Vigil on either ridge | A Scribe at the well and replacement Mantles |
| 6 | Powered apron and escorts | Spire and a Belfry on the school shelf | Acolyte builds an Aerie for Seraphs |
| 7 | Eastern works, Prelate, Forge and damaged Basilica | Deep Tithe and Votive Reactor | Restore the Basilica for a Carillon or build an Aerie for an Oracle |
| 8 | Heavy economy and a Prelate | Basilica and repair Scribe at the levee | Sextons hold the fork while Carillons shell the rear guard |
| 9 | Southern works, Chapel and Deacons | Three Scribes, each paired with a Watchtower or Belfry | A Prelate can add a Pall against plasma fire |

## Rebuilding the studies

Run the [yard drawing](images/last-toll/studies/muster_yard.py) and [schematic clearance check](images/last-toll/studies/check_routes.py) from the repository root with Python 3, NumPy, Pillow and Lato fonts. The clearance check uses a simplified hand-traced mask that must follow changes to the drawing.

Use Blender 5.3 in background mode for the [lift study](images/last-toll/studies/freight_lift.py). Set the LATO_BLACK environment variable to the Black font file for matching signs if it is outside the usual Linux font directory. Use the supplied background command in a fresh Blender process because the script clears the scene. The drawings, render and editable scene are generated under .test-sandbox.

```sh
python3 docs/images/last-toll/studies/muster_yard.py
python3 docs/images/last-toll/studies/check_routes.py
blender --background --factory-startup --python-exit-code 1 --python docs/images/last-toll/studies/freight_lift.py
```

## Guiding the player

![Proposed objective panel, synchronized world and minimap symbols, cable progress, bonus loss warning and dialogue caption](images/last-toll/mercy-hud.svg)

- **Pin the next action.** Keep the mission title, stage, imperative order, current count, timer and one practical hint visible. Expand to see completed steps and the dialogue log. Collapsing retains the action, progress and imminent danger. Avoid the stock command UI, player list and F9 report button.
- **Use one identity everywhere.** Each numbered diamond on the panel matches its terrain ring, off-screen pointer and minimap mark. Use a plug for the mission vehicle, a check for completed work and a timed arrow for attacks. Shapes and words carry meaning without color or sound. Hide later reveals. Clear stale routes at stage changes.
- **Locate without issuing orders.** Select a row to highlight its target. *Locate* centers the local camera and cycles remaining sites. A separate ping shares the location. Partners can follow different objectives. Rotating the minimap must rotate every marker. Target a moving vehicle by identity and a construction area by its true footprint.
- **Explain a stall.** After 45 seconds without progress, show the missing action, such as “Train a Deacon at the Chapel to build a Scribe.” A contested hold names the blocking lane. A stranded builder gets a replacement route. Escalate the hint once and keep it available.
- **Show consequences before committing.** In the mockup the first cable is already down. The east ring, Jack and raid countdown compete for attention, so dim the west tick. Entering the ring enables *Connect*. Show the remaining energy bonus before the click. Once connected, replace the cable instruction with *Reverse feed at the switch* and move the marker there.
- **Keep both players in control.** The intro runs during a protected opening with orders locked. All active players can vote to skip, or the film ends on its fixed frame. Restore the local camera and give the same recap either way. [Mid-battle insets](ORDER_CAMPAIGN_MISSIONS.md#mid-mission-cutscenes) are individually dismissible, never pause play, and leave input untouched. Use captioned storyboard panels for shots that need faces or interiors. Do not depend on a second live camera or recorded voices. Respect unit sound settings and avoid doubling the [existing bell cues](../mutators/units/zzz_votive_commander/luaui/widgets/zzz_votive_bell.lua).

## The Assessor’s forces

Use **custom campaign AI** for Cortex. A synced Lua mission director selects when a group arrives, its budget and its orders. A separate squad controller runs tactics on the server-created hostile NullAI team. Use ordinary Cortex combat units wherever practical. The [MOBA bots](../mutators/moba-rift/luarules/gadgets/zzz_moba_bot_ai.lua) and [matchup driver](../scripts/normal-campaign.lua) offer examples of unit orders and sight checks.

| Squad | Decision | Player counter |
| --- | --- | --- |
| Scouts and gunners | Spot the convoy, call fire, pull back when screened. | Kill the observer. Artillery loses the moving target. |
| Cable raiders | Patrol public feeder lanes. When a scout sees the Jack laying cable, peel off to intercept it. | Escort the drum or draw the patrol toward defenses. |
| Naval screen | Guard the island, then cover the eastern gun still standing. | Approach on the seabed or threaten both shores. |
| Fighters | Check the active air corridor after Kite’s first publicly announced departure. | Switch sides or fight over the school Belfry. |
| Salvage crews | Escort tugs, lose reinforcements as yards fall and follow the last pump demolition order after the Assessor dies. | Destroy supply yards, isolate escorts and lure the boss into a channel. |

Give each squad a rally point, preferred and alternate paths, pursuit limit and withdrawal threshold. Check line of sight before examining an enemy unit. Lose sight, search the last known position briefly and resume patrol. Never track hidden commanders. Use simulation frames and stable ID ordering. Stagger scans, cap reinforcements, reserve space for scripted vehicles and reroute stalled squads. In co-op add flanking opportunities and a second pressure lane, keeping the same unit stats. Solo gets staggered assaults. Every major attack has a visible warning and a preparation window.

## Keeping a mission playable

- One independent match per chapter. Allow chapter select and replay with a short recap. Restart only the current mission after defeat. Mid-mission saves and persistent choices are outside this first proposal.
- One High Cantor and economy per player, both on the same side. Use the listed solo start where specified, otherwise give solo both starting detachments. Keep the special vehicle accessible to either player through shared mission commands. Show who requested the active action. Resolve conflicting requests once in simulation order.
- Disable capture, reclaim and irreversible destruction for critical friendly story pieces. Damaged vehicles stop safely for repairs. Offer a recall to the last secure point if a path remains blocked. Maintain at least one rebuild path for lost constructors. Do not require synchronized clicks or two surviving commanders.
- Losing the last allied High Cantor or all players resigning ends the mission. Resolve total commander loss before victory on the same frame. A disconnect alone does not end the mission. Support rejoining, reconstruct the panel from current state and stagger upcoming assaults while one player is connected. Supply a replacement builder at the remaining player’s yard if needed. On victory stop attacks, protect the epilogue and end the match once.

## First playable mission

1. **Prove map delivery.** Build a plain Muster Yard first, using [Whaletail Pier’s standalone map pipeline](../maps/whaletail-pier/README.md) with real metal deposits and positive extraction. Share coordinates across terrain, cameras, markers and AI routes. Generalize the current Whaletail-only [launcher validation](../launcher/internal/launch/maps.go), server, packaging and Desktop path to an allowlist of versioned maps with exact sizes and digests. Distribute only the selected chapter’s immutable map archive. Test missing, stale and corrupt caches.
2. **Prove the match.** Use [Glasswake](../mutators/glasswake/luarules/gadgets/zzz_gw_director.lua) as the co-op precedent. Add a campaign entry in the [mode registry](../server/src/mutators/modePacks.ts), authorize the [Order pack](../mutators/units/zzz_votive_commander/unit.json) and lock the start to one Order commander per human. Put the special assets in a dedicated campaign mode pack under proposed `mutators/last-toll/` with `zzz_lt_` identifiers. Select mission and map as a validated pair. Check pack isolation in both fresh and cached matches.
3. **Prove the experience.** Run the [Muster Yard script](ORDER_CAMPAIGN_MISSIONS.md#1-present) end to end. Publish stage, counters, marker IDs and deadlines from synced Lua. Draw the panel and films locally, using the [Glasswake HUD](../mutators/glasswake/luaui/widgets/gui_glasswake.lua) as a reference. Verify solo, two clients, muted audio, independent inset dismissal, disconnect, defeat, simultaneous lamp completion, and intro skip. Use isolated profiles under `.test-sandbox/` for all engine tests.
4. **Review before multiplying the work.** Share a terrain flyover, multi-angle Blender renders for Forty-One and the lift, a tactical zoom screenshot and a recording of both routes. Check that a new player can find the next order without voice chat. Follow with the riskiest routes on Needle Strait and the dredger turns on The Long Pour. Require the same map, asset and solo/co-op reviews for every chapter.
