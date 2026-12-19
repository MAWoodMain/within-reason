return {
  zzz_dust_rpg_trooper = {
    objectname="zzz_dust_rpg_trooper.s3o", script="zzz_dust_rpg_trooper.lua", buildpic="zzz_dust_rpg_trooper.png",
    metalcost=95, energycost=855, buildtime=1520, health=280,
    canmove=true, canpatrol=true, speed=52, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 8 0",
    collisionvolumescales="10 16 10",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_rpg_trooper_select.wav"},ok={"sounds/zzz_dust_rpg_trooper_ok.wav"}},

    weapondefs = {
      main = {
        name="RPG Trooper attack", weapontype="MissileLauncher", turret=true,
        range=460, reloadtime=3, burst=1, burstrate=0.075,
        areaofeffect=36, noselfdamage=true, cratermult=0,
        weaponvelocity=460,
        soundstart="rocklit1",
        startvelocity=160, weaponacceleration=140, smoketrail=true, trajectoryheight=0.35, flighttime=6, tracks=true, turnrate=8000,
        damage={default=108, vtol=108, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="NOTSUB"}},
  },
}
