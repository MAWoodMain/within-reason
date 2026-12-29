"""Saint Vesper castings. +Y up, +Z forward, all parts inherit the parent pivot."""
from math import cos, pi, sin

from votive import box, brass, cream, iron, lamp, panel, sides, tan


def _cast(p, sections):
    """Connect rectangular sections, gilding the two outward faces."""
    for start, end in zip(sections, sections[1:]):
        for i, metal in enumerate((tan, brass, tan, brass)):
            j = (i + 1) % 4
            panel(p, metal, [start[i], end[i], end[j], start[j]], None)
    panel(p, brass, sections[0], None)
    panel(p, brass, sections[-1][::-1], None)


def _rib(p, x, y, z, w, h, depth, stations):
    """Extrude a bent strip, tracing the right and left edges in travel order."""
    sections = []
    for a, b, c, d in stations:
        sections.append([(x + u*w, y + v*h, z + s*depth/2)
                         for u, v, s in ((a,b,1), (c,d,1), (c,d,-1), (a,b,-1))])
    _cast(p, sections)


def _turn(p, x, y, z, r, facets, profile):
    """Revolve the radius, height and material profile around the Y axis."""
    for i in range(facets):
        a, b = i * 2*pi/facets, (i+1) * 2*pi/facets
        for (u, v, _), (U, V, metal) in zip(profile, profile[1:]):
            panel(p, metal, [(x + r*radius*cos(t), y + r*level, z + r*radius*sin(t))
                             for radius, level, t in ((u,v,a), (U,V,a), (U,V,b), (u,v,b))], None)


def bell(p, x, y, z, r):
    """Hollow shift bell. Lip radius r at y, hanger at +1.65r, clapper at −.4r."""
    # Sweep from the inside of the crown, over the sound bow and up the waist.
    # A single skin at each step keeps the mouth open, including on tilted bells.
    _turn(p, x, y, z, r, 10, [
        (0, .97, iron), (.42, .90, iron), (.82, 0, iron),
        (1, 0, brass), (.97, .11, tan), (.74, .29, brass),
        (.68, .39, tan), (.55, .99, brass), (.56, 1.07, tan),
        (.41, 1.24, brass), (0, 1.32, tan),
    ])
    _rib(p, x, y, z, r, r, .15*r, [
        (.23,1.23, .11,1.23), (.23,1.53, .11,1.49), (.11,1.65, .06,1.54),
        (-.11,1.65, -.06,1.54), (-.23,1.53, -.11,1.49), (-.23,1.23, -.11,1.23),
    ])
    box(p, iron, x, y+.44*r, z, .12*r, 1.08*r, .12*r)
    _turn(p, x, y, z, r, 6, [
        (0,-.40, brass), (.19,-.29, brass), (.20,-.17, tan), (0,0, tan),
    ])


def fork(p, x, y, z, h, glow=lamp):
    """Bronze resonance fork standing on its tang. Width .5h, depth .13h."""
    box(p, brass, x, y+.16*h, z, .13*h, .32*h, .13*h, .8)
    _rib(p, x, y, z, h, h, .12*h, [
        (-.25,1, -.14,1), (-.25,.40, -.14,.45), (-.10,.25, -.05,.36),
        (.10,.25, .05,.36), (.25,.40, .14,.45), (.25,1, .14,1),
    ])
    for s in sides:
        for facing in sides:
            for material, bottom, top, half in ((glow,.47,.88,.024), (cream,.92,.96,.055)):
                panel(p, material, [(x + (.195*s + u)*h, y + v*h, z + facing*.065*h)
                                    for u, v in ((-half,bottom), (half,bottom), (half,top), (-half,top))],
                      (0, 0, facing))


def seal(p, x, y, z, w):
    """Raised gold bell on a +Z-facing plate, centered in a w × w square."""
    # The narrow step below the sound bow leaves the clapper visible at icon scale.
    profile = [(.068,-.50,.05), (.129,-.43,.11), (.085,-.32,.06),
               (.50,-.31,.14), (.50,-.23,.14), (.34,-.08,.06),
               (.29,.22,.10), (.19,.34,.06), (.073,.39,.04), (.073,.50,.04)]
    _cast(p, [[(x + u*w, y + level*w, z + v*w) for u, v in
              ((a,depth), (-a,depth), (-a,0), (a,0))] for a, level, depth in profile])


def arch(p, x, y, z, w, h):
    """Open pointed arch, toes at y, crown at y+h, depth .12w centered at z."""
    _rib(p, x, y, z, w, h, .12*w, [
        (.50,0, .39,0), (.50,.47, .39,.46), (.44,.65, .33,.61),
        (.28,.83, .21,.75), (0,1, 0,.88), (-.28,.83, -.21,.75),
        (-.44,.65, -.33,.61), (-.50,.47, -.39,.46), (-.50,0, -.39,0),
    ])
