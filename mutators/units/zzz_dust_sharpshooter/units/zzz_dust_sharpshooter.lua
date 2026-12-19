return {
  zzz_dust_sharpshooter = {
    objectname="zzz_dust_sharpshooter.s3o", script="zzz_dust_sharpshooter.lua", buildpic="zzz_dust_sharpshooter.png",
    metalcost=330, energycost=2970, buildtime=5280, health=260,
    canmove=true, canpatrol=true, speed=48, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 8 0",
    collisionvolumescales="10 16 10",
    sightdistance=520,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=2, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_sharpshooter_select.wav"},ok={"sounds/zzz_dust_sharpshooter_ok.wav"}},

    weapondefs = {
      main = {
        name="Sharpshooter attack", weapontype="Cannon", turret=true,
        range=680, reloadtime=8, burst=1, burstrate=0.075,
        areaofeffect=8, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=420, vtol=420, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
    cancloak=true, cloakcost=20, cloakcostmoving=55, mincloakdistance=135,
  },
}
