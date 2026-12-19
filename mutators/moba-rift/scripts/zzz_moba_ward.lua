local base = piece("base")
local scanner = piece("scanner")
local eye = piece("eye")

local function BobEye()
	while true do
		Move(eye, y_axis, 1.0, 1.5)
		WaitForMove(eye, y_axis)
		Move(eye, y_axis, -0.7, 1.5)
		WaitForMove(eye, y_axis)
	end
end

function script.Create()
	Spin(scanner, y_axis, math.rad(48))
	Spin(eye, y_axis, math.rad(-72))
	StartThread(BobEye)
end

function script.Killed(recentDamage, maxHealth)
	Explode(eye, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(scanner, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
