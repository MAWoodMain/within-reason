"""Run with Python, numpy and Pillow from the Within Reason checkout."""
import sys,json,copy
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw,ImageFont
units=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(units.parents[1]/'scripts/moba_assets'))
import s3o_lib as lib

# Metal, health, speed, range, damage, burst, reload, splash
rows=[
('Worker',65,240,54,0,0,0,0,0),
('Rebel',45,195,70,260,10,4,1,8),
('RPG Trooper',95,280,52,460,108,1,3,36),
('Angry Mob',270,1500,56,205,23,9,1.45,24),
('Terrorist',55,125,93,0,0,0,0,0),
('Sharpshooter',330,260,48,680,420,1,8,8),
('Technical',115,510,129,295,14,6,1.25,12),
('Quad Cannon',240,1100,75,470,14,12,1.6,16),
('Scorpion',185,1300,87,355,102,1,1.8,40),
('Marauder',430,3150,57,410,198,1,2.1,64),
('Rocket Buggy',315,520,119,775,55,6,6,40),
('SCUD Launcher',710,1020,45,1110,910,1,13,175),
('Bomb Truck',195,730,92,0,0,0,0,0),
('Toxin Tractor',210,1140,65,275,18,8,1.6,64)]
roles=['Builds Armada economy, factories and defences. Repairs and reclaims.',
'Cheap burst rifle infantry','Long range anti-armour infantry','Seven fighters, short range barrage, shared health',
'Single-use demolition runner','Cloaked precision marksman','Fast pickup raider','Four-barrel anti-air and ground support',
'Light raiding tank','Heavy salvage tank','Fast long-range rocket volleys','Heavy missile artillery',
'Single-use demolition truck','Short range spray, splash damage']
palette='222329 434343 7d8073 c29556 e5c387 90502e 586039 dcdcdc f4dfb1 254353 b13422 ffb445 a76b49 53382e'.split()
rub,iron,steel,sand,tan,rust,olive,team,cream,glass,red,lamp,skin,wood=range(14)
tex=np.zeros((96,96*14,4),np.uint8)
rng=np.random.default_rng(16)
for i,c in enumerate(palette):
 tile=tex[:,96*i:96*i+96]
 tile[:,:,:3]=np.clip(np.array(list(bytes.fromhex(c)))+rng.normal(0,7,(96,96,1)),0,255)
 tile[:,:,3]=255 if i==team else 0
 if i in (sand,tan,olive,rust,iron):
  tile[[4,5,90,91],:,:3]//=2
  tile[:,[4,5,90,91],:3]//=2
  for x in (9,86):
   for y in (9,86): tile[y-2:y+2,x-2:x+2,:3]=[65,52,43]
  for _ in range(75):
   x,y=rng.integers(0,96,2)
   tile[y:y+2,x:x+5,:3]//=2
spec=np.zeros_like(tex)
spec[:,:,3]=255
spec[:,:,1]=22
def uv(c):return ((c+.03)/14,.03,(c+.97)/14,.97)
def child(p,n,*pos):
 q=lib.PieceMesh(n,pos)
 p.children.append(q)
 return q
def box(p,c,x,y,z,w,h,d,t=1):
 p.add_tapered_box(x-w/2,x+w/2,z-d/2,z+d/2,y-h/2,x-w*t/2,x+w*t/2,z-d*t/2,z+d*t/2,y+h/2,uv(c))
def rod(p,c,a,b,r,t=1,n=8):
 p.add_limb(a,b,r,r*t,n,uv(c))
