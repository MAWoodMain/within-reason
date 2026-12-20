# Within Reason — Tower Defense Custom Game Mode Design

**Date:** 2026-12-20  
**Status:** Ready for Approval (Builder-Checked)  
**Scope:** Full project (`mutators/tower-defense/`, `shared/`, `server/`, `web/`, `scripts/verify-td.mjs`)

---

## 1. Intent & Why

Expand `within-reason` with a replayable, high-polish **Tower Defense (`td`)** custom game mode that plays to Beyond All Reason / RecoilEngine's native strengths: real ballistic projectiles, thousands of simultaneous units, distinctive turret roles (lasers, plasma, flak, tachyon, artillery), and BAR's built-in unit XP/rank progression.

V1 delivers a **Co-op Tower Defense** experience on a flat development map (`Full Metal Plate`), where 1–4+ friends share one Metal currency pool and one Lives pool, place factionless BAR turrets off-track from a zero-unit global builder UI, deploy cooldown-based **EMP** and **Juno** tactical abilities, force-level or sell towers, and face multi-domain waves (Standard, Swarm, Fast, Armored, Stealth/Cloaked, Air, Boss). From day one, both the **available tower roster** and **wave composition/domains** are configurable in the lobby, and the architecture exposes a **first-class TD Content Pack contract** so future themed packs (such as a BTD Bloons & Towers pack) plug in cleanly without rewriting core mode logic.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Co-op Shared Arena (v1):** All human players build on the same arena, share one Metal pool, share one Lives pool, can upgrade/sell any team tower, and share tactical ability cooldowns.
- **Zero Visible Player Units / Global Builder:** Players start with no Commander or builder units. All building happens globally from a custom LuaUI build bar with snapped ghost previews, range rings, and instant synced placement. Full arena visibility (`globallos`) is active.
- **Flat Dev Map + Preset Invincible Wall Layouts:** Locked in v1 to `Full Metal Plate 1.7` (`full_metal_plate_1.7.sd7`, matching MOBA's locked-map architecture), sculpting preset TD track patterns at frame 0 at BAR-authentic scale (`4480 × 3200` elmos) with recessed creep channels, flat elevated off-track build terraces, and invincible divider/perimeter walls (`zzz_td_wall`).
- **Lobby-Configurable Towers & Waves:** Lobby hosts can select the arena layout preset, toggle which towers/packs are enabled, configure wave profile/difficulty/starting resources, and configure which enemy domains (Air, Stealth, Swarm, Armored, Fast, Boss) appear.
- **First-Class Custom Unit & Tower Pack Support:** Custom TD tower packs and custom TD creep packs (e.g., a future BTD Bloons + BTD Towers pack) auto-discover via `within-reason`'s `mutators/units/` pipeline, show up as toggleable groups in the lobby, and register dynamically into the TD Lua catalog.
- **Curated Factionless Stock BAR Turrets:** Curated Armada/Cortex/Legion turrets cloned into `zzz_td_*` defs, rebalanced purely around Metal cost (with hidden infinite Energy so energy-per-shot turrets never stall).
- **Native BAR XP + Force Leveling + Selling:** Keep Recoil/BAR's native tower XP rank-up system (reload speed, HP, accuracy, chevrons), let players spend Metal to force-level any tower to the next rank, and allow selling any tower for a partial Metal refund.
- **Active Tactical Abilities:** Player-triggered **EMP** (targeted AoE stun) and **Juno** (targeted AoE decloak/reveal + movement slow) abilities with cooldowns, hotkeys, and ground AoE targeting reticles.
- **Togglable Inter-Round Build Time & Next-Wave Warnings:** Configurable build window between rounds that can be toggled live in-game (Timed countdown / Manual pause / Auto-send) plus a "Send Next Wave Now" button and a clear Next-Wave preview showing upcoming unit types, counts, and domain badges.
- **Custom Clean UI:** Replaces BAR's standard RTS HUD using the curated allowlist pattern proven in `mutators/moba-rift/luaui/widgets/gui_moba_clean_mode.lua`.
- **Automated Verification:** Full Vitest coverage + isolated headless Recoil verification (`npm run verify:td` inside `.test-sandbox/`).

### Non-Goals (Deferred to Roadmap — Section 7)
- Competitive Tower Wars (separate per-player lanes + sending creeps to opponents for income).
- Destructive Boss Fights (giant units like Juggernaut/Behemoth attacking and destroying towers as they march).
- Custom `.sd7` map generation/authoring and custom map distribution in the launcher (e.g., BTD-inspired maps).
- Authoring the BTD Bloons/Towers 3D models & unit pack itself (v1 delivers and tests the pack extension contract; themed custom packs build on it afterward).

### Anti-Goals
- **Laser/ballistic wall occlusion:** Flat-trajectory BAR turrets (LLT, HLT, Pulsar, Tachyon) must never fire into walls separating them from the track.
- **Wreck/corpse track clogging:** Dead creeps must never leave metal wrecks or corpses that obstruct pathing or clutter the track.
- **Hidden energy stalls:** No turret may silently stop firing because it lacks BAR Energy.
- **Slope rejection on build pads:** Large-footprint turrets (e.g., Annihilator, Doomsday) must never fail placement on a valid `BUILD_PAD` due to uneven terrain sculpting.
- **Unwinnable stealth/air surprises:** Players must always be warned before Stealth or Air waves arrive, and the lobby UI must warn if a domain is enabled while all counter-towers for that domain are disabled.
- **Hardcoded rosters:** Adding a custom BTD creep/tower pack later must require zero edits to core TD Lua gadgets.
- **Side effects on stock BAR:** Never modify local BAR installations, never shift stock `UnitDefID`s, and never break Standard or MOBA lobbies.

---

## 3. Constraints

1. **Repo Safety Rules (`AGENTS.md`):**
   - Never modify `/home/matt/.var/app/info.beyondallreason.bar/data` or any local BAR directory. All Recoil verification runs with `--isolation-dir` / `--write-dir` inside `.test-sandbox/`.
   - Prefix all custom unit defs and LuaRules gadgets with `zzz_` (e.g., `zzz_td_*`) so stock BAR `UnitDefID`s never shift.
   - Never ship `modinfo.lua` inside a mutator folder; `MutatorService` generates `modinfo.lua` dynamically.
2. **BAR `unitdefs_post.lua` Constraint:**
   - Do **not** ship a replacement `gamedata/unitdefs_post.lua` inside the mode `.sdz` (that would overwrite BAR's core post-processing). Instead, clone/rebalance stock BAR turrets and creeps via BAR's native `modOptions.tweakdefs*` hook (matching [roomManager.ts](file:///home/matt/code/within-reason/server/src/rooms/roomManager.ts#L3821-L3827)) plus static `units/zzz_td_wall.lua` (and any custom pack `units/zzz_*.lua` files).
3. **Development Map (Our Call: Locked in V1):**
   - V1 TD lobbies are locked to `Full Metal Plate 1.7` (Spring `MapName`: `'Full Metal Plate 1.7'`, file: `full_metal_plate_1.7.sd7`, `12288 × 12288` elmos), which is dead-flat and installed locally. This matches MOBA's locked-map architecture (`roomManager.ts`) and avoids water/cliff compatibility issues on arbitrary maps. Layout coordinates remain normalized grid cells so the same presets port cleanly to custom `.sd7` TD maps on the Roadmap.

---

## 4. Approaches Considered & Selected Approach

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **A: Sculpted Recessed Track + Elevated Build Terraces + Invincible Walls** | At frame 0, `Spring.SetHeightMapFunc` keeps `TRACK` tiles at ground elevation (`baseH`) and raises `BUILD_PAD` tiles into flat `+24` elmo plateaus, with invincible `zzz_td_wall` blocks forming outer perimeters and inner lane dividers (never between pads and facing track). Tile-grid mask validates off-track placement. | Requires crisp terrace edge alignment so build pad interiors stay 100% flat for large turrets; delivers natural high-ground line-of-fire for lasers, physical slope containment for ground creeps, and strong visual readability on a flat map. | **Selected** |
| **B: Pure Flat Map + Wall Dividers + Grid-Only Mask** | No heightmap sculpting; invincible `zzz_td_wall` blocks only on outer borders/inner spines, LuaUI ground overlays paint the track, and grid checks block on-track building. | Simpler frame-0 code, but fast creeps can clip corners without slope containment and the arena reads flatter. (Kept as a clean toggle/fallback because Approach A already uses the exact same tile-grid mask.) | Rejected (fallback only) |
| **C: Bespoke Custom `.sd7` TD Maps** | Author and ship dedicated `.sd7` maps with baked track art and cliffs. | Best eventual art quality, but blocks fast preset-pattern iteration on a flat map and requires launcher custom-map distribution first. | Deferred to Roadmap |

---

## 5. System Architecture & Detailed Design

### 5.1 Mode Pack & Extensible TD Content Pack Contract

#### Core Mode Pack
Lives under `mutators/tower-defense/` with `pack.json` (`kind: "mode"`, `id: "tower-defense"`, `shortName: "TD"`, `version: "td-v1"`), following the exact `MutatorService` mode-pack composition flow used by `mutators/moba-rift/`.

#### Drop-In Custom TD Tower & Creep Packs (e.g., future BTD Pack)
To make adding themed packs (like a **BTD Bloons Creep Pack** or **BTD Tower Pack**) zero-conflict and lobby-selectable:
- Custom TD units and towers live under the existing `mutators/units/<unit_id>/` convention with `"modes": ["td"]` (or `["standard", "td"]`) and a shared `"group"` label (e.g., `"BTD Towers"`, `"BTD Bloons"`).
- `unit.json` gains an optional declarative `"td"` block (validated by `unitValidator.ts` and typed in `shared/src/types.ts`):
  - **For a custom TD Tower (`td.role = "tower"`):**
    ```json
    "td": {
      "role": "tower",
      "category": "basic | splash | heavy | anti_air | support",
      "cost": 250,
      "footprint": [2, 2],
      "counters": ["ground", "air", "stealth"],
      "levelCostMult": 0.65,
      "sellRefundRatio": 0.75,
      "packTag": "btd"
    }
    ```
  - **For a custom TD Creep (`td.role = "creep"`):**
    ```json
    "td": {
      "role": "creep",
      "domains": ["standard", "swarm", "fast", "armored", "stealth", "air", "boss"],
      "tier": 1,
      "hp": 180,
      "speed": 72,
      "bounty": 8,
      "livesCost": 1,
      "splitInto": { "unitId": "zzz_btd_red_bloon", "count": 2 },
      "packTag": "btd"
    }
    ```
  *(Note: `splitInto` is supported natively in the creep schema so future BTD bloon-popping hierarchies work out of the box without engine hacks!)*
- When `MutatorService` composes a `tower-defense` match `.sdz` with enabled custom TD units/groups, it generates `luarules/configs/zzz_td_custom_packs.lua` inside the archive—just like `zzz_mutator_buildoptions.lua` for standard matches.
- `zzz_td_catalog.lua` merges the built-in BAR stock-clone roster with `zzz_td_custom_packs.lua` into a unified runtime registry (`GG.TD.catalog`), filtered by the lobby's enabled tower/creep selections.

### 5.2 Shared Types, Server & Lobby Integration

- **`shared/src/types.ts`:**
  - Extend `CustomGameMode = 'standard' | 'moba' | 'td'`.
  - Add typed TD lobby metadata (`TdLayoutId`, `TdDomainId`, `TdWavePresetId`, `TdDifficultyId`, `TdUnitManifestConfig`) and optional `td?: TdUnitManifestConfig` on `BarMutatorUnitSummary`.
- **Server (`server/src/rooms/roomManager.ts`, `server/src/index.ts`, `server/src/mutators/mutatorService.ts`):**
  - Register `TD_MODE_PACK_ID = 'tower-defense'`, `TD_MAP_NAME = 'Full Metal Plate 1.7'`, `TD_MAP_FILE_NAME = 'full_metal_plate_1.7.sd7'`, with server-side map/startbox lock guards matching MOBA's `MOBA_LOCKED` pattern (our call for v1).
  - **Shared Co-op Team Assignment:** When launching a `td` room, all non-spectator human players are placed in `allyTeamId = 0` and assigned to the **same `teamId = 0`** (Recoil's native Archon/Co-op shared team, already validated by [scriptGenerator.ts](file:///home/matt/code/within-reason/server/src/orchestrator/scriptGenerator.ts#L251-L417)). One synthetic `NullAI` team (`teamId = 1`, `allyTeamId = 1`) hosts enemy waves, hosted by the first human player (or fallback headless worker when running headless tests).
  - Injects `deathmode = 'neverend'`, `td_mode = '1'`, `globallos = '1'`, and `tweakdefs9` (dynamic stock-clone generator for enabled BAR towers and creeps).
- **Web Lobby UI (`web/src/components/CreateRoom.ts`, `MapAndBoxesPanel.ts`, `ModOptionsPanel.ts`, `RosterBoard.ts`):**
  - Add **Tower Defense** as a selectable game mode alongside Standard and MOBA.
  - Replace the standard map/startbox picker with a dedicated **TD Arena & Roster Card** in the lobby (matching how MOBA replaces `MapAndBoxesPanel` with `.moba-rift-card`):
    - **Arena Layout Preset** picker with miniature SVG track preview (`Serpentine`, `Spiral`, `Dual Merge`, `U-Bend`).
    - **Tower Roster Configurator:** Checkboxes/pills grouped by role (`Basic`, `Splash`, `Heavy`, `Anti-Air`, `Support`) for built-in BAR turrets, plus automatic group toggle pills for any installed custom TD tower packs (e.g., future BTD Towers). Displays a non-blocking warning banner if `Air` or `Stealth` waves are enabled with no matching counter tower enabled.
    - **Wave & Domain Configurator:** Wave preset (`Quick 15`, `Standard 30`, `Endless`), Difficulty (`Casual`, `Normal`, `Hard`, `Insane`), Starting Metal & Lives, toggle switches for special wave domains (`Swarm`, `Fast`, `Armored`, `Stealth`, `Air`, `Boss`), and Creep Source selector (`BAR Stock`, any installed custom TD creep pack, or `Mixed`).
    - **Prep Time Default:** Inter-round build time in seconds (default `20s`) and initial prep mode (`Timed`, `Manual`, `Auto`).
  - Roster board displays a single **Defenders (Co-op Shared Metal)** team for human players (plus spectators).

### 5.3 Arena Sculpting, Invincible Walls & Off-Track Placement (`zzz_td_arena.lua`)

- **Tile Grid Model (BAR-Authentic Scale):**
  - Logical grid of `28 × 20` tiles, each tile `160 × 160` elmos (`4480 × 3200` elmos playable arena centered on `Full Metal Plate 1.7`'s `12288 × 12288` map, cleanly aligned to Spring's 8-elmo heightmap squares and 16-elmo build grid).
  - Why this scale: stock BAR turrets (`armllt` 430, `armhlt` 620, `armflak` 850, `cordoom` 950, `armanni` 1400) preserve their authentic BAR range feel and chokepoint positioning trade-offs without a single turret covering the whole arena.
  - Every tile has one cell type:
    - `TRACK` (`2` tiles = `320` elmos wide corridors so swarms and bosses flow cleanly while short-range `430`-elmo LLTs still cover the full track width from adjacent pads).
    - `BUILD_PAD` (`2–3` tiles = `320–480` elmos wide adjacent platforms so even `4×4` and `5×5` heavy turrets fit with ample margin).
    - `WALL` (outer arena perimeter + `1`-tile-wide divider spines separating adjacent switchback legs; **never** placed between a `BUILD_PAD` and its facing `TRACK`).
    - `SPAWN` / `EXIT` portal tiles.
  - Each layout defines `lanes = { [1] = { id = 1, ownerTeamId = 0, waypoints = { ... } }, ... }` — structured per-lane from day 1 so Competitive Tower Wars later only adds additional lanes/teams.
- **Initial Preset Patterns (4 included in v1):**
  1. **Serpentine** (classic Bloons/Fieldrunners 4-leg switchback).
  2. **Spiral** (Element TD inward vortex to central core).
  3. **Dual Merge** (two outer spawn portals converging into a shared kill-zone spine).
  4. **U-Bend Gauntlet** (long central build island surrounded by a wide perimeter track).
- **Frame-0 Sculpting (`Spring.SetHeightMapFunc`):**
  - Samples map center `baseH = Spring.GetGroundHeight(cx, cz)`.
  - Sets `TRACK`, `SPAWN`, and `EXIT` squares to `baseH`.
  - Sets `BUILD_PAD` and `WALL` squares to `baseH + 24` elmos.
  - **Flatness Invariant:** The transition cliff between `BUILD_PAD` (`baseH + 24`) and `TRACK` (`baseH`) is carved strictly in the outer `16`-elmo lip inside the `TRACK` border (not eating into the `BUILD_PAD` interior), guaranteeing every square of every `BUILD_PAD` tile is dead-flat so large turrets always sit level and pass placement checks.
  - Spawns indestructible `zzz_td_wall` blocks on `WALL` tiles (owned by Gaia team; `UnitPreDamaged` returns `0`; `blocking = true` for pathing, **`avoidFeature = false` / low curb collision volume or `Spring.SetUnitBlocking(u, true, false, false)`** so walls block movement without intercepting flat-trajectory lasers firing across adjacent switchback legs; `selectable = false`, `canBeReclaimed = false`, untargetable).
  - Clears map features/trees/rocks inside the arena and suppresses reclaim/metal spots.
- **Off-Track Placement Validation:**
  - Shared helper `TD.ValidateBuildPos(defName, wx, wz, facing)` used by both LuaUI (ghost coloring) and synced LuaRules (`td_build`):
    - Snaps `(wx, wz)` to the 16-elmo build grid.
    - Computes footprint bounds (`footprintX * 16`, `footprintZ * 16`).
    - Verifies every footprint corner & cell lies strictly inside `BUILD_PAD` tiles (never `TRACK`, `WALL`, `SPAWN`, `EXIT`, or outside arena).
    - Verifies no existing tower overlaps the footprint (`Spring.GetUnitsInRectangle` / `Spring.TestBuildOrder`).

### 5.4 Factionless BAR Turret Roster & Multi-Domain Creeps

#### Stock-Clone Registration (`tweakdefs` + `zzz_td_catalog.lua`)
A generated `tweakdefs` Lua script clones curated stock BAR `UnitDefs` into `zzz_td_*` entries:
- **Towers (`zzz_td_twr_*`):** Inherits 3D model, script, weapons, sounds, and VFX from stock BAR Armada/Cortex/Legion turrets; sets `energyCost = 0`, `energyUse = 0`, `buildTime = 1`, `corpse = ""`, `canSelfD = false`, `reclaimable = false`, `maxSlope = 36`, zeroes `energyPerShot` on all weapon defs, and applies TD-balanced Metal costs and `customParams.td_role`.
- **Initial Curated Built-in Tower Roster (14 towers across 5 roles):**
  - *Basic:* Light Laser (`armllt`), Twin Laser (`corhllt`), Heavy Laser (`armhlt`), Lightning Turret (`armclaw` / Dragon's Claw).
  - *Splash / Crowd:* Plasma Battery (`armguard`), Punisher (`corpun`), Pit Bull (`armpb` pop-up plasma — set non-pop-up or fast-open for responsive TD firing), Heavy Rocket (`corvipe` or `armamb`).
  - *Heavy / Boss:* Tachyon Accelerator (`armanni`), Doomsday Machine (`cordoom`), Heavy Artillery (`armamb` / `armbrtha` capped to ~`1800–2000` elmo arena range so no single turret covers the entire map trivially).
  - *Anti-Air:* Flakker (`armflak`), Chainsaw (`armcir`), Mercury Long-Range AA (`armmercury`, tuned to ~`1600` elmo range).
  - *Support / Detection:* Sensor Beacon (`armrad` repurposed as a low-cost true-sight detector tower with a `650`-elmo synced decloak aura for Stealth waves).
- **Creeps (`zzz_td_crp_*`):** Cloned from stock BAR units across all 7 domains (`armpw`, `armflea`, `armflash`, `armham`, `armstump`, `armbull`, `corsumo`, `corgol`, `armgremlin` [cloaked], `armspy` [cloaked], `armfig`, `armbrawl`, `armrapier`, `armbanth`, `corkorg`).
  - All creeps have `weapons = {}` (pacifist), `corpse = ""`, `explodeAs = "small_unitex"` (no cratering/debris blocking track), and `turnInPlace = true` for crisp waypoint cornering.
  - **Strict True-Sight Stealth (Our Call):** Stealth creeps set `canCloak = true`, `initCloaked = true`, `stealth = true`, and **`minCloakDistance = 0`** so ordinary track-side towers cannot accidentally proximity-decloak them. `zzz_td_core.lua` runs a lightweight synced decloak-aura tracker (every 10 frames) that reveals Stealth creeps (`Spring.SetUnitCloak(u, false)`) strictly while inside a `Sensor Beacon`'s `650`-elmo radius or under an active `Juno Pulse` reveal timer, then re-cloaks them once clear.
  - HP, speed, and bounty are dynamically scaled per wave and difficulty in `zzz_td_waves.lua` via `Spring.SetUnitMaxHealth` / `Spring.SetUnitHealth` / speed multipliers (`Spring.SetUnitRulesParam` + MoveCtrl/unit speed scaling).

### 5.5 Core Gameplay Loop, XP/Force-Leveling, Selling & Abilities

1. **Zero-Unit Economy & Visibility (`zzz_td_core.lua`):**
   - At frame 0, destroys any engine-spawned starting Commanders on team 0 (`deathmode = 'neverend'`).
   - Pins team 0 Metal storage to `1,000,000` (`ms = 1000000`) and refreshes hidden Energy (`es = 1000000`, `e = 1000000`) every 30 frames.
   - Enables full arena vision (`globallos = 1` + `Spring.SetGlobalLos(0, true)`).
   - Disables passive metal income, reclaim, and wrecks. Metal comes strictly from starting Metal, creep kill bounties, wave-clear bonuses, early-send bonuses, and tower sales.

2. **Wave Engine & Togglable Build Time (`zzz_td_waves.lua`):**
   - **State Machine:** `PREP` → `WAVE_ACTIVE` → `PREP` (until final wave cleared → `VICTORY`, or `lives <= 0` → `DEFEAT`).
   - **Dynamic Wave Generator:** Builds the match's wave schedule at frame 0 from `td_wave_preset` (`15`, `30`, or `Endless`), `td_domains` (enabled special domains), `td_creep_pack`, and `td_difficulty`. Every 5th wave features a prominent special-domain round (or mixed escalation), with Boss waves on milestone rounds (e.g., 10, 20, 30, and every 10 in Endless).
   - **Next-Wave Preview:** Publishes upcoming wave metadata (wave number, title, domain tags, creep breakdown `[{defName, name, count, hp, domains}]`) to `GameRulesParams` as soon as the current wave begins (and at frame 0 for Wave 1).
   - **Togglable Build Timer:** Players can switch prep mode live via HUD (`td_prep_mode:timed|manual|auto`):
     - `timed` (default): counts down `td_prep_seconds` (default `20s`) between waves; clicking **"Send Now"** starts immediately and awards a small early-send Metal bonus (`+5%` of wave bonus).
     - `manual`: pauses indefinitely between waves until any co-op player clicks **"Send Next Wave"**.
     - `auto`: starts the next wave automatically after a `3s` breathing beat.
   - **Waypoint Navigation & Leaks:** Ground creeps follow their lane's waypoint list via staggered `CMD.MOVE` updates (same bucketed cadence as `zzz_moba_waves.lua`). Air creeps fly directly over walls from spawn to exit along the lane's air waypoints. Any creep entering the exit radius despawns cleanly, deducts `livesCost` (1 for normal, 5 for Boss) from shared Lives, and emits a leak alert event to LuaUI.

3. **Native BAR Tower XP + Per-Rank Damage Bonus & Force Leveling (`zzz_td_core.lua`):**
   - Preserves BAR's native `experience` progression (towers earn XP organically from dealing damage and scoring kills, gaining Recoil's native reload-rate and max-HP bonuses + BAR rank chevrons).
   - **Layered Per-Rank Damage Bonus (Ranks 1–10):** Because BAR's `modrules.lua` sets `powerScale = 0` and asymptotes reload rate around Rank 5–6, `zzz_td_core.lua` tracks each tower's rank `0..10` (from both organic XP gains and paid force-leveling) and applies a synced **`+10%` damage multiplier per rank** (`1.0×` at Rank 0 → `2.0×` at Rank 10) inside `UnitPreDamaged` (plus publishing the current rank & bonus % in `UnitRulesParams` for the HUD inspector). This keeps leveling meaningful all the way to Rank 10 into late/endless waves.
   - **Force Level Up (`td_levelup:<unitID>`):**
     - Defines clear rank thresholds aligned with BAR's XP chevron ladder (`0.10, 0.25, 0.50, 1.00, 2.00, 3.50, 5.50, 8.00, 11.00, 15.00`, Ranks 1–10).
     - Cost to force-level from current rank `r` to `r + 1` = `round(baseCost * levelCostMult * (1 + 0.55 * r))` (scaled down proportionally by XP already earned toward the next rank).
     - Deducts Metal, calls `Spring.SetUnitExperience(unitID, targetExp)`, updates the tower's rank/damage bonus, records spent Metal in `investedMetal` (so selling reflects upgrade investment), and spawns a crisp rank-up CEG burst & audio chime.

4. **Tower Selling (`td_sell:<unitID>`):**
   - Refunds `75%` of `investedMetal` (initial build cost + force-level Metal spent) back into the shared Metal pool and destroys the tower cleanly (`reclaimed = true`, no corpse/explosion damage to neighbors).

5. **User-Triggered Tactical Abilities (`zzz_td_abilities.lua`):**
   - **EMP Strike (`Q`):** Shared cooldown `35s`, AoE radius `360` elmos (scaled to the `4480 × 3200` arena). Targeted via LuaUI reticle (`td_ability:emp:<x>:<z>`). Triggers real BAR EMP explosion VFX + sound, paralyzing all creeps in radius for `5.0s` (Bosses resist to `2.0s`).
   - **Juno Pulse (`W`):** Shared cooldown `25s`, AoE radius `520` elmos. Targeted via LuaUI reticle (`td_ability:juno:<x>:<z>`). Triggers real BAR Juno pulse VFX + sound, forcibly decloaking & revealing all Stealth creeps in radius for `12.0s` (handled by `zzz_td_core.lua`'s stealth reveal tracker) and applying a `40%` movement speed slow for `6.0s` (Bosses slowed `20%`).
   - Both abilities broadcast cooldown expiry frames via `GameRulesParams` so all co-op players see synchronized live cooldown rings.

### 5.6 Custom LuaUI Replacement

- **`gui_td_clean_mode.lua`:** Session-only curated stock widget allowlist (copied from `gui_moba_clean_mode.lua` pattern). Strips stock BAR resource bar, stock buildmenu, commander alerts, and RTS panels while keeping healthbars, attack range rings, selection boxes, minimap, chat, pause screen, and options.
- **`gui_td_hud.lua`:**
  - **Top HUD Strip:** Wave `X / N`, Shared Lives (with flash on leak), Shared Metal (formatted cleanly up to millions), Prep Timer + **"Send Now"** button + **`Timed | Manual | Auto`** prep-mode toggle.
  - **Next-Wave Warning Panel (top-right):** Upcoming wave name, domain badges (`AIR`, `STEALTH`, `ARMORED`, `SWARM`, `FAST`, `BOSS`), creep unit icons + counts, and ground spawn-portal arrows.
  - **Bottom Build Dock:** Category tabs (`Basic`, `Splash`, `Heavy`, `Anti-Air`, `Support`, plus dynamic tabs for any custom TD tower packs). Each tower button shows its BAR `unitpic`, Metal cost, hotkey (`1–9`), and disabled styling when unaffordable or excluded in lobby.
  - **Ability & Inspector Panel (bottom-right):**
    - Persistent **EMP (`Q`)** & **Juno (`W`)** buttons with radial/bar cooldown timers.
    - When a tower is selected: Tower name, Rank & XP bar, kills/damage counter, **"Level Up (`X` M)"** button (`U` hotkey), and **"Sell (`+Y` M)"** button (`Backspace`/`X` hotkey).
- **`gui_td_builder.lua`:**
  - Draws subtle arena track borders, spawn/exit portals, and flow arrows.
  - In build placement mode: renders snapped footprint preview (green on valid `BUILD_PAD`, red on `TRACK`/`WALL`/blocked), tower ghost silhouette, and exact weapon attack range ring. Right-click or `Esc` cancels placement; holding `Shift` chains multiple placements cleanly.
  - In ability targeting mode: renders EMP (`360` elmo cyan ring) or Juno (`520` elmo magenta/gold ring) AoE preview at cursor.

### 5.7 Verification & Testing Plan

- **Vitest Suite (`npm test`):**
  - `shared` & `server`: TD mode creation, `CustomGameMode = 'td'`, shared co-op `teamId = 0` + `NullAI` creep team script generation, TD `modOptions` & `tweakdefs` generation, custom TD pack manifest validation (`unitValidator.ts` + `MutatorService` composition of `zzz_td_custom_packs.lua`).
  - `web`: TD lobby mode selector, tower roster toggles, domain counter warning logic, and layout preset preview rendering.
- **Headless Recoil Integration Verifier (`scripts/verify-td.mjs`, `npm run verify:td`):**
  - Runs isolated inside `.test-sandbox/` on `Full Metal Plate` with `tower-defense` pack.
  - Asserts: frame-0 terrain sculpting & `zzz_td_wall` spawn; zero starting player units; `td_build` succeeds on `BUILD_PAD` and is rejected on `TRACK` and `WALL`; wave spawns and navigates waypoints cleanly without stalling; towers acquire & kill creeps and gain XP; `td_levelup` advances rank and deducts Metal; `td_sell` refunds 75% Metal and removes unit without corpse; `EMP` paralyzes creeps; `Juno` decloaks and slows Stealth creeps; prep-mode toggle pauses/resumes wave progression; leaked creeps deduct Lives and trigger `DEFEAT` at `0`.

---

## 6. What's Left to the Builder

- Exact tile matrices for the 4 v1 preset patterns (`Serpentine`, `Spiral`, `Dual Merge`, `U-Bend`), subject to the track width (`2` tiles = `320` elmos), build-pad width (`>= 2` tiles = `320` elmos), and pad-flatness invariants in §5.3.
- Initial numerical tuning of per-tower Metal costs, wave HP/bounty scaling curves, and XP rank thresholds (calibrated via headless simulation runs).
- Visual polish (colors, typography, panel dimensions, icons) of `gui_td_hud.lua` and `gui_td_builder.lua`.
- Exact stock BAR unit IDs chosen for each built-in tower/creep slot if any stock unit exhibits quirks during headless verification (e.g., substituting an equivalent BAR turret if a pop-up turret script resists always-open firing).

---

## 7. Roadmap (Post-V1)

1. **Competitive Tower Wars (Separate Lanes):**
   - Each player or 2-player team defends their own mirrored arena lane (building directly on the per-lane `lanes[laneId].ownerTeamId` structure already in §5.3).
   - Add an **Income & Creep-Sending** panel: spend Metal to send extra creeps into opponents' lanes in exchange for permanent per-wave income bonuses.
2. **Destructive Boss Fights:**
   - Optional/milestone boss rounds featuring giant BAR units (e.g., **Juggernaut**, **Behemoth**) that retain active weapons/crush stomp and **destroy player towers** along their path—creating tense mid/late-game spatial strategy and rebuild decisions.
3. **Custom Generated `.sd7` TD Maps (BTD-Inspired):**
   - Build a procedural/authored `.sd7` map pipeline (e.g., inspired by classic BTD maps with custom ground textures, water features, and baked paths) plus custom map serving/sync in the `within-reason` launcher.
4. **Themed Custom Content Packs (e.g., BTD Pack):**
   - Author a full **BTD Bloons Creep Pack** (multi-layer popping using the `splitInto` hook already designed in §5.1, plus Camo/Lead/MOAB domains) and a **BTD Tower Pack** (Dart, Tack, Sniper, Super, Ice, Glue-inspired custom 3D units) using the v1 zero-conflict `mutators/units/` TD pack contract.
