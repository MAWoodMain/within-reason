-- Disposable observer. Submit plans through the mode's action handler, never
-- modify live simulation state or override the outcome of a battle.
function gadget:GetInfo()
    return { name = "Reverse TD verifier", layer = 10000, enabled = true }
end

local scenario = Spring.GetModOptions().wr_verify
local versus, endless = scenario == "versus", scenario == "endless"
local fps = Game.gameSpeed

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setmaxspeed 60", "setminspeed 60") end
        if frame == fps and not versus then Spring.SendLuaRulesMsg("rtd:delay:1:11") end
        if frame >= 1200 * fps then Spring.SendCommands("quitforce") end
    end
    function gadget:GameOver()
        Spring.SendCommands("quitforce")
    end
    return
end

local function act(team, command)
    return GG.RTD.action(team, "rtd:" .. command)
end

function gadget:Initialize()
    local combat = VFS.Include("luarules/configs/zzz_rtd_combat.lua")
    for _, catalog in ipairs({ combat.units, combat.towers }) do
        for _, entry in ipairs(catalog) do
            assert(UnitDefNames[entry.model], "missing battlefield model: " .. entry.model)
        end
    end
end

local function deploy(p, weak)
    local team = p.team
    local budget = p.budget
    assert(not act(team, "tower:1:1"), "only the architect may edit towers")
    assert(act(team, "buy:1:1") and p.budget < budget, "purchase")
    assert(act(team, "sell:1:1") and p.budget == budget, "refund")
    assert(act(team, "delay:1:0") and act(team, "formation:1:2"), "formation")
    assert(act(team, "lane:1:2"), "lane")
    if p.points > 0 then
        local old = p.upgrades[1]
        assert(act(team, "upgrade:1") and p.upgrades[1] == old + 1, "upgrade")
    end
    if weak then
        assert(act(team, "buy:1:1"), "single attacker")
    else
        assert(act(team, "auto") and p.budget < budget, "auto-fill")
    end
end

local function plan(s, turn)
    assert(s.architect == (versus and ((turn - 1) % 2) or -1), "architect rotation")
    if turn == 1 then
        assert(#s.players == (versus and 2 or endless and 4 or 1), "seat count")
        assert(s.style == (versus and "versus" or "coop"), "style")
        assert(s.difficulty == (versus and "normal" or endless and "hard" or "easy"), "difficulty")
        assert(s.limit == (endless and 0 or 6), "round limit")
        if not versus then assert(s.players[1].groups[1].delay == 11, "LuaRules message") end
        -- Let the countdown launch all four blank plans in endless.
        if endless then return end
    end
    for _, p in ipairs(s.players) do
        if p.team == s.architect then
            assert(not act(p.team, "buy:1:1"), "architect cannot buy units")
            local tower = s.battle.towers[1]
            local kind = tower.kind == 1 and 2 or 1
            assert(act(p.team, "tower:1:" .. kind) and s.battle.towers[1].kind == kind, "layout")
        else
            deploy(p, endless)
        end
        assert(act(p.team, "ready"), "ready")
        assert(not act(p.team, "clear:1"), "plan locked")
    end
end

local previous, turns, fights = nil, 0, 0
function gadget:GameFrame(frame)
    if frame < 4 * fps then return end
    local s = assert(GG.RTD and GG.RTD.state, "mode state missing")
    if previous == s.phase then return end
    previous = s.phase
    if s.phase == "plan" then
        turns = turns + 1
        plan(s, turns)
    elseif s.phase == "fight" then
        fights = fights + 1
        if endless and fights == 1 then
            assert(frame >= 59 * fps, "planning timer")
            for _, p in ipairs(s.players) do assert(p.budget < p.initial, "timeout auto-fill") end
        end
    elseif s.phase == "result" or s.phase == "over" then
        assert(s.battle.done and s.battle.tick > 0, "battle unfinished")
        Spring.Echo(("RTD_CHECK round=%d turn=%d breached=%s kills=%d lives=%d")
            :format(s.round, turns, tostring(s.battle.won), s.battle.kills, s.lives))
    end
end

function gadget:GameOver(winners)
    local s = GG.RTD.state
    assert(s.phase == "over" and turns == fights and fights > 0, "premature game over")
    if versus then
        local a, b = s.players[1].score, s.players[2].score
        assert(turns == 12 and a + b == 12, "score totals")
        if a == b then
            assert(#winners == 0, "draw")
        else
            assert(#winners == 1 and winners[1] == (a > b and 0 or 1), "winner")
        end
    elseif endless then
        assert(s.lives == 0 and #winners == 1 and winners[1] == 1, "endless defeat")
    else
        assert(s.round == 6 and s.battle.won and #winners == 1 and winners[1] == 0, "solo victory")
    end
    Spring.Echo("RTD_CHECK PASS " .. scenario)
end
