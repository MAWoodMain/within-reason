local base = piece("base")
local crown = piece("crown")
local ring_inner = piece("ring_inner")
local orb = piece("orb")
local flare = piece("flare")

local function BobOrb()
	while true do
		Move(orb, y_axis, 3.6, 3.2)
		WaitForMove(orb, y_axis)
		Move(orb, y_axis, -3.6, 3.2)
		WaitForMove(orb, y_axis)
	end
end

local function PulseOrb()
	Spin(orb, y_axis, math.rad(240))
	Sleep(140)
	Spin(orb, y_axis, math.rad(65))
end

function script.Create()
	Spin(crown, y_axis, math.rad(22))
	Spin(ring_inner, y_axis, math.rad(-38))
	Spin(orb, y_axis, math.rad(65))
	StartThread(BobOrb)
end

function script.AimFromWeapon1()
	return orb
end

function script.QueryWeapon1()
	return flare
end

function script.AimWeapon1(heading, pitch)
	return true
end

function script.FireWeapon1()
	StartThread(PulseOrb)
end

function script.Killed(recentDamage, maxHealth)
	Explode(orb, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring_inner, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(crown, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
