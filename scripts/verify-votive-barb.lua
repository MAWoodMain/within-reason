-- Full Metal Plate 1.7. Team zero follows a ground build order; the other side
-- is operated by BARb. Give only normal unit orders. The two start positions
-- are fixed by the public match script; all new targeting uses LOS.
function gadget:GetInfo()
    return {name="Order ground operations",layer=500,enabled=true}
end

local fps, deadline = Game.gameSpeed, 2100 * Game.gameSpeed
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(f)
        if f == 1 then Spring.SendCommands("setminspeed 20","setmaxspeed 20") end
        if f >= deadline+30 or Spring.GetGameRulesParam("wr_army_done") then Spring.SendCommands("quitforce") end
    end
    local ended
    function gadget:GameOver() ended=Spring.GetTimer() end
    function gadget:Update()
        if ended and Spring.DiffTimers(Spring.GetTimer(),ended)>0.25 then Spring.SendCommands("quitforce") end
    end
    return
end

local function log(format,...)
    Spring.Echo("WR_FACTIONS ground " .. string.format("t=%.1fs ",Spring.GetGameFrame()/fps) .. string.format(format,...))
end
local homeX, homeZ = 2048,6144
local objectiveX,objectiveZ = 10240,6144
local visibleLeader,lastX,lastZ,lastSeen
local order = Spring.GiveOrderToUnit
local function pos(x,z)
    return {x,Spring.GetGroundHeight(x,z),z}
end
local function def(key)
    return assert(UnitDefNames["zzz_votive_"..key],"missing "..key)
end
local function site(builder,key,x,z,facing)
    local p=pos(homeX+x,homeZ+z)
    p[4]=facing or 0
    order(builder,-def(key).id,p,{"shift"})
end
local function command(id)
    -- Keep the center aisle clear. Alternate cheap power with extraction.
    site(id,"mex",-112,0)
    site(id,"wind",0,-112)
    site(id,"wind",-112,-112)
    site(id,"mex",112,-112)
    site(id,"mex",-112,112)
    site(id,"arsenal",144,0,1)
    site(id,"wind",112,112)
    for i=2,18 do
        local z=i*112
        site(id,"wind",112,z)
        site(id,"mex",-112,z)
        if i==4 then site(id,"wind",112,z+56) end
        if i==5 then site(id,"tower",224,z) end
        if i==7 then site(id,"belfry",224,z) end
        if i==11 then site(id,"radar",224,z) end
    end
    for i=18,0,-1 do
        local z=i*112
        site(id,"wind",-560,z)
        site(id,"mex",-336,z)
    end
    site(id,"tower",-560,-144)
    site(id,"belfry",-336,-144)
    -- End in the protected rear of the economy.
    order(id,CMD.MOVE,pos(homeX-512,homeZ-320),{"shift"})
end

local tinkerCount=0
local function expand(id)
    tinkerCount=tinkerCount+1
    if tinkerCount==1 then
        -- Nanos serve both factories. Route behind the production pads.
        site(id,"wind",320,-128)
        site(id,"wind",320,-224)
        site(id,"scribe",224,-224)
        site(id,"wind",320,-320)
        site(id,"scribe",128,-224)
        site(id,"forge",144,-448,1)
        site(id,"scribe",32,-224)
        site(id,"scribe",-64,-224)
        site(id,"vault",-96,-384)
        site(id,"belfry",16,-560)
        site(id,"radar",160,-624)
    elseif tinkerCount==2 then
        for i=0,14 do
            local z=-704-i*112
            site(id,"wind",112,z)
            site(id,"mex",-112,z)
        end
        for i=14,0,-1 do
            local z=-704-i*112
            site(id,"wind",-560,z)
            site(id,"mex",-336,z)
        end
    else
        site(id,"tower",768,304)
        site(id,"belfry",896,304)
        site(id,"tower",768,-304)
        site(id,"arsenal",608,-608,1)
        for i=0,5 do site(id,"scribe",432,-416-i*80) end
        site(id,"arsenal",608,-1040,1)
        for i=0,5 do site(id,"scribe",432,-960-i*80) end
    end
