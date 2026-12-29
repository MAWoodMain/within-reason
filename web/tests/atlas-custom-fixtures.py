"""Exercise the catalog exporter using synthetic pack files and no BAR installation."""

import gzip
import importlib.util
import json
import struct
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


scripts = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(scripts))
spec = importlib.util.spec_from_file_location("atlas_custom", scripts / "atlas-custom.py")
atlas = importlib.util.module_from_spec(spec)
spec.loader.exec_module(atlas)


class CatalogExport(unittest.TestCase):
    def export(self, suffix, data):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            pack = root / "zzz_fixture"
            (pack / "objects3d").mkdir(parents=True)
            (pack / "unitpics").mkdir()
            (pack / "units").mkdir()
            (pack / "units/zzz_fixture.lua").touch()
            (pack / "unitpics/fixture.png").touch()
            (pack / "objects3d" / ("fixture" + suffix)).write_bytes(data)
            (pack / "unit.json").write_text('{"name":"Fixture","description":"Test"}')
            unit = dict(atlasSource="units/zzz_fixture.lua", objectname="fixture" + suffix,
                        buildpic="fixture.png", customparams={},
                        health=100, metalcost=10, energycost=20, buildtime=30)
            with patch.multiple(atlas, UNITS=root, definitions=lambda _: {"zzz_fixture": unit},
                                sound_banks=lambda _: None):
                pack_name, entry = next(atlas.catalog({}))
                self.assertEqual(pack_name, pack.name)
                return entry

    def test_source_pack_owns_private_designs_even_with_shared_assets(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            units = root / "units"
            first, second = units / "zzz_first", units / "zzz_second"
            for pack in (first, second):
                (pack / "units").mkdir(parents=True)
                (pack / "unit.json").write_text('{"name":"Test","description":"Test"}')
            (first / "objects3d").mkdir()
            (first / "objects3d/shared.dae").touch()
            (first / "unitpics").mkdir()
            (first / "unitpics/shared.png").touch()
            data = '{objectname="shared.dae",buildpic="shared.png",customparams={},health=1,' \
                   'metalcost=1,energycost=1,buildtime=1}'
            (first / "units/zzz_first.lua").write_text(f"return {{zzz_first={data}}}")
            (second / "units/zzz_second.lua").write_text(f"return {{zzz_second={data},zzz_aux={data}}}")
            (second / "language/en").mkdir(parents=True)
            (second / "language/en/names.json").write_text(
                '{"units":{"names":{"zzz_aux":"Aux"},"descriptions":{"zzz_aux":"Aux"}}}')

            explosions = root / "explosions.gz"
            explosions.write_bytes(gzip.compress(b"return {}"))
            output = root / "custom"
            output.mkdir()
            (output / "zzz_removed.json").write_text("[]")
            with patch.multiple(atlas, UNITS=units, sound_banks=lambda _: None):
                rows = list(atlas.catalog({"weapons/unit_explosions.lua": explosions}))
                atlas.write_snapshots(reversed(rows), output)
            self.assertEqual(sorted(p.name for p in output.iterdir()), ["zzz_first.json", "zzz_second.json"])
            second_rows = json.loads((output / "zzz_second.json").read_text())
            self.assertEqual([row["id"] for row in second_rows], ["zzz_aux", "zzz_second"])

    def test_portrait_only(self):
        for suffix in (".dae", ".gltf", ".glb", ".obj"):
            with self.subTest(suffix=suffix):
                entry = self.export(suffix, b"")
                self.assertNotIn("model", entry)
                self.assertEqual(entry["image"], "/atlas-media/zzz_fixture/unitpics/fixture.png")
                self.assertEqual(entry["sounds"], [])

    def test_s3o(self):
        header = b"Spring unit\0" + bytes(40)
        entry = self.export(".s3o", header)
        self.assertEqual(entry["model"]["url"], "/atlas-media/zzz_fixture/objects3d/fixture.s3o")
        for data in (header[:32], bytes(52), header[:12] + b"\1" + header[13:]):
            with self.assertRaisesRegex(ValueError, "S3O v0"):
                self.export(".s3o", data)
        with self.assertRaisesRegex(ValueError, "texture offset"):
            self.export(".s3o", header[:44] + struct.pack("<II", 100, 0))


if __name__ == "__main__":
    unittest.main()
