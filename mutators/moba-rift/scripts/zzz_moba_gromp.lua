local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local legl = piece("legl")
local legr = piece("legr")
local armfl = piece("armfl")
local armfr = piece("armfr")
local flare = piece("flare")

local SIG_WALK = 1
local SIG_AIM = 2
local moving = false

local function CroakLoop()
	while true do
		Move(torso, y_axis, 0.9, 1.8)
		Turn(head, x_axis, math.rad(-5), math.rad(12))
		Sleep(950)
		Move(torso, y_axis, -0.3, 1.8)
		Turn(head, x_axis, math.rad(3), math.rad(12))
		Sleep(950)
	end
end

local function HopLoop()
	Signal(SIG_WALK)
	SetSignalMask(SIG_WALK)
	while moving do
		Turn(legl, x_axis, math.rad(24), math.rad(140))
		Turn(legr, x_axis, math.rad(24), math.rad(140))
		Turn(armfl, x_axis, math.rad(-18), math.rad(120))
		Turn(armfr, x_axis, math.rad(-18), math.rad(120))
		Move(torso, y_axis, 3.2, 16.0)
		Sleep(240)
		Turn(legl, x_axis, 0, math.rad(140))
		Turn(legr, x_axis, 0, math.rad(140))
		Turn(armfl, x_axis, 0, math.rad(120))
		Turn(armfr, x_axis, 0, math.rad(120))
		Move(torso, y_axis, 0.0, 18.0)
		Sleep(240)
	end
end

local function SpitAnim()
	Turn(head, x_axis, math.rad(-14), math.rad(220))
	Move(head, z_axis, -1.2, 14.0)
	Sleep(100)
	Turn(head, x_axis, math.rad(8), math.rad(320))
	Move(head, z_axis, 1.6, 24.0)
	Sleep(120)
	Turn(head, x_axis, 0, math.rad(160))
	Move(head, z_axis, 0, 12.0)
end

function script.Create()
	StartThread(CroakLoop)
end

function script.StartMoving()
	moving = true
	StartThread(HopLoop)
end

function script.StopMoving()
	moving = false
	Signal(SIG_WALK)
	Turn(legl, x_axis, 0, math.rad(160))
	Turn(legr, x_axis, 0, math.rad(160))
	Turn(armfl, x_axis, 0, math.rad(160))
	Turn(armfr, x_axis, 0, math.rad(160))
	Move(torso, y_axis, 0, 12.0)
end

function script.AimFromWeapon1()
	return head
end

function script.QueryWeapon1()
	return flare
end

function script.AimWeapon1(heading, pitch)
	Signal(SIG_AIM)
	SetSignalMask(SIG_AIM)
	Turn(torso, y_axis, heading, math.rad(260))
	Turn(head, x_axis, -pitch * 0.6, math.rad(220))
	WaitForTurn(torso, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(SpitAnim)
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(armfl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(armfr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	return 0
end
