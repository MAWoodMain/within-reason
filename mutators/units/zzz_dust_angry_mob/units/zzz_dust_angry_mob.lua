return {
  zzz_dust_angry_mob = {
    objectname="zzz_dust_angry_mob.s3o", script="zzz_dust_angry_mob.lua", buildpic="zzz_dust_angry_mob.png",
    metalcost=270, energycost=2430, buildtime=4320, health=1500,
    canmove=true, canpatrol=true, speed=56, turnrate=1400,
    footprintx=3, footprintz=3, movementclass="BOT3",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="32 35 32",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_angry_mob",  dustinfantry=1, techlevel=1, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="Angry Mob attack", weapontype="Cannon", turret=true,
        range=260, reloadtime=1.45, burst=9, burstrate=0.075,
        areaofeffect=24, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=22, vtol=22, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=900, featuredead="HEAP",
        footprintx=3, footprintz=3, height=20, metal=162,
        object="Units/arm3x3a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=450,
        footprintx=3, footprintz=3, height=4, metal=67,
        object="Units/arm3x3f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
