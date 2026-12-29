-- Classic evolutions deploy with all weapons raised. Each independent mount
-- has its own aim and recoil signals so the stacked turrets can track freely.
local parts = Spring.GetUnitPieceMap(unitID)
local tower = UnitDefs[unitDefID].name:match("([^_]+)$")
local idle = ({
	flak = -0.52, cir = -0.36, mercury = -0.64,
	guard = -0.31, pun = -0.24, anni = -0.12,
})[tower] or 0
local kick = ({
	guard = 4.5, pun = 5, pb = 3.5, flak = 2.5, anni = 2.5,
})[tower] or 1.2

local mounts = {}
for i = 1, 3 do
	local suffix = i == 1 and "" or tostring(i)
	if not parts["yaw" .. suffix] then break end
	mounts[i] = {
		yaw = parts["yaw" .. suffix],
		pitch = parts["pitch" .. suffix],
		recoil = parts["recoil" .. suffix],
		muzzle = parts["muzzle" .. suffix],
		aimSignal = 4 ^ (i - 1),
		kickSignal = 2 * 4 ^ (i - 1),
	}
end

-- Multiple barrels on a single mount fire in sequence. Twin Guard and
-- Bulwark instead have one dedicated mount and muzzle per weapon.
local ports = { parts.muzzle }
if #mounts == 1 then
	while parts["muzzle" .. (#ports + 1)] do
		ports[#ports + 1] = parts["muzzle" .. (#ports + 1)]
	end
end
local port = 1

function script.Create()
	for _, mount in ipairs(mounts) do
		Turn(mount.pitch, x_axis, idle)
	end
	if parts.rotor then Spin(parts.rotor, y_axis, 1.4, 2) end
end

local function restore(mount)
	SetSignalMask(mount.aimSignal)
	Sleep(2100)
	Turn(mount.pitch, x_axis, idle, 1.8)
end

local function recoil(mount)
	Signal(mount.kickSignal)
	SetSignalMask(mount.kickSignal)
	Move(mount.recoil, z_axis, -kick, kick * 15)
	Sleep(70)
	Move(mount.recoil, z_axis, 0, kick * 5)
end

-- BAR's stock plasma guns use COB to multiplex low and high trajectories.
-- Slot 3 only tests clearance. Both live slots use the same barrel and
-- neither may fire during the other's XP-adjusted reload.
local artillery = tower == "guard" or tower == "pun"
local function trajectory()
	local kind, _, target = Spring.GetUnitWeaponTarget(unitID, 1)
	if kind == 1 and Spring.GetUnitWeaponHaveFreeLineOfFire(unitID, 3, target) then
		return 1
	end
	return 2
end

if artillery then
	function script.BlockShot(num)
		return num ~= trajectory()
			or Spring.GetUnitWeaponState(unitID, 3 - num, "reloadFrame") > Spring.GetGameFrame()
	end
end

function script.AimFromWeapon(num)
	return (mounts[num] or mounts[1]).pitch
end

function script.QueryWeapon(num)
	if artillery and num == 3 then return parts.pitch end
	if #mounts == 1 then return ports[port] end
	return mounts[num].muzzle
end

function script.AimWeapon(num, heading, elevation)
	if artillery and num ~= trajectory() then return false end
	local mount = mounts[num] or mounts[1]
	Signal(mount.aimSignal)
	SetSignalMask(mount.aimSignal)
	Turn(mount.yaw, y_axis, heading, 6.4)
	Turn(mount.pitch, x_axis, -elevation, 5.2)
	WaitForTurn(mount.yaw, y_axis)
	WaitForTurn(mount.pitch, x_axis)
	StartThread(restore, mount)
	return true
end

function script.Shot(num)
	StartThread(recoil, mounts[num] or mounts[1])
	if #ports > 1 then port = port % #ports + 1 end
end

function script.Killed()
	return 0
end
