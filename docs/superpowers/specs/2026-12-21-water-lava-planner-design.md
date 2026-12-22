# Water / Lava Planner — Standard Lobby Feature Design

**Date:** 2026-12-21  
**Status:** Approved  
**Target Mode:** Standard Custom Lobbies (`state.mode === 'custom'`, excluding MOBA and Tower Defense)

---

## 1. Intent & Why

In Beyond All Reason (BAR), adjusting map water elevation (`map_waterlevel`) or enabling lava and lava tides (`map_waterislava`, `map_lavatiderhythm`, `map_lavahighlevel`, `map_lavalowlevel`, etc.) dramatically changes map topology—turning land maps into naval/amphibious maps, creating shallow crossings, or flooding bases at high tide. Today, hosts must guess raw elmo numbers blindly in `ModOptionsPanel` without knowing the map's elevation range (`minDepth`..`maxDepth`), which terrain will be fordable by standard bots/tanks versus navigable by ships or submarines, or whether start boxes survive high lava tide.

The **Water / Lava Planner** gives standard-lobby hosts and players a live, in-browser visual preview of how water or lava settings affect the selected map before launching—both for static water/lava height (with unit-class fordability zones) and for lava tides over match time (with an interactive elevation timeline and time scrubber).

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Reusable terrain & heightmap server endpoints** (`/api/catalog/map-terrain` and `/api/catalog/heightmap`) that can power both this planner and future map-analysis features (e.g., slope/pathing overlays, elevation profiles, metal/type maps).
- **Accurate in-browser Water preview:** show dry land vs. submerged terrain and visually distinguish BAR unit fordability / navigability bands based on BAR's actual `gamedata/movedefs.lua` depth thresholds, with interactive unit-class highlighting and cursor elevation/depth readout.
- **Accurate in-browser Lava & Lava Tide preview:** show safe land vs. lethal lava at any point in the tide cycle, support BAR's standard High/Low tide modoptions, automatically load and preview BAR's built-in lava-map schedules (`common/configs/lavamaps/*.lua`) when set to *Default*, and provide an interactive elevation-vs-time chart with time scrubber and playback.
- **Seamless lobby integration:** accessible via a **Water / Lava Planner** button next to *Browse Maps* in `MapAndBoxesPanel`, plus a subtle live water/lava overlay directly on the main lobby map canvas whenever water/lava settings are non-default (or the map is a native lava map), keeping start boxes visible in both views.
- **Safe editing workflow:** draft locally inside the modal and commit atomically on **Apply to Lobby** via existing `set_mod_options`; non-editors can open the planner in read-only mode to inspect fordability and scrub tides.

### Non-Goals (Deferred)
- **Visual multi-stage `map_tweaklava` editor:** adding/reordering arbitrary `{Height, Rate, Dwell}` rows is explicitly deferred to a future iteration. (If a lobby already has a `map_tweaklava` string set via ModOptions, the planner still parses and previews its tide curve read-only and offers a button to clear it back to standard High/Low controls.)
- **Local `.sd7` `.smf` binary heightmap extraction:** the production Docker runtime image does not ship `p7zip`, and catalog maps are not downloaded on the server until match launch. Local-only maps absent from `api.bar-rts.com` fall back gracefully without a terrain preview.
- **Slope-based passability (`maxslope`):** v1 focuses on water depth / lava elevation fordability, though the same heightmap endpoint can support slope calculation later.
- **MOBA / Tower Defense lobbies:** only standard custom lobbies expose the planner.
- **Custom mutators or new Spring Lua gadgets:** this feature writes exclusively to stock BAR `modOptions` and requires zero engine or game-file modifications.

### Anti-Goals (What Would Make This a Failure)
- **Spamming WebSocket `set_mod_options` on every slider drag** or mutating lobby state when a player just opens the planner to explore.
- **Misleading elevation math** that disagrees with BAR in-game (e.g., forgetting that `map_waterlevel` shifts terrain down while lava height sits above `Y = 0`, or hiding the fact that `disablemapdamage` / `notDeformable` disables `map_waterlevel`).
- **Breaking on browsers without WebGL** (headless environments, disabled GPU acceleration, context loss) — a seamless fallback must prevent blank canvases.
- **Crowding the main lobby card** or obscuring start-box drawing handles with heavy controls.

---

## 3. Constraints

