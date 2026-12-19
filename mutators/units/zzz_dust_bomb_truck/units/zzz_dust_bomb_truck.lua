return {
  zzz_dust_bomb_truck = {
    objectname="zzz_dust_bomb_truck.s3o", script="zzz_dust_bomb_truck.lua", buildpic="zzz_dust_bomb_truck.png",
    metalcost=195, energycost=1755, buildtime=3120, health=730,
    canmove=true, canpatrol=true, speed=92, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 16 0",
    collisionvolumescales="32 33 41",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="largeBuildingExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_bomb_truck",  techlevel=1, model_author="Dust Column", unitgroup="weapon"},

    canattack=true, kamikaze=true, kamikazedistance=47, kamikazeuseLOS=true, selfdestructcountdown=0,
  },
}
