"""Strategic buildings for the Dust Column. Run with python3 -B source/strategy.py."""
from runpy import run_path
from column import *
from sites import hut

PREFIX = 'zzz_column_strat_'


def drum(p, x, z, y1, y2, radius, color, taper=1):
    rod(p, color, (x,y1,z), (x,y2,z), radius, taper, 12)


def platform(r):
    b = lib.PieceMesh('base')
    shell(b, iron, [(-2,r,-r,r), (3,r,-r,r), (4,r-1,1-r,r-1)])
    box(b, wood, 0,4,0,r*1.7,1,r*1.7)
    for s in sides:
        for d in sides:
            box(b, team, (r-3)*s,3,(r-7)*d,6,3,9,.85)
            box(b, steel, (r-7)*s,3,(r-3)*d,8,2,5,.9)
    return b


def market(b, x, z, w, depth):
    # Open stall with striped awning and bars stacked on the counter.
    for s in sides:
        rod(b, wood, (x+s*w/2,4,z), (x+s*w/2,18,z),.6)
        rod(b, wood, (x+s*w/2,4,z+depth), (x+s*w/2,14,z+depth),.6)
    for j in range(7):
        a, c = x-w/2+j*w/7, x-w/2+(j+1)*w/7
        paint = cream if j%2 else team
        box(b,paint,(a+c)/2,12,z+depth+1,w/7,3,1)
        for side in sides:
            panel(b,paint,[(a,18,z),(c,18,z),(c,13.5,z+depth+1),(a,13.5,z+depth+1)],(0,side,0))
    box(b, wood,x,6,z+depth*.65,w,5,6)
    box(b, tan,x,8.6,z+depth*.65,w+1,1,7)
    for j in range(-2,3):
        box(b, steel if j<1 else brass, x+w*j*.17,9.65,z+depth*.65,w*.165,1.35,4,.8)


