"""Eight-wheel command carrier with offset jib, floodlights and a ring turret."""
from column import *


def marshal():
    b = lib.PieceMesh('base')
    wheels(b, False, [-18,-7,7,18], 13, 5, olive)
    shell(b, iron, [(3,10,-24,24),(8,14,-25,25),(11,14,-24,24)])
    shell(b, sand, [(9,15,-24,24),(14,14,-23,23),(16,12,-22,20)])
    for s in sides:
        box(b, team, 14*s, 12,-7, 3,2.7,26)
        for z in (-18,-7,7,18):
            box(b,camo,14*s,11,z,6.6,1.5,10.7,.85)
            box(b,iron,16.8*s,10,z,1,2.1,9)
        for i in range(3):
            box(b,khaki,13*s,15,-17+5*i,4,4,4.5,.85)
            box(b,wood,13*s,15,-17+5*i,4.1,4.3,.8)
        rod(b,iron,(11*s,12,-21),(11*s,23,-21),1.7)
        rod(b,black,(11*s,23,-21),(11*s,23.3,-21),1.25)
        for y in range(15,22,2):
            rod(b,steel,(11*s,y,-21),(11*s,y+.4,-21),1.8)
        box(b,rust,s*6,16,14,11.8,8,14,.83)
        box(b,glass,s*5.5,18,20.7,9,4.5,.9,.8)
        box(b,glass,s*11.6,18,14,1,4,9)
        box(b,tan,s*5.5,21,14.5,12,1.3,15.7)
        for x in (7,10.5):
            box(b,iron,x*s,12,23,3.3,3.6,2.6)
            box(b,lamp,x*s,12,24.4,2.4,1.8,.7)
        rod(b,tan,(s*13,9,26),(s*13,15,24),.8)
    for j in range(5):
        box(b,iron,0,10+j*1.2,24,10,.7,1.3)
    box(b,steel,0,8,25,30,2.1,3)
    antenna(b,-13,17,-14)
    rod(b,iron,(0,16,0),(0,21,0),8)
    t = child(b,'turret',0,23,0)
    shell(t,olive,[(-3,8,-8,6),(1,9,-8,7),(4,6.5,-7,5)])
    box(t,team,0,4,-3,13,.8,4)
    gun = child(t,'barrel',0,1,6)
    rod(gun,iron,(0,0,-3),(0,0,17),2.1,.63)
    for j in range(0,10,2):
        rod(gun,brass,(0,0,j),(0,0,j+1),2.3-j*.05)
    rod(gun,steel,(0,0,16),(0,0,20),2.25,.9)
    rod(gun,lamp,(0,0,20),(0,0,20.2),1.3)
    child(gun,'flare',0,0,20.3)
    for s in sides:
        box(t,sand,s*7,1,2,4,5,8,.8)
        box(t,team,s*7,1,3,4.4,5.1,2)
    # Rear-mounted hoist and suspended welding head.
    boom=child(b,'boom',0,16,-13)
    rod(boom,iron,(0,0,0),(0,10,0),3.8)
    box(boom,rust,0,10,0,7,6,7,.9)
    for s in sides:
        x=2*s
        rod(boom,tan,(x,10,0),(x,21,-13),1.4)
        rod(boom,steel,(x,3,0),(x,15,-9),.7)
        rod(boom,tan,(x,21,-13),(x,17,-19),1.1)
    box(boom,team,0,20,-13,6,3,4)
    rod(boom,black,(0,18,-19),(0,13,-19),.6)
    box(boom,iron,0,13,-19,4,3,3)
    box(boom,lamp,0,11,-19,3,1,2)
    child(boom,'nano',0,10,-19)
    return b


if __name__ == '__main__':
    export('zzz_column_marshal', marshal(), 31, 38)
    sheet('marshal')
