return {
  zzz_dust_rebel = {
    objectname="zzz_dust_rebel.s3o", script="zzz_dust_rebel.lua", buildpic="zzz_dust_rebel.png",
    metalcost=45, energycost=405, buildtime=720, health=195,
    canmove=true, canpatrol=true, speed=70, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 8 0",
    collisionvolumescales="10 16 10",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_rebel_select.wav"},ok={"sounds/zzz_dust_rebel_ok.wav"}},

    weapondefs = {
      main = {
        name="Rebel attack", weapontype="Cannon", turret=true,
        range=260, reloadtime=1, burst=4, burstrate=0.075,
        areaofeffect=8, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=10, vtol=10, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
