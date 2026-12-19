local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local legl = piece("legl")
local legr = piece("legr")
local arml = piece("arml")
local armr = piece("armr")
local flare = piece("flare")
local shldrl = piece("shldrl")
local shldrr = piece("shldrr")

local SIG_WALK = 1
local SIG_AIM = 2
local moving = false
local swingArm = 1

local function HoverMonoliths()
	while true do
		Move(shldrl, y_axis, 1.8, 2.2)
		Move(shldrr, y_axis, -1.8, 2.2)
		WaitForMove(shldrl, y_axis)
		Move(shldrl, y_axis, -1.8, 2.2)
		Move(shldrr, y_axis, 1.8, 2.2)
		WaitForMove(shldrl, y_axis)
	end
end

local function WalkLoop()
	Signal(SIG_WALK)
	SetSignalMask(SIG_WALK)
	while moving do
		Turn(legl, x_axis, math.rad(22), math.rad(110))
		Turn(legr, x_axis, math.rad(-22), math.rad(110))
		Turn(arml, x_axis, math.rad(-16), math.rad(95))
		Turn(armr, x_axis, math.rad(16), math.rad(95))
		Move(torso, y_axis, 1.4, 8.0)
		Sleep(340)
		Turn(legl, x_axis, math.rad(-22), math.rad(110))
		Turn(legr, x_axis, math.rad(22), math.rad(110))
		Turn(arml, x_axis, math.rad(16), math.rad(95))
		Turn(armr, x_axis, math.rad(-16), math.rad(95))
		Move(torso, y_axis, 0.0, 8.0)
		Sleep(340)
	end
end

local function IdleLoop()
	while true do
		if not moving then
			Move(torso, y_axis, 0.8, 1.6)
			Sleep(900)
			Move(torso, y_axis, -0.4, 1.6)
			Sleep(900)
		else
			Sleep(250)
		end
	end
end

local function PunchAnim(arm)
	Turn(arm, x_axis, math.rad(-58), math.rad(360))
	Sleep(130)
	Turn(arm, x_axis, math.rad(18), math.rad(240))
	Sleep(180)
	Turn(arm, x_axis, 0, math.rad(140))
end

function script.Create()
	StartThread(IdleLoop)
	StartThread(HoverMonoliths)
end

function script.StartMoving()
	moving = true
	StartThread(WalkLoop)
end

function script.StopMoving()
	moving = false
	Signal(SIG_WALK)
	Turn(legl, x_axis, 0, math.rad(140))
	Turn(legr, x_axis, 0, math.rad(140))
	Turn(arml, x_axis, 0, math.rad(140))
	Turn(armr, x_axis, 0, math.rad(140))
	Move(torso, y_axis, 0, 10.0)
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
	Turn(head, x_axis, -pitch * 0.4, math.rad(180))
	WaitForTurn(torso, y_axis)
	return true
end

function script.FireWeapon1()
	local arm = (swingArm == 1) and armr or arml
	StartThread(PunchAnim, arm)
	swingArm = 3 - swingArm
end

function script.Killed(recentDamage, maxHealth)
	Explode(shldrl, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(shldrr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(armr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	return 0
end
