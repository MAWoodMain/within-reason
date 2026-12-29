-- This observer only ships in the isolated td-evolutions verifier overlay.
function gadget:GetInfo()
	return { name = "TD evolution verifier", layer = 200, enabled = true }
end

if not gadgetHandler:IsSyncedCode() then
	function gadget:GameFrame(frame)
		if frame == 1 then Spring.SendCommands("setminspeed 100", "setmaxspeed 100") end
	end
	return
end

local index, start, uid, target, pivot, initialPose, turned = 0
local function param(key) return Spring.GetUnitRulesParam(uid, key) end

local function checkRig(tower, suffix)
	local pieces = Spring.GetUnitPieceMap(uid)
	assert(pieces.base, "missing base")
	if tower.isSensor then
		assert(param("td_detector_radius") == 1365, "detector range")
		return assert(pieces[suffix == "sensor" and "rotor" or "lens"], "missing scanner")
	end
	local weapons = suffix == "twin" and 2 or suffix == "doom" and 3 or 1
	for i = 1, weapons do
		local tail = i == 1 and "" or tostring(i)
		local parent = "base"
		for _, name in ipairs({"yaw", "pitch", "recoil", "muzzle"}) do
			local key = name .. tail
			local piece = assert(pieces[key], "missing " .. key)
			local info = Spring.GetUnitPieceInfo(uid, piece)
			assert(info.parent == parent, "unexpected parent for " .. key .. ": " .. tostring(info.parent))
			parent = key
		end
	end
	return pieces.yaw
end

local function begin(td, tower, frame)
	local x, z = td.GridToWorld(6.5, 7.0)
	local original = assert(td.BuildTower(tower.id, x, z, 1))
	for rank = 1, 10 do assert(td.LevelUpTower(original)) end
	local xp = Spring.GetUnitExperience(original)
	local sx, _, sz = Spring.GetUnitPosition(original)
	local ok, reason, cost, replacement = td.EvolveTower(original)
	assert(ok, reason)
	uid = assert(replacement, "missing replacement")
	assert(not td.towers[original] and td.towers[uid], "tower registry")
	local suffix = tower.id:gsub("^zzz_td_twr_", ""):gsub("^zzz_skyfair_", "")
	local def = UnitDefs[Spring.GetUnitDefID(uid)]
	assert(def.name == "zzz_td_evo_" .. suffix, "wrong evolved UnitDef " .. def.name)
	local ex, _, ez = Spring.GetUnitPosition(uid)
	assert(ex == sx and ez == sz and Spring.GetUnitBuildFacing(uid) == 1, "placement changed")
	assert(param("td_tower_id") == tower.id and param("td_evolved") == 1 and param("td_rank") == 10, "lost tower identity")
	assert(math.abs(xp - Spring.GetUnitExperience(uid)) < 0.001, "lost XP")
	assert(cost == 2 * tower.cost and not td.EvolveTower(uid), "evolution cost or lock")
	pivot = checkRig(tower, suffix)
	initialPose, turned, start = {Spring.GetUnitPieceMatrix(uid, pivot)}, false, frame
	if tower.isSensor then return end

	-- Each turret gets a separate target on the same flat terrace. Keep the
	-- target off-axis and stationary so tracking and real hits are measurable.
	local air = tower.category == "anti_air"
	local defID = air and UnitDefNames.zzz_td_crp_dragon.id or UnitDefNames.zzz_td_crp_tzar.id
	local tx, tz = x + 150, z + 135
	local ty = Spring.GetGroundHeight(tx, tz) + (air and 100 or 0)
	td.spawningTdUnit = true
	target = Spring.CreateUnit(defID, tx, ty, tz, 0, td.creepTeam, false)
	td.spawningTdUnit = false
	assert(target, "target spawn")
	Spring.SetUnitMaxHealth(target, 1000000)
	Spring.SetUnitHealth(target, 1000000)
	Spring.MoveCtrl.Enable(target)
	Spring.MoveCtrl.SetPosition(target, tx, ty, tz)
end

local function step(frame)
	local td = GG.TD
	if not uid then
		index = index + 1
		local tower = td.catalog.towerList[index]
		if not tower then return true end
		begin(td, tower, frame)
		return
	end
	local pose = {Spring.GetUnitPieceMatrix(uid, pivot)}
	for i = 1, #pose do
		if math.abs(pose[i] - initialPose[i]) > 0.01 then turned = true end
	end
	local damage = param("td_damage_dealt")
	assert(frame - start < 600, "timeout, turned=" .. tostring(turned) .. " damage=" .. tostring(damage))
	if frame - start < 35 or not turned or (target and damage <= 0) then return end
	if target then Spring.DestroyUnit(target, false, true) end
	local expected = param("td_sell_refund")
	local sold, refund = td.SellTower(uid)
	assert(sold and refund == expected and not td.towers[uid] and not td.sensorTowers[uid], "sale")
	Spring.Echo("TDV_MODEL " .. td.catalog.towerList[index].id .. " damage=" .. damage .. " refund=" .. refund)
	uid, target = nil, nil
end

local done = false
function gadget:GameFrame(frame)
	if done or frame < 20 then return end
	local ok, result = pcall(step, frame)
	if ok and not result then return end
	done = true
	local tower = GG.TD.catalog.towerList[index]
	Spring.Echo("TDV_EVOLUTIONS " .. (ok and "PASS" or "FAIL " .. (tower and tower.id or "?") .. " " .. tostring(result)))
	Spring.Echo("TDV_ALL_DONE")
	if Spring.Quit then Spring.Quit() end
end
