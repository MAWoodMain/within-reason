local base = piece("base")
local singularity = piece("singularity")
local gimbal_outer = piece("gimbal_outer")
local gimbal_mid = piece("gimbal_mid")
local gimbal_inner = piece("gimbal_inner")

function script.Create()
	Spin(gimbal_outer, y_axis, math.rad(28))
	Spin(gimbal_mid, x_axis, math.rad(-46))
	Spin(gimbal_inner, z_axis, math.rad(72))
	Spin(singularity, y_axis, math.rad(-110))
end

function script.Killed(recentDamage, maxHealth)
	Explode(singularity, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(gimbal_inner, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(gimbal_mid, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(gimbal_outer, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
