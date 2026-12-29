"""Exercise the catalog exporter without a BAR installation or system Lua."""

import importlib.util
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
            (pack / "unitpics/fixture.png").touch()
            (pack / "objects3d" / ("fixture" + suffix)).write_bytes(data)
            (pack / "unit.json").write_text('{"name":"Fixture","description":"Test"}')
            unit = dict(objectname="fixture" + suffix, buildpic="fixture.png", customparams={},
                        health=100, metalcost=10, energycost=20, buildtime=30)
            with patch.multiple(atlas, UNITS=root, definitions=lambda _: {"zzz_fixture": unit},
                                sound_banks=lambda _: None):
                return next(atlas.catalog({}))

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
