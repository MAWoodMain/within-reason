-- One active widget per match, even when the host enables only one unit.
function widget:GetInfo()
    return {
        name = "Dust Column replies (zzz_dust_toxin_tractor)",
        desc = "Selection and order voices for the local player's Dust Column units",
        author = "Dust Column", layer = 1, enabled = true,
    }
end

local bank, lastTime = {}, nil
function widget:Initialize()
    local first
    for name, def in pairs(UnitDefNames) do
        if def.customParams and def.customParams.dustvoice == name then
            bank[def.id] = name
            if not first or name < first then first = name end
        end
    end
    if first ~= "zzz_dust_toxin_tractor" then widgetHandler:RemoveWidget(self) end
end

local function reply(units, event)
    if Spring.GetSpectatingState() or not units or not units[1] then return end
    local now = Spring.GetTimer()
    if lastTime and Spring.DiffTimers(now,lastTime) < 1.25 then return end
    local team = Spring.GetMyTeamID()
    for _,unit in ipairs(units) do
        local voice = bank[Spring.GetUnitDefID(unit)]
        if voice and Spring.GetUnitTeam(unit) == team then
            Spring.PlaySoundFile("sounds/"..voice.."_"..event..".wav",0.74,"ui")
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
    if cmd < 0 or cmd == CMD.MOVE or cmd == CMD.ATTACK or cmd == CMD.PATROL
        or cmd == CMD.FIGHT or cmd == CMD.REPAIR or cmd == CMD.RECLAIM
        or cmd == CMD.GUARD or cmd == CMD.RAW_MOVE then
        reply(Spring.GetSelectedUnits(),"ok")
    end
    return false
end
-- Some BAR UI tools issue orders directly without triggering CommandNotify.
function widget:UnitCommand(unit,def,team,cmd,params,opts)
    if bank[def] and team == Spring.GetMyTeamID() and Spring.IsUnitSelected(unit)
        and (not opts or not opts.internal) and cmd ~= CMD.STOP then
        reply({unit},"ok")
    end
end
