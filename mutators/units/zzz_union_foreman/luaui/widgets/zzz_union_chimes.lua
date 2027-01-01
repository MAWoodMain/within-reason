function widget:GetInfo()
    return {
        name = "Union appliance chimes",
        desc = "Selection and order sounds, plus a timer bell when a production line reaches full speed",
        author = "Within Reason", layer = 1, enabled = true,
    }
end

-- BAR handles positional weapon sounds separately. Only the owner hears
-- these local controls and only when unit sounds are enabled.
local voice, factory = {}, {}
local appliances = {
    foreman = true, roomba = true, spin = true, toaster = true,
    fridge = true, fryer = true, dishwasher = true, blender = true,
    lab = true, vp = true, ap = true, sy = true, alab = true, avp = true, aap = true, asy = true, shltx = true,
    mex = true, moho = true, makr = true, mmkr = true, mstor = true, estor = true, drag = true, rad = true,
    solar = true, win = true, advsol = true, geo = true, fus = true, afus = true,
    tide = true, fmkr = true, uwms = true, uwes = true, uwfus = true, uwmme = true, uwmmm = true,
    nanotc = true, nanotcplat = true,
}

function widget:Initialize()
    for id, def in pairs(UnitDefs) do
        local key = def.name:match("^zzz_union_(.+)$")
        if key then
            if def.customParams.union_line then factory[id] = true end
            voice[id] = appliances[key] and key or (factory[id] and "line" or "power")
        end
    end
end

local function audible()
    return not Spring.GetSpectatingState() and Spring.GetConfigInt("snd_unitsound", 1) ~= 0
end

local function play(key, gain)
    Spring.PlaySoundFile("sounds/zzz_union_" .. key .. ".wav", gain, "ui")
end

-- Ring once per run. Staggered banks of factories share one cooldown.
local atCap = {}
local lastBell, lastReply
function widget:UnitFromFactory(_, _, team, producer, producerDef)
    if not factory[producerDef] or team ~= Spring.GetMyTeamID() then return end
    local capped = (Spring.GetUnitRulesParam(producer, "union_line_bonus") or 0) >= 15
    local previous = atCap[producer]
    atCap[producer] = capped
    if previous or not capped or not audible() then return end
    local now = Spring.GetTimer()
    if lastBell and Spring.DiffTimers(now, lastBell) < 5 then return end
    play("ready", 0.36)
    lastBell = now
end

function widget:UnitDestroyed(unit)
    atCap[unit] = nil
end

local function reply(units, command)
    if not units[1] or not audible() then return end
    local now = Spring.GetTimer()
    if lastReply and Spring.DiffTimers(now, lastReply) < 0.45 then return end
    if lastBell and Spring.DiffTimers(now, lastBell) < 0.7 then return end
    local team = Spring.GetMyTeamID()
    for _, unit in ipairs(units) do
        local cue = voice[Spring.GetUnitDefID(unit)]
        if cue and Spring.GetUnitTeam(unit) == team then
            play(command or cue, command and 0.23 or 0.36)
            lastReply = now
            return
        end
    end
end

-- Removing units from the selection (including losses) is silent.
local selected = {}
function widget:SelectionChanged(units)
    local current, added = {}, {}
    for _, unit in ipairs(units) do
        current[unit] = true
        if not selected[unit] then added[#added+1] = unit end
    end
    selected = current
    reply(added)
end

function widget:CommandNotify(cmd, _, opts)
    if opts and opts.internal then return false end
    if cmd < 0 or cmd == CMD.REPAIR or cmd == CMD.RECLAIM then
        reply(Spring.GetSelectedUnits(), "build")
    elseif cmd == CMD.ATTACK or cmd == CMD.FIGHT or cmd == CMD.DGUN then
        reply(Spring.GetSelectedUnits(), "attack")
    elseif cmd == CMD.MOVE or cmd == CMD.RAW_MOVE or cmd == CMD.PATROL or cmd == CMD.GUARD then
        reply(Spring.GetSelectedUnits(), "move")
    end
    return false
end
