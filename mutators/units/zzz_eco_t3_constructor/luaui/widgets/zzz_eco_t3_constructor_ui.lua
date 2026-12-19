local widget = widget

function widget:GetInfo()
	return {
		name = "Apex Construction Mech Resource Spot UI Sync",
		desc = "Syncs dynamic mex and geo build options on zzz_eco_t3_constructor into BAR's Resource Spot Builder API",
		author = "Within Reason",
		date = "2026.12.19",
		license = "GNU GPL, v2 or later",
		layer = 0, -- after api_resource_spot_builder (-1), before cmd_extractor_snap (1), cmd_area_mex (1), cmd_quick_build_extractor (1000)
		enabled = true,
		hidden = true,
	}
end

local T3_CON_NAME = "zzz_eco_t3_constructor"

local spFindUnitCmdDesc = Spring.FindUnitCmdDesc
local spGetLocalTeamID = Spring.GetLocalTeamID or Spring.GetMyTeamID
local spGetTeamUnits = Spring.GetTeamUnits
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitTeam = Spring.GetUnitTeam

local okDyn, dynamicBuildOptions = pcall(require, "common/dynamicBuildOptions")
if not okDyn or type(dynamicBuildOptions) ~= "table" then
	dynamicBuildOptions = nil
end

local t3ConDefID
local myTeamID
local mexConstructors
local geoConstructors
local mexBuildings
local geoBuildings

local function buildSortedList(unitID, buildingMap, dynamicOpts)
	local defs = {}
	local seen = {}
	for defID in pairs(buildingMap) do
		local enabled = false
		if unitID and spFindUnitCmdDesc and spFindUnitCmdDesc(unitID, -defID) ~= nil then
			enabled = true
		elseif dynamicOpts and dynamicOpts[defID] == true then
			enabled = true
		end
		if enabled and not seen[defID] then
			seen[defID] = true
			defs[#defs + 1] = defID
		end
	end
	if #defs == 0 then
		return nil
	end
	table.sort(defs, function(a, b)
		local sa = buildingMap[a] or 0
		local sb = buildingMap[b] or 0
		if sa ~= sb then
			return sa > sb
		end
		return a < b
	end)
	local cmds = {}
	for i = 1, #defs do
		cmds[i] = -defs[i]
	end
	return {
		buildings = #cmds,
		building = cmds,
	}
end

local function getDynamicOptsForT3Con()
	if not dynamicBuildOptions or not dynamicBuildOptions.getChanges then
		return nil
	end
	local changes = dynamicBuildOptions.getChanges(myTeamID)
	return changes and changes[t3ConDefID] or nil
end

local function syncUnit(unitID, unitDefID, dynamicOpts)
	if not unitID then
		return
	end
	unitDefID = unitDefID or spGetUnitDefID(unitID)
	if unitDefID ~= t3ConDefID then
		return
	end
	dynamicOpts = dynamicOpts or getDynamicOptsForT3Con()
	if mexConstructors and mexBuildings then
		mexConstructors[unitID] = buildSortedList(unitID, mexBuildings, dynamicOpts)
	end
	if geoConstructors and geoBuildings then
		geoConstructors[unitID] = buildSortedList(unitID, geoBuildings, dynamicOpts)
	end
end

local function syncTeamUnits()
	if not myTeamID or not t3ConDefID then
		return
	end
	local units = spGetTeamUnits(myTeamID)
	if not units then
		return
	end
	local dynamicOpts = getDynamicOptsForT3Con()
	for i = 1, #units do
		local uid = units[i]
		if spGetUnitDefID(uid) == t3ConDefID then
			syncUnit(uid, t3ConDefID, dynamicOpts)
		end
	end
end

function widget:Initialize()
	local def = UnitDefNames and UnitDefNames[T3_CON_NAME]
	if not def or not def.id then
		widgetHandler:RemoveWidget()
		return
	end
	if not WG or not WG.resource_spot_builder then
		widgetHandler:RemoveWidget()
		return
	end
	local sb = WG.resource_spot_builder
	if not sb.GetMexConstructors or not sb.GetMexBuildings then
		widgetHandler:RemoveWidget()
		return
	end

	t3ConDefID = def.id
	myTeamID = spGetLocalTeamID()
	mexConstructors = sb.GetMexConstructors()
	mexBuildings = sb.GetMexBuildings()
	geoConstructors = sb.GetGeoConstructors and sb.GetGeoConstructors() or nil
	geoBuildings = sb.GetGeoBuildings and sb.GetGeoBuildings() or nil

	syncTeamUnits()
end

function widget:UnitCreated(unitID, unitDefID, unitTeam)
	if unitTeam == myTeamID and unitDefID == t3ConDefID then
		syncUnit(unitID, unitDefID)
	end
end

function widget:UnitGiven(unitID, unitDefID, newTeam)
	if newTeam == myTeamID and unitDefID == t3ConDefID then
		syncUnit(unitID, unitDefID)
	end
end

function widget:UnitTaken(unitID, unitDefID, oldTeam, newTeam)
	if newTeam == myTeamID and unitDefID == t3ConDefID then
		syncUnit(unitID, unitDefID)
	end
end

function widget:BuildOptionsChanged(builderUnitDefID, builtUnitDefID, added, teamID)
	if builderUnitDefID and builderUnitDefID ~= t3ConDefID then
		return
	end
	if teamID ~= nil and teamID ~= myTeamID then
		return
	end
	syncTeamUnits()
end

function widget:SelectionChanged(sel)
	if not sel then
		return
	end
	local dynamicOpts
	for i = 1, #sel do
		local uid = sel[i]
		if spGetUnitTeam(uid) == myTeamID and spGetUnitDefID(uid) == t3ConDefID then
			dynamicOpts = dynamicOpts or getDynamicOptsForT3Con()
			syncUnit(uid, t3ConDefID, dynamicOpts)
		end
	end
end

function widget:PlayerChanged()
	local newTeamID = spGetLocalTeamID()
	if newTeamID ~= myTeamID then
		myTeamID = newTeamID
		syncTeamUnits()
	end
end
