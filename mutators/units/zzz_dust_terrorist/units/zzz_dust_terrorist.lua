return {
  zzz_dust_terrorist = {
    objectname="zzz_dust_terrorist.s3o", script="zzz_dust_terrorist.lua", buildpic="zzz_dust_terrorist.png",
    metalcost=120, energycost=1800, buildtime=2600, health=270,
    canmove=true, canpatrol=true, speed=108, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 13 0",
    collisionvolumescales="14 26 14",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="crawl_blastsml",
    customparams={dustvoice="zzz_dust_terrorist",  dustinfantry=1, techlevel=1, model_author="Dust Column", unitgroup="weapon"},

    canattack=true, kamikaze=true, kamikazedistance=47, kamikazeuseLOS=true, selfdestructcountdown=0,
  },
}
