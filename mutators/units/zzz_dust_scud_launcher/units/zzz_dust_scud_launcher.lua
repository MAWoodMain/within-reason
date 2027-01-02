return {
  zzz_dust_scud_launcher = {
    objectname="zzz_dust_scud_launcher.s3o", script="zzz_dust_scud_launcher.lua", buildpic="zzz_dust_scud_launcher.png",
    metalcost=730, energycost=6570, buildtime=11680, health=1020,
    canmove=true, canpatrol=true, speed=43, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="32 33 41",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_scud_launcher",  dustinfantry=0, techlevel=2, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="SCUD Launcher attack", weapontype="MissileLauncher", turret=true,
        range=1080, reloadtime=13, burst=1, burstrate=0.075,
        areaofeffect=160, noselfdamage=true, cratermult=0,
        weaponvelocity=460,
        soundstart="rocklit1",
        startvelocity=160, weaponacceleration=140, smoketrail=true, trajectoryheight=0.35, flighttime=6, tracks=true, turnrate=8000,
        damage={default=880, vtol=880, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=612, featuredead="HEAP",
        footprintx=3, footprintz=3, height=20, metal=438,
        object="Units/arm3x3a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=306,
        footprintx=3, footprintz=3, height=4, metal=182,
        object="Units/arm3x3f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
