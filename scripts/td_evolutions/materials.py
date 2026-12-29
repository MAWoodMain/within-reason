"""Shared weathered metal, paint and fairground material atlas for evolved towers."""
import numpy as np

import mesh


# RGB paint, team weight, emission, metallic, finish. Keep the original
# Skyfair indices intact so its mesh generators use the same UV vocabulary.
_CLASSIC = {
    "carbon":    ((26, 29, 34),    0,   0,  64, "metal"),
    "gunmetal":  ((59, 65, 72),    0,   0, 130, "metal"),
    "armor":     ((98, 107, 115),  0,   0, 128, "metal"),
    "silver":    ((156, 164, 174), 0,   0, 179, "metal"),
    "ceramic":   ((186, 188, 184), 0,   0,  47, "paint"),
    "copper":    ((145, 81, 54),   0,   0, 147, "metal"),
    "hazard":    ((222, 156, 42),  0,   0,  60, "paint"),
    "cyan":      ((41, 196, 232),  0, 164,  61, "glass"),
    "lime":      ((147, 217, 75),  0, 153,  61, "glass"),
    "amber":     ((245, 139, 35),  0, 156,  61, "glass"),
    "red":       ((230, 57, 36),   0, 160,  61, "glass"),
    "violet":    ((142, 94, 229),  0, 160,  61, "glass"),
    "hot":       ((255, 239, 190), 0, 212,  17, "glass"),
}


def install():
    mesh.MATERIALS.update(_CLASSIC)
    mesh.MATERIALS["team"] = ((40, 46, 52), 195, 0, 65, "paint")
    mesh.MATERIALS["gold"] = ((202, 153, 77), 0, 0, 161, "metal")


def _noise(rng, cells_x, cells_y):
    """Bilinear noise ranging roughly from -1 to 1, stretched for tool marks."""
    values = rng.standard_normal((cells_y+1, cells_x+1))
    y, x = np.mgrid[:128, :128] / 128
    x, y = x*cells_x, y*cells_y
    u, v = x.astype(int), y.astype(int)
    dx, dy = x-u, y-v
    return ((1-dy) * ((1-dx)*values[v, u] + dx*values[v, u+1])
            + dy * ((1-dx)*values[v+1, u] + dx*values[v+1, u+1]))


def _metal(rng, x, y, edge, rgb, team, metal, painted):
    # Recess dirt and streaks, worn contact edges, shallow tooling scratches.
    cloudy = _noise(rng, 6, 6)
    grit = _noise(rng, 36, 36)
    grain = _noise(rng, 128, 128)
    brushed = _noise(rng, 5, 128)
    stain = np.clip(.22*cloudy + .16*grit + .14*_noise(rng, 42, 5), 0, 1)
    dirt = np.exp(-edge/9) * np.clip(.55 + .24*cloudy + .13*grit, 0, 1)
    seam = np.exp(-((edge-3.1)/1.4)**2)
    lip = np.exp(-((edge-1)/1.2)**2)
    chips = np.clip(.76*grit + .4*grain + 2*np.exp(-edge/4) - 1.92, 0, 1)
    for _ in range(8):
        sx, sy = rng.uniform(14, 114, size=2)
        d = (y-sy) - rng.uniform(-1.2, 1.2)*(x-sx)
        cut = np.maximum(0, 1 - abs(d)) * np.maximum(0, 1-abs(x-sx)/rng.uniform(4, 22))
        chips = np.maximum(chips, cut*.72)

    shade = 1.07 - .26*stain - .26*dirt - .34*seam + .07*cloudy
    highlights = (lip*44 + grain*4 + grit*4 + brushed*(2 if painted else 7))
    surface = rgb*shade[..., None] + highlights[..., None]
    # Dust is warmer than the exposed alloy beneath chipped paint.
    surface += dirt[..., None] * np.array((10, 3, -3))
    surface += (np.array((181, 185, 182))-surface) * chips[..., None]
    alpha = team * (1-chips) * np.clip(shade - lip*.40 + highlights/110, 0, 1.12)
    metallic = metal * (1-.28*stain-.4*dirt) + (196-metal)*chips
    roughness = (147 if painted else 112) + 50*stain + 36*dirt - 34*chips - highlights*.55
    return surface, alpha, metallic, roughness


def textures():
    """Return two 1024² RGBA8 arrays. Recoil GL4 reads map 2 as emission,
    metallic, roughness and opacity. The 14px gutter protects distant mips.
    """
    install()
    t1 = np.full((1024, 1024, 4), (32, 34, 38, 0), dtype=np.uint8)
    t2 = np.full_like(t1, (0, 0, 128, 255))
    y, x = np.clip(np.mgrid[:128, :128], 14, 113)
    edge = np.minimum(49.5-abs(x-63.5), 49.5-abs(y-63.5))

    for i, (name, (color, team, glow, metal, finish)) in enumerate(mesh.MATERIALS.items()):
        rng = np.random.default_rng(23170+i)
        rgb = np.asarray(color)
        if finish in ("metal", "paint"):
            surface, team, metal, rough = _metal(rng, x, y, edge, rgb, team, metal,
                                                  finish == "paint")
        else:
            # Retain Skyfair's printed fabric and wood grain alongside the alloy.
            grain = _noise(rng, 128, 128)*2 + _noise(rng, 7, 7)*3
            rough = 194
            if finish == "glass":
                lens = np.clip(edge/10, 0, 1)
                glow = glow * (.56 + .44*lens)
                grain += 15*np.cos(y/14) - 50*(1-lens)
                rough = 72
            elif finish == "wood":
                grain += 8*np.sin(x*.22 + np.sin(y*.07)) + 4*np.cos(x*.52)
            elif finish == "cloth":
                grain += 5*np.sin(x*np.pi/3) + 4*np.cos(y*np.pi/3)
            surface = rgb + grain[..., None]

        row, col = divmod(i, 8)
        tile = np.s_[128*row:128*(row+1), 128*col:128*(col+1)]
        t1[tile][:, :, :3] = np.clip(surface[y, x], 0, 255)
        t1[tile][:, :, 3] = np.clip(np.broadcast_to(team, x.shape)[y, x], 0, 255)
        for c, channel in enumerate((glow, metal, rough)):
            values = np.broadcast_to(channel, x.shape)[y, x]
            t2[tile][:, :, c] = np.clip(np.rint(values/4)*4, 0, 255)
    return t1, t2
