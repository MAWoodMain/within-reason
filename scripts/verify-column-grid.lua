-- Only load in the isolated Full Metal Plate test observer, as a zipped LuaUI widget.
function widget:GetInfo()
    return {name = "WR grid verifier", layer = 100, enabled = true}
end

-- Both amphibious yards and airfields use the same Tender. Exercise that
-- builder via the yard, including its advanced production menu.
local plan = pelagic and {
    commander = "zzz_pelagic_commander",
    opening = {"zzz_pelagic_yard", "zzz_pelagic_air", "zzz_pelagic_mex", "zzz_pelagic_solar"},
    units = {"zzz_pelagic_tender", "zzz_pelagic_sandcrab", "zzz_pelagic_mudskipper"},
    production = {"zzz_pelagic_air", "zzz_pelagic_yard", "zzz_pelagic_advanced", "zzz_pelagic_air2"},
    economy = {"zzz_pelagic_mex", "zzz_pelagic_converter", "zzz_pelagic_storage", "zzz_pelagic_wind", "zzz_pelagic_solar"},
} or union and {
    commander = "zzz_union_foreman",
    opening = {"zzz_union_vp", "zzz_union_lab", "zzz_union_ap", "zzz_union_mex", "zzz_union_solar"},
    units = {"zzz_union_cv", "zzz_union_toaster", "zzz_union_spin"},
    production = {"zzz_union_lab", "zzz_union_vp", "zzz_union_ap", "zzz_union_avp"},
    economy = {"zzz_union_mex", "zzz_union_makr", "zzz_union_mstor", "zzz_union_win", "zzz_union_solar"},
} or {
    commander = "zzz_column_marshal",
    opening = {"zzz_column_barracks", "zzz_column_motor_pool", "zzz_column_airstrip",
               "zzz_column_base_mex", "zzz_column_base_solar"},
    units = {"zzz_column_worker", "zzz_dust_rebel", "zzz_dust_rpg_trooper"},
    production = {"zzz_column_motor_pool", "zzz_column_barracks", "zzz_column_airstrip",
                  "zzz_column_arsenal", "zzz_column_aerodrome"},
    economy = {"zzz_column_base_mex", "zzz_column_strat_still", "zzz_column_base_depot",
               "zzz_column_base_wind", "zzz_column_base_solar"},
}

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

local function checkClassic(expected)
    local menu = assert(WG.buildmenu, "build menu missing")
    assert(menu.getDynamicIconsize and not WG.gridmenu, "classic menu inactive")
    assert(menu.getIsShowing(), "classic menu hidden")
    assert(Spring.GetSelectedUnits()[1] == selected, "unit selection changed")
    local order, visible, found = menu.getOrder(), {}, {}
    for _, id in ipairs(order) do
        if Spring.GetCmdDescIndex(-id) then
            local name = UnitDefs[id].name
            visible[#visible + 1], found[name] = name, id
        end
    end
    Spring.Echo("WR_FACTIONS classic " .. stage .. " " .. table.concat(visible, " "))
    for _, name in ipairs(expected) do assert(found[name], "missing command " .. name) end
    if stage == 2 or stage == 6 then
        for i, name in ipairs(plan.economy) do
            assert(visible[i] == name, "wrong economy slot " .. i)
        end
    end
    if stage == 2 then
        local position = {}
        for i, id in ipairs(order) do
            assert(not position[id], "duplicate unit in classic order")
            position[id] = i
        end
        local mapped = {}
        for _, file in ipairs(VFS.DirList("gamedata/", "zzz_*_buildmenu.lua", VFS.ZIP)) do
            local roles = VFS.Include(file, nil, VFS.ZIP)
            local previous, count = 0, 0
            for name, role in pairs(roles) do
                assert(UnitDefNames[name], "unknown custom structure " .. name)
                assert(UnitDefNames[role], "unknown stock building " .. role)
                mapped[name] = role
            end
            for _, id in ipairs(order) do
                local role = roles[UnitDefs[id].name]
                if role then
                    local slot = position[UnitDefNames[role].id]
                    assert(slot >= previous, "classic order mismatch at " .. role)
                    previous, count = slot, count + 1
                end
            end
            Spring.Echo("WR_FACTIONS classic buildings " .. file .. " " .. count)
        end
        local seen = {}
        local function visit(builder)
            if seen[builder.id] then return end
            seen[builder.id] = true
            for _, id in ipairs(builder.buildOptions) do
                local def = UnitDefs[id]
                if def.name:sub(1, 4) == "zzz_" then
                    if def.isBuilding or def.isFactory then
                        assert(mapped[def.name], "missing classic build order for " .. def.name)
                        assert(position[id], "missing classic slot for " .. def.name)
                    end
                    visit(def)
                end
            end
        end
        for _, def in pairs(UnitDefs) do
            if def.customParams.wr_faction then visit(def) end
        end
    end
    return found[expected[1]]
end

local function checkGrid(expected)
    if scenario == "classic" then return checkClassic(expected) end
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

local function update()
    local frame = Spring.GetGameFrame()
    -- Slipway + Tender need over 80 seconds of commander-only energy.
    if frame > (pelagic and 4200 or union and 4500 or 2400) then error("timed out") end
    ticks = ticks + 1
    if frame < math.max(ready, 60) or ticks < 4 then return end
    if stage == 1 then
        team = Spring.GetMyTeamID()
        if pelagic then Spring.SendCommands("setminspeed 4", "setmaxspeed 4") end
        if union then Spring.SendCommands("setmaxspeed 5", "setminspeed 5") end
        selectComplete(plan.commander)
    elseif stage == 2 then
        local def = checkGrid(plan.opening)
        Spring.SendCommands("screenshot png")
        local x, _, z = Spring.GetUnitPosition(selected)
        local pos = {x + 128, Spring.GetGroundHeight(x + 128, z), z, 0}
        assert(Spring.TestBuildOrder(def, unpack(pos)) > 0, "first factory placement blocked")
        Spring.GiveOrder(-def, pos, {})
        step(3, 15)
    elseif stage == 3 then
        selectComplete(plan.opening[1])
    elseif stage == 4 then
        Spring.SendCommands("screenshot png")
        local def = checkGrid(plan.units)
        Spring.GiveOrder(-def, {}, {})
        step(5, 15)
    elseif stage == 5 then
        selectComplete(plan.units[1])
    elseif stage == 6 then
        checkGrid(plan.opening)
        Spring.SendCommands("screenshot png")
        step(7, 30)
    elseif stage == 7 then
        if scenario == "classic" then
            selectComplete(plan.commander)
            step(11, 30)
            return
        end
        WG.gridmenu.setCurrentCategory(BAR.I18N("ui.buildMenu.category_production"))
        step(8, 30)
    elseif stage == 11 then
        checkGrid(plan.opening)
        selectComplete(plan.units[1])
        step(8, 30)
    elseif stage == 8 then
        placed = checkGrid(plan.production)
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
        error("second factory placement blocked")
    elseif stage == 10 then
        for _, id in ipairs(Spring.GetTeamUnitsByDefs(team, placed)) do
            if (select(5, Spring.GetUnitHealth(id)) or 0) > 0 then
                local reports = assert(WG.WR_BugReport, "missing F9 reporter").getRecentErrors()
                for _, msg in ipairs(reports) do
                    assert(not msg:find("zzz_dust_", 1, true) and not msg:find("zzz_column_", 1, true)
                        and not msg:find("zzz_pelagic_", 1, true) and not msg:find("zzz_union_", 1, true), "Faction reported an error " .. msg)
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
