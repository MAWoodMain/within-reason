local plans = VFS.Include("gamedata/zzz_union_plans.lua")
local commander = VFS.Include("units/armcom.lua").armcom
local overrides = {
    zzz_union_foreman = {
        objectname = "zzz_union_foreman.s3o",
        buildpic = "zzz_union_foreman.png",
        buildoptions = plans.foreman,
        collisionvolumetype = "Box",
        collisionvolumescales = "30 33 30",
        collisionvolumeoffsets = "0 0 0",
        sightemitheight = 31,
        radaremitheight = 31,
    },
}
for key, value in pairs(overrides.zzz_union_foreman) do
    commander[key] = value
end
commander.usepiececollisionvolumes = nil
commander.sounds.select, commander.sounds.ok = nil, nil
local cp = commander.customparams
cp.wr_faction = "The Union of Independent Appliances"
cp.model_author = "Within Reason"
cp.techlevel = 1
cp.armordef = "commanders"
cp.iscommander = true
cp.normaltex = nil
cp.canwearcosmetics = nil
cp.spawnpad_unit = nil
local arm = VFS.Include("gamedata/zzz_union_weapons.lua")
return { zzz_union_foreman = arm(commander, "foreman") }
