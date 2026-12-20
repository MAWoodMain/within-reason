local body = piece("body")
local key = piece("key")
local bell = piece("bell")
local clapper = piece("clapper")
local wheels = {piece("wheel1"), piece("wheel2"), piece("wheel3"), piece("wheel4")}

local function Animate()
  while true do
    local phase = Spring.GetGameFrame() * 0.16 + unitID * 0.47
    local wave = math.sin(phase)
    Move(body, y_axis, wave * 0.55, 4.8)
    local vx, _, vz = Spring.GetUnitVelocity(unitID)
    local spin = math.sqrt((vx or 0)^2 + (vz or 0)^2) * 30 / 3.5
    for i = 1, #wheels do Spin(wheels[i], x_axis, spin, 30) end

    Turn(bell, x_axis, wave * 0.14, 2.6)
    Turn(clapper, x_axis, -wave * 0.28, 3)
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
