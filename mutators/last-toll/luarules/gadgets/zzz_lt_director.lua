function gadget:GetInfo()
    return {
        name = "The Forty-First Answer",
        desc = "Cooperative Order campaign and mission objectives",
        author = "Within Reason", license = "GPL-2.0-or-later", layer = 100, enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then return false end
local options = Spring.GetModOptions()
if tostring(options.lt_enabled) ~= "1" then return false end
local mission = tonumber(options.lt_mission)
local enemy = tonumber(options.lt_enemy_team)
local defenders = Spring.GetTeamList(0)
local path = "luarules/configs/zzz_lt_"
local Enemy = VFS.Include(path .. "enemy.lua")
local layout = VFS.Include(path .. "layouts.lua")[mission]
local scenario = VFS.Include(path .. "act" .. math.ceil(mission / 3) .. ".lua")[mission]
local timing = VFS.Include(path .. "timing.lua")[mission]
local INTRO, PLAY, WON, LOST = 1, 2, 3, 4
local phase, since, frame = INTRO, 1, 0
local ai, update, resigned, endFrame
local guarded, scripted, commanders, votes = {}, {}, {}, {}
local published, visibility = {}, {public = true}
local m = {layout = layout, teams = defenders, enemy = enemy, stage = 1, time = 0}
local function publish(key, value)
    if published[key] ~= value then
        Spring.SetGameRulesParam("lt_" .. key, value, visibility)
        published[key] = value
    end
end

local function transition(nextPhase)
    phase, since = nextPhase, frame
    publish("phase", phase)
    publish("since", since)
end

-- The objective clock runs only during play, including a contested hold.
-- Measure from the actual transition, even before the next HUD refresh.
local stageSeconds, stageSince = {}, nil
local function reportProgress()
    if not (GG and GG.WR_EmitCampaign) then return end
    if stageSince then stageSeconds[m.stage] = math.floor((frame - stageSince) / 30) end
    local failure = phase == LOST and (resigned and "resigned" or "commanders") or nil
    GG.WR_EmitCampaign(stageSeconds, phase == WON and m.stage or m.stage - 1, failure)
end

local function finish(result)
    if endFrame then return end
    transition(result)
    if ai then ai:stop() end
    local duration = result == LOST and 6 or timing.victory
    endFrame = frame + duration * 30
    reportProgress()
end

function m.win() finish(WON) end
function m.mid()
    if published.mid == 0 then publish("mid", frame) end
end
function m.line(index)
    if index > published.line then
        publish("line", index)
        publish("lineframe", frame)
    end
end
function m.raid(lane, delay, role) ai:raid(lane, delay, role) end

-- Only the first valid allied request for the displayed action can take effect.
-- Refresh the revision even when a new stage reuses an identical button label.
local revision, markerCount = 0, 0
local function buttons(first, second)
    revision = revision + 1
    publish("revision", revision)
    publish("action", first)
    publish("action2", second)
end
function m.advance()
    stageSeconds[m.stage] = math.floor((frame - stageSince) / 30)
    stageSince = frame
    m.stage = m.stage + 1
    m.action = nil
    buttons("", "")
end
function m.show(order, hint, progress, first, second, requiredUnit)
    publish("requiredUnit", requiredUnit or "")
    publish("stage", m.stage)
    publish("order", order)
    publish("hint", hint or "")
    publish("progress", progress or "")
    first, second = first or "", second or ""
    if published.action ~= first or published.action2 ~= second then buttons(first, second) end
end
function m.mark(point, label, radius, kind)
    if not point then return end
    markerCount = markerCount + 1
    publish("x" .. markerCount, math.floor(point[1]))
    publish("z" .. markerCount, math.floor(point[2]))
    publish("label" .. markerCount, label)
    publish("radius" .. markerCount, radius or 120)
    publish("kind" .. markerCount, kind or "target")
end

function m.offset(p, dx, dz) return {p[1]+dx,p[2]+dz} end
function m.pos(id)
    if id then
        local x, _, z = Spring.GetUnitPosition(id)
        if x then return {x,z} end
    end
end
function m.near(id, p, radius)
    local at = m.pos(id)
    return at and (at[1]-p[1])^2 + (at[2]-p[2])^2 <= radius^2
end
function m.hp(id)
    if not id then return 0 end
    local hp, maximum = Spring.GetUnitHealth(id)
    return hp and hp / maximum or 0
end
function m.guard(id, value)
    if not id then return end
    guarded[id] = value or nil
    -- An invulnerable story object must not absorb every automatic shot.
    if Spring.GetUnitAllyTeam(id) == 0 then
        Spring.SetUnitNeutral(id, value == true)
    end
end
function m.spawn(name, p, team, fraction)
    local x, z = p[1], p[2]
    local id = Spring.CreateUnit(name, x, Spring.GetGroundHeight(x,z), z, 0, team or defenders[1])
    if id and fraction then
        local _, maximum = Spring.GetUnitHealth(id)
        Spring.SetUnitHealth(id, maximum * fraction)
    end
    return id
end
function m.story(key, p, fraction)
    local id = m.spawn("zzz_lt_" .. key, p, nil, fraction)
    if id then
        m.guard(id, true)
        scripted[id] = key
        Spring.SetUnitAlwaysVisible(id, true)
    end
    return id
end
-- The most advanced site is the useful one to locate in co-op. A finished
-- building on any allied team always takes precedence over a blueprint.
function m.construction(key, p, radius)
    local site, progress = nil, 0
    local def = UnitDefNames["zzz_votive_" .. key]
    for _, team in ipairs(defenders) do
        for _, id in ipairs(Spring.GetTeamUnitsByDefs(team, def.id)) do
            if not p or m.near(id,p,radius) then
                local fraction = select(5,Spring.GetUnitHealth(id))
                if fraction == 1 then return id, 1 end
                if fraction and (not site or fraction > progress) then
                    site, progress = id, fraction
                end
            end
        end
    end
    return site, progress
end

function m.built(key, p, radius)
    local id, progress = m.construction(key, p, radius)
    if progress == 1 then return id end
end

function m.move(id, p)
    Spring.GiveOrderToUnit(id, CMD.MOVE, {p[1],Spring.GetGroundHeight(p[1],p[2]),p[2]}, 0)
end

-- Scripted transports can never be marooned behind a friendly wall. Wait for
-- pathfinding first and recover only if they have stopped making progress.
local trips = {}
function m.travel(id, p, radius)
    if m.near(id,p,radius or 160) then trips[id] = nil return true end
    local pos = m.pos(id)
    if not pos then return false end
    local trip = trips[id]
    if not trip or trip.x ~= p[1] or trip.z ~= p[2] then
        trip = {x=p[1],z=p[2],next=0,at=pos,since=frame}
        trips[id] = trip
    end
    if not m.near(id,trip.at,64) then trip.since, trip.at = frame, pos end
    if frame - trip.since >= 900 then
        Spring.SetUnitPosition(id,p[1],p[2])
        trip.since = frame
    elseif frame >= trip.next then
        m.move(id,p)
        trip.next = frame + 150
    end
    return false
end

-- A clear ring and a live ground escort are separate conditions.
function m.clear(p, radius)
    local friendly = false
    for _, id in ipairs(Spring.GetUnitsInCylinder(p[1],p[2],radius)) do
        local def = UnitDefs[Spring.GetUnitDefID(id)]
        if def and not def.canFly then
            if Spring.GetUnitTeam(id) == enemy then return false,false end
            if Spring.GetUnitAllyTeam(id) == 0 and not def.isBuilding and not scripted[id]
                and def.speed > 0 and select(5,Spring.GetUnitHealth(id)) == 1 then friendly = true end
        end
    end
    return true, friendly
end
local holds = {}
function m.secure(key, p, radius, seconds)
    local elapsed = holds[key] or 0
    if elapsed < seconds then
        local clear, friendly = m.clear(p,radius)
        if friendly and clear then elapsed = elapsed + 0.5 end
        holds[key] = elapsed
    end
    return elapsed >= seconds, elapsed
end

function gadget:Initialize()
    local foes = Spring.GetTeamList(1)
    if #defenders < 1 or #defenders > 2 or #foes ~= 1 or foes[1] ~= enemy
        or enemy == Spring.GetGaiaTeamID() or not select(4,Spring.GetTeamInfo(enemy,false)) then
        Spring.Echo("[Last Toll] Invalid campaign roster")
        gadgetHandler:RemoveGadget(self)
        return
    end
    gadgetHandler:RegisterAllowCommand(CMD.ANY)
    Spring.SetGameRulesParam("ainame_" .. enemy, "The Assessor", visibility)
    publish("mission", mission)
    publish("stage", 1)
    publish("phase", phase)
    publish("since", since)
    publish("mid", 0)
    publish("line", 0)
    publish("count", 0)
    buttons("", "")
end
function gadget:AllowUnitCreation(def, builder, team)
    return team ~= enemy or not UnitDefs[def].customParams.iscommander
end
function gadget:AllowUnitTransfer(id, def, from, to)
    return from ~= enemy and to ~= enemy
end
function gadget:AllowCommand(id, def, team, cmd, params, opts, tag, synced)
    if phase ~= PLAY and not synced then return false end
    if guarded[id] and cmd == CMD.SELFD then return false end
    if scripted[id] then
        if not synced and scripted[id] ~= "jack" and scripted[id] ~= "sister" then return false end
    end
    if (cmd == CMD.RECLAIM or cmd == CMD.CAPTURE or cmd == CMD.LOAD_UNITS)
        and #params == 1 and guarded[params[1]] then return false end
    return true
end
function gadget:AllowUnitBuildStep(builder, team, id, def, part)
    return part >= 0 or not guarded[id]
end
function gadget:UnitFinished(id, def, team)
    if UnitDefs[def].customParams.iscommander and Spring.GetUnitAllyTeam(id) == 0 then
        commanders[id] = true
    end
end
function gadget:UnitDestroyed(id, def, team)
    commanders[id], scripted[id], guarded[id], trips[id] = nil, nil, nil, nil
    if ai and team == enemy then ai:lost(id) end
end
function gadget:UnitPreDamaged(id, def, team, damage)
    local guard = guarded[id]
    if guard == true or phase ~= PLAY then return 0, 0 end
    if guard then
        local hp, maximum = Spring.GetUnitHealth(id)
        return math.min(damage, math.max(0, hp - maximum * guard)), 0
    end
    return damage
end

local function eligible(player)
    local _, active, spectator, team, ally = Spring.GetPlayerInfo(player, false)
    return active and not spectator and ally == 0 and team ~= enemy
end
function gadget:RecvLuaMsg(msg, player)
    if msg:sub(1,3) ~= "lt:" or not eligible(player) then return false end
    if phase == INTRO and msg == "lt:skip" then votes[player] = true return true end
    if phase ~= PLAY or m.action then return false end
    local rev, index = msg:match("^lt:act:(%d+):([12])$")
    if tonumber(rev) ~= revision or published[index == "1" and "action" or "action2"] == "" then
        return false
    end
    m.action = tonumber(index)
    return true
end
function gadget:PlayerChanged(player)
    if endFrame or frame < 1 then return end
    local _, active, spec = Spring.GetPlayerInfo(player,false)
    if not active or not spec then return end
    for _, id in ipairs(Spring.GetPlayerList()) do
        if not select(3,Spring.GetPlayerInfo(id,false)) then return end
    end
    resigned = true
end

local function ready()
    local yes, total = 0, 0
    for _, id in ipairs(Spring.GetPlayerList()) do
        if eligible(id) then
            total = total + 1
            if votes[id] then yes = yes + 1 end
        end
    end
    publish("voters", total)
    publish("votes", yes)
    return total > 0 and total == yes
end

local function start()
    transition(PLAY)
    stageSince = frame
    ai = Enemy.new(mission, layout, enemy, #defenders)
    for _, team in ipairs(defenders) do
        Spring.SetTeamResource(team,"ms", 4000)
        Spring.SetTeamResource(team,"es", 15000)
        Spring.AddTeamResource(team,"metal", mission > 3 and 3000 or 1000)
        Spring.AddTeamResource(team,"energy", 7000)
    end
    Spring.SetTeamResource(enemy,"es",100000)
    update = scenario(m)
end
function gadget:GameFrame(now)
    frame = now
    if frame < 1 then return end
    if endFrame then
        if frame == endFrame then Spring.GameOver({phase == WON and 0 or 1}) end
        return
    end
    if frame == 1 then
        for _, id in ipairs(Spring.GetTeamUnits(enemy)) do Spring.DestroyUnit(id,false,true) end
    end
    if resigned or (frame > 1 and not next(commanders)) then finish(LOST) return end
    if phase == INTRO then
        if not ready() and frame - since < timing.intro * 30 then return end
        start()
    end
    local elapsed = frame - since
    ai:tick(elapsed,m.stage)
    if elapsed % 30 == 0 then
        for _, team in ipairs(defenders) do
            Spring.AddTeamResource(team,"metal",2)
            Spring.AddTeamResource(team,"energy",35)
        end
        Spring.AddTeamResource(enemy,"energy",10000)
    end
    if elapsed % 15 ~= 0 then return end
    m.time, markerCount = elapsed / 30, 0
    local previousStage = m.stage
    update()
    -- Keep useful progress for interrupted games and emit a complete
    -- snapshot on every milestone even if a prior message was missed.
    if not endFrame and (elapsed % 900 == 0 or m.stage ~= previousStage) then reportProgress() end
    if m.action then
        -- A double-click must never dispatch a second order from an outdated panel.
        buttons("", "")
        m.action = nil
    end
    publish("count",markerCount)
end
