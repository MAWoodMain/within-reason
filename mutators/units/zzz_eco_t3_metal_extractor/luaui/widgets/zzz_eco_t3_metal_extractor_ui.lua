local widget = widget

function widget:GetInfo()
	return {
		name = "Deep-Core Mantle Extractor UI Sync",
		desc = "Syncs dynamic T3 Metal Extractor build options into BAR's Resource Spot Builder API",
		author = "Within Reason",
		date = "2026.12.19",
		license = "GNU GPL, v2 or later",
		layer = 0, -- after api_resource_spot_builder (-1), before cmd_extractor_snap (1), cmd_area_mex (1), cmd_quick_build_extractor (1000)
		enabled = true,
		hidden = true,
	}
end

local T3_MEX_NAME = "zzz_eco_t3_metal_extractor"

local spFindUnitCmdDesc = Spring.FindUnitCmdDesc
local spGetLocalTeamID = Spring.GetLocalTeamID or Spring.GetMyTeamID
local spGetTeamUnits = Spring.GetTeamUnits
local spGetUnitDefID = Spring.GetUnitDefID
local spGetUnitTeam = Spring.GetUnitTeam

local okDyn, dynamicBuildOptions = pcall(require, "common/dynamicBuildOptions")
if not okDyn or type(dynamicBuildOptions) ~= "table" then
	dynamicBuildOptions = nil
end

local t3MexDefID
local t3MexCmdID
local mexConstructors
local myTeamID
local dynamicEnabledByDef = {}
local fallbackEntries = {}

local function indexOfCmd(buildingList, cmdID)
	if not buildingList then
		return nil
	end
	for i = 1, #buildingList do
		if buildingList[i] == cmdID then
			return i
		end
	end
	return nil
end

local function refreshDynamicChanges()
	dynamicEnabledByDef = {}
	if not dynamicBuildOptions or not dynamicBuildOptions.getChanges then
		return
	end
	local changes = dynamicBuildOptions.getChanges(myTeamID)
	if not changes then
		return
	end
	for builderDefID, options in pairs(changes) do
		if options and options[t3MexDefID] ~= nil then
			dynamicEnabledByDef[builderDefID] = options[t3MexDefID] and true or false
		end
	end
end

local function unitHasT3Mex(unitID, unitDefID)
	if unitID and spFindUnitCmdDesc and spFindUnitCmdDesc(unitID, t3MexCmdID) ~= nil then
		return true
	end
	if unitDefID and dynamicEnabledByDef[unitDefID] ~= nil then
		return dynamicEnabledByDef[unitDefID]
	end
	return false
end

local function syncUnit(unitID, unitDefID)
	if not mexConstructors or not unitID then
		return
	end
	unitDefID = unitDefID or spGetUnitDefID(unitID)
	if not unitDefID then
		return
	end

	local shouldHave = unitHasT3Mex(unitID, unitDefID)
	local entry = mexConstructors[unitID]

	if shouldHave then
		if entry and entry.building then
			if not indexOfCmd(entry.building, t3MexCmdID) then
				local nextIndex = #entry.building + 1
				entry.building[nextIndex] = t3MexCmdID
				entry.buildings = nextIndex
			end
		else
			local fallback = fallbackEntries[unitDefID]
			if not fallback then
				fallback = {
					buildings = 1,
					building = { [1] = t3MexCmdID },
				}
				fallbackEntries[unitDefID] = fallback
			end
			mexConstructors[unitID] = fallback
		end
	else
		if entry and entry.building and indexOfCmd(entry.building, t3MexCmdID) then
			local newBuilding = {}
			local count = 0
			for i = 1, #entry.building do
				local cmd = entry.building[i]
				if cmd ~= t3MexCmdID then
					count = count + 1
					newBuilding[count] = cmd
				end
			end
			if count == 0 then
				mexConstructors[unitID] = nil
			else
				mexConstructors[unitID] = {
					buildings = count,
					building = newBuilding,
				}
			end
		end
	end
end

local function syncTeamUnits(filterDefID)
	if not mexConstructors or not myTeamID then
		return
	end
	local units = spGetTeamUnits(myTeamID)
	if not units then
		return
	end
	for i = 1, #units do
		local unitID = units[i]
		local unitDefID = spGetUnitDefID(unitID)
		if unitDefID and (not filterDefID or unitDefID == filterDefID) then
			syncUnit(unitID, unitDefID)
		end
	end
end

function widget:Initialize()
	local t3MexDef = UnitDefNames and UnitDefNames[T3_MEX_NAME]
	if not t3MexDef or not t3MexDef.id then
		widgetHandler:RemoveWidget()
		return
	end
	if not WG or not WG.resource_spot_builder or not WG.resource_spot_builder.GetMexConstructors then
		widgetHandler:RemoveWidget()
		return
	end

	mexConstructors = WG.resource_spot_builder.GetMexConstructors()
	if not mexConstructors then
		widgetHandler:RemoveWidget()
		return
	end

	t3MexDefID = t3MexDef.id
	t3MexCmdID = -t3MexDefID
	myTeamID = spGetLocalTeamID()

	refreshDynamicChanges()
	syncTeamUnits()
end

function widget:UnitCreated(unitID, unitDefID, unitTeam)
	if unitTeam == myTeamID then
		syncUnit(unitID, unitDefID)
	end
end

function widget:UnitGiven(unitID, unitDefID, newTeam)
	if newTeam == myTeamID then
		syncUnit(unitID, unitDefID)
	end
end

function widget:UnitTaken(unitID, unitDefID, oldTeam, newTeam)
	if newTeam == myTeamID then
		syncUnit(unitID, unitDefID)
	end
end

function widget:BuildOptionsChanged(builderUnitDefID, builtUnitDefID, added, teamID)
	if builtUnitDefID ~= t3MexDefID then
		return
	end
	if teamID ~= nil and teamID ~= myTeamID then
		return
	end
	if builderUnitDefID then
		dynamicEnabledByDef[builderUnitDefID] = added and true or false
	else
		refreshDynamicChanges()
	end
	syncTeamUnits(builderUnitDefID)
end

function widget:SelectionChanged(sel)
	if not sel or not mexConstructors then
		return
	end
	for i = 1, #sel do
		local unitID = sel[i]
		if spGetUnitTeam(unitID) == myTeamID then
			local unitDefID = spGetUnitDefID(unitID)
			if unitDefID then
				syncUnit(unitID, unitDefID)
			end
		end
	end
end

function widget:PlayerChanged()
	local newTeamID = spGetLocalTeamID()
	if newTeamID ~= myTeamID then
		myTeamID = newTeamID
		refreshDynamicChanges()
		syncTeamUnits()
	end
end
