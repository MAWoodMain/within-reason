-- Full Metal Plate 1.7, fixed public starts. Both controllers spend normal
-- resources and issue legal orders. The engine alone decides the winner.
function gadget:GetInfo()
    return {name = "Last Toll air campaign", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
local deadline = 2100 * fps
if not gadgetHandler:IsSyncedCode() then
    local ended
    function gadget:GameFrame(f)
        if f == 1 then Spring.SendCommands("setminspeed 20", "setmaxspeed 20") end
        if f > deadline + fps or Spring.GetGameRulesParam("wr_campaign_done") then
            Spring.SendCommands("quitforce")
        end
    end
    function gadget:GameOver() ended = Spring.GetTimer() end
    function gadget:Update()
        if ended and Spring.DiffTimers(Spring.GetTimer(), ended) > 0.25 then Spring.SendCommands("quitforce") end
    end
    return
end

local config = VFS.Include("luarules/configs/zzz_verify_campaign.lua")
local firstWave = (config.late and 660 or 570) * fps
local sides = {
    {commander="zzz_votive_commander", mex="zzz_votive_mex", solar="zzz_votive_solar",
        plant="zzz_votive_spire", builder="zzz_votive_acolyte", advanced="zzz_votive_aerie",
        fighter="zzz_votive_seraph", bomber="zzz_votive_eclipse", armor="zzz_votive_arsenal",
        tank="zzz_votive_pilgrim", fighters=4, bombers=3},
    {commander="legcom", mex="legmex", solar="legsolar", plant="legap", builder="legca",
        advanced="legaap", fighter=config.ajax and "legafigdef" or "legvenator",
        bomber="legphoenix", armor="legvp", tank="leggat", fighters=config.ajax and 4 or 6, bombers=2},
}

local order = Spring.GiveOrderToUnit
local function log(fmt, ...)
    Spring.Echo("WR_FACTIONS campaign t=" .. math.floor(Spring.GetGameFrame()/fps) .. " " .. string.format(fmt, ...))
end
local function pos(x,z)
    return {x,Spring.GetGroundHeight(x,z),z}
end
local function build(s, id, key, dx, dz)
    local def = assert(UnitDefNames[s[key]], key)
    assert(Spring.FindUnitCmdDesc(id, -def.id), "missing build command " .. s[key])
    local params = {}
    if dx then
        params = pos(s.x + s.dir * dx, s.z + dz)
        params[4] = s.dir == 1 and 1 or 3
    end
    -- Shift multiplies a factory order by five. Builders queue sites individually.
    order(id, -def.id, params, dx and key ~= "advanced" and {"shift"} or {})
end
local function start(s, team)
    s.team = team
    s.com = assert(Spring.GetTeamUnitsByDefs(team, UnitDefNames[s.commander].id)[1], s.commander)
    local x,_,z = Spring.GetUnitPosition(s.com)
    s.x, s.z, s.dir = x, z, x < Game.mapSizeX/2 and 1 or -1
    s.army, s.count, s.lost = {}, {fighter=0,bomber=0,tank=0}, {fighter=0,bomber=0,tank=0}
    log("team=%d x=%d fighter=%s", team, x, s.fighter)
    build(s,s.com,"mex",-112,0)
    build(s,s.com,"solar",-112,-112)
    build(s,s.com,"mex",0,-112)
    build(s,s.com,"mex",112,-112)
    build(s,s.com,"plant",144,32)
    for i=1,8 do
        build(s,s.com,"solar",-112,i*112)
        build(s,s.com,"mex",0,i*112)
        if i>1 then build(s,s.com,"solar",112,i*112) end
    end
end

local function queue(s, id, key, n)
    for i=1,n do build(s,id,key) end
end
local function produce(s, id)
    queue(s,id,"fighter",s.fighters)
    queue(s,id,"bomber",s.bombers)
end

local pending = {}
function gadget:UnitFinished(id, defID, team)
    local s = sides[team+1]
    if not s or not s.army then return end
    local name = UnitDefs[defID].name
    for _,key in ipairs({"plant","builder","advanced","armor","fighter","bomber","tank"}) do
        if name == s[key] then pending[#pending+1] = {s,id,key} end
    end
end

local function activate(s, id, key)
    if not s.count[key] then log("team=%d completed %s",s.team,key) end
    if s.count[key] then
        s.count[key] = s.count[key]+1
        s.army[id] = {key=key, lane=s.count[key]%5-2}
        if key == "tank" then
            order(id,CMD.FIGHT,pos(s.x+s.dir*900,s.z),{})
        else
            order(id,CMD.MOVE,pos(s.x+s.dir*480,s.z+160),{})
        end
    elseif key == "plant" then
        build(s,id,"builder")
    elseif key == "builder" then
        build(s,id,"advanced",256,1088)
        s.builderID = id
    elseif key == "advanced" then
        s.air = id
        produce(s,id)
        order(s.com,CMD.STOP,{}, {})
        -- Expand to fund simultaneous air and ground production.
        for i=1,6 do
            build(s,s.com,"mex",-224,896-i*112)
            build(s,s.com,"solar",-336,896-i*112)
        end
        order(s.com,CMD.MOVE,pos(s.x-220*s.dir,s.z),{"shift"})
    elseif key == "armor" then
        s.vehicles = id
        queue(s,id,"tank",10)
    end
end

local death = {}
function gadget:UnitDestroyed(id, defID, team, attacker, attackerDef)
    local s = sides[team+1]
    if not s or not s.army then return end
    if id == s.com then
        death[team] = true
        log("commander lost team=%d killer=%s",team,attackerDef and UnitDefs[attackerDef].name or "unknown")
    end
    if id == s.air then s.air = nil end
    if id == s.vehicles then s.vehicles = nil end
    local u = s.army[id]
    if u then
        s.lost[u.key] = s.lost[u.key]+1
        s.army[id] = nil
    end
end

local function advance(s, f)
    if s.builderID and not s.assisted then
        local site = Spring.GetTeamUnitsByDefs(s.team,UnitDefNames[s.advanced].id)[1]
        if site then
            order(s.com,CMD.REPAIR,{site},{"shift"})
            s.assisted = true
        end
    end
    if s.air and #Spring.GetFullBuildQueue(s.air) < 2 then produce(s,s.air) end
    if s.vehicles and #Spring.GetFullBuildQueue(s.vehicles) < 2 then queue(s,s.vehicles,"tank",10) end
    if f == 690*fps then build(s,s.com,"armor",416,-192) end

    -- Launch both strike groups on a common clock, with ground reinforcements
    -- later. Only target a unit directly while it is visible to this side.
    local enemy = sides[2-s.team]
    local state = Spring.GetUnitLosState(enemy.com,s.team,false)
    if state and state.los then
        local x,_,z = Spring.GetUnitPosition(enemy.com)
        s.last = pos(x,z)
    end
    local objective = s.last or pos(Game.mapSizeX-s.x,s.z)
    local wave = f >= firstWave and (f-firstWave)%(150*fps)==0
    for id,u in pairs(s.army) do
        if wave then u.sent = true end
        if u.sent then
            local focus = state and state.los and u.key ~= "fighter"
            if focus and not u.focus then
                order(id,CMD.ATTACK,{enemy.com},{})
            elseif not focus and (wave or u.focus or not Spring.GetUnitCurrentCommand(id)) then
                if u.key == "bomber" then
                    order(id,CMD.ATTACK,objective,{})
                else
                    order(id,CMD.FIGHT,pos(objective[1],objective[3]+u.lane*48),{})
                    if u.key == "fighter" then
                        order(id,CMD.PATROL,pos(Game.mapSizeX/2,s.z+u.lane*80),{"shift"})
                    end
                end
            end
            u.focus = focus
        end
    end
    if wave or f%(120*fps)==0 then
        local _,_,_,m = Spring.GetTeamResources(s.team,"metal")
        local _,_,_,e = Spring.GetTeamResources(s.team,"energy")
        log("team=%d income=%.1fm/%.1fe built=%d/%d/%d lost=%d/%d/%d%s",s.team,m,e,
            s.count.fighter,s.count.bomber,s.count.tank,s.lost.fighter,s.lost.bomber,s.lost.tank,wave and " attack" or "")
    end
end

local function tick(f)
    if f == 5*fps then
        for i,s in ipairs(sides) do start(s,i-1) end
    end
    if f >= deadline then error("campaign timeout") end
    if next(death) then return end
    for _,entry in ipairs(pending) do
        if Spring.ValidUnitID(entry[2]) and not Spring.GetUnitIsDead(entry[2]) then activate(unpack(entry)) end
    end
    pending = {}
    if f%fps == 0 then
        for _,s in ipairs(sides) do advance(s,f) end
    end
end

local done
function gadget:GameFrame(f)
    if done or f < 5*fps or f%5 ~= 0 then return end
    local ok,err = pcall(tick,f)
    if not ok then
        done = true
        Spring.Echo("WR_FACTIONS FAIL " .. tostring(err))
        Spring.SetGameRulesParam("wr_campaign_done",1)
    end
end
function gadget:GameOver(winners)
    if done then return end
    done = true
    local win = winners and winners[1]
    local valid = (win==0 or win==1) and death[1-win]
    for _,s in ipairs(sides) do
        valid = valid and s.count.fighter > 0 and s.count.bomber > 0
        log("team=%d built %d %s, %d %s, %d %s",s.team,s.count.fighter,s.fighter,s.count.bomber,s.bomber,s.count.tank,s.tank)
    end
    log("winner=%s", win==0 and "Order" or win==1 and "Legion" or "draw")
    Spring.Echo(valid and "WR_FACTIONS PASS campaign" or "WR_FACTIONS FAIL incomplete air campaign")
    Spring.SetGameRulesParam("wr_campaign_done",1)
end
