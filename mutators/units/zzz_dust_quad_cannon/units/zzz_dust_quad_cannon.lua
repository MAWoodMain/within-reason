return {
  zzz_dust_quad_cannon = {
    objectname="zzz_dust_quad_cannon.s3o", script="zzz_dust_quad_cannon.lua", buildpic="zzz_dust_quad_cannon.png",
    metalcost=240, energycost=2160, buildtime=3840, health=1100,
    canmove=true, canpatrol=true, speed=75, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 34",
    sightdistance=520,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_quad_cannon_select.wav"},ok={"sounds/zzz_dust_quad_cannon_ok.wav"}},

    weapondefs = {
      main = {
        name="Quad Cannon attack", weapontype="Cannon", turret=true,
        range=470, reloadtime=1.6, burst=12, burstrate=0.075,
        areaofeffect=16, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=14, vtol=32, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="NOTSUB"}},
  },
}
