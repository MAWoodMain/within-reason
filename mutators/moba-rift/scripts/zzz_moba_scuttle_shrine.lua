local base = piece("base")
local ring1 = piece("ring1")
local ring2 = piece("ring2")
local core = piece("core")

local function BobCrystal()
	while true do
		Move(core, y_axis, 2.2, 2.6)
		WaitForMove(core, y_axis)
		Move(core, y_axis, -1.8, 2.6)
		WaitForMove(core, y_axis)
	end
end

function script.Create()
	Spin(ring1, y_axis, math.rad(42))
	Spin(ring2, y_axis, math.rad(-72))
	Spin(core, y_axis, math.rad(88))
	StartThread(BobCrystal)
end

function script.Killed(recentDamage, maxHealth)
	Explode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring1, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(ring2, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
