# Custom units and mode mutators in Within Reason

For implementation steps see the [contributor guide](CUSTOM_UNIT_AGENT_GUIDE.md). For builder and balance controls see [per-unit options](CUSTOM_UNIT_GRANULAR_OPTIONS.md).

## 1. How a room gets its mutator

Recoil mounts an `.sdz` ZIP archive over the base game in its virtual file system. [MutatorCatalog](../server/src/mutators/mutatorCatalog.ts) discovers standalone units under `mutators/units/<id>/unit.json`. Whole game modes such as [Tower Defense](../mutators/tower-defense/pack.json) have their own `pack.json`.

[MutatorService](../server/src/mutators/mutatorService.ts) builds the archive for the room. The [shared mode registry](../shared/src/gameModes.ts) defines which packs and unit choices apply.

- Standard matches use `buildStandardMutatorForGameType` to combine enabled units and features such as [Tier Start](TIER_START_GUIDE.md).
- Mode packs such as MOBA and Tower Defense use `buildModeArchiveForGameType` to combine mode files and allowed extra units. Custom matches also include the telemetry feature.
- The server generates `modinfo.lua` with the exact base game in its `depend` list. Leave this file out of individual unit folders. The server computes SHA-256 over the completed archive. Its download ID and its content digest serve different purposes.

The [composer](../server/src/mutators/unitComposition.ts) resolves private rosters and uses [Lua generation](../server/src/mutators/luaGeneration.ts) for build options and unit settings. The [archive cache](../server/src/mutators/archiveCache.ts) tracks generated files on disk. A running room can pin its version while clients download it. The server evicts older unpinned files first. The separate [match archive](MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md) stores recordings and match records.

```mermaid
flowchart LR
    Host["Lobby selections"] --> Server["Within Reason server"]
    Server --> Dedicated["Dedicated server start script"]
    Server --> Workers["Headless AI workers"]
    Server --> Launcher["Launcher or Desktop helper"]
    Launcher --> StockBAR["Stock BAR client"]
    Dedicated <--> StockBAR
    Dedicated <--> Workers
```

The [room API](../server/src/routes/catalog.ts) serves active archives through `GET /api/rooms/:id/mutators/:mutatorId.sdz` with room membership authentication. The [launcher](../launcher/internal/launch/launch.go) uses the download URL and digest supplied in the launch payload. Keep the join URI private.

## 2. Anatomy of a BAR Mutator Archive (`.sdz`)

A `.sdz` is just a standard ZIP file placed inside `<isolation-dir>/games/`. Minimal structure:

```text
example.sdz
├── modinfo.lua                        # Declares dependency on the room’s base BAR game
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
        └── zzz_my_custom_unit.lua  # Optional custom abilities
```

## 3. Replay compatibility

Custom room composition and replay takeover are separate flows. A resume starts from the recorded game and command stream. The lobby has no option to add a new unit pack to an uploaded replay. Keep the matching engine, game, map and any required mutator available when testing a recording.

Build orders encode a negative UnitDef ID. Recoil assigns IDs in sorted order, so inserting a definition ahead of an existing one can redirect recorded orders. Prefix custom unit IDs and LuaRules gadgets with `zzz_`. Even with that prefix, changing the set of custom definitions can reorder other custom IDs.

Matching IDs alone cannot guarantee identical simulation. Changes to unit stats, synced gadget initialization or random number consumption can alter the game before the takeover frame. When testing compatibility, use isolated copies under `.test-sandbox/` and compare simulation checksums through the handoff. Keep the original BAR installation read-only.
