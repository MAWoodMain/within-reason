-- Test-only observer mounted over the TD archive by verify-td.mjs.
function gadget:GetInfo()
	return { name = "TD Versus verifier", layer = 200, enabled = true }
end

if not gadgetHandler:IsSyncedCode() then
	function gadget:GameFrame(frame)
		if frame == 1 then Spring.SendCommands("setminspeed 100", "setmaxspeed 100") end
	end
	return
end

local count = tonumber(Spring.GetModOptions().td_creep_team)
local rules = Spring.GetGameRulesParam
local seen, spawns, raids = {}, {}, 0
local done = false
local loadTest = Spring.GetModOptions().td_verify_load == "1"
local function finish(msg)
	done = true
	Spring.Echo("TDV_VERSUS " .. msg)
	Spring.Echo("TDV_ALL_DONE")
end

local vehicles = { "gremlin", "blitz", "stout", "bull", "tzar" }
local level = {}
local function setup(td)
	if count == 3 then
		local checkBuilder = VFS.Include("luarules/configs/verify-td-builder.lua")
		checkBuilder("coop")
		checkBuilder("versus")
	end
	assert(not td.launchError, td.launchError)
	assert(#td.lanes == count and #td.arena.lanes == count, "participant mapping")
	assert(td.arena.width <= Game.mapSizeX and td.arena.height <= Game.mapSizeZ, "map size")
	assert(not td.PlayerLane(0), "spectator authorization")
	assert(not td.SendWaveNow() and not td.SetPrepMode("manual"), "manual prep")
	local arena = td.arena
	assert(rules("td_arena_grid") == arena.gridString, "truncated grid")
	assert(rules("td_arena_lanes_json"):sub(-2) == "}}", "truncated routes")
	local occupied = 0
	for row = 1, arena.rows do
		for col = 1, arena.cols do
			local lane = td.LaneAt(td.GridToWorld(col-0.5, row-0.5))
			if lane then occupied = occupied + 1 end
			assert((lane ~= nil) == (arena.codes[row][col] ~= "."), "unowned tile")
		end
	end
	assert(occupied == count * 140, "unexpected arena area")
	for i, lane in ipairs(td.lanes) do
		spawns[i] = {}
		assert(td.PlayerLane(10 + i) == i and lane.metal == 2000, "lane ownership")
		local path = td.arena.lanes[i]
		local prefix = "td_lane_" .. i .. "_"
		local left = (rules(prefix .. "min_x") - arena.originX) / arena.tileSize
		local top = (rules(prefix .. "min_z") - arena.originZ) / arena.tileSize
		local x2, z2 = td.GridToWorld(left + 14, top + 10)
		assert(rules(prefix .. "max_x") == x2 and rules(prefix .. "max_z") == z2, "lane bounds")
		local pads = 0
		for row = 1, 10 do
			for col = 1, 14 do
				local pad = td.arena.codes[top + row][left + col] == "P"
				if row == 1 or row == 10 then
					assert(pad == (col >= 3 and col <= 12), "perimeter terrace width")
				end
				if pad then
					pads = pads + 1
					local x, z = td.GridToWorld(left + col - 0.5, top + row - 0.5)
					assert(td.ValidateBuildPos("zzz_td_twr_llt", x, z, 0, i), "unusable pad")
					assert(not td.ValidateBuildPos("zzz_td_twr_llt", x, z, 0, i % count + 1), "foreign pad")
				end
			end
		end
		assert(pads == 40, "expected 40 buildable tiles per lane")
		local length = 0
		for j, point in ipairs(path.waypoints) do
			assert(td.LaneAt(point.x, point.z) == i, "path outside lane")
			local prev = path.waypoints[j - 1]
			if prev then length = length + math.abs(point.gx-prev.gx) + math.abs(point.gz-prev.gz) end
		end
		assert(length == 37, "unequal path")
	end
	local x, z = td.GridToWorld(4.5, 3.5)
	local tower = "zzz_td_twr_llt"
	assert(not td.BuildTower(tower, x, z, 0, 2), "foreign build")
	assert(not td.CastAbility("emp", x, z, 2), "foreign ability")
	local uid = assert(td.BuildTower(tower, x, z, 0, 1))
	assert(Spring.GetUnitTeam(uid) == 0 and td.lanes[1].metal < 2000, "build debit")
	assert(not td.SellTower(uid, 2) and not td.LevelUpTower(uid, 2), "foreign tower")
	assert(td.lanes[2].metal == 2000, "foreign debit")
	if count == 2 then
		for rank = 1, 10 do assert(td.LevelUpTower(uid, 1), "owner rank") end
		local balance = td.lanes[1].metal
		assert(not td.EvolveTower(uid, 2), "foreign evolution")
		local ok, _, _, evolved = td.EvolveTower(uid, 1)
		assert(ok and evolved and td.lanes[1].units[evolved] and not td.lanes[1].units[uid], "owner evolution")
		assert(Spring.GetUnitRulesParam(evolved, "td_lane") == 1 and Spring.GetUnitTeam(evolved) == 0, "lane transfer")
		assert(not td.SellTower(evolved, 2), "foreign evolved sale")
		uid = evolved
		assert(td.lanes[1].metal == balance - 170 and td.lanes[2].metal == 2000, "evolution debit")
		-- Exercise vehicle poses alongside the opening bots in both lanes.
		local schedule = td.ScheduleOrders
		td.ScheduleOrders = function(state, queue, plan, frame)
			schedule(state, queue, plan, frame)
			for i, name in ipairs(vehicles) do
				local def = assert(td.catalog.creepsByDef["zzz_td_crp_" .. name])
				for lane = 1, count do
					queue[#queue + 1] = { frame = frame + 16 * i, laneId = lane,
						defName = def.id, creepDef = def, hp = def.baseHp }
				end
			end
		end
		assert(td.SellTower(uid, 1), "owner sell")
		assert(not td.SendSabotage(1, 2, "raid"), "default-off sabotage")
	elseif count == 3 then
		assert(Spring.GetUnitRulesParam(uid, "td_evolve_cost") == 0, "disabled evolution price")
		assert(not Spring.GetGameRulesParam("td_catalog_json"):find("evolutionName"), "disabled evolution preview")
		assert(td.SendSabotage(2, 3, "raid"), "refund setup")
		td.SetLives(td.lanes[3], 0)
	else
		local before = td.lanes[1].metal
		assert(not td.SendSabotage(1, 1, "raid") and not td.SendSabotage(1, count, "unknown"), "invalid order")
		assert(td.SendSabotage(1, count, "raid") and not td.SendSabotage(1, 3, "raid"), "sender cap")
		assert(td.SendSabotage(2, count, "raid") and not td.SendSabotage(3, count, "raid"), "receiver cap")
		assert(td.lanes[1].metal == before - 60 and td.lanes[2].metal == 1940 and
			td.lanes[3].metal == 2000 and td.lanes[count].metal == 2000, "sabotage spending")
		for col = 5, 10 do
			local bx, bz = td.GridToWorld(col + 0.5, 3.5)
			assert(td.BuildTower(tower, bx, bz, 0, 1), "defender setup")
		end
	end
end

-- Sample model-space transforms on the opening straight, independent of
-- the unit's world position and heading.
local walker, pose, animated
local function checkWalk(uid, frame)
	if animated or (walker and walker ~= uid) then return end
	if not walker then
		walker = uid
		pose = {}
	end
	if frame % 3 ~= 0 then return end
	for index, name in ipairs(Spring.GetUnitPieceList(uid)) do
		name = name:lower()
		if name:find("leg") or name:find("thigh") or name:find("foot") or name:find("shin") then
			local matrix = table.concat({Spring.GetUnitPieceMatrix(uid, index)}, ",")
			if pose[index] and pose[index] ~= matrix then animated = true end
			pose[index] = matrix
		end
	end
end

-- Keep everyone alive and count the entire wave, even when the shared creep
-- team is under pressure. Missing spawns would make later lanes easier.
local peak, scheduled = 0, nil
local function checkLoad(frame)
	local td = GG.TD
	if frame == 10 then
		assert(#td.lanes == count)
		for id, path in ipairs(td.arena.lanes) do
			for col = 1, 10 do
				local x, z = td.GridToWorld(path.bounds.left + col + 0.5, path.bounds.top + 3.5)
				assert(td.BuildTower("zzz_td_twr_llt", x, z, 0, id), "load tower")
			end
		end
	end
	if frame % 300 == 0 then
		Spring.Echo("TDV_LOAD frame=" .. frame .. " peak=" .. peak .. " cap=" .. Spring.GetTeamMaxUnits(td.creepTeam))
	end
	if td.GetState() == "WAVE_ACTIVE" then
		assert(rules("td_wave") == 46, "expected wave 46")
		scheduled = scheduled or rules("td_lane_1_enemies")
		peak = math.max(peak, Spring.GetTeamUnitCount(td.creepTeam))
		for _, lane in ipairs(td.lanes) do
			assert(lane.remaining + lane.leaks + lane.kills >= scheduled,
				"missing spawn at frame " .. frame .. " in lane " .. lane.id .. ", peak=" .. peak)
		end
	elseif scheduled and td.GetState() == "PREP" then
		assert(scheduled > 100 and peak > 0, "expected dense wave")
		for _, lane in ipairs(td.lanes) do
			assert(lane.wavesSurvived == 46 and lane.leaks + lane.kills >= scheduled,
				"lane " .. lane.id .. " resolved " .. (lane.leaks + lane.kills) .. "/" .. scheduled)
		end
		finish("PASS players=" .. count .. " wave=46 scheduled=" .. scheduled * count .. " peak=" .. peak .. " frame=" .. frame)
	elseif frame > 6000 then
		error("late wave stalled")
	end
end

local paidMetal, prepFrame, expectedMetal
local pushed, startZ, pushFrame
local function check(frame)
	local td = GG.TD
	if frame == 10 then
		setup(td)
		assert(rules("td_prep_remaining_frames") == 591, "20 second opening")
	end
	if frame < 11 then return end
	if count == 3 and frame == 15 then
		assert(td.lanes[2].metal == 2000 and not td.PlayerLane(13), "refund or elimination")
		assert(not td.SendSabotage(2, 3, "raid"), "eliminated target")
	end
	if rules("td_state") == "WAVE_ACTIVE" and rules("td_wave") == 1 and #spawns[1] == 0 and count >= 4 then
		assert(rules("td_lane_" .. count .. "_enemies") == rules("td_lane_1_enemies") + 6, "queued raid count")
	end
	if count == 3 and rules("td_wave") == 1 then
		local first, second = td.lanes[1], td.lanes[2]
		if first.wavesSurvived == 1 then
			if not paidMetal then
				assert(td.GetState() == "WAVE_ACTIVE" and second.activeCreeps > 0, "expected independent clear")
				assert(rules("td_lane_1_enemies") == 0 and rules("td_lane_2_enemies") > 0, "lane counts")
				assert(first.metal == expectedMetal + 68, "missing wave bonus")
				paidMetal = first.metal
			end
			assert(first.metal == paidMetal, "duplicate clear reward")
			if td.GetState() == "PREP" and not prepFrame then
				prepFrame = frame
				assert(rules("td_prep_remaining_frames") == 240, "8 second intermission")
				assert(second.wavesSurvived == 1 and td.lanes[3].wavesSurvived == 0, "survivor rewards")
			end
		end
		local target = paidMetal and second or first
		for uid, meta in pairs(td.creeps) do
			if meta.laneId == target.id then
				expectedMetal = target.metal + meta.bounty
				Spring.DestroyUnit(uid, false, true)
				break
			end
		end
		return
	end
	if count == 3 and rules("td_wave") == 2 then
		assert(prepFrame and frame >= prepFrame + 240, "short prep")
	end
	if count == 3 and pushed then
		if frame == pushFrame + 5 then
			local _, _, z = Spring.GetUnitPosition(pushed)
			assert(z - startZ > 5, "knockback was overwritten")
			td.SetLives(td.lanes[2], 0)
		elseif frame == pushFrame + 35 then
			td.SetLives(td.lanes[1], 0)
		end
	end
	for uid, meta in pairs(td.creeps) do
		if count == 3 and not pushed and meta.laneId == 1 and frame > 160 then
			local _, _, z = Spring.GetUnitPosition(uid)
			pushed, startZ, pushFrame = uid, z, frame
			Spring.AddUnitImpulse(uid, 0, 2, 6)
		end
		if count == 2 and meta.wpIndex == 2 then checkWalk(uid, frame) end
		if count == 2 and meta.wpIndex >= 3 and frame % 5 == 0 then
			local base = Spring.GetUnitPieceMap(uid).base
			if base and Spring.GetCOBScriptID(uid, "TiltBank") then
				local matrix = {Spring.GetUnitPieceMatrix(uid, base)}
				assert(matrix[6] > 0.90, meta.defName .. " tilted " .. tostring(matrix[6]))
				level[meta.defName] = true
			end
		end
		if not seen[uid] then
			seen[uid] = true
			local id = meta.laneId
			local sender = Spring.GetUnitRulesParam(uid, "td_sabotage_sender") or 0
			if sender > 0 then
				assert(id == count and meta.bounty == 0, "raid lane or bounty")
				raids = raids + 1
			else
				local _, maxHp = Spring.GetUnitHealth(uid)
				local lane = spawns[id]
				lane[#lane + 1] = table.concat({frame, meta.defName, maxHp, meta.baseSpeed, meta.bounty}, ":")
			end
		end
	end
	if td.gameOver then
		if count ~= 3 then
			assert(#spawns[1] > 1, "empty schedule")
			for i = 2, count do
				assert(table.concat(spawns[i], ",") == table.concat(spawns[1], ","), "spawn mismatch " .. i)
			end
		end
		if count == 2 then
			for _, name in ipairs(vehicles) do
				assert(level["zzz_td_crp_" .. name], "missing chassis check " .. name)
			end
			assert(animated, "opening creep did not walk: " .. tostring(next(pose or {})))
		end
		if count <= 3 then
			assert(rules("td_state") == "DRAW" and rules("td_winner_lane") == 0, "expected draw")
			local first, second = td.lanes[1], td.lanes[2]
			assert(first.placement == 1 and second.placement == 1, "shared first place")
			local gap = math.abs(first.eliminatedFrame - second.eliminatedFrame)
			assert(gap <= 30 and (count == 2 or gap == 30), "unexpected finish gap " .. gap)
		else
			assert(rules("td_state") == "VICTORY" and rules("td_winner_lane") == 1, "winner")
			assert(raids == 6 and td.lanes[count].sabotageLeaks > 0, "raid leaks")
			assert(td.lanes[1].kills > 0 and td.lanes[2].kills == 0, "kill credit")
		end
		finish("PASS players=" .. count .. " spawns=" .. #spawns[1] .. " raids=" .. raids .. " frame=" .. frame)
	elseif frame > 6000 then
		error("match stalled in " .. tostring(rules("td_state")))
	end
end

function gadget:GameFrame(frame)
	if done then return end
	local ok, err = pcall(loadTest and checkLoad or check, frame)
	if not ok then finish("FAIL " .. tostring(err)) end
end
