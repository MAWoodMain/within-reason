local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local legl = piece("legl")
local legr = piece("legr")
local wingl = piece("wingl")
local wingr = piece("wingr")
local flare = piece("flare")

local SIG_WALK = 1
local SIG_AIM = 2
local moving = false

local function WalkLoop()
	Signal(SIG_WALK)
	SetSignalMask(SIG_WALK)
	while moving do
		Turn(legl, x_axis, math.rad(30), math.rad(220))
		Turn(legr, x_axis, math.rad(-30), math.rad(220))
		Turn(wingl, z_axis, math.rad(-16), math.rad(140))
		Turn(wingr, z_axis, math.rad(16), math.rad(140))
		Move(torso, y_axis, 1.1, 9.0)
		Sleep(190)
		Turn(legl, x_axis, math.rad(-30), math.rad(220))
		Turn(legr, x_axis, math.rad(30), math.rad(220))
		Turn(wingl, z_axis, math.rad(12), math.rad(140))
		Turn(wingr, z_axis, math.rad(-12), math.rad(140))
		Move(torso, y_axis, 0.0, 9.0)
		Sleep(190)
	end
end

local function PeckAnim()
	Turn(head, x_axis, math.rad(38), math.rad(420))
	Turn(wingl, z_axis, math.rad(-26), math.rad(260))
	Turn(wingr, z_axis, math.rad(26), math.rad(260))
	Sleep(110)
	Turn(head, x_axis, 0, math.rad(240))
	Turn(wingl, z_axis, 0, math.rad(180))
	Turn(wingr, z_axis, 0, math.rad(180))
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
	Turn(legl, x_axis, 0, math.rad(200))
	Turn(legr, x_axis, 0, math.rad(200))
	Turn(wingl, z_axis, 0, math.rad(180))
	Turn(wingr, z_axis, 0, math.rad(180))
	Move(torso, y_axis, 0, 10.0)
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
	Turn(torso, y_axis, heading, math.rad(320))
	Turn(head, x_axis, -pitch * 0.5, math.rad(240))
	WaitForTurn(torso, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(PeckAnim)
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(wingl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(wingr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	return 0
end
