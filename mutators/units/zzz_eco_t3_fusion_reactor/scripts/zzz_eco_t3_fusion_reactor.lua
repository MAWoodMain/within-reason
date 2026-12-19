local base = piece("base")
local core = piece("core")
local torus = piece("torus")
local crown = piece("crown")

local function OscillateCore()
	while true do
		Move(core, y_axis, 2.8, 2.2)
		WaitForMove(core, y_axis)
		Move(core, y_axis, -2.8, 2.2)
		WaitForMove(core, y_axis)
	end
end

function script.Create()
	Spin(torus, y_axis, math.rad(38))
	Spin(crown, y_axis, math.rad(-54))
	Spin(core, y_axis, math.rad(24))
	StartThread(OscillateCore)
end

function script.Killed(recentDamage, maxHealth)
	Explode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(torus, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(crown, SFX.EXPLODE_ON_HIT + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
