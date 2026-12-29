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

local function StrideWalk()
	Signal(SIG_MOVE)
	SetSignalMask(SIG_MOVE)
	local step = 0
	while true do
		local dir = (step % 2 == 0) and 1 or -1
		safeTurn(legl, x_axis, math.rad(30 * dir), math.rad(250))
		safeTurn(legr, x_axis, math.rad(-30 * dir), math.rad(250))
		safeMove(torso, y_axis, 1.4, 14)
		safeTurn(torso, x_axis, math.rad(7), math.rad(110))
		safeTurn(wings, x_axis, math.rad(-10), math.rad(120))
		if not isAiming and not isBuilding then
			safeTurn(arml, x_axis, math.rad(-14 * dir), math.rad(160))
			safeTurn(armr, x_axis, math.rad(10 * dir), math.rad(140))
		end
		Sleep(210)
		safeMove(torso, y_axis, -0.5, 16)
		Sleep(130)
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
	safeTurn(armr, x_axis, math.rad(-24), math.rad(380))
	safeTurn(armr, y_axis, math.rad(-28), math.rad(360))
	Sleep(90)
	safeTurn(armr, x_axis, math.rad(12), math.rad(420))
	safeTurn(armr, y_axis, math.rad(16), math.rad(480))
	Sleep(100)
	safeTurn(armr, x_axis, 0, math.rad(200))
	safeTurn(armr, y_axis, 0, math.rad(200))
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

end

function script.StartMoving()
	StartThread(StrideWalk)
end

function script.StopMoving()
	Signal(SIG_MOVE)
	safeTurn(legl, x_axis, 0, math.rad(260))
	safeTurn(legr, x_axis, 0, math.rad(260))
	safeMove(torso, y_axis, 0, 14)
	safeTurn(torso, x_axis, 0, math.rad(150))
	safeTurn(wings, x_axis, 0, math.rad(140))
	if not isAiming and not isBuilding then
		safeTurn(arml, x_axis, 0, math.rad(180))
		safeTurn(armr, x_axis, 0, math.rad(180))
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
	safeExplode(wings, SFX.SHATTER + SFX.NO_HEATCLOUD)
	safeExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
	safeExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
