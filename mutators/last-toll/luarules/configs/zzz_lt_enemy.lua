-- Cortex field orders. Only squads we muster here belong to this controller.
-- The director retains command of emplacements, story pieces and the Assessor.
local Enemy = {}
Enemy.__index = Enemy
local fps = Game.gameSpeed
local public = { public = true }

-- Only the Switchback keeps sending patrols until dispatch. Story-triggered
-- responses use a separate budget even when both crossings are under attack.
local patrols = {
    {"probe", "probe", "probe"},
    {"column", "air", "column", "flank"},
    {"flank", "flank", "column", "flank", "column"},
    {"sea", "air", "sea", "sea", "air"},
    {"column", "flank", "tank", "column", "flank"},
    {"air", "air", "air", "air"},
    {"tank", "siege", "tank", "column", "siege", "tank"},
    {"tank", "siege", "tank", "siege", "tank", "siege", "tank"},
    {"column", "tank", "flank", "column", "tank", "siege"},
}
local formations = {
    probe = {"corak", "corak"},
    column = {"corak", "corthud", "corak", "corstorm"},
    flank = {"corfav", "corgator", "corgator"},
    intercept = {"corgator", "corthud", "corstorm", "corak"},
    tank = {"corraid", "corraid", "corlevlr", "corgator"},
    siege = {"corfav", "corraid", "corwolv", "corraid", "corwolv"},
    air = {"corape"},
    patrol = {"corveng", "corveng"},
    sea = {"coresupp", "corpship"},
    torpedo = {"corsub", "corsub"},
}

local function distance(a, b)
    return (a[1] - b[1])^2 + (a[2] - b[2])^2
end

local function position(id)
    local x, _, z = Spring.GetUnitPosition(id)
    if x then return {x, z} end
end

local function goal(p)
    return {p[1], math.max(0, Spring.GetGroundHeight(p[1], p[2])), p[2]}
end

-- Only public landmarks are known at dispatch. Select the approach from
-- mission progress, never by looking up hidden player units.
local function route(self, lane, role)
    local l, m, stage = self.layout, self.mission, self.stage
    local flank = lane == 1 and l.a or l.b
    if m == 1 then return stage == 3 and {l.c} or {flank, l.c} end
    if m == 2 then
        if role == "intercept" then return {l.c} end
        return {flank, stage == 3 and l.c or l.d}
    end
    if m == 3 then return stage == 3 and {l.c} or {flank, l.d} end
    if m == 4 then
        if role == "air" then return {l.a, l.b} end
        return {l.b, l.e}
    end
    if m == 5 then return {flank, l.c} end
    if m == 6 then return {flank, l.c, flank, l.d} end
    if m == 7 then
        -- The northern column cuts the junction while the south goes
        -- through the old archive route behind the Clerk.
        if stage == 3 then return lane == 1 and {l.d} or {l.c, l.d} end
        return {flank, l.c}
    end
    if m == 8 then return {flank, l.c} end
    return stage == 2 and {l.c} or {flank, l.d}
end

local function origin(self, lane, role)
    if role == "intercept" then
        -- Clear ground northeast of the Fare House, outside the arrival ring.
        local depot = self.layout.c
        return {depot[1] + 400, depot[2] - 400}
    end
    if role == "sea" or role == "torpedo" then
        local bay = self.layout.b
        return {bay[1] + 400, bay[2] + (lane == 1 and -850 or 850)}
    end
    return self.layout["raid" .. lane]
end

local function publish(self, lane)
    local plan, key = self.pending[lane][1], "lt_raid" .. lane
    Spring.SetGameRulesParam(key .. "_x", plan and plan.origin[1] or 0, public)
    Spring.SetGameRulesParam(key .. "_z", plan and plan.origin[2] or 0, public)
    Spring.SetGameRulesParam(key, plan and plan.due or 0, public)
end

function Enemy.new(mission, layout, enemyTeam, humansCount)
    local _, _, _, _, _, ally = Spring.GetTeamInfo(enemyTeam, false)
    local self = setmetatable({
        mission = mission, layout = layout, team = enemyTeam, ally = ally,
        coop = humansCount == 2, duo = humansCount == 2, stage = 1, scheduled = 0, serial = 0,
        pending = {{}, {}}, squads = {}, members = {}, count = 0,
        nextPatrol = (mission == 1 and 210 or mission == 2 and 60 or 120) * fps,
        earliest = 0,
    }, Enemy)
    publish(self, 1)
    publish(self, 2)
    return self
end

