-- One active widget per match, even when the host enables only one unit.
function widget:GetInfo()
    return {
        name = "Dust Column replies (zzz_dust_scud_launcher)",
        desc = "Selection and order voices for the local player's Dust Column units",
        author = "Dust Column", layer = 1, enabled = true,
    }
end

local bank, lastTime = {}, nil
local choices, nextIndex = {}, {}
local function choose(voice,event)
    local prefix="sounds/"..voice.."_"
    local key=prefix..event
    if not choices[key] then
        local list={}
        if VFS then
            for i=1,20 do
                local path=key.."_"..i..".ogg"
                if not VFS.FileExists(path) then path=key.."_"..i..".wav" end
                if not VFS.FileExists(path) then break end
                list[i]=path
            end
        end
        if #list==0 then list[1]=prefix..(event=="select" and "select" or "ok")..".wav" end
        choices[key]=list
    end
    local index=(nextIndex[key] or 0)%#choices[key]+1
    nextIndex[key]=index
    return choices[key][index]
end
local function eventFor(cmd)
    if cmd<0 then return "build" end
    if cmd==CMD.ATTACK or cmd==CMD.FIGHT then return "attack" end
    if cmd==CMD.REPAIR then return "repair" end
    if cmd==CMD.MOVE or cmd==CMD.PATROL or cmd==CMD.GUARD or cmd==CMD.RECLAIM
        or cmd==CMD.RAW_MOVE or cmd==31109 then return "ok" end
end
function widget:Initialize()
    local first
    for name, def in pairs(UnitDefNames) do
        if def.customParams and def.customParams.dustvoice == name then
            bank[def.id] = name
            if not first or name < first then first = name end
        end
    end
    if first ~= "zzz_dust_scud_launcher" then widgetHandler:RemoveWidget(self) end
end

local function reply(units, event)
    if Spring.GetSpectatingState() or not units or not units[1] then return end
    local now = Spring.GetTimer()
    if lastTime and Spring.DiffTimers(now,lastTime) < 1.25 then return end
    local team = Spring.GetMyTeamID()
    for _,unit in ipairs(units) do
        local voice = bank[Spring.GetUnitDefID(unit)]
        if voice and Spring.GetUnitTeam(unit) == team then
            Spring.PlaySoundFile(choose(voice,event),0.82,"ui")
            lastTime = now
            return
        end
    end
end
-- Deaths within a selected group also trigger SelectionChanged.
local previous = {}
function widget:SelectionChanged(units)
    local current, added = {}, false
    for _,id in ipairs(units) do
        current[id] = true
        if not previous[id] then added = true end
    end
    previous = current
    if added then reply(units,"select") end
end
function widget:CommandNotify(cmd,params,opts)
    if opts and opts.internal then return false end
    local event=eventFor(cmd)
    if event then reply(Spring.GetSelectedUnits(),event) end
    return false
end
-- Handle client widgets that send orders directly. Ignore automatic synced orders.
function widget:UnitCommand(unit,def,team,cmd,params,opts,tag,player,fromSynced)
    if player~=nil and player~=Spring.GetMyPlayerID() then return end
    if not bank[def] or team~=Spring.GetMyTeamID() or not Spring.IsUnitSelected(unit) then return end
    local event=eventFor(cmd)
    if event and (not opts or not opts.internal) then reply({unit},event) end
end
