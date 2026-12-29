-- Fresh stock table preserves the commander death rules, capture and manual D-gun.
local plans = VFS.Include("gamedata/zzz_pelagic_plans.lua")
local commander = VFS.Include("units/armcom.lua").armcom
local defs = {
    zzz_pelagic_commander = {
        objectname = "zzz_pelagic_commander.s3o",
        script = "zzz_pelagic.lua",
        buildpic = "zzz_pelagic_commander.png",
        buildoptions = plans.commander,
        collisionvolumetype = "CylY",
        collisionvolumescales = "38 52 36",
        collisionvolumeoffsets = "0 0 0",
        maxwaterdepth = 5000,
        sonardistance = 540,
    },
}
for key, value in pairs(defs.zzz_pelagic_commander) do
    commander[key] = value
end

commander.sounds.select = { "zzz_pelagic_master" }
commander.sounds.ok = { "zzz_pelagic_move" }
commander.sounds.build = "zzz_pelagic_build"
commander.sounds.unitcomplete = "zzz_pelagic_deploy"
for _, weapon in pairs(commander.weapondefs) do
    if weapon.weapontype == "BeamLaser" then
        weapon.soundstart = "zzz_pelagic_beam"
        weapon.rgbcolor = weapon.waterweapon and "0.1 0.55 1" or "0.3 0.92 1"
        weapon.explosiongenerator = "custom:laserhit-small-blue"
    end
end

local cp = commander.customparams
cp.wr_faction = "The Pelagic Assembly"
cp.model_author = cp.wr_faction
cp.techlevel = 1
cp.iscommander = true
cp.armordef = "commanders"
cp.normaltex = nil
cp.canwearcosmetics = nil
cp.spawnpad_unit = nil
defs.zzz_pelagic_commander = commander
return defs
