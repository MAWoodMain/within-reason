function gadget:GetInfo()
    return {
        name = "Arms Race",
        desc = "Synchronized technology unlocks and permanent commander bonuses",
        layer = 100, enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then return false end

local config = VFS.Include("luarules/configs/zzz_arms_race.lua")
local bonuses = VFS.Include("luarules/configs/zzz_arms_race_bonuses.lua")
local classify = VFS.Include("luarules/configs/zzz_arms_race_units.lua")
local makeEffects = VFS.Include("luarules/utilities/zzz_arms_race_effects.lua")

local era = 1
local requiredEra, choices, locked = {}, {}, {}
local effects = makeEffects(requiredEra, choices)
local public = { public = true }
local allies = { allied = true }

-- BAR's grid menu reads team-wide block reasons instead of command
-- descriptors. Register only buildable products and leave terrain blocks intact.
local gridLocks = {}
local function updateGrid()
    local api = GG.BuildBlocking
    if not api then return end
    local change = era == 1 and api.AddBlockedUnit or api.RemoveBlockedUnit
    for product, unlock in pairs(gridLocks) do
        if era == 1 or unlock == era then
            for team in pairs(choices) do change(product, team, "armsrace") end
        end
    end
end

-- Only restore commands we disabled. Other BAR restrictions still apply.
local function lockBuildMenu(id, defID)
    if era == #config.eras or not UnitDefs[defID].isBuilder then return end
    local commands = {}
    for index, cmd in ipairs(Spring.GetUnitCmdDescs(id)) do
        if not cmd.disabled and (requiredEra[-cmd.id] or 1) > era then
            Spring.EditUnitCmdDesc(id, index, { disabled = true })
            commands[cmd.id] = requiredEra[-cmd.id]
        end
    end
    if next(commands) then locked[id] = commands end
end

local function unlockBuildMenus()
    for id, commands in pairs(locked) do
        for cmd, unlock in pairs(commands) do
            if unlock <= era then
                local index = Spring.FindUnitCmdDesc(id, cmd)
                if index then Spring.EditUnitCmdDesc(id, index, { disabled = false }) end
                commands[cmd] = nil
            end
        end
        if not next(commands) then locked[id] = nil end
    end
end

local function pick(team, stage, index)
    local picks = choices[team]
    if not picks or stage > era or picks[stage] or not bonuses[stage][index] then return end
    picks[stage] = index
    Spring.SetTeamRulesParam(team, "wr_ar_pick_" .. stage, index, allies)
    effects.Apply(team, stage, index)
end

function gadget:RecvLuaMsg(msg, player)
    local stage, index = msg:match("^wr_ar_pick:([2-6]):([1-3])$")
    if not stage then return end
    local _, active, spectator, team = Spring.GetPlayerInfo(player, false)
    if not active or spectator or not choices[team] then return end
    local _, _, dead, ai = Spring.GetTeamInfo(team, false)
    if not dead and not ai then pick(team, tonumber(stage), tonumber(index)) end
end

function gadget:Initialize()
    for defID, ud in pairs(UnitDefs) do requiredEra[defID] = classify(ud) end
    for _, team in ipairs(Spring.GetTeamList()) do
        if team ~= Spring.GetGaiaTeamID() then choices[team] = {} end
    end
    for _, ud in pairs(UnitDefs) do
        for _, product in ipairs(ud.buildOptions) do
            local unlock = requiredEra[product]
            if unlock and unlock > 1 then gridLocks[product] = unlock end
        end
    end
    updateGrid()
    gadgetHandler:RegisterAllowCommand(CMD.BUILD)
    Spring.SetGameRulesParam("wr_ar_era", era, public)
end

-- BAR unwraps CMD.INSERT before calling AllowCommand. Also check creation
-- itself, including construction requested by bots and factory queues.
function gadget:AllowCommand(id, defID, team, cmd)
    return (requiredEra[-cmd] or 1) <= era
end

function gadget:AllowUnitCreation(defID)
    return requiredEra[defID] <= era
end

function gadget:UnitCreated(id, defID, team)
    lockBuildMenu(id, defID)
    effects.UnitCreated(id, defID, team)
end

function gadget:UnitGiven(id, defID, team, oldTeam)
    effects.UnitGiven(id, defID, team, oldTeam)
end

function gadget:UnitDestroyed(id)
    locked[id] = nil
    effects.UnitDestroyed(id)
end

function gadget:GameFrame(frame)
    if era < #config.eras and frame >= era * config.framesPerEra then
        era = era + 1
        Spring.SetGameRulesParam("wr_ar_era", era, public)
        updateGrid()
        unlockBuildMenus()
        for team in pairs(choices) do
            local _, _, dead, ai = Spring.GetTeamInfo(team, false)
            if ai and not dead then
                pick(team, era, 1 + (team + era) % #bonuses[era])
            end
        end
    end
    effects.GameFrame(frame)
end
