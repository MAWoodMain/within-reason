local base = piece("base")
local pelvis = piece("pelvis")
local lleg = piece("lleg")
local lfoot = piece("lfoot")
local rleg = piece("rleg")
local rfoot = piece("rfoot")
local torso = piece("torso")
local head = piece("head")
local reactor_ring = piece("reactor_ring")
local larm = piece("larm")
local rarm = piece("rarm")
local nano1 = piece("nano1")
local nano2 = piece("nano2")

local SIG_WALK = 1
local SIG_BUILD = 2

local isMoving = false
local isBuilding = false
local nanoToggle = false

local function WalkLoop()
	Signal(SIG_WALK)
	SetSignalMask(SIG_WALK)

	while isMoving do
		-- Step A: left leg forward, right leg back
		Turn(lleg, x_axis, math.rad(-24), math.rad(105))
		Turn(lfoot, x_axis, math.rad(18), math.rad(95))
		Turn(rleg, x_axis, math.rad(22), math.rad(105))
		Turn(rfoot, x_axis, math.rad(-14), math.rad(95))
		Move(pelvis, y_axis, 1.4, 9)
		if not isBuilding then
			Turn(torso, y_axis, math.rad(7), math.rad(45))
			Turn(larm, x_axis, math.rad(9), math.rad(55))
			Turn(rarm, x_axis, math.rad(-9), math.rad(55))
		end
		Sleep(250)
		if not isMoving then
			break
		end

		Move(pelvis, y_axis, -0.5, 10)
		Turn(lfoot, x_axis, math.rad(4), math.rad(80))
		Turn(rfoot, x_axis, math.rad(-4), math.rad(80))
		Sleep(130)
		if not isMoving then
			break
		end

		-- Step B: right leg forward, left leg back
		Turn(rleg, x_axis, math.rad(-24), math.rad(105))
		Turn(rfoot, x_axis, math.rad(18), math.rad(95))
		Turn(lleg, x_axis, math.rad(22), math.rad(105))
		Turn(lfoot, x_axis, math.rad(-14), math.rad(95))
		Move(pelvis, y_axis, 1.4, 9)
		if not isBuilding then
			Turn(torso, y_axis, math.rad(-7), math.rad(45))
			Turn(larm, x_axis, math.rad(-9), math.rad(55))
			Turn(rarm, x_axis, math.rad(9), math.rad(55))
		end
		Sleep(250)
		if not isMoving then
			break
		end

		Move(pelvis, y_axis, -0.5, 10)
		Turn(rfoot, x_axis, math.rad(4), math.rad(80))
		Turn(lfoot, x_axis, math.rad(-4), math.rad(80))
		Sleep(130)
	end
end

function script.Create()
	Spin(reactor_ring, z_axis, math.rad(65), math.rad(40))
end

function script.StartMoving()
	isMoving = true
	StartThread(WalkLoop)
end

function script.StopMoving()
	isMoving = false
	Signal(SIG_WALK)
	Move(pelvis, y_axis, 0, 12)
	Turn(lleg, x_axis, 0, math.rad(120))
	Turn(rleg, x_axis, 0, math.rad(120))
	Turn(lfoot, x_axis, 0, math.rad(120))
	Turn(rfoot, x_axis, 0, math.rad(120))
	if not isBuilding then
		Turn(torso, y_axis, 0, math.rad(90))
		Turn(larm, x_axis, 0, math.rad(90))
		Turn(rarm, x_axis, 0, math.rad(90))
	end
end

function script.StartBuilding(heading, pitch)
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	isBuilding = true

	local clampedPitch = math.max(-math.rad(32), math.min(math.rad(32), -(pitch or 0)))
	Turn(torso, y_axis, heading or 0, math.rad(280))
	Turn(head, x_axis, clampedPitch * 0.5, math.rad(160))
	Turn(larm, x_axis, math.rad(-26) + clampedPitch, math.rad(210))
	Turn(rarm, x_axis, math.rad(-26) + clampedPitch, math.rad(210))
	Turn(larm, y_axis, math.rad(-10), math.rad(150))
	Turn(rarm, y_axis, math.rad(10), math.rad(150))
	Spin(reactor_ring, z_axis, math.rad(220), math.rad(120))

	WaitForTurn(torso, y_axis)
	WaitForTurn(larm, x_axis)
	Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
	return true
end

function script.StopBuilding()
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	isBuilding = false
	Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)

	Turn(torso, y_axis, 0, math.rad(140))
	Turn(head, x_axis, 0, math.rad(120))
	Turn(larm, x_axis, 0, math.rad(140))
	Turn(rarm, x_axis, 0, math.rad(140))
	Turn(larm, y_axis, 0, math.rad(120))
	Turn(rarm, y_axis, 0, math.rad(120))
	Spin(reactor_ring, z_axis, math.rad(65), math.rad(85))
end

function script.QueryNanoPiece()
	nanoToggle = not nanoToggle
	if nanoToggle then
		return nano1
	end
	return nano2
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(reactor_ring, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(larm, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(rarm, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(torso, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(lleg, SFX.FALL + SFX.NO_HEATCLOUD)
	Explode(rleg, SFX.FALL + SFX.NO_HEATCLOUD)
	Explode(pelvis, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
