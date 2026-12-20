"""Positions and editable geometry of Whaletail Pier's static scenery."""

AWNINGS = (
    ("quay_coral", 1470, 1072, (180, 77, 57)),
    ("quay_teal", 1838, 1072, (49, 130, 122)),
    ("quay_saffron", 4306, 1096, (199, 136, 63)),
    ("quay_coral", 4674, 1096, (180, 77, 57)),
    ("quay_teal", 4194, 5078, (49, 130, 122)),
    ("quay_saffron", 4864, 5064, (199, 136, 63)),
    ("quay_coral", 1816, 4974, (180, 77, 57)),
)
BOATS = (
    ("ferry", 4474, 5608, -2200, (173, 64, 52)),
    ("launch", 1578, 5520, 16200, (49, 127, 124)),
    ("packet", 5168, 5496, 5600, (190, 130, 60)),
)

# Shared atlas colors. Corresponding roofs and hulls have the same palette on
# the minimap and in the scene.
MATERIALS = (
    (26, 47, 51), (251, 230, 182), (204, 143, 66), (124, 72, 50),
    (187, 133, 82), (44, 98, 107), (124, 184, 166),
    *(color for _, _, _, color in AWNINGS[:3]),
    *(color for _, _, _, _, color in BOATS),
)
NAVY, LINEN, BRASS, TIMBER, DECK, GLASS, WINDOW_GLINT = MATERIALS[:7]
ATLAS = 256
PATCH = 64
HULL = ((0, -222), (54, -164), (82, -84), (82, 128), (48, 178),
        (-48, 178), (-82, 128), (-82, -84), (-54, -164))


