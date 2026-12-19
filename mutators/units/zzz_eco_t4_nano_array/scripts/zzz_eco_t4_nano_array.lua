local base = piece("base")
local turret = piece("turret")
local ring1 = piece("ring1")
local ring2 = piece("ring2")
local core = piece("core")
local head = piece("head")
local nano = piece("nano")

local SIG_BUILD = 1

local function BobCore()
	while true do
		Move(core, y_axis, 3.0, 2.4)
		WaitForMove(core, y_axis)
		Move(core, y_axis, -3.0, 2.4)
		WaitForMove(core, y_axis)
	end
end

function script.Create()
	Spin(ring1, y_axis, math.rad(36), math.rad(25))
	Spin(ring2, y_axis, math.rad(-54), math.rad(35))
	Spin(ring2, x_axis, math.rad(24), math.rad(20))
	Spin(core, y_axis, math.rad(72), math.rad(40))
	StartThread(BobCore)
end

function script.StartBuilding(heading, pitch)
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	local clampedPitch = math.max(-math.rad(35), math.min(math.rad(35), -(pitch or 0)))
	Turn(turret, y_axis, heading or 0, math.rad(360))
	Turn(head, x_axis, clampedPitch, math.rad(210))
	Spin(ring1, y_axis, math.rad(165), math.rad(110))
	Spin(ring2, y_axis, math.rad(-225), math.rad(140))
	Spin(ring2, x_axis, math.rad(95), math.rad(80))
	Spin(core, y_axis, math.rad(280), math.rad(160))
	WaitForTurn(turret, y_axis)
	Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
	return true
end

function script.StopBuilding()
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
	Turn(head, x_axis, 0, math.rad(110))
	Spin(ring1, y_axis, math.rad(36), math.rad(70))
	Spin(ring2, y_axis, math.rad(-54), math.rad(85))
	Spin(ring2, x_axis, math.rad(24), math.rad(55))
	Spin(core, y_axis, math.rad(72), math.rad(90))
end

function script.QueryNanoPiece()
	return nano
end

function script.Killed(recentDamage, maxHealth)
	Explode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring1, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(ring2, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(turret, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
