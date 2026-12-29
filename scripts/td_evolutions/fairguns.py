"""Clockwork parade weapons. Keep the Skyfair rig and its rank decorations."""
from math import cos, sin, tau

import mesh as m


def _part(root, name):
    return next(piece for piece in root.children if piece.name == name)


def _marquee(base, radius):
    """The same footlight rim on each of the three fairground stages."""
    m.ring(base, (0, 6.55, 0), radius, 1.65, .86, "brass", sides=16)
    for i in range(16):
        a = tau * i / 16
        m.disk(base, (radius * cos(a), 7, radius * sin(a)), .61, .58,
               "team" if i % 2 else "glass", sides=6)


def springneedle():
    """Silver Stitch: a spring-loaded trident with gilded swan wings."""
    base = m.springneedle()
    _marquee(base, 11.7)
    yaw = _part(base, "yaw")
    pitch = _part(yaw, "pitch")
    ram = _part(pitch, "recoil")
    m.disk(base, (0, 12, -3), 2.95, 8, "glass")
    m.ring(pitch, (0, .2, 4.8), 5, .7, 3.25, "team", "z")
    m.disk(pitch, (0, .2, 8.35), 4.3, 1.15, "navy", "z")
    m.ring(pitch, (0, .2, 9), 3.4, .85, .6, "glass", "z")
    m.disk(ram, (0, 0, 12.7), 1.75, 1.5, "gold", "z")
    for sign in (-1, 1):
        # The auxiliary needles share the spring and reciprocating ram.
        x = sign * 5.45
        m.disk(pitch, (x, .1, 6), 1.85, 8, "brass", "z", 10)
        m.disk(pitch, (x, .1, 7), 2, 2.6, "teal", "z", 10)
        m.disk(ram, (x, .1, 11.6), .76, 6, "gold", "z", 8)
        ram.add_blade((x, .1, 14), (x, .1, 19.3), 3.7, 1.55, uv_rect=m.palette("steel"))

        # The trunnions carry fans of enamel feathers behind the moving head.
        for i, color in enumerate(("gold", "white", "team", "white")):
            yaw.add_blade((8 * sign, 20 - i, 0),
                          ((14.5 + i * 1.03) * sign, 33 - i * 4.26, -7 - .6 * i),
                          4.15, 1.65, normal_hint=(0, .2, 1), uv_rect=m.palette(color))
        m.disk(yaw, (8 * sign, 19.6, 0), 4.6, 2.2, "brass", "x")
        m.disk(yaw, (9.2 * sign, 19.6, 0), 3.7, .65, "navy", "x")
        m.star(yaw, (9.6 * sign, 19.6, 0), 3.3, "x", sign, "glass")
        m.bar(yaw, (9.9 * sign, 7, 3), (8 * sign, 17, 0), 1.9, "teal", 1.25)
    return base


