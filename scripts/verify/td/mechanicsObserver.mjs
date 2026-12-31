import { evolutionObserverLua } from './evolutions.mjs';
import { TD_BUILTIN_TOWERS, TD_BUILTIN_CREEPS } from './runtime.mjs';

export function renderMechanicsObserverLua() {
  const allExpectedIds = [
    ...TD_BUILTIN_TOWERS.map((t) => t.id),
    ...TD_BUILTIN_CREEPS.map((c) => c.id),
    'zzz_td_wall',
  ];
  const expectedLuaList = allExpectedIds.map((id) => `"${id}"`).join(', ');

  return `local gadget = gadget

function gadget:GetInfo()
    return {
        name = "Within Reason TD Mechanics Verifier",
        desc = "Ephemeral headless verifier exercising all core Tower Defense mechanics",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 200,
        enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then
    local speedSet = false
    function gadget:GameFrame(frame)
        if not speedSet and frame >= 1 then
            speedSet = true
            if Spring.SendCommands then
                Spring.SendCommands("setminspeed 100", "setmaxspeed 100")
            end
        end
    end
    return
end

local EXPECTED_DEFS = { ${expectedLuaList} }

${evolutionObserverLua}

local stage = "INIT"
local stageStartFrame = 0
local done = false

-- Cross-stage state
local placedTowers = {}
local lltUid = nil
local sensorBuildUid = nil
local maxCreepTravel = 0
local wave1SpawnPos = {}
local stealthUid1 = nil
local stealthUid2 = nil
local stealthLltUid = nil
local stealthPreJunoSpeed = 0
local cloakedNearLlt = false
local revealedParamNearLlt = -1
local junoOk = false
local cloakedAfterJuno = true
local speedAfterJuno = 0
local ghostCloakedBeforeSensor = false
local empCreeps = {}
local juggUid = nil
local titanUid = nil
local juggStart = nil
local titanStart = nil
local aaDragonUid = nil
local aaTwinUid = nil
local aaFlakUid = nil
local aaCirUid = nil
local twinHits, twinMaxHit, twinTotalDmg = 0, 0, 0
local flakHits, flakMaxHit, flakTotalDmg = 0, 0, 0
local cirHits, cirMaxHit, cirTotalDmg = 0, 0, 0
local defeatObservedFrame = nil

function gadget:RecvLuaMsg(msg, playerID)
    if type(msg) ~= "string" then
        return
    end
    if string.sub(msg, 1, 10) == "WR_REPORT:" then
        Spring.Echo("TDV_WR_REPORT_BYTES=" .. tostring(#msg))
        Spring.Echo("TDV_WR_REPORT_JSON:" .. string.sub(msg, 11))
    elseif string.sub(msg, 1, 13) == "WR_TELEMETRY:" then
        Spring.Echo("TDV_WR_TELEMETRY_BYTES=" .. tostring(#msg))
        Spring.Echo("TDV_WR_TELEMETRY_JSON:" .. string.sub(msg, 14))
    end
end

function gadget:UnitDamaged(unitID, unitDefID, unitTeam, damage, paralyzer, weaponDefID, projectileID, attackerID)
    if not aaDragonUid or unitID ~= aaDragonUid or not damage or damage <= 0 or not attackerID then
        return
    end
    if aaTwinUid and attackerID == aaTwinUid then
        twinHits = twinHits + 1
        twinTotalDmg = twinTotalDmg + damage
        if damage > twinMaxHit then twinMaxHit = damage end
    elseif aaFlakUid and attackerID == aaFlakUid then
        flakHits = flakHits + 1
        flakTotalDmg = flakTotalDmg + damage
        if damage > flakMaxHit then flakMaxHit = damage end
    elseif aaCirUid and attackerID == aaCirUid then
        cirHits = cirHits + 1
        cirTotalDmg = cirTotalDmg + damage
        if damage > cirMaxHit then cirMaxHit = damage end
    end
end

local function finishRun(frame, reason)
    if done then return end
    done = true
    Spring.Echo("TDV_ALL_DONE frame=" .. tostring(frame) .. " reason=" .. tostring(reason or "ok"))
    if Spring.Quit then
        Spring.Quit()
    end
end

local function clearAllPlayerTowers()
    local td = GG and GG.TD
    if not td then return end
    local units = Spring.GetTeamUnits(td.playerTeam or 0) or {}
    for i = 1, #units do
        local u = units[i]
        if Spring.ValidUnitID(u) and not Spring.GetUnitIsDead(u) then
            if td.towers and td.towers[u] and td.SellTower then
                td.SellTower(u)
            else
                Spring.DestroyUnit(u, false, true)
            end
        end
    end
end

local function clearAllCreeps()
    local td = GG and GG.TD
    local cTeam = (td and td.creepTeam) or 1
    local units = Spring.GetTeamUnits(cTeam) or {}
    for i = 1, #units do
        local u = units[i]
        if Spring.ValidUnitID(u) and not Spring.GetUnitIsDead(u) then
            if td and td.creeps and td.creeps[u] then
                td.creeps[u].leaked = true
            end
            Spring.DestroyUnit(u, false, true)
        end
    end
end

local function readGroundMaxSpeed(uid)
    if Spring.GetUnitMoveTypeData then
        local ok, d = pcall(Spring.GetUnitMoveTypeData, uid)
        if ok and type(d) == "table" and tonumber(d.maxSpeed) then
            return tonumber(d.maxSpeed)
        end
    end
    return -1
end

local function runArenaCheck()
    local td = GG and GG.TD
    local arena = td and td.arena
    if not arena then
        Spring.Echo("TDV_ARENA ok=false reason=no_arena")
        return
    end

    local missing = {}
    for i = 1, #EXPECTED_DEFS do
        if not UnitDefNames[EXPECTED_DEFS[i]] then
            missing[#missing + 1] = EXPECTED_DEFS[i]
        end
    end

    -- Verify TRACK height == baseH and BUILD_PAD interior height == baseH + 24 (flat)
    local maxTrackErr = 0
    local maxPadErr = 0
    local trackSamples = 0
    local padSamples = 0
    for row = 1, arena.rows do
        for col = 1, arena.cols do
            local ch = arena.codes[row][col]
            local wx, wz = td.GridToWorld(col - 0.5, row - 0.5)
            if ch == "T" then
                local h = Spring.GetGroundHeight(wx, wz)
                local err = math.abs(h - arena.baseH)
                if err > maxTrackErr then maxTrackErr = err end
                trackSamples = trackSamples + 1
            elseif ch == "P" then
                for _, off in ipairs({ {0,0}, {-32,-32}, {32,-32}, {-32,32}, {32,32} }) do
                    local h = Spring.GetGroundHeight(wx + off[1], wz + off[2])
                    local err = math.abs(h - arena.padH)
                    if err > maxPadErr then maxPadErr = err end
                    padSamples = padSamples + 1
                end
            end
        end
    end

    local wallCount = #(arena.wallUnitIDs or {})
    local wallInvuln = false
    if wallCount > 0 then
        local wUid = arena.wallUnitIDs[1]
        local hpBefore = Spring.GetUnitHealth(wUid)
        Spring.AddUnitDamage(wUid, 5000)
        local hpAfter = Spring.GetUnitHealth(wUid)
        wallInvuln = (hpBefore ~= nil and hpAfter ~= nil and hpAfter >= hpBefore and not Spring.GetUnitIsDead(wUid))
    end

    local pTeam = td.playerTeam or 0
    local startUnits = #(Spring.GetTeamUnits(pTeam) or {})
    local mCur, mStor = Spring.GetTeamResources(pTeam, "metal")
    local eCur, eStor = Spring.GetTeamResources(pTeam, "energy")

    Spring.Echo(string.format(
        "TDV_ARENA ok=true padDelta=%.2f maxTrackErr=%.4f maxPadErr=%.4f trackSamples=%d padSamples=%d wallCount=%d wallInvuln=%s team0StartUnits=%d mCur=%.1f mStor=%.1f eCur=%.1f eStor=%.1f missingDefs=%d missingList=%s",
        arena.padH - arena.baseH,
        maxTrackErr,
        maxPadErr,
        trackSamples,
        padSamples,
        wallCount,
        tostring(wallInvuln),
        startUnits,
        mCur or 0,
        mStor or 0,
        eCur or 0,
        eStor or 0,
        #missing,
        table.concat(missing, ",")
    ))
end

local function runBuildCheck()
    local td = GG and GG.TD
    local function tryBuild(defName, gx, gz)
        local wx, wz = td.GridToWorld(gx, gz)
        local uid, reason = td.BuildTower(defName, wx, wz, 0)
        return uid, reason
    end

    -- Valid BUILD_PAD placements on Serpentine Island 1 (rows 6..7, cols 2..23)
    local uLlt, rLlt = tryBuild("zzz_td_twr_llt", 6.5, 5.5)
    local uAnni, rAnni = tryBuild("zzz_td_twr_anni", 10.5, 6.0)
    local uDoom, rDoom = tryBuild("zzz_td_twr_doom", 14.5, 6.0)
    local uFlak, rFlak = tryBuild("zzz_td_twr_flak", 18.5, 6.0)
    -- Sensor far away (rows 18..19) and then removed before Stage 4
    local uSensor, rSensor = tryBuild("zzz_td_twr_sensor", 22.5, 18.5)

    -- Invalid placements: TRACK (col 10, row 4 -> gx=9.5, gz=3.5) and WALL (col 1, row 1 -> gx=0.5, gz=0.5)
    local uTrack, rTrack = tryBuild("zzz_td_twr_llt", 9.5, 3.5)
    local uWall, rWall = tryBuild("zzz_td_twr_llt", 0.5, 0.5)

    lltUid = uLlt
    sensorBuildUid = uSensor
    placedTowers = { uLlt, uAnni, uDoom, uFlak }

    Spring.Echo(string.format(
        "TDV_BUILD lltOk=%s lltReason=%s anniOk=%s anniReason=%s doomOk=%s doomReason=%s flakOk=%s flakReason=%s sensorOk=%s sensorReason=%s trackRejected=%s trackReason=%s wallRejected=%s wallReason=%s",
        tostring(uLlt ~= nil), tostring(rLlt),
        tostring(uAnni ~= nil), tostring(rAnni),
        tostring(uDoom ~= nil), tostring(rDoom),
        tostring(uFlak ~= nil), tostring(rFlak),
        tostring(uSensor ~= nil), tostring(rSensor),
        tostring(uTrack == nil), tostring(rTrack),
        tostring(uWall == nil), tostring(rWall)
    ))

    -- Remove sensor right away so Stage 4 stealth test starts with zero sensors
    if sensorBuildUid and Spring.ValidUnitID(sensorBuildUid) then
        sensorBuildUid = checkEvolution(sensorBuildUid)
        td.SellTower(sensorBuildUid)
        sensorBuildUid = nil
    end
end

local directorVerified = false
function gadget:GameFrame(frame)
    if not directorVerified and Spring.GetGameRulesParam("td_director_status") and Spring.GetGameRulesParam("td_director_status"):find(":1:0:1:pause:") then
        Spring.Echo("TDV_DIRECTOR_PAUSED")
        directorVerified = true
    end
    if done then return end
    local td = GG and GG.TD
    if not td then return end

    if stage == "INIT" and frame >= 10 then
        runArenaCheck()
        stage = "BUILD"
        stageStartFrame = frame
        return
    end

    if stage == "BUILD" and frame >= 20 then
        runBuildCheck()
        -- Launch Wave 1 manually (prep_mode = manual)
        local ok = td.SendWaveNow()
        Spring.Echo("TDV_WAVE1_LAUNCH ok=" .. tostring(ok) .. " state=" .. tostring(Spring.GetGameRulesParam("td_state")))
        stage = "COMBAT_WAIT"
        stageStartFrame = frame
        return
    end

    if stage == "COMBAT_WAIT" then
        -- Track creep travel distance to verify creeps march cleanly
        local cTeam = td.creepTeam or 1
        local cUnits = Spring.GetTeamUnits(cTeam) or {}
        for i = 1, #cUnits do
            local u = cUnits[i]
            local x, _, z = Spring.GetUnitPosition(u)
            if x and z then
                local sp = wave1SpawnPos[u]
                if not sp then
                    wave1SpawnPos[u] = { x = x, z = z }
                else
                    local d = math.sqrt((x - sp.x) ^ 2 + (z - sp.z) ^ 2)
                    if d > maxCreepTravel then
                        maxCreepTravel = d
                    end
                end
            end
        end

        local curState = tostring(Spring.GetGameRulesParam("td_state") or "")
        local curWave = tonumber(Spring.GetGameRulesParam("td_wave") or 0)
        local alive = tonumber(Spring.GetGameRulesParam("td_creeps_alive") or 0)

        if (curState == "PREP" and curWave == 1 and alive == 0 and frame > stageStartFrame + 30) or (frame > stageStartFrame + 3600) then
            local arena = td.arena
            local feats = Spring.GetFeaturesInRectangle(arena.originX, arena.originZ, arena.originX + arena.width, arena.originZ + arena.height) or {}
            local kills = tonumber(Spring.GetGameRulesParam("td_stats_kills") or 0)
            local leaks = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)

            -- Force-Level and Sell check on lltUid
            local pTeam = td.playerTeam or 0
            local rankBefore = tonumber(Spring.GetUnitRulesParam(lltUid, "td_rank") or 0)
            local dmgMultBefore = tonumber(Spring.GetUnitRulesParam(lltUid, "td_dmg_mult") or 1.0)
            local metalBeforeLvl = Spring.GetTeamResources(pTeam, "metal") or 0

            local lvlOk, newRank, lvlCost = td.LevelUpTower(lltUid)
            local metalAfterLvl = Spring.GetTeamResources(pTeam, "metal") or 0
            local rankAfter = tonumber(Spring.GetUnitRulesParam(lltUid, "td_rank") or 0)
            local dmgMultAfter = tonumber(Spring.GetUnitRulesParam(lltUid, "td_dmg_mult") or 1.0)

            local x, z = td.GridToWorld(5.5, 4.0)
            td.spawningTdUnit = true
            local target = Spring.CreateUnit(UnitDefNames.zzz_td_crp_pawn.id, x, Spring.GetGroundHeight(x, z), z, 1, td.creepTeam, false)
            td.spawningTdUnit = false
            if target then
                Spring.SetUnitMaxHealth(target, 5000)
                Spring.SetUnitHealth(target, 5000)
                lltUid = checkEvolution(lltUid, target)
                Spring.DestroyUnit(target, false, true)
            end
            local investedAfter = tonumber(Spring.GetUnitRulesParam(lltUid, "td_invested_metal") or 0)

            local metalBeforeSell = Spring.GetTeamResources(pTeam, "metal") or 0
            local sellOk, sellRefund = td.SellTower(lltUid)
            local metalAfterSell = Spring.GetTeamResources(pTeam, "metal") or 0
            local expectedRefund = math.floor(investedAfter * 0.75 + 0.5)
            local lltStillValid = (Spring.ValidUnitID(lltUid) and not Spring.GetUnitIsDead(lltUid))

            Spring.Echo(string.format(
                "TDV_COMBAT_XP kills=%d leaks=%d features=%d maxCreepTravel=%.1f lvlOk=%s rankBefore=%d rankAfter=%d dmgMultBefore=%.2f dmgMultAfter=%.2f lvlCost=%d metalDeducted=%.1f sellOk=%s sellRefund=%d expectedRefund=%d metalAdded=%.1f lltRemoved=%s",
                kills, leaks, #feats, maxCreepTravel,
                tostring(lvlOk), rankBefore, rankAfter, dmgMultBefore, dmgMultAfter,
                tonumber(lvlCost) or 0, metalBeforeLvl - metalAfterLvl,
                tostring(sellOk), tonumber(sellRefund) or 0, expectedRefund,
                metalAfterSell - metalBeforeSell, tostring(not lltStillValid)
            ))

            -- Prepare Stage 4: clear all towers, place ONLY one track-side LLT, spawn a Stealth Gremlin
            clearAllPlayerTowers()
            local wxLlt, wzLlt = td.GridToWorld(6.5, 5.5)
            stealthLltUid = td.BuildTower("zzz_td_twr_llt", wxLlt, wzLlt, 0)

            local sx, sz = td.GridToWorld(5.5, 4.0)
            local sy = Spring.GetGroundHeight(sx, sz)
            local ud = UnitDefNames["zzz_td_crp_gremlin"]
            td.spawningTdUnit = true
            stealthUid1 = Spring.CreateUnit(ud.id, sx, sy, sz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if stealthUid1 then
                Spring.SetUnitMaxHealth(stealthUid1, 5000)
                Spring.SetUnitHealth(stealthUid1, 5000)
                td.RegisterStealthCreep(stealthUid1)
                local tx, tz = td.GridToWorld(24.0, 4.0)
                Spring.GiveOrderToUnit(stealthUid1, CMD.MOVE, { tx, Spring.GetGroundHeight(tx, tz), tz }, 0)
            end
            stage = "STEALTH_CHECK_LLT"
            stageStartFrame = frame
            return
        end
        return
    end

    if stage == "STEALTH_CHECK_LLT" and frame >= stageStartFrame + 25 then
        if stealthUid1 and Spring.ValidUnitID(stealthUid1) and not Spring.GetUnitIsDead(stealthUid1) then
            cloakedNearLlt = Spring.GetUnitIsCloaked(stealthUid1) == true
            revealedParamNearLlt = tonumber(Spring.GetUnitRulesParam(stealthUid1, "td_stealth_revealed") or -1)
            stealthPreJunoSpeed = readGroundMaxSpeed(stealthUid1)
            local cx, _, cz = Spring.GetUnitPosition(stealthUid1)
            local ok = td.CastAbility("juno", cx, cz)
            junoOk = (ok == true)
        end
        stage = "STEALTH_CHECK_JUNO"
        stageStartFrame = frame
        return
    end

    if stage == "STEALTH_CHECK_JUNO" and frame >= stageStartFrame + 20 then
        if stealthUid1 and Spring.ValidUnitID(stealthUid1) and not Spring.GetUnitIsDead(stealthUid1) then
            cloakedAfterJuno = Spring.GetUnitIsCloaked(stealthUid1) == true
            speedAfterJuno = readGroundMaxSpeed(stealthUid1)
            Spring.DestroyUnit(stealthUid1, false, true)
        end
        stealthUid1 = nil

        -- Test Sensor Beacon true-sight independently on a fresh Ghost stealth creep
        local sx, sz = td.GridToWorld(8.5, 4.0)
        local sy = Spring.GetGroundHeight(sx, sz)
        local ud = UnitDefNames["zzz_td_crp_ghost"]
        td.spawningTdUnit = true
        stealthUid2 = Spring.CreateUnit(ud.id, sx, sy, sz, 1, td.creepTeam or 1, false)
        td.spawningTdUnit = false
        if stealthUid2 then
            Spring.SetUnitMaxHealth(stealthUid2, 5000)
            Spring.SetUnitHealth(stealthUid2, 5000)
            td.RegisterStealthCreep(stealthUid2)
        end
        stage = "STEALTH_CHECK_SENSOR_PRE"
        stageStartFrame = frame
        return
    end

    if stage == "STEALTH_CHECK_SENSOR_PRE" and frame >= stageStartFrame + 15 then
        if stealthUid2 and Spring.ValidUnitID(stealthUid2) then
            ghostCloakedBeforeSensor = Spring.GetUnitIsCloaked(stealthUid2) == true
        end
        local bx, bz = td.GridToWorld(8.5, 5.5)
        td.BuildTower("zzz_td_twr_sensor", bx, bz, 0)
        stage = "STEALTH_CHECK_SENSOR_POST"
        stageStartFrame = frame
        return
    end

    if stage == "STEALTH_CHECK_SENSOR_POST" and frame >= stageStartFrame + 25 then
        local ghostCloakedAfterSensor = true
        if stealthUid2 and Spring.ValidUnitID(stealthUid2) then
            ghostCloakedAfterSensor = Spring.GetUnitIsCloaked(stealthUid2) == true
            Spring.DestroyUnit(stealthUid2, false, true)
        end
        stealthUid2 = nil

        Spring.Echo(string.format(
            "TDV_STEALTH cloakedNearLlt=%s revealedParamNearLlt=%d junoOk=%s cloakedAfterJuno=%s speedBeforeJuno=%.2f speedAfterJuno=%.2f ghostCloakedBeforeSensor=%s ghostCloakedAfterSensor=%s",
            tostring(cloakedNearLlt),
            revealedParamNearLlt,
            tostring(junoOk),
            tostring(cloakedAfterJuno),
            stealthPreJunoSpeed,
            speedAfterJuno,
            tostring(ghostCloakedBeforeSensor),
            tostring(ghostCloakedAfterSensor)
        ))

        -- Prepare Stage 5: EMP Strike test
        clearAllPlayerTowers()
        empCreeps = {}
        local ud = UnitDefNames["zzz_td_crp_stout"]
        for i = 1, 3 do
            local ex, ez = td.GridToWorld(10.0 + (i - 2) * 0.3, 4.0)
            local ey = Spring.GetGroundHeight(ex, ez)
            td.spawningTdUnit = true
            local u = Spring.CreateUnit(ud.id, ex, ey, ez, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if u then
                empCreeps[#empCreeps + 1] = u
            end
        end
        stage = "EMP_TEST"
        stageStartFrame = frame
        return
    end

    if stage == "EMP_TEST" and frame >= stageStartFrame + 5 then
        local ex, ez = td.GridToWorld(10.0, 4.0)
        local readyBefore = tonumber(Spring.GetGameRulesParam("td_emp_ready_frame") or 0)
        local ok, affected = td.CastAbility("emp", ex, ez)
        local readyAfter = tonumber(Spring.GetGameRulesParam("td_emp_ready_frame") or 0)
        local maxPara = 0
        local refMaxHp = 0
        for i = 1, #empCreeps do
            local u = empCreeps[i]
            if Spring.ValidUnitID(u) then
                local _, mhp, para = Spring.GetUnitHealth(u)
                if (para or 0) > maxPara then
                    maxPara = para or 0
                    refMaxHp = mhp or 0
                end
                Spring.DestroyUnit(u, false, true)
            end
        end
        empCreeps = {}

        Spring.Echo(string.format(
            "TDV_EMP ok=%s affected=%d paraDmg=%.1f maxHp=%.1f readyBefore=%d readyAfter=%d frame=%d",
            tostring(ok), tonumber(affected) or 0, maxPara, refMaxHp, readyBefore, readyAfter, frame
        ))

        -- Stage 5b: Walking Juggernaut + Titan COB script test (verifies ZERO COBThread::ShowError / DETONATE_WEAPON)
        clearAllPlayerTowers()
        clearAllCreeps()
        local jx, jz = td.GridToWorld(5.5, 4.0)
        local jy = Spring.GetGroundHeight(jx, jz)
        local jUd = UnitDefNames["zzz_td_crp_juggernaut"]
        if jUd then
            td.spawningTdUnit = true
            juggUid = Spring.CreateUnit(jUd.id, jx, jy, jz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if juggUid then
                Spring.SetUnitMaxHealth(juggUid, 50000)
                Spring.SetUnitHealth(juggUid, 50000)
                juggStart = { x = jx, z = jz }
                local tx, tz = td.GridToWorld(24.0, 4.0)
                Spring.GiveOrderToUnit(juggUid, CMD.MOVE, { tx, Spring.GetGroundHeight(tx, tz), tz }, 0)
            end
        end
        local tx0, tz0 = td.GridToWorld(8.5, 4.0)
        local ty0 = Spring.GetGroundHeight(tx0, tz0)
        local tUd = UnitDefNames["zzz_td_crp_titan"]
        if tUd then
            td.spawningTdUnit = true
            titanUid = Spring.CreateUnit(tUd.id, tx0, ty0, tz0, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if titanUid then
                Spring.SetUnitMaxHealth(titanUid, 50000)
                Spring.SetUnitHealth(titanUid, 50000)
                titanStart = { x = tx0, z = tz0 }
                local tx, tz = td.GridToWorld(24.0, 4.0)
                Spring.GiveOrderToUnit(titanUid, CMD.MOVE, { tx, Spring.GetGroundHeight(tx, tz), tz }, 0)
            end
        end
        stage = "BOSS_WALK_COB"
        stageStartFrame = frame
        return
    end

    if stage == "BOSS_WALK_COB" and frame >= stageStartFrame + 95 then
        local juggDist = 0
        local titanDist = 0
        local juggOk = false
        local titanOk = false
        if juggUid and Spring.ValidUnitID(juggUid) and not Spring.GetUnitIsDead(juggUid) then
            local x, _, z = Spring.GetUnitPosition(juggUid)
            if x and z and juggStart then
                juggDist = math.sqrt((x - juggStart.x) ^ 2 + (z - juggStart.z) ^ 2)
                juggOk = true
            end
            Spring.DestroyUnit(juggUid, false, true)
        end
        juggUid = nil
        if titanUid and Spring.ValidUnitID(titanUid) and not Spring.GetUnitIsDead(titanUid) then
            local x, _, z = Spring.GetUnitPosition(titanUid)
            if x and z and titanStart then
                titanDist = math.sqrt((x - titanStart.x) ^ 2 + (z - titanStart.z) ^ 2)
                titanOk = true
            end
            Spring.DestroyUnit(titanUid, false, true)
        end
        titanUid = nil

        Spring.Echo(string.format(
            "TDV_BOSS_COB juggOk=%s titanOk=%s juggDist=%.1f titanDist=%.1f",
            tostring(juggOk), tostring(titanOk), juggDist, titanDist
        ))

        -- Stage 5c: AA vs Twin Guard damage against Flying Fortress (zzz_td_crp_dragon)
        clearAllPlayerTowers()
        clearAllCreeps()
        local twX, twZ = td.GridToWorld(12.5, 5.5)
        aaTwinUid = td.BuildTower("zzz_td_twr_twin", twX, twZ, 0)
        local dUd = UnitDefNames["zzz_td_crp_dragon"]
        if dUd then
            local dx, dz = td.GridToWorld(11.5, 4.0)
            local dy = Spring.GetGroundHeight(dx, dz)
            td.spawningTdUnit = true
            aaDragonUid = Spring.CreateUnit(dUd.id, dx, dy, dz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if aaDragonUid then
                Spring.SetUnitMaxHealth(aaDragonUid, 50000)
                Spring.SetUnitHealth(aaDragonUid, 50000)
                local mx, mz = td.GridToWorld(14.5, 4.0)
                Spring.GiveOrderToUnit(aaDragonUid, CMD.MOVE, { mx, Spring.GetGroundHeight(mx, mz), mz }, 0)
            end
        end
        stage = "AA_TEST_TWIN"
        stageStartFrame = frame
        return
    end

    if stage == "AA_TEST_TWIN" and ((twinHits >= 3 and frame >= stageStartFrame + 20) or frame >= stageStartFrame + 180) then
        if aaDragonUid and Spring.ValidUnitID(aaDragonUid) then
            Spring.DestroyUnit(aaDragonUid, false, true)
        end
        aaDragonUid = nil
        clearAllPlayerTowers()
        aaTwinUid = nil

        local fx, fz = td.GridToWorld(12.5, 6.0)
        aaFlakUid = td.BuildTower("zzz_td_twr_flak", fx, fz, 0)
        local dUd = UnitDefNames["zzz_td_crp_dragon"]
        if dUd then
            local dx, dz = td.GridToWorld(10.5, 4.0)
            local dy = Spring.GetGroundHeight(dx, dz)
            td.spawningTdUnit = true
            aaDragonUid = Spring.CreateUnit(dUd.id, dx, dy, dz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if aaDragonUid then
                Spring.SetUnitMaxHealth(aaDragonUid, 50000)
                Spring.SetUnitHealth(aaDragonUid, 50000)
                local mx, mz = td.GridToWorld(15.5, 4.0)
                Spring.GiveOrderToUnit(aaDragonUid, CMD.MOVE, { mx, Spring.GetGroundHeight(mx, mz), mz }, 0)
            end
        end
        stage = "AA_TEST_FLAK"
        stageStartFrame = frame
        return
    end

    if stage == "AA_TEST_FLAK" and ((flakHits >= 2 and frame >= stageStartFrame + 20) or frame >= stageStartFrame + 180) then
        if aaDragonUid and Spring.ValidUnitID(aaDragonUid) then
            Spring.DestroyUnit(aaDragonUid, false, true)
        end
        aaDragonUid = nil
        clearAllPlayerTowers()
        aaFlakUid = nil

        local cx, cz = td.GridToWorld(12.5, 6.0)
        aaCirUid = td.BuildTower("zzz_td_twr_cir", cx, cz, 0)
        local dUd = UnitDefNames["zzz_td_crp_dragon"]
        if dUd then
            local dx, dz = td.GridToWorld(10.5, 4.0)
            local dy = Spring.GetGroundHeight(dx, dz)
            td.spawningTdUnit = true
            aaDragonUid = Spring.CreateUnit(dUd.id, dx, dy, dz, 1, td.creepTeam or 1, false)
            td.spawningTdUnit = false
            if aaDragonUid then
                Spring.SetUnitMaxHealth(aaDragonUid, 50000)
                Spring.SetUnitHealth(aaDragonUid, 50000)
                local mx, mz = td.GridToWorld(15.5, 4.0)
                Spring.GiveOrderToUnit(aaDragonUid, CMD.MOVE, { mx, Spring.GetGroundHeight(mx, mz), mz }, 0)
            end
        end
        stage = "AA_TEST_CIR"
        stageStartFrame = frame
        return
    end

    if stage == "AA_TEST_CIR" and ((cirHits >= 2 and frame >= stageStartFrame + 20) or frame >= stageStartFrame + 180) then
        if aaDragonUid and Spring.ValidUnitID(aaDragonUid) then
            Spring.DestroyUnit(aaDragonUid, false, true)
        end
        aaDragonUid = nil
        clearAllPlayerTowers()
        aaCirUid = nil

        local dUd = UnitDefNames["zzz_td_crp_dragon"]
        local armordef = (dUd and dUd.customParams and dUd.customParams.armordef) or "none"
        Spring.Echo(string.format(
            "TDV_AA_VS_TWIN dragonArmordef=%s twinHits=%d twinMaxHit=%.1f twinAvgHit=%.1f flakHits=%d flakMaxHit=%.1f flakAvgHit=%.1f cirHits=%d cirMaxHit=%.1f cirAvgHit=%.1f",
            tostring(armordef),
            twinHits, twinMaxHit, (twinHits > 0 and (twinTotalDmg / twinHits) or 0),
            flakHits, flakMaxHit, (flakHits > 0 and (flakTotalDmg / flakHits) or 0),
            cirHits, cirMaxHit, (cirHits > 0 and (cirTotalDmg / cirHits) or 0)
        ))

        -- Stage 6: Prep-mode toggle test
        td.SetPrepMode("timed")
        local timedMode = tostring(Spring.GetGameRulesParam("td_prep_mode") or "")
        local timedFrames = tonumber(Spring.GetGameRulesParam("td_prep_remaining_frames") or 0)
        td.SetPrepMode("manual")
        local manualMode = tostring(Spring.GetGameRulesParam("td_prep_mode") or "")
        Spring.Echo(string.format("TDV_PREP_SET timedMode=%s timedFrames=%d manualMode=%s", timedMode, timedFrames, manualMode))
        stage = "PREP_HOLD_WAIT"
        stageStartFrame = frame
        return
    end

    if stage == "PREP_HOLD_WAIT" and frame >= stageStartFrame + 130 then
        local stateBeforeSend = tostring(Spring.GetGameRulesParam("td_state") or "")
        local waveBeforeSend = tonumber(Spring.GetGameRulesParam("td_wave") or 0)
        local sendOk = td.SendWaveNow()
        local stateAfterSend = tostring(Spring.GetGameRulesParam("td_state") or "")
        local waveAfterSend = tonumber(Spring.GetGameRulesParam("td_wave") or 0)

        Spring.Echo(string.format(
            "TDV_PREP_TOGGLE manualHeld=%s waveBeforeSend=%d sendOk=%s stateAfterSend=%s waveAfterSend=%d",
            tostring(stateBeforeSend == "PREP" and waveBeforeSend == 1),
            waveBeforeSend,
            tostring(sendOk),
            stateAfterSend,
            waveAfterSend
        ))

        -- Stage 7: Wait for uncontested Wave 2 (14 Pawns vs 8 lives) to leak and trigger DEFEAT
        stage = "LEAK_DEFEAT_WAIT"
        stageStartFrame = frame
        return
    end

    if stage == "LEAK_DEFEAT_WAIT" then
        local curState = tostring(Spring.GetGameRulesParam("td_state") or "")
        local lives = tonumber(Spring.GetGameRulesParam("td_lives") or -1)
        local leaks = tonumber(Spring.GetGameRulesParam("td_stats_leaks") or 0)
        local alive = tonumber(Spring.GetGameRulesParam("td_creeps_alive") or 0)
        if curState == "DEFEAT" then
            if not defeatObservedFrame then
                defeatObservedFrame = frame
            elseif frame >= defeatObservedFrame + 15 then
                Spring.Echo(string.format(
                    "TDV_LEAK_DEFEAT state=%s lives=%d leaks=%d creepsAlive=%d frame=%d",
                    curState, lives, leaks, alive, frame
                ))
                Spring.Echo("TDV_RECAP " .. tostring(Spring.GetGameRulesParam("td_recap")))
                finishRun(frame, "ok")
            end
        elseif frame > stageStartFrame + 14000 then
            Spring.Echo(string.format(
                "TDV_LEAK_DEFEAT state=%s lives=%d leaks=%d creepsAlive=%d frame=%d",
                curState, lives, leaks, alive, frame
            ))
            finishRun(frame, "leak_timeout")
        end
    end
end
`;
}

