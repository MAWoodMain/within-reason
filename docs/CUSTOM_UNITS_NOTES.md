# Notes: Authoring Custom Units & Mode Mutators in Within Reason

> [!NOTE]
> **Implemented:** Drop-in standalone custom units (`mutators/units/<unit_id>/unit.json`), server-composed `.sdz` mutators, mode scoping, and automatic launcher syncing are now live in `server/src/mutators/mutatorService.ts` and `launcher/internal/launch/launch.go`. For the full contributor and coding-agent guide (including 4 live examples under `mutators/units/` and `npm run validate:units` / `npm run verify:unit`), see **[docs/CUSTOM_UNIT_AGENT_GUIDE.md](CUSTOM_UNIT_AGENT_GUIDE.md)**.

These notes document how to author **fully custom units and game modes** (custom 3D models, textures, scripts/animations, weapons, icons, sounds, and custom Lua abilities) using Within Reason's mutator architecture — without modifying anyone's normal BAR installation and without breaking `0..T` replay catch-up.

---

## 1. High-Level Architecture

Recoil/Spring natively supports **mutator archives** (`.sdz` zip files that declare `depend = { "<base BAR game>" }` in `modinfo.lua`). A mutator overlays only your new/changed files on top of the stock BAR archive in the engine's VFS.

Because we already control all three layers of the stack, distribution can be completely automatic for friends:

```mermaid
flowchart LR
    Host["Host picks Mutator Pack\n(in Web Lobby)"] --> Server["bar-resume Server\n(serves /api/mutators/*.sdz)"]
    Server --> Dedicated["spring-dedicated\nRewrites Gametype + modChecksum\nin GameData"]
    Server --> Workers["AI Workers (spring-headless)\nMount same .sdz in isolated games/"]
    Server --> Launcher["bar-resume-launcher\nAuto-downloads .sdz into\nisolated games/ before launch"]
    Launcher --> StockBAR["Stock BAR Client\n(normal BAR install untouched)"]
    Dedicated <--> StockBAR
    Dedicated <--> Workers
```

---

## 2. Anatomy of a BAR Mutator Archive (`.sdz`)

A `.sdz` is just a standard ZIP file placed inside `<isolation-dir>/games/`. Minimal structure:

```text
bar_resume_custom_pack_v1.sdz
├── modinfo.lua                        # Declares dependency on exact replay BAR version
├── units/
│   └── zzz_my_custom_unit.lua         # UnitDef (stats, weaponDefs, objectName, script, buildPic)
├── objects3d/
│   └── zzz_my_custom_unit.dae         # 3D model (.s3o or Assimp-supported .dae / .gltf / .obj)
├── unittextures/
│   ├── zzz_my_custom_unit_1.dds       # Diffuse + teamcolor alpha (tex1)
│   └── zzz_my_custom_unit_2.dds       # Glow / reflectivity / normal (tex2)
├── scripts/
│   └── zzz_my_custom_unit.lua         # LUS (Lua Unit Script): Create, AimWeapon1, FireWeapon1, Killed
├── unitpics/
│   └── zzz_my_custom_unit.dds         # Build menu icon
├── sounds/
│   └── zzz_custom_cannon.wav          # Optional custom SFX
└── luarules/
    └── gadgets/
        └── zzz_bar_resume_custom.lua  # Optional custom abilities / post-T spawning / build-menu unlock
```

### Example `modinfo.lua`
BAR's base `modinfo.lua` exposes `name = "Beyond All Reason"`, `version = "test-32279-1d0dc3b"` (the replay's exact `Gametype` string). A mutator overlays it dynamically:

```lua
return {
    name = "BAR Resume Custom Pack",
    shortName = "BYAR",
    version = "custom-v1",
    mutator = "BarResumeCustom",
    game = "Beyond All Reason",
    shortGame = "BYAR",
    modtype = 1,
    depend = {
        "Beyond All Reason test-32279-1d0dc3b", -- generated dynamically per replay version!
    },
}
```

> [!TIP]
> Because BAR's version string (`test-32279-1d0dc3b`) changes frequently, the `bar-resume` Node server can **stamp `modinfo.lua` dynamically** when packaging/serving the `.sdz` for a room so one custom unit pack works automatically across any replay's BAR version!

---

## 3. Preserving Bit-Exact `0..T` Replay Catch-Up (Critical Rules)

The `.sdfz` demo stream encodes unit build orders as **negative numeric `UnitDefID`s** (`cmdID = -unitDefID`) and replays every original command from frame `0` to `T`. To prevent shifting IDs or diverging the replay before handoff:

1. **Always prefix custom def names with `zzz_`:**
   - Verified in Recoil (`rts/Lua/LuaParser.cpp:1220` + `rts/Sim/Units/UnitDefHandler.cpp:42-54`): `LuaTable::GetKeys()` runs `std::stable_sort(data.begin(), data.end())` before assigning sequential `UnitDefID`s (`1..N`).
   - Naming custom units, weapons, and features `zzz_*` (e.g. `zzz_siege_titan`, `zzz_siege_titan_dead`) guarantees they sort **strictly after** all stock BAR defs, so every stock BAR `UnitDefID` (`1..M`) keeps its exact original number.
2. **Do not modify existing BAR unit stats at frame `0`:**
   - If you only *add* `zzz_*` units and leave existing BAR `UnitDef`s untouched, frames `0..T` simulate identically to the original match.
3. **Keep custom LuaRules gadgets dormant until `frame >= targetFrame`:**
   - Pass `bar_resume_target_frame` (e.g. via `[MODOPTIONS]`) so any custom gadget checks `if Spring.GetGameFrame() < targetFrame then return end`.
   - Avoid calling `math.random()` inside custom gadget `Initialize()` or pre-`T` callins — touching the synced RNG before `T` will alter projectile spread/randomness during `0..T`!
