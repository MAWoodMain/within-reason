function gadget:GetInfo()
	return { name = "TD strategy observer", layer = 200, enabled = true }
end
if not gadgetHandler:IsSyncedCode() then
	function gadget:GameFrame(frame)
		if frame == 1 then Spring.SendCommands("setmaxspeed 200", "setminspeed 200") end
	end
	return
end

local function execute(td, msg)
	local cmd, arg, x, z, facing = msg:match("^td_([%w_]+):?([%w_]*):?([%d.]*):?([%d.]*):?(%d*)$")
	if cmd == "build" then return td.BuildTower(arg, tonumber(x), tonumber(z), tonumber(facing)) end
	if cmd == "ability" then return td.CastAbility(arg, tonumber(x), tonumber(z)) end
	if cmd == "prep_mode" then return td.SetPrepMode(arg) end
	if cmd == "send_now" then return td.SendWaveNow() end
	-- Unit IDs can differ between archives. Never assume an old ID is the same tower.
	return false, "unmapped_id"
end

local rules = Spring.GetGameRulesParam
local wave, start, nextOrder, failed, done = 0, 0, 1, 0, false
local stats, shots = {}, {}
local born, kills, elapsed = {}, {}, {}
local function stat(id)
	if not stats[id] then stats[id] = { damage=0, raw=0, hits=0, shots=0, count=0, ranked=0, rank=0, spent=0, landed=0, flight=0, distance=0, tracked=0, samples=0, inRange=0, finished=0 } end
	return stats[id]
end
function GG.TrialHit(id, effective, raw, pid)
	local s = stat(id)
	s.damage, s.raw, s.hits = s.damage + effective, s.raw + raw, s.hits + 1
	if shots[pid] and not shots[pid].hit then
		s.landed = s.landed + 1
		shots[pid].hit = true
	end
end
function gadget:ProjectileCreated(pid, owner)
	local t = GG.TD.towers[owner]
	if not t then return end
	local s = stat(t.defName)
	s.shots = s.shots + 1
	local kind, target = Spring.GetProjectileTarget(pid)
	shots[pid] = { frame=Spring.GetGameFrame(), id=t.defName, target=kind == 117 and target or nil }
end
function gadget:ProjectileDestroyed(pid)
	local shot = shots[pid]
	if not shot then return end
	shots[pid] = nil
	local s = stat(shot.id)
	s.finished = s.finished + 1
	s.flight = s.flight + Spring.GetGameFrame() - shot.frame
	if shot.target and GG.TD.creeps[shot.target] then
		local x, _, z = Spring.GetProjectilePosition(pid)
		local u, _, v = Spring.GetUnitPosition(shot.target)
		if x and u then
			s.distance = s.distance + math.sqrt((x-u)^2 + (z-v)^2)
			s.tracked = s.tracked + 1
		end
	end
end
local function checkBaseline(td)
	local opts = Spring.GetModOptions()
	if opts.td_creep_pack ~= "builtin" or opts.td_difficulty ~= "normal" then return end
	local function check(w, count, hp)
		local plan, n = td.GetWavePlan(w), 0
		for _,e in ipairs(plan.entries) do n = n + e.count end
		assert(n == count and plan.totalHp == hp, "unexpected Recoil baseline at wave " .. w)
	end
	check(30,48,16687110)
	if variant == "base" then
		check(38,71,66017476)
		check(40,75,131236944)
	elseif variant == "current" and opts.td_wave_preset == "endless" then
		check(38,76,53108156)
		check(40,80,96473040)
	end
end
local function watch(td)
	-- Store snapped pad coordinates as grid units for post-run diagrams.
	local build, sell = td.BuildTower, td.SellTower
	td.BuildTower = function(...)
		local uid, reason = build(...)
		if uid then
			local t, a = td.towers[uid], td.arena
			Spring.Echo(string.format("TRIAL_BUILD w=%d uid=%d id=%s x=%.3f z=%.3f",
				wave,uid,t.defName,(t.x-a.originX)/a.tileSize,(t.z-a.originZ)/a.tileSize))
		end
		return uid, reason
	end
	td.SellTower = function(uid,...)
		local ok, refund = sell(uid,...)
		if ok then Spring.Echo(string.format("TRIAL_SELL w=%d uid=%d refund=%d",wave,uid,refund)) end
		return ok, refund
	end
	-- Air kills may lack an engine attacker. Use TD's credited kill event.
	local record = td.RecordCreepKill
	td.RecordCreepKill = function(attacker, creep)
		local uid = creep.unitID
		if born[uid] then
			local id = creep.defName
			kills[id] = (kills[id] or 0) + 1
			elapsed[id] = (elapsed[id] or 0) + Spring.GetGameFrame() - born[uid]
			born[uid] = nil
		end
		return record(attacker, creep)
	end
	for _, tower in ipairs(td.catalog.towerList) do
		local def = UnitDefNames[tower.id]
		for _, weapon in ipairs(def and def.weapons or {}) do
			if gadgetHandler.RegisterProjectile then gadgetHandler:RegisterProjectile(weapon.weaponDef)
			else Script.SetWatchProjectile(weapon.weaponDef, true) end
		end
	end
