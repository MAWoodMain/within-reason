local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local mantle = piece("mantle")
local arml = piece("arml")
local armr = piece("armr")
local flare = piece("flare")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_CAST = 4

local function HoverBob()
	while true do
		Move(torso, y_axis, 1.8, 3.6)
		Move(mantle, y_axis, 0.9, 2.2)
		WaitForMove(torso, y_axis)
		Move(torso, y_axis, -0.4, 3.6)
		Move(mantle, y_axis, -0.6, 2.2)
		WaitForMove(torso, y_axis)
	end
end

local function Glide()
	Signal(SIG_MOVE)
	SetSignalMask(SIG_MOVE)
	Turn(torso, x_axis, math.rad(10), math.rad(120))
	Turn(mantle, x_axis, math.rad(-14), math.rad(140))
end

local function CastThrust()
	Signal(SIG_CAST)
	SetSignalMask(SIG_CAST)
	Turn(armr, x_axis, math.rad(-32), math.rad(460))
	Turn(arml, x_axis, math.rad(-22), math.rad(360))
	Move(armr, z_axis, 2.8, 28)
	Sleep(140)
	Turn(armr, x_axis, 0, math.rad(220))
	Turn(arml, x_axis, 0, math.rad(180))
	Move(armr, z_axis, 0, 14)
end

function script.Create()
	StartThread(HoverBob)
end

function script.StartMoving()
	StartThread(Glide)
end

function script.StopMoving()
	Signal(SIG_MOVE)
	Turn(torso, x_axis, 0, math.rad(140))
	Turn(mantle, x_axis, 0, math.rad(140))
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
	Turn(torso, y_axis, heading, math.rad(300))
	Turn(armr, x_axis, -pitch * 0.4, math.rad(220))
	WaitForTurn(torso, y_axis)
	return true
end

function script.FireWeapon1()
	StartThread(CastThrust)
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(mantle, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(armr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
