-- Ravaged Remake 1.2, six minutes. Team 1 executes the opening.
-- The observed completion order informs the queues. Paths and targeting
-- below are test policies. Neither side gets a resource or unit grant.
function gadget:GetInfo()
    return {name="Flea opening", layer=500, enabled=true}
end
local fps = Game.gameSpeed
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(f)
        if f == 1 then Spring.SendCommands("setmaxspeed 80", "setminspeed 80") end
        if Spring.GetGameRulesParam("wr_flea_done") or f > 362*fps then Spring.SendCommands("quitforce") end
    end
    function gadget:GameOver() Spring.SendCommands("quitforce") end
    return
end
local config = VFS.Include("luarules/configs/zzz_normal_campaign.lua")
local roles = {
    armada = {com="armcom",mex="armmex",wind="armwin",solar="armsolar",factory="armlab",
        scout="armflea",worker="armck",raider="armpw",tower="armllt"},
    cortex = {com="corcom",mex="cormex",wind="corwin",solar="corsolar",factory="corlab",
        scout="corak",worker="corck",raider="corak",tower="corllt"},
    dust = {com="zzz_column_marshal",mex="zzz_column_base_mex",wind="zzz_column_base_wind",
        solar="zzz_column_base_solar",factory="zzz_column_motor_pool",scout="zzz_dust_technical",
        worker="zzz_column_worker",raider="zzz_dust_scorpion",tower="zzz_column_base_nest"},
}
local teams, done = {}, false
local function log(fmt,...)
    Spring.Echo("WR_FACTIONS flea "..string.format(fmt,...))
end
local function point(x,z) return {x,Spring.GetGroundHeight(x,z),z} end
local function command(u,c,p,opts)
    assert(Spring.FindUnitCmdDesc(u,c), "illegal order "..c)
    Spring.GiveOrderToUnit(u,c,p,opts or {})
end
function gadget:Initialize()
    if config.away == "dust" then
        Spring.SetTeamRulesParam(1,"startUnit",UnitDefNames[roles.dust.com].id,{allied=true})
    end
