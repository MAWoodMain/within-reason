-- Only load in the isolated Full Metal Plate test observer, as a zipped LuaUI widget.
function widget:GetInfo()
    return {name = "WR grid verifier", layer = 100, enabled = true}
end

local stage, ready, ticks, done = 1, 0, 0, false
local team, selected, placed
local function step(nextStage, delay)
    stage, ready, ticks = nextStage, Spring.GetGameFrame() + delay, 0
end

local function selectComplete(name)
    local def = UnitDefNames[name].id
    for _, id in ipairs(Spring.GetTeamUnitsByDefs(team, def)) do
        if not Spring.GetUnitIsBeingBuilt(id) then
            selected = id
            Spring.SelectUnitArray({id})
            local x, y, z = Spring.GetUnitPosition(id)
            local camera = Spring.GetCameraState()
            camera.mode, camera.name = 2, "spring"
            camera.px, camera.py, camera.pz = x, y + 9, z
            camera.dist, camera.rx, camera.ry = stage == 1 and 195 or 380, 2.35, 0.42
            Spring.SetCameraState(camera, 0.2)
            step(stage + 1, stage == 1 and 210 or 30)
            return
        end
    end
end

local function checkGrid(expected)
    local grid = assert(WG.gridmenu, "grid menu missing")
    assert(WG.buildmenu.getIsShowing(), "grid hidden")
    assert(Spring.GetSelectedUnits()[1] == selected, "unit selection changed")
    assert(grid.getActiveBuilder() == Spring.GetUnitDefID(selected), "wrong builder menu")
    local cells, found = {}, {}
    for row = 1, 3 do
        for col = 1, 4 do
            local def = grid.getUnitDefIDByRowCol(row, col)
            local name = def and UnitDefs[def].name or "-"
            cells[#cells + 1] = name
            found[name] = def
        end
    end
    Spring.Echo("WR_FACTIONS cells " .. stage .. " " .. table.concat(cells, " "))
    for _, name in ipairs(expected) do
        assert(found[name], "missing grid cell " .. name)
        assert(Spring.GetCmdDescIndex(-found[name]), "missing command " .. name)
    end
    return found[expected[1]]
end

local opening = {"zzz_column_barracks", "zzz_column_motor_pool", "zzz_column_airstrip",
                 "zzz_column_base_mex", "zzz_column_base_solar"}
local function update()
    local frame = Spring.GetGameFrame()
    if frame > 2400 then error("timed out") end
    ticks = ticks + 1
    if frame < math.max(ready, 60) or ticks < 4 then return end
    if stage == 1 then
        team = Spring.GetMyTeamID()
        selectComplete("zzz_column_marshal")
    elseif stage == 2 then
        local def = checkGrid(opening)
        Spring.SendCommands("screenshot png")
        local x, _, z = Spring.GetUnitPosition(selected)
        local pos = {x + 128, Spring.GetGroundHeight(x + 128, z), z, 0}
        assert(Spring.TestBuildOrder(def, unpack(pos)) > 0, "barracks placement blocked")
        Spring.GiveOrder(-def, pos, {})
        step(3, 15)
    elseif stage == 3 then
        selectComplete("zzz_column_barracks")
    elseif stage == 4 then
        Spring.SendCommands("screenshot png")
        local def = checkGrid({"zzz_column_worker", "zzz_dust_rebel", "zzz_dust_rpg_trooper"})
        Spring.GiveOrder(-def, {}, {})
        step(5, 15)
    elseif stage == 5 then
        selectComplete("zzz_column_worker")
    elseif stage == 6 then
        checkGrid(opening)
        Spring.SendCommands("screenshot png")
        step(7, 30)
    elseif stage == 7 then
        WG.gridmenu.setCurrentCategory(BAR.I18N("ui.buildMenu.category_production"))
        step(8, 30)
    elseif stage == 8 then
        placed = checkGrid({"zzz_column_motor_pool", "zzz_column_barracks", "zzz_column_airstrip",
                            "zzz_column_arsenal", "zzz_column_aerodrome"})
        Spring.SendCommands("screenshot png")
        step(9, 30)
    elseif stage == 9 then
        local x, _, z = Spring.GetUnitPosition(selected)
        for _, dx in ipairs({160, -160, 240, -240}) do
            local pos = {x + dx, Spring.GetGroundHeight(x + dx, z), z, 0}
            if Spring.TestBuildOrder(placed, unpack(pos)) > 0 then
                Spring.GiveOrder(-placed, pos, {})
                step(10, 15)
                return
            end
        end
        error("motor pool placement blocked")
    elseif stage == 10 then
        for _, id in ipairs(Spring.GetTeamUnitsByDefs(team, placed)) do
            if (select(5, Spring.GetUnitHealth(id)) or 0) > 0 then
                local reports = assert(WG.WR_BugReport, "missing F9 reporter").getRecentErrors()
                for _, msg in ipairs(reports) do
                    assert(not msg:find("zzz_dust_", 1, true) and not msg:find("zzz_column_", 1, true),
                        "Dust Column reported an error: " .. msg)
                end
                Spring.Echo("WR_FACTIONS F9 notifications " .. #reports)
                Spring.Echo("WR_FACTIONS PASS")
                done = true
                Spring.SendCommands("quitforce")
                return
            end
        end
    end
end

function widget:Update()
    if done then return end
    local ok, err = pcall(update)
    if not ok then
        done = true
        Spring.Echo("WR_FACTIONS FAIL stage " .. stage .. " " .. tostring(err))
        Spring.SendCommands("quitforce")
    end
end
