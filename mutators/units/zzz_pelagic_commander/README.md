# The Pelagic Assembly

The Harbourmaster and its fleet use a modular set of Blender-built castings. All models share one pair of texture maps for scratched enamel, reflective bronze, luminous instruments and player paint. Each mesh has named pivots for Recoil animation. Positions are in elmos with +Y up and +Z forward.

## Inspect the fleet in Blender

From the repository root with Blender 5.3, create an editable project from the shipped S3Os. Open `Pelagic Assembly.blend` in the output directory and switch scenes to inspect each model. Each scene has its own camera and the meshes retain the in-game piece hierarchy. The shared material packs both maps. Use the Team paint node to preview a different team color.

```sh
src="$PWD/mutators/units/zzz_pelagic_commander/source"
blender --background --factory-startup -t 2 --python-exit-code 1 --python "$src/studio.py" -- \
  --out "$PWD/.test-sandbox/pelagic-models" --render commander mudskipper dreadnought shelf abyssal
```

Omit `--render` and the names to skip the Cycles portraits. The editable project is a snapshot. Change the sources below to regenerate game assets.

## Rebuild game assets

Use Blender 5.3 and Python 3 with NumPy and Pillow. Run from the repository root. The first step builds the lathed, beveled and triangulated pressure tanks, lenses, pumps and bores in Blender. The ignored intermediate file `source/.components.json` transfers the geometry and material assignments to the assembly scripts. Keep the Blender and Python steps in order.

```sh
src="$PWD/mutators/units/zzz_pelagic_commander/source"
blender --background --factory-startup -t 2 --python-exit-code 1 --python "$src/shipyard.py"
python3 "$src/pelagic.py"
python3 "$src/fleet.py"
python3 "$src/support.py"
python3 "$src/structures.py"
```

The Python scripts assemble the castings and additional parts, export and validate each S3O, render build pictures and save the two-angle contact sheets. Inspect [the commander](source/command.jpg), [shore units](source/shore.jpg), [ocean units](source/ocean.jpg), [support](source/support.jpg) and [buildings](source/structures.jpg). Check the matching script before changing a pivot or deleting a piece. Stormbreak uses BAR's anti-missile COB and the converters use a separate compiled script.

To regenerate the converter script and sound effects independently, run `python3 "$src/converter.py"` and `python3 "$src/sounds.py"`. After changing game assets, follow the [Field guide refresh instructions](../../../docs/FIELD_GUIDE.md#refresh-the-catalog).
