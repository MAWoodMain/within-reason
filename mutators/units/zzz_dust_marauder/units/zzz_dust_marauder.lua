return {
  zzz_dust_marauder = {
    objectname="zzz_dust_marauder.s3o", script="zzz_dust_marauder.lua", buildpic="zzz_dust_marauder.png",
    metalcost=430, energycost=3870, buildtime=6880, health=3150,
    canmove=true, canpatrol=true, speed=57, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 34",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=2, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_marauder_select.wav"},ok={"sounds/zzz_dust_marauder_ok.wav"}},

    weapondefs = {
      main = {
        name="Marauder attack", weapontype="Cannon", turret=true,
        range=410, reloadtime=2.1, burst=1, burstrate=0.075,
        areaofeffect=64, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="cannhvy1",
        gravityaffected=true,
        damage={default=198, vtol=198, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