1. **Zero new runtime/Docker dependencies:** Production Docker stage (`Dockerfile` stage 5) ships Node 22 + minimal Ubuntu libs (no `p7zip`, no native image libraries). `server/package.json` uses only `express`, `multer`, `ws`; `web/package.json` uses vanilla TypeScript + Vite.
2. **Same-origin authentication & CSP:** All browser image/texture fetches must go through authenticated `/api/catalog/*` endpoints (matching `/api/catalog/minimap` and `requireAnyAuthenticatedAccess`) so WebGL `texImage2D` and Canvas 2D reads are untainted and comply with CSP.
3. **8-bit remote heightmap precision:** `api.bar-rts.com/maps/<slug>/height.png` is an 8-bit grayscale PNG (`0..255` mapped linearly to `minDepth..maxDepth`, typically 1–3 elmos per step). The UI should treat elevation readouts as approximate to the map's heightmap quantization step (`~1–3 elmos`).
4. **Permissions & match lock:** Follows existing lobby edit rules (`canEdit && !isMatchStatusActive(state.matchStatus)`). When locked or viewing as non-editor, the modal opens in read-only exploration mode ("Apply to Lobby" disabled/hidden, local exploration sliders still usable for inspection).
5. **No modifications to local BAR installations** (Standing Safety Rule #1); SDP reads are strictly read-only.

---

## 4. Approaches Considered

### Approach A — Proxied `height.png` + Client-Side Canvas 2D LUT
- Server proxies `api.bar-rts.com` terrain metadata + `height.png`. Browser decodes `height.png` once into a downsampled 512×512 `Uint8Array`, maps each pixel through a 256-entry RGBA lookup table into `ImageData` (~1–2 ms per update), and composites onto Canvas 2D.
- **Trade-offs:** Simplest implementation, no WebGL lifecycle handling; limited to downsampled grid and static flat shading (no animated lava glow or crisp full-res shoreline shaders).

### Approach B — Proxied `height.png` + WebGL Fragment Shader *(Selected)*
- Server exposes two reusable authenticated, cached endpoints:
  - `GET /api/catalog/map-terrain?map=<name>` (elevation extremes, flags, and built-in BAR lava config from SDP).
  - `GET /api/catalog/heightmap?map=<name>` (same-origin cached proxy of `height.png`).
- Browser renders `texture-mq.jpg` + `height.png` at native texture resolution using a dedicated WebGL1 fragment shader (water depth bands, unit-class highlighting, shoreline contour lines, animated glowing lava with coast highlight), layered cleanly under a transparent 2D overlay canvas for start boxes, labels, and cursor crosshair. Includes an automatic Canvas 2D LUT fallback if WebGL is unavailable or context is lost.
- **Trade-offs:** Slightly more renderer boilerplate (shader setup, texture lifecycle, WebGL context-loss / Canvas 2D fallback), in exchange for full native heightmap resolution, GPU-accelerated 60 fps scrubbing, richer lava/water visual clarity, and reusable server endpoints that unlock future map-analysis features (slope overlays, 3D views, elevation tools).

### Approach C — Server-Side PNG Decode + Compact Binary Grid
- Server decodes `height.png` using a custom pure-Node `zlib` PNG parser, downsamples to 256×256, and serves metadata + raw bytes in one response.
- **Trade-offs:** Smaller transfer payload, but requires maintaining a custom server-side PNG decoder and throws away full resolution that WebGL can consume directly from the browser's native PNG decoder.

**Decision:** User selected **Approach B**, specifically valuing both the WebGL visual fidelity and the reusable `/api/catalog/map-terrain` + `/api/catalog/heightmap` endpoints for future features.

---

## 5. Technical Design

### 5.1 Reusable Server Endpoints & Caching

Extend `MapMetadataResolver` (`server/src/analyzer/mapMetadata.ts`) and add two routes in `server/src/index.ts`, guarded by `requireAnyAuthenticatedAccess` (same auth model as `/api/catalog/minimap`):

1. **`GET /api/catalog/map-terrain?map=<springName>`**
   - Resolves `mapName` → `slug` via `MapMetadataResolver` (with fallback lookup via `MapCatalogService.findMap(mapName)` for fileName slugs).
   - Queries `https://api.bar-rts.com/maps/<slug>` (cached in memory for 1 hour, reusing and expanding `dimsCache` into a full cached map details record).
   - Looks up any built-in BAR lava config for `mapName` from the installed BAR SDP (`common/configs/lavamaps/`) via a new read-only helper on `ModOptionsCatalogService` (reusing its existing `LuaTokenParser` + SDP reader):
     - **Path normalization & `trimMapVersion` (mirrors BAR `modules/lava.lua`):** Match SDP paths case-insensitively under `common/configs/lavamaps/`. First try `<mapName>.lua` (preserving spaces and version, e.g., `Hotstepper 5` → `common/configs/lavamaps/hotstepper 5.lua`). If absent, strip trailing version suffix with `/\s+[vV]*[\d.]+$/` (e.g., `AcidicQuarry 5.17` → `acidicquarry.lua`) and try `<trimmed>.lua`.
     - **Lua table schema (verified across all 16 BAR `lavamaps/*.lua` files):** Every file is a static table `local conf = { ... } return conf` (or `local config = { ... } return config`) using only literals and arithmetic (e.g., `5 * 60`, `5 * 6000`) — no function calls or control flow. Extract fields with BAR's `modules/lava.lua` defaults: `level` → `initialLevel` (default `1` elmo), `grow` → `initialGrow` (default `7.5` elmos/s; explicit `0` preserved), `damage` → `damagePerSecond` (default `100`), `tideRhythm` → array of `{ targetLevel (elmos), speed (elmos/s, > 0), dwellSeconds (seconds) }` (default `[{ targetLevel: 4, speed: 1.5, dwellSeconds: 30000 }]` if missing/empty).
   - **Verified `https://api.bar-rts.com/maps/<slug>` JSON schema:** All terrain fields are **top-level**:
     - `minDepth: number` — already a **signed world elevation in elmos** (e.g., `-148` on Supreme Isthmus, `100` on All That Glitters; do NOT negate).
     - `maxDepth: number` — signed max world elevation in elmos (e.g., `655`, `800`).
     - `width: number`, `height: number` — Spring map units (1 unit = 512 elmos).
     - `notDeformable: boolean`, `voidWater: boolean`, `voidGround: boolean` — top-level booleans (coerced via `Boolean(...)`).
     - `tidalStrength: number` — top-level number.
   - Returns `MapTerrainMetadata` (defined in `shared/src/types.ts`):
     ```ts
     export interface LavaTideStage {
       targetLevel: number;  // world elmos
       speed: number;        // unsigned elmos / second (> 0)
       dwellSeconds: number; // seconds held after reaching targetLevel
     }

     export interface MapDefaultLavaConfig {
       initialLevel: number;
       initialGrow: number;
       damagePerSecond: number;
       tideRhythm: LavaTideStage[];
       source: 'sdp';
     }

     export interface MapTerrainMetadata {
       mapName: string;
       slug: string | null;
       widthElmos: number | null;
       heightElmos: number | null;
       minHeight: number | null;   // api.bar-rts.com top-level `minDepth` (signed elmos)
       maxHeight: number | null;   // api.bar-rts.com top-level `maxDepth` (signed elmos)
       notDeformable: boolean;
       voidWater: boolean;
       voidGround: boolean;
       tidalStrength: number | null;
       hasHeightmap: boolean;      // true when slug resolved and minHeight/maxHeight are finite
       defaultLava: MapDefaultLavaConfig | null;
     }
     ```
   - Never 404s merely because `api.bar-rts.com` doesn't know a local map: returns `200` with `hasHeightmap: false`, `minHeight: null`, `maxHeight: null`, and any `defaultLava` found, so the client can gracefully display controls without error popups. (Returns `400` only when `map` query param is missing.)

2. **`GET /api/catalog/heightmap?map=<springName>`**
   - Fetches `https://api.bar-rts.com/maps/<slug>/height.png` through `MapMetadataResolver.getHeightmapImage(mapName)` with an LRU memory cache (bounded byte/count cap, e.g., 16 entries, 8 MB max per PNG, 1-hour TTL) and strict `image/png` content-type validation.
   - **Verified `height.png` format:** 8-bit linear grayscale RGBA PNG (`R = G = B`, `A = 255`, no `gAMA`/`sRGB`/`iCCP` chunks), top-left origin (`y = 0` is North), aligned 1:1 with `texture-mq.jpg`, mapping `0..255` linearly to `[minHeight, maxHeight]`.
   - Returns `200 image/png` with `Cache-Control: private, max-age=3600`, or `404 HEIGHTMAP_UNAVAILABLE` if absent.

*(Builder call: in-memory LRU cache sizes and timeouts match `MapMetadataResolver`'s existing conventions; optional disk caching is unnecessary for v1 given 1-hour memory cache + browser `max-age=3600`.)*

---

### 5.2 Exact BAR Water, Fordability & Lava Physics Model

Implemented as a pure, framework-free module in `shared/src/waterLavaLogic.ts` (or `web/src/waterLavaLogic.ts` — builder call: put pure types in `shared/src/types.ts` and pure math in `shared/src/waterLavaLogic.ts` so both server tests and web UI share it cleanly):

#### A. Terrain Height & Water Depth (`map_waterlevel`)
From BAR's `luarules/gadgets/map_waterlevel.lua`:
- Original ground height at heightmap sample `hNorm ∈ [0, 1]`:
  $$H_{\text{orig}} = \text{minHeight} + h_{\text{Norm}} \cdot (\text{maxHeight} - \text{minHeight})$$
- `map_waterlevel` (integer, default `0`) shifts the entire heightmap by `-waterLevel` while the water plane remains at `Y = 0`:
  $$H_{\text{eff}} = H_{\text{orig}} - \text{waterLevel}$$
- Water depth at that point:
  $$D = -H_{\text{eff}} = \text{waterLevel} - H_{\text{orig}}$$
  - `D <= 0`: **Dry Land** (elevation above water = `-D`)
  - `D > 0`: **Submerged** (water depth = `D` elmos)

#### B. BAR Unit Fordability & Navigability Bands (`gamedata/movedefs.lua`)
Exact depth constants verified from BAR's `gamedata/movedefs.lua`:

| Band ID | Depth Range `D` (elmos) | What Can Traverse | Visual Role |
| :--- | :--- | :--- | :--- |
| `dry` | `D <= 0` | All land units & land buildings | Unshaded minimap terrain (optional subtle shoreline rim) |
| `tick_shallow` | `0 < D <= 5` | Ticks (`DEPTH.TICK = 5`), all standard bots/tanks, hover, amph, air — **too shallow for ships** | Pale turquoise / shoreline tint |
| `land_fordable` | `5 < D <= 8` | Standard bots & tanks (`MAX_SHALLOW = 20`, slowed above `4`), hover, amph, air — **too shallow for ticks & ships** | Light cyan-teal (fordable land) |
| `ford_and_ship` | `8 <= D <= 15` | **Overlap zone:** standard bots & tanks can still ford (`<= 20`) **AND** surface ships (`MIN_SHALLOW = 8`) can navigate! | Distinct bright aqua / teal-blue |
| `ford_and_sub` | `15 < D <= 20` | **Overlap zone:** standard bots & tanks at max wading depth (`<= 20`) **AND** surface ships + submarines/capitals (`SUBMERGED = 15`) can navigate! | Medium-deep cobalt-aqua |
| `deep` | `D > 20` | **Not fordable by standard bots/tanks.** Navigable by ships, subs/capitals, amphibious (`AMPHIBIOUS = 5000`), hovercraft, and air. | Deep ocean blue (darker with depth) |

**Interactive Unit-Class Filter Pills (in Planner Modal):**
Players can inspect either **All Zones** (default multi-band view) or focus a specific unit class so passable vs. impassable terrain pops immediately:
- **All Zones** (default: color-coded bands above)
- **Standard Bots & Tanks** (`D <= 20` passable; `D > 20` blocked; subtle warning tint `4 < D <= 20` where wading slowdown applies)
- **Ticks / Light Scouts** (`D <= 5` passable; `D > 5` blocked)
- **Surface Ships** (`D >= 8` navigable; `D < 8` blocked/beached)
- **Subs & Capital Ships** (`D >= 15` navigable; `D < 15` blocked)
- **Amphibious & Hover** (all depths traversable — highlights shallow vs. deep transition for context)

#### C. Lava & Lava Tides (`map_waterislava`, `modules/lava.lua`, `map_lava.lua`)
From BAR's `modoptions.lua`, `modules/lava.lua`, and `luarules/gadgets/map_lava.lua`:

- **Exact BAR `modoptions.lua` defaults & bounds (source of truth for UI & diffing):**
  | ModOption Key | Type | BAR Default | Bounds / Values |
  | :--- | :--- | :--- | :--- |
  | `map_waterlevel` | `number` | `0` | `-10000..10000`, step `1` |
  | `map_waterislava` | `bool` | `false` (`'0'`) | `'0'` / `'1'` |
  | `map_lavatiderhythm` | `list` | `'default'` | `'default' \| 'enabled' \| 'disabled'` |
  | `map_lavatidemode` | `list` | `'lavastartlow'` | `'lavastartlow' \| 'lavastarthigh'` |
  | `map_lavahighlevel` | `number` | `0` | `0..10000`, step `1` |
  | `map_lavahighdwell` | `number` | `60` | `1..30000` (seconds), step `1` |
  | `map_lavalowlevel` | `number` | `0` | `0..10000`, step `1` |
  | `map_lavalowdwell` | `number` | `300` | `1..30000` (seconds), step `1` |
  | `map_tweaklava` | `string` (hidden) | `''` | raw `{Height, Rate, Dwell}` tuples |
  | `disablemapdamage` | `bool` | `false` (`'0'`) | `'0'` / `'1'` |
  *(Builder call: define these verified constants in `shared/src/waterLavaLogic.ts` and also include them in `server/src/catalog/modOptionsParser.ts`'s `buildFallbackCatalog` so fallback catalogs stay in lockstep with BAR's SDP.)*

- **Active lava detection & native lava map lock:**
  - Lava is active when `!voidWater` AND (`defaultLava !== null` OR `map_waterislava === '1'` / `'true'`).
  - **Native lava maps (`defaultLava !== null && !voidWater`):** BAR's `modules/lava.lua` always activates lava on these maps regardless of `map_waterislava` — lava **cannot** be turned off via modOptions. In the planner modal, the `(Water)` mode toggle is disabled on native lava maps with a clear badge (`"Native lava map — lava is always active"`), while `Water Level` remains editable to shift terrain relative to lava.
  - **Critical BAR coupling on native lava maps:** `modules/lava.lua` evaluates `modTideRhythm = (map_waterislava and map_lavatiderhythm) or "default"`. Therefore, when overriding (`enabled`) or disabling (`disabled`) tides on a native lava map, **Apply to Lobby MUST also set `map_waterislava = '1'`**. When tides are set back to `default` on a native lava map, both `map_waterislava` and `map_lavatiderhythm` clear to `null`.

- **Composition with `map_waterlevel`:** `map_waterlevel` shifts ground down by `-waterLevel` at frame 0; the lava plane moves at world elevation `lavaLevel >= 0`. Therefore a point is submerged in lava when:
  $$H_{\text{eff}} < \text{lavaLevel} \iff H_{\text{orig}} < \text{waterLevel} + \text{lavaLevel}$$
  In lava mode, there are **no fordable lava bands**—any ground below `lavaLevel` is lethal lava (damaging and slowing all ground/amphibious/hover units in it), while land above `lavaLevel` is safe. (The shader renders molten orange/red depth gradient + bright glowing coast contour right along the shoreline.)

- **`map_tweaklava` wire format, precedence & malformed fallback (exact `modules/lava.lua` rules):**
  - Raw string (NOT base64), whitespace stripped, matched by `{...}` groups containing exactly 3 comma-separated numbers `{targetLevel, speed, dwellSeconds}` (e.g., `{0, 6, 60},{100, 3, 20}`), where `targetLevel >= 0` (elmos), `speed > 0` (unsigned elmos/s), and `dwellSeconds >= 0` (seconds).
  - **Precedence:** Evaluated **only** when lava is active AND `map_lavatiderhythm === 'enabled'` AND `map_tweaklava` is non-empty and not `'0'`.
  - **Malformed fallback:** If parsing fails, falls back to `defaultLava.tideRhythm` (if native lava map) else static `{ targetLevel: 4, speed: 1.5, dwellSeconds: 30000 }`, and displays an inline warning badge with a one-click Clear button.

- **Tide Schedule Resolution** (exact match to `modules/lava.lua`):
  1. `effectiveTideRhythm = (isLavaModOptionEnabled ? map_lavatiderhythm : 'default')`.
  2. `'disabled'`: if `defaultLava`, single stage `[{ ...defaultLava.tideRhythm[0], dwellSeconds: 30000 }]` with `initialLevel = defaultLava.tideRhythm[0].targetLevel`, `initialGrow = defaultLava.tideRhythm[0].speed`; else static `{ targetLevel: 4, speed: 1.5, dwellSeconds: 30000 }` with `initialLevel = 4`, `initialGrow = 1.5`.
  3. `'default'`:
     - If `defaultLava`, use `defaultLava.tideRhythm`, `defaultLava.initialLevel`, `defaultLava.initialGrow`.
     - Else static `[{ targetLevel: 4, speed: 1.5, dwellSeconds: 30000 }]` (`initialLevel = 4`, `initialGrow = 1.5`).
  4. `'enabled'`:
     - If `map_tweaklava` is non-empty and not `'0'`: parse via `validateTideRhythm`; if valid, `stages = parsed`, `initialLevel = stages[0].targetLevel + 1`, `initialGrow = stages[0].speed`; if invalid, apply malformed fallback above.
     - Else build BAR's standard 2-stage cycle:
       - `lowStage = { targetLevel: map_lavalowlevel, speed: 7.5, dwellSeconds: map_lavalowdwell }`
       - `highStage = { targetLevel: map_lavahighlevel, speed: 4.5, dwellSeconds: map_lavahighdwell }`
       - Order: `lavastartlow` → `[lowStage, highStage]`; `lavastarthigh` → `[highStage, lowStage]`.
       - Initial state: `initialLevel = stages[0].targetLevel + 1`, `initialGrow = stages[0].speed`.

- **Exact Piecewise-Linear Tide Simulation (mirrors `map_lava.lua` `updateLava()` verbatim):**
  - State starts at `t = 0`: `level = initialLevel`, `grow = initialGrow` (signed rate), `stageIdx = 0`, `continueAtSec = 0`.
  - Exact transition rules matching BAR's 30 fps loop analytically:
    1. If `(grow < 0 && level < stages[stageIdx].targetLevel)` OR `(grow > 0 && level > stages[stageIdx].targetLevel)` (which fires immediately at `t = 0` for Hotstepper 5's `level=100, grow=7.5, target=90` and for standard/tweaklava's `level=target+1, grow=speed`): stop moving (`grow = 0`), hold at `level` until `continueAtSec = t + stages[stageIdx].dwellSeconds`.
    2. Next, if `t >= continueAtSec` (which fires immediately at `t = 0` when `initialGrow === 0`, or when `initialGrow > 0 && initialLevel <= stages[0].targetLevel`, mirroring `map_lava.lua`'s two-branch `if (crossed) ... if (gameframe == tideContinueFrame) ...` order): advance `stageIdx = (stageIdx + 1) % stages.length` and set `grow = level < next.targetLevel ? next.speed : -next.speed`.
    3. While `grow !== 0`, advance linearly: `dt = abs(target - level) / abs(grow)`, reaching `target` at `t + dt`, then hold for `stages[stageIdx].dwellSeconds`, then advance `stageIdx = (stageIdx + 1) % stages.length` and set `grow = level < next.targetLevel ? next.speed : -next.speed`. (For single-stage static schedules where `dwellSeconds >= 10000`, treat as static lava with no tide scrubber needed.)
  - Precompute keyframes for 1 full cycle (or 2 full cycles for 2-stage schedules, capped at e.g. 60 min for long multi-stage maps like Special Hotstepper). Evaluating `evaluateLavaLevelAtTime(timeline, tSec)` is exact and matches BAR in-game to `< 0.5 elmo`.

#### D. BAR Footgun Warnings
Display concise, non-blocking inline warnings in the planner whenever applicable:
- **`disablemapdamage` is enabled in lobby OR `terrain.notDeformable === true`:** Warn that `map_waterlevel` will have no effect in-game while map deformation is disabled (with a one-click "Enable Map Deformation" action for editors if `disablemapdamage` caused it!).
- **`terrain.voidWater === true`:** Warn that this map uses void water (water/lava planes are disabled by BAR).
- **Startbox Flood Warning:** Compute the % of each ally team's start box that is submerged (at static water level, or at peak high tide in lava mode) and flag any team whose start box is > 50% (warning) or > 90% (critical) submerged!

---

### 5.3 WebGL Fragment Shader Renderer (+ Canvas 2D Fallback)

New module `web/src/components/WaterLavaCanvasRenderer.ts`:
- **Dual-layer stack** (shared by both the planner modal and the main `MapAndBoxesPanel` overlay):
  - **Bottom layer:** `<canvas>` with WebGL1 context (`antialias: false`, `preserveDrawingBuffer: false`, `alpha: true`).
  - **Textures:**
    - `u_minimap` (unit 0): `texture-mq.jpg` (optional; if unavailable, renders a subtle elevation hillshade from `height.png`).
    - `u_heightmap` (unit 1): `height.png` (LINEAR filtering for smooth sub-pixel shorelines).
    - Both textures are uploaded with matching orientation (`UNPACK_FLIP_Y_WEBGL = true` for standard WebGL bottom-left UV space, matching top-left PNG/JPEG alignment verified on Supreme Isthmus) and `UNPACK_COLORSPACE_CONVERSION_WEBGL = gl.NONE` so heightmap values suffer zero gamma conversion.
  - **Uniforms:** `u_minHeight`, `u_maxHeight`, `u_waterLevel`, `u_lavaActive`, `u_lavaLevel`, `u_unitFilter` (0..5), `u_overlayOpacity` (e.g., `0.78` in modal, `0.62` subtle mode on main map), `u_timeSec` (drives subtle animated lava glow in modal; static `0` on main map to avoid idle GPU spin), `u_hasMinimap`.
  - **Shader effects:**
    - Computes exact `depth` (water mode) or `lavaDepth` (lava mode) per pixel from `u_heightmap.r`.
    - In **Water mode:** blends depth-band colors over the minimap texture with crisp shoreline contour (using `fwidth`-free neighbor height sampling or narrow smoothstep around `D = 0`, `D = 8`, `D = 20`) and dims/highlights according to `u_unitFilter`.
    - In **Lava mode:** renders glowing molten gradient (bright orange-yellow shore coast transitioning to deep magma red-orange with gentle procedural noise shimmer when playing/animating) and crisp safe-land edge; leaves dry land clean so map terrain stays readable.
  - **WebGL lifecycle & fallback:**
    - Handles `webglcontextlost` / `webglcontextrestored`.
    - If WebGL fails to initialize (headless tests, disabled GPU, context exhaustion), automatically falls back to an internal Canvas 2D 256-entry LUT renderer using the exact same color/band math so the feature still works everywhere.
  - **Top layer:** Transparent 2D `<canvas>` for crisp DPR-scaled start-box polygons/rects, team labels, and hover crosshair/tooltip anchor. On the main `MapAndBoxesPanel`, the existing start-box canvas itself sits cleanly above the optional WebGL/fallback backdrop layer (or composites the rendered backdrop directly) so drag-drawing and Shift-lasso start boxes behave identically to today!

---

### 5.4 User Interface & Interaction Design

#### A. Main Lobby (`MapAndBoxesPanel.ts`)
- Add a **"Water / Lava"** button in `.custom-map-actions` right beside **Browse Maps** (visible to **all** lobby members, not just editors, so anyone can inspect — button label or icon shows an active blue/orange badge dot when custom water or lava is configured, e.g., `Water +45` or `Lava Tides`).
- **Subtle Live Overlay on Main Map Canvas:**
  - Active automatically whenever `map_waterlevel != 0`, `map_waterislava` is enabled, or the selected map has `defaultLava`.
  - For static water/lava: renders the configured water/lava surface directly over the minimap underneath the start boxes.
  - For lava tides: shows the starting tide level (or high-tide dashed outline / subtle pill caption underneath: e.g., `Lava Tides: 20 → 140 elmos · Open Planner to scrub`), without spinning an animation loop on the idle lobby screen.
  - Small compact toggle pill on the map caption line (`Hide water overlay` / `Show water overlay`) so hosts drawing start boxes can toggle the tint off temporarily if desired.

#### B. Water / Lava Planner Modal (`web/src/components/WaterLavaPlannerModal.ts`)
Follows the same modal conventions as the Browse Maps & Custom Units modals (`Escape` to close, backdrop click to close, accessible `role="dialog"`, focus management, dark tactical BAR styling in `web/src/custom-ux.css`):

```
+-------------------------------------------------------------------------+
| Water / Lava Planner — Supreme Isthmus v2.1  [Range: -148 to +655]  [X] |
+-------------------------------------------------------------------------+
|  [ Map Preview Canvas (WebGL + Start Boxes) ]  |  Mode: (Water) (Lava)  |
|                                                |  --------------------  |
|  - Interactive hover cursor readout bar:       |  Water Level: [---o--] |
|    "Elev: +12 | Depth: 18 (Fordable + Ships)"  |  [-148 .. +655] [ 30 ] |
|  - [x] Show Start Boxes                        |  Quick: [Reset 0] ...  |
|  - Area breakdown: 42% Dry · 14% Ford · 44% Sea|                        |
|                                                |  (When Lava selected:) |
|  Unit Class View (Water mode):                 |  Tides:                |
|  [All] [Bots/Tanks] [Ticks] [Ships] [Subs]     |  (Default|Custom|Off)  |
|  [Amphib/Hover]                                |  Start: (Low) (High)   |
|                                                |  Low:  [---o--] [ 20 ] |
|  [Compact Color Legend Swatches]               |  Dwell: [ 300 ] s      |
|                                                |  High: [---o--] [ 140 ]|
|                                                |  Dwell: [  60 ] s      |
+------------------------------------------------+------------------------+
| (Shown when Lava Tides active — Default, Custom, or existing tweaklava) |
|  Lava Tide Timeline  [▶ Play] [1x|5x|20x]  t = 05:12 (Rising · 84 elmo) |
|  +-------------------------------------------------------------------+  |
|  |  140 |        /-----\               /-----\                       |  |
|  |   84 |......./..[|]..\............./.......\  (clickable SVG chart)|  |
|  |   20 |------/         \-----------/         \-----                |  |
|  +-------------------------------------------------------------------+  |
|  Time: [====================o==============================] 05:12/15:00|
|  Quick Jump: [Start Low (20)] [Peak High (140)] [Stage 3 ...]           |
+-------------------------------------------------------------------------+
| [!] Warnings (if any: Map Deform off / Startbox flooded)                |
| [Reset to Map Default]                    [Cancel]  [Apply to Lobby]    |
+-------------------------------------------------------------------------+
```

**Key UX details:**
- **Smart slider ranges:** Water Level slider bounds automatically adapt to the selected map's `[minHeight, maxHeight]` (with a small buffer, e.g., `[minHeight - 50, maxHeight + 50]`), while numeric inputs still allow any valid BAR range (`-10000..10000`). Lava Low/High sliders adapt to `[0, max(maxHeight - waterLevel + 50, 200)]`.
- **Quick presets / reference ticks on sliders:**
  - Water Level quick buttons: `Default (0)`, `25% Flood`, `50% Flood`, `75% Flood` (computed from the heightmap histogram so one click finds an interesting water level even on maps with unusual elevation offsets like All That Glitters `[100..800]`!).
  - Lava Tide quick jump buttons: jump the time scrubber directly to each distinct low/high plateau (e.g., `Low (20)`, `High (140)`, or each wave peak on native lava maps like Hotstepper 5).
- **Area coverage stats (computed once from heightmap histogram):** Live readout of `% Dry Land`, `% Fordable (0–20)`, `% Ship-Navigable (≥ 8)`, `% Deep (> 20)` in Water mode, or `% Safe Land` vs `% Submerged in Lava` (at current scrubbed time, plus `% Safe at Peak High Tide`) in Lava mode.
- **Lava Tide Timeline (SVG elevation-vs-time chart + time scrubber):**
  - Plots the exact piecewise-linear lava height curve across the full cycle (or 2 cycles for simple 2-stage tides), with horizontal reference lines for the map's `minHeight`/`maxHeight` (adjusted by `waterLevel`) and shaded band for startbox elevation range if helpful.
  - Clicking or dragging on the SVG chart **or** dragging the range slider below scrubs `t` in real time, updating the WebGL map canvas, the vertical playhead line, the live phase badge (`Holding Low`, `Rising +4.5/s`, `Holding High`, `Falling -7.5/s`), and the `% Safe Land` readout at 60 fps.
  - `▶ Play / ⏸ Pause` button with speed toggle (`1×`, `10×`, `30×` — default `10×` or `20×` so a 5-minute tide cycle animates in ~15–30 seconds).
- **Atomic Apply & Clean ModOptions Diffing:**
  - Clicking **Apply to Lobby** computes the minimal `updates: Record<string, string | null>` diff against BAR defaults (clearing keys back to `null` when reset to defaults, matching `ModOptionsPanel`'s conventions) and calls `onSetModOptions({ updates })`.
  - Keys managed: `map_waterlevel`, `map_waterislava`, `map_lavatiderhythm`, `map_lavatidemode`, `map_lavahighlevel`, `map_lavahighdwell`, `map_lavalowlevel`, `map_lavalowdwell` (and `map_tweaklava: null` only if the user explicitly clicks "Clear Custom Tweaklava" or switches to standard tides; plus `disablemapdamage: null` only if user clicks the warning's fix button).
  - **Cleanup semantics (builder call):** On a non-lava map, switching from Lava back to Water and clicking **Apply to Lobby** clears `map_waterislava` AND all `map_lava*` keys (`map_lavatiderhythm`, `map_lavatidemode`, `map_lavahighlevel`, `map_lavahighdwell`, `map_lavalowlevel`, `map_lavalowdwell`) back to `null` so `ModOptionsPanel` does not retain stale "Modified" badges for inactive lava options. On a native lava map, selecting `Custom` or `Disabled` tides automatically sets `map_waterislava = '1'` (required by BAR `modules/lava.lua`); selecting `Default` clears `map_waterislava` and all `map_lava*` keys back to `null`.
  - Changes made in `ModOptionsPanel` automatically reflect in the planner and main map overlay on next render, and vice versa.

---

## 6. What's Left to the Builder

Items explicitly left to implementation judgment (sensible defaults proposed above, no need to re-ask):
- Exact CSS token choices, spacing, responsive breakpoints, and color hex values for depth bands and lava shader ramps (must maintain clear visual contrast and colorblind-legible brightness gradation across bands).
- Exact heightmap histogram sampling stride (e.g., sampling `height.png` onto a 256×256 offscreen canvas once on load for instant area-% statistics, startbox flood %, and cursor elevation lookups without stalling the main thread).
- Exact LRU cache limits (`MAX_CACHED_HEIGHTMAPS`, max bytes) and timeout values in `MapMetadataResolver`.
- Whether `MapAndBoxesPanel` mounts a sibling WebGL backdrop canvas behind its existing 2D startbox canvas or draws the WebGL canvas into the 2D canvas (`ctx.drawImage(glCanvas, ...)`) — drawing from a shared offscreen WebGL renderer into `MapAndBoxesPanel`'s existing 2D canvas keeps the DOM/pointer-event code untouched and avoids creating multiple active WebGL contexts simultaneously! *(Recommended builder pattern.)*
- Test file organization, mocks for `api.bar-rts.com` / WebGL fallback in jsdom, and exact wording of the `CHANGELOG.md` player-facing entry.

---

## 7. Verification & Acceptance Criteria

1. **Server tests (`server/tests/`):**
   - `GET /api/catalog/map-terrain` returns accurate `minHeight`, `maxHeight`, `notDeformable`, `voidWater`, and SDP `defaultLava` (e.g., parsing a Hotstepper-style Lua table), caches responses, rejects unauthenticated callers (`401`), and degrades gracefully (`hasHeightmap: false`) for unknown local maps.
   - `GET /api/catalog/heightmap` proxies PNG bytes with `image/png`, enforces size/type limits, caches responses, and returns `404` cleanly when unavailable.
2. **Pure logic tests (`shared/` or `web/tests/`):**
   - Depth calculation & unit-class classification matches BAR `movedefs.lua` boundary values (`0`, `5`, `8`, `15`, `20`, `21`).
   - Lava tide simulation matches BAR `modules/lava.lua` + `map_lava.lua` (both `lavastartlow` and `lavastarthigh`, rise `4.5/s`, fall `7.5/s`, dwell holds, multi-stage `defaultLava`, and `map_tweaklava` read-only parsing).
   - Composition of `map_waterlevel` + `lavaLevel` and minimal `set_mod_options` diff generation.
   - Startbox flood percentage & warning triggers (`disablemapdamage`, `notDeformable`, `voidWater`).
3. **UI tests (`web/tests/`):**
   - Opening/closing modal, editor Draft & Apply vs. non-editor read-only mode, Canvas 2D fallback when WebGL is unavailable in jsdom, mode switching (Water ↔ Lava), tide scrubber updates, and main map overlay visibility when water/lava options are non-default.
4. **Full repo checks:** `npm run build && npm run typecheck && npm test` pass with zero regressions, plus a player-facing entry prepended to `CHANGELOG.md`.
