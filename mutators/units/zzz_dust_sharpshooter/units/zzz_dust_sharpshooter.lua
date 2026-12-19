return {
  zzz_dust_sharpshooter = {
    objectname="zzz_dust_sharpshooter.s3o", script="zzz_dust_sharpshooter.lua", buildpic="zzz_dust_sharpshooter.png",
    metalcost=330, energycost=2970, buildtime=5280, health=285,
    canmove=true, canpatrol=true, speed=48, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 13 0",
    collisionvolumescales="14 26 14",
    sightdistance=520,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_sharpshooter",  dustinfantry=1, techlevel=2, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="Sharpshooter attack", weapontype="Cannon", turret=true,
        range=680, reloadtime=8, burst=1, burstrate=0.075,
        areaofeffect=8, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=440, vtol=440, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    cancloak=true, cloakcost=20, cloakcostmoving=55, mincloakdistance=135,
  },
}
