-- Synced Glasswake assault planner. Only the director advances this module.
local Waves = {}
local kinds = { "skip", "bulwark", "bell", "kite" }
-- Solo Surge. Introduce each counter separately, then alternate air raids,
-- massed rushes and siege columns. The last wave also brings the Crown.
local formations = {
	-- Skip, Bulwark, Bell, Kite
	{ 10,  0,  0,  0 },
	{ 14,  1,  0,  0 },
	{ 12,  1,  0,  4 },
	{ 20,  2,  1,  0 },
	{ 14,  3,  1,  6 },
	{ 24,  4,  2,  4 },
	{ 36,  3,  0, 11 },
	{ 18,  7,  5,  2 },
	{ 48,  5,  1, 13 },
	{ 36,  8,  6,  9 },
	{ 30,  8,  3, 22 },
	{ 66, 10,  4,  4 },
	{ 28, 14, 12,  7 },
	{ 58, 14, 10, 16 },
}

local enemy, total, countScale, hpScale, bossScale
local pending, previous
local squads = {}
local public = { public = true }
local CHECK_PERIOD = 90 -- spread retargeting over three seconds
local GOLDEN_ANGLE = 2.39996323

function Waves.init(team, defenders, difficulty, waves)
	enemy, total = team, waves
	-- Split multiplayer pressure between numbers and durability so late
	-- waves stay affordable to simulate, even with eight commanders.
	local allies = #defenders - 1
	local density = 1 + 0.25 * allies
	local pressure = ({ calm = 0.70, surge = 1, tempest = 1.35 })[difficulty] or 1
	countScale = density * pressure
	hpScale = (1 + 0.80 * allies) / density
	bossScale = (1 + 0.75 * allies) * pressure * (1 + (total - 6) / 5)
	pending, previous = nil, nil
	for i = 1, CHECK_PERIOD do squads[i] = {} end
end

local function distance(x, z, tx, tz)
	return math.sqrt((tx - x)^2 + (tz - z)^2)
end

local function inside(x, z, margin)
	return x >= margin and z >= margin and x <= Game.mapSizeX - margin and z <= Game.mapSizeZ - margin
end

local function traversable(defID, x, z)
	return Spring.TestMoveOrder(defID, x, Spring.GetGroundHeight(x, z), z, 0, 0, 0, true, false)
end

