# Union model workshop

Inspect all 108 machines from two angles. [Mobile appliances](union.jpg) · [Radar and materials](union-2.jpg) · [Power and water](union-3.jpg) · [Marine equipment, workshops and Small Appliances](union-4.jpg) · [Other production lines](union-5.jpg). The orange panels carry player colors in a match.

| Sheet | Models |
| --- | --- |
| [06 · Builders](union-6.jpg) | Handyman through Deckhand |
| [07 · Diver and bots](union-7.jpg) | Diver through Live Wire |
| [08 · Bots and vehicles](union-8.jpg) | Tennis Server through Leaf Blower |
| [09 · Vehicles and scouts](union-9.jpg) | Wet Vac through Desk Fan |
| [10 · Aircraft and boats](union-10.jpg) | Bread Dropper through Sprinkler |
| [11 · Fleet](union-11.jpg) | Mist Collector through Fire Hose |
| [12 · Defences](union-12.jpg) | Night Light through Salt Shaker |
| [13 · Coastal and strategic equipment](union-13.jpg) | Pepper Mill through Splash Guard |
| [14 · Missiles and walkers](union-14.jpg) | Smoke Alarm, Final Notice, Steam Iron and Food Processor |

Run from this directory with Blender 5.3, Python 3, NumPy, Pillow and the DejaVu fonts. The first Blender pass builds the meshes and UV islands. The second pass reads the actual S3O files back into Blender, lights them with the Order's shared studio rig and renders the icon views. This also saves an editable scene for each unit in one local Blender file at `.test-sandbox/union-studio/Union.blend` under the repository root.

```sh
python3 paint.py
blender -b --factory-startup --python-exit-code 1 -P "$PWD/model.py" --
python3 export.py
blender -b --factory-startup --python-exit-code 1 -P "$PWD/render.py" --
python3 sheet.py
```

Find each model's geometry module in the `UNITS` table in `paint.py`. Run `python3 converter.py` to rebuild the shared binary script for the four converters. BAR calls its MMStatus function to switch the indicator lights. All primitive coordinates and piece origins use world elmos, Y up and Z forward. The exporter subtracts each piece's origin and converts child offsets into the parent's local space. Keep piece names in sync with the unit scripts. To iterate on individual models, append the same short names such as `spin fridge` after each Blender command's `--` and after `python3 export.py`. A partial run leaves the combined Blender file untouched. Run the entire sequence once before a partial run so all 216 views are available for the sheet. To refresh the editable project in this directory after a full run, copy the resulting Union.blend from the sandbox.

## Appliance sounds

Run `python3 sounds.py` and then `python3 weaponfx.py` with NumPy installed to rebuild all 181 original mono PCM effects and the weapon sound table. BAR registers the 67 positional weapon clips under `sounds/weapons/`. The [chimes widget](../luaui/widgets/zzz_union_chimes.lua) plays the local selection cues, button sounds and full-speed timer. Use the Field guide to audition clips without starting a match.
