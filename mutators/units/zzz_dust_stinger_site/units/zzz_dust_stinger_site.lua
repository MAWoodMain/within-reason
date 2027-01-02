return {
  zzz_dust_stinger_site = {
    objectname="zzz_dust_stinger_site.s3o", script="zzz_dust_stinger_site.lua", buildpic="zzz_dust_stinger_site.png",
    metalcost=390, energycost=5460, buildtime=7800, health=2000,
    footprintx=4, footprintz=4, yardmap="oooo oooo oooo oooo",
    maxslope=14, maxwaterdepth=0, sightdistance=730, firestate=2,
    collisionvolumetype="CylY", collisionvolumeoffsets="0 -2 0",
    collisionvolumescales="54 20 54",
    explodeas="mediumBuildingExplosionGeneric", selfdestructas="mediumBuildingExplosionGenericSelfd",
    customparams={techlevel=1, unitgroup="weapon",model_author="Dust Column"},
    weapondefs={
      main={
        name="Stinger", weapontype="MissileLauncher", model="cormissile.s3o",
        range=650, burst=3, burstrate=0.24, reloadtime=3.2, tracks=true, flighttime=4,
        weaponvelocity=760,startvelocity=220,weaponacceleration=255,turnrate=43000,
        tolerance=12000, areaofeffect=38,trajectoryheight=0.2, soundstart="rocklit1",
        explosiongenerator="custom:genericunitexplosion-small",
        damage={default=90,vtol=215,subs=0},
        turret=true, smoketrail=true, noselfdamage=true, cratermult=0,
      },
    },
    weapons={{def="MAIN", onlytargetcategory="NOTSUB"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=1200, featuredead="HEAP",
        footprintx=4, footprintz=4, height=20, metal=234,
        object="Units/arm4x4a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=600,
        footprintx=4, footprintz=4, height=4, metal=97,
        object="Units/arm4x4e.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
