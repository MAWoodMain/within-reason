return {
  zzz_dust_technical = {
    objectname="zzz_dust_technical.s3o", script="zzz_dust_technical.lua", buildpic="zzz_dust_technical.png",
    metalcost=120, energycost=1080, buildtime=1920, health=555,
    canmove=true, canpatrol=true, speed=124, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="32 33 41",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_technical",  dustinfantry=0, techlevel=1, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="Technical attack", weapontype="Cannon", turret=true,
        range=285, reloadtime=1.25, burst=6, burstrate=0.075,
        areaofeffect=12, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=13, vtol=13, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=333, featuredead="HEAP",
        footprintx=3, footprintz=3, height=20, metal=72,
        object="Units/arm3x3a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=166,
        footprintx=3, footprintz=3, height=4, metal=30,
        object="Units/arm3x3f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
