-- Run from the repository root. See docs/RTD_BALANCE.md for the experiment design.
local C = dofile("mutators/reverse-td/luarules/configs/zzz_rtd_combat.lua")
local autofill = dofile("mutators/reverse-td/luarules/configs/zzz_rtd_auto.lua")
local test = arg and arg[1] or "all"
local difficulties = {"easy", "normal", "hard"}
local trials = 0
local scout, tank, shield, artillery, drone, emp, lift = 1, 2, 3, 4, 5, 6, 7
-- Repeat each shopping list until no legal purchase fits. Locked items are skipped.
local builds = {
    scouts = {scout}, tanks = {tank}, battery = {artillery}, drones = {drone},
    armor = {tank, shield, artillery, tank, scout},
    siege = {tank, shield, artillery, artillery, artillery},
    screen = {scout, scout, shield, artillery, artillery, tank},
    combined = {tank, shield, emp, artillery, drone, drone, tank},
    airlift = {drone, drone, emp, lift, drone},
    drop = {lift, lift, drone},
}
local names = {"scouts", "tanks", "battery", "drones", "armor", "screen", "combined", "airlift", "drop"}
local stagger = {1, 1, 1, 2, 1, 2, 3}
local function plan(round, team, budget, name, lane, formation, delay, path)
    local groups = {}
    for i = 1, 3 do
        groups[i] = {
            lane = lane, formation = formation, delay = (i-1) * delay,
            counts = {0, 0, 0, 0, 0, 0, 0},
        }
    end
    local upgrades = {0, 0, 0}
    for i = 1, math.min(15, round-1) do
        local kind = path or 1 + (i-1)%3
        while upgrades[kind] == 5 do kind = kind%3 + 1 end
        upgrades[kind] = upgrades[kind]+1
    end
    if name == "auto" then
        local p = {team = team, groups = groups, upgrades = upgrades, budget = budget}
        autofill(C, p, round)
        assert(p.budget >= 0 and p.budget < C.units[scout].cost)
        return p
    end
    local before
    repeat
        before = budget
        for _, kind in ipairs(builds[name]) do
            local unit = C.units[kind]
            if unit.unlock <= round and unit.cost <= budget then
                local counts = groups[stagger[kind]].counts
                counts[kind] = counts[kind]+1
                budget = budget-unit.cost
            end
        end
    until before == budget
    return {team = team, groups = groups, upgrades = upgrades, budget = budget}
end

