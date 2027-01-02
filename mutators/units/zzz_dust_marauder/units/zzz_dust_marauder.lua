return {
  zzz_dust_marauder = {
    objectname="zzz_dust_marauder.s3o", script="zzz_dust_marauder.lua", buildpic="zzz_dust_marauder.png",
    metalcost=430, energycost=3870, buildtime=6880, health=3250,
    canmove=true, canpatrol=true, speed=57, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="32 33 41",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_marauder",  dustinfantry=0, techlevel=2, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="Marauder attack", weapontype="Cannon", turret=true,
        range=410, reloadtime=2.1, burst=1, burstrate=0.075,
        areaofeffect=64, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="cannhvy1",
        gravityaffected=true,
        damage={default=230, vtol=230, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=1950, featuredead="HEAP",
        footprintx=3, footprintz=3, height=20, metal=258,
        object="Units/arm3x3a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=975,
        footprintx=3, footprintz=3, height=4, metal=107,
        object="Units/arm3x3f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
