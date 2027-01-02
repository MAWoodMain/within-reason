return {
  zzz_dust_scud_storm = {
    objectname="zzz_dust_scud_storm.s3o", script="zzz_dust_scud_storm.lua", buildpic="zzz_dust_scud_storm.png",
    metalcost=9000, energycost=126000, buildtime=180000, health=5900,
    footprintx=6, footprintz=6, yardmap="oooooo oooooo oooooo oooooo oooooo oooooo",
    maxslope=14, maxwaterdepth=0, sightdistance=620, firestate=0,
    collisionvolumetype="CylY", collisionvolumeoffsets="0 -7 0",
    collisionvolumescales="90 30 90",
    explodeas="mediumBuildingExplosionGeneric", selfdestructas="mediumBuildingExplosionGenericSelfd",
    customparams={techlevel=2, unitgroup="weapon",model_author="Dust Column"},
    weapondefs={
      main={
        name="Storm barrage", weapontype="StarburstLauncher", model="corshiprocket.s3o",
        range=72000, burst=9, burstrate=0.37, reloadtime=120, sprayangle=160, accuracy=80,
        weaponvelocity=1600, weaponacceleration=120, weapontimer=5, flighttime=400,
        targetable=1, interceptedbyshieldtype=0, avoidfeature=false, collidefriendly=false,
        metalpershot=100, energypershot=12000, soundhit="nukearm",
        turnrate=14000, areaofeffect=620, edgeeffectiveness=0.18, avoidfriendly=false,
        explosiongenerator="custom:genericunitexplosion-huge-dirty", soundstart="rockhvy1",
        customparams={area_onhit_ceg="acid-area-150-repeat",area_onhit_damageceg="acid-damage-gen",
            area_onhit_time=10,area_onhit_range=180,area_onhit_damage=14,area_onhit_resistance="dust"},
        damage={default=1450,commanders=240,subs=0},
        turret=true, smoketrail=true, noselfdamage=true, cratermult=0,
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=3540, featuredead="HEAP",
        footprintx=6, footprintz=6, height=20, metal=5400,
        object="Units/arm6x6a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=1770,
        footprintx=6, footprintz=6, height=4, metal=2250,
        object="Units/arm6x6d.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
