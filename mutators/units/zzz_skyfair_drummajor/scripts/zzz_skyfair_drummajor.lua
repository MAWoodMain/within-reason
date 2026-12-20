local body = piece("body")
local key = piece("key")
local drum = piece("drum")
local leftmallet = piece("leftmallet")
local rightmallet = piece("rightmallet")
local wheels = {piece("wheel1"), piece("wheel2"), piece("wheel3"), piece("wheel4"), piece("wheel5"), piece("wheel6")}

local function Animate()
  while true do
    local phase = Spring.GetGameFrame() * 0.16 + unitID * 0.47
    local wave = math.sin(phase)
    Move(body, y_axis, wave * 0.55, 4.8)
    local vx, _, vz = Spring.GetUnitVelocity(unitID)
    local spin = math.sqrt((vx or 0)^2 + (vz or 0)^2) * 30 / 6.45
    for i = 1, #wheels do Spin(wheels[i], x_axis, spin, 30) end

    Turn(drum, z_axis, wave * 0.065, 1.9)
    Turn(leftmallet, x_axis, -0.31 + wave * 0.48, 6)
    Turn(rightmallet, x_axis, -0.31 - wave * 0.48, 6)
    Sleep(100)
  end
end

function script.Create()
  StartThread(Animate)
  Spin(key, z_axis, 2.5, 8)
end

function script.Killed()
  return 0
end