sides=(-1,1)
def infantry(k,b):
 torso=child(b,'turret',0,6,0)
 gun=child(torso,'barrel',0,4,0)
 legs=[child(b,n,0,6,0) for n in ('left','right')]
 for j,(x,z) in enumerate([(0,0),(-6,-4),(6,-3),(8,4),(-8,3),(-2,-10),(4,-10)] if k==3 else [(0,0)]):
  cloth=[tan,olive,rust,sand,iron,olive,cream][j if k==3 else k]
  box(torso,cloth,x,2,z,4.2,5,3,1.14)
  box(torso,wood,x,1,z,4.65,.72,3.4)
  rod(torso,skin,(x,4,z),(x,7.6,z),1.52)
  rod(torso,cream if j%2==0 else iron,(x,6.6,z),(x,8.4,z),2,.83)
  box(torso,rub,x,6.2,z+1.49,2.5,.45,.3)
  box(torso,team,x,5,z,3.75,1.55,3.7)
  box(torso,team,x-1.4,3,z-1.9,1.45,4,.55)
  for s in sides:
   a=legs[(s+1)//2 ^ (j%2)]
   rod(a,iron,(x+s,-.1,z),(x+s*1.45,-5,z),1,.82)
   box(a,wood,x+s*1.45,-5.35,z+.36,1.8,1.3,2.7)
   hand=(x+s*1.7,3 if k!=3 else 6+j%3,z+2.6)
   rod(torso,cloth,(x+s*2,3.9,z),(x+s*2.8,2,z+1),.91)
   rod(torso,skin,(x+s*2.8,2,z+1),hand,.74)
   if k==3:rod(torso,wood if s<0 else iron,hand,(x+s*3,hand[1]+3,z+3),.58)
  if k==0:
   box(torso,wood,x,3,-2.4,4,4,2)
   rod(torso,wood,(2,-4,3),(2,6,3),.29)
   box(torso,steel,2,-4,3,2.6,3,.55,.68)
  if k==4:
   box(torso,red,0,2,2,4,3,1.6)
   for i in sides:box(torso,rub,i,2,2, .48,3.25,1.85)
  if k==2:
   rod(gun,olive,(2,0,-4),(2,0,6),1)
   rod(gun,sand,(2,0,5),(2,0,9),1.23,.05)
  if k in (1,5):
   box(gun,wood,1,-.55,2,1.3,1.5,6)
   rod(gun,iron,(1,0,2),(1,0,11 if k==5 else 7),.41)
   box(gun,rub,1,-1.7,3,1,2,1)
   if k==5:rod(gun,iron,(1,1,0),(1,1,4),.66)
  if k==3 and j==1:
   rod(torso,wood,(x,1,z),(x,16,z),.27)
   box(torso,team,x-4,13,z,8,5,.35,.82)
   box(torso,cream,x-4,12,z,7,.7,.45)
 child(gun,'flare',1,0,8)
def render(b,yaw,w,h):
 fg=lib._render_mesh_view(b,tex,spec,(44,180,120),(255,170,55),w,h,yaw,21,.87,.5,2)[0]
 bg=Image.new('RGB',(w,h),'#30383a')
 bg.paste(fg,mask=fg.getchannel('A'))
 return bg
if 'preview' in sys.argv:
 im=Image.new('RGB',(900,300))
 for i,k in enumerate((0,3,4)):
  b=lib.PieceMesh('base')
  infantry(k,b)
  im.paste(render(b,-33,300,300),(i*300,0))
 im.save('infantry.jpg',quality=94)
 quit()
def vehicle(k,b):
 tracked=k in (7,8,9)
 long=k in (11,12)
 L=21 if long else 17 if tracked else 15
 W=12 if tracked else 9
 paint={6:cream,7:olive,8:sand,9:rust,10:rust,11:olive,12:tan,13:olive}[k]
 box(b,iron,0,5,0,W*2,4,L*2)
 box(b,paint,0,8,0,W*2+2,5,L*2,.88)
 for s in sides:
  x=W*s
  if tracked:
   box(b,rub,x,4.5,0,6,8,L*2)
   for z in range(-16,17,3):box(b,steel,x,8.5,z,6.4,1,1.3)
  for z in (range(-13,14,6) if tracked else [-15,-6,8,15] if long else [-10,10]):
   r=3 if tracked else 5.25 if k in (10,13) else 4.5
   for off,end,c,rad in [(-2,3,rub,r),(3,3.5,steel,r*.64),(3.5,4,paint,r*.42),(4,4.3,iron,r*.21)]:
    rod(b,c,(x+s*off,r,z),(x+s*end,r,z),rad,1,12)
  box(b,team,x,10,0,3,1.5,L*2)
  box(b,lamp,s*(W-3),8,L,3,2,1)
  box(b,red,s*(W-3),7,-L,3,1,1)
  if tracked:
   for z in (-11,-4,3,10): box(b,sand,x+s*3,8,z,1.4,4,6,.84)
  else:
   for z in range(-L+2,-1,4):box(b,wood,x,11,z,1,4,1)
   box(b,paint,x,12,-L/2,1.4,2,L)
 for i in range(-3,4):box(b,iron,i*1.25,7,L+.15,.7,3,.6)
 box(b,steel,0,4.6,L,2*W+1,1.4,2)
 rod(b,iron,(-W+1,10,-L+2),(-W+1,24,-L),.25,.45)
 box(b,team,-W+3,22,-L,5,3,.4,.74)
 if not tracked:
  z=L-8
  box(b,glass,0,13,z,17,7,10,.78)
  box(b,paint,0,16.7,z,15,1,9)
  for s in sides:
   for a in sides:rod(b,paint,(s*8,10,z+a*5),(s*6.7,17,z+a*4),.63)
   box(b,team,8*s,10,z,2,2,10)
  if k==10:
   for s in sides:rod(b,iron,(s*7,17,z-3),(s*8,10,-12),.8)
  if k==12:
   for i in (-1,0,1):
    rod(b,red,(5*i,14,-19),(5*i,14,4),2.55)
    for a in (-15,0):rod(b,iron,(5*i,14,a),(5*i,14,a+2),2.75)
   box(b,wood,0,18,-9,11,4,14)
   return
  if k==13:
   for s in sides:
    rod(b,olive,(s*4,14,-16),(s*4,14,0),4)
    for a in (-14,-4):rod(b,lamp,(s*4,14,a),(s*4,14,a+2),4.2)
 if k==6:
  box(b,olive,0,14,-11,5,7,4)
  rod(b,skin,(0,17,-11),(0,21,-11),2)
  rod(b,team,(0,20,-11),(0,22,-11),2.35)
  for s in sides:rod(b,olive,(s*2,17,-11),(s*2,19,-6),1)
 z=0 if tracked else -7
 h=15 if tracked else 20
 rod(b,iron,(0,9,z),(0,h,z),4 if tracked else 1.4)
 t=child(b,'turret',0,h,z)
 g=child(t,'barrel',0,0,0)
 length=16
 if k in (8,9):
  w=16 if k==8 else 21
  box(t,paint,0,-1,-1,w,8,17,.7)
  box(t,team,0,.6,-1,w*.91,1.7,15,.94)
  rod(t,iron,(-3,3,-3),(-3,4,-3),3)
  box(t,tan,0,0,-10,w,5,4)
  if k==9:
   for s in sides:
    rod(t,olive,(s*10,1,-9),(s*10,1,4),2.3)
    box(b,steel,s*6,10,16,11,3,5,.8)
  length=25
  rod(g,iron,(0,0,0),(0,0,25),1.75,.61)
  rod(g,sand,(0,0,5),(0,0,14),2.2,.83)
  box(g,iron,0,0,24,3.4,3.5,5)
  box(g,rub,0,0,26.6,2,2,.25)
 elif k==11:
  box(g,iron,0,-2,0,10,2,33)
  rod(g,tan,(0,2,-14),(0,2,12),4,1,12)
  rod(g,red,(0,2,12),(0,2,22),4,.04,12)
  for a in (-12,8):rod(g,team,(0,2,a),(0,2,a+2),4.15)
  for s in sides:box(g,olive,s*4,2,-11,6,1,7)
  length=22
 elif k==10:
  box(g,olive,0,0,0,15,8,11)
  for i in (-4.6,0,4.6):
   for j in sides:
    rod(g,iron,(i,j*2,-6),(i,j*2,7),1.9)
    rod(g,red,(i,j*2,7),(i,j*2,10),1.5,.05)
  length=10
 else:
  box(t,paint,0,-1,-1,13 if k==7 else 6,6,8,.75)
  for x in ([-4,4] if k==7 else [0]):
   for y in ([-2,2] if k==7 else [0]):
    rod(g,iron,(x,y,0),(x,y,16),1,.67)
    rod(g,steel,(x,y,13),(x,y,16),1)
    box(g,olive,x,y,4,3,3,6)
  box(t,team,0,2,-2,5,1,4)
 child(g,'flare',0,0,length)

sheet=Image.new('RGB',(1200,7*221),'#202829')
font=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',19)
def create(k,row):
 name,c,hp,speed,r,d,n,reload,splash=row
 uid='zzz_dust_'+name.lower().replace(' ','_')
 folder=units/uid
 for sub in ['objects3d','units','unittextures','scripts','unitpics','sounds']:
  (folder/sub).mkdir(parents=True,exist_ok=True)
 foot=k<6
 size=2 if foot and k!=3 or k in (6,10,13) else 3
 tier=2 if k in (5,9,10,11) else 1
 b=lib.PieceMesh('base')
 (infantry if foot else vehicle)(k,b)
 a,f=[uid+'_'+i+'.png' for i in '12']
 Image.fromarray(tex).save(folder/'unittextures'/a)
 Image.fromarray(spec).save(folder/'unittextures'/f)
 path=folder/'objects3d'/(uid+'.s3o')
 height=16 if foot and k!=3 else 24
 lib.write_s3o(path,b,a,f,12 if foot and k!=3 else 26,height,(0,height/2,0))
 lib.validate_s3o(path,a,f)
 x=k%2*600
 y=k//2*221
 for i,yaw in enumerate((-38,128)):
  im=render(b,yaw,287,182)
  sheet.paste(im,(x+7+288*i,y))
  if not i:render(b,yaw,192,192).resize((128,128)).save(folder/'unitpics'/(uid+'.png'))
 ImageDraw.Draw(sheet).text((x+14,y+188),name,font=font,fill='#edcc8c')
 template=json.loads((units/'zzz_test_prism_tank/unit.json').read_text())
 template.update(id=uid,name=name,description=roles[k],author='Dust Column',tags=['dust','infantry' if foot else 'vehicle','t'+str(tier)])
 for j in (1,2):
  template['builders']['t'+str(j)]=[fac+('a' if j==2 else '')+('lab' if foot else 'vp') for fac in ['arm','cor','leg']]
 template['options'][1]['default']='t'+str(tier)
 if not r:template['options'].pop()
 (folder/'unit.json').write_text(json.dumps(template,indent=2)+'\n')
 script='function script.Create() end\n'
 if foot:
  script+="""
local left,right=piece("left"),piece("right")
local function Walk()
    SetSignalMask(4)
    local step=0.55
    while true do
        Turn(left,x_axis,step,6)
        Turn(right,x_axis,-step,6)
        Sleep(190)
        step=-step
    end
end
function script.StartMoving()
    Signal(4)
    StartThread(Walk)
end
function script.StopMoving()
    Signal(4)
    Turn(left,x_axis,0,6)
    Turn(right,x_axis,0,6)
end
"""
 extra=''
 if r:
  script+="""
local turret,barrel,flare=piece("turret"),piece("barrel"),piece("flare")
function script.AimFromWeapon1() return turret end
function script.QueryWeapon1() return flare end
function script.AimWeapon1(heading,pitch)
    Signal(2)
    SetSignalMask(2)
    Turn(turret,y_axis,heading,5)
    Turn(barrel,x_axis,-pitch,4)
    WaitForTurn(turret,y_axis)
    WaitForTurn(barrel,x_axis)
    return true
end
"""
  rocket=k in (2,10,11)
  kind='MissileLauncher' if rocket else 'Flame' if k==13 else 'Cannon'
  params='startvelocity=160, weaponacceleration=140, smoketrail=true, trajectoryheight=0.35, flighttime=6, tracks=true, turnrate=8000,' if rocket else 'colormap="0.4 0.7 0.1 0.7  0.3 0.6 0.1 0.4  0 0 0 0", duration=1,' if k==13 else 'gravityaffected=true,'
  extra=f"""
    weapondefs = {{
      main = {{
        name="{name} attack", weapontype="{kind}", turret=true,
        range={r}, reloadtime={reload}, burst={n}, burstrate=0.075,
        areaofeffect={splash}, noselfdamage=true, cratermult=0,
        weaponvelocity={460 if rocket else 320 if k==13 else 880},
        soundstart="{'rocklit1' if rocket else 'cannhvy1' if k in (8,9) else 'minigun2'}",
        {params}
        damage={{default={d}, vtol={32 if k==7 else d}, subs=0}},
      }},
    }},
    weapons={{{{def="MAIN", onlytargetcategory="{'NOTSUB' if k in (2,7) else 'SURFACE'}"}}}},
"""
  if k==5:extra+='    cancloak=true, cloakcost=20, cloakcostmoving=55, mincloakdistance=135,\n'
 elif k==0:
  extra="""
    builder=true, canassist=true, canrepair=true, canreclaim=true,
    workertime=65, builddistance=125, terraformSpeed=300,
    buildoptions={"armmex","armsolar","armwin","armmakr","armlab","armvp","armllt","armrad","armdrag"},
"""
  script+="""
function script.StartBuilding(heading,pitch)
    Turn(piece("turret"),y_axis,heading,5)
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE,1)
end
function script.StopBuilding()
    Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE,0)
    Turn(piece("turret"),y_axis,0,5)
end
function script.QueryNanoPiece() return piece("flare") end
"""
 else:
  extra='    canattack=true, kamikaze=true, kamikazedistance=40, kamikazeuseLOS=true, selfdestructcountdown=0,\n'
 script+='function script.Killed() return 0 end\n'
 (folder/'scripts'/(uid+'.lua')).write_text(script)
 width=10 if foot and k!=3 else 26
 death='largeBuildingExplosionGeneric' if k==12 else 'mediumExplosionGeneric'
 (folder/'units'/(uid+'.lua')).write_text(f"""return {{
  {uid} = {{
    objectname="{uid}.s3o", script="{uid}.lua", buildpic="{uid}.png",
    metalcost={c}, energycost={c*9}, buildtime={c*16}, health={hp},
    canmove=true, canpatrol=true, speed={speed}, turnrate={1400 if foot else 495},
    footprintx={size}, footprintz={size}, movementclass="{'BOT' if foot else 'TANK'}{size}",
    maxacc={.3 if foot else .095}, maxdec=0.22, maxslope={30 if foot else 14}, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 {height//2} 0",
    collisionvolumescales="{width} {height} {width if foot else 34}",
    sightdistance={520 if k in (5,7) else 370},
    explodeas="{'smallExplosionGeneric' if foot else 'mediumExplosionGeneric'}",
    selfdestructas="{death}Selfd",
    customparams={{techlevel={tier}, model_author="Dust Column", unitgroup="{'builder' if not k else 'weapon'}"}},
    sounds={{select={{"sounds/{uid}_select.wav"}},ok={{"sounds/{uid}_ok.wav"}}}},
{extra}  }},
}}
""")
for k,row in enumerate(rows):create(k,row)
sheet.save(units/'zzz_dust_worker/source/roster.jpg',quality=91)