-- Probe a ring around successive bases. Prefer clear approaches, change
-- direction between waves and keep the whole spawn area outside the base.
local function approach(wave, commanders)
	local cx, cz = Game.mapSizeX / 2, Game.mapSizeZ / 2
	local target = commanders[(wave - 1) % math.max(1, #commanders) + 1]
	local tx, _, tz
	if target then tx, _, tz = Spring.GetUnitPosition(target) end
	tx, tz = tx or cx, tz or cz
	local best, bx, bz = -math.huge, cx, cz
	local defID = UnitDefNames.zzz_gw_crown.id
	for i = 1, 32 do
		local angle = (wave + i) * GOLDEN_ANGLE
		local radius = math.min(2600, math.min(cx, cz) * 1.3) * (1 - i % 3 * 0.12)
		local x = math.max(440, math.min(2 * cx - 440, tx + radius * math.cos(angle)))
		local z = math.max(440, math.min(2 * cz - 440, tz + radius * math.sin(angle)))
		local score = distance(x, z, tx, tz)
		for j = 1, #commanders do
			local px, _, pz = Spring.GetUnitPosition(commanders[j])
			if px then score = math.min(score, distance(x, z, px, pz)) end
		end
		if previous then score = score + math.min(900, distance(x, z, previous.x, previous.z) / 2) end
		if not traversable(defID, x, z) then score = score - 3000 end
		for step = 1, 7 do
			if not traversable(defID, x + (tx-x) * step/8, z + (tz-z) * step/8) then
				score = score - 240
			end
		end
		if score > best then best, bx, bz = score, x, z end
	end
	return bx, bz
end

function Waves.plan(wave, commanders)
	local x, z = approach(wave, commanders)
	local plan = { x = x, z = z, wave = wave, crown = wave == total and 1 or 0 }
	for i, kind in ipairs(kinds) do
		plan[kind] = math.floor(formations[wave][i] * countScale + 0.5)
	end
	previous = plan
	return plan
end

local function march(unit, member, commanders)
	if #commanders == 0 then return end
	local target = commanders[member.index % #commanders + 1]
	local x, _, z = Spring.GetUnitPosition(target)
	if not x then return end
	-- Let FIGHT finish engagements. Refresh idle orders and pursue a
	-- relocated commander without continually resetting attack animations.
	if not member.x or distance(x, z, member.x, member.z) > 180 or not Spring.GetUnitCurrentCommand(unit) then
		Spring.GiveOrderToUnit(unit, CMD.FIGHT, { x, Spring.GetGroundHeight(x, z), z }, 0)
		member.x, member.z = x, z
	end
end

local function spawnPoint(plan, def, index)
	-- Golden-angle scatter, with extra attempts if players built on the
	-- forecast origin or the footprint straddles impassable terrain.
	local clearance = def.radius or 32
	local best, bx, bz = math.huge, plan.x, plan.z
	for retry = 0, 19 do
		local n = index + retry * 29
		local angle = n * GOLDEN_ANGLE
		local r = math.sqrt(n % 149) * 31
		local x, z = plan.x + r * math.cos(angle), plan.z + r * math.sin(angle)
		if inside(x, z, 64) and (def.canFly or traversable(def.id, x, z)) then
			local nearby = #Spring.GetUnitsInCylinder(x, z, clearance + 16)
			if nearby == 0 then return x, z end
			if nearby < best then best, bx, bz = nearby, x, z end
		end
	end
	return bx, bz
end

local function spawn(plan, kind, index, targetIndex)
	local def = UnitDefNames["zzz_gw_" .. kind]
	local x, z = spawnPoint(plan, def, index)
	local y = math.max(0, Spring.GetGroundHeight(x, z))
	local unit = Spring.CreateUnit(def.id, x, y, z, 0, enemy)
	if not unit then return end
	local hp = math.floor(def.health * (kind == "crown" and bossScale or hpScale) + 0.5)
	Spring.SetUnitMaxHealth(unit, hp)
	Spring.SetUnitHealth(unit, hp)
	local bucket = squads[unit % CHECK_PERIOD + 1]
	bucket[#bucket+1] = { unit = unit, index = targetIndex + plan.wave - 1 }
	return unit
end

function Waves.spawn(plan)
	local boss
	if plan.crown == 1 then
		boss = spawn(plan, "crown", 0, 0)
		if not boss then return end -- director retries before releasing escorts
	end
	-- Rotate each species independently, so a four-player defense doesn't
	-- always send every Kite or Bell against the same commander.
	local queue = {}
	for i = 1, math.max(plan.skip, plan.bulwark, plan.bell, plan.kite) do
		for j, kind in ipairs(kinds) do
			if plan[kind] >= i then queue[#queue+1] = { kind = kind, targetIndex = i + j - 2 } end
		end
	end
	local counter = "gw_spawned_" .. plan.wave
	Spring.SetGameRulesParam(counter, plan.crown, public)
	pending = { plan = plan, queue = queue, next = 1, batch = math.ceil(#queue / 40), counter = counter }
	return boss
end

function Waves.update(frame, commanders)
	-- One batch every three frames. Keep one free slot for the boss and
	-- bound backlog to the current wave if defenders leave enemies alive.
	if pending and frame % 3 == 0 then
		local cap = math.min(480, Spring.GetTeamMaxUnits(enemy) - 1)
		local free = cap - Spring.GetTeamUnitCount(enemy)
		local start = pending.next
		for i = 1, math.min(free, pending.batch) do
			local index = pending.next
			local entry = pending.queue[index]
			if not spawn(pending.plan, entry.kind, index, entry.targetIndex) then break end
			pending.next = index + 1
			if pending.next > #pending.queue then break end
		end
		if pending.next > start then
			Spring.SetGameRulesParam(pending.counter, pending.plan.crown + pending.next - 1, public)
		end
		if pending.next > #pending.queue then pending = nil end
	end
	local bucket = squads[frame % CHECK_PERIOD + 1]
	for i = #bucket, 1, -1 do
		local member = bucket[i]
		if Spring.GetUnitTeam(member.unit) == enemy then
			march(member.unit, member, commanders)
		else
			table.remove(bucket, i)
		end
	end
end

return Waves
