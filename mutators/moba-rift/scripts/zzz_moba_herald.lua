local base = piece("base")
local eye = piece("eye")
local flare = piece("flare")
local arml = piece("arml")
local armr = piece("armr")
local legl1 = piece("legl1")
local legl2 = piece("legl2")
local legl3 = piece("legl3")
local legr1 = piece("legr1")
local legr2 = piece("legr2")
local legr3 = piece("legr3")

local SIG_WALK = 2
local SIG_AIM = 4
local isMoving = false

local function EyePulseLoop()
	while true do
		Move(eye, y_axis, 2.2, 3.0)
		Turn(eye, z_axis, math.rad(6), math.rad(14))
		Sleep(900)
		Move(eye, y_axis, -1.2, 3.0)
		Turn(eye, z_axis, math.rad(-6), math.rad(14))
		Sleep(900)
	end
end

local function WalkLoop()
	Signal(SIG_WALK)
	SetSignalMask(SIG_WALK)
	local step = math.rad(18)
	local lift = math.rad(12)
	local spd = math.rad(120)
	while isMoving do
		Turn(legl1, y_axis, step, spd)
		Turn(legl1, z_axis, lift, spd)
		Turn(legr2, y_axis, -step, spd)
		Turn(legr2, z_axis, -lift, spd)
		Turn(legl3, y_axis, step, spd)
		Turn(legl3, z_axis, lift, spd)
		Turn(legr1, y_axis, step, spd)
		Turn(legr1, z_axis, 0, spd)
		Turn(legl2, y_axis, -step, spd)
		Turn(legl2, z_axis, 0, spd)
		Turn(legr3, y_axis, step, spd)
		Turn(legr3, z_axis, 0, spd)
		Sleep(220)
		Turn(legl1, y_axis, -step, spd)
		Turn(legl1, z_axis, 0, spd)
		Turn(legr2, y_axis, step, spd)
		Turn(legr2, z_axis, 0, spd)
		Turn(legl3, y_axis, -step, spd)
		Turn(legl3, z_axis, 0, spd)
		Turn(legr1, y_axis, -step, spd)
		Turn(legr1, z_axis, -lift, spd)
		Turn(legl2, y_axis, step, spd)
		Turn(legl2, z_axis, lift, spd)
		Turn(legr3, y_axis, -step, spd)
		Turn(legr3, z_axis, -lift, spd)
		Sleep(220)
	end
end

local function SlamAnim()
	Turn(arml, x_axis, math.rad(-32), math.rad(190))
	Turn(armr, x_axis, math.rad(-32), math.rad(190))
	Sleep(140)
	Turn(arml, x_axis, math.rad(28), math.rad(290))
	Turn(armr, x_axis, math.rad(28), math.rad(290))
	Move(base, z_axis, 4.5, 45)
	Sleep(160)
	Move(base, z_axis, 0, 22)
	Turn(arml, x_axis, 0, math.rad(110))
	Turn(armr, x_axis, 0, math.rad(110))
end

function script.Create()
	StartThread(EyePulseLoop)
end

function script.StartMoving()
	isMoving = true
	StartThread(WalkLoop)
end

function script.StopMoving()
	isMoving = false
	Signal(SIG_WALK)
	local spd = math.rad(110)
	for _, leg in ipairs({legl1, legl2, legl3, legr1, legr2, legr3}) do
		Turn(leg, y_axis, 0, spd)
		Turn(leg, z_axis, 0, spd)
	end
end

function script.AimFromWeapon1()
	return base
end

function script.QueryWeapon1()
	return flare
end

function script.AimWeapon1(heading, pitch)
	Signal(SIG_AIM)
	SetSignalMask(SIG_AIM)
	return true
end

function script.FireWeapon1()
	StartThread(SlamAnim)
end

function script.Killed(recentDamage, maxHealth)
	Explode(eye, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(arml, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(armr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	for _, leg in ipairs({legl1, legl2, legl3, legr1, legr2, legr3}) do
		Explode(leg, SFX.SHATTER + SFX.NO_HEATCLOUD)
	end
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
