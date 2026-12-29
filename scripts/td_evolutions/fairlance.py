"""Windlass and Cloud Piercer keep their original rig and firing points."""
from math import sin, cos

import mesh as m


def _child(piece, name):
    return next(p for p in piece.children if p.name == name)


def _stage(base, radius, color):
    # Carnival light boxes set into the plinth, clear of the front rank crest.
    m.ring(base, (0, 6.55, 0), radius - 3.35, 1.5, 1.25, "gold")
    for i in (1, 2, 3, 5, 6, 7):
        angle = m.TAU * i / 8
        x, z = sin(angle), cos(angle)
        at = ((radius-4)*x, 7, (radius-4)*z)
        m.disk(base, at, 2.25, 2, color, sides=8)
        m.disk(base, (at[0], 8, at[2]), 1.95, .65, "brass", sides=8)
        m.disk(base, (at[0], 8.5, at[2]), 1.35, .55, "glass", sides=8)


def kitereel():
    """Windlass. A pair of ship's wheels drive the hooked cable launcher."""
    base = m.kitereel()
    _stage(base, 15.5, "team")
    # Replace the tall flagpole in the wheels' sweep with two parade banners.
    banners = _child(base, "rankflag")
    banners.vertices.clear()
    banners.indices.clear()
    yaw = _child(base, "yaw")
    pitch = _child(yaw, "pitch")
    drum = _child(pitch, "reel")
    hook = _child(pitch, "recoil")
    for s in (-1, 1):
        m.bar(banners, (s*5, 7.3, 13), (s*10, 7.3, 10.8), .35, "gold")
        m.bar(banners, (s*7, 6, 9), (s*7, 7.3, 12), .48, "brass")
        m.cloth(banners, [(s*5, 7.3, 13), (s*10, 7.3, 10.8),
                          (s*12, 3, 12.5), (s*10, 1, 14), (s*7, 3, 15)], "coral")
        # Spoked outer flywheel is mounted on the spinning reel axle.
        x = 11.5*s
        m.disk(drum, (s*10, 0, 0), 2.35, 5, "brass", "x")
        m.ring(drum, (x, 0, 0), 8.6, 1.65, 1.7, "gold", "x")
        m.ring(drum, (s*12.3, 0, 0), 8.1, .75, .48, "coral", "x")
        for i in range(8):
            angle = m.TAU * i / 8
            y, z = cos(angle), sin(angle)
            m.bar(drum, (x, 2*y, 2*z), (x, 9*y, 9*z), .83, "oak", .52, 6)
            m.bar(drum, (x, 8.9*y, 8.9*z), (x, 10*y, 10*z), .78, "brass", .64, 6)
        m.disk(drum, (x, 0, 0), 3.85, 2.3, "team", "x")
        m.disk(drum, (s*12.8, 0, 0), 3.12, .7, "navy", "x")
        m.star(drum, (s*13.2, 0, 0), 2.72, "x", s, "gold")
        # Two brightly enamelled guide rails with lit apertures.
        m.bar(pitch, (s*6, 4, 4), (s*5.5, 5.5, 12.5), 1.16, "team", 1.44)
        m.disk(pitch, (s*5.45, 4, 14.2), 2.2, .85, "coral", "z")
        m.disk(pitch, (s*5.45, 4, 14.8), 1.5, .8, "glass", "z")
        hook.add_blade((s*.55, 4, 16.2), (s*3.4, 4, 11.5), 2.15, 1.8,
                       uv_rect=m.palette("gold"))
        # A striped kite sail and a forked streamer above each winch arm.
        tip, foot = (s*7, 11, 1), (s*6, 4, 10)
        left, right = (s*3, 8.3, 6), (s*10, 8.3, 6)
        hub = (s*6.6, 9.5, 6)
        for a, b, cloth in ((tip, left, "coral"), (left, foot, "cream"),
                            (foot, right, "team"), (right, tip, "cream")):
            m.cloth(pitch, [hub, a, b], cloth)
            m.bar(pitch, a, b, .24, "brass", sides=5)
        m.bar(pitch, tip, (s*6.1, 3, 3), .46, "gold")
        m.cloth(pitch, [tip, (s*8, 9, -6), (s*6, 9.4, -4), (s*5, 9, -6)], "coral")
    return base


def skylance():
    """Cloud Piercer. Articulated ballista with swept, gold-edged flight feathers."""
    base = m.skylance()
    _stage(base, 22, "coral")
    yaw = _child(base, "yaw")
    pitch = _child(yaw, "pitch")
    ram = _child(pitch, "recoil")
    m.disk(yaw, (0, 7.55, 0), 14, 1.2, "team")
    m.ring(yaw, (0, 8.05, 0), 14, 1.5, .9, "gold")
    for s in (-1, 1):
        m.bar(yaw, (s*12, 7.5, 0), (s*9, 23, 0), 2.18, "brass", 1.35)
        m.disk(pitch, (s*12, 0, 0), 5.7, 2.1, "navy", "x")
        m.ring(pitch, (s*13.2, 0, 0), 5.35, .85, 1.1, "gold", "x")
        m.star(pitch, (s*13.2, 0, 0), 4.55, "x", s, "glass")
        # Raised double bow with golden leading edges and a bent outer tip.
        elbow = (s*18, 6, 12)
        tip = (s*26, 10, 4)
        m.bar(pitch, (s*6, 4, 5), elbow, 2.15, "team", 2)
        m.bar(pitch, elbow, tip, 1.96, "brass", .78)
        m.bar(pitch, elbow, (s*18, 0, 12), 1.4, "coral")
        m.bar(pitch, tip, (s*21, 0, 6), .86, "gold")
        m.bar(pitch, tip, (0, 4, -9), .36, "stitch")
        m.disk(pitch, elbow, 2.65, 2.8, "gold", sides=10)
        m.disk(pitch, (s*18, 7.7, 12), 1.94, 1.15, "glass", sides=10)
        for i, color in enumerate(("gold", "ivory", "team", "ivory", "gold")):
            start = (s*(24-i*2.8), 9-i*.85, 5+min(i, 2)*2.5)
            end = (s*(27-i*3.95), 12-i*1.65, -10+i*2)
            pitch.add_blade(start, end, 4.6, 1.7, uv_rect=m.palette(color))
        # Sighting vanes on the recoil shaft move with the harpoon.
        ram.add_blade((s*4, 0, 9), (s*8, 0, 20), 4.5, 2,
                      uv_rect=m.palette("gold"))
        ram.add_blade((0, 0, 23), (s*7, 0, 18), 3.8, 2,
                      uv_rect=m.palette("cyan"))
    for z in (-8, 10, 12.5):
        m.ring(ram, (0, 0, z), 5.35, .78, 1.35, "cyan", "z")
    m.disk(ram, (0, 0, 17), 5.9, 2, "coral", "z")
    m.disk(ram, (0, 0, 18.2), 4.85, 1.25, "gold", "z")
    m.disk(ram, (0, 0, 19), 3.25, .8, "cyan", "z")
    return base
