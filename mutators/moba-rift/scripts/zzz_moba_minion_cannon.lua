local base = piece("base")
local wheelfl = piece("wheelfl")
local wheelfr = piece("wheelfr")
local wheelrl = piece("wheelrl")
local wheelrr = piece("wheelrr")
local turret = piece("turret")
local barrel = piece("barrel")
local flare = piece("flare")

local SIG_AIM = 2
local SIG_RESTORE = 4

local function RestoreAfterDelay()
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_RESTORE)
	Sleep(3200)
	Turn(turret, y_axis, 0, math.rad(100))
	Turn(barrel, x_axis, 0, math.rad(80))
end

local function RecoilBarrel()
	Move(barrel, z_axis, -4.4, 52)
	Sleep(130)
	Move(barrel, z_axis, 0, 12)
end

function script.Create()
end

function script.StartMoving()
	Spin(wheelfl, x_axis, math.rad(340), math.rad(420))
	Spin(wheelfr, x_axis, math.rad(340), math.rad(420))
	Spin(wheelrl, x_axis, math.rad(266), math.rad(340))
	Spin(wheelrr, x_axis, math.rad(266), math.rad(340))
end

function script.StopMoving()
	StopSpin(wheelfl, x_axis, math.rad(360))
	StopSpin(wheelfr, x_axis, math.rad(360))
	StopSpin(wheelrl, x_axis, math.rad(280))
	StopSpin(wheelrr, x_axis, math.rad(280))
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
	Turn(turret, y_axis, heading, math.rad(170))
	Turn(barrel, x_axis, -pitch, math.rad(120))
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
	Explode(wheelfl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(wheelfr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(wheelrl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(wheelrr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
