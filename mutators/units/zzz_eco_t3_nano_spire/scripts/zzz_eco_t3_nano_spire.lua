local base = piece("base")
local turret = piece("turret")
local ring = piece("ring")
local head = piece("head")
local nano = piece("nano")

local SIG_BUILD = 1

function script.Create()
	Spin(ring, y_axis, math.rad(-48), math.rad(30))
end

function script.StartBuilding(heading, pitch)
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	local clampedPitch = math.max(-math.rad(38), math.min(math.rad(38), -(pitch or 0)))
	Turn(turret, y_axis, heading or 0, math.rad(360))
	Turn(head, x_axis, clampedPitch, math.rad(220))
	Spin(ring, y_axis, math.rad(-210), math.rad(120))
	WaitForTurn(turret, y_axis)
	Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
	return true
end

function script.StopBuilding()
	Signal(SIG_BUILD)
	SetSignalMask(SIG_BUILD)
	Spring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
	Turn(head, x_axis, 0, math.rad(120))
	Spin(ring, y_axis, math.rad(-48), math.rad(75))
end

function script.QueryNanoPiece()
	return nano
end

function script.Killed(recentDamage, maxHealth)
	Explode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(ring, SFX.EXPLODE + SFX.NO_HEATCLOUD)
	Explode(turret, SFX.SHATTER + SFX.NO_HEATCLOUD)
	Explode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
	return 0
end
