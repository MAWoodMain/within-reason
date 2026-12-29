-- Exercise the actual Quick Start UI at a fixed spawn without readying up.
function widget:GetInfo()
    return { name = "WR Quick Start preview verifier", layer = 100, enabled = true }
end

local choices = {"armcom", "zzz_column_marshal", "zzz_votive_commander", "zzz_pelagic_commander", "zzz_union_foreman", "corcom"}
local factories = {"armlab", "zzz_column_barracks", "zzz_votive_chapel", "zzz_pelagic_yard", "zzz_union_lab", "corlab"}
local team, stage, time, nextCheck, readyFrames = nil, 1, 0, 0, 0
local function update()
    if time > 15 * #choices then error("timed out waiting for pregame UI") end
    if time < nextCheck then return end
    if not team then
        team = Spring.GetMyTeamID()
        Spring.SetCameraTarget(1400, Spring.GetGroundHeight(1400, 1400), 1400, 0.25)
        nextCheck = time + 2
        return
    end
    if not choices[stage] then
        local reports = assert(WG.WR_BugReport, "missing F9 reporter").getRecentErrors()
        for _, line in ipairs(reports) do
            assert(not line:find("zzz_", 1, true), "F9 faction warning " .. line)
        end
        Spring.Echo("WR_FACTIONS F9 notifications " .. #reports)
        Spring.Echo("WR_FACTIONS PASS Quick Start preview")
        Spring.SendCommands("quitforce")
        return
    end
    local commander = UnitDefNames[choices[stage]]
    if Spring.GetTeamRulesParam(team, "startUnit") ~= commander.id then return end
    -- Background windows may only draw once per second. Let the portrait,
    -- grid and world preview repaint before capturing each commander.
    readyFrames = readyFrames + 1
    if readyFrames < 9 then return end
    assert(WG.quickStart, "Quick Start widget missing")
    local queue = assert(WG["pregame-build"]).getBuildQueue()
    local available, ids, manual = {}, {}, false
    for _, id in ipairs(commander.buildOptions) do available[id] = true end
    local grid = assert(WG.gridmenu, "missing pregame grid")
    assert(grid.getActiveBuilder() == commander.id, "stale pregame builder for " .. choices[stage])
    local factoryVisible = false
    for row = 1, 3 do
        for col = 1, 4 do
            local id = grid.getUnitDefIDByRowCol(row, col)
            if id then
                assert(available[id], "stale pregame button " .. UnitDefs[id].name)
                if UnitDefs[id].name == factories[stage] then factoryVisible = true end
            end
        end
    end
    assert(factoryVisible, "missing pregame button " .. factories[stage])
    for _, order in ipairs(queue) do
        ids[#ids+1] = UnitDefs[order[1]].name
        if not order.quickStartGenerated then
            assert(ids[#ids] == factories[stage] and order[2] == 1632 and order[5] == 1,
                "manual factory lost position or type")
            manual = true
        end
        assert(available[order[1]], choices[stage] .. " preview includes " .. UnitDefs[order[1]].name)
    end
    if #ids == 0 then return end
    if stage == 1 then
        queue[#queue + 1] = {UnitDefNames.armlab.id, 1632, Spring.GetGroundHeight(1632,1408), 1408, 1}
        WG["pregame-build"].setBuildQueue(queue)
    else
        assert(manual and #ids > 1, "manual factory or suggestions missing")
    end
    Spring.Echo("WR_FACTIONS preview " .. choices[stage] .. " " .. table.concat(ids, " "))
    Spring.SendCommands("screenshot png")
    stage = stage + 1
    readyFrames = 0
    nextCheck = time + 1.5
    if choices[stage] then
        Spring.SendLuaRulesMsg("changeStartUnit" .. UnitDefNames[choices[stage]].id)
    end
end

function widget:Update(dt)
    -- The first delta may include the entire map load on a cold profile.
    if team then time = time + dt end
    local ok, err = pcall(update)
    if not ok then
        Spring.Echo("WR_FACTIONS FAIL preview " .. stage .. " " .. tostring(err))
        Spring.SendCommands("quitforce")
    end
end
