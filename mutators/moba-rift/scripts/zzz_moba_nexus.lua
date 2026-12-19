local base = piece("base")
local ring_outer = piece("ring_outer")
local ring_inner = piece("ring_inner")
local crystal = piece("crystal")

local function BobCrystal()
	while true do
		Move(crystal, y_axis, 2.8, 2.4)
		WaitForMove(crystal, y_axis)
		Move(crystal, y_axis, -2.8, 2.4)
		WaitForMove(crystal, y_axis)
	end
end

function script.Create()
	Spin(ring_outer, y_axis, math.rad(28))
	Spin(ring_inner, y_axis, math.rad(-46))
	Spin(crystal, y_axis, math.rad(55))
	StartThread(BobCrystal)
end

function script.Killed(recentDamage, maxHealth)
	Explode(crystal, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring_inner, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(ring_outer, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
