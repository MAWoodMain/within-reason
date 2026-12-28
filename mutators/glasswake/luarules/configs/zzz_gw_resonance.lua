-- The Crown locks onto a position, never following a retreating commander.
-- Every client receives the same target, radius and impact frame.
local Resonance = {}
-- A commander at 37.5 units per second needs three seconds to escape,
-- leaving about two seconds to react and turn on level ground.
local radius, range = 112, 1150
local impact, ready, x, z = nil, 0
local public = { public = true }

local function burst(boss)
    for i = 0, 12 do
        local angle = math.pi * i / 6
        local r = i == 0 and 0 or radius
        local px, pz = x + math.cos(angle) * r, z + math.sin(angle) * r
        Spring.SpawnCEG("zzz_gw_chime", px, math.max(0, Spring.GetGroundHeight(px, pz)), pz, 0, 1, 0)
    end
    for _, id in ipairs(Spring.GetUnitsInCylinder(x, z, radius)) do
        if Spring.GetUnitAllyTeam(id) == 0 then
            Spring.AddUnitDamage(id, 650, 0, boss)
        end
    end
end

function Resonance.update(frame, boss, commanders)
    if impact then
        if frame >= impact then
            burst(boss)
            impact = nil
            Spring.SetGameRulesParam("gw_pulse", 0, public)
        end
        return
    end
    if frame < ready or frame % 15 ~= 0 then return end
    local bx, _, bz = Spring.GetUnitPosition(boss)
    if not bx then return end
    local closest = range * range
    local found = false
    for _, id in ipairs(commanders) do
        local cx, _, cz = Spring.GetUnitPosition(id)
        if cx then
            local distance = (cx - bx)^2 + (cz - bz)^2
            if distance <= closest then
                closest, x, z, found = distance, cx, cz, true
            end
        end
    end
    if not found then return end
    impact, ready = frame + 5 * Game.gameSpeed, frame + 20 * Game.gameSpeed
    Spring.SetGameRulesParam("gw_pulse_x", x, public)
    Spring.SetGameRulesParam("gw_pulse_z", z, public)
    Spring.SetGameRulesParam("gw_radius", radius, public)
    Spring.SetGameRulesParam("gw_pulse", impact, public)
end

return Resonance
