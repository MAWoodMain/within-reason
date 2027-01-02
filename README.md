<div align="center">

<img src="docs/images/logo.png" alt="Within Reason logo" width="112" height="112" />

# WITHIN REASON

**Self-hosted Beyond All Reason multiplayer hub — Custom Lobbies, Custom Factions, Arms Race, Last Toll Campaign, Hell Raptors, Glasswake PvE, Scavenger Siege, Co-op & Versus Tower Defense, 5v5 Summoner's Rift MOBA Mode, and Time-Travel `.sdfz` Replay Resume — using 100% stock BAR clients.**

<p>
  <a href="#license">Code license · GPL-2.0-or-later</a> · <a href="#code-signing-policy">Code signing policy</a>
</p>

<p>
  <a href="https://github.com/MAWoodMain/within-reason/actions/workflows/docker.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/MAWoodMain/within-reason/docker.yml?branch=master&style=for-the-badge&logo=githubactions&logoColor=white&label=GHCR%20Build" alt="GHCR Build" />
  </a>
  <img src="https://img.shields.io/badge/Container-GHCR%20Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker GHCR" />
  <img src="https://img.shields.io/badge/Stack-TypeScript%20%2B%20Go%20%2B%20Lua-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript, Go, Lua" />
  <img src="https://img.shields.io/badge/Clients-Windows%20%7C%20Linux-F2A900?style=for-the-badge" alt="Windows and Linux" />
  <img src="https://img.shields.io/badge/BAR%20Client-100%25%20Stock-22C55E?style=for-the-badge" alt="100% Stock BAR Client" />
</p>

<p>
  <a href="#-eight-ways-to-play">Game Modes</a> &nbsp;•&nbsp;
  <a href="#special-features">Special Features</a> &nbsp;•&nbsp;
  <a href="docs/FIELD_GUIDE.md">Field Guide</a> &nbsp;•&nbsp;
  <a href="#custom-factions">Custom Factions</a> &nbsp;•&nbsp;
  <a href="#arms-race">Arms Race</a> &nbsp;•&nbsp;
  <a href="#the-forty-first-answer">Last Toll Campaign</a> &nbsp;•&nbsp;
  <a href="#solo-and-co-op-pve">Solo &amp; Co-op PvE</a> &nbsp;•&nbsp;
  <a href="#-tower-defense">Tower Defense</a> &nbsp;•&nbsp;
  <a href="#-summoners-rift-moba-mode">MOBA Mode</a> &nbsp;•&nbsp;
  <a href="docs/posters/">Posters</a> &nbsp;•&nbsp;
  <a href="#-architecture">Architecture</a> &nbsp;•&nbsp;
  <a href="#-quick-start-docker--host">Quick Start</a> &nbsp;•&nbsp;
  <a href="#-player-setup-windows--linux">Player Setup</a> &nbsp;•&nbsp;
  <a href="#-documentation">Docs</a>
</p>

</div>

---

> [!IMPORTANT]
> **Zero client tampering:** Friends never install custom BAR builds or modify their game directory. Desktop and the optional lightweight launcher download missing maps and match content into an isolated cache and launch **stock Beyond All Reason**.

---

<a id="-nine-ways-to-play"></a>

## 🎮 Eight Ways to Play

Open **Create Lobby** to start a **Standard** match or choose one of the **Experimental modes**. To continue a recorded match, choose **Resume Replay** under **Continue a game**. In Tower Defense, the preview changes when you choose Classic, Skyfair or Versus.

