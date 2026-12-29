# Mercy Basin cast

The campaign's nine vehicles and nine buildings live in the [Last Toll mode pack](../../../mutators/last-toll). Only the scenario scripts place them. All units share the [animation script](../../../mutators/last-toll/scripts/zzz_lt_assets.lua) and [definitions](../../../mutators/last-toll/units/zzz_lt_assets.lua).

Run these commands at repository root. The exporter uses Python 3, Pillow, NumPy and Noto Sans Bold. It borrows the Order’s casting tools and the existing S3O exporter. A full run regenerates the manifest, English labels and descriptions, both textures, the models, and their icons. It checks mesh hierarchies, normals, texture names and UVs, then writes a two-angle preview to `.test-sandbox/last-toll-assets/cast.jpg`.

```sh
python3 scripts/last-toll/assets/build.py
npx vitest run server/tests/lastTollAssets.test.ts server/tests/lastTollModePack.test.ts
```

To work on a subset, append short IDs such as `suit lift` to the Python command. The atlas and manifest are shared. Rebuild the entire cast if either changes. The unit script tests resolve each piece against its shipped binary model. Use Recoil for final movement, damage and mission checks.

## Blender review

In a fresh background process with Blender 5.3, import the actual campaign meshes into an editable scene per actor. The command below also renders four portraits. Use any of the short IDs in [build.py](build.py) after `--` to choose different portraits. Open `.test-sandbox/last-toll-assets/Mercy Basin.blend` to inspect the model pieces, team paint and lighting. Model edits belong in the Python generators so they survive the next export.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/last-toll/assets/review.py -- suit lift assessor car
```

To render [Forty-One’s lobby cover](../../../web/public/last-toll.webp), use the command below. Blender writes `cover.webp` to `.test-sandbox/last-toll-assets/`. Append `-- draft` for a half-size lighting preview.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/last-toll/assets/cover.py
```
