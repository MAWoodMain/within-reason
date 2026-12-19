return {
  zzz_dust_angry_mob = {
    objectname="zzz_dust_angry_mob.s3o", script="zzz_dust_angry_mob.lua", buildpic="zzz_dust_angry_mob.png",
    metalcost=270, energycost=2430, buildtime=4320, health=1500,
    canmove=true, canpatrol=true, speed=56, turnrate=1400,
    footprintx=3, footprintz=3, movementclass="BOT3",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 26",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_angry_mob_select.wav"},ok={"sounds/zzz_dust_angry_mob_ok.wav"}},

    weapondefs = {
      main = {
        name="Angry Mob attack", weapontype="Cannon", turret=true,
        range=205, reloadtime=1.45, burst=9, burstrate=0.075,
        areaofeffect=24, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=23, vtol=23, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
