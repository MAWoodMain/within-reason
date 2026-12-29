-- The director and the balance harness run this same fixed-step simulation.
-- Coordinates are arena units, speeds are per second, timers are in tenths.
local C = { bounty = 3, timeLimit = 55, shieldRadius = 115 }
local SCOUT, TANK, SHIELD, EMP, TRANSPORT = 1, 2, 3, 6, 7
local GUN, AA, MORTAR, CORE = 1, 2, 3, 4
local min, max, floor, sqrt = math.min, math.max, math.floor, math.sqrt

C.units = {
    { name="Scout", model="armflea", description="Fast, cheap gunfire bait",
      cost=8, unlock=1, hp=55, speed=68, range=75, damage=8, reload=8 },
    { name="Tank", model="armstump", description="Armored front line",
      cost=24, unlock=1, hp=270, speed=44, range=100, damage=34, reload=12 },
    { name="Shield", model="armaser", description="Protects nearby ground units",
      cost=20, unlock=2, hp=150, speed=44, range=105, damage=6, reload=10 },
    { name="Artillery", model="armmart", description="Long-range siege cannon",
      cost=23, unlock=1, hp=70, speed=35, range=200, damage=72, reload=16 },
    { name="Drone", model="armkam", description="Cheap flier to draw AA fire",
      cost=8, unlock=1, air=true, hp=50, speed=80, range=85, damage=7, reload=9 },
    { name="EMP bomber", model="armliche", description="Stuns clusters of towers",
      cost=22, unlock=3, air=true, hp=125, speed=74, range=165, damage=22, reload=50 },
    { name="Transport", model="armatlas", description="Drops a tank and scouts at rear",
      cost=40, unlock=4, air=true, hp=240, speed=70 },
}
C.towers = {
    { name="Gun", model="armllt", description="Ground fire, weak against air",
      hp=150, range=220, damage=27, reload=8 },
    { name="Flak", model="armflak", description="Air splash, weak vs ground",
      hp=125, range=250, damage=32, reload=6 },
    { name="Mortar", model="armguard", description="Ground splash, cannot hit air",
      hp=170, range=265, damage=38, reload=18 },
    { name="Core", model="armfus", description="Destroy to breach the fortress",
      hp=360, range=260, damage=24, reload=8 },
}
C.upgrades = {
    { name="Armor", description="+12% hull strength" },
    { name="Guns", description="+12% attack damage" },
    { name="Drives", description="+15% movement speed" },
}

function C.budget(round)
    return 100 + 10 * min(11, round - 1)
end

function C.setTower(s, slot, kind)
    local t = s.towers[slot]
    if not t or t.kind == CORE or kind == CORE or not C.towers[kind] then return end
    t.kind = kind
    t.maxHp = floor(C.towers[kind].hp * s.hull + 0.5)
    t.hp = t.maxHp
end

