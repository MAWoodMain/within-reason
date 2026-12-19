return {
  zzz_dust_terrorist = {
    objectname="zzz_dust_terrorist.s3o", script="zzz_dust_terrorist.lua", buildpic="zzz_dust_terrorist.png",
    metalcost=55, energycost=495, buildtime=880, health=125,
    canmove=true, canpatrol=true, speed=93, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 8 0",
    collisionvolumescales="10 16 10",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_terrorist_select.wav"},ok={"sounds/zzz_dust_terrorist_ok.wav"}},
    canattack=true, kamikaze=true, kamikazedistance=40, kamikazeuseLOS=true, selfdestructcountdown=0,
  },
}
