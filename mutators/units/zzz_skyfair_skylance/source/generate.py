"""Rebuild the Sky Lance with the shared Skyfair mesh and rig tools."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'scripts/skyfair'))
import build
import animation
from mesh import plinth, trunnion, disk, ring, bar, make_piece, rank_trim, palette, PieceMesh
from roster import Tower


def skylance():
    base = plinth(22)
    pitch = trunnion(base, 26, 9)
    for sign in (-1, 1):
        disk(pitch, (sign*9, 0, 0), 7, 3, 'coral', 'x')
        disk(pitch, (sign*11, 0, 0), 4, 2, 'gold', 'x')
        bar(pitch, (sign*6, 0, 4), (sign*18, 0, 12), 2.6, 'teal')
        bar(pitch, (sign*18, 0, 12), (sign*21, 0, 6), 1.8, 'brass')
        bar(pitch, (sign*21, 0, 6), (0, 0, -9), .65, 'stitch')
        disk(pitch, (sign*21, 0, 6), 2.5, 4, 'coral')
    ram = make_piece(pitch, 'recoil')
    disk(ram, (0, 0, 3), 5, 29, 'teal', 'z')
    for z in (-10, -6, 8, 15):
        ring(ram, (0, 0, z), 5.8, 1.6, 1.8, 'brass', 'z')
    disk(ram, (0, 0, 19), 2, 7, 'steel', 'z')
    ram.add_blade((0,0,20), (0,0,31), 11, 4, uv_rect=palette('ivory'))
    make_piece(ram, 'muzzle', (0,0,31))
    rank_trim(base, 22)
    return base


if __name__ == '__main__':
    unit = Tower('Sky Lance', 'Slow, long-range harpoons hit a single heavy air target.',
                 'anti_air', 780, 3, 1240, 3300, 2.25, 8, 1150)
    build.mesh.skylance = skylance
    animation.IDLE_PITCH['skylance'] = -.66
    animation.RECOIL['skylance'] = '  Move(recoil, z_axis, -6, 55)\n  Sleep(125)\n  Move(recoil, z_axis, 0, 9)\n'
    build.IMPACT_TINTS['skylance'] = ('.36 .96 .97', 16, 5)
    build.make_unit(unit, *build.mesh.textures(), True)
    directory = Path(__file__).resolve().parents[1]
    lua = directory / 'units/zzz_skyfair_skylance.lua'
    lua.write_text(lua.read_text().replace('zzz_skyfair_kitehook.s3o','zzz_skyfair_lance.s3o').replace('flighttime = 2,','flighttime = 3,'))
    bolt = PieceMesh('bolt')
    bar(bolt, (0,0,-6), (0,0,4), .9, 'brass')
    bolt.add_blade((0,0,2),(0,0,10),6,2,uv_rect=palette('ivory'))
    build.write_s3o(directory/'objects3d/zzz_skyfair_lance.s3o', bolt,
                    'zzz_skyfair_skylance_1.png', 'zzz_skyfair_skylance_2.png', 10, 3, (0,0,0))
    (directory/'source/README.md').write_text('# Sky Lance\n\nRun python3 mutators/units/zzz_skyfair_skylance/source/generate.py from the repository root with Pillow and NumPy installed.\n')
