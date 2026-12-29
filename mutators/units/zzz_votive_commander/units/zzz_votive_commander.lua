-- Load a fresh copy to keep Armada's commander and construction menu intact.
local plans = VFS.Include("gamedata/zzz_votive_plans.lua")
local commander = VFS.Include("units/armcom.lua").armcom
local defs = {
    zzz_votive_commander = {
        objectname = "zzz_votive_commander.s3o",
        script = "zzz_votive_infantry.lua",
        buildpic = "zzz_votive_commander.png",
        buildoptions = plans.commander,
        collisionvolumetype = "Box",
        collisionvolumescales = "29 33 21",
        collisionvolumeoffsets = "0 0 0",
        sightemitheight = 31,
    },
}
for key, value in pairs(defs.zzz_votive_commander) do
    commander[key] = value
end
-- Keep the unmistakable disintegrator warning and underwater fire cue.
for _, weapon in pairs(commander.weapondefs) do
    if weapon.weapontype == "BeamLaser" and not weapon.waterweapon then
        weapon.soundstart = "zzz_votive_carbine"
    end
end
local cp = commander.customparams
cp.wr_faction = "The Order of the Last Toll"
cp.model_author = "The Order of the Last Toll"
cp.techlevel = 1
cp.armordef = "commanders"
cp.iscommander = true
cp.normaltex = nil
cp.canwearcosmetics = nil
cp.spawnpad_unit = nil
defs.zzz_votive_commander = commander
return defs
