return {
  zzz_dust_scorpion = {
    objectname="zzz_dust_scorpion.s3o", script="zzz_dust_scorpion.lua", buildpic="zzz_dust_scorpion.png",
    metalcost=185, energycost=1665, buildtime=2960, health=1300,
    canmove=true, canpatrol=true, speed=87, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 34",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_scorpion_select.wav"},ok={"sounds/zzz_dust_scorpion_ok.wav"}},

    weapondefs = {
      main = {
        name="Scorpion attack", weapontype="Cannon", turret=true,
        range=355, reloadtime=1.8, burst=1, burstrate=0.075,
        areaofeffect=40, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="cannhvy1",
        gravityaffected=true,
        damage={default=102, vtol=102, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
