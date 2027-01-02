return {
  zzz_dust_rebel = {
    objectname="zzz_dust_rebel.s3o", script="zzz_dust_rebel.lua", buildpic="zzz_dust_rebel.png",
    metalcost=45, energycost=405, buildtime=720, health=210,
    canmove=true, canpatrol=true, speed=70, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="14 26 14",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_rebel",  dustinfantry=1, techlevel=1, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="Rebel attack", weapontype="Cannon", turret=true,
        range=235, reloadtime=1, burst=4, burstrate=0.075,
        areaofeffect=8, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=10, vtol=10, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=126, featuredead="HEAP",
        footprintx=2, footprintz=2, height=20, metal=27,
        object="Units/arm2x2a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=63,
        footprintx=2, footprintz=2, height=4, metal=11,
        object="Units/arm2x2f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
