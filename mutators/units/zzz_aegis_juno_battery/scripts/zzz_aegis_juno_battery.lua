-- Lua Unit Script for `zzz_aegis_juno_battery` ("Aegis-J Counter-Pulse Battery")

local base = piece("base")
local turret = piece("turret")
local rack = piece("rack")
local radar_mast = piece("radar_mast")
local radar_dish = piece("radar_dish")
local beacon = piece("beacon")

local tubes = {
	piece("tube1"),
	piece("tube2"),
	piece("tube3"),
	piece("tube4"),
}

local flares = {
	piece("flare1"),
	piece("flare2"),
	piece("flare3"),
	piece("flare4"),
}

local SIG_RESTORE = 1
local SIG_LAUNCH = 2

local currentTube = 1
local alertUntilFrame = 0

local function RadarAndBeaconLoop()
	Spin(beacon, y_axis, math.rad(55))
	Spin(radar_dish, y_axis, math.rad(68))
	while true do
		local frame = Spring.GetGameFrame()
		local stunned = Spring.GetUnitIsStunned(unitID)
		if stunned then
			StopSpin(radar_dish, y_axis, math.rad(90))
			StopSpin(beacon, y_axis, math.rad(90))
		elseif frame < alertUntilFrame then
			Spin(radar_dish, y_axis, math.rad(215), math.rad(180))
			Spin(beacon, y_axis, math.rad(190), math.rad(160))
		else
			Spin(radar_dish, y_axis, math.rad(68), math.rad(75))
			Spin(beacon, y_axis, math.rad(55), math.rad(75))
		end
		Sleep(250)
	end
end

local function RestoreAfterFire()
	Signal(SIG_RESTORE)
	SetSignalMask(SIG_RESTORE)
	Sleep(4200)
	Turn(rack, x_axis, 0, math.rad(42))
end

local function LaunchSequence(heading, pitch)
	Signal(SIG_LAUNCH)
	SetSignalMask(SIG_LAUNCH)

	alertUntilFrame = Spring.GetGameFrame() + 135

	local tubeIdx = currentTube
	currentTube = (currentTube % #tubes) + 1
	local tubePiece = tubes[tubeIdx]
	local flarePiece = flares[tubeIdx]

	-- Slew turret rapidly toward incoming Juno azimuth and pitch rack skyward
	Turn(turret, y_axis, heading, math.rad(360))
	-- Rack mesh is already built at 38 deg elevation; pitch negative X to elevate further
	local extraPitch = math.max(-math.rad(36), math.min(math.rad(18), -(pitch - math.rad(38))))
	Turn(rack, x_axis, extraPitch, math.rad(240))
	WaitForTurn(turret, y_axis)
	WaitForTurn(rack, x_axis)

	-- Pneumatic recoil on active launch tube (along tilted -Z/+Y axis)
	Move(tubePiece, z_axis, -3.2, 42)
	Move(tubePiece, y_axis, -2.4, 32)
	EmitSfx(flarePiece, 1024)
	Sleep(180)
	Move(tubePiece, z_axis, 0, 7.5)
	Move(tubePiece, y_axis, 0, 6.0)

	StartThread(RestoreAfterFire)
end

-- Exposed to `luarules/gadgets/zzz_aegis_juno_battery_intercept.lua` via Spring.UnitScript.CallAsUnit
function FireJunoInterceptor(heading, pitch)
	StartThread(LaunchSequence, heading or 0, pitch or math.rad(55))
	local idx = ((currentTube - 2) % #flares) + 1
	return flares[idx]
end

function GetNextLaunchFlarePiece()
	return flares[currentTube]
end

function script.Create()
	StartThread(RadarAndBeaconLoop)
end

function script.AimFromWeapon1()
	return turret
end

function script.QueryWeapon1()
	return flares[currentTube]
end

function script.AimWeapon1(heading, pitch)
	-- Interceptions are handled exclusively by zzz_aegis_juno_battery_intercept.lua
	return false
end

function script.FireWeapon1()
end

function script.Killed(recentDamage, maxHealth)
	local flags = SFX.SHATTER + SFX.FALL + SFX.SMOKE + SFX.FIRE
	Explode(turret, flags)
	Explode(rack, flags)
	Explode(radar_dish, flags)
	Explode(beacon, SFX.SHATTER + SFX.EXPLODE_ON_HIT)
	for i = 1, #tubes do
		Explode(tubes[i], SFX.FALL + SFX.SMOKE)
	end
	return 0
end
