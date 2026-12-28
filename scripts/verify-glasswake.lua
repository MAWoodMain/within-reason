-- Observer only. Leave the real director, unit stats, timing and orders intact.
function gadget:GetInfo()
    return { name = "Glasswake observer", layer = 10000, enabled = true }
end

local fps = Game.gameSpeed
local scenario = Spring.GetModOptions().wr_verify
local defend = scenario == "victory"
local coop = scenario == "coop"
local enemy = coop and 2 or 1
local function rule(name)
    return Spring.GetGameRulesParam("gw_" .. name)
end

if not gadgetHandler:IsSyncedCode() then
    local sent
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setmaxspeed 60", "setminspeed 60") end
        local deadline = rule("vote_end")
        if defend and deadline and deadline > 0 and sent ~= deadline then
            sent = deadline
            local choice = rule("wave") % 2 == 1 and 1 or 2
            Spring.SendLuaRulesMsg("gw_vote:" .. deadline .. ":" .. choice)
        end
        if frame >= 960 * fps then Spring.SendCommands("quitforce") end
    end
    function gadget:GameOver()
        Spring.SendCommands("quitforce")
    end
    return
end

local function log(fmt, ...)
    Spring.Echo("GW_CHECK " .. string.format(fmt, ...))
end

local commander, x, z
local wave, metal = 0, 0
local spawned, damage = {}, {}
local swarm = { "skip", "bulwark", "bell", "kite", "crown" }
local firstPulse, report, lastStand

function gadget:Initialize()
    local emit = assert(GG.WR_EmitTelemetry, "telemetry gadget missing")
    GG.WR_EmitTelemetry = function(payload)
        if payload.gameMode == "glasswake" then report = payload end
        return emit(payload)
    end
end

local function ring(name, count, radius, offset)
    for i = 1, count do
        local angle = (i + offset) * 2 * math.pi / count
        local a, b = x + radius * math.cos(angle), z + radius * math.sin(angle)
        assert(Spring.CreateUnit(name, a, Spring.GetGroundHeight(a, b), b, 0, 0), name)
        metal = metal + UnitDefNames[name].metalCost
    end
end

function gadget:UnitCreated(_, def, team)
    local species = UnitDefs[def].customParams.glasswake
    if species then
        assert(team == enemy, "swarm on defender team")
        spawned[species] = (spawned[species] or 0) + 1
    end
end

function gadget:UnitDamaged(_, _, team, amount, _, _, _, _, attackerDef)
    if team >= enemy or not attackerDef then return end
    local species = UnitDefs[attackerDef].customParams.glasswake
    if species then damage[species] = (damage[species] or 0) + amount end
end

function gadget:GameFrame(frame)
    if frame == 5 * fps then
        assert(rule("enabled") == 1 and rule("state") == 0 and rule("commanders") == enemy, "prep")
        assert(rule("next") == 180 * fps and rule("waves") == 6, "schedule")
        assert(rule("x") > 0 and rule("z") > 0 and rule("skip") > 0, "forecast")
        assert(Spring.GetTeamUnitCount(enemy) == 0, "stock enemy commander present")
        commander = assert(Spring.GetTeamUnitsByDefs(0, UnitDefNames.armcom.id)[1], "defender commander")
        local cx, _, cz = Spring.GetUnitPosition(commander)
        x, z = cx, cz
    end
    if not commander then return end
    if coop then
        if frame == 190 * fps then
            assert(spawned.skip == 13, "co-op spawn count")
            log("co-op first wave=%d", spawned.skip)
        end
        if not lastStand and rule("commanders") == 1 then
            assert(rule("state") == 1, "must continue fighting with one commander")
            lastStand = frame
            log("one commander left at %ds", frame / fps)
        end
    end
    if not firstPulse and (rule("pulse") or 0) > 0 then
        firstPulse = rule("pulse")
        assert(firstPulse == frame + 5 * fps and rule("radius") > 0, "resonance warning")
        log("first resonance at %ds", firstPulse / fps)
    end
    if defend then
        -- Supply power for the test battery, never grant health or invulnerability.
        Spring.AddTeamResource(0, "energy", 1000)
        if frame == 160 * fps then
            ring("armllt", 12, 420, 0)
            ring("armrad", 1, 112, 0)
        elseif frame == 250 * fps then
            ring("armhlt", 6, 285, 0.5)
        elseif frame == 340 * fps then
            ring("armflak", 3, 192, 0)
        elseif frame == 430 * fps then
            ring("armguard", 3, 180, 0.5)
        elseif frame == 600 * fps then
            ring("armanni", 2, 96, 0.5)
        end
        if frame == 270 * fps - 1 then Spring.SetTeamResource(0, "metal", 0) end
        if frame == 360 * fps - 1 then
            local _, max = Spring.GetUnitHealth(commander)
            Spring.SetUnitHealth(commander, max * 0.5)
        end
    end
    if wave ~= rule("wave") then
        wave = rule("wave")
        assert(frame == (180 + (wave - 1) * 90) * fps, "wave timing")
        if defend and wave > 1 then
            assert(rule("vote_end") == 0 and rule("vote_result") == (wave % 2) + 1, "vote outcome")
            if wave == 2 then assert(Spring.GetTeamResources(0, "metal") >= 299, "metal reward") end
            if wave == 3 then
                local hp, max = Spring.GetUnitHealth(commander)
                assert(hp >= max * 0.84, "repair reward")
            end
        end
        log("wave=%d seconds=%d kills=%d defenses=%dm", wave, frame / fps, rule("kills"), metal)
        if wave == 6 then assert(rule("boss") >= 0 and rule("boss_hp") > 0, "missing Crown") end
    end
end

function gadget:GameOver(winners)
    for _, name in ipairs(swarm) do
        log("%s spawned=%d damage=%d", name, spawned[name] or 0, damage[name] or 0)
    end
    log("state=%s wave=%d seconds=%d kills=%d", tostring(rule("state")), wave, Spring.GetGameFrame() / fps, rule("kills") or 0)
    assert(#winners == 1 and winners[1] == (defend and 0 or 1), "winner")
    assert(report and report.waveReached == wave and report.glasswake.swarmKills == rule("kills"), "report")
    if defend then
        for _, name in ipairs(swarm) do assert(spawned[name], "missing " .. name) end
        assert(firstPulse and firstPulse < Spring.GetGameFrame(), "missing resonance")
        assert(report.glasswake.supplies == 3 and report.glasswake.repairs == 2, "vote report")
        assert(report.glasswake.crownHealthPercent == 0, "Crown report")
        assert(wave == 6 and rule("state") == 2 and rule("kills") > 0, "victory")
    else
        if coop then assert(lastStand, "missing co-op last stand") end
        assert(wave > 0 and next(damage) and rule("state") == 3 and rule("commanders") == 0, "defeat")
    end
    log("PASS %s", scenario)
end
