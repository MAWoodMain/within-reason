return {
  zzz_dust_toxin_tractor = {
    objectname="zzz_dust_toxin_tractor.s3o", script="zzz_dust_toxin_tractor.lua", buildpic="zzz_dust_toxin_tractor.png",
    metalcost=210, energycost=1890, buildtime=3360, health=1140,
    canmove=true, canpatrol=true, speed=65, turnrate=495,
    footprintx=2, footprintz=2, movementclass="TANK2",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 34",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_toxin_tractor_select.wav"},ok={"sounds/zzz_dust_toxin_tractor_ok.wav"}},

    weapondefs = {
      main = {
        name="Toxin Tractor attack", weapontype="Flame", turret=true,
        range=275, reloadtime=1.6, burst=8, burstrate=0.075,
        areaofeffect=64, noselfdamage=true, cratermult=0,
        weaponvelocity=320,
        soundstart="minigun2",
        colormap="0.4 0.7 0.1 0.7  0.3 0.6 0.1 0.4  0 0 0 0", duration=1,
        damage={default=18, vtol=18, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="SURFACE"}},
  },
}