def material(color):
    index = MATERIALS.index(color)
    u, v = (index % 4) / 4, (index // 4) / 4
    # Keep mip sampling well inside the patch.
    return u + .026, v + .026, u + .224, v + .224


def write_atlas(root):
    from PIL import Image
    import numpy as np

    palette = np.zeros((ATLAS, ATLAS, 4), dtype=np.uint8)
    rng = np.random.default_rng(33157)
    row, col = np.mgrid[:PATCH, :PATCH]
    for index, color in enumerate(MATERIALS):
        x, y = index % 4 * PATCH, index // 4 * PATCH
        grain = rng.normal(0, 1.4, (PATCH, PATCH)) + np.cos(col * 2.1 + np.sin(row * .25)) * 2
        palette[y:y + PATCH, x:x + PATCH, :3] = np.clip(color + grain[..., None], 0, 255)
    textures = root / "unittextures"
    textures.mkdir()
    Image.fromarray(palette).save(textures / "zzz_whaletail_scenery_diffuse.png")
    # Reflectivity, gloss, emissive intensity and opacity channels use the
    # same map convention as Recoil's other S3O material textures.
    Image.new("RGBA", (16, 16), (0, 19, 0, 255)).save(textures / "zzz_whaletail_scenery_material.png")


def canopy(mesh, accent):
    def box(x0, x1, y0, y1, z0, z1, color):
        mesh.add_box(x0, x1, y0, y1, z0, z1, material(color))

    # Post-and-beam frame, wooden counter and dark backdrop.
    box(-132, 132, 0, 12, -60, 64, TIMBER)
    box(-118, 118, 10, 51, -56, 25, NAVY)
    for x in range(-112, 115, 17):
        box(x, x + 13, 15, 49, 24, 29, DECK)
    box(-125, 125, 50, 61, 5, 37, BRASS)
    box(-116, 116, 11, 104, -59, -53, TIMBER)
    for x in (-124, 124):
        for z in (-57, 54):
            box(x - 6, x + 6, 0, 121, z - 6, z + 6, NAVY)
            box(x - 9, x + 9, 9, 16, z - 9, z + 9, BRASS)
    box(-137, 137, 108, 118, -64, 68, TIMBER)
    for x in range(-132, 132, 24):
        band = accent if (x + 132) // 24 % 2 == 0 else LINEN
        # Six sloping panels across the arch, then the long tent seams.
        ramp = ((-71, 117), (-64, 132), (-39, 147), (0, 154), (39, 147), (64, 132), (71, 117))
        uv = material(band)
        for (z0, y0), (z1, y1) in zip(ramp, ramp[1:]):
            mesh.add_quad((x, y0, z0), (x + 24, y0, z0), (x + 24, y1, z1), (x, y1, z1), uv, (0, 1, 0))
        for sign in (-1, 1):
            mesh.add_quad((x, 117, sign * 71), (x + 24, 117, sign * 71),
                          (x + 24, 107, sign * 71), (x, 107, sign * 71), uv, (0, 0, sign))
    for x, direction in ((-132, -1), (132, 1)):
        mesh.add_quad((x, 115, -71), (x, 115, 71), (x, 145, 38), (x, 145, -38), material(TIMBER), (direction, 0, 0))
        mesh.add_tri((x, 145, -38), (x, 145, 38), (x, 154, 0), (.01, .01), (.02, .01), (.01, .02), (direction, 0, 0))


def ferry(mesh, accent):
    def box(x0, x1, y0, y1, z0, z1, color):
        mesh.add_box(x0, x1, y0, y1, z0, z1, material(color))

    # Waterline is local y=0. The inset deck extends around a small wheelhouse.
    hull_rows = ((.74, -16, accent), (1.0, 14, accent), (.985, 19, NAVY),
                 (.95, 22, LINEN), (.84, 22, BRASS), (.83, 15, NAVY))
    for (s0, y0, color), (s1, y1, _) in zip(hull_rows, hull_rows[1:]):
        for (x0, z0), (x1, z1) in zip(HULL, (*HULL[1:], HULL[0])):
            mesh.add_quad((x0 * s0, y0, z0 * s0), (x1 * s0, y0, z1 * s0),
                          (x1 * s1, y1, z1 * s1), (x0 * s1, y1, z0 * s1), material(color),
                          (x0 + x1, -1, z0 + z1) if s1 > s0 else (x0 + x1, 20, z0 + z1))
    deck_rows = ((-185, 3), (-155, 26), (-128, 41), (-103, 53), (-68, 68),
                 (104, 68), (129, 54), (148, 39))
    for (z0, w0), (z1, w1) in zip(deck_rows, deck_rows[1:]):
        mesh.add_quad((-w0, 16, z0), (w0, 16, z0), (w1, 16, z1), (-w1, 16, z1), material(DECK), (0, 1, 0))
    for z in range(-64, 133, 11):
        box(-62, 62, 16, 16.7, z, z + 1.4, TIMBER)
    box(-54, 54, 16, 75, -79, 43, LINEN)
    box(-59, 59, 67, 73, -86, 48, accent)
    mesh.add_tapered_box(-62, 62, -88, 50, 74, -49, 49, -78, 40, 82, material(LINEN))
    for x in (-48, -16, 16):
        box(x, x + 29, 44, 65, -80, -76, NAVY)
        box(x + 2, x + 27, 46, 64, -81, -79, GLASS)
        box(x + 3, x + 26, 61, 63, -82, -81, WINDOW_GLINT)
    for x in (-55, 54):
        for z in (-53, -16, 21):
            box(x, x + 2, 40, 63, z, z + 26, GLASS)
    for z in (79, 123):
        box(-56, 56, 22, 28, z, z + 13, accent)
    for x in (-64, 64):
        for z in (48, 90, 127):
            mesh.add_prism(8, 2.4, 2.0, 20, 33, center=(x, 0, z), uv_side=material(BRASS))
        box(x - 2, x + 2, 32, 35, 45, 130, BRASS)
    mesh.add_prism(10, 7, 6, 81, 110, center=(22, 0, 13), uv_side=material(NAVY))
    mesh.add_prism(10, 7, 7, 104, 112, center=(22, 0, 13), uv_side=material(accent))
    mesh.add_prism(7, 2.2, 1.8, 81, 126, center=(-22, 0, -22), uv_side=material(BRASS))
    pennant = ((-22, 124, -22), (-22, 112, -22), (-22, 118, 10))
    for direction in (-1, 1):
        mesh.add_tri(*pennant, (.3, .3), (.35, .35), (.4, .4), (direction, 0, 0))


def write_scenery(root):
    from pathlib import Path
    import struct
    import sys

    from board import elevation

    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "moba_assets"))
    from s3o_lib import PieceMesh, write_s3o

    objects = root / "objects3d"
    objects.mkdir()
    (root / "features").mkdir()
    write_atlas(root)
    heights = elevation()
    names = []
    instances = []
    definitions = []

    def feature(kind, position, heading, accent, boat):
        name = "zzz_whaletail_" + kind
        if name not in names:
            names.append(name)
            model = PieceMesh("base")
            if boat:
                ferry(model, accent)
                x, z = position
                # SMF features originate at their ground sample. Preserve a
                # waterline of zero by lifting the hull relative to that origin.
                bottom = float(heights[round(z / 8), round(x / 8)])
                lift = max(0, -bottom)
                model.vertices = [
                    (px, py + lift, pz, nx, ny, nz, u, v)
                    for px, py, pz, nx, ny, nz, u, v in model.vertices
                ]
                radius, height, middle = 245, lift + 127, (0, lift + 47, 0)
            else:
                canopy(model, accent)
                radius, height, middle = 170, 156, (0, 75, 0)
            write_s3o(
                objects / (name + ".s3o"), model, "zzz_whaletail_scenery_diffuse.png",
                "zzz_whaletail_scenery_material.png", radius, height, middle,
            )
            definitions.append(
                f'\t{name} = {{ object = "{name}.s3o", blocking = false,\n'
                '\t\treclaimable = false, indestructible = true, noselect = true,\n'
                f'\t\tupright = true, floating = {str(boat).lower()}, damage = 100000, metal = 0, energy = 0 }},'
            )
        instances.append(struct.pack("<i5f", names.index(name), position[0], 0, position[1], heading, 1))

    for kind, x, z, color in AWNINGS:
        feature(kind, (x, z), 0, color, False)
    for kind, x, z, heading, color in BOATS:
        feature(kind, (x, z), heading, color, True)
    (root / "features" / "zzz_whaletail_scenery.lua").write_text("return {\n" + "\n".join(definitions) + "\n}\n")
    return struct.pack("<2i", len(names), len(instances)) + b"".join(n.encode("ascii") + b"\0" for n in names) + b"".join(instances)