end
-- Sample in-range opportunities once a second, separately from hits.
function gadget:UnitCreated(uid, def)
	local id = UnitDefs[def].name
	if id == "zzz_skyfair_manta" or id == "zzz_td_crp_tzar" or id == "zzz_td_crp_juggernaut" then
		born[uid] = Spring.GetGameFrame()
	end
end
function gadget:UnitDestroyed(uid)
	born[uid] = nil
end
local function sampleCoverage(td)
	local targets = {}
	for uid, creep in pairs(td.creeps) do
		local x, _, z = Spring.GetUnitPosition(uid)
		if x then targets[#targets+1] = {x=x,z=z,air=creep.isAir} end
	end
	for uid,t in pairs(td.towers) do
		if t.defName:find("zzz_skyfair_") and not t.isSensor then
			local s = stat(t.defName)
			s.samples = s.samples + 1
			local air = t.defName == "zzz_skyfair_kitereel" or t.defName == "zzz_skyfair_skylance"
			local range = UnitDefs[t.defID].maxWeaponRange or 0
			for _,pos in ipairs(targets) do
				if air == pos.air and (pos.x-t.x)^2 + (pos.z-t.z)^2 <= range^2 then
					s.inRange = s.inRange + 1
					break
				end
			end
		end
	end
end

-- Fixed casts at the first bend or cooldown-aware casts in overlapping fire.
local function defend(td,frame)
	if wave <= 30 or policy == "none" then return end
	local x,z
	if policy == "fixed" then
		local dt = frame-start
		if dt < 1800 or (dt-1800)%1800 ~= 0 then return end
		x,z = td.GridToWorld(23,4)
	else
		if frame < rules("td_emp_ready_frame") and frame < rules("td_juno_ready_frame") then return end
		local best, coverage = nil, 1
		for uid,c in pairs(td.creeps) do
			if c.isBoss then
				local bx, _, bz = Spring.GetUnitPosition(uid)
				local n = 0
				for _,t in pairs(td.towers) do
					if bx and not t.isSensor and t.defName ~= "zzz_td_twr_flak" and t.defName ~= "zzz_td_twr_mercury" then
						local r = UnitDefs[t.defID].maxWeaponRange or 0
						if (bx-t.x)^2 + (bz-t.z)^2 <= r*r then n = n+1 end
					end
				end
				if n > coverage or (n == coverage and best and uid < best) then
					best, coverage, x, z = uid, n, bx, bz
				end
			end
		end
		if not best then return end
	end
	for _,cast in ipairs({"emp","juno"}) do
		if frame >= rules("td_"..cast.."_ready_frame") then td.CastAbility(cast,x,z) end
	end
end

local function report(td, frame, state)
	for id,n in pairs(kills) do
		Spring.Echo(string.format("TRIAL_KILLS w=%d id=%s killed=%d meanSeconds=%.2f",wave,id,n,elapsed[id]/n/30))
	end
	kills, elapsed = {}, {}
	local leaks, composition = {}, {}
	for name, n in pairs(td.lastTrialWave.leakedByDef or {}) do leaks[#leaks+1] = name .. ":" .. n end
	for _, e in ipairs(td.GetWavePlan(wave).entries) do composition[#composition+1] = e.defName .. ":" .. e.count end
	for _, t in pairs(td.towers) do
		local s = stat(t.defName)
		if t.rank > 0 then s.ranked = s.ranked + 1 end
		s.count, s.rank, s.spent = s.count+1, math.max(s.rank, t.rank), s.spent+t.investedMetal
	end
	for name, s in pairs(stats) do
		Spring.Echo(string.format("TRIAL_TOWER w=%d id=%s n=%d rank=%d invested=%d damage=%.0f raw=%.0f hits=%d shots=%d landed=%d flight=%.1f miss=%.1f tracked=%d inRange=%d samples=%d ranked=%d",
			wave,name,s.count,s.rank,s.spent,s.damage,s.raw,s.hits,s.shots,s.landed,s.flight/math.max(1,s.finished),s.distance/math.max(1,s.tracked),s.tracked,s.inRange,s.samples,s.ranked))
	end
	stats = {}
	local a = td.GetAbilityTelemetryCounts()
	Spring.Echo(string.format("TRIAL_WAVE w=%d state=%s lives=%d seconds=%.1f hp=%d count=%d metal=%d earned=%d netSpend=%d failed=%d emp=%d juno=%d leaks=%s units=%s",
		wave,state,rules("td_lives"),(frame-start)/30,td.lastTrialWave.totalHp,td.lastTrialWave.count,
		Spring.GetTeamResources(0,"metal"),td.GetTotalMetalEarned(),td.GetTotalMetalEarned()-Spring.GetTeamResources(0,"metal"),failed,a.empCasts,a.junoCasts,table.concat(leaks,","),table.concat(composition,",")))
end
-- Synthetic spending policies. Common opening and air/detection budget.
local rosters = {
	entrance = {"doom","pb","anni","pb","doom","anni","pb"},
	central = {"anni","pb","anni","pb","anni","doom","pb"},
	heavy = {"pb","vipe","pb","pb","vipe","pb","anni"},
	mixed = {"anni","pb","doom","vipe","pb","anni","pb","vipe"},
}
rosters.late = rosters.entrance
rosters.spread = rosters.central
rosters.sale = rosters.mixed
local cursor, bought, claws = {}, 0, {}
local function place(td, id, zone)
	local def = "zzz_td_twr_" .. id
	if Spring.GetTeamResources(0,"metal") < td.catalog.towersByDef[def].cost then return false end
	local capacity = ({centre=48,front=54,rear=54,claw=8,support=51,flak=48,sam=17,field=315+28*20*4})[zone]
	for j = cursor[zone] or 0, capacity-1 do
		local x, z = 5.5 + (j * 11 % 35) / 2, 5.5 + (j % 3) * 4 + math.floor(j/105) / 2
		if zone == "centre" then x,z = 6 + (j % 16)/2, 9.3 + math.floor(j/16)*0.5 end
		if zone == "front" then x,z = 3 + (j % 18)/2, 5.3 + math.floor(j/18)*0.5 end
		if zone == "rear" then x,z = 6 + (j % 18)/2, 13.3 + math.floor(j/18)*0.5 end
		if zone == "claw" then x,z = 4 + (j % 8)*0.5, 5.6 end
		if zone == "support" then x,z = 6 + (j * 5 % 17), 6.7 + (j % 3)*4 end
		if zone == "flak" then x,z = 6 + (j*7 % 16), 6.2 + (j%3)*4 end
		if zone == "sam" then x,z = 6 + (j*3 % 17), 9.3 end
		-- Fall back to a full half-tile scan once the patterned pads fill.
		if zone == "field" and j >= 315 then
			x,z = ((j-315)%56)*0.5, math.floor((j-315)/56)*0.5
		end
		if strategy:sub(-1) == "2" and zone == "field" then x = 28 - x end
		local wx,wz = td.GridToWorld(x,z)
		if td.ValidateBuildPos(def,wx,wz,0) then
			local uid, reason = td.BuildTower(def,wx,wz,0)
			assert(uid, reason)
			cursor[zone] = j+1
			if id == "claw" then claws[#claws+1] = uid end
			return true
		end
	end
	if zone ~= "field" then return place(td,id,"field") end
	return false -- Full board. Leave the metal in the bank.
end

local name = strategy:gsub("2$","")
local function construct(td)
	local budget = td.GetTotalMetalEarned()
	local function fill(id, zone, n)
		local k = 0
		for _,t in pairs(td.towers) do if t.defName == "zzz_td_twr_" .. id then k = k+1 end end
		for _ = k+1,n do if not place(td,id,zone) then return false end end
		return true
	end
	if wave < 25 and not fill("claw","claw",4) then return end
	if wave >= 4 and not fill("sensor","support",math.min(10,1+math.floor(budget/4000))) then return end
	if wave >= 5 and not fill("flak","flak",math.min(12,1+math.floor(budget/6000))) then return end
	if wave >= 14 and not fill("mercury","sam",math.min(12,math.floor(budget/9000))) then return end
	if name == "sale" and wave == 25 then
		for _,uid in ipairs(claws) do assert(td.SellTower(uid)) end
	end
	local roster = assert(rosters[name], "unknown roster")
	while true do
		local id = bought == 0 and "anni" or roster[(bought-1)%#roster+1]
		local zone = "field"
		if id == "anni" and (name == "central" or bought == 0) then zone = "centre" end
		if id == "doom" and name == "entrance" then zone = "front" end
		if id == "doom" and name == "late" then zone = "rear" end
		if not place(td,id,zone) then break end
		bought = bought+1
	end
end

-- Whaletail Pier. Hold the opening, detection and AA sites constant.
-- Alternate between mortar batteries on the first hook and the centre.
local function skyBuild(td)
	local prefix = "zzz_skyfair_"
	local budget = td.GetTotalMetalEarned()
	local owned = {}
	for _, t in pairs(td.towers) do owned[t.defName] = (owned[t.defName] or 0) + 1 end
	local function fill(id, target, anchors)
		local def = prefix .. id
		for i = (owned[def] or 0)+1, target do
			if Spring.GetTeamResources(0,"metal") < td.catalog.towersByDef[def].cost then return false end
			local origin = anchors[(i-1)%#anchors+1]
			local placed = false
			for k = 0, 224 do
				local gx = origin[1] + ((k%5)-2)*0.4
				local gz = origin[2] + (math.floor(k/5)%2 == 0 and 1 or -1)*math.floor((k+5)/10)*0.4
				local x,z = td.GridToWorld(gx,gz)
				if td.ValidateBuildPos(def,x,z,0) then
					assert(td.BuildTower(def,x,z,0))
					placed = true
					break
				end
			end
			assert(placed, "no room for " .. def)
		end
		return true
	end
	if not fill("springneedle", 4, {{6,14}}) then return end
	if not fill("confettimortar", 1, {{6,12}}) then return end
	if not fill("lanternhouse", math.min(4,1+math.floor(budget/5000)), {{6,13},{14,11},{22,13},{14,6}}) then return end
	local airPads = {{14,8},{6,8},{22,8},{14,13},{6,13},{22,13}}
	-- Swap three 260-metal Reels for each 780-metal Lance after the opening.
	local reels = math.floor(budget/1000)
	if variant == "paired" or variant == "lance" then
		local groups = math.max(0, math.floor((reels-6)/3))
		if not fill("kitereel", math.min(6,reels), airPads) then return end
		if variant == "lance" then
			if not fill("skylance", groups, airPads) then return end
		elseif reels >= 6 and not fill("kitereel", 6 + groups*3, airPads) then return end
	elseif not fill("kitereel", reels, airPads) then return end
	if not fill("spoolspinner", math.min(8,1+math.floor(budget/6000)), {{6,14},{14,10}}) then return end
	local batteries = strategy == "sky2" and {{14,12},{14,7}} or {{6,12},{6,7}}
	if not fill("confettimortar", 1+math.floor(budget/4000), batteries) then return end
	-- Compare a 4,500 metal block of nine Presses or 25 Spinners.
	if budget >= 30000 and (variant == "spinner" or variant == "reach") then
		if not fill("spoolspinner", 33, {{6,14},{14,10},{22,14}}) then return end
	end
	fill("rivetpress", 250, {{6,13},{14,9},{22,12},{6,7},{14,13},{22,7}})
end

local prepared = -1
local function tick(frame)
	local td = GG.TD
	if frame == 5 then checkBaseline(td) watch(td) end
	local state = rules("td_state")
	if state == "WAVE_ACTIVE" and wave ~= rules("td_wave") then
		wave, start = rules("td_wave"), frame
	elseif start > 0 and state ~= "WAVE_ACTIVE" then
		report(td,frame,state)
		start = 0
		if wave >= limit or state ~= "PREP" then
			done = true
			Spring.Echo("TRIAL_DONE " .. state)
			Spring.Echo("TDV_ALL_DONE")
			return
		end
	end
	if state == "WAVE_ACTIVE" and (frame-start)%30 == 0 then
		if name == "sky" then sampleCoverage(td) end
		if #orders == 0 then defend(td,frame) end
	end
	if #orders == 0 and state == "PREP" and wave ~= prepared then
		if name == "sky" then skyBuild(td) else construct(td) end
		prepared = wave
	end
	while orders[nextOrder] and orders[nextOrder][1] <= frame do
		local ok, reason = execute(td, orders[nextOrder][2])
		if not ok then
			failed = failed + 1
			Spring.Echo("TRIAL_FAILED order=" .. nextOrder .. " reason=" .. tostring(reason))
		end
		nextOrder = nextOrder + 1
	end
end
function gadget:GameFrame(frame)
	if done or frame < 5 then return end
	local ok, err = pcall(tick, frame)
	if not ok then
		done = true
		Spring.Echo("TRIAL_ERROR " .. tostring(err))
		Spring.Echo("TDV_ALL_DONE")
	end
end
