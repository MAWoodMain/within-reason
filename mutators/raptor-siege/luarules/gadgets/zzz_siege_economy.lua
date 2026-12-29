function gadget:GetInfo()
	return {
		name = "Hell Raptors - Economy and Support",
		desc = "Raptor health, evolving production and defender support abilities",
		author = "Within Reason",
		layer = 2,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then return false end

local options = Spring.GetModOptions()
local evolving = options.siege_economy == "evolving"
local support = tonumber(options.siege_support) ~= 0
local raptorHP = tonumber(options.siege_hp) or 1
local queenHP = tonumber(options.siege_queen_hp) or 1
local fps = Game.gameSpeed
local raptors
local producers = {}
local charge = {}
local lastAttempt = {}
local bonus = 0

local function setCharge(team, value)
	charge[team] = value
	Spring.SetTeamRulesParam(team, "siege_charge", value, { allied = true })
end

function gadget:Initialize()
	raptors = BAR.Utilities.GetRaptorTeamID()
	-- BAR's no-extractors restriction rejects orders. Also remove the build
	-- commands after the layer 1 gadget has registered the T3 extractor.
	if tonumber(options.siege_conversion_only) == 1 and GG.DynamicBuildOptions and GG.DynamicBuildOptions.Remove then
		for id, def in pairs(UnitDefs) do
			if def.extractsMetal > 0 then GG.DynamicBuildOptions.Remove(id) end
		end
	end
	local gaia = Spring.GetGaiaTeamID()
	for _, team in ipairs(Spring.GetTeamList()) do
		local _, _, dead, ai = Spring.GetTeamInfo(team, false)
		if team ~= raptors and team ~= gaia and not ai and not dead then
			setCharge(team, 0)
		end
	end
	if evolving then
		for id, def in pairs(UnitDefs) do
			if def.extractsMetal > 0 or def.metalMake > 0 or def.energyMake > 0
				or def.energyUpkeep < 0 or def.windGenerator > 0 or def.tidalGenerator > 0
				or def.customParams.energyconv_capacity then
				producers[#producers + 1] = id
			end
		end
	end
	Spring.SetGameRulesParam("siege_bonus", bonus, { public = true })
end

function gadget:UnitCreated(unit, defID, team)
	if team ~= raptors then return end
	local scale = UnitDefs[defID].name:find("^raptor_queen_") and queenHP or raptorHP
	if scale == 1 then return end
	-- Preserve the native queen's initial HP fraction and survive XP recalculations.
	if GG.UnitAttributes and GG.UnitAttributes.SetUnitModifier then
		GG.UnitAttributes.SetUnitModifier(unit, "maxHealth", scale, "siege")
	else
		local hp, maxHP = Spring.GetUnitHealth(unit)
		Spring.SetUnitMaxHealth(unit, maxHP * scale)
		Spring.SetUnitHealth(unit, hp * scale)
	end
end

function gadget:TeamDied(team)
	charge[team] = nil
end

local function payBonus(team)
	-- Sample production directly. Team income can include earlier bonus payments.
	local metal, energy = 0, 0
	for _, unit in ipairs(Spring.GetTeamUnitsByDefs(team, producers)) do
		local m, _, e = Spring.GetUnitResources(unit)
		metal = metal + (m or 0)
		energy = energy + (e or 0)
	end
	Spring.AddTeamResource(team, "metal", metal * bonus / 100)
	Spring.AddTeamResource(team, "energy", energy * bonus / 100)
end

function gadget:GameFrame(frame)
	if frame <= 0 or frame % fps ~= 0 then return end
	if evolving and bonus < 100 and frame % (60 * fps) == 0 then
		bonus = bonus + 5
		Spring.SetGameRulesParam("siege_bonus", bonus, { public = true })
	end
	for team, value in pairs(charge) do
		if bonus > 0 then payBonus(team) end
		if support and value < 100 then setCharge(team, value + 1) end
	end
end

local function repair(team)
	local repaired = false
	for _, unit in ipairs(Spring.GetTeamUnits(team)) do
		local hp, maxHP, _, _, built = Spring.GetUnitHealth(unit)
		if hp and hp > 0 and hp < maxHP and built >= 1 then
			Spring.SetUnitHealth(unit, math.min(maxHP, hp + maxHP * 0.25))
			repaired = true
		end
	end
	return repaired
end

local function supply(team, resource, amount)
	local stored, capacity = Spring.GetTeamResources(team, resource)
	if stored >= capacity then return false end
	Spring.AddTeamResource(team, resource, math.min(amount, capacity - stored))
	return true
end

function gadget:RecvLuaMsg(msg, player)
	if not support or (msg ~= "siege:repair" and msg ~= "siege:supply") then return end
	local _, active, spectator, team = Spring.GetPlayerInfo(player, false)
	if not active or spectator or charge[team] ~= 100 then return end
	-- Bound repeat scans even when a repair finds no damage and costs no charge.
	local frame = Spring.GetGameFrame()
	if frame - (lastAttempt[team] or 0) < fps then return end
	lastAttempt[team] = frame
	if msg == "siege:repair" then
		if not repair(team) then return end
	else
		local metal = supply(team, "metal", 500)
		local energy = supply(team, "energy", 5000)
		if not metal and not energy then return end
	end
	setCharge(team, 0)
end
