return {
  zzz_dust_rpg_trooper = {
    objectname="zzz_dust_rpg_trooper.s3o", script="zzz_dust_rpg_trooper.lua", buildpic="zzz_dust_rpg_trooper.png",
    metalcost=95, energycost=855, buildtime=1520, health=260,
    canmove=true, canpatrol=true, speed=52, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="14 26 14",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_rpg_trooper",  dustinfantry=1, techlevel=1, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="RPG Trooper attack", weapontype="MissileLauncher", turret=true,
        range=445, reloadtime=3, burst=1, burstrate=0.075,
        areaofeffect=36, noselfdamage=true, cratermult=0,
        weaponvelocity=460,
        soundstart="rocklit1",
        startvelocity=160, weaponacceleration=140, smoketrail=true, trajectoryheight=0.35, flighttime=6, tracks=true, turnrate=8000,
        damage={default=126, vtol=126, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="NOTSUB"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=156, featuredead="HEAP",
        footprintx=2, footprintz=2, height=20, metal=57,
        object="Units/arm2x2a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=78,
        footprintx=2, footprintz=2, height=4, metal=23,
        object="Units/arm2x2f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
