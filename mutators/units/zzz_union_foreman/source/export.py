"""Convert Blender mesh data to BAR's S3O format and check UVs, winding and bounds."""
import json
import sys
from paint import ROOT, CACHE, MAPS, UNITS

sys.path.insert(0, str(ROOT.parents[2] / 'scripts/moba_assets'))
from s3o_lib import PieceMesh, write_s3o, validate_s3o

for uid in sys.argv[1:] or UNITS:
    _, _, radius, height, midpoint = UNITS[uid]
    parts = {}
    for name, data in json.loads((CACHE / (uid+'.json')).read_text()).items():
        parent = data.pop('parent')
        parts[name] = PieceMesh(name, **data)
        if parent:
            parts[parent].children.append(parts[name])
    path = ROOT / 'objects3d' / ('zzz_union_' + uid + '.s3o')
    write_s3o(path, parts['base'], *MAPS, radius, height, (0, midpoint, 0))
    print(uid, validate_s3o(path, *MAPS))
