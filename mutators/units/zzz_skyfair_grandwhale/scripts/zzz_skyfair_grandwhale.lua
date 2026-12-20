local body = piece("body")
local key = piece("key")
local leftfin = piece("leftfin")
local rightfin = piece("rightfin")
local tail = piece("tail")
local pennants = piece("pennants")
local wheels = {piece("wheel1"), piece("wheel2"), piece("wheel3"), piece("wheel4"), piece("wheel5"), piece("wheel6")}

local function Animate()
  while true do
    local phase = Spring.GetGameFrame() * 0.16 + unitID * 0.47
    local wave = math.sin(phase)
    Move(body, y_axis, wave * 0.55, 4.8)
    local vx, _, vz = Spring.GetUnitVelocity(unitID)
    local spin = math.sqrt((vx or 0)^2 + (vz or 0)^2) * 30 / 7.5
    for i = 1, #wheels do Spin(wheels[i], x_axis, spin, 30) end

    Turn(leftfin, z_axis, wave * 0.17, 2.8)
    Turn(rightfin, z_axis, -wave * 0.17, 2.8)
    Turn(tail, y_axis, wave * 0.2, 2.5)
    Turn(pennants, y_axis, -wave * 0.12, 2.3)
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
