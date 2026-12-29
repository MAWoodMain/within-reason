"""Saint Vesper's common castings. All dimensions local to the animated suit."""

from votive import *
from regalia import seal


def pauldron(body, x, bottom, width, depth, height, enamel, lens=None):
    """A rolled rim, etched prayer band and team enamel on a single cast dome."""
    # Tilt inward at the crown. The upper arm can elevate behind the skirt.
    inward = -0.12 * width if x > 0 else 0.12 * width
    rings = []
    # Height, radial scale and material below each station.
    profile = [
        (0, 0.86, iron),
        (0.12, 1, brass),
        (0.19, 1, tan),
        (0.21, 0.91, brass),
        (0.52, 0.97, enamel),
        (0.57, 1, tan),
        (0.64, 0.98, enamel),
        (0.83, 0.84, team),
        (0.91, 0.68, enamel),
        (0.96, 0.53, tan),
        (1, 0.39, enamel),
    ]
    for t, r, color in profile:
        row = []
        for i in range(12):
            a = i * pi / 6
            # Flatter front facets with space for the industrial creed.
            row.append(
                (
                    x + inward * t * t + 0.5 * width * r * sin(a),
                    bottom + height * t,
                    depth * 0.5 * r * max(-0.94, min(0.94, cos(a))),
                )
            )
        if rings:
            prev = rings[-1]
            for i in range(-2, 10):
                j = (i + 1) % 12
                pts = (prev[i], prev[j], row[j], row[i])
                hint = (sin((i + 0.5) * pi / 6), 0, cos((i + 0.5) * pi / 6))
                if t == 0.52:
                    # Wrap one inscription around each third, including the rear.
                    u, v, U, V = uv(prayer)
                    step = (U - u) / 4
                    start = u + ((i + 2) % 4) * step
                    body.add_quad(*pts, (start, v, start + step, V), hint)
                else:
                    panel(body, color, pts, hint)
        rings.append(row)
    for row, normal, color in [(rings[0], -1, black), (rings[-1], 1, team)]:
        u, v, U, V = uv(color)
        for j in range(1, 11):
            body.add_tri(row[0], row[j], row[j + 1], (u, v), (U, v), (U, V), (0, normal, 0))

    # A raised longitudinal rib clasps the rim on the outer side.
    s = 1 if x > 0 else -1
    for a, b in zip((2, 5, 7), (5, 7, 9)):
        rod(body, tan, rings[a][3 * s], rings[b][3 * s], 0.053 * width, 0.92, 5)
    if lens is not None:
        rod(
            body,
            brass,
            (x, bottom + 0.34 * height, 0.42 * depth),
            (x, bottom + 0.34 * height, 0.49 * depth),
            0.18 * height,
            0.85,
        )
        rod(
            body,
            lens,
            (x, bottom + 0.34 * height, 0.49 * depth),
            (x, bottom + 0.34 * height, 0.53 * depth),
            0.12 * height,
            0.68,
            6,
        )


def tabard(base, top, z, length, width):
    """Folded red wool with gold selvedge. Keep the gap between the legs free."""

    def point(i, drop):
        hem = (0.83, 0.94, 1, 0.94, 0.83)[i]
        return (
            (i - 2) * width * (0.25 - 0.04 * drop),
            top - length * hem * drop,
            z + length * (0.15 * drop - 0.055 * (i % 2)),
        )

    for i in range(4):
        for a, b, c in ((0, 0.86, red), (0.86, 0.92, tan), (0.92, 1, red)):
            pts = (point(i, b), point(i + 1, b), point(i + 1, a), point(i, a))
            panel(base, c, pts, (0, 0, 1))
            panel(base, c, pts, (0, 0, -1))
    for i in (0, 4):
        rod(base, brass, point(i, 0), point(i, 1), 0.036 * width, 0.84, 4)


def chest(body, y, z, width):
    # Dark inset so the bright bell stays legible against both ivory and blue.
    rod(body, brass, (0, y, z - width * 0.31), (0, y, z), width * 0.62, 0.95, 10)
    rod(body, olive, (0, y, z), (0, y, z + width * 0.04), width * 0.55, 0.95, 10)
    seal(body, 0, y, z + width * 0.04, width)


