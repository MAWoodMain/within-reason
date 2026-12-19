return {
  zzz_dust_bomb_truck = {
    objectname="zzz_dust_bomb_truck.s3o", script="zzz_dust_bomb_truck.lua", buildpic="zzz_dust_bomb_truck.png",
    metalcost=195, energycost=1755, buildtime=3120, health=730,
    canmove=true, canpatrol=true, speed=92, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 12 0",
    collisionvolumescales="26 24 34",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="largeBuildingExplosionGenericSelfd",
    customparams={techlevel=1, model_author="Dust Column", unitgroup="weapon"},
    sounds={select={"sounds/zzz_dust_bomb_truck_select.wav"},ok={"sounds/zzz_dust_bomb_truck_ok.wav"}},
    canattack=true, kamikaze=true, kamikazedistance=40, kamikazeuseLOS=true, selfdestructcountdown=0,
  },
}
