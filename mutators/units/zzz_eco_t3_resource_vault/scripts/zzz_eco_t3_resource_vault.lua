local base = piece("base")
local silos = piece("silos")
local coils = piece("coils")
local beacon = piece("beacon")

function script.Create()
	Spin(beacon, y_axis, math.rad(28))
end

function script.Killed(recentDamage, maxHealth)
	Explode(beacon, SFX.EXPLODE_ON_HIT + SFX.NO_HEATCLOUD)
	Explode(coils, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(silos, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