def converter(advanced):
    # Match the four pieces of the existing MMStatus binary script. The press
    # rises ten elmos and a cooling fan spins while the converter is working.
    b = platform(31 if advanced else 22)
    h = 34 if advanced else 23
    x, z = (-7,-5) if advanced else (0,0)
    collar = child(b, 'collar', x,4,z)
    core = child(collar, 'core', 0,h-12,0)
    rotor = child(core, 'rotor', 0,12,0)
    drum(collar,0,0,0,5,11,iron)
    drum(collar,0,0,4,h-5,10,rust if advanced else brass,.89)
    for i in range(6,h-5,3):
        drum(collar,0,0,i,i+1.25,10.5-i*.034,team if i==9 else iron)
    drum(collar,0,0,h-6,h-3,10,tan,.84)
    drum(core,0,0,-4,10,7.1,steel)
    for i in range(0,9,2):
        drum(core,0,0,i,i+1,7.3,lamp)
    drum(core,0,0,9,11,9,iron)
    drum(rotor,0,0,-1,1.6,2,rust)
    for i in range(6):
        rotor.add_box(1,8,-.45,.45,-.85,.85,uv(team if i%2 else cream),
                      transform=lambda v:lib._rot_y(v,i*pi/3))
    for s in sides:
        u, v = x+s*13, z-7
        height = h+11 if advanced else h+6*s
        drum(b,u,v,4,height,3.3,rust,.83)
        for t in (5,height-6,height-2):
            drum(b,u,v,t,t+2,3.5,team if t==height-6 else iron)
        rod(b,brass,(u,12,v),(x,11,z),1.4)
        drum(b,u,v,height,height+.2,2.45,black)
    if advanced:
        hut(b,18,4,-14,17,22,20)
        for j in range(2):
            market(b,j*26-13,14,23,11)
        for i in range(4):
            box(b,wood,15+8*(i%2),8,1+(i//2)*8,7.5,8,7)
            box(b,iron,15+8*(i%2),8,1+(i//2)*8,7.7,8.4,1)
        for j in (0,1):
            rod(b,steel,(10,21-j*7,-13),(-1,21-j*7,-10),1.3)
            rod(b,tan,(-20,12+j*6,-13),(-7,19+j*6,-7),1)
    else:
        for s in sides:
            for j in range(3):
                box(b,steel,s*12,5+j*1.55,14,10,1.6,6,.85)
            drum(b,s*15,4,4,13,3.5,olive)
            rod(b,brass,(s*15,13,4),(s*8,18,0),1)
    return b


def umbrella():
    # A salvaged oxidizer tower feeds one vertical interceptor silo. The stock
    # BAR anti-nuke animation expects paired hatch leaves hinged about Z.
    b = platform(31)
    drum(b,0,0,4,13,22,sand,.85)
    drum(b,0,0,13,24,17,olive)
    for height, paint in ((6,iron),(13,team),(19,iron),(23,steel)):
        drum(b,0,0,height,height+2,18,paint)
    drum(b,0,0,25,25.1,13,black)
    child(b,'flare',0,29,0)
    for i,s in enumerate((1,-1)):
        hatch = child(b,'door'+str(i+1),s*12,26,0)
        box(hatch,khaki,-s*6,0,0,11.95,2.8,22)
        for j in (-7,0,7):
            box(hatch,rust,-s*6,1.6,j,12,1.1,2)
        box(hatch,team,-s*10,1.6,0,2,1.2,22)
        rod(hatch,steel,(0,0,-12),(0,0,12),1.8)
        for sign in sides:
            x,z = 22*s,22*sign
            drum(b,x,z,4,30,5,iron)
            drum(b,x,z,6,29,5.15,tan)
            for y in [12,24]:
                drum(b,x,z,y,y+2,5.3,team)
            drum(b,x,z,30,33,4.9,rust,.65)
            rod(b,steel,(x,15,z),(x*.5,14,z*.5),1.3)
        for x in (18,25):
            box(b,olive,s*x,7,0,6,6,18,.9)
            for z in (-6,6):
                box(b,steel,s*x,8,z,6.25,5,1)
    hut(b,0,4,23,23,12,12)
    # Folding lattice mast and a mesh antenna. Status light meshes share a
    # mount because BAR toggles them with SetStockpile.
    for s in sides:
        rod(b,sand,(8*s,4,-24),(3*s,61,-24),1.65,.65)
        rod(b,iron,(15*s,6,-14),(4*s,49,-24),1.05)
    for i in range(7):
        x = (8-i*.7)*(-1)**i
        rod(b,steel,(x,5+i*8,-24),(-x*.9,13+i*8,-24),.8)
    box(b,team,0,60,-24,11,2,8)
    mast = child(b,'antenna',0,61,-24)
    drum(mast,0,0,0,11,1.6,iron)
    box(mast,rust,0,9,1,20,8,1)
    for i in range(-3,4):
        box(mast,sand,i*3,9,1.7,1,8,1)
    for s in sides:
        rod(mast,iron,(s*9,9,1),(0,9,8),.48)
    box(mast,steel,0,9,8,3,2.5,3)
    for name,paint in [('orangelight',lamp),('greenlight',team)]:
        light = child(mast,name,0,13,0)
        drum(light,0,0,0,2,1.65,paint)
    return b


def shield():
    # A segmented sun collector with exposed copper conductors and suspended
    # electrodes. The reflector turns as one rigid assembly around its feed.
    b = platform(31)
    drum(b,0,0,4,12,19,rust,.8)
    drum(b,0,0,10,19,11,tan,.77)
    for i in range(3):
        drum(b,0,0,13+i*2,14+i*2,11-i,iron)
    for i in range(8):
        a=i*pi/4
        x,z=23*sin(a),23*cos(a)
        drum(b,x,z,4,13,5,iron)
        drum(b,x,z,7,10,5.3,team)
        drum(b,x,z,13,14,4,brass,.5)
        rod(b,brass,(x,14,z),(.36*x,17,.36*z),1.05)
    t = child(b,'reflector',0,19,0)
    drum(t,0,0,0,5,10,iron,1.1)
    for i in range(16):
        def loc(r,h,j):
            a=(i+j)*pi/8
            return (r*sin(a),h,r*cos(a))
        for lo,hi,bottom,top,c in [
                (7,18,4,6,steel),(18,27,6,12,cream if i%2 else tan),(27,29,12,14,team)]:
            pts = [loc(lo,bottom,.03),loc(lo,bottom,.97),loc(hi,top,.97),loc(hi,top,.03)]
            for s in sides:
                panel(t,c if s>0 else iron,pts,(0,s,0))
        rod(t,brass,loc(7,4,0),loc(18,6,0),.65)
        rod(t,iron,loc(18,6,0),loc(29,14,0),.95)
        if i%4 == 0:
            rod(t,rust,loc(29,14,0),loc(3,24,0),.72)
            rod(t,lamp,loc(29,14,0),loc(29,16,0),1)
    drum(t,0,0,22,26,4,brass)
    drum(t,0,0,26,29,2.5,team,.6)
    child(t,'focus',0,22,0)
    discharge = child(t,'charge',0,15,0)
    oval(discharge,lamp,0,0,0,4,4,4,12)
    return b


if __name__ == '__main__':
    export(PREFIX+'still', converter(False), 25, 36)
    export(PREFIX+'bazaar', converter(True), 36, 50, 2)
    export(PREFIX+'umbrella', umbrella(), 40, 76, 2)
    export(PREFIX+'shield', shield(), 35, 48, 2)
    sheet('strategy')
    # Reuse the repository's MMStatus compiler rather than shipping a second
    # copy of the COB instruction encoder. Both models have the same rig.
    compiler = ROOT.parent / 'zzz_eco_t3_energy_converter/source/build.py'
    cob = run_path(str(compiler))['build_converter_cob']()
    (ROOT / 'scripts').mkdir(exist_ok=True)
    (ROOT / 'scripts' / (PREFIX+'converter.cob')).write_bytes(cob)
