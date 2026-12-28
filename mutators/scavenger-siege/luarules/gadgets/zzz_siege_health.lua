function gadget:GetInfo()
	return {
		name = "Siege Reinforced Armor",
		desc = "Independent hull strength for the Scavenger army and its final bosses",
		author = "Within Reason",
		layer = 10, -- after stock PvE boss map scaling and Unit Attributes
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then return false end

local options = Spring.GetModOptions()
if tostring(options.scav_siege) ~= "1" then return false end

local scavTeam = BAR.Utilities.GetScavTeamID()
local armyScale = tonumber(options.siege_hp) or 1
local bossScale = tonumber(options.siege_boss_hp) or 1
if not scavTeam or (armyScale == 1 and bossScale == 1) then return false end

function gadget:UnitCreated(unitID, unitDefID, teamID)
	if teamID ~= scavTeam then return end
	local def = UnitDefs[unitDefID]
	local boss = def.customParams.ispvefinalboss or def.name:match("^scavengerboss")
	local scale = boss and bossScale or armyScale
	if scale == 1 then return end

	local health, maximum = Spring.GetUnitHealth(unitID)
	if not health or not maximum or maximum <= 0 then return end
	local target = math.max(1, math.floor(maximum * scale + 0.5))
	-- Apply immediately so the spawner can set starting damage as a fraction
	-- of the scaled hull. BAR's attribute API keeps XP changes from undoing it.
	Spring.SetUnitMaxHealth(unitID, target)
	Spring.SetUnitHealth(unitID, health * target / maximum)
	if GG.UnitAttributes then
		GG.UnitAttributes.SetUnitAttribute(unitID, "maxHealth", target, "Scavenger Siege")
	end
end
