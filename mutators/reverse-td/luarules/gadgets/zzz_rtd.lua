function gadget:GetInfo()
    return {name="Reverse Tower Defense", layer=0, enabled=true, author="Within Reason"}
end

if not gadgetHandler:IsSyncedCode() then
    -- Recoil exposes synced tables as read-only proxies. Copy only public
    -- rendering data, omitting the spawn queue and its repeated upgrade tables.
    local function snapshot(t)
        local out = {}
        for k, v in spairs(t) do
            if k ~= "queue" then
                out[k] = type(v) == "table" and snapshot(v) or v
            end
        end
        return out
    end

    function gadget:GameFrame(frame)
        if frame % 3 == 0 and SYNCED.WR_RTD and Script.LuaUI("WR_RTD_Update") then
            Script.LuaUI.WR_RTD_Update(snapshot(SYNCED.WR_RTD))
        end
    end
    return
end

local loop = VFS.Include("luarules/configs/zzz_rtd_game.lua")
local state, ended
local function action(team, msg)
    return loop.action(state, team, msg)
end

function gadget:GameStart()
    local opts, names = Spring.GetModOptions(), {}
    for team = 0, tonumber(opts.rtd_enemy_team)-1 do
        names[team+1] = "Player " .. (team+1)
        for _, id in ipairs(Spring.GetPlayerList(team)) do
            local name, _, spectator, seat = Spring.GetPlayerInfo(id, false)
            if not spectator and seat == team then
                names[team+1] = name
                break
            end
        end
    end
    state = loop.new(opts, names)
    GG.RTD = {state=state, action=action}
    _G.WR_RTD = state
end

function gadget:RecvLuaMsg(msg, id)
    if not state or msg:sub(1,4) ~= "rtd:" then return end
    local _, active, spec, team = Spring.GetPlayerInfo(id, false)
    if active and not spec and team then return action(team, msg) end
end

function gadget:GameFrame(frame)
    if ended or not state or frame % 3 ~= 0 then return end
    -- Remove stock start units, including commanders spawned after countdown.
    if frame <= 300 and frame % 15 == 0 then
        for _, id in ipairs(Spring.GetAllUnits()) do
            if Spring.GetUnitTeam(id) ~= Spring.GetGaiaTeamID() then
                Spring.DestroyUnit(id, false, true)
            end
        end
    end
    local winners = loop.tick(state)
    if winners then
        ended = true
        Spring.GameOver(winners)
    end
end