-- Stagger solo columns even if two buildings finish on the same frame.
-- Never move a published deadline, and avoid banking waves at the unit cap.
function Enemy:raid(lane, delaySeconds, role)
    if self.stopped then return end
    local m = self.mission
    role = role or patrols[m][1]
    if m == 4 and role ~= "air" and role ~= "torpedo" then role = "sea" end
    if m == 6 then role = "air" end
    local queue = self.pending[lane]
    if #queue >= 2 then return end
    local due = Spring.GetGameFrame() + delaySeconds * fps
    if not self.duo or m == 1 then due = math.max(due, self.earliest) end
    if #queue > 0 then due = math.max(due, queue[#queue].due + 20 * fps) end
    self.earliest = math.max(self.earliest, due + (m == 1 and 30 or 24) * fps)
    local plan = {due = due, role = role, origin = origin(self, lane, role)}
    queue[#queue + 1] = plan
    if #queue == 1 then publish(self, lane) end
    return plan
end

-- Keep the plotted gate fixed. If blocked, try adjacent valid footprints
-- within the same gate, then forfeit the member instead of piling up retries.
local function recruit(self, squad, name, index)
    local def = UnitDefNames[name]
    if not def then return end
    local stride = self.mission == 4 and 100 or 60
    for attempt = 0, 8 do
        local slot = (index + attempt) % 9
        local x = squad.home[1] + (slot % 3 - 1) * stride
        local z = squad.home[2] + (math.floor(slot / 3) - 1) * stride
        local y = Spring.GetGroundHeight(x, z)
        if (def.canFly or Spring.TestMoveOrder(def.id, x, y, z, 0, 0, 0, true, true))
                and #Spring.GetUnitsInCylinder(x, z, stride * 0.7) == 0 then
            local id = Spring.CreateUnit(def.id, x, def.canFly and math.max(0, y) + 140 or math.max(0, y), z, 0, self.team)
            if not id then return end
            local member = {id = id, scout = name == "corfav"}
            squad.units[#squad.units + 1] = member
            self.members[id] = member
            self.count = self.count + 1
            return
        end
    end
end

local function order(member, cmd, args, key)
    if member.key ~= key or not Spring.GetUnitCurrentCommand(member.id) then
        Spring.GiveOrderToUnit(member.id, cmd, args, 0)
        member.key = key
    end
end

local function patrolCap(self)
    return self.duo and 14 or 8
end

local function muster(self, plan, lane, frame)
    -- Keep a second column in reserve for stage transitions. Retiring
    -- squads still count towards the limit until destroyed.
    -- A Switchback disconnect can leave fourteen patrol units on the map.
    -- Size the new squads for solo, but keep both dispatch slots available.
    local reserve = (self.duo or self.mission == 2 and self.coop) and 24 or 16
    local cap = plan.patrol and patrolCap(self) or reserve
    local available = math.min(cap - self.count,
        Spring.GetTeamMaxUnits(self.team) - Spring.GetTeamUnitCount(self.team) - 12)
    if available <= 0 then return end
    if plan.role == "sea" and self.stage == 3 then plan.role = "torpedo" end
    if self.mission == 6 and self.stage == 3 then plan.role = "patrol" end
    local roster = formations[plan.role]
    self.serial = self.serial + 1
    local squad = {
        units = {}, home = plan.origin, waypoints = route(self, lane, plan.role),
        step = 1, role = plan.role, born = frame, patrol = plan.patrol,
        check = frame + 1 + self.serial % fps, sample = frame + 5 * fps,
    }
    local extra = self.duo and (plan.role ~= "air" or self.mission == 2) and 1 or 0
    for i = 1, math.min(available, #roster + extra) do
        recruit(self, squad, roster[(i - 1) % #roster + 1], i)
    end
    squad.strength = #squad.units
    if squad.strength == 0 then return end
    self.squads[#self.squads + 1] = squad
    for _, member in ipairs(squad.units) do
        order(member, CMD.FIGHT, goal(squad.waypoints[1]), 1)
    end
end

-- Synced queries can see through fog. Check current Cortex vision before
-- reading a contact's position, health or identity. A surviving scout lets
-- siege guns focus; losing it leaves the column with ordinary attack-move.
local function sight(self, squad, p)
    -- Tutorial probes take the marked road and never chase a constructor.
    if squad.role == "probe" then return end
    if squad.role == "siege" and not squad.units[1].scout then return end
    local contacts = Spring.GetUnitsInCylinder(p[1], p[2], 680)
    table.sort(contacts)
    local target, last, best
    for _, id in ipairs(contacts) do
        local los = Spring.GetUnitLosState(id, self.ally)
        if los and los.los and Spring.GetUnitAllyTeam(id) == 0 then
            local def = UnitDefs[Spring.GetUnitDefID(id)]
            local story = def.name:match("^zzz_lt_")
            -- Turnspit runs under protection. Its escorts are fair targets.
            local at = def.name ~= "zzz_lt_train" and position(id)
            if at and (not story or not def.isBuilding) and (squad.role == "patrol") == (def.canFly == true) then
                local score = distance(p, at) - (story and 680^2 or 0)
                if not best or score < best then target, last, best = id, at, score end
            end
        end
    end
    return target, last
end

local function withdraw(squad)
    squad.retired = true
    for _, member in ipairs(squad.units) do
        order(member, CMD.MOVE, goal(squad.home), "return")
    end
end

local function advance(self, squad, frame)
    for i = #squad.units, 1, -1 do
        local member = squad.units[i]
        if self.members[member.id] ~= member or Spring.GetUnitTeam(member.id) ~= self.team then
            if self.members[member.id] == member then self:lost(member.id) end
            table.remove(squad.units, i)
        end
    end
    if #squad.units == 0 then return false end
    if squad.retired then
        -- Repeating patrols leave the map only after reaching their gate.
        -- A straggler still in the field counts against the live unit cap.
        if self.mission == 2 and squad.patrol then
            for _, member in ipairs(squad.units) do
                local p = position(member.id)
                if p and distance(p, squad.home) < 240^2 then
                    Spring.DestroyUnit(member.id, false, true)
                end
            end
        end
        return true
    end
    if #squad.units * 3 <= squad.strength or frame >= squad.born + 150 * fps then
        withdraw(squad)
        return true
    end
    local p = position(squad.units[1].id)
    if not p then return true end
    local waypoint = squad.waypoints[squad.step]
    if distance(p, waypoint) < 230^2 then
        if squad.step < #squad.waypoints then
            squad.step = squad.step + 1
            waypoint = squad.waypoints[squad.step]
        elseif not squad.hold then
            -- Give the locomotive time to make the long climb from either bridge.
            squad.hold = frame + (squad.role == "intercept" and 70 or 35) * fps
        end
    end
    if squad.hold and frame >= squad.hold then
        withdraw(squad)
        return true
    end

    local target, at = sight(self, squad, p)
    if target and not squad.search then
        squad.anchor = squad.anchor or p
        if distance(squad.anchor, at) > 800^2 then target = nil end
    end
    if squad.focus and not target then
        squad.search = frame + 4 * fps
        squad.focus = nil
    end
    if squad.search then
        if frame < squad.search then
            for _, member in ipairs(squad.units) do
                order(member, CMD.FIGHT, goal(squad.last), "search")
            end
            return true
        end
        squad.search, squad.anchor, target = nil, nil, nil
    end

    -- Two missed five-second movement samples outside a firefight trigger
    -- a bypass. A blocked final destination sends the patrol back to its gate.
    if frame >= squad.sample then
        if not target and not squad.hold and squad.previous and distance(p, squad.previous) < 45^2 then
            squad.stalls = squad.stalls + 1
            if squad.stalls >= 2 then
                if squad.step == #squad.waypoints then
                    withdraw(squad)
                    return true
                end
                squad.step, squad.stalls = squad.step + 1, 0
                waypoint = squad.waypoints[squad.step]
            end
        else
            squad.stalls = 0
        end
        squad.previous, squad.sample = p, frame + 5 * fps
    end
    if target then
        squad.focus, squad.last = target, at
        for _, member in ipairs(squad.units) do
            order(member, CMD.ATTACK, {target}, "focus" .. target)
        end
    else
        for _, member in ipairs(squad.units) do
            order(member, CMD.FIGHT, goal(waypoint), squad.step)
        end
    end
    return true
end

function Enemy:lost(id)
    if self.members[id] then
        self.members[id] = nil
        self.count = self.count - 1
    end
end

function Enemy:tick(elapsed, stage)
    if self.stopped then return end
    local frame = Spring.GetGameFrame()
    self.stage = stage
    -- Leave public countdowns intact on disconnect. Reduce future patrols
    -- until the second commander reconnects. Ignore spectators.
    if self.coop and elapsed % fps == 0 then
        local active = 0
        for _, id in ipairs(Spring.GetPlayerList()) do
            local _, connected, spectator, _, ally = Spring.GetPlayerInfo(id, false)
            if connected and not spectator and ally == 0 then active = active + 1 end
        end
        self.duo = active >= 2
    end
    local cycle = patrols[self.mission]
    local role = cycle[self.scheduled + 1]
    if self.mission == 2 then
        -- Stop scheduling new patrols once the engine rolls. Keep any
        -- already announced wave and both dispatch attacks on the clock.
        role = stage < 3 and cycle[self.scheduled % #cycle + 1] or nil
    end
    if role and elapsed >= self.nextPatrol and self.count < patrolCap(self)
            and not (self.mission == 1 and stage == 1)
            and not self.pending[1][1] and not self.pending[2][1] and frame >= self.earliest then
        local plan = self:raid(1 + self.scheduled % 2, 25, role)
        plan.patrol = true
        self.scheduled = self.scheduled + 1
        local interval = self.duo and 95 or 130
        if self.mission == 2 then interval = self.duo and 80 or 105 end
        self.nextPatrol = elapsed + interval * fps
    end
    for lane = 1, 2 do
        local queue = self.pending[lane]
        if queue[1] and frame >= queue[1].due then
            muster(self, table.remove(queue, 1), lane, frame)
            publish(self, lane)
        end
    end
    for i = #self.squads, 1, -1 do
        local squad = self.squads[i]
        if frame >= squad.check then
            squad.check = frame + fps
            if not advance(self, squad, frame) then table.remove(self.squads, i) end
        end
    end
end

function Enemy:stop()
    self.stopped = true
    self.pending = {{}, {}}
    publish(self, 1)
    publish(self, 2)
    for _, squad in ipairs(self.squads) do
        for _, member in ipairs(squad.units) do
            local id = member.id
            if self.members[id] == member and Spring.GetUnitTeam(id) == self.team then
                Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, 0)
                Spring.GiveOrderToUnit(id, CMD.STOP, {}, 0)
            end
        end
    end
end

return Enemy
