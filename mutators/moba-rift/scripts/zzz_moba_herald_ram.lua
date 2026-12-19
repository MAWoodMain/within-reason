local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local eye = piece("eye")
local flare = piece("flare")
local legl1 = piece("legl1")
local legl2 = piece("legl2")
local legl3 = piece("legl3")
local legr1 = piece("legr1")
local legr2 = piece("legr2")
local legr3 = piece("legr3")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_ATTACK = 4

local function PulseEye()
	while true do
		Move(eye, y_axis, 1.1, 2.6)
		WaitForMove(eye, y_axis)
		Move(eye, y_axis, -0.5, 2.6)
		WaitForMove(eye, y_axis)
	end
end

local function TripodWalk()
	Signal(SIG_MOVE)
	SetSignalMask(SIG_MOVE)
	local step = 0
	while true do
		local dir = (step % 2 == 0) and 1 or -1
		Turn(legl1, y_axis, math.rad(18 * dir), math.rad(220))
		Turn(legr2, y_axis, math.rad(-18 * dir), math.rad(220))
		Turn(legl3, y_axis, math.rad(18 * dir), math.rad(220))
		Turn(legr1, y_axis, math.rad(-18 * dir), math.rad(220))
		Turn(legl2, y_axis, math.rad(18 * dir), math.rad(220))
		Turn(legr3, y_axis, math.rad(-18 * dir), math.rad(220))
		Move(torso, y_axis, 1.3, 14)
		Sleep(170)
		Move(torso, y_axis, -0.4, 14)
		Sleep(110)
		step = step + 1
	end
end

local function RamCharge()
	Signal(SIG_ATTACK)
	SetSignalMask(SIG_ATTACK)
	Move(torso, z_axis, -4.0, 26)
	Turn(head, x_axis, math.rad(-18), math.rad(240))
	Sleep(160)
	Move(torso, z_axis, 5.5, 68)
	Turn(head, x_axis, math.rad(22), math.rad(420))
	Sleep(190)
	Move(torso, z_axis, 0, 24)
	Turn(head, x_axis, 0, math.rad(180))
end

function script.Create()
	StartThread(PulseEye)
end

function script.StartMoving()
	StartThread(TripodWalk)
end

function script.StopMoving()
	Signal(SIG_MOVE)
	Turn(legl1, y_axis, 0, math.rad(240))
	Turn(legl2, y_axis, 0, math.rad(240))
	Turn(legl3, y_axis, 0, math.rad(240))
	Turn(legr1, y_axis, 0, math.rad(240))
	Turn(legr2, y_axis, 0, math.rad(240))
	Turn(legr3, y_axis, 0, math.rad(240))
	Move(torso, y_axis, 0, 14)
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
	Turn(torso, y_axis, heading * 0.4, math.rad(220))
	Turn(head, y_axis, heading * 0.6, math.rad(260))
	WaitForTurn(head, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(RamCharge)
end

function script.Killed(recentDamage, maxHealth)
	Explode(eye, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(legl1, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legl2, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legl3, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legr1, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legr2, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legr3, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