end
local function tech(id)
    for i=1,4 do
        local z=-1152-512*i
        site(id,"moho",352,z)
        site(id,"reactor",352,z-144)
        site(id,"moho",352,z-288)
        site(id,"choir",352,z-416)
    end
    site(id,"basilica",752,-3168,1)
end

local vehicle={"pilgrim","pilgrim","lancer","pilgrim","reliquary","censer","lancer","pilgrim","censer","pilgrim","confessor"}
local elite={"organ","toller","exarch","martyr","toller","organ","penitent","toller"}
local factories,firstFactory={},nil
local function produce(id,key)
    local opening,loop={},vehicle
    if key=="arsenal" and not firstFactory then
        firstFactory=id
        opening={"tinker","pilgrim","pilgrim","tinker","lancer","pilgrim","reliquary","pilgrim","censer","tinker"}
    elseif key=="forge" then
        opening={"martyr","prelate"}
        loop=elite
    elseif key=="basilica" then
        loop={"requiem","sexton","carillon"}
    end
    factories[id]=loop
    for _,name in ipairs(opening) do order(id,-def(name).id,{},{"shift"}) end
    for _,name in ipairs(loop) do order(id,-def(name).id,{},{"shift"}) end
    log("%s online",key)
end

local army,losses,serial={},0,0
local function deploy(id,key,frame)
    serial=serial+1
    local lane=serial%7-3
    local aa=key=="reliquary" or key=="exarch"
    local support=aa or key=="confessor"
    army[id]={key=key,support=support,lane=lane,age=frame}
    if support then
        order(id,CMD.MOVE,pos(3300,homeZ+lane*80),{})
    else
        order(id,CMD.FIGHT,pos(3550,homeZ+lane*95),{})
    end
end
local function activate(id,key,frame)
    if key=="commander" then command(id)
    elseif key=="tinker" then expand(id)
    elseif key=="prelate" then tech(id)
    elseif key=="arsenal" or key=="forge" or key=="basilica" then produce(id,key)
    elseif key=="scribe" then
        local best,dist=nil,400
        for fac,loop in pairs(factories) do
            local d=Spring.GetUnitSeparation(id,fac,true)
            if d and d<dist then best,dist=fac,d end
        end
        if best then order(id,CMD.GUARD,{best},{}) end
    elseif def(key).speed>0 then deploy(id,key,frame) end
end

