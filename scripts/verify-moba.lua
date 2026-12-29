-- Extra observer archive, never part of the shipped MOBA pack.
function gadget:GetInfo()
    return { name = "MOBA champion observer", layer = 10000, enabled = true }
end

local class = Spring.GetModOptions().wr_champion
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setmaxspeed 15", "setminspeed 15") end
        if frame == 10 then Spring.SendLuaRulesMsg("moba_pick_class:" .. class) end
        if frame == 50 then Spring.SendLuaRulesMsg("moba_cast_q") end
        if frame == 110 then Spring.SendLuaRulesMsg("moba_cast_w") end
        if frame == 735 then Spring.SendLuaRulesMsg("moba_shop_buy:mana_reactor") end
        if frame == 780 then Spring.SendLuaRulesMsg("moba_shop_sell:1") end
        if frame == 840 then Spring.SendCommands("quitforce") end
    end
    return
end

local function rule(name)
    return Spring.GetTeamRulesParam(0, "moba_" .. name)
end

local function commander(level)
    local name = "zzz_moba_com_" .. class .. (level > 1 and "lvl" .. level or "")
    assert(rule("class") == class and rule("com_level") == level, "wrong class or level: " .. name)
    local units = Spring.GetTeamUnitsByDefs(0, UnitDefNames[name].id)
    assert(#units == 1, "expected one " .. name)
    local id = units[1]
    local hp, max = Spring.GetUnitHealth(id)
    assert(hp > 0 and hp <= max + 1, name .. " health " .. hp .. "/" .. max)
    return id
end

local function fireR(unit)
    local x, _, z = Spring.GetUnitPosition(unit)
    x = x + 180
    Spring.AddTeamResource(0, "energy", 1000)
    Spring.GiveOrderToUnit(unit, CMD.MANUALFIRE or CMD.DGUN, {x, Spring.GetGroundHeight(x,z), z}, 0)
end

-- Keep this duel away from fountain healing and the two bases' laser range.
local x, z = Game.mapSizeX / 2, Game.mapSizeZ / 2
local dummy, beforeQ, beforeW, speed, reload, hp, ready
local function speedOf(unit)
    return Spring.GetUnitMoveTypeData(unit).maxSpeed
end
local function reloadOf(unit)
    return Spring.GetUnitWeaponState(unit, 1, "reloadTime")
end

-- A stray turret shot from mid must not conceal a successful heal.
function gadget:UnitPreDamaged(unit, _, team, damage)
    if team == 0 and Spring.GetGameFrame() < 150 then return 0, 0 end
    return damage, 1
end

local stats = VFS.Include("luarules/configs/moba_champions_and_items.lua").classes[class].stats
local function checkStats(unit)
    local def = UnitDefs[Spring.GetUnitDefID(unit)]
    local weapon = WeaponDefs[def.weapons[1].weaponDef]
    local base = weapon.range
    local range = Spring.GetUnitWeaponState(unit, 1, "range")
    local _, max = Spring.GetUnitHealth(unit)
    Spring.Echo("MOBA_CHECK " .. class .. " range=" .. tostring(range) .. " base=" .. base .. " maxHP=" .. max)
    assert(math.abs(max - def.health * (stats.healthMult or 1)) < 1, "wrong max HP")
    -- LaserCannons can only travel a whole number of simulation frames.
    local expected = base * (stats.rangeMult or 1)
    if weapon.type == "LaserCannon" then
        local step = weapon.projectilespeed
        expected = math.floor(expected / step) * step
    end
    assert(math.abs(range - expected) < 1, "wrong range, expected " .. expected)
end

local wards = {}
local limit = class == "support" and 4 or 3
local function spawnWard(i, unfinished)
    local wx = x - 500 - 80 * i
    return assert(Spring.CreateUnit("zzz_moba_ward", wx, Spring.GetGroundHeight(wx, z), z, 0, 0, unfinished))
end

function gadget:GameFrame(frame)
    if frame == 40 then
        local unit = commander(1)
        Spring.GiveOrderToUnit(unit, CMD.FIRE_STATE, {0}, 0)
        Spring.SetUnitPosition(unit, x, z)
        Spring.SetUnitDirection(unit, 1, 0, 0)
        local tx = x + (class == "tempest" and 320 or 150)
        dummy = assert(Spring.CreateUnit("armbull", tx, Spring.GetGroundHeight(tx, z), z, 0, 1))
        Spring.GiveOrderToUnit(dummy, CMD.FIRE_STATE, {0}, 0)
        Spring.SetUnitWeaponState(dummy, 1, "reloadFrame", 1000)
        Spring.SetUnitHealth(dummy, Spring.GetUnitHealth(dummy) / 2)
        beforeQ = Spring.GetUnitHealth(dummy)
        Spring.SetUnitHealth(unit, Spring.GetUnitHealth(unit) / 2)
        hp, speed, reload = Spring.GetUnitHealth(unit), speedOf(unit), reloadOf(unit)
        fireR(unit)
        checkStats(unit)
    elseif frame == 100 then
        local unit = commander(1)
        assert(rule("cd_q_frame") > frame, "Q did not cast")
        assert(rule("cd_r_frame") == 0, "R was available before level 4")
        beforeW = Spring.GetUnitHealth(dummy)
        if class == "marshal" or class == "marksman" then
            assert(reloadOf(unit) < reload, "Q did not shorten reload")
        elseif class == "support" then
            assert(Spring.GetUnitHealth(unit) > hp + 300, "Q did not heal")
        else
            assert(beforeW < beforeQ - 200, "Q did not damage target")
        end
        hp = Spring.GetUnitHealth(unit)
    elseif frame == 145 then
        local unit = commander(1)
        assert(rule("cd_w_frame") > frame, "W did not cast: " .. tostring(rule("cast_feedback")))
        checkStats(unit)
        if class == "mage" or class == "tempest" then
            local ux, _, uz = Spring.GetUnitPosition(unit)
            local distance = math.sqrt((ux - x)^2 + (uz - z)^2)
            local expected = class == "mage" and 260 or 195
            assert(math.abs(distance - expected) < 12, "incorrect W blink distance: " .. distance)
        elseif class == "marshal" then
            assert(Spring.GetUnitHealth(unit) > hp + 50, "W did not heal")
        else
            assert(speedOf(unit) > speed, "W did not increase speed")
        end
        if class == "tempest" or class == "marshal" then
            assert(Spring.GetUnitHealth(dummy) < beforeW - 100, "W did not damage target")
        end
    elseif frame >= 150 and frame <= 220 and frame % 10 == 0 then
        local level = (frame - 140) / 10
        commander(level)
        assert(GG.Moba.GrantTeamXP(0, rule("com_xp_next"), "test"))
    elseif frame == 240 then
        local unit = commander(9)
        Spring.GiveOrderToUnit(unit, CMD.FIRE_STATE, {2}, 0)
        Spring.GiveOrderToUnit(unit, CMD.ATTACK, {dummy}, 0)
    elseif frame == 270 then
        fireR(commander(9))
    elseif frame == 375 then
        ready = rule("cd_r_frame")
        assert(ready > frame, "R did not fire")
        assert(GG.Moba.GrantTeamXP(0, rule("com_xp_next"), "test"))
    elseif frame == 395 then
        local unit = commander(10)
        assert(rule("cd_r_frame") == ready, "R cooldown changed at level 10 " .. ready .. " -> " .. rule("cd_r_frame"))
        Spring.DestroyUnit(unit, false, true)
    elseif frame == 410 then
        for i = 1, limit do wards[i] = spawnWard(i, false) end
        wards[limit + 1] = spawnWard(limit + 1, true)
        local _, _, _, _, progress = Spring.GetUnitHealth(wards[limit + 1])
        assert(progress and progress < 1, "expected unfinished ward")
        assert(Spring.GetUnitHealth(wards[1]), "construction displaced oldest ward")
        Spring.DestroyUnit(wards[limit + 1], false, true)
        assert(rule("respawn_frame") > frame, "respawn not scheduled")
        assert(rule("cd_r_frame") == ready, "R cooldown lost on death")
    elseif frame == 430 then
        assert(Spring.GetUnitIsCloaked(wards[1]), "cancelled ward displaced oldest ward")
        wards[limit + 1] = spawnWard(limit + 1, false)
    elseif frame == 460 then
        assert(not Spring.GetUnitHealth(wards[1]), "oldest ward retained above cap")
        for i = 2, limit + 1 do
            assert(Spring.GetUnitIsCloaked(wards[i]), "ward not cloaked")
        end
    elseif frame == 730 then
        local unit = commander(10)
        assert(rule("respawn_frame") == 0, "respawn not cleared")
        assert(rule("cd_r_frame") == ready, "R cooldown changed after respawn " .. ready .. " -> " .. rule("cd_r_frame"))
        assert(Spring.GetUnitWeaponState(unit, 2, "reloadFrame") == ready, "R reload lost on respawn")
        Spring.AddTeamResource(0, "metal", 2500)
        reload = Spring.GetUnitWeaponState(unit, 2, "reloadTime")
    elseif frame == 770 then
        local unit = commander(10)
        assert(rule("items") == "mana_reactor", "reactor purchase failed")
        local reduced = Spring.GetUnitWeaponState(unit, 2, "reloadTime")
        assert(math.abs(reduced - reload * 0.82) < 0.04, "R did not receive ability haste")
    elseif frame == 820 then
        local unit = commander(10)
        assert(rule("items") == "", "reactor sale failed")
        assert(Spring.GetUnitWeaponState(unit, 2, "reloadTime") == reload, "R haste persisted after sale")
        Spring.Echo("MOBA_CHECK PASS " .. class .. " levels=1-10 Q W E R respawn shop")
    end
end
