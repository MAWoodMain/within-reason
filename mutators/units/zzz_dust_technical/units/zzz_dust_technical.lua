return {
  zzz_dust_technical = {
    objectname="zzz_dust_technical.s3o", script="zzz_dust_technical.lua", buildpic="zzz_dust_technical.png",
    metalcost=115, energycost=1035, buildtime=1840, health=510,
    canmove=true, canpatrol=true, speed=129, turnrate=495,
    footprintx=2, footprintz=2, movementclass="TANK2",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 34",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_technical_select.wav"},ok={"sounds/zzz_dust_technical_ok.wav"}},

    weapondefs = {
      main = {
        name="Technical attack", weapontype="Cannon", turret=true,
        range=295, reloadtime=1.25, burst=6, burstrate=0.075,
        areaofeffect=12, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=14, vtol=14, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