local function play(round, difficulty, players, name, opts)
    local state, plans = C.new(round, difficulty, players), {}
    local budget = C.budget(round) + (opts.bonus or 0)
    local spent = 0
    for team = 0, players-1 do
        local lane = opts.split and (opts.lane-1+team)%3+1 or opts.lane
        local p = plan(round, team, budget, name, lane, opts.formation or 2, opts.delay or 0, opts.path)
        local cost = 0
        for _, group in ipairs(p.groups) do
            for kind, count in ipairs(group.counts) do
                assert(count == 0 or C.units[kind].unlock <= round, "Purchase before unlock")
                cost = cost + count * C.units[kind].cost
            end
        end
        assert(cost > 0 and cost <= budget and cost + p.budget == budget, "Invalid purchase")
        plans[team+1], spent = p, spent+cost
    end
    if opts.tower then
        for i = 1, #state.towers-1 do
            C.setTower(state, i, opts.tower)
            assert(state.towers[i].kind == opts.tower)
        end
    end
    C.start(state, plans)
    while not state.done do
        assert(state.tick < C.timeLimit*10, "Battle outlasted timer")
        C.step(state)
    end
    local core = state.towers[#state.towers]
    local kills = 0
    for i = 1, #state.towers-1 do
        if state.towers[i].hp <= 0 then kills = kills+1 end
    end
    assert(kills == state.kills and (core.hp <= 0) == (state.won == true), "Inconsistent result")
    trials = trials+1
    return state.won, kills, state.tick/10, 1-math.max(0, core.hp)/core.maxHp, spent/players
end

-- A legal solo route discovered by trying different lanes and builds. Its
-- purpose is to demonstrate that all ten Hard fortresses can be breached.
local function route()
    local orders = {
        {"siege",2,1}, {"armor",2,1}, {"siege",2,2}, {"siege",2,3}, {"armor",3,1},
        {"screen",1,1}, {"armor",1,1}, {"armor",1,2}, {"screen",3,3}, {"armor",1,2,1},
    }
    local bonus = 0
    for round, order in ipairs(orders) do
        local opts = {lane=order[2], formation=order[3], delay=order[4], path=1, bonus=bonus}
        local won, kills = play(round, "hard", 1, order[1], opts)
        assert(won, "Solo Hard route failed at round " .. round)
        bonus = math.min(kills*C.bounty, math.floor(C.budget(round+1)/5))
    end
    print("Solo Hard route passed all 10 rounds")
end

-- Reproduce co-op life and bounty rules. After a hold, try the next lane.
local function campaigns()
    print("Last round cleared: Easy, Normal, Hard, each with 1 to 4 players")
    for _, name in ipairs({"auto", "scouts", "tanks", "battery", "drones", "armor", "screen", "combined", "airlift", "drop", "split"}) do
        local row = {}
        for _, difficulty in ipairs(difficulties) do
            local clears = {}
            for players = 1, 4 do
                local round, lives, bonus, lane = 1, 3, 0, 2
                while lives > 0 and round <= 30 do
                    local opts = {lane=lane, bonus=bonus}
                    local build = name
                    if name == "split" then
                        opts.split, opts.path, opts.formation = true, 1, 1
                        build = "armor"
                    elseif (name == "airlift" or name == "drop") and round < C.units[lift].unlock then
                        build = "armor"
                    end
                    local won, kills = play(round, difficulty, players, build, opts)
                    if won then
                        round = round+1
                    else
                        lives, lane = lives-1, lane%3+1
                    end
                    bonus = math.min(kills*C.bounty, math.floor(C.budget(round)/5))
                end
                if name == "auto" and difficulty == "easy" then
                    assert(round > 6, "Auto-fill failed the short Easy campaign")
                elseif name == "split" and players > 1 then
                    assert(round > 10, "Split plan failed to clear round 10")
                end
                clears[players] = ("%2d"):format(round-1)
            end
            row[#row+1] = table.concat(clears, " ")
        end
        print(("%-8s | %s"):format(name, table.concat(row, " | ")))
    end
end

local function sample()
    local n, wins, kills, time, damage, spent = 0, 0, 0, 0, 0, 0
    return function(...)
        if select("#", ...) == 0 then
            return ("%2d/%-2d %4.0f%% %4.1f %4.1f %4.0f"):format(
                wins, n, damage*100/n, kills/n, time/n, spent/n)
        end
        local won, k, t, d, s = play(...)
        n, wins, kills, time, damage, spent = n+1, wins+(won and 1 or 0), kills+k, time+t, damage+d, spent+s
    end
end

local function matrix()
    print("Checkpoints: breaches, core damage, towers, seconds, spend/player")
    for _, difficulty in ipairs(difficulties) do
        for _, round in ipairs({1, 4, 6, 10, 14, 18, 24}) do
            local row = {}
            for players = 1, 4 do
                local record = sample()
                for _, name in ipairs(names) do
                    for lane = 1, 3 do
                        record(round, difficulty, players, name, {lane=lane})
                    end
                end
                row[players] = record()
            end
            print(("%-6s %2d | %s"):format(difficulty, round, table.concat(row, " | ")))
        end
    end
end

local function counters()
    print("Fortress: default | guns | AA | mortars")
    for _, name in ipairs(names) do
        local row = {}
        for tower = 0, 3 do
            local record = sample()
            for _, round in ipairs({4, 6, 10}) do
                for players = 1, 3 do
                    for lane = 1, 3 do
                        record(round, "normal", players, name, {lane=lane, tower=tower>0 and tower})
                    end
                end
            end
            row[tower+1] = record()
        end
        print(("%-8s | %s"):format(name, table.concat(row, " | ")))
    end
end

local function tactics()
    for _, name in ipairs({"armor", "combined", "airlift"}) do
        for _, dimension in ipairs({"formation", "delay", "path", "split"}) do
            local choices = {formation={1,2,3}, delay={0,2,4,6}, path={1,2,3}, split={false,true}}
            local row = {}
            for i, value in ipairs(choices[dimension]) do
                local record = sample()
                for _, round in ipairs({4, 6, 10}) do
                    for lane = 1, 3 do
                        for _, difficulty in ipairs(difficulties) do
                            record(round, difficulty, 3, name, {lane=lane, [dimension]=value})
                        end
                    end
                end
                row[i] = record()
            end
            print(("%-8s %-9s | %s"):format(name, dimension, table.concat(row, " | ")))
        end
    end
end

-- Drive the production game loop with identical attack plans across seats.
-- A designated architect can opt for mortars to counter the ground wave.
local function match(game, difficulty, players, length, specialist)
    local roster, scores = {}, {}
    for i = 1, players do roster[i], scores[i] = "Seat "..i, 0 end
    local s = game.new({rtd_style="versus", rtd_difficulty=difficulty, rtd_length=length}, roster)
    local turns, holds, budget = 0, 0, 0
    repeat
        assert(s.round <= 30 and s.architect == turns%players, "Invalid rotation")
        if s.architect == 0 then budget = s.players[1].budget end
        for _, p in ipairs(s.players) do
            assert(p.budget == budget, "Unequal budgets within rotation")
            if p.team ~= s.architect then
                while p.points > 0 do
                    local nextKind = (s.round-p.points-1)%3+1
                    assert(game.action(s, p.team, "rtd:upgrade:"..nextKind))
                end
                assert(game.action(s, p.team, "rtd:auto"))
            elseif p.team == specialist then
                for i = 1, #s.battle.towers-1 do
                    assert(game.action(s, p.team, "rtd:tower:"..i..":3"))
                end
            end
            assert(game.action(s, p.team, "rtd:ready"))
        end
        game.tick(s)
        assert(s.phase == "fight")
        while s.phase == "fight" do game.tick(s) end
        trials, turns = trials+1, turns+1
        for i, p in ipairs(s.players) do
            if (p.team == s.architect) ~= s.battle.won then scores[i] = scores[i]+1 end
            assert(scores[i] == p.score, "Incorrect point award")
        end
        if turns%players == 0 then
            holds = s.breaches == 0 and holds+1 or 0
            if s.limit == 0 then assert((holds == 3) == (s.phase == "over")) end
        end
        while s.phase == "result" do game.tick(s) end
    until s.phase == "over"
    assert(turns == s.round*players and (s.round == s.limit or (s.limit == 0 and holds == 3)))
    if specialist then
        assert(#s.winners == 1 and s.winners[1] == specialist, "Wrong architect winner")
    else
        for _, score in ipairs(scores) do assert(score == scores[1], "Seat advantage") end
        assert(#s.winners == 0, "Mirror should draw")
    end
    print("Versus", difficulty, length, players, specialist or "mirror", turns, table.concat(scores, "/"))
end

local function versus()
    VFS = {Include=function(path) return dofile("mutators/reverse-td/" .. path) end}
    local game = VFS.Include("luarules/configs/zzz_rtd_game.lua")
    for players = 2, 4 do
        for _, difficulty in ipairs(difficulties) do
            for _, length in ipairs({"6", "10", "endless"}) do
                match(game, difficulty, players, length)
            end
        end
        for team = 0, players-1 do match(game, "normal", players, "6", team) end
    end
end

if test == "versus" or test == "all" then versus() end
if test == "route" or test == "all" then route() end
if test == "campaigns" or test == "all" then campaigns() end
if test == "matrix" or test == "all" then matrix() end
if test == "counters" or test == "all" then counters() end
if test == "tactics" or test == "all" then tactics() end
assert(trials>0, "Unknown balance experiment")
print("Battles completed", trials)