| Mode | Highlights |
| :--- | :--- |
| **⚔️ [Standard](#custom-multiplayer-lobby)** | Enable **[Custom Factions](#custom-factions)** to play as Dust Column, The Order of the Last Toll, The Pelagic Assembly or The Union of Independent Appliances. Choose a map, draw start zones and fill open slots with `BARb` bots. |
| **🚀 [Arms Race](#arms-race)** | Fight other players or team up against bots. Every five minutes, all sides unlock new technology and each commander chooses a permanent bonus. |
| **🔔 [The Forty-First Answer](#the-forty-first-answer)** | Lead the Order of the Last Toll alone or with a friend. Escort a train, cross a strait and save Mercy Basin in nine voiced story missions. |
| **🔥 [Hell Raptors](#hell-raptors)** | Choose a [faction](#custom-factions), build up to T4 economy and defeat every queen before your last commander falls. |
| **🌊 [Glasswake PvE](#glasswake)** | Build a base with your [faction](#custom-factions) and up to seven friends, vote on relief and destroy the Crown in the final wave. |
| **🤖 [Scavenger Siege](#scavenger-siege)** | Choose a [faction](#custom-factions) and [starting tier](#tier-start), intercept strikes and defeat bosses. |
| **🛡️ [Tower Defense](#-tower-defense)** | Defend five Co-op layouts, take on the clockwork floats of Skyfair or outlast your friends in 2–16 player Versus. |
| **🏆 [Summoner's Rift MOBA (5v5)](#-summoners-rift-moba-mode)** | Choose from seven champions, build a loadout from 16 items and fight for lanes and jungle objectives with friends or bots. |

---

## Special Features

These features work with stock BAR clients. Select a feature to see how to use it.

| Feature | What Within Reason adds |
| :--- | :--- |
| **🎮 [Independent game workers](docs/INDEPENDENT_GAMES.md)** | Keep playing with your bots through a lobby restart on a worker-enabled server. |
| **🔄 [Rolling updates](docs/ROLLING_UPDATES.md)** | Manage automatic deployments and rollback from Infrastructure while active games finish on their original workers. |
| **🧭 [Administration](docs/ADMIN.md)** | Navigate between bookmarked matches, player histories, server settings and deployment health. |
| **🔌 [Port management](docs/PORT_MANAGEMENT.md)** | Map public UDP ports to container ports, test delivery and set the maximum game capacity. |
| **📈 [Automatic worker scaling](docs/WORKER_SCALING.md)** | Keep spare game servers ready, retire idle workers and monitor resource use in Infrastructure. |
| **⚡ [Lobby feedback](docs/ARCHITECTURE.md#lobby-feedback)** | See pending changes immediately and check your Ready status while the server confirms it. |
| **🛟 [Database backups](docs/BACKUPS.md)** | Check recovery points, change retention and restore private copies from Infrastructure. |
| **⏱️ [Lobby performance](docs/UNRAID_DEPLOY.md#lobby-database-performance)** | Check response times, event loop delays and database contention in Infrastructure or the CLI. |
| **💾 [Waiting room recovery](docs/INDEPENDENT_GAMES.md)** | Rejoin the same room after a lobby update. |
| **⚖️ [Skill balancing](#skill-balancing)** | Split two Standard teams using local results and a limited initial BAR estimate. |
| **🏷️ [BAR username](#bar-username)** | Find your BAR player ID and see public skill ratings and replay snapshots without a BAR login. |
| **🔑 [Account-linked agents](docs/AGENT_ACCESS.md)** | Connect a CLI with browser approval and limit each installation to selected account permissions. |
| **⌨️ [CLI and MCP reference](docs/CLI.md)** | Operate lobbies, diagnostics, backups, map cache, notifications, live director and MCP tools from the `wr` command-line client. |
| **🩺 [Independent diagnostics](docs/MONITOR.md)** | Trace service incidents and review sanitised logs during lobby outages. |
| **🛠️ [Agent operations](docs/AUTOMATION.md)** | Diagnose incidents, manage recovery rules and read the requester’s note before approving maintenance. |
| **🔔 [Operations notifications](docs/NOTIFICATIONS.md)** | Subscribe to incident alerts and scheduled health reports from the admin portal or CLI. |
| **🎛️ [Live director](docs/LIVE_DIRECTOR.md)** | Share co-op Tower Defense wave stats or opt into manual or automatic enemy health adjustments. |
| **🧪 [Development feedback](docs/DEVELOPMENT_FEEDBACK.md)** | Compare releases, investigate recurring failures and prepare reviewed GitHub issues. |
| **🛟 [Monitoring and recovery](docs/RESILIENCE.md)** | Track live readings and trends, review alerts, prewarm lobby updates and restore server settings. |
| **🧩 [Independent services](docs/SERVICE_DEPLOYMENT.md)** | Keep the website available during lobby restarts and process recordings separately from gameplay. |
| **🎛️ [Live server settings](docs/UNRAID_DEPLOY.md#live-server-settings)** | Admins can change concurrent game limits and lobby timeouts without interrupting current games. |
| **⏪ [Time-Travel Replay Resume](#time-travel-replay-resume)** | Upload a `.sdfz` file or paste a BAR replay link. Pick a moment, assign commanders to friends or bots and play out a different ending. |
| **📖 [Field guide](docs/FIELD_GUIDE.md)** | Inspect models in 3D, play sounds, read faction stories and compare up to four units or buildings from the lobby browser. |
| **🧭 [Campaign objectives](docs/ORDER_OF_THE_LAST_TOLL.md#the-forty-first-answer)** | Follow the numbered markers, share targets with your partner and check the next order as the battle changes. |
| **🔎 [Censored replay review](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#individual-campaign-review)** | Grant access by game mode to match reviews, construction orders or censored recordings. Last Toll includes stage times and player ratings. |
| **📊 [Campaign balance](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#campaign-balance)** | Admins can compare solo and co-op win rates, objective times and losses by mission and pack version. |
| **🔓 [Campaign progress](docs/ORDER_OF_THE_LAST_TOLL.md#unlocking-missions)** | Win Last Toll missions to unlock the next chapter on your server account. Replay earlier missions to help a friend catch up. |
| **⚔️ [Custom factions](#custom-factions)** | Field [Dust Column](docs/DUST_COLUMN.md), [The Order of the Last Toll](docs/ORDER_OF_THE_LAST_TOLL.md), [The Pelagic Assembly](docs/PELAGIC_ASSEMBLY.md) and [The Union of Independent Appliances](docs/UNION_OF_INDEPENDENT_APPLIANCES.md) alongside stock armies in Standard, Hell Raptors, Glasswake and Scavenger Siege. |
| **🔧 [Custom units and buildings](#custom-units-and-buildings)** | Pick individual additions for a match and tune settings such as cost and which factories can build them. |
| **⏩ [Tier Start](#tier-start)** | Jump straight into T2, T3 or T4 with factories, constructors and a working economy. |
| **⏳ [Era bonuses](#era-bonuses)** | Choose one of three upgrades at each Arms Race transition. Keep all five picks through the final battle. |
| **✏️ [Start zone editor](#start-zone-editor)** | Draw a deployment area around a ridge or coastline with a freehand lasso. |
| **🌋 [Water and lava planner](#water-and-lava-planner)** | Preview floods, tides and unit routes before committing to a map setup. |
| **💾 [Server presets](#server-presets)** | Save the map, start zones, bots, game rules and custom units together for the next lobby. |
| **⏪ [Replay resume](#time-travel-replay-resume)** | Take control of a recorded game at a chosen moment, with friends or bots filling the commander slots. |
| **⚡ [Conversion only](docs/HELL_RAPTORS.md#economy)** | In Hell Raptors, disable metal extractors and fuel your defense with surplus energy. |
| **🆘 [PvE support](#solo-and-co-op-pve)** | Spend personal support charges in [Hell Raptors](#hell-raptors), vote between waves in [Glasswake](#glasswake) or earn shared salvage in [Scavenger Siege](#scavenger-siege). |
| **🌟 [Tower evolutions](docs/TD_EVOLUTIONS.md)** | Preview a tower’s special upgrade in the build menu, then unlock a new ability and a unique model at rank 10. |
| **💥 [Tower Defense sabotage](#tower-defense-versus)** | Spend metal between waves to send extra enemies down a rival’s lane. |
| **🗺️ [Strategy library](docs/STRATEGY_LIBRARY.md)** | Compare public duel openings by map, follow expansion and combat over time, and explore common strategies. |
| **🗺️ [Shared map cache](docs/UNRAID_DEPLOY.md#optional-shared-map-cache)** | Preload, verify and repair shared server maps from Infrastructure or the CLI. |
| **📊 [Replay analysis](docs/STRATEGY_LIBRARY.md#autonomous-collection)** | Administrators can schedule public duel analysis, monitor map coverage and prioritise highly rated players during idle periods. |
| **📊 [Match history](#match-history)** | Filter combined results, compare recent win rates and open local scoreboards or public BAR replays. |
| **💬 [In-game reports](#in-game-reports)** | Send feedback from the battlefield with match context attached. |
| **🏠 [Self-hosted lobbies](#custom-multiplayer-lobby)** | Let several groups prepare games at once and run matches in parallel when server slots are available. |
| **🚀 [Browser launch](#join-a-match)** | Launch or rejoin from a web lobby. The launcher fetches missing maps and custom match content in an isolated cache. |
| **🔔 [Desktop compatibility](docs/DESKTOP.md#game-settings-and-compatibility)** | See which features need an update when you connect to the lobby. |
| **🖥️ [Desktop profiles](#desktop-beta)** | Save separate settings for supported modes, including Scavenger Siege and The Forty-First Answer. |

---

## Custom Factions

Bring **Dust Column**, **The Order of the Last Toll**, **The Pelagic Assembly** and **The Union of Independent Appliances** into the same match alongside Armada and Cortex. In Standard, you can also enable Legion. Each has its own commander, factories and build tree.

Open the [Field guide](docs/FIELD_GUIDE.md) beside your name after signing in or beside **Copy Link** in a room to explore each army and follow their factory build menus. In Desktop, drag the guide window to a second monitor to keep it visible during a match.

### Illustrated faction guides

| Commander | Faction and story | First build order |
| :---: | :--- | :--- |
| <img src="mutators/units/zzz_column_marshal/unitpics/zzz_column_marshal.png" width="80" alt="" /><br>Column Marshal | **[Dust Column](docs/DUST_COLUMN.md)**<br>Follow the first convoy across Kharif and meet the recovery crews who kept it moving for 43 years. | Open with a **Motor Pool** for fast raids. Train a Field Worker to build an Arsenal, then a Siege Engineer to raise a Foundry.<br>[Your first match](docs/DUST_COLUMN.md#your-first-match) · [Compare openings](mutators/units/zzz_column_marshal/README.md#opening-routes) |
| <img src="mutators/units/zzz_votive_commander/unitpics/zzz_votive_commander.png" width="80" alt="" /><br>High Cantor | **[The Order of the Last Toll](docs/ORDER_OF_THE_LAST_TOLL.md)**<br>Hear the bells of Saint Vesper and discover why its workers are still on duty after six centuries. [Play the campaign](#the-forty-first-answer) | Open with a **Chapel** and pair Hushers with Cantors to stop raiders. Train a Deacon to build a Forge, then a Prelate to raise a Basilica.<br>[Your first match](docs/ORDER_OF_THE_LAST_TOLL.md#your-first-match) · [Compare openings](mutators/units/zzz_votive_commander/README.md#choose-a-production-route) |
| <img src="mutators/units/zzz_pelagic_commander/unitpics/zzz_pelagic_commander.png" width="80" alt="" /><br>The Harbourmaster | **⚓ [The Pelagic Assembly](docs/PELAGIC_ASSEMBLY.md)**<br>Read [The Thirteenth Lamp](web/src/atlas/pelagic.md) to discover how a mining platform won a vote and a fleet went ashore to settle a debt. | Start with a **Slipway**. Launch Mudskippers, use a Tender to build a Pressure Dock, then send an Architect to raise a Leviathan Gantry.<br>[Your first match](docs/PELAGIC_ASSEMBLY.md#your-first-match) |
| <img src="mutators/units/zzz_union_foreman/unitpics/zzz_union_foreman.png" width="80" alt="" /><br>The Foreman | **🔌 [The Union of Independent Appliances](docs/UNION_OF_INDEPENDENT_APPLIANCES.md)**<br>Meet the [two Junes](docs/UNION_OF_INDEPENDENT_APPLIANCES.md#the-two-junes) and find out why a seaside factory went to war over a microwave door catch. | Open with **White Goods**. Make a Tow Truck, then run a line of Spin Cycles to build up speed.<br>[Your first match](docs/UNION_OF_INDEPENDENT_APPLIANCES.md#your-first-match) · [Production lines](docs/UNION_OF_INDEPENDENT_APPLIANCES.md#production-lines) · [All 108 models](mutators/units/zzz_union_foreman/source/README.md) · [Combat checks](docs/UNION_COMBAT.md) |

### Enable custom factions

1. Create a **Standard**, **Hell Raptors**, **Glasswake** or **Scavenger Siege** lobby. As host or editor, open the lobby settings.
2. Under **Extra factions**, turn on any combination of factions. In Standard, all four support Quick Start and its first factory discount.
3. After launch, choose your faction in the pregame picker before pressing **Ready**. A single extra faction appears as **Dust**, **Order**, **Pelagic** or **Union**. With several enabled, the picker shows their full names. Use the arrows above the list to change pages. Bots and **Random** use only stock factions.

Hell Raptors and Glasswake keep their usual opening rules and only allow complete factions. In Standard and Scavenger Siege, use [Tier Start](#tier-start) to begin with an advanced base. To keep Dust Column troops exclusive in those modes, leave the separate **Dust Column** group off under **Custom Units**. Enabling individual units there also lets stock builders produce them.

---

## 🖥️ Web Lobby Showcase

### Custom Multiplayer Lobby

Use **Create lobby → Standard** to open a room on your [own server](#-quick-start-docker--host). Several groups can set up rooms at once. Check the lobby browser for available game servers before starting a match.

Choose a map, draw start zones, tune the rules and add `BARb` bots to fill open slots. Give a friend editor permissions to share setup duties. Spectators can join while the match is running.

<p align="center">
  <img src="docs/images/webui-custom-lobby.png" alt="Within Reason Standard Lobby with Supreme Isthmus startbox editor and 4v4 roster" width="100%" />
</p>

### Custom units and buildings

In a Standard lobby, open **Game Rules & ModOptions → Manage Custom Units**. Enable a group or search for a single unit. For example, enable **Prism Vanguard** and open **Options** to change its cost, choose T1 or T2 factories, or let commanders build it directly.

### Tier Start

In a Standard or Scavenger Siege lobby, open **Tier Start**, choose **T2**, **T3** or **T4** and set **Economy Scale** from 0.5× to 3×. Selecting T4 enables its required economy buildings. Choose **Bots**, **Vehicles** or **Air** on your player slot, or leave it on **Auto**. **Sea** is available at T2 only. Quick Start pauses while Tier Start is on.

Your branch determines the first factory. [Custom factions](#custom-factions) get their own builders and production lines. Dust Column’s ground branches share the Arsenal at T2 and add the Foundry at T3. The Order’s ground branches share the Forge and add the Basilica. The Assembly shares its Slipway and Pressure Dock between ground and sea, then adds a Leviathan Gantry on land. The Union uses Power Tools for bots and Cold Chain for vehicles, then adds the Test Kitchen. Air starts get their own air factories and the same T3 heavy factory. T4 adds the shared economy upgrades.

### Start zone editor

Select a team in the Standard lobby’s map panel. Drag on the map to draw a rectangle, or hold **Shift** and drag to trace a custom boundary. Repeat for the other teams. Where available, **Official Map Layouts** gives you a starting point.

### Water and lava planner

Open **Water / Lava** beside the Standard lobby map. Scrub through the tide to see which starts flood, then check whether your units can still cross. Anyone can preview changes privately. Only the host or an editor can select **Apply to Lobby**.

### Server presets

Under **Game Rules & ModOptions → Server Presets**, choose **Save Preset**, name the setup and click **Save Current Setup**. In a later lobby, select the saved name and click **Apply Preset**. Use **Import Chobby JSON** to bring in existing BAR lobby presets.

### Time-Travel Replay Resume

Choose **Create Lobby → Continue a game → Resume Replay** and upload a compatible `.sdfz` file or paste a `bar-rts.com/replays/<id>` link. Find a battle on the activity chart, check the tactical minimap and use **Jump -15s** in the event feed to rewind before the action. Assign the commander slots to friends or `BARb` bots and play from that point.

<p align="center">
  <img src="docs/images/webui-replay-resume.png" alt="Within Reason Replay Resume Lobby with activity graph, 2D tactical minimap, and synchronized events" width="100%" />
</p>

---

## Arms Race

![Scouts and tanks advance ahead of a giant artillery walker](web/public/arms-race.webp)

Choose **Create lobby → Arms Race** and pick a map. Fill **2–16 slots** across at least two opposing sides. Bots count toward the limit. For PvP, put friends on opposite sides. For co-op, join the same side and add `BARb` bots to the other.

**Destroy all enemy commanders to win.** Choose Armada, Cortex or Legion. Everyone opens at T1 with stock BAR units. [Tier Start](#tier-start) and custom units are off. The game clock unlocks technology for everyone at once. You still need the right builders, factories and resources.

| Game time | New technology | Choose one bonus |
| --- | --- | --- |
| 0:00 | Infantry, scouts, basic vehicles and ships | First choice at 5:00 |
| 5:00 | Heavy armour and aircraft | Metal income, mobile unit health or sight range |
| 10:00 | Advanced constructors, shields and anti-nuclear defenses | Build power, energy income or building health |
| 15:00 | Experimental units and naval flagships | Cheaper experimentals, faster shield recharge or longer weapon range |
| 20:00 | Nuclear weapons and strategic artillery | Building weapon damage, metal income or faster mobile unit reloads |
| 25:00 onward | Everything, including the largest long-range cannons | Weapon damage, health or build power |

### Era bonuses

At each transition, the **Arms Race** panel opens in the upper right. Select a bonus and confirm to keep it for the rest of the match. Allies choose independently and bots pick automatically.

Click the panel header to collapse it during a fight, or drag the header to move it. Pending choices never expire. Reopen the panel to make them in order, then review the full schedule and your upgrades.

At **15:00**, for example, an ally holding the defensive line can pick **Shield Capacitors** to recharge active shields faster. You can take **Mass Production** to spend 15% less metal and energy on experimental reinforcements.

---

## Solo and Co-op PvE

Choose **Create lobby** and select a mode. You can start alone or invite friends to defend together. The server sets up the enemy and sends everyone the rules and in-game panels automatically.

### The Forty-First Answer

Forty workers report for duty. The bell sounds and a forty-first suit steps off the rack. Nobody is inside. Follow Deacon Mara Venn and the [Order of the Last Toll](docs/ORDER_OF_THE_LAST_TOLL.md) through nine missions to find out where it’s going.

1. Update to [launcher](#join-a-match) **0.5.0 or later** on each player’s computer. Desktop needs a release that bundles this launcher. Until that release is available, use the [updated lightweight launcher](#optional-lightweight-launcher) if your server offers it.
2. Choose **Create lobby → Last Toll**. Under **Mission**, start with **01 · Present**. The briefing shows the opening order, terrain and map download size. Each mission fixes the map, starting positions, faction and enemies.
3. Launch solo or invite one friend. Each player commands a High Cantor and builds a separate base. Either player can advance the shared objectives. Keep at least one High Cantor alive.
4. Each mission is a separate match. On servers with accounts, victory unlocks the next mission for each commander connected at victory. After the closing scene, select **Return to lobby**. Choose a **Mission** the host and all commanders have unlocked. Spectators can watch any chapter without earning progress.

Use **Voice** during the opening or in **Log** to switch spoken dialogue on or off. Captions stay visible. [Campaign audio](docs/ORDER_CAMPAIGN_PRODUCTION.md#dialogue-and-voice-cues) uses the master and interface volume controls.

[Progress](docs/ORDER_OF_THE_LAST_TOLL.md#unlocking-missions) stays with your account on that server. Wins from before progress tracking began don’t count. Servers without accounts keep all nine missions open.

[First mission tips and controls](docs/ORDER_OF_THE_LAST_TOLL.md#the-forty-first-answer) · [Full story and cast, with spoilers](docs/ORDER_CAMPAIGN.md)

### Hell Raptors

![A Raptor queen and her swarm charge a line of automated guns](web/public/hell-raptors.webp)

Defend the west and **kill every queen** before your last allied commander falls. New lobbies start on **Normal** with eight minutes of grace, 3× waves and 12 Epic queens. Choose **Easy** for eight queens, 50% extra income and 50% faster construction.

- **Build your economy.** Advanced constructors can build T3 and T4 economy buildings on every preset. For a game without metal extractors, enable [Conversion only](docs/HELL_RAPTORS.md#economy) in Match settings.
- **Fortify the west.** Use the grace period to build your economy and cover the approaches with overlapping defenses. Leave room for flak to stop gunships and bombers.
- **Watch queen anger.** The Hell Raptors panel shows the next bonus wave. Destroying hives can bring the queens out early, so coordinate raids with your allies.
- **Spend your own support charge.** Each defender can choose **Repair** for damaged units and buildings or **Supply** for up to 500 metal and 5,000 energy. A full charge takes 100 seconds.

The [Hell Raptors guide](docs/HELL_RAPTORS.md) covers all five presets, six bonus waves and how to save a custom setup.

### Glasswake

![The living reef approaches](web/public/glasswake.webp)

Defend the center with up to seven allies and **destroy the Crown** in the final wave. Choose **Calm**, **Surge** or **Tempest** and a match length of **6, 10 or 14 waves**. Each player starts with their own commander and economy. Pick an open land map such as the default, Comet Catcher Remake 1.8. Deploy together in the central zone and spend the first three minutes building a base.

- **Read the forecast.** Click the incoming wave to see where it will appear. Waves arrive every 90 seconds, even if enemies remain. Use splash damage against Skips, concentrate fire on shielded Bulwarks, flank long-range Bells and build anti-air against Kites.
- **Vote for support.** In the 30 seconds before each wave after the first, choose supplies or repairs. Supplies give each living team 300 metal and 3,000 energy up to storage limits. Repairs restore up to 35% of maximum health to finished units and buildings. Ties grant supplies.
- **Hunt the Crown.** The final wave arrives at 10:30, 16:30 or 22:30 for 6, 10 or 14 waves respectively. Click the boss panel to locate the Crown. When its resonance attack marks a commander, move out of the red circle within five seconds. Destroy the Crown while at least one allied commander survives.

The server packages [the mode](mutators/glasswake/) automatically. The optional `npm run verify:glasswake` harness needs a local BAR installation with Comet Catcher Remake 1.8 and runs headless scenarios in `.test-sandbox/`. To regenerate the five models and their portraits, run `python3 scripts/glasswake/build.py` with NumPy and Pillow installed.

### Scavenger Siege

![Scavenger Siege banner showing a purple siege walker and its escort](web/public/scavenger-siege.webp)

Hold back the Scavengers and **destroy all bosses** to win, or choose **Endless** to face a harder invasion after each victory. Pick a map with room for two start zones and select a preset. Everyone joins the defending side.

| Preset | What to expect |
| --- | --- |
| Outpost | Six minutes to build, boosted income and lighter enemies. A good first solo run. |
| Siege | Normal difficulty, all four special strikes and one boss. |
| Onslaught | Double waves, faster building and two armored bosses. |
| Foundry | 10,000 metal and energy, construction help and Scavenger tech against three bosses. Nukes are disabled. |
| Endless | Each boss victory brings a harder invasion. See how long your team lasts. |

Use **Edit settings** to change the grace period, waves, boss count and health, economy, weapons and defenses. The lobby estimates boss arrival based on your settings. Destroying beacons can bring the fight forward. **Share Siege rules** saves a JSON file you can load in another Siege lobby. Maps, start positions, Tier Start, extra factions and custom units stay with the room.

**Watch the anger meter.** Extra strikes can arrive at 15% (raiders), 35% (gunships), 55% (artillery) and 80% (heavy walkers). Each enabled strike gives 30 seconds of warning. Click **Focus** to see the approach, drag the panel by its title, or collapse it to leave just the timers. Disabling all extra strikes leaves BAR's regular waves active.

**Spend salvage together.** Defender kills fill a shared meter. Each active defender gets one changeable vote during a 20-second window. Supply gives each surviving team up to 300 metal and 3,000 energy, limited by storage. Repairs restore up to a quarter of maximum health to each finished unit and building. Ties go to Supply. You can earn the next reward during the one-minute cooldown.

The setup takes inspiration from the [NuttyB CE configurator](https://nuttyb-community.github.io/nuttyb/configurator). Within Reason validates the settings and distributes the mode and HUD with the match. No lobby commands or separate widget installation are needed.

For a local mechanics check with BAR and Full Metal Plate 1.7 installed, run `npm run verify:scav`. The isolated scenario accelerates the game, protects the defender and scripts the first kills to test the vote, strike orders and boss health.

---

## 🛡 Tower Defense

A swarm is rounding the last bend. Your lasers are busy, the next wave is airborne, and you have just enough metal for one more tower. **Do you buy flak now and trust your EMP to stop the swarm?**

Choose **Tower Defense** when creating a lobby. Start with **Co-op** to share metal and lives, or switch to **Versus** to see who can hold a lane the longest.

<p align="center">
  <img src="docs/images/td-routes.svg" alt="Five Co-op routes, including Dual Merge with two entrances and a shared exit, alongside a four-player Versus example" width="100%" />
</p>

**Building in any TD mode.** Select a tower and click to place one, or drag horizontally or vertically to preview a row. Green spaces are ready to build. Red spaces are blocked or over budget. Check the cost above the tower bar, then release to build from the starting end. Hold **Shift** to keep the tower selected or press **Esc** to cancel.

**Evolving a tower.** At rank 10, combat towers deal four times their starting damage and detectors cover a wider area. Select a max-rank tower and choose **Evolve** to unlock its special upgrade for twice its original build cost. [Compare all 21 evolutions](docs/TD_EVOLUTIONS.md). Evolutions are on by default in Co-op and Versus.

### Co-op · Make every shot count

For a first run, try **Serpentine → Quick 15 → Normal**. You start with **600 metal and 20 shared lives**. Put a Light Laser between two stretches of track so it can fire on the same enemies twice. Towers earn XP by dealing damage, and you can spend metal to rank them up sooner.

- **Build for the bend.** On Dual Merge, two streams of enemies join on the middle straight. A Gauntlet Plasma there can hit both groups with the same salvo.
- **Read the next wave.** Pick from 14 built-in towers. Save a spot for anti-air, and cover blind spots with a Sensor Beacon before cloaked enemies arrive.
- **Rescue a bad wave.** EMP Strike stuns a crowd. Juno Pulse reveals cloaked enemies and slows them down. A well-timed cast can save the five lives a single boss would cost you.
- **Set the pace.** Use Manual prep to plan together, or race the timer for an early-send bonus. Once you’ve beaten Quick 15, try Standard 30 or find out where your build breaks in Endless.

In co-op, the host can choose **Live director** in Tower Defense Settings. It starts off. Observe only shares wave stats. Manual and Adaptive allow changes to enemy health two waves ahead. Adaptive considers wave duration, enemy progress, tower damage and available metal. During a wave, defenders can vote /directoreasy or /directortough. Any defender can type /directorstop to freeze the current target for the rest of the game. See the [director guide](docs/LIVE_DIRECTOR.md).

### Tower Defense Versus

**2–16 players. Identical waves. Last defender standing wins.** At launch, Full Metal Plate 1.7 gets one lane per defender. Spectators take no space. Shorter rows sit in the center, and a full lobby fills a 4×4 grid. Lanes stay in place after eliminations.

Each defender has their own lives, metal, towers and ability cooldowns. Clear your lane early and you can spend your wave bonus while your rivals scramble. The shared prep timer starts when every surviving lane is clear. Build along the two inner strips or cover the first and last straights from the outer terraces. Each lane has 40 buildable tiles at every player count. Versus uses the built-in towers and creeps.

<p align="center">
  <img src="docs/images/td-versus-settings.png" alt="Versus lobby settings with the optional Allow sabotage checkbox enabled by the host" width="100%" />
</p>

**Sabotage is off by default.** If the host enables it, use **Send Sabotage** during prep to send extra enemies down a rival’s lane. With 100 metal left, you could buy an 85-metal Light Laser or send three Pawns for 60. You can’t afford both.

Each player can send one group per wave, and each lane can receive up to two. Extra enemies cost lives if they slip through and pay no bounty if killed. At zero lives, click a survivor in the standings to watch their lane. If the last defenders fall together, they draw. While enemies remain in an active wave, the last defender must survive up to one more second to win.

### 🎪 Skyfair · The parade fights back

Choose **Co-op → Play Skyfair** for a Quick 15 run on **Whaletail Pier**. Seven carnival towers face twelve clockwork floats. The catch? Some floats split when destroyed. Pop the Grand Whale on wave 15 and out roll two Clamps. Each Clamp then splits into two Pips.

<p align="center">
  <img src="docs/images/skyfair-roster.png" alt="Six of Skyfair’s seven tower models and twelve enemy floats, from the tiny red Pip to the wheeled Grand Whale" width="100%" />
</p>

Put a **Confetti Mortar** near the first hook so the smaller floats have a long way to go. Get a **Kite Reel** ready before the first flyers arrive on wave 8. Save 780 metal for a Sky Lance to hit tougher flyers at long range.

<details>
<summary><b>Explore Whaletail Pier and the original Skyfair concept art</b></summary>
<br />

<p align="center">
  <img src="docs/images/skyfair-pier.svg" alt="Whaletail Pier tactical map showing the entry hook, central firing terrace and final stretch to the exit" width="85%" />
</p>
<p align="center">
  <img src="docs/images/skyfair-concept.png" alt="Early Skyfair concept art for the Spring Needle, Confetti Mortar, Lantern House and three fabric floats" width="100%" />
</p>

</details>

---

## 🏆 Summoner's Rift MOBA Mode

A full-featured 5v5 MOBA mutator (`mutators/moba-rift/`) built natively for Beyond All Reason — automatically packaged and synced to players when a MOBA lobby launches.

<p align="center">
  <img src="docs/images/webui-moba-lobby.png" alt="Within Reason 5v5 Summoner's Rift MOBA Lobby with Blue and Red lane assignments" width="100%" />
</p>

With BAR and Rifted_V2 installed, run `npm run verify:moba` to exercise every class in isolated headless matches. To test specific champions, pass their IDs as in `npm run verify:moba -- reaper tempest marshal`. The verifier checks ability effects, progression, respawns, wards, and shop transactions in `.test-sandbox/moba/`. Use `npm run verify:moba -- --match 0` for a [full 5v5 bot match](docs/MOBA_BALANCE.md) and `--match 1` to swap sides.

### Key Gameplay Systems
- **Seven champions** evolve from level 1 to 10. Each has its own model, passive stats, and two active abilities. All champions can place stealth wards with `E`, recall to the fountain with `B`, and fire the D-Gun with `R` from level 4.
- **Clean MOBA Combat:** Commander death explosions and craters are disabled (`explodeas = ""`) and corpse reclaim gold is stripped so teamfights play cleanly without accidental map-wiping blasts.
- **Gold and mana** use metal and energy. Earn gold from last hits, turret plating and shutdowns.
- Press **P** anywhere to browse the **Fountain Shop**. Filter the 16 illustrated items by category or choose Recommended for your champion's build. Right-click a shop item to pin it, then hover another to compare.
- At the fountain or while waiting to respawn, click an item to buy it. Click one of your six equipped items in the shop or right-click its action bar icon to sell for 70% of its price. Oracle Sweeper activates immediately and takes no slot.
- Try **Ember Lance** for a charged hit against enemy commanders, **Storm Prism** for direct Q and W damage, or **Aegis Shield** for extra protection when low on health. Vector Jets, Field Kit, Signal Array and Chrono Drive add movement, recovery, vision and cooldown options.
- Turrets keep damage between pushes. Late waves gain extra health and damage every three minutes after the 30-minute mark, up to 60 minutes.
- **Full Objective & Jungle Loop:** 3 lanes with Melee/Caster/Cannon/Super minion waves, Early Fortification on Outer Turrets, Respawning Inhibitors, 12 mirrored Jungle Camps (Blue/Red Buffs, Gromp, Wolves, Raptors, Krugs), Scuttle Crab Vision Shrines, Rift Herald, Elemental Drakes, and Baron Nashor.
- **Role-Aware Bot AI:** Bots autonomously pick classes, clear Top/Jungle/Mid/Bot/Support roles, buy items in Fountain, dodge turret aggro, contest Drake & Baron, and push lanes — supporting 1v1, 3v3, 5v5, or mixed human + bot games.

| Champion | Q | W |
| --- | --- | --- |
| Marksman | Overclock shortens reloads. | Tactical Dash boosts movement speed. |
| Juggernaut | Seismic Slam damages and slows nearby enemies. | Iron Bastion cuts incoming damage and boosts speed. |
| Battle Mage | Arcane Nova damages enemies around you. | Phase Blink moves you forward across walls. |
| Vanguard Support | Nano-Mend Pulse heals nearby allied commanders and yourself. | Aegis Barrier protects and speeds up the group. |
| Reaper | Cull hits harder as enemies lose health. | Blood Rush boosts movement and shortens reloads. |
| Tempest | Icefall strikes ahead after 0.8 seconds, damaging and slowing enemies. Face your target before casting. | Frost Step blinks forward and damages enemies where you land. |
| Marshal | Rally shortens reloads for you and nearby allied commanders. | Reprisal damages nearby enemies and heals you for each hit, up to 16% of your maximum health. |

<p align="center">
  <img src="docs/images/moba-champions.png" alt="7 BAR MOBA Class Champion Commanders in Blue and Red variants" width="100%" />
</p>

<details open>
<summary><b>🐉 Jungle Monsters, Epic Bosses & Monumental Structures (True 1:1 World Scale)</b></summary>
<br />

<p align="center">
  <img src="docs/images/moba-jungle-epics.png" alt="True 1:1 world-scale lineup comparing Champion vs Murk Wolf, Blue Buff, Red Buff, Rift Herald, Elemental Drake, and Baron Nashor" width="100%" />
</p>

<p align="center">
  <img src="docs/images/moba-structures.png" alt="True-to-scale lineup of Stealth Ward, Inhibitor, T1-T3 Turrets, Nexus Turret, Nexus, and Fountain Sanctuary" width="100%" />
</p>

</details>

<details>
<summary><b>🗺️ Rifted_V2 Tactical Map & In-Game Action Bar / Item Shop Preview</b></summary>
<br />

<p align="center">
  <img src="docs/images/moba-picker.png" alt="Seven-class champion picker with Tempest selected for preview" width="100%" />
  <img src="docs/images/moba-hud-shop.png" alt="Fountain shop and Reaper action bar" width="100%" />
  <em>Widget previews rendered with simulated match data.</em>
</p>

<p align="center">
  <img src="docs/images/moba-rift-map.jpg" alt="Rifted_V2 tactical layout showing lanes, turrets, inhibitors, jungle camps, Baron pit, and Drake pit" width="760" />
</p>

</details>

---

## 🏗 Architecture

See the [contributor guide to the codebase](docs/ARCHITECTURE.md) to follow a lobby change through the server, game engine and clients.

```mermaid
flowchart LR
    subgraph Clients["Players (Windows & Linux)"]
        Browser["Web Browser\nLobby UI + Live WS"]
        Launcher["Desktop or lightweight launcher (Go helper)\nwithin-reason:// URI Handler\nIsolated Map & .sdz Cache"]
        StockBAR["100% Stock BAR Client\n(Original install read-only)"]
    end

    subgraph Server["Within Reason Server (Docker / Linux Host)"]
        WebAPI["Node + Express + WS Server\n.sdfz Analyzer · Catalogs · Presets\nServer-Composed .sdz Mutators"]
        Dedicated["Patched spring-dedicated\n(Recoil 2026.09.03)\nSyncBarrier · Replay Catch-Up · Live UDP"]
        AI["Sharded spring-headless Pool\nBARb Skirmish & Lua AI Workers"]
    end

    Browser <-->|"HTTPS + WSS via proxy to HTTP/WS on 8453"| WebAPI
    Browser -->|"within-reason://join"| Launcher
    Launcher -->|"Fetch payload & .sdz"| WebAPI
    Launcher -->|"Launch isolated"| StockBAR
    StockBAR <-->|"Game traffic (8452+/UDP)"| Dedicated
    WebAPI <-->|"Autohost UDP"| Dedicated
    Dedicated <-->|"Local UDP"| AI
```

| Directory | Responsibility |
| :--- | :--- |
| [`server/`](server/) | Express + WebSocket lobby server, pure-TS `.sdfz` analyzer & tactical preview extractor, BAR map/ModOptions catalog services, dynamic `.sdz` mutator packager, and `MatchRunner` process orchestrator. |
| [`web/`](web/) | Zero-framework TypeScript + Vite SPA for hosting/joining rooms, map & startbox polygon editing, ModOptions/custom-unit configuration, replay scrubbing, and live match telemetry. |
| [`shared/`](shared/) | Shared TypeScript protocol contracts for REST, WebSockets, room state, and launcher payloads. |
| [`engine-patch/`](engine-patch/) | Minimal C++ patch to `spring-dedicated` (`recoil_2026.09.03`) for frame-exact `.sdfz` packet-cache seeding, `SyncBarrier` handoff, dynamic player/spectator names, and mid-game reconnects. |
| [`desktop/`](desktop/) | Electron app with the Go launcher, engine installation, local games, LAN duels and replay playback. |
| [`launcher/`](launcher/) | Zero-dependency Go binary (`windows/amd64` + `linux/amd64`) implementing `within-reason://` URI registration, read-only BAR detection, isolated `pr-downloader` caching, and `.sdz` syncing. |
| [`mutators/`](mutators/) | Drop-in custom units & buildings under [`mutators/units/`](mutators/units/) (see [Agent & Contributor Guide](docs/CUSTOM_UNIT_AGENT_GUIDE.md)) plus [Arms Race](mutators/arms-race/), the [Last Toll campaign](mutators/last-toll/), Glasswake, Tower Defense, MOBA, Tier Start and telemetry. |
| [`ai-worker/`](ai-worker/) | Headless LuaUI worker widget for sharded `BARb` AI takeover and mid-match coordination. |

---

## 🚀 Quick Start (Docker & Host)

Players sign in by email and choose a display name at signup. Names can repeat. The server assigns a permanent player ID. Sign up first, then use the admin token at `/#admin` → Accounts to grant yourself permissions. Enable **Can host** to create rooms. **Admin** grants portal access separately. Both start off. Choose an [email provider](#account-email-delivery) before starting. See [account setup and migration](docs/UNRAID_DEPLOY.md#player-accounts-and-email-sign-in) before upgrading.

Occupied waiting lobbies warn after 25 minutes of inactivity and close after 30. Empty waiting lobbies have a separate timeout, 15 minutes by default.

### Option A — Docker / GHCR (Recommended for Servers & Unraid)

Create a private environment file with `WITHIN_REASON_HOST_SECRET`, `WITHIN_REASON_ADMIN_TOKEN`, `WITHIN_REASON_EMAIL_FROM` and the [email provider settings](#account-email-delivery). Use separate random secrets.

Prebuilt images with the patched `spring-dedicated`, Recoil runtime, Node server, Web UI, and Windows/Linux launchers are published automatically to GitHub Container Registry:

```bash
docker run -d \
  --name within-reason \
  --restart unless-stopped \
  -p 8453:8453/tcp \
  -p 8452:8452/udp \
  -v /path/to/within-reason-data:/data \
  -e BAR_HOST_IP="<your-public-ip-or-domain>" \
  --env-file /path/to/private.env \
  ghcr.io/mawoodmain/within-reason:latest
```

- **Ports:** Expose `8453/TCP` behind HTTPS (e.g. Nginx reverse proxy with WebSockets) and port-forward **`8452/UDP`** on your router for single-server BAR gameplay connections (default `WITHIN_REASON_MAX_GAME_SERVERS=1`).
- **Multi-Lobby Port Range:** By default each concurrent game server uses one sequential UDP port starting at `BAR_HOST_PORT` (`8452`). For example, setting `WITHIN_REASON_MAX_GAME_SERVERS=5` uses **UDP `8452–8456`** (`-p 8452-8456:8452-8456/udp` or `network_mode: host`); forwarding **UDP `8452–8460`** on your router leaves headroom to scale up without updating router rules.
- **Unraid NAS:** See the step-by-step Unraid + Nginx Proxy Manager guide in **[docs/UNRAID_DEPLOY.md](docs/UNRAID_DEPLOY.md)**.

### Option B — Run Directly on a Linux Host

Use Node 26 (also tested with 22.22), npm, Go 1.22+ and a BAR installation with the matching Recoil engine and game content. See the [Dockerfile engine builder](Dockerfile) for native build dependencies. Run these commands from the repository root.

```bash
# Build the patched dedicated server, or export BAR_DEDICATED_BIN to an existing build
bash engine-patch/scripts/setup-recoil.sh
bash engine-patch/scripts/build-dedicated.sh

# Install dependencies and build the web UI, server and launchers
npm ci
npm run build
bash launcher/scripts/build-all.sh

# Export WITHIN_REASON_ADMIN_TOKEN, WITHIN_REASON_EMAIL_FROM and your email provider settings.
# Start the lobby server (pass your public IP/DDNS for friends, or 127.0.0.1 for local testing)
bash scripts/start-host.sh --host-ip "<your-public-ip-or-ddns>"
```

Unless you supply a host secret, `start-host.sh` generates one and reuses it from `~/.within-reason/host-secret`. It checks standard Linux BAR locations or accepts `--bar-dir`. For public access, put the printed HTTP endpoint behind an HTTPS proxy with WebSocket support. Share the HTTPS room link.

### Optional privacy notices

Account-enabled servers can publish their own versioned policy at `/privacy` through the admin portal or API. Players are prompted only after publication takes effect. See [privacy notices and optional adult declarations](docs/PRIVACY_NOTICES.md).

### BAR username

Open **Account** in the room browser, enter your **BAR username** and select **Save**. Clear the field and save again to remove it. Select **View career** to see your public BAR player ID, ratings and [match history](#match-history). Names are unverified and can repeat. The server finds a unique case-insensitive match and remembers the numeric ID across BAR renames. Changing or removing the name clears its cached profile.

When you visit the lobby browser or combined history, the server checks for fresh public data if the cache is over an hour old. It sends the canonical BAR name to BAR’s replay service. It stores up to 1,000 recent public matches per linked account. The four rating cards use public seasonal leaderboard entries when available, then dated pre-match skill from the latest eligible public replay. A dash means no rating was found. No results are sent back to BAR.

### Skill balancing

In two-team Standard rooms, hosts and editors can choose **Balance by skill**. The server pairs similarly rated players and distributes each pair across teams. Recent decided Standard games against humans count toward the estimate. For the first ten results, a BAR rating from the last 90 days can contribute up to two results’ worth of initial influence. Unknown players start neutral. **Balance Teams** still distributes seats by count.

### Account email delivery

The server sends sign-in and account deletion codes through one provider. **Resend is the default**. Existing installations can keep their sending-only `RESEND_API_KEY` and `WITHIN_REASON_EMAIL_FROM` on a verified domain.

For **SMTP**, add these settings to the private environment file used by Docker, the Compose project's private `.env`, or the environment exported to the Linux server. Replace the examples with your relay's submission settings. SMTP needs no Resend key.

```dotenv
WITHIN_REASON_EMAIL_PROVIDER=smtp
WITHIN_REASON_EMAIL_FROM=signup@auth.example.com
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=signup@auth.example.com
SMTP_PASSWORD=replace-with-relay-password
```

Use a bare sender address authorized by the relay. Follow its instructions for domain verification and SPF/DKIM. Use a sending-only account or app password where available. Keep the file private and out of Git. Omit both credentials only for a relay that authorizes the host by network address. Restrict that relay to trusted clients.

Allow outbound TCP to the relay. Port 465 uses implicit TLS. Every other port, including the default 587, requires STARTTLS. Use a hostname matching the relay certificate. Plaintext delivery is unsupported.

**Test before opening sign-in.** With the server variables exported, run the following from the checkout. For Compose, use the second command instead after starting the service.

```bash
WITHIN_REASON_EMAIL_TEST_TO=you@example.com npm run verify:email
docker compose exec -e WITHIN_REASON_EMAIL_TEST_TO=you@example.com within-reason node /app/server/dist/src/email/verify.js
```

SMTP sends a dummy code to the specified inbox. Resend always uses its simulator at `delivered@resend.dev`. Neither creates a login challenge. Check the inbox or simulator event, then sign in through the lobby. If delivery fails, check DNS, outbound access, TLS mode, credentials and sender permissions. If the relay accepted the message, check its queue, bounces, quota and the recipient's spam folder.

**Switch providers or rotate credentials** between matches. Update the private settings, restart the Linux service with the new environment or recreate the container (`docker compose up -d --force-recreate within-reason` for Compose), and repeat the check before revoking old credentials. Restarting invalidates pending codes. The server never switches providers automatically. To roll back, restore the previous provider and credentials and repeat the restart and check.

<details>
<summary><b>⚙️ Environment Variables Reference</b></summary>

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `8453` (Docker) / `3000` (local) | HTTP + WebSocket server port |
| `BAR_HOST_PORT` | `8452` | First UDP port for `spring-dedicated` (`8452`..`8452 + maxServers - 1`) |
| `BAR_HOST_IP` | Loopback in Compose, detected LAN address in `start-host.sh`, request hostname otherwise | Public IP/hostname sent to players' launchers for UDP connect |
| `WITHIN_REASON_HOST_SECRET` | Required by Compose, generated by the host script if unset | Private cookie signing key. Rotate any previously shared value. |
| `WITHIN_REASON_DIAGNOSTICS_TOKEN` | *(disabled)* | Independent random bearer secret for read-only diagnostic summaries (at least 32 characters) |
| `WITHIN_REASON_DIAGNOSTICS_DETAIL_TOKEN` | *(disabled)* | Separate secret only for trusted per-match investigations. These records may be identifiable. |
| `WITHIN_REASON_CAMPAIGN_REVIEW_KEY_SHA256` | *(disabled)* | Independent verifier for [mode-scoped censored replays and feedback](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#full-censored-campaign-replays). |
| `WITHIN_REASON_ADMIN_TOKEN` | *(required)* | Bootstrap and recovery access to the admin portal and machine API |
| `WITHIN_REASON_EMAIL_PROVIDER` | `resend` | Choose `resend` or `smtp` |
| `RESEND_API_KEY` | Required for Resend | Sending-only key for account email |
| `SMTP_HOST` | Required for SMTP | Relay hostname without a URL scheme or port |
| `SMTP_PORT` | `587` | TLS on 465, required STARTTLS otherwise |
| `SMTP_USER`, `SMTP_PASSWORD` | Unset | Supply both for authenticated submission |
| `WITHIN_REASON_EMAIL_TEST_TO` | Required for SMTP checks only | Test inbox passed to the verification command |
| `WITHIN_REASON_EMAIL_FROM` | *(required)* | Sender address on a verified domain |
| `WITHIN_REASON_ACCOUNTS_DB` | `/data/accounts.sqlite` (Docker) | Persistent account and session database |
| `WITHIN_REASON_ARCHIVE_MAX_GB` | `10` | Rolling match archive budget in GiB. See [retention and pinning](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#diagnostic-and-feedback-retention). |
| `WITHIN_REASON_METRICS_DB_PATH` | `/data/metrics.sqlite` (Docker) | Persistent gameplay metrics independent of archive size eviction |
| `WITHIN_REASON_MAX_GAME_SERVERS` | `1` | Default pool size and independent worker ceiling. A saved [port pool](docs/PORT_MANAGEMENT.md) sets the live limit. Example: `5` uses UDP `8452–8456` (forwarding `8452–8460` leaves headroom) |
| `WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES` | `15` | Minutes before empty, inactive waiting lobbies expire automatically |
| `WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS` | `60` | Grace period before host control transfers to an eligible connected player after an unexpected disconnect |
| `TRUST_PROXY` | `1` (Docker) | Trust reverse-proxy `X-Forwarded-*` headers for rate limiting & `Secure` cookies |
| `BAR_DATA_DIR` | `/data/cache` (Docker) | Base BAR data directory (read-only on local desktop installs) |
| `WITHIN_REASON_CACHE_DIR` | `/data/cache` (Docker) | Persistent cache for `pr-downloader` maps, engines, and composed mutators |

</details>

---

## 💻 Player Setup (Windows & Linux)

Open your room invite, sign in by email and enter the room passcode if prompted. Install [Within Reason Desktop](docs/DESKTOP.md) and start it once. Choose an [engine](docs/DESKTOP.md#choose-an-engine) and use the same server as the invite. Desktop handles browser launches and removes the standard lightweight launcher after registering successfully. If the lobby reports a missing Desktop feature, check [Settings → Desktop → Updates](docs/DESKTOP.md#game-settings-and-compatibility). You can still [join matches](#join-a-match) in supported modes while you wait for an update.

### Optional lightweight launcher

If you already have BAR and want to play from a browser without Desktop, look for **Launcher** in the lobby. This option is [hidden by default](docs/DESKTOP.md#website-downloads). If your server offers it, follow the Windows or Linux steps below.

#### Windows

Download `within-reason-launcher-windows-amd64.exe` and double-click it to install and register the link handler for your account. To check a custom BAR path from the download folder, use PowerShell.

```powershell
.\within-reason-launcher-windows-amd64.exe set-bar-dir "D:\Games\Beyond-All-Reason\data"
.\within-reason-launcher-windows-amd64.exe check 2026.09.03
```

#### Linux

Download `within-reason-launcher-linux-amd64`. In the download directory, run the installer and optionally check engine detection.

```bash
chmod +x within-reason-launcher-linux-amd64
./within-reason-launcher-linux-amd64
~/.local/bin/within-reason-launcher check 2026.09.03
```

### Join a match

Claim a player slot and click **Mark Ready**, or join as a spectator. When the host starts the match, click **Launch BAR** and allow the browser to open the registered handler. Use **Launch / Rejoin BAR** to reconnect.

> [!TIP]
> Diagnostics are logged automatically (with auth tokens redacted) to `%LOCALAPPDATA%\within-reason\launcher.log` on Windows and `~/.within-reason/launcher.log` on Linux.

---

## Match history

Sign in and open **Match history** in the lobby browser. With a [BAR username](#bar-username), choose **Combined**, **Within Reason** or **Beyond All Reason**. Public BAR games appear under Standard and open on BAR’s replay site. Time played excludes spectators. Win rates use only victories and defeats. Compare the latest ten decided games with the previous ten and see your most played map.

Filter by mode and select a game you played or watched. Available details depend on the match. Standard and [Arms Race](#arms-race) scoreboards can show how many units each team finished, lost and destroyed. In Arms Race, check **Final era** to see how far the match progressed.

## In-game reports

Press **F9** during a custom match to report a bug, balance issue, interface problem or lag. Describe what happened while the game is still running. For feedback on the whole match, use the optional survey in the lobby after the game.

---

## 🧪 Automated Tests

Start with `npm ci` at the repository root. See [local checks](docs/ARCHITECTURE.md#local-checks) for prerequisites and focused suites. Desktop has its [own dependencies and tests](docs/DESKTOP.md#build-and-run-the-beta).

```bash
# TypeScript build + Vitest suite (live engine checks depend on local prerequisites)
npm run build && npm test

# Go launcher unit tests, Linux + Windows vet, and cross-compile
cd launcher && go test ./... -count=1 -v && go vet ./... && GOOS=windows GOARCH=amd64 go vet ./...
cd .. && bash launcher/scripts/build-all.sh

# Optional live Recoil checks after building, with matching local BAR content
npm run verify:multi-lobby -- --require-engine
npm run verify:telemetry
```

---

## 📚 Documentation

| Guide | Description |
| :--- | :--- |
| **[Architecture and local checks](docs/ARCHITECTURE.md)** | Find where a lobby action is handled and which tests cover it. |
| **[CLI and MCP reference](docs/CLI.md)** | Full `wr` command reference, multi-agent `XDG_CONFIG_HOME` isolation, capability scopes and MCP tool schemas. |
| **[Multi-lobby and room browser plan](docs/MULTI_LOBBY_PLAN.md)** | Original room browser design and acceptance tests. See the deployment guide for current access rules. |
| **[The Forty-First Answer](docs/ORDER_CAMPAIGN.md)** | Read the full plot, [mission guide](docs/ORDER_CAMPAIGN_MISSIONS.md) and [battlefield designs](docs/ORDER_CAMPAIGN_PRODUCTION.md). Contains spoilers. |
| **[Public replay analysis](docs/STRATEGY_LIBRARY.md#machine-workflow)** | Import screened public duels, publish strategies with evidence and export observations for tuning. |
| **[Testing faction balance](docs/NORMAL_FACTION_BALANCE.md)** | Compare custom and stock armies in mirrored Standard openings, combat trials and [replay-derived scenarios](docs/BAR_REPLAY_STUDY.md), including [expansion and attack routes](docs/EXPANSION_ROUTES.md) and [Death Valley Flea tactics](docs/DEATH_VALLEY_FLEAS.md). |
| **[Adding a playable faction](docs/CUSTOM_FACTION_AGENT_GUIDE.md)** | Register a commander, build a private roster and test multiple factions together. |
| **[docs/CUSTOM_UNIT_AGENT_GUIDE.md](docs/CUSTOM_UNIT_AGENT_GUIDE.md)** | **Contributor & coding-agent playbook** for adding drop-in custom units & buildings (`mutators/units/<id>/`), mode scoping, and verification |
| **[Match diagnostics](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md)** | Restricted reports, archive retention and player metrics |
| **[Replay masking](docs/REPLAY_ACCOUNT_DELETION.md)** | Account deletion and operator review |
| **[Tier Start](docs/TIER_START_GUIDE.md)** | Starting bases, configuration and verification |
| **[Desktop updates](docs/DESKTOP_UPDATES.md)** | Release signing and update behavior |
| **[Adding a game mode](docs/GAME_MODE_AGENT_GUIDE.md)** | Trace a new mode through lobby controls, validation, match launch and verification |
| **[AGENTS.md](AGENTS.md)** | Quick repo orientation, safety rules, and validation commands for AI coding agents |
| **[docs/UNRAID_DEPLOY.md](docs/UNRAID_DEPLOY.md)** | Deploying `ghcr.io/mawoodmain/within-reason:latest` on Unraid NAS behind Nginx / Nginx Proxy Manager |
| **[docs/CUSTOM_UNITS_NOTES.md](docs/CUSTOM_UNITS_NOTES.md)** | Architecture notes for custom `.sdz` unit & mode mutators and replay catch-up compatibility |
| **[docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md](docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md)** | Architecture of per-unit toggles, server-composed `.sdz` archives, and `ModOptions` tuning |
| **[docs/SOURCES.md](docs/SOURCES.md)** | Upstream RecoilEngine, `.sdfz` format, and BAR protocol references |
| **[docs/DEV_NOTEBOOK.md](docs/DEV_NOTEBOOK.md)** | Chronological engineering log and milestone history |
| **[HANDOFF.md](HANDOFF.md)** | Current project status and contributor/agent operating conventions |

## Desktop beta

Open **Settings → Game settings** to share one profile across matches or save settings separately by mode. [Arms Race](#arms-race) shares the Regular profile. You can also copy existing BAR settings into a profile. In [updated builds](docs/DESKTOP.md#game-settings-and-compatibility), Scavenger Siege and The Forty-First Answer start from your Regular settings and save changes separately.

We recommend a separate Within Reason engine for advanced features. Desktop can install it directly, detect your existing BAR engines or use a folder you choose. The lightweight browser launcher remains supported.

See the [Desktop setup and rollout plan](docs/DESKTOP.md) for Windows and Linux packaging, offline skirmishes, Tower Defense, LAN duels and replay playback.

## Code signing policy

[MAWoodMain](https://github.com/MAWoodMain) is the sole maintainer, committer, reviewer and release approver. Outside contributions require review. Each new Desktop release requires manual approval of the exact master revision. Routine server builds reuse approved downloads. GitHub Actions builds and tests the Windows installer and Linux AppImage. Desktop verifies the project’s Ed25519 signature on update metadata and checks each installer against its signed digest.

Windows publisher signing is pending. No SignPath certificate has been issued for Within Reason. We do not sign third-party binaries on behalf of upstream projects. The download page links to the signing policy and the server’s privacy notice status at /privacy. See [Desktop components](docs/DESKTOP_COMPONENTS.md) and [release instructions](docs/DESKTOP_UPDATES.md).

## License

Within Reason is an independent project. Its original source code is free software under the [GNU General Public License](LICENSE), version 2 or, at your option, any later version (SPDX `GPL-2.0-or-later`). You may use, modify and redistribute that code under those terms. It comes without any warranty, including the implied warranties of merchantability or fitness for a particular purpose.

This grant covers the project's own code in the desktop client, launcher, web app, server, shared libraries, game modes, tools, build scripts and tests. It also covers the project's original changes to upstream code, subject to the applicable upstream terms.

- **Third-party code** retains its copyright and license notices. Follow any specific file or directory notices. See [upstream sources](docs/SOURCES.md), [Beyond All Reason licensing](https://github.com/beyond-all-reason/Beyond-All-Reason/blob/master/LICENSE.md) and the [7-Zip notice](desktop/7zip-notice.txt).
- **Bundled Desktop media** listed in [the asset grant](desktop/notices/Assets.txt) are also available under GPL-2.0-or-later to the extent of the project’s rights.
- **Other assets** such as artwork, models, textures, audio, maps and recordings are outside this code grant. Check the license or permission for each asset before reuse. The source code of a generator and the media it produces are distinct.
- **Branding** is outside this grant. It grants no trademark rights or permission to imply endorsement by Within Reason, Beyond All Reason or their contributors.
