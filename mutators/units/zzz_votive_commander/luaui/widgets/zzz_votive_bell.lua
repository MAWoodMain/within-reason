function widget:GetInfo()
    return {
        name = "The Last Toll",
        desc = "Shift bells, suit resonances and order acknowledgements for the local player",
        author = "Within Reason", layer = 1, enabled = true,
    }
end

-- BAR removes UnitDef select/ok sounds. Add the Order's response locally,
-- leaving the stock UI clicks, warnings and positional weapon mix alone.
local prefix = "zzz_votive_"
local selection, completion = {}, {}
local production = {
    chapel = "suit", forge = "suit", arsenal = "armor", basilica = "engine",
    dock = "ship", harbor = "ship", spire = "wing", aerie = "wing",
}
local special = {
    commander = "cantor", husher = "choir", mantle = "choir", augur = "choir",
    deacon = "tool", prelate = "tool", curate = "tool", scribe = "tool", anchor = "tool",
}

function widget:Initialize()
    -- Follow each factory's real menu so newly added units inherit its sound.
    for name, voice in pairs(production) do
        local factory = UnitDefNames[prefix .. name]
        if factory then
            selection[factory.id] = "forge"
            completion[factory.id] = "hall"
            for _, child in ipairs(factory.buildOptions) do
                selection[child] = voice
            end
        end
    end
    for id, def in pairs(UnitDefs) do
        local key = def.name:match("^zzz_votive_(.+)$")
        if key then
            selection[id] = special[key] or selection[id] or (def.weapons[1] and "watch" or "shrine")
            if key == "commander" then completion[id] = "bell" end
        end
    end
end

local function audible()
    return not Spring.GetSpectatingState() and Spring.GetConfigInt("snd_unitsound", 1) ~= 0
end

local function play(effect, gain)
    Spring.PlaySoundFile("sounds/" .. prefix .. effect .. ".wav", gain, "ui")
end

local lastToll, lastReply
function widget:UnitFinished(_, defID, team)
    if not completion[defID] or team ~= Spring.GetMyTeamID() or not audible() then return end
    local now = Spring.GetTimer()
    if lastToll and Spring.DiffTimers(now, lastToll) < 4 then return end
    play(completion[defID], 0.55)
    lastToll = now
end

local function reply(units, order)
    if not units[1] or not audible() then return end
    local now = Spring.GetTimer()
    if lastReply and Spring.DiffTimers(now, lastReply) < 0.48 then return end
    if lastToll and Spring.DiffTimers(now, lastToll) < 0.85 then return end
    local team = Spring.GetMyTeamID()
    for _, unit in ipairs(units) do
        local voice = selection[Spring.GetUnitDefID(unit)]
        if voice and Spring.GetUnitTeam(unit) == team then
            play(order or voice, order and 0.23 or 0.36)
            lastReply = now
            return
        end
    end
end

-- Losing a member of a selected group is not a new selection.
local previous = {}
function widget:SelectionChanged(units)
    local current, added = {}, {}
    for _, unit in ipairs(units) do
        current[unit] = true
        if not previous[unit] then added[#added + 1] = unit end
    end
    previous = current
    reply(added)
end

-- Use the player's gesture, never a production queue, patrol tick or AI order.
function widget:CommandNotify(cmd, _, opts)
    if opts and opts.internal then return false end
    local effect
    if cmd < 0 or cmd == CMD.REPAIR or cmd == CMD.RECLAIM then
        effect = "build"
    elseif cmd == CMD.ATTACK or cmd == CMD.FIGHT or cmd == CMD.DGUN then
        effect = "attack"
    elseif cmd == CMD.MOVE or cmd == CMD.RAW_MOVE or cmd == CMD.PATROL or cmd == CMD.GUARD then
        effect = "move"
    end
    if effect then reply(Spring.GetSelectedUnits(), effect) end
    return false
end