def helm(body, y, z, scale, enamel, eye=lamp):
    """Supervisor's furnace hood. Ribbed respirator and slotted face shield."""

    def at(a, b, c):
        return (a * scale, y + b * scale, z + c * scale)

    shell(
        body,
        enamel,
        [
            (y + h * scale, w * scale, z + back * scale, z + front * scale)
            for h, w, back, front in (
                (0, 1.86, -1.8, 2.76),
                (1.22, 2.13, -2.34, 2.43),
                (3.07, 2.25, -2.43, 2.54),
                (3.86, 1.86, -1.91, 2),
                (4.32, 0.99, -1.09, 1.4),
            )
        ],
        bevel=0.51,
    )
    for s in sides:
        # Tapered side plates close the gap from lens to temple.
        panel(
            body,
            iron,
            [
                at(2.06 * s, 1.8, 2.13),
                at(2.31 * s, 1.58, 0.56),
                at(2.28 * s, 2.86, 0.56),
                at(2.06 * s, 3.14, 2.13),
            ],
            (s, 0, 0),
        )
        panel(
            body,
            black,
            [at(0, 1.4, 2.87), at(2.06 * s, 1.8, 2.13), at(1.94 * s, 1.8, 1.16), at(0, 1.4, 2.18)],
            (0, -1, 0),
        )
        # The lens sits above the black backing, within a dipped brow.
        for mat, half, z0 in ((black, 0.67, 2.87), (eye, 0.29, 2.92)):
            panel(
                body,
                mat,
                [
                    at(0, 2.07 - half, z0),
                    at(2.06 * s, 2.47 - half, z0 - 0.74),
                    at(2.06 * s, 2.47 + half, z0 - 0.74),
                    at(0, 2.07 + half, z0),
                ],
                (0, 0, 1),
            )
        rod(body, steel, at(2.06 * s, 1.8, 2.13), at(2.06 * s, 3.14, 2.13), 0.16 * scale, n=4)
        rod(body, tan, at(0, 2.7, 2.92), at(2.1 * s, 3.1, 2.18), 0.23 * scale, 0.89, 5)
        rod(body, brass, at(1.18 * s, 0.14, 2.45), at(1.74 * s, 1.83, 1.92), 0.38 * scale, 1, 5)
        rod(body, iron, at(1.92 * s, 1.89, 0.28), at(2.61 * s, 1.89, 0.28), 1.17 * scale, 0.83)
        rod(body, tan, at(2.59 * s, 1.89, 0.28), at(2.79 * s, 1.89, 0.28), 0.62 * scale)
    # A sloping mask covers the lower face.
    panel(
        body,
        black,
        [at(-1.22, 0, 2.82), at(1.22, 0, 2.82), at(0.91, 1.67, 2.61), at(-0.91, 1.67, 2.61)],
        (0, 0, 1),
    )
    for i in (-1, 0, 1):
        rod(body, brass, at(0.59 * i, 0.08, 2.84), at(0.45 * i, 1.57, 2.65), 0.137 * scale, 1, 4)
    rod(body, tan, at(0, 4.28, -1), at(0, 4.28, 1.42), 0.29 * scale, 1, 5)
    rod(body, tan, at(0, 4.28, 1.42), at(0, 2.83, 2.93), 0.29 * scale, 1, 5)


def fist(hand, y, z):
    """Segmented three-finger manipulator from the original pressure suits."""
    rod(hand, olive, (0, y, z - 2.28), (0, y, z - 0.54), 1.67, 0.95)
    rod(hand, tan, (0, y, z - 2.11), (0, y, z - 1.65), 1.86, 1.08)
    box(hand, iron, 0, y, z - 0.34, 2.96, 2.53, 1.34, 0.91)
    for x in (-1, 0, 1):
        box(hand, cream, x, y + 0.46, z + 0.26, 0.82, 1.17, 0.69, 0.84)
        box(hand, brass, x, y - 0.52, z + 0.26, 0.81, 0.71, 0.53)
    rod(hand, cream, (1.33, y + 0.61, z - 0.46), (1.67, y - 0.42, z + 0.39), 0.47, 0.92, 5)
