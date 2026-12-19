return {
  zzz_dust_scud_launcher = {
    objectname="zzz_dust_scud_launcher.s3o", script="zzz_dust_scud_launcher.lua", buildpic="zzz_dust_scud_launcher.png",
    metalcost=710, energycost=6390, buildtime=11360, health=1020,
    canmove=true, canpatrol=true, speed=45, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 34",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=2, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_scud_launcher_select.wav"},ok={"sounds/zzz_dust_scud_launcher_ok.wav"}},

    weapondefs = {
      main = {
        name="SCUD Launcher attack", weapontype="MissileLauncher", turret=true,
        range=1110, reloadtime=13, burst=1, burstrate=0.075,
        areaofeffect=175, noselfdamage=true, cratermult=0,
        weaponvelocity=460,
        soundstart="rocklit1",
        startvelocity=160, weaponacceleration=140, smoketrail=true, trajectoryheight=0.35, flighttime=6, tracks=true, turnrate=8000,
        damage={default=910, vtol=910, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
