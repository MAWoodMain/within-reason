-- Recoil Standard, one real commander per side. No spawning, economy overrides,
-- direct damage or scoring wins from material. Optional Cortex openings use replay-derived production orders.
function gadget:GetInfo()
    return {name = "Standard ground campaign", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
local deadline = 900 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(f)
        if f == 1 then Spring.SendCommands("setmaxspeed 80", "setminspeed 80") end
        if f > deadline + fps or Spring.GetGameRulesParam("wr_ground_done") then
            Spring.SendCommands("quitforce")
        end
    end
    function gadget:GameOver() Spring.SendCommands("quitforce") end
    return
end

local config = VFS.Include("luarules/configs/zzz_normal_campaign.lua")
local roster = {
    pelagic = {"zzz_pelagic_commander", "zzz_pelagic_mex", "zzz_pelagic_solar", "zzz_pelagic_yard", "zzz_pelagic_sandcrab", "zzz_pelagic_mudskipper"},
    union = {"zzz_union_foreman", "zzz_union_mex", "zzz_union_solar", "zzz_union_vp", "zzz_union_fav", "zzz_union_spin"},
    dust = {"zzz_column_marshal", "zzz_column_base_mex", "zzz_column_base_solar", "zzz_column_motor_pool", "zzz_dust_technical", "zzz_dust_scorpion"},
    order = {"zzz_votive_commander", "zzz_votive_mex", "zzz_votive_solar", "zzz_votive_arsenal", "zzz_votive_courier", "zzz_votive_pilgrim"},
    armada = {"armcom", "armmex", "armsolar", "armvp", "armfav", "armstump"},
    cortex = {"corcom", "cormex", "corsolar", "corvp", "corfav", "corraid"},
    legion = {"legcom", "legmex", "legsolar", "legvp", "legscout", "leggat"},
}
-- First vehicles from two Comet games. After this prefix the plant
-- continues producing Incisors. Constructors expand or assist production.
local openings = {
    scouts = {"corfav","corfav","corcv","corfav","corfav","corcv","corfav","corfav","corfav","corfav"},
    raiders = {"corgator","corcv","corgator","corgator","corgator","corcv","corgator","corgator"},
}
local sides, contact, done = {}
local order = Spring.GiveOrderToUnit

local function log(fmt, ...)
    Spring.Echo("WR_FACTIONS ground " .. string.format(fmt, ...))
end
local function position(x,z)
    return {x, Spring.GetGroundHeight(x,z), z}
end

function gadget:Initialize()
    -- The faction picker only assigns human teams. For a NullAI opponent
    -- select its private commander here and let BAR perform the normal spawn.
    local enemy = roster[config.away][1]
    if UnitDefNames[enemy].customParams.wr_faction then
        Spring.SetTeamRulesParam(1, "startUnit", UnitDefNames[enemy].id, {allied = true})
    end
    for team=0,1 do
        local _,_,_,_,side = Spring.GetTeamInfo(team, false)
        log("start team=%d side=%s choice=%s", team, tostring(side), tostring(Spring.GetTeamRulesParam(team,"startUnit")))
    end
end

local function start(team, name)
    local commander, mex, solar, plant, scout, tank = unpack(roster[name])
    local units = Spring.GetTeamUnits(team)
    assert(#units == 1, "unexpected starting units")
    local com = units[1]
    local actual = UnitDefs[Spring.GetUnitDefID(com)].name
    assert(actual == commander, "expected " .. commander .. ", got " .. actual)
    local x, _, z = Spring.GetUnitPosition(com)
    local dir = x < Game.mapSizeX / 2 and 1 or -1
    local s = {name=name, team=team, com=com, x=x, z=z, dir=dir, army={}, count=0, losses=0,
        plant=plant, scout=scout, tank=tank, metal=0}
    if team == 1 and config.opening then
        s.opening = openings[config.opening]
        s.tank = "corgator"
        s.expansion = {}
    end
    sides[team] = s
    local function build(unit, dx, dz)
        local def = UnitDefNames[unit]
        assert(Spring.FindUnitCmdDesc(com, -def.id), unit)
        local p = position(x + dir*dx, z + (config.comet and dir or 1)*dz)
        p[4] = dir == 1 and 1 or 3
        assert(Spring.TestBuildOrder(def.id, unpack(p)) > 0, "blocked site " .. unit)
        order(com, -def.id, p, {"shift"})
    end
    if config.comet then
        -- Paired starts rotate around the centre of Comet Catcher Remake 1.8.
        -- Use BAR's spot list and reserve a clear lane east/west of the plant.
        local spots = {}
        local finder = assert(GG.resource_spot_finder, "metal spot finder unavailable")
        for _,spot in ipairs(finder.metalSpotsList or finder.metalSpots) do
            local dx, dz = dir*(spot.x-x), dir*(spot.z-z)
            if dx*dx+dz*dz < 1300^2 and Spring.TestBuildOrder(UnitDefNames[mex].id,
                    spot.x, Spring.GetGroundHeight(spot.x, spot.z), spot.z, dir == 1 and 1 or 3) > 0 then
                spots[#spots+1] = {dx=dx, dz=dz, dist=dx*dx+dz*dz}
            end
        end
        table.sort(spots, function(a,b)
            if a.dist ~= b.dist then return a.dist < b.dist end
            if a.dx ~= b.dx then return a.dx < b.dx end
            return a.dz < b.dz
        end)
        local function extract(i)
            local m = assert(spots[i],"insufficient nearby metal")
            log("mex team=%d dx=%d dz=%d",team,m.dx,m.dz)
            build(mex,m.dx,m.dz)
        end
        if s.opening then
            extract(1)
            extract(2)
            build(solar,-208,-272)
            build("corllt",-208,-176)
            extract(3)
            build(solar,288,256)
            build(plant,272,96)
            build(solar,192,256)
            build("corrad",224,-16)
            build(solar,96,256)
            build(solar,96,160)
            build(solar,96,64)
            for i=4,5 do
                local m = assert(spots[i], "missing expansion spot")
                local p = position(x + dir*m.dx, z + dir*m.dz)
                p[4] = dir == 1 and 1 or 3
                s.expansion[#s.expansion+1] = p
            end
            return
        end
        extract(1)
        build(solar,-112,-112)
        extract(2)
        build(plant,144,32)
        build(solar,112,176)
        extract(3)
        build(solar,0,176)
        build(solar,-112,176)
        extract(4)
        extract(5)
        build(solar,112,-224)
        build(solar,112,-112)
        return
    end
    build(mex,-112,0)
    build(solar,-112,-112)
    build(mex,0,-112)
    build(mex,112,-112)
    build(plant,144,32)
    for i=1,config.late and 6 or 4 do
        build(solar,-112,i*112)
        build(mex,0,i*112)
        if i>1 then build(solar,112,i*112) end
    end
end

function gadget:UnitFinished(id, defID, team)
    local s = sides[team]
    if not s then return end
    local def = UnitDefs[defID]
    if config.opening and def.name == roster[s.name][2] then
        s.extractors = (s.extractors or 0) + 1
    end
    if s.opening and (def.name == "cormex" or def.name == "corcv" or def.name == s.scout or def.name == s.tank) then
        log("opening unit=%s t=%.1f", def.name, Spring.GetGameFrame()/fps)
    end
    if s.opening and def.name == "corcv" then
        local mex = UnitDefNames.cormex.id
        for _,p in ipairs(s.expansion) do
            if Spring.TestBuildOrder(mex, unpack(p)) > 0 then
                order(id, -mex, p, {"shift"})
            end
        end
        s.expansion = {}
        if s.factory then order(id, CMD.GUARD, {s.factory}, {"shift"}) end
    elseif def.name == s.plant then
        s.factory, s.start = id, Spring.GetGameFrame()/fps
    elseif def.name == s.scout or def.name == s.tank then
        s.count = s.count+1
        s.metal = s.metal + def.metalCost
        s.army[id] = {lane=(s.count-1)%7-3}
        if def.name == s.tank then
            s.firstTank = s.firstTank or Spring.GetGameFrame()/fps
            s.tanks = (s.tanks or 0) + 1
            if s.tanks <= 5 then
                log("tank team=%d n=%d t=%.1f", team, s.tanks, Spring.GetGameFrame()/fps)
            end
        end
    end
end

function gadget:UnitDestroyed(id, defID, team)
    local s = sides[team]
    if not s then return end
    if id == s.com then s.dead = true end
    if id == s.factory then s.factory = nil end
    if s.army[id] then
        s.losses = s.losses+1
        s.army[id] = nil
    end
end

function gadget:UnitDamaged(id, defID, team, amount, emp, weapon, projectile, attacker, source, enemy)
    if sides[team] and sides[enemy] and team ~= enemy and amount > 0 and not emp then
        contact = contact or Spring.GetGameFrame()/fps
    end
end

local function advance(s, enemy, time)
    if s.factory and not s.queued then
        s.queued = true
        local scout = UnitDefNames[s.scout].id
        local tank = UnitDefNames[s.tank].id
        assert(Spring.FindUnitCmdDesc(s.factory,-scout) and Spring.FindUnitCmdDesc(s.factory,-tank), s.plant)
        local prefix = s.opening or (config.flank and {} or {s.scout})
        for _,name in ipairs(prefix) do
            local cmd = -UnitDefNames[name].id
            assert(Spring.FindUnitCmdDesc(s.factory,cmd), name)
            order(s.factory, cmd, {}, {})
        end
        -- Shift adds five at a time. Queue more than the commander can assist.
        for i=1,50 do order(s.factory, -tank, {}, {"shift"}) end
        -- Map restrictions can silently reject orders even with a visible button.
        local queue = Spring.GetFactoryCommands(s.factory, #prefix+1)
        for i,name in ipairs(prefix) do
            assert(queue[i] and queue[i].id == -UnitDefNames[name].id, "factory rejected " .. name)
        end
        local nextTank = queue[#prefix+1]
        assert(nextTank and nextTank.id == -tank, "factory rejected " .. s.tank)
        order(s.com, CMD.GUARD, {s.factory}, {"shift"})
    end

    local wave = config.late and 300 or 150
    local launch = time >= wave and (time-wave)%90 == 0
    local state = Spring.GetUnitLosState(enemy.com, s.team, false)
    local visible = state and state.los
    for id,u in pairs(s.army) do
        -- Send scouts as soon as they roll out. Raiders assemble in pairs.
        local dispatch = launch or (s.opening and (config.opening == "scouts" or s.count % 2 == 0))
        if config.peace and time < 360 then dispatch = false end
        if dispatch and not u.sent then
            u.sent = true
            if config.flank then
                -- Rotate the route with the spawn. Each wave skirts the
                -- center, then turns in toward the public enemy start.
                local z = s.z + s.dir*1050 + u.lane*48
                local target = Game.mapSizeX-s.x
                order(id, CMD.FIGHT, position(s.x+s.dir*1250, z), {})
                order(id, CMD.FIGHT, position(target-s.dir*480, z), {"shift"})
                order(id, CMD.FIGHT, position(target, enemy.z+u.lane*48), {"shift"})
            end
        end
        if not u.sent and not u.parked then
            order(id, CMD.MOVE, position(s.x+s.dir*750, s.z+u.lane*85), {})
            u.parked = true
        elseif u.sent then
            if visible and not u.focus then
                order(id,CMD.ATTACK,{enemy.com},{})
            elseif not visible and ((dispatch and not config.flank and (not s.opening or not u.ordered)) or u.focus or not Spring.GetUnitCurrentCommand(id)) then
                -- The only known objective outside LOS is the fixed public spawn.
                order(id,CMD.FIGHT,position(Game.mapSizeX-s.x,enemy.z+u.lane*48),{})
                u.ordered = true
            end
            u.focus = visible
        end
    end
    if config.opening and (time == 180 or time == 360) then
        local _,_,_,income = Spring.GetTeamResources(s.team,"metal")
        log("checkpoint t=%d team=%d mex=%d built=%d losses=%d income=%.1f",time,s.team,s.extractors or 0,s.count,s.losses,income)
    end
    if launch then
        local _,_,_,income = Spring.GetTeamResources(s.team,"metal")
        log("t=%d side=%s built=%d metal=%d losses=%d income=%.1f",time,s.name,s.count,s.metal,s.losses,income)
    end
end

local function finish(result)
    done = true
    for team=0,1 do
        local s = sides[team]
        assert(s and s.start and s.firstTank and s.count >= 2, "incomplete production team " .. team)
        log("team=%d side=%s x=%d factory=%.1f built=%d metal=%d losses=%d firstTank=%.1f",
            team,s.name,s.x,s.start,s.count,s.metal,s.losses,s.firstTank)
    end
    assert(contact, "no enemy damage")
    log("t=%.1f contact=%.1f result=%s",Spring.GetGameFrame()/fps,contact,result)
    Spring.Echo("WR_FACTIONS PASS ground")
    Spring.SetGameRulesParam("wr_ground_done",1)
end

local function tick(frame)
    if frame == 5*fps then
        start(0, config.home)
        start(1, config.away)
    end
    if frame >= deadline then return finish("timeout") end
    if sides[0].dead or sides[1].dead then return end
    for i=0,1 do advance(sides[i], sides[1-i], frame/fps) end
end

function gadget:GameFrame(frame)
    if done or frame < 5*fps or frame%fps ~= 0 then return end
    local ok, err = pcall(tick, frame)
    if not ok then
        done = true
        Spring.Echo("WR_FACTIONS FAIL " .. tostring(err))
        Spring.SetGameRulesParam("wr_ground_done",1)
    end
end
function gadget:GameOver(winners)
    if done then return end
    local win = winners and winners[1]
    if win == 0 or win == 1 then
        assert(sides[1-win].dead, "victory before commander death")
        finish(sides[win].name)
    else
        assert(sides[0].dead and sides[1].dead, "unexpected game end")
        finish("draw")
    end
end
