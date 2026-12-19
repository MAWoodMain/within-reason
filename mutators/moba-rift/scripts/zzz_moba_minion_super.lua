local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local aura_ring = piece("aura_ring")
local arml = piece("arml")
local armr = piece("armr")
local flare = piece("flare")
local legl = piece("legl")
local legr = piece("legr")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_ATTACK = 4
local isAttacking = false

local function StompWalk()
	Signal(SIG_MOVE)
	SetSignalMask(SIG_MOVE)
	local step = 0
	while true do
		local dir = (step % 2 == 0) and 1 or -1
		Turn(legl, x_axis, math.rad(28 * dir), math.rad(180))
		Turn(legr, x_axis, math.rad(-28 * dir), math.rad(180))
		Move(torso, y_axis, 1.8, 12)
		Turn(torso, y_axis, math.rad(6 * dir), math.rad(90))
		if not isAttacking then
			Turn(arml, x_axis, math.rad(-18 * dir), math.rad(140))
			Turn(armr, x_axis, math.rad(18 * dir), math.rad(140))
		end
		Sleep(270)
		Move(torso, y_axis, -0.8, 18)
		Sleep(150)
		step = step + 1
	end
end

local function DoubleSmash()
	Signal(SIG_ATTACK)
	SetSignalMask(SIG_ATTACK)
	isAttacking = true
	Turn(arml, x_axis, math.rad(-82), math.rad(460))
	Turn(armr, x_axis, math.rad(-82), math.rad(460))
	Turn(torso, x_axis, math.rad(-12), math.rad(180))
	Sleep(180)
	Turn(arml, x_axis, math.rad(48), math.rad(680))
	Turn(armr, x_axis, math.rad(48), math.rad(680))
	Turn(torso, x_axis, math.rad(18), math.rad(280))
	Sleep(190)
	Turn(arml, x_axis, 0, math.rad(240))
	Turn(armr, x_axis, 0, math.rad(240))
	Turn(torso, x_axis, 0, math.rad(180))
	Sleep(150)
	isAttacking = false
end

function script.Create()
	Spin(aura_ring, z_axis, math.rad(55))
end

function script.StartMoving()
	StartThread(StompWalk)
end

function script.StopMoving()
	Signal(SIG_MOVE)
	Turn(legl, x_axis, 0, math.rad(200))
	Turn(legr, x_axis, 0, math.rad(200))
	Move(torso, y_axis, 0, 12)
	Turn(torso, y_axis, 0, math.rad(160))
	Turn(torso, x_axis, 0, math.rad(160))
	if not isAttacking then
		Turn(arml, x_axis, 0, math.rad(180))
		Turn(armr, x_axis, 0, math.rad(180))
	end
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
	WaitForTurn(torso, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(DoubleSmash)
end

function script.Killed(recentDamage, maxHealth)
	Explode(aura_ring, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(armr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
