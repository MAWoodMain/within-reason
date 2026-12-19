local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local legfl = piece("legfl")
local legfr = piece("legfr")
local legrl = piece("legrl")
local legrr = piece("legrr")
local flare = piece("flare")

local SIG_WALK = 1
local SIG_AIM = 2
local moving = false

local function WalkLoop()
	Signal(SIG_WALK)
	SetSignalMask(SIG_WALK)
	while moving do
		Turn(legfl, x_axis, math.rad(18), math.rad(110))
		Turn(legrr, x_axis, math.rad(18), math.rad(110))
		Turn(legfr, x_axis, math.rad(-18), math.rad(110))
		Turn(legrl, x_axis, math.rad(-18), math.rad(110))
		Move(torso, y_axis, 0.8, 6.0)
		Sleep(280)
		Turn(legfl, x_axis, math.rad(-18), math.rad(110))
		Turn(legrr, x_axis, math.rad(-18), math.rad(110))
		Turn(legfr, x_axis, math.rad(18), math.rad(110))
		Turn(legrl, x_axis, math.rad(18), math.rad(110))
		Move(torso, y_axis, 0.0, 6.0)
		Sleep(280)
	end
end

local function SlamAnim()
	Turn(torso, x_axis, math.rad(18), math.rad(220))
	Move(head, z_axis, 1.8, 16.0)
	Sleep(140)
	Turn(torso, x_axis, 0, math.rad(120))
	Move(head, z_axis, 0, 10.0)
end

function script.Create()
end

function script.StartMoving()
	moving = true
	StartThread(WalkLoop)
end

function script.StopMoving()
	moving = false
	Signal(SIG_WALK)
	Turn(legfl, x_axis, 0, math.rad(140))
	Turn(legfr, x_axis, 0, math.rad(140))
	Turn(legrl, x_axis, 0, math.rad(140))
	Turn(legrr, x_axis, 0, math.rad(140))
	Move(torso, y_axis, 0, 8.0)
end

function script.AimFromWeapon1()
	return torso
end

function script.QueryWeapon1()
	return flare
end

function script.AimWeapon1(heading, pitch)
	Signal(SIG_AIM)
	SetSignalMask(SIG_AIM)
	Turn(torso, y_axis, heading, math.rad(240))
	Turn(head, x_axis, -pitch * 0.4, math.rad(160))
	WaitForTurn(torso, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(SlamAnim)
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(legfl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legfr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legrl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legrr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	return 0
end
