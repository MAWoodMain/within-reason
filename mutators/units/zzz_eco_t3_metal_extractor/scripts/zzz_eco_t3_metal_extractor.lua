local base = piece("base")
local derrick = piece("derrick")
local drill = piece("drill")
local turbine = piece("turbine")

local function StartDrilling()
	Spin(drill, y_axis, math.rad(190), math.rad(55))
	Spin(turbine, y_axis, math.rad(-135), math.rad(40))
end

local function StopDrilling()
	StopSpin(drill, y_axis, math.rad(50))
	StopSpin(turbine, y_axis, math.rad(40))
end

function script.Create()
	StartDrilling()
end

function script.Activate()
	StartDrilling()
end

function script.Deactivate()
	StopDrilling()
end

function script.Killed(recentDamage, maxHealth)
	Explode(turbine, SFX.EXPLODE_ON_HIT + SFX.NO_HEATCLOUD)
	Explode(drill, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(derrick, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
