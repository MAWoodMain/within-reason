local base = piece("base")
local turret = piece("turret")
local barrel = piece("barrel")
local flare = piece("flare")

local SIG_AIM = 2
local SIG_RESTORE = 4

local function RestoreAfterDelay()
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_RESTORE)
	Sleep(3000)
	Turn(turret, y_axis, 0, math.rad(90))
	Turn(barrel, x_axis, 0, math.rad(60))
end

local function RecoilBarrel()
	Move(barrel, z_axis, -3, 36)
	Sleep(100)
	Move(barrel, z_axis, 0, 10)
end

function script.Create()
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
	Turn(turret, y_axis, heading, math.rad(160))
	Turn(barrel, x_axis, -pitch, math.rad(100))
	WaitForTurn(turret, y_axis)
	WaitForTurn(barrel, x_axis)
	StartThread(RestoreAfterDelay)
	return true
end

function script.FireWeapon1()
	StartThread(RecoilBarrel)
end

function script.Killed(recentDamage, maxHealth)
	Explode(barrel, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
