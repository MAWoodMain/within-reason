-- Equal-budget combat probes. Never use these spawned units in a campaign.
function gadget:GetInfo() return {name="Scout counter trials",layer=500,enabled=true} end
local fps=Game.gameSpeed
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(f)
        if f==1 then Spring.SendCommands("setmaxspeed 80","setminspeed 80") end
        if Spring.GetGameRulesParam("wr_counter_done") or f>1800*fps then Spring.SendCommands("quitforce") end
    end
    return
end
local function log(fmt,...)
    Spring.Echo("WR_FACTIONS counter "..string.format(fmt,...))
end
local function info(id,role)
    local d=assert(UnitDefNames[id],id)
    log("def id=%s role=%s hp=%g speed=%g slope=%s depth=%s sight=%s radar=%s metal=%g energy=%g work=%g power=%g fly=%s cloak=%s",
        id,role,d.health,d.speed,tostring(d.maxSlope),tostring(d.maxWaterDepth),tostring(d.losRadius),tostring(d.radarRadius),
        d.metalCost,d.energyCost,d.buildTime,d.buildSpeed,tostring(d.canFly),tostring(d.canCloak))
    for i,slot in ipairs(d.weapons) do
        local w=WeaponDefs[slot.weaponDef]
        local targets={}
        for k,v in pairs(slot.onlyTargets or {}) do if v then targets[#targets+1]=tostring(k) end end
        table.sort(targets)
        log("weapon id=%s slot=%d type=%s range=%s damage=%s reload=%s aoe=%s projectile=%s salvo=%s targets=%s",
            id,i,tostring(w.type),tostring(w.range),tostring(w.damages[0]),tostring(w.reload),
            tostring(w.damageAreaOfEffect),tostring(w.projectileSpeed),tostring(w.salvoSize),table.concat(targets,","))
    end
end
local technical="zzz_dust_technical"
local scorpion="zzz_dust_scorpion"
local candidates={{"armflea"},{"armpw"},{"armflea","armpw"}}
local threats={{technical,technical,technical},{technical,scorpion},{"armflea","armflea","armflea","armflea","armflea","armflea"}}
local jobs={}
for _,threat in ipairs(threats) do
    for _,basis in ipairs({"metalCost","buildTime"}) do
        for _,gap in ipairs({360,820}) do
            for _,dir in ipairs({1,-1}) do
                jobs[#jobs+1]={threat=threat,basis=basis,gap=gap,dir=dir}
            end
        end
    end
end
local function cost(list,key)
    local sum=0
    for _,id in ipairs(list) do sum=sum+UnitDefNames[id][key] end
    return sum
end
local function force(pattern,job)
    local target=cost(job.threat,job.basis)
    local n=math.max(1,math.floor(0.5+target/cost(pattern,job.basis)))
    local result={}
    for j=1,n do for _,id in ipairs(pattern) do result[#result+1]=id end end
    return result
end
local lanes,members,terrain={},{},{}
local index,setup,failed=0,5*fps,false
local function spawn(lane,team,list,dir)
    local side={list=list,units={},metal=cost(list,"metalCost"),work=cost(list,"buildTime")}
    for i,name in ipairs(list) do
        local x=lane.x-dir*(lane.job.gap/2+math.floor((i-1)/7)*68)
        local z=lane.z+((i-1)%7-(math.min(#list,7)-1)/2)*64
        local u=assert(Spring.CreateUnit(name,x,Spring.GetGroundHeight(x,z),z,dir==1 and 1 or 3,team))
        Spring.GiveOrderToUnit(u,CMD.FIRE_STATE,{0},{})
        members[u]=lane
        side.units[u]={value=UnitDefNames[name].metalCost,dir=dir,z=z,wing=i%2==0 and 1 or -1}
    end
    return side
end
function gadget:UnitDamaged(u,_,_,damage,_,_,_,a)
    if damage>0 and members[u] and members[a] and members[u]~=members[a] then failed=true end
end
local function engage(lane,side)
    for u,v in pairs(side.units) do
        local target=lane.x+v.dir*lane.job.gap/2
        Spring.GiveOrderToUnit(u,CMD.FIRE_STATE,{2},{})
        if lane.flank and side==lane.a then
            local z=lane.z+v.wing*330
            Spring.GiveOrderToUnit(u,CMD.MOVE,{lane.x,Spring.GetGroundHeight(lane.x,z),z},{})
        end
        Spring.GiveOrderToUnit(u,CMD.FIGHT,{target,Spring.GetGroundHeight(target,v.z),v.z},{"shift"})
    end
end
local function survivors(side)
    local alive,value=0,0
    for u,v in pairs(side.units) do
        if Spring.ValidUnitID(u) and not Spring.GetUnitIsDead(u) then
            alive=alive+1
            value=value+v.value
        end
    end
    return alive,side.metal-value
end
local function tick(f)
    assert(not failed,"cross-lane damage")
    if f==setup then
        index=index+1
        if index==1 then
            for _,id in ipairs(Spring.GetAllFeatures()) do terrain[id]=true end
            for _,v in ipairs({{"armflea","scout"},{"armpw","raider"},{technical,"scout"},{scorpion,"raider"},
                {"armlab","factory"},{"zzz_column_motor_pool","factory"},{"armck","constructor"},{"zzz_column_worker","constructor"}}) do info(unpack(v)) end
        end
        for _,id in ipairs(Spring.GetAllFeatures()) do if not terrain[id] then Spring.DestroyFeature(id) end end
        local job=jobs[index]
        lanes,members={},{}
        for i,pattern in ipairs(candidates) do
            for j=1,2 do
                local lane={x=Game.mapSizeX*(i-0.5)/3,z=Game.mapSizeZ*(j-0.5)/2,job=job,flank=j==2}
                lane.a=spawn(lane,0,force(pattern,job),job.dir)
                lane.b=spawn(lane,1,job.threat,-job.dir)
                lanes[#lanes+1]=lane
            end
        end
    elseif f==setup+fps then
        for _,l in ipairs(lanes) do engage(l,l.a); engage(l,l.b) end
    elseif f>setup+fps then
        local complete=true
        for _,l in ipairs(lanes) do
            if not l.done then
                local a,lossA=survivors(l.a)
                local b,lossB=survivors(l.b)
                local age=f-setup-fps
                if a==0 or b==0 or age>=45*fps then
                    log("trial seed=%d basis=%s gap=%d dir=%d flank=%d left=%s right=%s metalA=%d metalB=%d workA=%d workB=%d aliveA=%d aliveB=%d lostA=%d lostB=%d frames=%d",
                        arenaSeed,l.job.basis,l.job.gap,l.job.dir,l.flank and 1 or 0,table.concat(l.a.list,","),table.concat(l.b.list,","),
                        l.a.metal,l.b.metal,l.a.work,l.b.work,a,b,lossA,lossB,age)
                    l.done=true
                    for _,side in ipairs({l.a,l.b}) do
                        for u in pairs(side.units) do if Spring.ValidUnitID(u) and not Spring.GetUnitIsDead(u) then Spring.DestroyUnit(u,false,true) end end
                    end
                else complete=false end
            end
        end
        if complete then
            if index==#jobs then return true end
            setup=f+3*fps
        end
    end
end
function gadget:GameFrame(f)
    if f<setup or f%3~=0 then return end
    local ok,result=pcall(tick,f)
    if not ok or result then
        Spring.Echo(ok and "WR_FACTIONS PASS counters" or "WR_FACTIONS FAIL "..tostring(result))
        Spring.SetGameRulesParam("wr_counter_done",1)
        gadgetHandler:RemoveGadget(self)
    end
end