def spoolspinner():
    """Snare Loom: a whirling ring of taut threads feeds a gilded shuttle."""
    base = m.spoolspinner()
    _marquee(base, 11.7)
    yaw = _part(base, "yaw")
    rotor = _part(yaw, "rotor")
    pitch = _part(yaw, "pitch")
    ram = _part(pitch, "recoil")
    # Brass spindle carries the gun above the rotating spools.
    pitch.offset = (0, 11.7, 0)
    m.disk(yaw, (0, 6, 0), 2.85, 11.9, "teal")
    m.disk(yaw, (0, 8, 0), 4, 1.4, "brass")
    m.ring(rotor, (0, 2, 0), 13.8, 1.34, 1.6, "gold", sides=20)
    for i, thread in enumerate(("coral", "sun", "turquoise", "cream", "blue")):
        angle = tau * i / 5
        x, z = sin(angle), cos(angle)
        # Brass tensioners between each pair of bobbins.
        px, pz = 13.8 * sin(angle + tau/10), 13.8 * cos(angle + tau/10)
        m.bar(rotor, (10 * x, 0, 10 * z), (13.8 * x, 2, 13.8 * z), .87, "brass")
        m.disk(rotor, (px, 4, pz), .83, 5.6, "brass", sides=8)
        m.sphere(rotor, (px, 7, pz), (1.15, 1.35, 1.15), "glass", 6)
        m.bar(rotor, (8 * x, 7, 8 * z), (px, 6.7, pz), .35, thread, sides=5)
        m.bar(rotor, (px, 6.7, pz), (3 * x, 3, 3 * z), .26, "stitch", sides=5)

    for sign in (-1, 1):
        x = sign * 3.1
        m.disk(pitch, (x, 1, 0), 3.36, 1.85, "gold", "x", 12)
        m.disk(pitch, (x * 1.36, 1, 0), 2.88, 1.1, "team", "x", 12)
        m.star(pitch, (x * 1.56, 1, 0), 2.35, "x", sign)
        m.bar(pitch, (x, 1, 0), (sign * 4, 1, -8), .85, "brass")

        # Oversized sewing needles form a pair of bright thread guides.
        m.bar(pitch, (x, 0, -4), (10 * sign, 8, -6), 1.06, "brass", .7)
        m.ring(pitch, (10.9 * sign, 9, -6.2), 1.78, .8, .95, "gold", "z", 12)
        m.bar(pitch, (10.9 * sign, 9, -6.2), (4.2 * sign, 2.5, 1), .42, "team", sides=5)
        m.bar(pitch, (10.9 * sign, 9, -6.2), (0, 4.72, -6), .38, "cream", sides=5)
    m.disk(ram, (0, 1.2, -5), 3, 6, "teal", "z", 12)
    for z in (-8, -3, 5):
        m.ring(ram, (0, 1.2, z), 3.24, 1, 1.08, "gold", "z", 12)
    m.disk(ram, (0, 1.2, 8.1), 1.5, .4, "glass", "z", 10)
    m.flag(pitch, (0, 3.2, -6), 12.5, 7.4, "team")
    return base


def confettimortar():
    """Grand Finale: a crowned circus cannon flanked by firework batteries."""
    base = m.confettimortar()
    _marquee(base, 18)
    yaw = _part(base, "yaw")
    ram = _part(_part(yaw, "pitch"), "recoil")
    m.ring(ram, (0, 0, 9.3), 10.8, 1.4, 2.52, "team", "z", 24)
    m.ring(ram, (0, 0, 7.9), 10.4, 1.15, .75, "gold", "z", 24)
    m.ring(ram, (0, 0, 11.2), 10.25, 1.25, .7, "glass", "z", 24)

    # The crown points splay outwards, leaving the full bore exposed.
    for i in range(12):
        a = tau * (i + .5) / 12
        x, y = cos(a), sin(a)
        r, z = (15.2, 19.4) if i % 2 else (14.3, 17.5)
        ram.add_blade((11.9 * x, 11.9 * y, 13), (r * x, r * y, z), 4.7, 1.3,
                      normal_hint=(x, y, 0), uv_rect=m.palette("gold"))
        m.sphere(ram, (r * x, r * y, z), (.82, .82, .82), "glass", 6)

    for sign in (-1, 1):
        # The two launch racks train with the carriage, independent of recoil.
        m.bar(yaw, (14.3 * sign, 7, 0), (13 * sign, 21, 0), 2.3, "teal")
        m.disk(yaw, (13.2 * sign, 21, 0), 5.55, 2.6, "brass", "x", 12)
        m.disk(yaw, (14.8 * sign, 21, 0), 4.5, 1.45, "navy", "x", 12)
        m.star(yaw, (15.6 * sign, 21, 0), 4.1, "x", sign, "glass")
        for i, color in enumerate(("team", "coral", "team")):
            x, z = 16.8 * sign, 4.6 * (i - 1)
            h = 28 if i == 1 else 24
            m.disk(yaw, (x, 15, z), 2.35, 8, "brass", sides=10)
            m.disk(yaw, (x, 19, z), 2.45, 1.7, "navy", sides=10)
            m.disk(yaw, (x, (19+h)/2, z), 1.85, h-19, color, sides=10)
            m.disk(yaw, (x, h-1.5, z), 1.97, 1.25, "ivory", sides=10)
            yaw.add_prism(10, 2.5, .15, h, h+5, (x, 0, z), m.palette("gold"))
        m.box(yaw, (16.8 * sign, 11, 0), (4.6, 1.9, 13.6), "teal")
        m.bar(yaw, (9 * sign, 7.8, 0), (16.8 * sign, 12, 0), 1.6, "brass")
    return base
