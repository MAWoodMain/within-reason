-- Test-only observer layered over the packaged campaign. Constructors, metal,
-- energy and friendly escorts are fixtures. Objectives, action messages,
-- cutscene timing, commanders, story units and victory belong to the director.
function gadget:GetInfo()
    return { name = "Last Toll observer", layer = 10000, enabled = true }
end

local options = Spring.GetModOptions()
local mission = tonumber(options.lt_mission)
local players = tonumber(options.lt_enemy_team)
local defeat = options.wr_verify == "defeat"
local graphics = tostring(options.wr_lt_graphics) == "1"
local audio = tostring(options.wr_lt_audio) == "1"
local fps = Game.gameSpeed
local arsenalDelay = tostring(options.wr_lt_delay_arsenal) == "1" and 210 * fps or 0
local deadline = 720 * fps
local function rule(key)
    return Spring.GetGameRulesParam("lt_" .. key)
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        -- The graphics widget accelerates audio runs after checking the intro at 1x.
        if frame == 1 and not audio and Spring.GetMyPlayerID() == 0 then
            local speed = graphics and "4" or "30"
            Spring.SendCommands("setmaxspeed " .. speed, "setminspeed " .. speed)
        end
        if frame >= deadline or Spring.GetGameRulesParam("wr_lt_failed") then
            Spring.SendCommands("quitforce")
        end
        if defeat or frame % fps ~= 0 then return end
        local phase = rule("phase")
        if phase == 1 and players == 2 and frame >= (2 + Spring.GetMyPlayerID()) * fps then
            Spring.SendLuaRulesMsg("lt:skip")
        elseif phase == 2 and (rule("action") or "") ~= "" then
            Spring.SendLuaRulesMsg(string.format("lt:act:%d:1", rule("revision")))
        end
    end
    -- In graphics mode only the production return button may end a successful run.
    if not graphics then
        function gadget:GameOver()
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local layout = VFS.Include("luarules/configs/zzz_lt_layouts.lua")[mission]
local story = VFS.Include("luarules/configs/zzz_lt_story.lua")[mission]
local storyAssets = {
    {"suit", "lift"}, {"train", "fare"}, {"jack", "switch"},
    {"plumb", "eye"}, {"sister", "well"}, {"kite", "school"},
    {"clerk", "vault"}, {"assessor", "hall"}, {"car", "pump"},
}
local commanders, seen = {}, {}
local intro, started, stage, failed, income, inbound, lastLoss, prepareAt
local crossing = players == 2 and "b" or "a"
local patrol, closest, checkedBridge = {}, math.huge
local interceptors, waitingSince, metTrain = 0
local function log(fmt, ...)
    Spring.Echo("LT_CHECK " .. string.format(fmt, ...))
end