export function renderTelemetryWidgetVerifierLua() {
  return `function widget:GetInfo()
    return {
        name = "TD Verify Telemetry Helper",
        desc = "Ephemeral LuaUI verifier exercising gui_wr_bug_report.lua inside TD Clean Mode",
        author = "Within Reason",
        date = "2026",
        license = "GNU GPL, v2 or later",
        layer = 900,
        handler = true,
        enabled = true,
    }
end

local ran = false

function widget:GameFrame(frame)
    if ran or frame < 35 then
        return
    end
    ran = true

    widgetHandler:ConfigureLayout("directoreasy")
    local bugWidget = nil
    if widgetHandler and type(widgetHandler.widgets) == "table" then
        for i = 1, #widgetHandler.widgets do
            local w = widgetHandler.widgets[i]
            if w and w.whInfo and w.whInfo.name == "Within Reason Bug Reporter" then
                bugWidget = w
                break
            end
        end
    end

    local survived = (bugWidget ~= nil)
    local hasWg = (WG ~= nil and WG.WR_BugReport ~= nil)
    local hasTestErr = false
    local errCount = 0
    local selfTestOk = false
    local payloadBytes = 0
    local reportCount = 0

    if bugWidget and type(bugWidget.AddConsoleLine) == "function" then
        bugWidget:AddConsoleLine("Error: COBThread test failure", 0)
    end

    if hasWg and type(WG.WR_BugReport.getRecentErrors) == "function" then
        local errs = WG.WR_BugReport.getRecentErrors() or {}
        errCount = #errs
        for i = 1, #errs do
            if errs[i] == "Error: COBThread test failure" then
                hasTestErr = true
                break
            end
        end
    end

    if hasWg and type(WG.WR_BugReport.triggerSelfTest) == "function" then
        local res = WG.WR_BugReport.triggerSelfTest({
            category = "bug",
            note = "td-verify telemetry check",
            submit = true,
        })
        if type(res) == "table" then
            selfTestOk = (res.ok == true)
            payloadBytes = tonumber(res.payloadBytes) or 0
            reportCount = tonumber(res.reportCount) or 0
        end
    end

    Spring.Echo(string.format(
        "TDV_WR_WIDGET_CHECK survived=%s hasWg=%s errCount=%d hasTestErr=%s selfTestOk=%s payloadBytes=%d reportCount=%d",
        tostring(survived),
        tostring(hasWg),
        errCount,
        tostring(hasTestErr),
        tostring(selfTestOk),
        payloadBytes,
        reportCount
    ))
end
`;
}
