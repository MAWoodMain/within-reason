local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local arml = piece("arml")
local armr = piece("armr")
local flare_primary = piece("flare_primary")
local flare_dgun = piece("flare_dgun")
local nano = piece("nano")
local wings = piece("wings")
local legl = piece("legl")
local legr = piece("legr")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_RESTORE = 4
local SIG_FIRE = 8
local SIG_BUILD = 16
local SIG_DGUN = 32

local isAiming = false
local isBuilding = false
local dgunAimUntil = 0

local function safeTurn(p, axis, target, speed)
	if p then Turn(p, axis, target, speed) end
end

local function safeMove(p, axis, target, speed)
	if p then Move(p, axis, target, speed) end
end

local function safeSpin(p, axis, speed, accel)
	if p then
		if accel then Spin(p, axis, speed, accel) else Spin(p, axis, speed) end
	end
end

local function safeExplode(p, flags)
	if p then Explode(p, flags) end
end

local function SeraphimWingPulse()
	while true do
		safeMove(wings, y_axis, 1.2, 2.0)
		safeTurn(wings, x_axis, math.rad(-6), math.rad(14))
		if wings then WaitForMove(wings, y_axis) else Sleep(700) end
		safeMove(wings, y_axis, -0.4, 2.0)
		safeTurn(wings, x_axis, math.rad(4), math.rad(14))
		if wings then WaitForMove(wings, y_axis) else Sleep(700) end
	end
end

local function StrideWalk()
	Signal(SIG_MOVE)
	SetSignalMask(SIG_MOVE)
	local step = 0
	while true do
		local dir = (step % 2 == 0) and 1 or -1
		safeTurn(legl, x_axis, math.rad(25 * dir), math.rad(220))
		safeTurn(legr, x_axis, math.rad(-25 * dir), math.rad(220))
		safeMove(torso, y_axis, 1.2, 12)
		safeTurn(torso, x_axis, math.rad(6), math.rad(100))
		if not isAiming and not isBuilding then
			safeTurn(arml, x_axis, math.rad(-14 * dir), math.rad(150))
			safeTurn(armr, x_axis, math.rad(12 * dir), math.rad(150))
		end
		Sleep(225)
		safeMove(torso, y_axis, -0.4, 14)
		Sleep(135)
		step = step + 1
	end
end

local function RestoreAfterDelay()
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_RESTORE)
	Sleep(2800)
	isAiming = false
	if not isBuilding then
		safeTurn(torso, y_axis, 0, math.rad(200))
		safeTurn(armr, x_axis, 0, math.rad(180))
		safeTurn(arml, x_axis, 0, math.rad(180))
	end
end

local function PrimaryRecoil()
	Signal(SIG_FIRE)
	SetSignalMask(SIG_FIRE)
	safeTurn(armr, x_axis, math.rad(-18), math.rad(340))
	safeMove(armr, z_axis, 2.2, 30)
	Sleep(110)
	safeTurn(armr, x_axis, 0, math.rad(200))
	safeMove(armr, z_axis, 0, 14)
end

local function DGunRecoil()
	Signal(SIG_DGUN)
	SetSignalMask(SIG_DGUN)
	safeTurn(arml, x_axis, math.rad(-26), math.rad(420))
	safeMove(arml, z_axis, -2.8, 42)
	Sleep(140)
	safeTurn(arml, x_axis, 0, math.rad(210))
	safeMove(arml, z_axis, 0, 16)
end

function script.Create()
	StartThread(SeraphimWingPulse)
end

function script.StartMoving()
	StartThread(StrideWalk)
end

function script.StopMoving()
	Signal(SIG_MOVE)
	safeTurn(legl, x_axis, 0, math.rad(230))
	safeTurn(legr, x_axis, 0, math.rad(230))
	safeMove(torso, y_axis, 0, 12)
	safeTurn(torso, x_axis, 0, math.rad(140))
	if not isAiming and not isBuilding then
		safeTurn(arml, x_axis, 0, math.rad(170))
		safeTurn(armr, x_axis, 0, math.rad(170))
	end
end

function script.StartBuilding(heading, pitch)
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	isBuilding = true
	safeTurn(torso, y_axis, heading or 0, math.rad(300))
	safeTurn(arml, x_axis, -(pitch or 0) * 0.5 - math.rad(16), math.rad(260))
	if torso then WaitForTurn(torso, y_axis) end
	SetUnitValue(COB.INBUILDSTANCE, 1)
end

function script.StopBuilding()
	Signal(SIG_BUILD)
	isBuilding = false
	SetUnitValue(COB.INBUILDSTANCE, 0)
	safeTurn(arml, x_axis, 0, math.rad(220))
	if not isAiming then
		safeTurn(torso, y_axis, 0, math.rad(220))
	end
end

function script.QueryNanoPiece()
	return nano or arml or torso or base
end

function script.AimFromWeapon(num)
	return torso or base
end

function script.QueryWeapon(num)
	if num == 2 then
		return flare_dgun or arml or torso or base
	end
	return flare_primary or armr or torso or base
end

function script.AimWeapon(num, heading, pitch)
	-- Both weapons turn the torso. Manual fire must be able to finish a
	-- half-turn without the next automatic shot cancelling its aim thread.
	-- Release on firing, or after a half-turn plus two frames if cancelled.
	local frame = Spring.GetGameFrame()
	if num == 2 then
		dgunAimUntil = frame + math.ceil(Game.gameSpeed / 2) + 2
	elseif frame < dgunAimUntil then
		return false
	end
	Signal(SIG_AIM)
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_AIM)
	isAiming = true
	safeTurn(torso, y_axis, heading or 0, math.rad(360))
	if num == 2 then
		safeTurn(arml, x_axis, -(pitch or 0) * 0.65, math.rad(320))
	else
		safeTurn(armr, x_axis, -(pitch or 0) * 0.65, math.rad(320))
	end
	if torso then WaitForTurn(torso, y_axis) end
	StartThread(RestoreAfterDelay)
	return true
end

function script.FireWeapon(num)
	if num == 2 then
		dgunAimUntil = 0
		StartThread(DGunRecoil)
	else
		StartThread(PrimaryRecoil)
	end
end

function script.Killed(recentDamage, maxHealth)
	safeExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	safeExplode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
	safeExplode(armr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	safeExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	safeExplode(wings, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	safeExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	safeExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
