local base = piece("base")
local crystal = piece("crystal")
local ring = piece("ring")

local function PulseCrystal()
	while true do
		Move(crystal, y_axis, 1.4, 1.6)
		WaitForMove(crystal, y_axis)
		Move(crystal, y_axis, -0.4, 1.6)
		WaitForMove(crystal, y_axis)
	end
end

function script.Create()
	Spin(ring, y_axis, math.rad(42))
	Spin(crystal, y_axis, math.rad(22))
	StartThread(PulseCrystal)
end

function script.Killed(recentDamage, maxHealth)
	Explode(crystal, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
