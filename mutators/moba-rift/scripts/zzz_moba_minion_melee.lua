local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local arml = piece("arml")
local armr = piece("armr")
local flare = piece("flare")
local legl = piece("legl")
local legr = piece("legr")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_ATTACK = 4
local isAttacking = false

local function ResetPose()
	Turn(legl, x_axis, 0, math.rad(280))
	Turn(legr, x_axis, 0, math.rad(280))
	Move(torso, y_axis, 0, 14)
	Turn(torso, y_axis, 0, math.rad(200))
	Turn(torso, x_axis, 0, math.rad(200))
	if not isAttacking then
		Turn(arml, x_axis, 0, math.rad(240))
		Turn(armr, x_axis, 0, math.rad(240))
	end
end

local function Walk()
	Signal(SIG_MOVE)
	SetSignalMask(SIG_MOVE)
	local step = 0
	while true do
		local dir = (step % 2 == 0) and 1 or -1
		Turn(legl, x_axis, math.rad(34 * dir), math.rad(320))
		Turn(legr, x_axis, math.rad(-34 * dir), math.rad(320))
		Move(torso, y_axis, 1.4, 16)
		Turn(torso, y_axis, math.rad(8 * dir), math.rad(120))
		if not isAttacking then
			Turn(arml, x_axis, math.rad(-16 * dir), math.rad(180))
			Turn(armr, x_axis, math.rad(18 * dir), math.rad(180))
		end
		Sleep(190)
		Move(torso, y_axis, -0.4, 16)
		Sleep(110)
		step = step + 1
	end
end

local function CleaveSwing()
	Signal(SIG_ATTACK)
	SetSignalMask(SIG_ATTACK)
	isAttacking = true
	Turn(armr, x_axis, math.rad(-78), math.rad(560))
	Turn(torso, x_axis, math.rad(-10), math.rad(240))
	Sleep(130)
	Turn(armr, x_axis, math.rad(52), math.rad(720))
	Turn(torso, x_axis, math.rad(14), math.rad(320))
	Sleep(160)
	Turn(armr, x_axis, 0, math.rad(320))
	Turn(torso, x_axis, 0, math.rad(240))
	Sleep(140)
	isAttacking = false
end

function script.Create()
end

function script.StartMoving()
	StartThread(Walk)
end

function script.StopMoving()
	Signal(SIG_MOVE)
	ResetPose()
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
	Turn(torso, y_axis, heading, math.rad(320))
	WaitForTurn(torso, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(CleaveSwing)
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(armr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
