# Union model workshop

[Inspect all eight models from two angles](union.jpg). The orange panels carry player colors in a match.

Run from this directory with Blender 5.3, Python 3, NumPy, Pillow and the DejaVu fonts. The first Blender pass builds the meshes and UV islands. The second pass reads the actual S3O files back into Blender, lights them with the Order's shared studio rig and renders the icon views. This also saves an editable scene for each unit in one local Blender file at `.test-sandbox/union-studio/Union.blend` under the repository root.

```sh
python3 paint.py
blender -b --factory-startup --python-exit-code 1 -P "$PWD/model.py" --
python3 export.py
blender -b --factory-startup --python-exit-code 1 -P "$PWD/render.py" --
python3 sheet.py
```

Edit `groundart.py`, `heroart.py` or `seaart.py` to change geometry. All primitive coordinates and piece origins use world elmos, Y up and Z forward. The exporter subtracts each piece's origin and converts child offsets into the parent's local space. Keep piece names in sync with the unit scripts. To iterate on individual models, append the same short names such as `spin fridge` after each Blender command's `--` and after `python3 export.py`. A partial run leaves the combined Blender file untouched. Run the entire sequence once before a partial run so all sixteen views are available for the sheet. To refresh the editable project in this directory after a full run, copy the resulting Union.blend from the sandbox.

## Appliance sounds

Run `python3 sounds.py` with NumPy installed to rebuild all 22 original mono PCM effects. BAR registers the eight positional weapon clips under `sounds/weapons/`. The [chimes widget](../luaui/widgets/zzz_union_chimes.lua) plays the local selection cues, button sounds and full-speed timer. Use the Field guide to audition clips without starting a match.
