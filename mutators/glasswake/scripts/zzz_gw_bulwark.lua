local animate = include("zzz_gw_motion.lua")
animate({ step = 267, lift = 3.6, kick = -1.5 })

local body = piece("body")
function script.QueryWeapon2() return body end
function script.AimFromWeapon2() return body end

function script.AimShield2()
    -- BAR marks shields recovering from overload with this rules parameter.
    return Spring.GetUnitIsActive(unitID) and Spring.GetUnitRulesParam(unitID, 531313) ~= 0
end
