local base = piece("base")
local torso = piece("torso")
local headl = piece("headl")
local headr = piece("headr")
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
		Turn(legfl, x_axis, math.rad(28), math.rad(220))
		Turn(legrr, x_axis, math.rad(28), math.rad(220))
		Turn(legfr, x_axis, math.rad(-28), math.rad(220))
		Turn(legrl, x_axis, math.rad(-28), math.rad(220))
		Move(torso, y_axis, 0.9, 8.0)
		Sleep(180)
		Turn(legfl, x_axis, math.rad(-28), math.rad(220))
		Turn(legrr, x_axis, math.rad(-28), math.rad(220))
		Turn(legfr, x_axis, math.rad(28), math.rad(220))
		Turn(legrl, x_axis, math.rad(28), math.rad(220))
		Move(torso, y_axis, 0.0, 8.0)
		Sleep(180)
	end
end

local biteHead = 1
local function BiteAnim()
	local h = (biteHead == 1) and headl or headr
	Turn(h, x_axis, math.rad(28), math.rad(360))
	Move(torso, z_axis, 2.2, 22.0)
	Sleep(120)
	Turn(h, x_axis, 0, math.rad(220))
	Move(torso, z_axis, 0, 14.0)
	biteHead = 3 - biteHead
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
	Turn(legfl, x_axis, 0, math.rad(220))
	Turn(legfr, x_axis, 0, math.rad(220))
	Turn(legrl, x_axis, 0, math.rad(220))
	Turn(legrr, x_axis, 0, math.rad(220))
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
	Turn(torso, y_axis, heading, math.rad(320))
	Turn(headl, x_axis, -pitch * 0.4, math.rad(220))
	Turn(headr, x_axis, -pitch * 0.4, math.rad(220))
	WaitForTurn(torso, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(BiteAnim)
end

function script.Killed(recentDamage, maxHealth)
	Explode(headl, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(headr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(legfl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legfr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legrl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(legrr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	return 0
end