-- Independent observer, read only after GameOver. These counters are never
-- passed to the controller or its targeting routines.
local opposition={completed=0, factories=0, mobile=0, commander="unknown"}
local pending={}
function gadget:UnitFinished(id,defID,team)
    if team==1 then
        local d=UnitDefs[defID]
        opposition.completed=opposition.completed+1
        if d.customParams.iscommander then opposition.commander=d.name
        elseif d.isFactory then opposition.factories=opposition.factories+1
        elseif (d.speed or 0)>0 and d.weapons and #d.weapons>0 then opposition.mobile=opposition.mobile+1 end
    end
    if team~=0 then return end
    local key=UnitDefs[defID].name:match("^zzz_votive_(.*)")
    if key and key~="commander" then
        pending[#pending+1]={id,key}
    end
end
function gadget:UnitEnteredLos(id,team,ally,kind)
    if ally~=0 or team~=1 then return end
    if not Spring.GetUnitLosState(id,0,false).los then return end
    local defID=kind or Spring.GetUnitDefID(id)
    if defID and UnitDefs[defID].customParams.iscommander then visibleLeader=id end
end
function gadget:UnitLeftLos(id,team,ally)
    if ally==0 and id==visibleLeader then visibleLeader=nil end
end
local death={}
function gadget:UnitDestroyed(id,defID,team,attacker,attackerDef,attackerTeam)
    if army[id] then losses=losses+1 end
    army[id],factories[id]=nil,nil
    -- Outcome evidence only. Hidden deaths are not used for command decisions.
    if UnitDefs[defID].customParams.iscommander then
        death[team]=true
        log("commander lost team=%d attackerTeam=%s killer=%s",team,tostring(attackerTeam),attackerDef and UnitDefs[attackerDef].name or "unknown")
    end
end

local function push(frame)
    if visibleLeader then
        local state=Spring.GetUnitLosState(visibleLeader,0,false)
        if state and state.los then
            local x,_,z=Spring.GetUnitPosition(visibleLeader)
            if not lastSeen or frame-lastSeen>fps*25 then log("commander in sight x=%d z=%d",x,z) end
            lastX,lastZ,lastSeen=x,z,frame
        else visibleLeader=nil end
    end
    local fresh=lastSeen and frame-lastSeen<fps*110
    local n,front,near=0,0,nil
    for id,u in pairs(army) do
        n=n+1
        local x,_,z=Spring.GetUnitPosition(id)
        if x and not u.support and x>front then front,near=x,id end
        if x and not u.support and visibleLeader and (x-lastX)^2+(z-lastZ)^2<1500^2 then
            if not u.focus then
                order(id,CMD.ATTACK,{visibleLeader},{})
                u.focus=true
            end
        elseif x then
            local due=frame%(fps*36)==0 or u.focus or not Spring.GetUnitCurrentCommand(id)
            if due and frame-u.age>fps*4 and (frame>fps*165 or u.focus) then
                local tx,tz=objectiveX,objectiveZ
                if fresh then tx,tz=lastX,lastZ
                elseif x>objectiveX-850 then
                    local turn=math.floor(frame/(fps*36))+u.lane
                    tx=objectiveX+math.cos(turn*1.8)*1300
                    tz=objectiveZ+math.sin(turn*1.4)*1700
                end
                if u.support then
                    order(id,CMD.MOVE,pos(math.min(tx-230,math.max(x,front-140)),tz+u.lane*64),{})
                else
                    order(id,CMD.FIGHT,pos(tx,tz+u.lane*(fresh and 42 or 96)),{})
                end
                u.focus=nil
            end
        end
    end
    if frame%(120*fps)==0 then
        local m,_,_,mi=Spring.GetTeamResources(0,"metal")
        local e,_,_,ei=Spring.GetTeamResources(0,"energy")
        log("income=%.1fm %.1fe stored=%dm %de army=%d lost=%d front=%d",mi,ei,m,e,n,losses,front)
    end
end

local function tick(f)
    if f==150 then
        local id=assert(Spring.GetTeamUnitsByDefs(0,def("commander").id)[1],"no Order commander")
        local x,_,z=Spring.GetUnitPosition(id)
        log("start x=%d z=%d map=%dx%d",x,z,Game.mapSizeX,Game.mapSizeZ)
        homeX,homeZ=x,z
        command(id)
    end
    for _,u in ipairs(pending) do
        if Spring.ValidUnitID(u[1]) and not Spring.GetUnitIsDead(u[1]) then activate(u[1],u[2],f) end
    end
    pending={}
    if f%(fps*5)==0 then
        for id,loop in pairs(factories) do
            local queue=Spring.GetFullBuildQueue(id)
            if queue and #queue<3 then
                for _,name in ipairs(loop) do order(id,-def(name).id,{},{"shift"}) end
            end
        end
    end
    if f%(fps*2)==0 then push(f) end
    if f>=deadline then error("timeout") end
end

local done
function gadget:GameFrame(f)
    if done or f<150 or f%5~=0 then return end
    local ok,err=pcall(tick,f)
    if not ok then
        done=true
        Spring.Echo("WR_FACTIONS FAIL "..tostring(err))
        Spring.SetGameRulesParam("wr_army_done",1)
    end
end
function gadget:GameOver(winners)
    if done then return end
    done=true
    local win=winners and winners[1]
    log("BARb commander=%s completed=%d factories=%d armedMobile=%d",opposition.commander,
        opposition.completed,opposition.factories,opposition.mobile)
    log("winner=%s produced=%d losses=%d",win==0 and "Order" or win==1 and "Legion" or "draw",serial,losses)
    local valid = (win==0 or win==1) and death[1-win] and opposition.commander=="legcom"
        and opposition.factories>0 and opposition.mobile>0 and serial>0
    Spring.Echo(valid and "WR_FACTIONS PASS ground match" or "WR_FACTIONS FAIL incomplete ground match")
    Spring.SetGameRulesParam("wr_army_done",1)
end
