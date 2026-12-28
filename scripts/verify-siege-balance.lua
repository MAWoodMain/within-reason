function gadget:GetInfo()
    return { name = "Siege balance observer", layer = 10000, enabled = true }
end

local minute = 60 * Game.gameSpeed
local cutoff = 120 * minute
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setmaxspeed 200", "setminspeed 200") end
        if frame == cutoff then Spring.SendCommands("quitforce") end
    end
    function gadget:GameOver()
        Spring.SendCommands("quitforce")
    end
    return
end

local defend = VFS.Include("luarules/configs/siege-defenders.lua")
local strategy = VFS.Include("luarules/configs/siege-strategy.lua")
local get = Spring.GetGameRulesParam
local raptors
local spawned, lost, queens, firstQueen = 0, 0, 0, -1
local bonusKills = 0
local builders = {}

function gadget:Initialize()
    raptors = BAR.Utilities.GetRaptorTeamID()
    assert(raptors and Spring.GetTeamLuaAI(raptors) == "RaptorsAI", "Missing RaptorsAI")
    for team = 0, raptors - 1 do builders[team] = true end
end

function gadget:UnitCreated(unit, def, team)
    if team ~= raptors then return end
    spawned = spawned + 1
    if UnitDefs[def].name:find("^raptor_queen_") then
        queens = queens + 1
        if firstQueen == -1 then firstQueen = math.floor(Spring.GetGameSeconds()) end
    end
end

function gadget:UnitDestroyed(unit, def, team, attacker, attackerDef, attackerTeam)
    if team >= raptors then return end
    lost = lost + 1
    -- Count attributed kills only. Chain explosions and uncredited deaths stay in lost.
    if attackerTeam == raptors and attacker and Spring.GetUnitRulesParam(attacker, "siege_wave") then
        bonusKills = bonusKills + 1
    end
end

function gadget:TeamDied(team)
    builders[team] = nil
    Spring.Echo(("WR_BALANCE team=%d died=%ds"):format(team, Spring.GetGameSeconds()))
end

local function sample(label, frame)
    local teams = {}
    for team = 0, raptors - 1 do
        local metal, _, _, mps = Spring.GetTeamResources(team, "metal")
        local energy, _, _, eps = Spring.GetTeamResources(team, "energy")
        teams[#teams+1] = ("t%d[units=%d m=%d e=%d mps=%.1f eps=%.1f]"):format(
            team, Spring.GetTeamUnitCount(team), metal, energy, mps, eps)
    end
    Spring.Echo(("WR_BALANCE %s sec=%d waves=%d anger=%.1f bonus=%d raptors=%d spawned=%d hives=%d "
        .. "queens=%d killed=%d firstQueen=%d lost=%d bonusKills=%d %s"):format(
        label, frame / Game.gameSpeed, get("siege_wave_count"), get("siege_anger"), get("siege_bonus"),
        Spring.GetTeamUnitCount(raptors), spawned, #Spring.GetTeamUnitsByDefs(raptors, UnitDefNames.raptor_hive.id),
        queens, get("siege_queens_killed"), firstQueen, lost, bonusKills, table.concat(teams, " ")))
end

function gadget:GameFrame(frame)
    if frame == 0 then
        for team = 0, raptors - 1 do
            local _, _, dead, ai = Spring.GetTeamInfo(team, false)
            assert(not ai and not dead and Spring.GetTeamUnitCount(team) > 0, "Invalid defender team")
        end
        Spring.Echo(("WR_BALANCE preset=%s teams=%d grace=%ds strategy=%s"):format(
            Spring.GetModOptions().siege_preset, raptors, get("raptorGracePeriod"), strategy))
        -- Read post-processed armor from this exact BAR build. A default armor class
        -- reduces Armada flak damage to 1 and can skew every run after Air Raid.
        local flak = WeaponDefs[UnitDefNames.armflak.weapons[1].weaponDef]
        for _, name in ipairs({"raptor_air_gunship_basic_t2_v1", "raptor_air_bomber_acid_t2_v1"}) do
            local armor = UnitDefNames[name].armorType
            Spring.Echo(("WR_BALANCE AIR %s armor=%d flak=%g"):format(name, armor, flak.damages[armor]))
        end
    end
    for team = 0, raptors - 1 do
        if builders[team] then defend(frame, team, strategy == "advanced") end
    end
    if frame % minute == 0 then sample("sample", frame) end
end

function gadget:GameOver(winners)
    local result = "DRAW"
    if #winners == 1 then result = winners[1] == 0 and "WIN" or "LOSS" end
    sample(result, Spring.GetGameFrame())
end
