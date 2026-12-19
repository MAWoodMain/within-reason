local base = piece("base")
local drums = piece("drums")
local core = piece("core")
local ring = piece("ring")

function script.Create()
	Spin(ring, y_axis, math.rad(34))
	Spin(core, y_axis, math.rad(-58))
end

function script.Killed(recentDamage, maxHealth)
	Explode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(drums, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
