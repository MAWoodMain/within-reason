return {
  zzz_dust_scud_storm = {
    objectname="zzz_dust_scud_storm.s3o", script="zzz_dust_scud_storm.lua", buildpic="zzz_dust_scud_storm.png",
    metalcost=3800, energycost=53200, buildtime=76000, health=5400,
    footprintx=6, footprintz=6, yardmap="oooooo oooooo oooooo oooooo oooooo oooooo",
    maxslope=14, maxwaterdepth=0, sightdistance=620, firestate=0,
    collisionvolumetype="CylY", collisionvolumeoffsets="0 15 0",
    collisionvolumescales="90 30 90",
    explodeas="mediumBuildingExplosionGeneric", selfdestructas="mediumBuildingExplosionGenericSelfd",
    customparams={techlevel=2, unitgroup="weapon",model_author="Dust Column"},
    weapondefs={
      main={
        name="Storm barrage", weapontype="StarburstLauncher", model="corshiprocket.s3o",
        range=4400, burst=9, burstrate=0.37, reloadtime=75, sprayangle=1420, accuracy=680,
        weaponvelocity=650, weaponacceleration=165, weapontimer=1.6, flighttime=18,
        turnrate=14000, areaofeffect=195, edgeeffectiveness=0.45, avoidfriendly=false,
        explosiongenerator="custom:genericunitexplosion-huge-dirty", soundstart="Rockhvy1",
        customparams={area_onhit_ceg="acid-area-150-repeat",area_onhit_damageceg="acid-damage-gen",
            area_onhit_time=7,area_onhit_range=150,area_onhit_damage=20,area_onhit_resistance="dust"},
        damage={default=610,commanders=200,subs=0},
        turret=true, smoketrail=true, noselfdamage=true, cratermult=0,
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
