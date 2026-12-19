local base = piece("base")
local turret = piece("turret")
local sleeves = piece("sleeves")
local barrel1 = piece("barrel1")
local barrel2 = piece("barrel2")
local flare1 = piece("flare1")
local flare2 = piece("flare2")

local SIG_AIM = 2
local SIG_RESTORE = 4
local activeBarrel = 1

local function RestoreAfterDelay()
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_RESTORE)
	Sleep(3500)
	Turn(sleeves, x_axis, 0, math.rad(60))
end

local function RecoilBarrel(b)
	Move(b, z_axis, -5, 45)
	Sleep(110)
	Move(b, z_axis, 0, 14)
end

function script.Create()
end

function script.AimFromWeapon1()
	return turret
end

function script.QueryWeapon1()
	if activeBarrel == 1 then
		return flare1
	else
		return flare2
	end
end

function script.AimWeapon1(heading, pitch)
	Signal(SIG_AIM)
	SetSignalMask(SIG_AIM)
	Turn(turret, y_axis, heading, math.rad(180))
	Turn(sleeves, x_axis, -pitch, math.rad(120))
	WaitForTurn(turret, y_axis)
	WaitForTurn(sleeves, x_axis)
	StartThread(RestoreAfterDelay)
	return true
end

function script.FireWeapon1()
	local b = (activeBarrel == 1) and barrel1 or barrel2
	StartThread(RecoilBarrel, b)
	activeBarrel = 3 - activeBarrel
end

function script.Killed(recentDamage, maxHealth)
	Explode(barrel1, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(barrel2, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(sleeves, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
