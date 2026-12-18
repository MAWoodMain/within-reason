local base = piece("base")
local wingl = piece("wingl")
local wingr = piece("wingr")
local rotorl = piece("rotorl")
local rotorr = piece("rotorr")
local turret = piece("turret")
local flare1 = piece("flare1")
local flare2 = piece("flare2")

local SIG_AIM = 2
local SIG_RESTORE = 4
local activeGun = 1

local function RestoreAfterDelay()
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_RESTORE)
	Sleep(2500)
	Turn(turret, y_axis, 0, math.rad(180))
	Turn(turret, x_axis, 0, math.rad(120))
end

function script.Create()
	Spin(rotorl, y_axis, math.rad(720))
	Spin(rotorr, y_axis, math.rad(-720))
end

function script.AimFromWeapon1()
	return turret
end

function script.QueryWeapon1()
	if activeGun == 1 then
		return flare1
	else
		return flare2
	end
end

function script.AimWeapon1(heading, pitch)
	Signal(SIG_AIM)
	SetSignalMask(SIG_AIM)
	Turn(turret, y_axis, heading, math.rad(360))
	Turn(turret, x_axis, -pitch, math.rad(240))
	WaitForTurn(turret, y_axis)
	WaitForTurn(turret, x_axis)
	StartThread(RestoreAfterDelay)
	return true
end

function script.Shot1()
	activeGun = 3 - activeGun
end

function script.Killed(recentDamage, maxHealth)
	Explode(rotorl, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(rotorr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(wingl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(wingr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
