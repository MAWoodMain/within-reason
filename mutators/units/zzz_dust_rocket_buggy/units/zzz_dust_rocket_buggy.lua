return {
  zzz_dust_rocket_buggy = {
    objectname="zzz_dust_rocket_buggy.s3o", script="zzz_dust_rocket_buggy.lua", buildpic="zzz_dust_rocket_buggy.png",
    metalcost=315, energycost=2835, buildtime=5040, health=520,
    canmove=true, canpatrol=true, speed=119, turnrate=495,
    footprintx=2, footprintz=2, movementclass="TANK2",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 34",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=2, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_rocket_buggy_select.wav"},ok={"sounds/zzz_dust_rocket_buggy_ok.wav"}},

    weapondefs = {
      main = {
        name="Rocket Buggy attack", weapontype="MissileLauncher", turret=true,
        range=775, reloadtime=6, burst=6, burstrate=0.075,
        areaofeffect=40, noselfdamage=true, cratermult=0,
        weaponvelocity=460,
        soundstart="rocklit1",
        startvelocity=160, weaponacceleration=140, smoketrail=true, trajectoryheight=0.35, flighttime=6, tracks=true, turnrate=8000,
        damage={default=55, vtol=55, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
