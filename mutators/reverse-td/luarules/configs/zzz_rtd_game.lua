-- The director owns the clock, purchases and score. The combat module sees
-- only the committed wave. One tick is a tenth of a game second.
local C = VFS.Include("luarules/configs/zzz_rtd_combat.lua")
local fill = VFS.Include("luarules/configs/zzz_rtd_auto.lua")
local GameLoop = {}

local function plan(s)
    local attackers = #s.players - (s.architect >= 0 and 1 or 0)
    s.phase, s.seconds, s.remaining = "plan", 60, 600
    s.battle = C.new(s.round, s.difficulty, attackers)
    for _, p in ipairs(s.players) do
        p.ready, p.groups = false, {}
        for i, lane in ipairs({2, 1, 3}) do
            local counts = {}
            for k = 1, #C.units do counts[k] = 0 end
            p.groups[i] = {counts=counts, lane=lane, formation=2, delay=(i-1)*2}
        end
        local base = C.budget(s.round)
        p.budget = base + math.min(p.bonus, math.floor(base / 5))
        p.initial = p.budget
        -- One point per cleared level or complete rotation. Retrying the
        -- same level cannot farm upgrades. Architects can spend on return.
        p.points = math.min(15, s.round-1) - p.upgrades[1] - p.upgrades[2] - p.upgrades[3]
    end
end

function GameLoop.new(options, names)
    local versus = options.rtd_style == "versus" and #names > 1
    local s = {
        style=versus and "versus" or "coop", architect=versus and 0 or -1,
        difficulty=options.rtd_difficulty or "normal", round=1, lives=3,
        limit=options.rtd_length == "endless" and 0 or tonumber(options.rtd_length) or 6,
        players={}, message="", breaches=0, cycleKills=0, holds=0,
    }
    for i, name in ipairs(names) do
        s.players[i] = {team=i-1, name=name, score=0, bonus=0, upgrades={0,0,0}}
    end
    plan(s)
    return s
end

function GameLoop.action(s, team, msg)
    local p = s.players[team+1]
    if not p or s.phase ~= "plan" or #msg > 40 then return false end
    if msg == "rtd:ready" then p.ready = not p.ready; return true end
    if p.ready then return false end
    local op, a, b = msg:match("^rtd:(%a+):(%d+):(%d+)$")
    a, b = tonumber(a), tonumber(b)
    if team == s.architect then
        if op ~= "tower" or a < 1 or a >= #s.battle.towers or b < 1 or b >= #C.towers then return false end
        C.setTower(s.battle, a, b)
        return true
    end
    if msg == "rtd:auto" then fill(C, p, s.round); return true end
    local upgrade = tonumber(msg:match("^rtd:upgrade:(%d+)$"))
    if upgrade and p.upgrades[upgrade] and p.upgrades[upgrade] < 5 and p.points > 0 then
        p.upgrades[upgrade], p.points = p.upgrades[upgrade]+1, p.points-1
        return true
    end
    local clear = tonumber(msg:match("^rtd:clear:(%d+)$"))
    local g = p.groups[clear or a]
    if not g then return false end
    if clear then
        for i, unit in ipairs(C.units) do
            p.budget = p.budget + unit.cost * g.counts[i]
            g.counts[i] = 0
        end
    elseif (op == "lane" or op == "formation") and b >= 1 and b <= 3 then
        g[op] = b
    elseif op == "delay" and b <= 12 then
        g.delay = b
    elseif op == "buy" and C.units[b] and C.units[b].unlock <= s.round and C.units[b].cost <= p.budget then
        p.budget, g.counts[b] = p.budget - C.units[b].cost, g.counts[b]+1
    elseif op == "sell" and C.units[b] and g.counts[b] > 0 then
        p.budget, g.counts[b] = p.budget + C.units[b].cost, g.counts[b]-1
    else
        return false
    end
    return true
end

local function launch(s)
    local plans = {}
    for _, p in ipairs(s.players) do
        if p.team ~= s.architect then
            if p.budget == p.initial then fill(C, p, s.round) end
            plans[#plans+1] = p
        end
    end
    C.start(s.battle, plans)
    s.phase, s.remaining = "fight", C.timeLimit * 10
end

local function finish(s)
    local win = s.battle.won
    s.phase, s.remaining = "result", 80
    s.message = win and "Core destroyed" or "Fortress held"
    if s.style == "coop" then
        for _, p in ipairs(s.players) do p.bonus = C.bounty * s.battle.kills end
        if not win then
            s.lives = s.lives - 1
            s.message = "Breach failed · Retry"
        end
        if s.lives == 0 or (win and s.round == s.limit) then
            s.phase, s.winners = "over", {win and 0 or 1}
            s.message = win and "All fortresses breached!" or "Out of lives"
        end
        return
    end

    if win then s.breaches = s.breaches + 1 end
    local best, leader = -1, nil
    for _, p in ipairs(s.players) do
        if (p.team ~= s.architect) == win then p.score = p.score + 1 end
        if p.score > best then
            best, leader = p.score, p
        elseif p.score == best then
            leader = nil
        end
    end
    -- Settle bounties once per cycle so seat order never affects buying power.
    s.cycleKills = s.cycleKills + s.battle.kills
    if s.architect ~= #s.players-1 then return end
    local bonus = math.floor(C.bounty * s.cycleKills / #s.players)
    for _, p in ipairs(s.players) do p.bonus = bonus end
    s.cycleKills = 0
    s.holds = s.breaches == 0 and s.holds + 1 or 0
    if s.round == s.limit or (s.limit == 0 and s.holds == 3) then
        s.phase, s.winners = "over", leader and {leader.team} or {}
        s.message = leader and (leader.name .. " wins!") or "Draw"
    end
end

function GameLoop.tick(s)
    s.remaining = s.remaining - 1
    if s.phase == "plan" then
        local ready = true
        for _, p in ipairs(s.players) do if not p.ready then ready = false end end
        if ready or s.remaining == 0 then launch(s) end
    elseif s.phase == "fight" then
        C.step(s.battle)
        if s.battle.done then finish(s) end
    elseif s.remaining == 0 then
        if s.phase == "over" then return s.winners end
        if s.style == "versus" then
            s.architect = (s.architect+1) % #s.players
            if s.architect == 0 then s.round, s.breaches = s.round+1, 0 end
        elseif s.battle.won then
            s.round = s.round+1
        end
        plan(s)
    end
    s.seconds = math.ceil(s.remaining / 10)
end

return GameLoop
