-- Observer for reviewed public ranked duels. Do not record text or player data.
function gadget:GetInfo()
    return {name="Public duel observer", layer=99999, enabled=true}
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:Update()
        local frame = Spring.GetGameFrame()
        if frame < 200 then Spring.SendCommands({"setmaxspeed 80", "setminspeed 80"}) end
        if frame > 360 * Game.gameSpeed then Spring.SendCommands("quitforce") end
    end
    return
end

local function emit(...)
    Spring.Echo("WR_DUEL " .. table.concat({...}, " "))
end

function gadget:Initialize()
    emit(0, "MAP", Game.mapSizeX, Game.mapSizeZ, Game.gameSpeed)
end

local function unit(event, id, defID, team, actor)
    if team >= 2 then return end
    local x, _, z = Spring.GetUnitPosition(id)
    local def = UnitDefs[defID]
    emit(Spring.GetGameFrame(), event, team, id, def.name, math.floor(x or 0), math.floor(z or 0),
        def.isFactory and 1 or 0, def.canMove and #def.weapons > 0 and 1 or 0, def.metalCost, actor or -1)
end

function gadget:UnitCreated(u,d,t,builder) unit("C",u,d,t,builder) end
function gadget:UnitFinished(u,d,t) unit("F",u,d,t) end
function gadget:UnitDestroyed(u,d,t,killer) unit("D",u,d,t,killer) end
function gadget:UnitGiven(u,d,new,old) emit(Spring.GetGameFrame(),"TRANSFER",new,u,old) end

function gadget:UnitCommand(u,d,t,cmd,params,opts,tag,player,fromSynced,fromLua)
    if t >= 2 then return end
    local build = cmd < 0 and UnitDefs[-cmd]
    local point = (cmd<0 or cmd==CMD.MOVE or cmd==CMD.FIGHT or cmd==CMD.PATROL or cmd==CMD.ATTACK) and #params>=3
    local target = (cmd==CMD.ATTACK or cmd==CMD.GUARD or cmd==CMD.REPAIR) and #params==1
    emit(Spring.GetGameFrame(),"ORDER",t,u,cmd,build and build.name or "-",point and params[1] or "-",
        point and params[3] or "-",target and params[1] or "-",opts.shift and 1 or 0,fromLua and 1 or 0)
end

function gadget:UnitDamaged(u,d,t,amount,para,w,p,a,ad,at)
    if t>=2 or amount<=0 then return end
    local x,_,z = Spring.GetUnitPosition(u)
    emit(Spring.GetGameFrame(),"DAMAGE",t,u,a or -1,at or -1,amount,para and 1 or 0,
        UnitDefs[d].name,ad and UnitDefs[ad].name or "-",math.floor(x or 0),math.floor(z or 0))
end

local function contact(event)
    return function(self,u,t,ally)
        if ally<2 and t<2 then emit(Spring.GetGameFrame(),event,t,u,ally) end
    end
end
gadget.UnitEnteredLos=contact("LOS_ENTER")
gadget.UnitLeftLos=contact("LOS_EXIT")
gadget.UnitEnteredRadar=contact("RADAR_ENTER")
gadget.UnitLeftRadar=contact("RADAR_EXIT")

function gadget:GameFrame(f)
    if f % (5*Game.gameSpeed) ~= 0 then return end
    for t=0,1 do
        local _,_,_,_,_,ally=Spring.GetTeamInfo(t,false)
        if f==0 then emit(0,"ALLY",t,ally) end
        for _,r in ipairs({"metal","energy"}) do
            local stock,cap,pull,inc,use=Spring.GetTeamResources(t,r)
            emit(f,r,t,stock,cap,pull,inc,use)
        end
        for _,u in ipairs(Spring.GetTeamUnits(t)) do
            local d=UnitDefs[Spring.GetUnitDefID(u)]
            local _,_,_,_,progress=Spring.GetUnitHealth(u)
            local x,_,z=Spring.GetUnitPosition(u)
            local state=Spring.GetUnitLosState(u,1-ally,false) or {}
            emit(f,"POS",t,u,d.name,math.floor(x),math.floor(z),progress==1 and 1 or 0,
                state.los and 2 or state.radar and 1 or 0,Spring.GetUnitIsBuilding(u) or -1,
                Spring.GetUnitCurrentCommand(u) or 0)
        end
    end
end