end
local function start(t,name)
    local r=roles[name]
    local com=Spring.GetTeamUnits(t)[1]
    assert(UnitDefs[Spring.GetUnitDefID(com)].name==r.com,"commander "..name)
    local x,_,z=Spring.GetUnitPosition(com)
    local dir=(config.valley and z>3584 or not config.valley and x<2560) and 1 or -1
    local s={r=r,x=x,z=z,dir=dir,team=t,com=com,army={},builders={},counts={},live={},sites={},completed={},mexLost=0,workerLost=0,defence=0}
    teams[t]=s
    if config.calibrated then log("start team=%d faction=%s x=%d z=%d fps=%d",t,name,x,z,fps) end
    local function site(role,dx,dz)
        local p=point(x+dir*dx,z+dir*dz)
        p[4]=dir==1 and 2 or 0
        local def=UnitDefNames[r[role]]
        assert(Spring.TestBuildOrder(def.id,unpack(p))>0,"blocked "..r[role])
        return p
    end
    local function build(role,dx,dz)
        command(com,-UnitDefNames[r[role]].id,site(role,dx,dz),{"shift"})
    end
    local spots={}
    local finder=assert(GG.resource_spot_finder)
    for _,m in ipairs(finder.metalSpotsList or finder.metalSpots) do
        local dx,dz=dir*(m.x-x),dir*(m.z-z)
        if dx*dx+dz*dz < (config.calibrated and 2650 or 850)^2 then
            spots[#spots+1]={dx=dx,dz=dz,d=dx*dx+dz*dz}
        end
    end
    table.sort(spots,function(a,b) return a.d<b.d or a.d==b.d and a.dx<b.dx end)
    assert(#spots>=4,"insufficient deposits")
    for i=1,4 do log("spot team=%d n=%d x=%d z=%d",t,i,spots[i].dx,spots[i].dz) end
    for i=1,2 do
        local m=spots[i]
        -- Build on the near edge of the two broad starting deposits.
        local inset=config.calibrated and not config.valley and 48 or 0
        build("mex",m.dx+(m.dx>0 and -inset or inset),m.dz)
    end
    if config.calibrated then
        s.sites=spots
        for _,m in ipairs(spots) do
            -- Spawn-relative Ravaged corridors. Home deposits are shared.
            m.lane=m.d<850^2 and "home" or m.dz>-600 and "across" or m.dx>500 and "middle" or "edge"
            m.p=point(x+dir*m.dx,z+dir*m.dz)
            m.p[4]=dir==1 and 2 or 0
        end
        if config.valley then
            assert(Game.mapSizeX==6144 and Game.mapSizeZ==7168,"wrong map")
            for _,m in ipairs(spots) do
                m.lane=m.d<650^2 and "home" or m.dz < -1500 and "across" or m.dx<0 and "edge" or "middle"
            end
            build("wind",-144,-144)
            if t==1 then build("mex",spots[3].dx,spots[3].dz) end
            build("wind",-48,-192)
            build("wind",-112,-192)
            if t==0 then build("wind",-208,-176) end
            build("factory",-112,-336)
            if t==0 then build("mex",spots[3].dx,spots[3].dz) end
            build("wind",112,-208)
            build("wind",48,-208)
            build("wind",192,-192)
            build("wind",256,-192)
            build("solar",176,-304)
            build("solar",288,-304)
            return
        end
        if name=="cortex" then
            -- The three-extractor Cortex start observed on Ravaged.
            build("mex",spots[3].dx,spots[3].dz)
            build("wind",64,-352)
            build("wind",64,-416)
            build("wind",0,-352)
            build("factory",176,-240)
            build("wind",0,-416)
            build("wind",-16,-272)
            build("wind",48,-272)
            build("solar",-128,-224)
            build("solar",-224,-224)
            return
        end
    end
    build("wind",-96,-64)
    build("wind",-96,-128)
    build("wind",-32,-64)
    build("wind",-32,-128)
    if t==0 and not config.noTower then build("tower",32,-224) end
    build("factory",144,-112)
    build("wind",-96,64)
    build("solar",-96,160)
    -- Dust reserves the second solar's metal for expansion.
    if not (config.calibrated and name=="dust") then build("solar",16,160) end
    build("wind",32,64)
    if not config.calibrated then
        s.spots={site("mex",spots[3].dx,spots[3].dz),site("mex",spots[4].dx,spots[4].dz)}
    end
end
local function queue(s,u)
    local prefix = s.team==1 and {"scout","scout","worker","scout","scout","worker",
        "raider","raider","raider","worker","worker"} or {"worker","raider","raider","worker"}
    if config.calibrated and s.r==roles.cortex then
        prefix={"worker","raider","raider","raider","worker","raider","raider","raider","worker"}
    end
    if s.team==0 and config.knowledge then
        -- Frozen before play. No live lookup of the opposing queue or composition.
        local policies={
            unfamiliar={"scout","scout","worker","scout","scout","worker","raider","raider","raider","worker","worker"},
            informed={"scout","raider","worker","scout","raider","worker","scout","raider"},
            experienced={"raider","raider","raider","raider","raider","raider","raider","worker","worker"},
        }
        prefix=policies[config.knowledge]
    end
    if config.calibrated and s.team==1 and config.away=="dust" then
        s.followup={"worker","raider","raider","worker","raider"}
        prefix=config.oneTechnical and {"scout","worker"} or {"scout","scout","worker"}
    end
    if config.valley then
        s.followup=nil
        -- Cortex Grunts use the same unit ID for raider and scout.
        prefix=s.team==1 and {"scout","scout","worker","worker"} or {"worker","scout","scout","worker"}
    end
    for _,role in ipairs(prefix) do command(u,-UnitDefNames[s.r[role]].id,{}) end
    if not s.followup then
        for i=1,8 do command(u,-UnitDefNames[s.r.raider].id,{},{"shift"}) end
    end
    local cmds=Spring.GetFactoryCommands(u,#prefix)
    for i,role in ipairs(prefix) do assert(cmds[i] and cmds[i].id==-UnitDefNames[s.r[role]].id,role) end
    if config.calibrated then
        s.builders[s.com]={lane="across",ready=Spring.GetGameFrame(),opening=true}
    else
        command(s.com,CMD.GUARD,{u},{"shift"})
    end
end
local function finished(u,d,t)
    local s=teams[t]
    if not s then return end
    local def=UnitDefs[d]
    local role
    for _,key in ipairs({"mex","wind","solar","factory","tower","worker","scout","raider"}) do
        if def.name==s.r[key] then role=key; break end
    end
    if not role then return end
    local c=s.counts
    c[role]=(c[role] or 0)+1
    log("unit team=%d role=%s n=%d cost=%d f=%d",t,role,c[role],def.metalCost,Spring.GetGameFrame())
    s.completed[u]=true
    if role=="mex" then s.live[u]=true end
    if role=="tower" then s.defence=s.defence+def.metalCost end
    if role=="factory" then
        s.factory=u
        queue(s,u)
    elseif role=="worker" then
        if s.followup then s.resumeBy=Spring.GetGameFrame()+25*fps end
        if c.worker<=2 then
            -- Let the constructor clear the factory before routing it.
            s.builders[u]={lane=(c.worker==1 or config.valley) and "edge" or "middle",ready=Spring.GetGameFrame()+3*fps,spot=s.spots and s.spots[c.worker]}
        else
            if c.worker==3 then
                local offset=config.calibrated and 352 or 288
                for i=1,4 do
                    local p=point(s.x-s.dir*offset,s.z+s.dir*(i-3)*96)
                    p[4]=0
                    local id=UnitDefNames[s.r.solar].id
                    if Spring.TestBuildOrder(id,unpack(p))>0 then command(u,-id,p,{"shift"}) end
                end
            end
            if config.calibrated and c.worker==3 then
                s.builders[u]={ready=Spring.GetGameFrame()+4*fps,opening=true}
            elseif s.factory then
                command(u,CMD.GUARD,{s.factory},{"shift"})
            end
        end
    elseif role=="scout" or role=="raider" then
        s.army[u]={ordinal=c[role],scout=role=="scout",lane=c[role]%2==0 and -1 or 1}
    end
end
local function fail(err)
    done=true
    Spring.Echo("WR_FACTIONS FAIL "..tostring(err))
    Spring.SetGameRulesParam("wr_flea_done",1)
end
function gadget:UnitFinished(...)
    if done then return end
    local ok,err=pcall(finished,...)
    if not ok then fail(err) end
end
function gadget:UnitDestroyed(u,d,t)
    local s=teams[t]
    if not s then return end
    if config.valley and s.army[u] and s.army[u].scout then
        if t==1 and s.army[u].ordinal==1 and not s.cue then
            s.cue=Spring.GetGameFrame()
            log("contact team=1 f=%d source=loss",s.cue)
        end
        log("scout-loss team=%d n=%d f=%d",t,s.army[u].ordinal,Spring.GetGameFrame())
    end
    if s.army[u] then log("casualty team=%d unit=%s f=%d metal=%d",t,UnitDefs[d].name,Spring.GetGameFrame(),UnitDefs[d].metalCost) end
    if s.builders[u] and s.builders[u].site then s.builders[u].site.owner=nil end
    s.builders[u]=nil
    s.army[u]=nil
    if u==s.factory then s.factory=nil end
    local n=UnitDefs[d].name
    s.live[u]=nil
    local completed=s.completed[u]
    s.completed[u]=nil
    if config.calibrated and not completed then return end
    if config.valley and (n==s.r.wind or n==s.r.solar or n==s.r.mex or n==s.r.worker) then
        log("economic-loss team=%d f=%d metal=%d",t,Spring.GetGameFrame(),UnitDefs[d].metalCost)
    end
    if n==s.r.mex then s.mexLost=s.mexLost+1 end
    if n==s.r.worker then s.workerLost=s.workerLost+1 end
    if n==s.r.mex or n==s.r.worker then log("loss team=%d unit=%s f=%d",t,n,Spring.GetGameFrame()) end
end
function gadget:UnitDamaged(u,d,t,amount,emp,w,p,a,ad,at)
    if not teams[t] or not teams[at] or t==at or amount<=0 or emp then return end
    local s=teams[at]
    if config.valley and t==1 and teams[1].army[u] and teams[1].army[u].scout and not teams[1].interception then
        teams[1].interception=true
        log("intercept team=1 f=%d",Spring.GetGameFrame())
    end
    if config.valley and t==1 then
        local attacker=teams[1]
        local victim=attacker.army[u]
        if victim and victim.scout and victim.ordinal==1 and not attacker.cue then
            attacker.cue=Spring.GetGameFrame()
            log("contact team=1 f=%d source=damage",attacker.cue)
        end
    end
    local n=UnitDefs[d].name
    if config.valley and at==1 and a and s.switched and s.army[a] and s.army[a].scout and s.army[a].ordinal==2
        and not s.returned and (n==teams[t].r.mex or n==teams[t].r.worker or n==teams[t].r.wind or n==teams[t].r.solar) then
        s.returned=true
        log("return-hit team=1 f=%d",Spring.GetGameFrame())
    end
    if config.valley and at==1 and ad and UnitDefs[ad].name==s.r.scout and
        (n==teams[t].r.mex or n==teams[t].r.worker or n==teams[t].r.wind or n==teams[t].r.solar) and not s.raid then
        s.raid=true
        log("raid team=1 f=%d target=%s",Spring.GetGameFrame(),n)
    end
    if (n==teams[t].r.mex or n==teams[t].r.worker) and not s.econ then
        s.econ=true
        local _,_,_,wind=Spring.GetWind()
        log("economy-hit team=%d f=%d target=%s attacker=%s",at,Spring.GetGameFrame(),n,ad and UnitDefs[ad].name or 'unknown')
    end
    if not s.hit then
        s.hit=Spring.GetGameFrame()
        log("hit team=%d f=%d target=%s",at,s.hit,UnitDefs[d].name)
    end
end
-- Pick a staging point within the nominated corridor using only terrain.
-- Local height variation is a roughness proxy. Recoil still chooses the path.
local function gate(x,z)
    local best,score
    for dx=-128,128,64 do
        for dz=-128,128,64 do
            local p=point(x+dx,z+dz)
            local rough=0
            for _,v in ipairs({{64,0},{-64,0},{0,64},{0,-64}}) do
                rough=math.max(rough,math.abs(Spring.GetGroundHeight(p[1]+v[1],p[3]+v[2])-p[2]))
            end
            local cost=rough+math.sqrt(dx*dx+dz*dz)/32
            if not score or cost<score then best,score=p,cost end
        end
    end
    return best
end
-- Rotate map landmarks 180 degrees on reverse starts. All objectives are
-- public map coordinates. FIGHT supplies normal sight-limited acquisition.
local function valleyMove(s,u,a,time)
    local function pos(x,z)
        if s.dir<0 then x,z=6144-x,7168-z end
        return point(x,z)
    end
    local lane=a.lane
    if config.peace then return end
    if s.team==0 then
        if a.sent then return end
        a.sent=true
        local forward=config.screen and a.scout and a.ordinal<=2
        local p=forward and pos(3072-lane*1750,5680) or pos(2656+lane*260,6120)
        command(u,CMD.FIGHT,p)
        if forward then command(u,CMD.PATROL,pos(3072-lane*1500,6240),{"shift"}) end
        return
    end
    if not a.scout then
        if time>=200 and not a.sent then
            command(u,CMD.FIGHT,pos(3488,656))
            a.sent=true
        end
        return
    end
    local x,_,z=Spring.GetUnitPosition(u)
    if not s.seen and Spring.GetUnitLosState(u,0,false).los then
        s.seen=true
        log("sight team=0 t=%d",time)
    end
    if a.via and (x-a.via[1])^2+(z-a.via[3])^2<300^2 then
        log("gate team=1 t=%d unit=%d",time,u)
        a.via=nil
    end
    if a.resume and (x-a.resume[1])^2+(z-a.resume[3])^2<300^2 then
        log("rejoin team=1 t=%d",time)
        a.resume=nil
    end
    if not a.sent then
        a.sent=true
        local via=config.sharedCentre and pos(3072,3584) or pos(3072+lane*900,3584)
        a.via=via
        log("attack-route team=1 t=%d unit=%d x=%d z=%d",time,u,via[1],via[3])
        command(u,CMD.MOVE,via)
        command(u,CMD.MOVE,pos(3072+lane*1920,1152),{"shift"})
        command(u,CMD.FIGHT,pos(3488,656),{"shift"})
    end
    -- A single change of plan on own lead-unit damage. Detour the second
    -- scout farther out before resuming the original home raid.
    if config.adaptive and a.ordinal==2 and not s.switched and s.cue and time<=180 and time*fps>=s.cue+fps then
        s.switched=time
        a.via=nil
        command(u,CMD.MOVE,pos(640,2080))
        a.resume=pos(992,480)
        command(u,CMD.MOVE,a.resume,{"shift"})
        command(u,CMD.FIGHT,pos(3488,656),{"shift"})
        log("redirect team=1 f=%d cue=%d",time*fps,s.cue)
    end
end

local function move(s,u,a,time)
    if config.valley then return valleyMove(s,u,a,time) end
    if config.calibrated and s.r==roles.cortex and not config.peace then
        -- Screen the expansions, sending the lead bot up the central lane.
        if not a.sent then
            local step=s.dir
            s.patrol=(s.patrol or 0)+1
            if s.patrol==1 then
                command(u,CMD.FIGHT,point(2560,2560))
                command(u,CMD.FIGHT,point(5120-s.x,5120-s.z+step*416),{"shift"})
            elseif config.away=="cortex" and s.patrol==2 then
                -- Mirror control: the second bot searches the outside corridor.
                command(u,CMD.FIGHT,point(s.x+step*320,2560))
                command(u,CMD.FIGHT,point(s.x+step*320,5120-s.z),{"shift"})
                command(u,CMD.FIGHT,point(5120-s.x,5120-s.z+step*416),{"shift"})
            else
                local p=point(s.x+step*(a.lane==1 and 1100 or 240),s.z-step*(a.lane==1 and 240 or 1100))
                command(u,CMD.FIGHT,p)
                command(u,CMD.PATROL,point(s.x+step*320,s.z-step*320),{"shift"})
            end
            a.sent=true
        end
        return
    end
    if s.team==0 or config.peace then
        if not a.sent then
            command(u,CMD.FIGHT,point(s.x+s.dir*(64+a.lane*128),s.z-s.dir*320))
            a.sent=true
        end
        return
    end
    local x,_,z=Spring.GetUnitPosition(u)
    if a.via and (x-a.via[1])^2+(z-a.via[3])^2<300^2 then
        log("gate team=%d t=%d unit=%d",s.team,time,u)
        a.via=nil
    end
    local enemy=teams[0].r
    local target,threat
    for _,id in ipairs(Spring.GetUnitsInCylinder(x,z,580)) do
        if Spring.GetUnitLosState(id,1,false).los and Spring.GetUnitTeam(id)==0 then
            local name=UnitDefs[Spring.GetUnitDefID(id)].name
            if name==enemy.tower then threat=true end
            if name==enemy.worker or name==enemy.mex then target=id end
        end
    end
    if threat and not s.cue then
        s.cue=time
        log("cue t=%d",time)
    end
    if config.adaptive and s.cue and time>=s.cue+2 and not s.switched then
        s.switched=time
        log("switch t=%d latency=%d",time,time-s.cue)
    end
    if s.switched and time<s.switched+12 then
        if not a.retreat then
            command(u,CMD.MOVE,point(2560+s.dir*520,2560-s.dir*520))
            a.retreat=true
        end
        return
    elseif a.retreat then
        if not s.resumed then
            log("resume t=%d",time)
            s.resumed=true
        end
        a.retreat,a.target=nil,nil
        a.lane=-a.lane
        command(u,CMD.FIGHT,point(5120-s.x+s.dir*a.lane*160,5120-s.z+s.dir*416))
        return
    end
    if target and (not config.adaptive or not threat) then
        if a.target~=target then command(u,CMD.ATTACK,{target}) end
        a.target=target
    elseif not a.sent or a.target or not Spring.GetUnitCurrentCommand(u) then
        if not a.sent then
            local via=point(2560+a.lane*400,2560+a.lane*400)
            if config.sharedCentre and a.scout then
                -- Same first waypoint, then retain each Technical's own expansion objective.
                via=point(2960,2960)
            elseif config.outer and a.scout then
                local offset=a.lane*1360
                via=gate(2560+offset,2560+offset)
            end
            if config.routes and a.scout then
                log("attack-route team=%d t=%d unit=%d x=%d z=%d",s.team,time,u,via[1],via[3])
                a.via=via
            end
            command(u,CMD.FIGHT,via)
        end
        -- Fixed public starts. Check expansion sites without querying hidden units.
        command(u,CMD.FIGHT,point(5120-s.x+s.dir*a.lane*160,5120-s.z+s.dir*416),a.sent and {} or {"shift"})
        a.sent,a.target=true,nil
    end
end
local function finish()
    if done then return end
    done=true
    for t=0,1 do
        local s=teams[t]
        assert(s and (s.counts.mex or 0)>=2 and s.counts.factory and (s.counts.scout or (t==0 and s.counts.raider)),"incomplete opening "..t)
    end
    if config.calibrated then
        log("end frame=%d",Spring.GetGameFrame())
        if config.away=="dust" then
            assert(teams[1].counts.scout==(config.oneTechnical and 1 or 2),"Technical count")
        end
        if config.peace then
            assert(Spring.GetGameFrame()>=360*fps,"early termination under peace")
            for t=0,1 do
                assert(teams[t].counts.worker and teams[t].counts.mex>=5,"expansion blocked")
            end
        end
    end
    Spring.Echo("WR_FACTIONS PASS flea")
    Spring.SetGameRulesParam("wr_flea_done",1)
end
local function distance(x,z,m)
    return math.sqrt((m.p[1]-x)^2+(m.p[3]-z)^2)
end

-- Keep a moving builder or a progressing nanoframe on its assignment.
local function stalled(s,u,b,id,cmd,f)
    local m=b.site
    local x,_,z=Spring.GetUnitPosition(u)
    local d=distance(x,z,m)
    local progress=id and select(5,Spring.GetUnitHealth(id)) or 0
    if d<b.nearest-24 or progress>b.progress then
        b.last=f
        b.nearest=math.min(d,b.nearest)
        b.progress=progress
    end
    if cmd and f-b.last<22*fps then return false end
    m.failures=(m.failures or 0)+1
    m.retry=f+math.min(60,6*2^math.min(4,m.failures-1))*fps
    if cmd then command(u,CMD.STOP,{}) end
    log("retry team=%d t=%d unit=%d reason=%s lane=%s progress=%.3f dx=%d dz=%d",
        s.team,f/fps,u,cmd and "stalled" or "empty",m.lane,progress,m.dx,m.dz)
    return true
end

local function routeScore(b,m,d,occupied)
    -- Keep each builder on its corridor until exhausted, then take overflow.
    if m.lane=="home" then return d end
    local priority=not b.lane or b.lane==m.lane
    return (priority and 10000 or 20000)+d+(occupied and -500 or 0)
end

local function expand(s,f)
    local mex=UnitDefNames[s.r.mex].id
    local occupied={}
    local live=0
    for _,id in ipairs(Spring.GetTeamUnitsByDefs(s.team,mex)) do
        local x,_,z=Spring.GetUnitPosition(id)
        if s.live[id] then live=live+1 end
        for _,m in ipairs(s.sites) do
            if (m.p[1]-x)^2+(m.p[3]-z)^2<96^2 then occupied[m]=id end
        end
    end
    if s.followup and s.factory and s.resumeBy and (live>=3 or f>=s.resumeBy) then
        for _,role in ipairs(s.followup) do command(s.factory,-UnitDefNames[s.r[role]].id,{}) end
        for i=1,8 do command(s.factory,-UnitDefNames[s.r.raider].id,{},{"shift"}) end
        s.followup=nil
    end
    for u,b in pairs(s.builders) do
        if f>=b.ready then
            local cmd=Spring.GetUnitCurrentCommand(u)
            if b.site then
                local m=b.site
                local complete=s.live[occupied[m]]
                local release=complete
                if complete then
                    m.failures,m.retry=nil,nil
                elseif config.routes then
                    release=stalled(s,u,b,occupied[m],cmd,f)
                elseif not cmd or f-b.start>55*fps then
                    m.retry=f+15*fps
                    release=true
                end
                if release then m.owner,b.site=nil,nil end
            end
            if not b.site and (not b.opening or not cmd) then
                b.opening=false
                local x,_,z=Spring.GetUnitPosition(u)
                local best,score
                for _,m in ipairs(s.sites) do
                    local dist=(m.p[1]-x)^2+(m.p[3]-z)^2+0.3*m.d
                    if config.routes then dist=routeScore(b,m,distance(x,z,m),occupied[m]) end
                    if not m.owner and not s.live[occupied[m]] and f>=(m.retry or 0) and (not score or dist<score) then
                        best,score=m,dist
                    end
                end
                if best then
                    best.owner,b.site,b.start=u,best,f
                    if config.routes then
                        b.last,b.nearest,b.progress=f,distance(x,z,best),0
                        if best.lane~="home" then b.lane=best.lane end
                        if occupied[best] then log("resume-build team=%d t=%d unit=%d",s.team,f/fps,u) end
                    end
                    -- Resume a stranded extractor if its builder was lost.
                    if occupied[best] then command(u,CMD.REPAIR,{occupied[best]})
                    else command(u,-mex,best.p) end
                    log("claim team=%d t=%d unit=%d dx=%d dz=%d lane=%s",s.team,f/fps,u,best.dx,best.dz,best.lane)
                end
            end
        end
    end
    if f%(5*fps)==0 then
        local metal,_,pull,inc=Spring.GetTeamResources(s.team,"metal")
        local energy,_,demand,gen=Spring.GetTeamResources(s.team,"energy")
        local _,_,_,wind=Spring.GetWind()
        log("economy team=%d t=%d live=%d metal=%.1f income=%.2f pull=%.1f energy=%.1f gen=%.1f demand=%.1f wind=%.2f",
            s.team,f/fps,live,metal,inc,pull,energy,gen,demand,wind)
    end
end
local function tick(f)
    if f==fps then start(0,config.home); start(1,config.away) end
    for t=0,1 do
        local s=teams[t]
        if config.calibrated then
            expand(s,f)
        else
            for u,b in pairs(s.builders) do
                if f>=b.ready then
                    command(u,-UnitDefNames[s.r.mex].id,b.spot)
                    if s.factory then command(u,CMD.GUARD,{s.factory},{"shift"}) end
                    s.builders[u]=nil
                end
            end
        end
        for u,a in pairs(s.army) do move(s,u,a,f/fps) end
        if f%(5*fps)==0 then
            local _,_,_,inc=Spring.GetTeamResources(t,"metal")
            log("state team=%d t=%d mex=%d lost=%d workersLost=%d defence=%d income=%.2f",
                t,f/fps,s.counts.mex or 0,s.mexLost,s.workerLost,s.defence,inc)
        end
    end
    if f>=360*fps then finish() end
end
function gadget:GameFrame(f)
    if done or f<fps or f%fps~=0 then return end
    local ok,err=pcall(tick,f)
    if not ok then fail(err) end
end
function gadget:GameOver(winners)
    if config.routes and not done and winners and #winners==1 then
        log("winner ally=%d",winners[1])
    end
    finish()
end
