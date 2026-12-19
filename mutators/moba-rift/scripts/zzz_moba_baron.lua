local base = piece("base")
local mid_body = piece("mid_body")
local upper_body = piece("upper_body")
local head_main = piece("head_main")
local flare_main = piece("flare_main")
local head_l = piece("head_l")
local flare_l = piece("flare_l")
local head_r = piece("head_r")
local flare_r = piece("flare_r")

local SIG_AIM1 = 2
local SIG_AIM2 = 4
local SIG_RESTORE = 8
local activeSideHead = 1

local function IdleWeaveLoop()
	while true do
		Turn(mid_body, z_axis, math.rad(4), math.rad(6))
		Turn(head_l, x_axis, math.rad(-10), math.rad(16))
		Turn(head_r, x_axis, math.rad(8), math.rad(16))
		Sleep(1400)
		Turn(mid_body, z_axis, math.rad(-4), math.rad(6))
		Turn(head_l, x_axis, math.rad(8), math.rad(16))
		Turn(head_r, x_axis, math.rad(-10), math.rad(16))
		Sleep(1400)
	end
end

local function RestoreAfterDelay()
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_RESTORE)
	Sleep(4500)
	Turn(head_main, x_axis, 0, math.rad(50))
	Turn(head_l, y_axis, 0, math.rad(60))
	Turn(head_r, y_axis, 0, math.rad(60))
end

local function MainHeadLunge()
	Move(head_main, z_axis, 6.0, 48)
	Sleep(160)
	Move(head_main, z_axis, 0, 18)
end

local function SideHeadLunge(h)
	Move(h, z_axis, 5.0, 42)
	Sleep(140)
	Move(h, z_axis, 0, 16)
end

function script.Create()
	StartThread(IdleWeaveLoop)
end

function script.AimFromWeapon1()
	return upper_body
end

function script.QueryWeapon1()
	return flare_main
end

function script.AimWeapon1(heading, pitch)
	Signal(SIG_AIM1)
	SetSignalMask(SIG_AIM1)
	Turn(upper_body, y_axis, heading, math.rad(95))
	Turn(head_main, x_axis, -pitch * 0.65, math.rad(80))
	WaitForTurn(upper_body, y_axis)
	StartThread(RestoreAfterDelay)
	return true
end

function script.FireWeapon1()
	StartThread(MainHeadLunge)
end

function script.AimFromWeapon2()
	return upper_body
end

function script.QueryWeapon2()
	if activeSideHead == 1 then
		return flare_l
	else
		return flare_r
	end
end

function script.AimWeapon2(heading, pitch)
	Signal(SIG_AIM2)
	SetSignalMask(SIG_AIM2)
	local yaw = math.max(math.rad(-42), math.min(math.rad(42), heading * 0.35))
	Turn(head_l, y_axis, yaw, math.rad(100))
	Turn(head_r, y_axis, yaw, math.rad(100))
	StartThread(RestoreAfterDelay)
	return true
end

function script.FireWeapon2()
	local h = (activeSideHead == 1) and head_l or head_r
	StartThread(SideHeadLunge, h)
	activeSideHead = 3 - activeSideHead
end

function script.Killed(recentDamage, maxHealth)
	Explode(head_main, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(head_l, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(head_r, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(upper_body, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(mid_body, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
