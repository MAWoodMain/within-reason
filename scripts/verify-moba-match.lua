-- Test archive observer only. Play until the Nexus falls, never award a timeout win.
function gadget:GetInfo()
    return {name = "MOBA full match observer", layer = 10000, enabled = true}
end
local limit = 30 * 60 * 90
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(f)
        if f == 1 then Spring.SendCommands("setmaxspeed 200", "setminspeed 200") end
        if f >= limit then Spring.SendCommands("quitforce") end
    end
    function gadget:GameOver() Spring.SendCommands("quitforce") end
    return
end

local players = {}
local function rule(t, key)
    return Spring.GetTeamRulesParam(t, "moba_" .. key) or 0
end
for t = 0, 9 do
    players[t] = { pvp = 0, siege = 0, farm = 0, q = 0, w = 0, r = 0, items = "" }
end
local function log(...)
    Spring.Echo("RIFT5 " .. table.concat({...}, " "))
end
function gadget:UnitDamaged(id, def, team, dmg, para, weapon, projectile, attacker, adef, at)
    local s = players[at]
    if not s or not adef or para or Spring.AreTeamsAllied(at, team) then return end
    if not UnitDefs[adef].customParams.moba_class_commander then return end
    local group = players[team] and "pvp" or (UnitDefs[def].isBuilding and "siege" or "farm")
    s[group] = s[group] + math.min(dmg, 10000)
end
local function report(f)
    for t = 0, 9 do
        local s = players[t]
        log("stats", f, t, rule(t,"class"), rule(t,"com_level"), rule(t,"kills"),rule(t,"deaths"),
            rule(t,"assists"),rule(t,"cs"),math.floor(s.pvp),math.floor(s.siege),math.floor(s.farm),
            s.q,s.w,s.r,math.floor(Spring.GetTeamResources(t,"metal")),s.items)
    end
end
function gadget:UnitDestroyed(id, def, team)
    local name = UnitDefs[def].name
    if name:match("^zzz_moba_turret_") and GG.Moba.gameOver then return end
    if name:match("^zzz_moba_turret_") or name == "zzz_moba_nexus" then
        local side = Spring.GetTeamAllyTeamID(team)
        log("fall", Spring.GetGameFrame(), side, name)
        if name == "zzz_moba_nexus" then
            report(Spring.GetGameFrame())
            log("winner", Spring.GetGameFrame(), 1 - side)
        end
    end
end
function gadget:GameFrame(f)
    if f == 0 or f % 30 ~= 0 then return end
    for t = 0, 9 do
        local s = players[t]
        for _,slot in ipairs({"q","w","r"}) do
            local ready = rule(t,"cd_" .. slot .. "_frame")
            if ready > (s[slot.."cd"] or 0) and ready > f then
                s[slot] = s[slot] + 1
                s[slot.."cd"] = ready
            end
        end
        local items = rule(t,"items")
        if items ~= s.items then
            log("gear", f, t, items)
            s.items = items
        end
    end
    if f == 90 or f % 1800 == 0 then report(f) end
    if f % 9000 == 0 then
        for _,id in ipairs(Spring.GetAllUnits()) do
            local def = UnitDefs[Spring.GetUnitDefID(id)]
            if def.customParams.moba_class_commander or def.customParams.moba_role == "turret" or
                def.name == "zzz_moba_nexus" or def.name == "zzz_moba_inhibitor" then
                local x, _, z = Spring.GetUnitPosition(id)
                log("position", f, Spring.GetUnitTeam(id), def.name, math.floor(x), math.floor(z), math.floor(Spring.GetUnitHealth(id)))
            end
        end
    end
    if f == limit then log("timeout", f) end
end
