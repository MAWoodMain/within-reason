local base = piece("base")
local tail = piece("tail")
local head = piece("head")
local flare = piece("flare")
local wingl = piece("wingl")
local wingr = piece("wingr")

local SIG_AIM = 2
local SIG_RESTORE = 4

local function WingFlapLoop()
	while true do
		Turn(wingl, z_axis, math.rad(20), math.rad(34))
		Turn(wingr, z_axis, math.rad(-20), math.rad(34))
		Turn(wingl, x_axis, math.rad(-8), math.rad(16))
		Turn(wingr, x_axis, math.rad(-8), math.rad(16))
		Move(base, y_axis, 2.6, 4.0)
		Sleep(950)
		Turn(wingl, z_axis, math.rad(-14), math.rad(34))
		Turn(wingr, z_axis, math.rad(14), math.rad(34))
		Turn(wingl, x_axis, math.rad(6), math.rad(16))
		Turn(wingr, x_axis, math.rad(6), math.rad(16))
		Move(base, y_axis, 0.0, 4.0)
		Sleep(950)
	end
end

local function TailSwayLoop()
	while true do
		Turn(tail, y_axis, math.rad(18), math.rad(20))
		Sleep(1300)
		Turn(tail, y_axis, math.rad(-18), math.rad(20))
		Sleep(1300)
	end
end

local function RestoreAfterDelay()
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_RESTORE)
	Sleep(3200)
	Turn(head, y_axis, 0, math.rad(70))
	Turn(head, x_axis, 0, math.rad(60))
end

local function BreathRecoil()
	Move(head, z_axis, 4.0, 32)
	Turn(wingl, z_axis, math.rad(30), math.rad(95))
	Turn(wingr, z_axis, math.rad(-30), math.rad(95))
	Sleep(180)
	Move(head, z_axis, 0, 14)
end

function script.Create()
	StartThread(WingFlapLoop)
	StartThread(TailSwayLoop)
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
	Turn(head, y_axis, heading, math.rad(160))
	Turn(head, x_axis, -pitch * 0.6, math.rad(110))
	WaitForTurn(head, y_axis)
	StartThread(RestoreAfterDelay)
	return true
end

function script.FireWeapon1()
	StartThread(BreathRecoil)
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(wingl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(wingr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(tail, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	return 0
end
