function gadget:GetInfo()
	return {
		name = "Glasswake",
		desc = "Co-op swarm survival, forecasts and relief votes",
		author = "Within Reason",
		license = "GNU GPL, v2 or later",
		layer = 100,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then return false end
local options = Spring.GetModOptions()
if tostring(options.gw_enabled) ~= "1" then return false end

local Waves = VFS.Include("luarules/configs/zzz_gw_waves.lua")
local Voting = VFS.Include("luarules/configs/zzz_gw_voting.lua")
local Resonance = VFS.Include("luarules/configs/zzz_gw_resonance.lua")
local report = VFS.Include("luarules/configs/zzz_gw_report.lua")

local PREP = 180 * 30
local INTERVAL = 90 * 30
local VOTE = 30 * 30
local PREPARING, FIGHTING, WON, LOST = 0, 1, 2, 3
local DEFENDERS, SWARM = 0, 1
local total = tonumber(options.gw_waves) or 10
local difficulty = options.gw_difficulty or "surge"
local enemy = tonumber(options.gw_enemy_team)
local defenders = Spring.GetTeamList(DEFENDERS)
local commanders = {}
local wave, kills, nextFrame = 0, 0, PREP
local plan, boss, bossKilled, voting, winner, endFrame
local resigned = false
local public = { public = true }
local function publish(key, value)
	Spring.SetGameRulesParam("gw_" .. key, value, public)
end

-- Forecast the exact plan which will be played, even if defenders move.
local function forecast(frame)
	nextFrame = frame
	plan = frame > 0 and Waves.plan(wave + 1, commanders) or nil
	publish("next", nextFrame)
	for _, key in ipairs({ "x", "z", "skip", "bulwark", "bell", "kite", "crown" }) do
		publish(key, plan and plan[key] or 0)
	end
end

local function publishStatus()
	publish("commanders", #commanders)
	publish("kills", kills)
	publish("alive", Spring.GetTeamUnitCount(enemy))
	if bossKilled then
		publish("boss_hp", 0)
	elseif boss then
		local hp, max = Spring.GetUnitHealth(boss)
		publish("boss_hp", math.max(0, hp or 0))
		if max then publish("boss_max", max) end
	end
end

function gadget:Initialize()
	-- Only the isolated NullAI side may be commandeered by the director.
	local enemies = Spring.GetTeamList(SWARM)
	if #defenders == 0 or #enemies ~= 1 or enemies[1] ~= enemy
		or enemy == Spring.GetGaiaTeamID() or not select(4, Spring.GetTeamInfo(enemy, false)) then
		Spring.Echo("[Glasswake] Invalid swarm or defender teams")
		gadgetHandler:RemoveGadget(self)
		return
	end

	Waves.init(enemy, defenders, difficulty, total)
	Voting.init(defenders)
	publish("enabled", 1)
	publish("state", PREPARING)
	publish("waves", total)
	publish("wave", wave)
	publish("next", nextFrame)
	publish("boss", -1)
	publish("boss_hp", 0)
	publish("boss_max", 0)
	publishStatus()
end

-- BAR's default initial spawn includes a Commander for AI teams.
function gadget:AllowUnitCreation(defID, builderID, team)
	return team ~= enemy or UnitDefs[defID].customParams.glasswake ~= nil
end

function gadget:AllowUnitTransfer(id, defID, from, to)
	return from ~= enemy and to ~= enemy
end

-- Allied gifts and /take preserve the unit ID. Only completed, genuine
-- Commanders count, including replacements from Commander evolution.
function gadget:UnitFinished(id, defID, team)
	if UnitDefs[defID].customParams.iscommander and Spring.GetUnitAllyTeam(id) == DEFENDERS then
		commanders[#commanders + 1] = id
	end
end

function gadget:UnitDestroyed(id, defID, team)
	if endFrame then return end
	if team == enemy then
		if UnitDefs[defID].customParams.glasswake then kills = kills + 1 end
		if id == boss then bossKilled = true end
	elseif UnitDefs[defID].customParams.iscommander then
		for i = 1, #commanders do
			if commanders[i] == id then
				table.remove(commanders, i)
				break
			end
		end
	end
end

function gadget:UnitPreDamaged(id, defID, team, damage, paralyzer, weaponID)
	if id ~= boss then return damage end
	-- A single D-gun projectile can hit on many consecutive frames.
	if paralyzer then return 0, 0 end
	if WeaponDefs[weaponID] and WeaponDefs[weaponID].type == "DGun" then
		return math.min(150, damage), 0
	end
	return math.min(1600, damage), 0
end

function gadget:RecvLuaMsg(msg, playerID)
	if voting then return Voting.receive(msg, playerID) end
	return false
end

-- With stock victory disabled, /resign can leave an army alive. End only
-- when everyone has spectated. A disconnected defender can still rejoin.
function gadget:PlayerChanged(playerID)
	if endFrame or Spring.GetGameFrame() < 1 then return end
	local _, active, spectator = Spring.GetPlayerInfo(playerID, false)
	if not active or not spectator then return end
	for _, id in ipairs(Spring.GetPlayerList()) do
		if not select(3, Spring.GetPlayerInfo(id, false)) then return end
	end
	resigned = true
end

local function launch(frame)
	if voting then
		voting = false
		Voting.close()
	end
	local crown = Waves.spawn(plan)
	if wave + 1 == total then
		if not crown then
			-- A full unit cap must never turn the last wave into a free win.
			nextFrame = frame + 90
			publish("next", nextFrame)
			return
		end
		boss = crown
		Spring.SetUnitAlwaysVisible(boss, true)
		publish("boss", boss)
	end
	wave = wave + 1
	publish("state", FIGHTING)
	publish("wave", wave)
	forecast(wave < total and frame + INTERVAL or 0)
	publishStatus()
	report(frame)
end

local function finish(frame, allyTeam)
	winner = allyTeam
	endFrame = frame + 5 * 30
	if voting then
		voting = false
		Voting.cancel()
	end
	forecast(0)
	publish("pulse", 0)
	publishStatus()
	publish("state", winner == DEFENDERS and WON or LOST)
	report(frame)
end

function gadget:GameFrame(frame)
	if frame < 1 then return end
	if endFrame then
		if frame == endFrame then Spring.GameOver({ winner }) end
		return
	end
	if frame == 1 then
		-- Direct synced spawns can bypass AllowUnitCreation. Sweep only the AI
		-- side, outside UnitCreated and before any scheduled swarm units.
		for _, id in ipairs(Spring.GetTeamUnits(enemy)) do
			Spring.DestroyUnit(id, false, true)
		end
		forecast(PREP)
		publishStatus()
	end

	-- Resolve both deaths on the same tick, giving Commander survival priority.
	if #commanders == 0 or resigned then
		finish(frame, SWARM)
		return
	elseif bossKilled then
		finish(frame, DEFENDERS)
		return
	end

	if frame == nextFrame then
		launch(frame)
	elseif wave > 0 and frame == nextFrame - VOTE then
		voting = true
		Voting.open(nextFrame)
	end
	Waves.update(frame, commanders)
	if boss then Resonance.update(frame, boss, commanders) end
	if frame % 10 == 0 then publishStatus() end
end
