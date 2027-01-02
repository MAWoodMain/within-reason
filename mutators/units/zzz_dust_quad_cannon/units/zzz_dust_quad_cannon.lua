return {
  zzz_dust_quad_cannon = {
    objectname="zzz_dust_quad_cannon.s3o", script="zzz_dust_quad_cannon.lua", buildpic="zzz_dust_quad_cannon.png",
    metalcost=240, energycost=2160, buildtime=3840, health=1050,
    canmove=true, canpatrol=true, speed=75, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="32 33 41",
    sightdistance=520,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_quad_cannon",  dustinfantry=0, techlevel=1, model_author="Dust Column", unitgroup="weapon"},


    weapondefs = {
      main = {
        name="Quad Cannon attack", weapontype="Cannon", turret=true,
        range=455, reloadtime=1.6, burst=12, burstrate=0.075,
        areaofeffect=16, noselfdamage=true, cratermult=0,
        weaponvelocity=880,
        soundstart="minigun2",
        gravityaffected=true,
        damage={default=12, vtol=32, subs=0},
      },
    },
    weapons={{def="MAIN", onlytargetcategory="NOTSUB"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=630, featuredead="HEAP",
        footprintx=3, footprintz=3, height=20, metal=144,
        object="Units/arm3x3a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=315,
        footprintx=3, footprintz=3, height=4, metal=60,
        object="Units/arm3x3f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
