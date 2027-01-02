return {
  zzz_dust_scorpion = {
    objectname="zzz_dust_scorpion.s3o", script="zzz_dust_scorpion.lua", buildpic="zzz_dust_scorpion.png",
    metalcost=185, energycost=1665, buildtime=2960, health=1400,
    canmove=true, canpatrol=true, speed=85, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="32 33 41",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_scorpion",  dustinfantry=0, techlevel=1, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="Scorpion attack", weapontype="Cannon", turret=true,
        range=350, reloadtime=1.8, burst=1, burstrate=0.075,
        areaofeffect=40, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="cannhvy1",
        gravityaffected=true,
        damage={default=120, vtol=120, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=840, featuredead="HEAP",
        footprintx=3, footprintz=3, height=20, metal=111,
        object="Units/arm3x3a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=420,
        footprintx=3, footprintz=3, height=4, metal=46,
        object="Units/arm3x3f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
