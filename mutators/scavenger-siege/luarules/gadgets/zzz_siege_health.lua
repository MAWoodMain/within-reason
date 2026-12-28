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

local hulls, pending, bosses = {}, {}, {}

local function apply(unitID, target)
	local hp, maximum = Spring.GetUnitHealth(unitID)
	if not hp or hp <= 0 or maximum <= 0 or math.abs(maximum - target) < 0.5 then return end
	Spring.SetUnitMaxHealth(unitID, target)
	Spring.SetUnitHealth(unitID, hp * target / maximum)
end

function gadget:UnitCreated(unitID, unitDefID, teamID)
	if teamID ~= scavTeam then return end
	local def = UnitDefs[unitDefID]
	local boss = def.customParams.ispvefinalboss or def.name:match("^scavengerboss")
	local scale = boss and bossScale or armyScale
	if scale == 1 then return end

	local _, maximum = Spring.GetUnitHealth(unitID)
	if not maximum or maximum <= 0 then return end
	local target = math.max(1, math.floor(maximum * scale + 0.5))
	hulls[unitID] = target
	if boss then bosses[unitID] = target else pending[unitID] = target end
	-- Apply immediately so the spawner can set starting damage as a fraction
	-- of the scaled hull. Keep BAR's attribute cache consistent with the engine.
	apply(unitID, target)
	if GG.UnitAttributes then
		GG.UnitAttributes.SetUnitAttribute(unitID, "maxHealth", target, "Scavenger Siege")
	end
end

-- Even XP gains too small to trigger UnitExperience reset the engine hull.
-- Check bosses and recent attackers only, never the entire invasion per frame.
function gadget:UnitDamaged(_, _, _, _, _, _, _, attackerID)
	if hulls[attackerID] and not bosses[attackerID] then pending[attackerID] = hulls[attackerID] end
end

function gadget:GameFrame()
	for id, target in pairs(bosses) do apply(id, target) end
	for id, target in pairs(pending) do
		apply(id, target)
		pending[id] = nil
	end
end

function gadget:UnitDestroyed(unitID)
	hulls[unitID], bosses[unitID], pending[unitID] = nil, nil, nil
end
