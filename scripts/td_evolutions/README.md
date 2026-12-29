# Tower Defense evolution models

The [player guide](../../docs/TD_EVOLUTIONS.md) pairs each model with its base tower and effect. The game loads the checked-in S3O models, PNG portraits, and two shared texture maps directly from the Tower Defense pack. Players and servers do not need Blender.

## Regenerate the assets

Run these commands from the repository root with Python 3, Pillow, NumPy, Lato fonts, and Blender 5.3. The model sources use the repository's Skyfair primitives and S3O writer. They do not read a local BAR installation.

```sh
python3 scripts/td_evolutions/generate.py
blender --background --factory-startup --python-exit-code 1 --python scripts/td_evolutions/studio.py -- --samples 18 --size 640
python3 scripts/td_evolutions/gallery.py
```

For the Blender Flatpak, pass `--blender "flatpak run --filesystem=$PWD org.blender.Blender"` to the generator. For the studio command, replace `blender` with `flatpak run --filesystem="$PWD" org.blender.Blender` and use the absolute script path `"$PWD/scripts/td_evolutions/studio.py"`.

- Edit the Python geometry in the module named by `MODELS` in `generate.py`. Preserve the local animation pivots, muzzle parents and piece names. The Classic rigs use [zzz_td_evolved.lua](../../mutators/tower-defense/scripts/zzz_td_evolved.lua). Skyfair uses its original scripts.
- The generator runs [finish.py](finish.py) inside Blender to bevel armor, project UVs and bake four levels of ambient occlusion. It validates each exported S3O. Rebuild the whole roster after moving any shared material in the atlas.
- The studio reads back the actual game meshes and packs their textures into editable scenes under `.test-sandbox/td-art/`. These scenes are previews. Editing a scene does not replace its S3O. The game supplies the team colors and lighting at runtime.
- For a single tower, append its suffix such as `flak` to both the generator and the studio commands. Add `--angles` after the studio command's `--` for profile and overhead views. The gallery step needs all 21 main views and writes both the unit portraits and the three guide sheets.

## Verify gameplay

```sh
npm run build
npm test
npm run verify:td -- evolutions mechanics skyfair-splits versus --require-engine
```

The isolated evolutions scenario buys all ten ranks of each tower, evolves it, checks the model and animation hierarchy, verifies tracking and damage or sensor rotation, and checks its resale refund.
