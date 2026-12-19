return {
  zzz_dust_worker = {
    objectname="zzz_dust_worker.s3o", script="zzz_dust_worker.lua", buildpic="zzz_dust_worker.png",
    metalcost=65, energycost=585, buildtime=1040, health=240,
    canmove=true, canpatrol=true, speed=54, turnrate=1400,
    footprintx=2, footprintz=2, movementclass="BOT2",
    maxacc=0.3, maxdec=0.22, maxslope=30, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 13 0",
    collisionvolumescales="14 26 14",
    sightdistance=370,
    explodeas="smallExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_worker",  techlevel=1, model_author="Dust Column", unitgroup="builder"},


    builder=true, canassist=true, canrepair=true, canreclaim=true,
    workertime=65, builddistance=125, terraformSpeed=300,
    buildoptions={"armmex","armsolar","armwin","armmakr","armlab","armvp","armllt","armrad","armdrag"},
  },
}
