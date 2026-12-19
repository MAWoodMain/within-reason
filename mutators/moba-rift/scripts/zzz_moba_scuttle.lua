local base = piece("base")
local clawl = piece("clawl")
local clawr = piece("clawr")
local legl1 = piece("legl1")
local legl2 = piece("legl2")
local legl3 = piece("legl3")
local legr1 = piece("legr1")
local legr2 = piece("legr2")
local legr3 = piece("legr3")

local SIG_WALK = 2
local isMoving = false

local function IdleLoop()
	while true do
		Move(base, y_axis, 0.8, 1.8)
		Turn(clawl, y_axis, math.rad(12), math.rad(35))
		Turn(clawr, y_axis, math.rad(-12), math.rad(35))
		Sleep(900)
		Move(base, y_axis, 0.0, 1.8)
		Turn(clawl, y_axis, math.rad(-8), math.rad(35))
		Turn(clawr, y_axis, math.rad(8), math.rad(35))
		Sleep(900)
	end
end

local function WalkLoop()
	Signal(SIG_WALK)
	SetSignalMask(SIG_WALK)
	local step = math.rad(20)
	local lift = math.rad(14)
	local spd = math.rad(170)
	while isMoving do
		-- Tripod A
		Turn(legl1, y_axis, step, spd)
		Turn(legl1, z_axis, lift, spd)
		Turn(legr2, y_axis, -step, spd)
		Turn(legr2, z_axis, -lift, spd)
		Turn(legl3, y_axis, step, spd)
		Turn(legl3, z_axis, lift, spd)
		-- Tripod B
		Turn(legr1, y_axis, step, spd)
		Turn(legr1, z_axis, 0, spd)
		Turn(legl2, y_axis, -step, spd)
		Turn(legl2, z_axis, 0, spd)
		Turn(legr3, y_axis, step, spd)
		Turn(legr3, z_axis, 0, spd)
		Turn(base, z_axis, math.rad(4), math.rad(35))
		Sleep(140)
		-- Swap
		Turn(legl1, y_axis, -step, spd)
		Turn(legl1, z_axis, 0, spd)
		Turn(legr2, y_axis, step, spd)
		Turn(legr2, z_axis, 0, spd)
		Turn(legl3, y_axis, -step, spd)
		Turn(legl3, z_axis, 0, spd)
		Turn(legr1, y_axis, -step, spd)
		Turn(legr1, z_axis, -lift, spd)
		Turn(legl2, y_axis, step, spd)
		Turn(legl2, z_axis, lift, spd)
		Turn(legr3, y_axis, -step, spd)
		Turn(legr3, z_axis, -lift, spd)
		Turn(base, z_axis, math.rad(-4), math.rad(35))
		Sleep(140)
	end
end

function script.Create()
	StartThread(IdleLoop)
end

function script.StartMoving()
	isMoving = true
	StartThread(WalkLoop)
end

function script.StopMoving()
	isMoving = false
	Signal(SIG_WALK)
	local spd = math.rad(140)
	for _, leg in ipairs({legl1, legl2, legl3, legr1, legr2, legr3}) do
		Turn(leg, y_axis, 0, spd)
		Turn(leg, z_axis, 0, spd)
	end
	Turn(base, z_axis, 0, math.rad(40))
end

function script.Killed(recentDamage, maxHealth)
	Explode(clawl, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(clawr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	for _, leg in ipairs({legl1, legl2, legl3, legr1, legr2, legr3}) do
		Explode(leg, SFX.SHATTER + SFX.NO_HEATCLOUD)
	end
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
