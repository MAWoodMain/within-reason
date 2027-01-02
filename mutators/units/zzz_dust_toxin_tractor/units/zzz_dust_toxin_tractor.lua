return {
  zzz_dust_toxin_tractor = {
    objectname="zzz_dust_toxin_tractor.s3o", script="zzz_dust_toxin_tractor.lua", buildpic="zzz_dust_toxin_tractor.png",
    metalcost=235, energycost=2115, buildtime=3760, health=1220,
    canmove=true, canpatrol=true, speed=69, turnrate=495,
    footprintx=3, footprintz=3, movementclass="TANK3",
    maxacc=0.095, maxdec=0.22, maxslope=14, maxwaterdepth=10,
    collisionvolumetype="Box", collisionvolumeoffsets="0 0 0",
    collisionvolumescales="32 33 41",
    sightdistance=370,
    explodeas="mediumExplosionGeneric",
    selfdestructas="mediumExplosionGenericSelfd",
    customparams={dustvoice="zzz_dust_toxin_tractor", areadamageresistance="luaareadamage_dust", dustinfantry=0, techlevel=1, model_author="Dust Column", unitgroup="weapon"},


    weapondefs={
      residue={
        name="Contaminate",weapontype="Cannon",turret=true,range=315,reloadtime=3.6,
        weaponvelocity=420,gravityaffected=true,areaofeffect=80,noselfdamage=true,
        rgbcolor="0.43 0.9 0.01",size=4,cratermult=0,impulsefactor=0,
        explosiongenerator="custom:acid-damage-gen",
        damage={default=31,subs=0},
        customparams={area_onhit_ceg="acid-area-150-repeat",area_onhit_damageceg="acid-damage-gen",
            area_onhit_time=5,area_onhit_range=105,area_onhit_damage=24,area_onhit_resistance="dust"},
      },
      main = {
        name="Toxin Tractor attack", weapontype="Flame", turret=true,
        range=315, reloadtime=1.8, burst=10, burstrate=0.075,
        areaofeffect=64, noselfdamage=true, cratermult=0,
        weaponvelocity=320,
        soundstart="flamhvy1",
        colormap="0.4 0.7 0.1 0.7  0.3 0.6 0.1 0.4  0 0 0 0", duration=1, size=6, sizegrowth=1.1,
        damage={default=14, vtol=14, subs=0},
      },
    },
    weapons={{def="RESIDUE",onlytargetcategory="SURFACE"},{def="MAIN", onlytargetcategory="SURFACE"}},
    corpse="DEAD",
    featuredefs={
      dead={
        blocking=true, category="corpses", damage=732, featuredead="HEAP",
        footprintx=3, footprintz=3, height=20, metal=141,
        object="Units/arm3x3a.s3o", reclaimable=true,
      },
      heap={
        blocking=false, category="heaps", damage=366,
        footprintx=3, footprintz=3, height=4, metal=58,
        object="Units/arm3x3f.s3o", reclaimable=true, resurrectable=0,
      },
    },
  },
}
