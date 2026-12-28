local animate = include("zzz_gw_motion.lua")
animate({ kick = -1.2 })

local left, right, tail, body = piece("wingl", "wingr", "tail", "body")
local function glide()
    Sleep(unitID % 11 * 33)
    while true do
        -- A short power stroke and a long upstroke, trailing tail out of phase.
        Turn(left, z_axis, math.rad(23), 2.4)
        Turn(right, z_axis, math.rad(-23), 2.4)
        Move(body, y_axis, 2.7, 12)
        Sleep(167)
        Turn(tail, x_axis, math.rad(15), 1.15)
        Sleep(200)
        Turn(left, z_axis, math.rad(-20), 1.2)
        Turn(right, z_axis, math.rad(20), 1.2)
        Move(body, y_axis, -1.5, 6)
        Sleep(267)
        Turn(tail, x_axis, math.rad(-12), 0.8)
        Sleep(433)
    end
end

function script.Create()
    StartThread(glide)
end
