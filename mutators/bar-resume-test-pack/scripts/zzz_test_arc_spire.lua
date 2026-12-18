local base = piece("base")
local ring1 = piece("ring1")
local ring2 = piece("ring2")
local core = piece("core")

local function BobCore()
	while true do
		Move(core, y_axis, 2.5, 3.0)
		WaitForMove(core, y_axis)
		Move(core, y_axis, -2.5, 3.0)
		WaitForMove(core, y_axis)
	end
end

function script.Create()
	Spin(ring1, y_axis, math.rad(45))
	Spin(ring2, y_axis, math.rad(-65))
	Spin(core, y_axis, math.rad(90))
	StartThread(BobCore)
end

function script.Killed(recentDamage, maxHealth)
	Explode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring1, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(ring2, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
