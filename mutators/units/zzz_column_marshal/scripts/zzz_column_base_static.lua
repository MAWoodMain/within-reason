-- Turbine, drill, radar and seawheel assemblies share a single spinning joint.
local base = piece("base")
local cp = UnitDefs[unitDefID].customParams
local rate = tonumber(cp.rotorrate)
local rotor = rate and piece("rotor")
local axis = ({ x = x_axis, z = z_axis })[cp.rotoraxis] or y_axis

local function turnOn()
    if rotor then Spin(rotor, axis, rate, 1.4) end
end

function script.Create() turnOn() end
function script.Activate() turnOn() end
function script.Deactivate()
    if rotor then StopSpin(rotor, axis, 1.4) end
end

local hasHeap = FeatureDefNames[UnitDefs[unitDefID].name .. "_heap"] ~= nil

function script.Killed(recentDamage, maxHealth)
    if rotor then Explode(rotor, SFX.FALL + SFX.FIRE) end
    Explode(base, SFX.SHATTER)
    if hasHeap and recentDamage and maxHealth and recentDamage > maxHealth * 0.5 then return 2 end
    return 1
end
