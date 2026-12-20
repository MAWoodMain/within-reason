# Whaletail Pier 1.0

Whaletail Pier is a standalone Recoil map for Tower Defense. The archive
mounts as **Whaletail Pier 1.0**. The terrain measures 6,144 × 6,144 elmos.
The 28 × 20 board starts at (832, 1472), and the ground stays level at
64 elmos before the arena gadget raises the build pads.

![Overhead view of Whaletail Pier](preview.webp)

## Build from source

Run from the repository root with Python 3, NumPy, Pillow with DXT1
DDS support, and 7-Zip (`7z`).

```sh
python3 maps/whaletail-pier/build.py
7z t maps/whaletail-pier/whaletail_pier_1.0.sd7
sha256sum maps/whaletail-pier/whaletail_pier_1.0.sd7
```

The builder checks the lane and every surface cell against
`mutators/tower-defense/luarules/configs/zzz_td_layouts.lua`. It generates
the elevation, type and metal maps, four-mip BC1 terrain tiles, nine-mip
minimap, static scenery and final archive. All artwork and scenery geometry
are generated from the Python sources in this folder. `mapinfo.lua`
supplies lighting and water settings.

The build omits timestamps from the archive. For byte-for-byte comparisons,
use matching Python, Pillow, NumPy and 7-Zip versions. Treat any published
version as immutable because both the dedicated server and clients verify
the archive's bytes.

Use `--preview-only` to regenerate the overhead preview. Use `--flat-test`
to create a plain-textured build under `.test-sandbox/whaletail-flat/` for
delivery testing. `--preview` and `--output` override their respective paths.
