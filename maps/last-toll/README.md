# The Forty-First Answer · Campaign maps

Each district has its own Recoil map archive. The lobby thumbnails show the
same surface as the game. The campaign director adds buildings, moving units,
markers and attacks after launch.

| Act I | Act II | Act III |
| --- | --- | --- |
| ![Muster Yard](lt_01.webp) | ![Needle Strait](lt_04.webp) | ![The Carbon Vault](lt_07.webp) |
| ![The Switchback](lt_02.webp) | ![The Hush](lt_05.webp) | ![The Long Pour](lt_08.webp) |
| ![Copper Weir](lt_03.webp) | ![Kite Steps](lt_06.webp) | ![Mercy Basin](lt_09.webp) |

## Rebuild and test

From the repository root use Python 3, NumPy, Pillow with its DXT1 encoder
and 7-Zip (`7z`). A review build can go into a separate directory.

```sh
python3 maps/last-toll/build.py 1 4 --output .test-sandbox/yard-review
python3 maps/last-toll/build.py --preview-only --output .test-sandbox/yard-review
python3 maps/last-toll/verify.py
```

Running `python3 maps/last-toll/build.py` regenerates all nine map archives,
the previews and [catalog](catalog.json) in place. Run
`python3 scripts/last-toll/catalog.py` afterward to regenerate the shared
map descriptors, spawn positions and mission layouts. The optional
`--jobs 2` runs two builds at a time. Test local changes in isolation.
For a published map use a new version, update the launcher and server
catalogs together, and retain the previous archive for old matches. Keep
tool versions fixed when comparing bytes.

## Coordinate conventions

[Layouts](layouts.json) use absolute elmos measured east and south from
the northwest corner. Each chapter gives the two allied starts, five
script landmarks A–E and two raid entries. [Terrain](terrain.py) samples
elevation at eight-elmo intervals. Metal cells measure 16 × 16 elmos.
Each ore seam contains sixteen cells at strength 125. The orange and green
road details in [the artwork](surface.py) have no collision volumes.
The two bridges on The Switchback are graded causeways. The water level
stays fixed throughout each mission.

[Verification](verify.py) reads back the packaged SMF, compares its height
and metal fields, checks archive digests and tests four-way connectivity
with a 112-elmo clearance. The Needle Eye and school island require separate
access. Needle Strait has additional depth and slope checks for both
factories, the island cable, the shipping lane and the amphibious approach.
These checks ignore live unit collisions, building choices and factory
exit congestion. Verify those in the isolated engine harness.
