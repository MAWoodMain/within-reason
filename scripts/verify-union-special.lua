-- npm run verify:factions -- --union --special [--sea]
-- Five opponents, mirrored approaches. Stock gunships repeat the same strikes.
function gadget:GetInfo()
    return {name = "Union specialist trials", layer = 500, enabled = true}
end

local sea = scenario == "sea"
local fps = Game.gameSpeed
local deadline = 3000 * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 60", "setmaxspeed 60") end
        if frame >= deadline or Spring.GetGameRulesParam("wr_union_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local rivals = {
    {name="Armada", tank="armstump", heavy="armraz", aa="armflak", ship="armroy"},
    {name="Cortex", tank="corraid", heavy="cordemon", aa="corflak", ship="corroy"},
    {name="Legion", tank="leggat", heavy="legkeres", aa="legflak", ship="legnavydestro"},
    {name="Order", tank="zzz_votive_pilgrim", heavy="zzz_votive_sexton", aa="zzz_votive_choir", ship="zzz_votive_abbot"},
    {name="Dust", tank="zzz_dust_scorpion", heavy="zzz_column_heavy_convoy", aa="zzz_column_base_battery", ship="zzz_column_sea_dredger"},
}
local waves, results = {}, {}
local function series(name, role, budget, short, long, spacing)
    local result = {name=name, role=role, sums={}, count=0}
    results[#results+1] = result
    for _, gap in ipairs({short, long}) do
        for _, dir in ipairs({1, -1}) do
            -- Two known open-water bays on Supreme Isthmus. On land run
            -- all five lanes at once, spaced one fifth map height apart.
            local size = sea and 2 or #rivals
            for first=1,#rivals,size do
                waves[#waves+1] = {name=name, role=role, budget=budget, gap=gap, dir=dir,
                    result=result, step=spacing, first=first, last=math.min(first+size-1, #rivals)}
            end
        end
    end
end
if sea then
    series("zzz_union_dishwasher", "ship", 3520, 420, 870, 124)
else
    series("zzz_union_roomba", "tank", 720, 180, 760, 64)
    series("zzz_union_toaster", "tank", 900, 180, 760, 64)
    series("zzz_union_fridge", "tank", 3000, 300, 900, 72)
    series("zzz_union_blender", "heavy", 15000, 320, 1250, 124)
    for _, name in ipairs({"zzz_union_fryer", "armbrawl"}) do
        series(name, "open", 1240, 650, 1350, 100)
        series(name, "guarded", 1240, 650, 1350, 100)
    end
    -- Compare Cold Reception with its inherited Bull chassis in the same
    -- outnumbered engagements. Both use their live, unassisted weapons.
    series("armbull", "tank", 3000, 300, 900, 72)
    -- Repeat the T3 test allowing both sides to maneuver, as in the arena.
    series("zzz_union_blender", "maneuver", 15000, 320, 1250, 124)
end

local function log(format, ...)
    Spring.Echo("WR_FACTIONS " .. string.format(format, ...))
end

local lanes, members, hits, terrain = {}, {}, {}, {}
local wave, start, go, w, crossHit, frost = 0, 5*fps
local function deploy(side, name, count, offset)
    local def = assert(UnitDefNames[name], name)
    local left, lane = count, side.lane
    while left > 0 do
        local n = math.min(7, left)
        local x = lane.x - side.dir * (w.gap / 2 + offset)
        for i=1,n do
            local z = lane.z + (i - (n+1)/2) * w.step
            local h = Spring.GetGroundHeight(x,z)
            assert(not sea or h < -50, "shallow berth")
            local y = sea and 0 or h + (def.canFly and 130 or 0)
            local id = assert(Spring.CreateUnit(def.id,x,y,z,side.dir == 1 and 1 or 3,side.team), name)
            Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
            Spring.GiveOrderToUnit(id, CMD.MOVE_STATE, {w.role == "maneuver" and 1 or 0}, {})
            members[id] = side
            side.cost = side.cost + def.metalCost
            side.units[#side.units+1] = {id=id, cost=def.metalCost, z=z}
        end
        left, offset = left-n, offset + w.step
    end
end

local function setup()
    for _, id in ipairs(Spring.GetAllFeatures()) do
        if not terrain[id] then Spring.DestroyFeature(id) end
    end
    wave, lanes, members = wave+1, {}, {}
    w = waves[wave]
    for i=w.first,w.last do
        local rival = rivals[i]
        local lane = {name=rival.name, x=Game.mapSizeX/2, z=(i-.5)*Game.mapSizeZ/#rivals}
        if sea then
            if i == w.first then lane.x, lane.z = 4800, 1400 else lane.x, lane.z = 7728, 8288 end
        end
        lane.a = {lane=lane, team=0, dir=w.dir, cost=0, units={}}
        lane.b = {lane=lane, team=1, dir=-w.dir, cost=0, units={}}
        local cost = UnitDefNames[w.name].metalCost
        local name = w.role == "maneuver" and rival.heavy or rival[w.role] or rival.tank
        local price = UnitDefNames[name].metalCost
        local aa = w.role == "guarded" and UnitDefNames[rival.aa].metalCost or 0
        local best, a, b = math.huge
        -- Round to whole chassis near the target budget. Keep four aircraft
        -- for both strikes against a particular defense, even when unmatched.
        local radius = (w.role == "open" or w.role == "guarded") and 0 or 2
        local target = math.floor(w.budget / cost + .5)
        for n=target-radius,target+radius do
            local m = math.floor((cost*n-aa)/price + .5)
            local diff = math.abs(n*cost / (m*price+aa) - 1) + math.abs(n-target)*.025
            if diff < best then best,a,b = diff,n,m end
        end
        local function attackers()
            deploy(lane.a, w.name, a, 0)
        end
        local function defenders()
            if w.role == "guarded" then
                deploy(lane.b, rival.aa, 1, 160)
                lane.flak = lane.b.units[1].id
            end
            deploy(lane.b, name, b, 0)
        end
        if w.dir == 1 then attackers() defenders() else defenders() attackers() end
        assert(math.abs(lane.a.cost / lane.b.cost - 1) <= .13, rival.name .. " unequal budgets")
        lanes[#lanes+1] = lane
    end
    go = start + fps
end

function gadget:UnitDamaged(id, _, _, damage, emp, weapon, _, attacker)
    local a,b = members[attacker], members[id]
    if emp or not b or damage <= 0 or not weapon or weapon < 0 then return end
    if a and a.lane ~= b.lane then crossHit = a.lane.name .. " to " .. b.lane.name end
    local def = WeaponDefs[weapon]
    if b.team == 1 and def and def.name == "zzz_union_roomba_detonation" then
        hits.blast = math.max(hits.blast or 0, damage)
        b.lane.a.hit = true
    end
    if a and a ~= b then
        a.hit = true
        if a.team == 0 and def then hits[w.name .. def.type] = true end
        if attacker == a.lane.flak then a.lane.intercepted = true end
    end
end

local function engage(lane)
    for _, side in ipairs({lane.a, lane.b}) do
        for _, u in ipairs(side.units) do
            Spring.GiveOrderToUnit(u.id, CMD.FIRE_STATE, {2}, {})
            -- Gunship targets hold position. Leave target selection and
            -- visibility to the engine. Roombas need only close to detonate.
            if side == lane.a or (w.role ~= "open" and w.role ~= "guarded") then
                local x = lane.x + side.dir * w.gap / 2
                local cmd = side == lane.a and w.name == "zzz_union_roomba" and CMD.MOVE or CMD.FIGHT
                Spring.GiveOrderToUnit(u.id, cmd, {x, sea and 0 or Spring.GetGroundHeight(x,u.z), u.z}, {})
            end
        end
    end
end

local function value(side, frame)
    local sum = 0
    for _, u in ipairs(side.units) do
        local hp,maxHP = Spring.GetUnitHealth(u.id)
        if hp and hp > 0 and not (GG.Crashing and GG.Crashing[u.id]) then
            sum = sum + u.cost * math.min(1,hp/maxHP)
            if w.name == "zzz_union_fridge" and side.team == 1 and not frost then
                local speed = Spring.GetUnitMoveTypeData(u.id).maxSpeed
                u.speed = u.speed or speed
                if (Spring.GetUnitRulesParam(u.id, "zzz_union_frost") or 0) > frame and speed < u.speed*.99 then
                    frost = speed / u.speed
                end
            end
        end
    end
    return 100 * sum / side.cost
end

local function score(lane, frame)
    local a,b = value(lane.a,frame), value(lane.b,frame)
    if not lane.ending and (a == 0 or b == 0) then lane.ending = frame + 3*fps end
    if frame < (lane.ending or deadline) and frame-go < 55*fps then return end
    assert(lane.a.hit or lane.b.hit, "no contact " .. w.name .. " " .. lane.name)
    if w.role == "guarded" then assert(lane.intercepted, "no AA hits " .. lane.name) end
    log("special %s %s %s gap=%d dir=%d metal=%d/%d retained=%.2f/%.2f delta=%+.2f t=%.1f",
        w.name, w.role, lane.name, w.gap, w.dir, lane.a.cost, lane.b.cost, a,b,a-b,(frame-go)/fps)
    local result = w.result
    result.sums[lane.name] = (result.sums[lane.name] or 0) + a - b
    result.count = result.count + 1
    for _,side in ipairs({lane.a,lane.b}) do
        for _,u in ipairs(side.units) do
            if Spring.ValidUnitID(u.id) then Spring.DestroyUnit(u.id, false, true) end
        end
    end
    lane.done = true
end

local function tick(frame)
    assert(not crossHit, "lanes crossed " .. tostring(crossHit))
    assert(frame < deadline-fps, "Union trials timeout")
    if frame < start then return end
    if wave == 0 then
        for _,id in ipairs(Spring.GetAllFeatures()) do terrain[id] = true end
        for team=0,1 do Spring.SetTeamResource(team,"es",100000) end
    end
    if frame % fps == 0 then
        for team=0,1 do Spring.AddTeamResource(team,"e",100000) end
    end
    if frame == start then setup() end
    if frame < go then return end
    local done = true
    for _,lane in ipairs(lanes) do
        if frame == go then engage(lane) end
        if not lane.done then score(lane, frame) end
        done = done and lane.done
    end
    if not done then return end
    if wave == #waves then
        for _, result in ipairs(results) do
            assert(result.count == 4 * #rivals, "incomplete trials for " .. result.name)
            local row = {}
            for i, rival in ipairs(rivals) do
                row[i] = string.format("%s=%+.1f", rival.name, result.sums[rival.name] / 4)
            end
            log("special mean %s %s %s", result.name, result.role, table.concat(row," "))
        end
        if sea then
            assert(hits.zzz_union_dishwasherCannon, "Dishwasher did not score a cannon hit")
        else
            log("special peak blast=%s slowed speed=%s", tostring(hits.blast), tostring(frost))
            assert(hits.blast and hits.blast > 400, "missing contact detonation")
            assert(hits.zzz_union_blenderMelee, "missing Blender melee damage")
            assert(hits.zzz_union_fryerFlame and hits.zzz_union_toasterFlame, "missing flame damage")
            assert(frost and math.abs(frost-.7) < .01, "missing 30% slow")
        end
        return true
    end
    start = frame + 8*fps
end

function gadget:GameFrame(frame)
    if frame % 5 ~= 0 then return end
    local ok, done = pcall(tick, frame)
    if not ok or done then
        if ok then log("PASS Union specialist trials") else log("FAIL Union specialist trials %s", tostring(done)) end
        Spring.SetGameRulesParam("wr_union_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
