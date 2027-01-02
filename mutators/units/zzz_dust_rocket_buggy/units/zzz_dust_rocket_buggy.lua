return {
  zzz_dust_rocket_buggy = {
    objectname="zzz_dust_rocket_buggy.s3o", script="zzz_dust_rocket_buggy.lua", buildpic="zzz_dust_rocket_buggy.png",
    metalcost=330, energycost=2970, buildtime=5280, health=520,
    canmove=true, canpatrol=true, speed=108, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="32 33 41",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_rocket_buggy",  dustinfantry=0, techlevel=2, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="Rocket Buggy attack", weapontype="MissileLauncher", turret=true,
        range=730, reloadtime=6, burst=6, burstrate=0.075,
        areaofeffect=40, noselfdamage=true, cratermult=0,
        weaponvelocity=460,
        soundstart="rocklit1",
        startvelocity=160, weaponacceleration=140, smoketrail=true, trajectoryheight=0.35, flighttime=6, tracks=true, turnrate=8000,
        damage={default=55, vtol=55, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=312, featuredead="HEAP",
        footprintx=3, footprintz=3, height=20, metal=198,
        object="Units/arm3x3a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=156,
        footprintx=3, footprintz=3, height=4, metal=82,
        object="Units/arm3x3f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