function gadget:UnitCreated(id, def, team)
    -- Initial defenders exist before checkStart. Count only later reinforcements.
    if team == players and started and Spring.GetGameFrame() - started < arsenalDelay then
        patrol[#patrol + 1] = id
        log("patrol %s deployed at +%.1fs", UnitDefs[def].name, (Spring.GetGameFrame() - started) / fps)
    end
    if arsenalDelay > 0 and team == players and stage == 3 and not UnitDefs[def].canFly then
        local x, _, z = Spring.GetUnitPosition(id)
        if (x-layout.c[1])^2 + (z-layout.c[2])^2 < 750^2 then
            interceptors = interceptors + 1
        end
    end
    local name = UnitDefs[def].name:match("^zzz_lt_(.+)")
    if name then
        assert(next(Spring.GetUnitPieceMap(id)), "empty model for " .. name)
        seen[name] = id
    end
end

local function watchPatrol(elapsed)
    if elapsed % fps ~= 0 then return end
    local x, z = unpack(layout.d) -- Turnspit at the player's rail yard
    for _, id in ipairs(patrol) do
        local px, _, pz = Spring.GetUnitPosition(id)
        if px then closest = math.min(closest, math.sqrt((px - x)^2 + (pz - z)^2)) end
    end
    if elapsed == arsenalDelay then
        assert(#patrol >= 5 and closest < 550, "patrol failed to reach the train or missed its follow-up")
        log("patrol check PASS at +%ds: %d arrivals, nearest to Turnspit %.0f elmos",
            elapsed / fps, #patrol, closest)
    end
end

local function order(key)
    return assert(UnitDefNames["zzz_votive_" .. key], "missing " .. key)
end

local function checkStart()
    assert(Game.mapSizeX == layout.w and Game.mapSizeZ == layout.h, "wrong map size")
    assert(rule("mission") == mission, "wrong chapter")
    if players == 2 and not defeat then
        assert(rule("votes") == 2 and Spring.GetGameFrame() < 25 * fps, "both players must skip")
    else
        assert(Spring.GetGameFrame() > story.intro[#story.intro][1] * fps, "intro cut short")
    end
    for _, name in ipairs(storyAssets[mission]) do
        assert(UnitDefNames["zzz_lt_" .. name], "missing " .. name)
    end
    for team = 0, players do
        local count = 0
        for _, id in ipairs(Spring.GetTeamUnits(team)) do
            local def = UnitDefs[Spring.GetUnitDefID(id)]
            if def.customParams.iscommander then
                assert(def.id == order("commander").id, "stock commander on team " .. team)
                count = count + 1
                commanders[team] = id
            end
        end
        assert(count == (team == players and 0 or 1), "commander count on team " .. team)
        if team < players then
            local start = layout["start" .. (team + 1)]
            local x, _, z = Spring.GetUnitPosition(commanders[team])
            assert((x - start[1])^2 + (z - start[2])^2 < 256^2, "wrong start on team " .. team)
            assert(Spring.FindUnitCmdDesc(commanders[team], -order("chapel").id), "Chapel not available")
        end
    end
    if mission == 2 then
        local tinker = assert(Spring.GetTeamUnitsByDefs(0, order("tinker").id)[1], "missing starting Tinker")
        for _, builder in ipairs({commanders[0], tinker}) do
            assert(Spring.FindUnitCmdDesc(builder, -order("arsenal").id), "Arsenal not available")
        end
    end
    log("%s, %d High Cantor(s) at %.1fs", layout.name, players, Spring.GetGameFrame() / fps)
end

local function spawn(key, x, z, team)
    local y = math.max(0, Spring.GetGroundHeight(x, z))
    return assert(Spring.CreateUnit(order(key).id, x, y, z, 0, team or 0), key)
end

local function constructor(key, x, z, team)
    local id = spawn(key, x, z, team)
    Spring.SetUnitBuildSpeed(id, 6000, 6000)
    return id
end

-- Issue normal negative build commands on legal footprints. Supply a separate
-- builder per plot to remove travel time from the objective tests.
local function build(key, site, dx, dz, team)
    local point = layout[site]
    local x, z = point[1] + (dx or 0), point[2] + (dz or 0)
    local advanced = key == "moho" or key == "reactor" or key == "basilica"
    local id = constructor(advanced and "archon" or "acolyte", x, z + 100, team)
    local def = order(key)
    assert(Spring.FindUnitCmdDesc(id, -def.id), "missing build command for " .. key)
    for radius = 0, 96, 32 do
        for a = -radius, radius, 32 do
            for b = -radius, radius, 32 do
                local bx, by, bz = Spring.Pos2BuildPos(def.id, x+a, Spring.GetGroundHeight(x+a, z+b), z+b, 0)
                if Spring.TestBuildOrder(def.id, bx, by, bz, 0) == 2 then
                    Spring.GiveOrderToUnit(id, -def.id, {bx, by, bz, 0}, {})
                    return
                end
            end
        end
    end
    error("no legal plot for " .. key .. " at " .. site)
end

local function repair(name)
    local target = assert(seen[name], "no repair target " .. name)
    local x, _, z = Spring.GetUnitPosition(target)
    local id = constructor("acolyte", x + 108, z)
    Spring.GiveOrderToUnit(id, CMD.REPAIR, {target}, {})
end

local function secure(site)
    local x, z = unpack(layout[site])
    spawn("toller", x-120, z)
    spawn("toller", x+120, z, players - 1)
end

local function setup(step)
    if mission == 1 then
        if step == 1 then
            build("mex", "start1", -272, 222)
            build("solar", "start1", 160, 0)
            build("chapel", "start1", -160, 0)
            repair("suit")
        elseif step == 2 then
            build("solar", "a")
            if not graphics then build("solar", "b", 0, 0, players - 1) end
        else
            secure("c")
        end
    elseif mission == 2 then
        if step == 1 then
            -- Build outside the suggested site, with the partner's team in co-op.
            build("arsenal", "start2", -180, 0, players - 1)
            repair("train")
            secure(crossing)
        elseif step == 2 then
            build("scribe", crossing)
        elseif arsenalDelay == 0 then
            secure("c")
        end
    elseif mission == 3 then
        if step == 1 then
            secure("a")
            secure("b")
            build("solar", "a")
            build("solar", "b", 0, 0, players - 1)
        elseif step == 2 then
            build("vault", "d", 140)
        else
            secure("c")
        end
    elseif mission == 4 then
        if step == 1 then build("dock", "e")
        elseif step == 2 then build("harbor", "b") end
    elseif mission == 5 then
        if step == 1 then build("forge", "d")
        elseif step == 2 then
            build("radar", "a")
            secure("c")
            local x, z = unpack(layout.c)
            Spring.GiveOrderToUnit(assert(seen.sister), CMD.MOVE, {x-165, Spring.GetGroundHeight(x-165, z), z+100}, {})
        end
    elseif mission == 6 then
        if step == 1 then build("spire", "d")
        elseif step == 2 then
            repair("school")
            build("belfry", "c", 145)
        end
    elseif mission == 7 then
        if step == 1 then
            build("moho", "e")
            build("reactor", "start1", 308, -85)
        elseif step == 2 then
            secure("c")
            repair("vault")
        else secure("d") end
    elseif mission == 8 then
        if step == 1 then
            build("basilica", "e", -224)
            build("scribe", "e", 160)
            secure("a")
        end
    elseif mission == 9 and step < 3 then
        for _, site in ipairs(step == 1 and {"a", "b"} or {"c"}) do
            secure(site)
            build("scribe", site, 0, -152)
            build("tower", site, 0, 152, players - 1)
        end
    end
end

-- Clear priority targets with simulated fire instead of waiting for the
-- player economy to produce an army. Damage goes through UnitPreDamaged
-- (including the dredger's armor) and normal unit death callbacks.
local function engage()
    if mission == 1 then return end
    for _, id in ipairs(Spring.GetTeamUnits(players)) do
        local def = UnitDefs[Spring.GetUnitDefID(id)]
        if (def.name ~= "zzz_lt_assessor" or stage == 3)
            and (mission ~= 4 or def.name ~= "corpun" or stage == 3) then
            Spring.AddUnitDamage(id, def.health * 0.35, 0, commanders[0])
        end
    end
end

local function verify(frame)
    if frame >= deadline - 1 then
        error("timeout at " .. (rule("order") or "?") .. " " .. (rule("progress") or "?"))
    end
    local phase = rule("phase")
    if phase == 1 then
        intro = true
    elseif phase == 2 then
        if not started then
            assert(intro, "no protected intro")
            checkStart()
            started = frame
        end
        local elapsed = frame - started
        if defeat then
            if players == 2 and elapsed == fps then Spring.DestroyUnit(commanders[1], false, true) end
            if elapsed == 5 * fps then
                Spring.DestroyUnit(commanders[0], false, true)
                lastLoss = true
            end
            return
        end
        if mission == 1 then
            local extractor = Spring.GetTeamUnitsByDefs(0, order("mex").id)[1]
            if extractor and (Spring.GetUnitResources(extractor) or 0) > 0 then income = true end
            if (rule("raid1") or 0) > frame or (rule("raid2") or 0) > frame then inbound = true end
        elseif mission == 2 then
            if arsenalDelay > 0 and elapsed <= arsenalDelay then
                assert(rule("stage") == 1, "advanced before building the Arsenal")
                watchPatrol(elapsed)
                -- Leave both sides alone until the patrol has had time to move.
                if elapsed < arsenalDelay then return end
            end
            -- Leave the station empty for several director ticks. Even with
            -- all opposition cleared, the train alone cannot claim victory.
            if arsenalDelay > 0 and stage == 3 and not metTrain then
                local x, _, z = Spring.GetUnitPosition(seen.train)
                if (x-layout.c[1])^2 + (z-layout.c[2])^2 <= 170^2 then
                    waitingSince = waitingSince or frame
                    if frame - waitingSince >= 3 * fps then
                        assert(interceptors > 0, "no ground intercept at the Fare House")
                        log("depot check PASS: %d interceptors, train waited for escort", interceptors)
                        secure("c")
                        metTrain = true
                    end
                end
            end
            if not checkedBridge and (rule("mid") or 0) > started then
                local x, _, z = Spring.GetUnitPosition(seen.train)
                local bridge = layout[crossing]
                assert((x - bridge[1])^2 + (z - bridge[2])^2 <= 400^2, "Turnspit took the wrong bridge")
                checkedBridge = true
                log("Turnspit crossed the %s bridge", players == 2 and "south" or "north")
            end
        end
        if not graphics or mission == 2 then
            for team = 0, players - 1 do
                Spring.AddTeamResource(team, "m", 1000)
                Spring.AddTeamResource(team, "e", 5000)
            end
        end
        if stage ~= rule("stage") then
            assert(rule("stage") == (stage or 0) + 1, "stage out of sequence")
            stage = rule("stage")
            -- After m.advance the following half-second tick publishes
            -- the new order, markers and buttons together.
            prepareAt = frame + fps / 2
            if graphics and stage == 1 then prepareAt = frame + 11 * fps end
        end
        if graphics and mission == 1 and stage == 2 and frame == prepareAt + 15 * fps then build("solar", "b") end
        if frame == prepareAt then
            assert((rule("order") or "") ~= "", "missing objective")
            if mission == 2 then
                local expected = stage == 1 and "zzz_votive_arsenal" or ""
                assert(rule("requiredUnit") == expected, "wrong required factory")
            end
            assert((rule("count") or 0) >= 1, "no markers")
            for i = 1, rule("count") do
                local x, z = rule("x" .. i), rule("z" .. i)
                assert(x >= 0 and z >= 0 and x <= layout.w and z <= layout.h, "off-map marker")
                assert((rule("label" .. i) or "") ~= "", "unlabelled marker")
            end
            log("stage %d at %.1fs: %s", stage, frame / fps, rule("order"))
            setup(stage)
        end
        if frame % fps == 0 then engage() end
        if frame % (60 * fps) == 0 then log("progress %s / %s", rule("progress") or "-", rule("action") or "-") end
    end
end

function gadget:GameFrame(frame)
    if failed then return end
    local ok, err = pcall(verify, frame)
    if not ok then
        failed = true
        log("FAIL %s", tostring(err))
        Spring.SetGameRulesParam("wr_lt_failed", 1, {public = true})
    end
end

function gadget:GameOver(winners)
    assert(not failed and started, "unexpected end")
    assert(#winners == 1 and winners[1] == (defeat and 1 or 0), "wrong winner")
    assert(rule("phase") == (defeat and 4 or 3), "unexpected final phase")
    if defeat then
        assert(lastLoss, "defeat before the last commander died")
    else
        assert(stage == 3, "missing stage")
        assert((rule("mid") or 0) > started, "missing inset")
        assert(Spring.GetGameFrame() - rule("since") > story.close[#story.close][1] * fps, "ending cut short")
        if mission == 1 then
            assert(income, "Tithe had no metal income")
            assert(inbound, "no incoming raid warning")
        elseif mission == 2 then
            assert(checkedBridge, "did not observe Turnspit at the bridge")
            assert(arsenalDelay == 0 or metTrain, "train won without an escort")
        end
        for _, name in ipairs(storyAssets[mission]) do assert(seen[name], "missing story asset " .. name) end
    end
    log("PASS %d-%d-%s at %.1fs", mission, players, options.wr_verify, Spring.GetGameFrame() / fps)
end
