local body = piece("body")
local leftfin = piece("leftfin")
local rightfin = piece("rightfin")
local tail = piece("tail")

local function Animate()
  while true do
    local phase = Spring.GetGameFrame() * 0.16 + unitID * 0.47
    local wave = math.sin(phase)
    Move(body, y_axis, wave * 0.55, 4.8)
    Turn(body, z_axis, wave * 0.13, 1.4)

    Turn(leftfin, z_axis, wave * 0.23, 3)
    Turn(rightfin, z_axis, -wave * 0.23, 3)
    Turn(tail, x_axis, -wave * 0.29, 3)
    Sleep(100)
  end
end

function script.Create()
  StartThread(Animate)
end

function script.Killed()
  return 0
end