4. **How to make custom units buildable without touching `0..T`:**
   - **Option A (Safest for `0..T` sync — `/give` or post-`T` gadget):** Spawn custom units at frame `T` (or on demand live via chat/UI commands handled by your custom LuaRules gadget), OR have your gadget inject build options / spawn a custom factory at `frame == targetFrame`.
   - **Option B (`buildoptions` in `unitdefs_post` / `tweakdefs`):** Appending `"zzz_my_custom_unit"` to the *end* of an existing factory/constructor's `buildoptions` list in `tweakdefs` generally doesn't affect `0..T` because build orders in `.sdfz` reference `-unitDefID` (not build-button slot index), *though* you should verify with a headless sync test on a real replay to make sure no BAR gadget iterates `buildoptions` with synced RNG.

---

## 4. Changes Needed in `bar-resume` Later

### A. Engine (`spring-dedicated`, ~small patch)
- **Rewrite `Gametype=` in `GameData` `setupText`** to the mutator's `"<name> <version>"` string (right alongside our existing `RewriteSetupTextPlayerNames` in `main.cpp`).
- **Recompute `modChecksum`** in `GameData` (`dsGameData->SetModChecksum(...)`) for the mutator archive (using Recoil's `archiveScanner->GetArchiveCompleteChecksumBytes(...)` — just like `rts/Game/PreGame.cpp:316-320`), because the `.sdfz` demo's original `modChecksum` only hashed stock BAR.
  - Note: `spring-dedicated` itself doesn't load `archiveScanner` by default in resume mode, so either pass `--resume-mod-checksum <hex>` from `MatchRunner` (computed once via a quick helper or `spring-headless`/unitsync) OR link/call `archiveScanner` in `spring-dedicated` when a mutator is active.

### B. Server (`server/src/`)
- Store custom unit packs under a configurable directory (e.g. `/data/mutators/<pack-name>/`).
- Dynamically zip the pack with a generated `modinfo.lua` pointing `depend` at the room's exact `replay.gameType`, compute its SHA-256 (for launcher caching), and serve it via an authenticated endpoint:
  - `GET /api/rooms/:id/mutator.sdz?token=...`
- Extend `LaunchPayload` with optional `mutator?: { fileName: string; sha256: string; downloadUrl: string; gameType: string }`.
- Copy/symlink the generated `.sdz` into each AI worker's isolated `games/` directory (`MatchRunner`).

### C. Launcher (`launcher/`)
- If `LaunchPayload.mutator` is present:
  - Download `mutator.sdz` (cached by `sha256` in a launcher cache folder so friends only download it once!) and copy/link it into `<isolation-dir>/games/<fileName>`.
  - Still run `pr-downloader` for the base BAR `gameType` and `mapName` as usual so the mutator's `depend` resolves cleanly.
  - Normal BAR installation remains **100% untouched**.

### D. Web Lobby (`web/`)
- Add an optional **"Custom Pack / Mutator"** selector for the host (plus optional live **"Spawn Unit"** command panel if we also wire `/give` through `spring-dedicated`).

---

## 5. Fast Prototyping Path (Recommended Order)

1. **Step 1 — Zero-download prototype (`tweakdefs` + `/give`):**
   - Before dealing with `.sdz` packaging and 3D models, test the full gameplay loop by injecting a `zzz_*` cloned custom unit (reusing an existing BAR model at 1.5× scale with wild custom weapons/stats) via `[MODOPTIONS] tweakdefs=` and spawning it at frame `T` via `/give`.
   - Zero launcher changes, zero client downloads, validates `0..T` replay sync immediately!
2. **Step 2 — First minimal `.sdz` mutator (1 custom model + 1 Lua script):**
   - Build a tiny `.sdz` containing one `.dae`/`.s3o` model (Assimp is already compiled into Recoil, so `.dae` / `.gltf` exported from Blender work out of the box alongside classic `.s3o`), one `units/zzz_*.lua`, and one `scripts/zzz_*.lua`.
   - Wire `modChecksum` override in `spring-dedicated` + `.sdz` auto-download in `bar-resume-launcher`.
   - Verify with a 2-client headless E2E test (`frame=1800`, zero desyncs!).
3. **Step 3 — Custom LuaRules mechanics & AI awareness:**
   - Add custom abilities/spawners in `luarules/gadgets/zzz_*.lua` gated on `Spring.GetGameFrame() >= targetFrame`.
   - Note on `BARb` AI: `BARb` reads `UnitDefs` dynamically at init, so it can fight against custom units automatically; getting `BARb` to *build* custom units requires either matching standard BAR `customparams` / unit categories or adjusting BARb's behaviour config JSONs in the mutator.

---

## 6. Gotchas to Keep in Mind When Prototyping
- **BAR `unitdefs_post.lua` expectations:** BAR's `gamedata/unitdefs_post.lua` normalizes every `UnitDef` (weapon fields, `customparams`, movement classes, buildpics). Cloning a similar stock BAR unit def as a starting template avoids missing-field Lua errors during game load.
- **ArchiveCache invalidation:** When a new `.sdz` is placed into `<isolation-dir>/games/`, Recoil scans it automatically on launch (fast — only hashes the small `.sdz` because base BAR is already cached in `ArchiveCache*.lua`).
- **Synced RNG hygiene:** Never call `math.random()` inside custom gadget `Initialize()` or before `targetFrame`.
- **Assimp model scale/orientation:** Recoil's Assimp loader supports `.dae`/`.obj`/`.gltf` with a companion `<model>.dae.lua` metadata file for piece hierarchy, radius, height, and textures — much easier to author in Blender than legacy `.s3o` tools.
