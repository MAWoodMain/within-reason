-- Real attacks on the unarmed roster. Each constructor also repairs an
-- injured friendly vehicle, with no other repair units present in its lane.
function gadget:GetInfo()
    return {name = "Union support under fire", layer = 500, enabled = true}
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 45", "setmaxspeed 45") end
        if frame > 20000 or Spring.GetGameRulesParam("support_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local land = {"lab","vp","ap","alab","avp","aap","shltx","mex","moho","solar","win","makr",
    "mstor","estor","geo","advsol","fus","afus","mmkr","rad","arad","jamt","drag","seer",
    "ck","ack","cv","acv","rectr","ca","aca","nanotc"}
local sea = {"sy","asy","tide","fmkr","uwms","uwes","uwfus","uwmme","uwmmm","frad","ason",
    "cs","acsub","nanotcplat"}
local repair = {ck=true,ack=true,cv=true,acv=true,rectr=true,ca=true,aca=true,nanotc=true,
    cs=true,acsub=true,nanotcplat=true}
local deep = {uwms=true,uwes=true,uwfus=true,uwmme=true,uwmmm=true,acsub=true,ason=true}
local lanes, failures = {}, {}
local tested, repaired = 0, 0

local function landSite()
    for x = 1300, 3800, 200 do
        for z = 5500, 9500, 200 do
            local h = Spring.GetGroundHeight(x,z)
            if h > 5 and #Spring.GetUnitsInCylinder(x,z,900) == 0 then
                local flat = true
                for i = -120, 240, 40 do
                    for j = -120, 120, 40 do
                        if math.abs(Spring.GetGroundHeight(x+i,z+j)-h) > 3 then flat = false end
                    end
                end
                if flat then return x,z end
            end
        end
    end
    error("no clear firing lane")
end

local function deploy(keys, x, z, water)
    local key = table.remove(keys,1)
    if not key then return end
    local function spawn(name, dx, team)
        local def = assert(UnitDefNames[name],name)
        local y = water and 0 or Spring.GetGroundHeight(x+dx,z)
        local id = assert(Spring.CreateUnit(def.id,x+dx,y+(def.canFly and 110 or 0),z,3,team),name)
        Spring.GiveOrderToUnit(id, CMD.MOVE_STATE, {0}, {})
        Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
        return id
    end
    local id = spawn("zzz_union_"..key,0,0)
    local enemy = deep[key] and "armsub" or water and "armroy" or
        (key == "ca" or key == "aca") and "armjeth" or key == "drag" and "armbull" or "armstump"
    local attacker = spawn(enemy,230,1)
    local lane = {key=key, target=id, attacker=attacker}
    if repair[key] then
        lane.patient = spawn(water and "armroy" or "armbull",-100,0)
        lane.initial = Spring.GetUnitHealth(lane.patient)*0.5
        Spring.SetUnitHealth(lane.patient,lane.initial)
        Spring.GiveOrderToUnit(id,CMD.REPAIR,{lane.patient},{})
    end
    Spring.GiveOrderToUnit(attacker,CMD.ATTACK,key == "drag" and {x,Spring.GetGroundHeight(x,z),z} or {id},{})
    lanes[id] = lane
end

function gadget:UnitDamaged(id, _, _, damage, emp, weapon, _, attacker)
    local lane = lanes[id]
    if lane and damage > 0 and not emp and weapon and weapon >= 0 and attacker == lane.attacker then
        lane.damage = (lane.damage or 0) + damage
    end
end

local function finish(lane)
    local gain = lane.patient and (Spring.GetUnitHealth(lane.patient) or 0) - lane.initial or 0
    if lane.damage then tested = tested + 1 end
    if gain > 1 then repaired = repaired + 1 end
    if not lane.damage or (lane.patient and gain <= 1) then failures[#failures+1] = lane.key end
    Spring.Echo(("WR_FACTIONS support %s damage %.1f repair %.1f"):format(lane.key,lane.damage or 0,gain))
    for _, id in ipairs({lane.target,lane.attacker,lane.patient}) do
        if Spring.ValidUnitID(id) then Spring.DestroyUnit(id,false,true) end
    end
end

local x,z
function gadget:GameFrame(frame)
    if frame < 150 then return end
    if not x then x,z = landSite() end
    local phase = (frame-150)%450
    if phase == 0 then
        if #land + #sea == 0 then
            local result = #failures == 0 and "PASS" or "FAIL"
            Spring.Echo("WR_FACTIONS "..result.." support hits "..tested.." repairs "..repaired.." "..table.concat(failures,","))
            Spring.SetGameRulesParam("support_done",1)
            return
        end
        deploy(land,x,z,false)
        deploy(sea,4800,1400,true)
    elseif phase == 420 then
        for _,lane in pairs(lanes) do finish(lane) end
        lanes = {}
    elseif phase % 5 == 0 then
        Spring.AddTeamResource(0,"m",100)
        Spring.AddTeamResource(0,"e",1000)
        for _,lane in pairs(lanes) do
            if lane.damage and not lane.stopped then
                Spring.GiveOrderToUnit(lane.attacker,CMD.STOP,{}, {})
                lane.stopped = true
            end
        end
    end
end
