local base = piece("base")
local turret = piece("turret")
local orb = piece("orb")
local flare = piece("flare")
local focus_ring = piece("focus_ring")

local SIG_AIM = 2

local function RecoilOrb()
	Move(orb, y_axis, 4.8, 42)
	Spin(orb, y_axis, math.rad(220))
	Sleep(130)
	Move(orb, y_axis, 0.0, 18)
	Spin(orb, y_axis, math.rad(68))
end

function script.Create()
	Spin(orb, y_axis, math.rad(68))
	Spin(focus_ring, y_axis, math.rad(-54))
end

function script.AimFromWeapon1()
	return turret
end

function script.QueryWeapon1()
	return flare
end

function script.AimWeapon1(heading, pitch)
	Signal(SIG_AIM)
	SetSignalMask(SIG_AIM)
	Turn(turret, y_axis, heading, math.rad(360))
	WaitForTurn(turret, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(RecoilOrb)
end

function script.Killed(recentDamage, maxHealth)
	Explode(orb, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(focus_ring, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
