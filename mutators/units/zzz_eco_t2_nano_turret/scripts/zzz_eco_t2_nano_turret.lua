local base = piece("base")
local ring = piece("ring")
local turret = piece("turret")
local head = piece("head")
local nano = piece("nano")

local SIG_BUILD = 1

function script.Create()
	Spin(ring, y_axis, math.rad(32), math.rad(25))
end

function script.StartBuilding(heading, pitch)
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	local clampedPitch = math.max(-math.rad(42), math.min(math.rad(42), -(pitch or 0)))
	Turn(turret, y_axis, heading or 0, math.rad(360))
	Turn(head, x_axis, clampedPitch, math.rad(240))
	Spin(ring, y_axis, math.rad(150), math.rad(90))
	WaitForTurn(turret, y_axis)
	Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
	return true
end

function script.StopBuilding()
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
	Turn(head, x_axis, 0, math.rad(140))
	Spin(ring, y_axis, math.rad(32), math.rad(60))
end

function script.QueryNanoPiece()
	return nano
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