function C.new(round, difficulty, attackers)
    local growth = 1 + 0.055 * (round - 1) + 0.13 * max(0, round - 10)
    local ramp = min(1, (round - 1) / 9)
    local level = ({
        easy=0.67 + ramp * 0.23,
        normal=0.76 + ramp * 0.44,
        hard=0.86 + ramp * 0.54,
    })[difficulty] * growth
    local s = {
        tick=0, towers={}, units={}, events={}, kills=0, done=false, won=false,
        hull=level * attackers, firepower=level * (1 + 0.25 * (attackers - 1)),
    }
    -- Fill successive lines of fortifications. Rotate the gaps and specialties
    -- so a lane that worked last round may now be covered by a second battery.
    for i = 1, min(12, round + 2) do
        local row = floor((i - 1) / 3)
        local lane = (i + row + round) % 3
        s.towers[i] = { x=655 - 127 * row, y=100 + lane * 150, cooldown=0, stun=0 }
        local kind = (i + 2 * round + 2 * row) % 3 + 1
        C.setTower(s, i, kind)
    end
    local hp = floor(C.towers[CORE].hp * s.hull + 0.5)
    s.towers[#s.towers + 1] = { kind=CORE, x=900, y=250, hp=hp, maxHp=hp, cooldown=0, stun=0 }
    return s
end

local function spawn(s, team, kind, upgrades, x, y)
    local spec = C.units[kind]
    local hp = floor(spec.hp * (1 + upgrades[1] * 0.12) + 0.5)
    s.units[#s.units + 1] = {
        x=x, y=y, team=team, kind=kind, hp=hp, maxHp=hp, cooldown=0,
        speed=spec.speed * (1 + upgrades[3] * 0.15) / 10,
        damage=(spec.damage or 0) * (1 + upgrades[2] * 0.12),
        upgrades=upgrades,
    }
end

-- Alternate around the lane center. A line fans out, a wedge leads with
-- the first unit in roster order, and a narrow column files in sequentially.
function C.offsets(formation, index)
    local side = index % 2 == 1 and 1 or -1
    if formation == 3 then return 14 * index, side * 5 end
    local rank = floor(index / 9)
    local distance = floor((index % 9 + 1) / 2)
    return 18 * rank + (formation == 2 and 15 * distance or 0), side * 16 * distance
end

function C.start(s, plans)
    s.queue = {}
    for p, plan in ipairs(plans) do
        for _, group in ipairs(plan.groups) do
            local index = 0
            for kind = 1, #C.units do
                for _ = 1, group.counts[kind] or 0 do
                    local depth, offset = C.offsets(group.formation, index)
                    local y = 100 + 150 * (group.lane - 1) + offset + (p - (#plans + 1) / 2) * 6
                    s.queue[#s.queue + 1] = {
                        team=plan.team, kind=kind, upgrades=plan.upgrades, y=y,
                        at=group.delay * 10 + floor(depth * 10 / C.units[kind].speed),
                    }
                    index = index + 1
                end
            end
        end
    end
end

local function dist2(a, b)
    local dx, dy = a.x - b.x, a.y - b.y
    return dx * dx + dy * dy
end

local function event(s, kind, from, to, defense)
    s.events[#s.events + 1] = {
        kind=kind, x=from.x, y=from.y, tx=to.x, ty=to.y,
        unit=from.kind, target=to.kind, defense=defense,
    }
end

local function hit(s, target, damage, tower)
    target.hp = max(0, target.hp - damage)
    if target.hp == 0 then
        event(s, "kill", target, target, tower)
        if tower and target.kind ~= CORE then s.kills = s.kills + 1 end
    end
end

local function advance(s, u)
    local spec = C.units[u.kind]
    local target, best = nil, spec.range and spec.range^2 or -1
    for _, tower in ipairs(s.towers) do
        if tower.hp > 0 then
            local d = dist2(u, tower)
            if d <= best then target, best = tower, d end
        end
    end
    u.cooldown = max(0, u.cooldown - 1)
    -- Bombers continue past the first battery while reloading. Transports
    -- have no weapon and fly straight through to the drop zone.
    if target and (u.kind ~= EMP or u.cooldown == 0 or u.x >= 800) then
        if u.cooldown > 0 then return end
        u.cooldown = spec.reload
        if u.kind == EMP then
            for _, tower in ipairs(s.towers) do
                if tower.hp > 0 and dist2(target, tower) <= 165^2 then tower.stun = 36 end
            end
            event(s, "emp", u, target, false)
        else
            event(s, "shot", u, target, false)
        end
        hit(s, target, u.damage, true)
    elseif u.kind == TRANSPORT and u.x >= 790 then
        u.hp = 0
        spawn(s, u.team, TANK, u.upgrades, u.x, u.y)
        spawn(s, u.team, SCOUT, u.upgrades, u.x - 10, u.y - 18)
        spawn(s, u.team, SCOUT, u.upgrades, u.x - 10, u.y + 18)
    elseif u.x < 650 then
        u.x = u.x + u.speed
    else
        local core = s.towers[#s.towers]
        local scale = u.speed / sqrt(dist2(u, core))
        u.x = u.x + (core.x - u.x) * scale
        u.y = u.y + (core.y - u.y) * scale
    end
end

local function defend(s, tower)
    if tower.stun > 0 then tower.stun = tower.stun - 1 return end
    tower.cooldown = max(0, tower.cooldown - 1)
    if tower.cooldown > 0 then return end
    local kind = tower.kind
    local spec = C.towers[kind]
    local target, best, multiplier = nil, math.huge, 0
    for _, u in ipairs(s.units) do
        if u.hp > 0 then
            local d = dist2(tower, u)
            local air = C.units[u.kind].air
            if d <= spec.range^2 and not (kind == MORTAR and air) then
                local weak = (kind == AA and not air) or (kind == GUN and air)
                local score = d + (weak and 100000 or 0)
                if score < best then
                    target, best, multiplier = u, score, weak and 0.34 or 1
                end
            end
        end
    end
    if not target then return end
    event(s, "shot", tower, target, true)
    tower.cooldown = spec.reload
    local damage = spec.damage * multiplier * s.firepower
    for _, u in ipairs(s.units) do
        local splash = 0
        if kind == MORTAR and not C.units[u.kind].air and dist2(u, target) < 48^2 then
            splash = 0.8
        elseif kind == AA and C.units[u.kind].air and dist2(u, target) < 28^2 then
            splash = 0.22
        end
        if u.hp > 0 and (u == target or splash > 0) then
            local absorption = 0
            if not C.units[u.kind].air then
                for _, shield in ipairs(s.units) do
                    if shield.kind == SHIELD and shield.hp > 0 and dist2(shield, u) <= C.shieldRadius^2 then
                        absorption = 0.45
                        break
                    end
                end
            end
            hit(s, u, damage * (1 - absorption) * (u == target and 1 or splash), false)
        end
    end
end

function C.step(s)
    if s.done then return end
    s.events = {}
    local pending = false
    for _, entry in ipairs(s.queue) do
        if entry.at == s.tick then
            spawn(s, entry.team, entry.kind, entry.upgrades, 12, entry.y)
        elseif entry.at > s.tick then
            pending = true
        end
    end
    s.tick = s.tick + 1
    local core = s.towers[#s.towers]
    for i = 1, #s.units do
        local u = s.units[i]
        if u.hp > 0 then advance(s, u) end
        if core.hp == 0 then
            s.won, s.done = true, true
            return
        end
    end
    for _, tower in ipairs(s.towers) do
        if tower.hp > 0 then defend(s, tower) end
    end
    if s.tick >= C.timeLimit * 10 then s.done = true return end
    if pending then return end
    for _, u in ipairs(s.units) do
        if u.hp > 0 then return end
    end
    s.done = true
end

return C
