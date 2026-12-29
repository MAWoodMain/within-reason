function gadget:GetInfo()
	return {
		name = "Within Reason Passive Telemetry",
		desc = "Collects passive balance telemetry and dispatches deterministic WR_TELEMETRY payloads.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 50,
		enabled = true,
	}
end

if gadgetHandler:IsSyncedCode() then
	--------------------------------------------------------------------------------
	-- Localized APIs (Synced)
	--------------------------------------------------------------------------------
	local spGetModOptions = Spring.GetModOptions
	local spGetGameFrame = Spring.GetGameFrame
	local spGetTeamList = Spring.GetTeamList
	local spGetGaiaTeamID = Spring.GetGaiaTeamID

	local mathFloor = math.floor
	local mathMax = math.max
	local mathHuge = math.huge
	local stringByte = string.byte
	local stringChar = string.char
	local stringFormat = string.format
	local stringSub = string.sub
	local tableConcat = table.concat
	local tableSort = table.sort

	--------------------------------------------------------------------------------
	-- Safe Compact JSON Encoder (Lua 5.1)
	--------------------------------------------------------------------------------
	local ARRAY_MT = {}

	local function markArray(tbl)
		return setmetatable(tbl, ARRAY_MT)
	end

	local function isFiniteNumber(v)
		return type(v) == "number" and v == v and v ~= mathHuge and v ~= -mathHuge
	end

	local function jsonEscapeString(str)
		local s = tostring(str or "")
		local out = { '"' }
		for i = 1, #s do
			local b = stringByte(s, i)
			if b == 34 then
				out[#out + 1] = '\\"'
			elseif b == 92 then
				out[#out + 1] = "\\\\"
			elseif b == 10 then
				out[#out + 1] = "\\n"
			elseif b == 13 then
				out[#out + 1] = "\\r"
			elseif b == 9 then
				out[#out + 1] = "\\t"
			elseif b < 32 or b == 127 then
				out[#out + 1] = stringFormat("\\u%04x", b)
			else
				out[#out + 1] = stringChar(b)
			end
		end
		out[#out + 1] = '"'
		return tableConcat(out)
	end

	local function isArrayTable(tbl)
		if getmetatable(tbl) == ARRAY_MT then
			return true
		end
		local count = 0
		for k in pairs(tbl) do
			if type(k) ~= "number" or k < 1 or mathFloor(k) ~= k then
				return false
			end
			count = count + 1
		end
		if count == 0 then
			return false
		end
		return count == #tbl
	end

	local encodeJsonValue

	local function encodeJsonTable(tbl, depth)
		if depth > 12 then
			return "{}"
		end
		if isArrayTable(tbl) then
			local parts = {}
			for i = 1, #tbl do
				local encoded = encodeJsonValue(tbl[i], depth + 1)
				parts[#parts + 1] = encoded or "null"
			end
			return "[" .. tableConcat(parts, ",") .. "]"
		end

		local keys = {}
		for k in pairs(tbl) do
			if type(k) == "string" or type(k) == "number" then
				keys[#keys + 1] = k
			end
		end
		tableSort(keys, function(a, b)
			return tostring(a) < tostring(b)
		end)

		local parts = {}
		for i = 1, #keys do
			local k = keys[i]
			local encodedVal = encodeJsonValue(tbl[k], depth + 1)
			if encodedVal ~= nil then
				parts[#parts + 1] = jsonEscapeString(tostring(k)) .. ":" .. encodedVal
			end
		end
		return "{" .. tableConcat(parts, ",") .. "}"
	end

	encodeJsonValue = function(val, depth)
		local t = type(val)
		if t == "nil" then
			return nil
		elseif t == "boolean" then
			return val and "true" or "false"
		elseif t == "number" then
			if not isFiniteNumber(val) then
				return "0"
			end
			if mathFloor(val) == val then
				return stringFormat("%d", val)
			end
			local formatted = stringFormat("%.4f", val)
			formatted = formatted:gsub("0+$", ""):gsub("%.$", "")
			if formatted == "-0" or formatted == "" then
				return "0"
			end
			return formatted
		elseif t == "string" then
			return jsonEscapeString(val)
		elseif t == "table" then
			return encodeJsonTable(val, depth or 0)
		end
		return nil
	end

	local function encodeJson(val)
		return encodeJsonValue(val, 0) or "{}"
	end

	--------------------------------------------------------------------------------
	-- Telemetry State & Emission
	--------------------------------------------------------------------------------
	local unitStatsMode
	local emitCampaign, campaign
	local customUnitsEnabled = {}
	local customUnitsBuiltCount = 0

	local function emitTelemetry(payload)
		local jsonStr
		if type(payload) == "string" then
			jsonStr = payload
		elseif type(payload) == "table" then
			jsonStr = encodeJson(payload)
		else
			return false
		end
		if type(jsonStr) ~= "string" or jsonStr == "" then
			return false
		end
		if SendToUnsynced then
			SendToUnsynced("WR_TelemetryPayload", jsonStr)
			return true
		end
		return false
	end

	local function collectCustomUnitsEnabled()
		local list = {}
		if UnitDefs then
			for _, ud in pairs(UnitDefs) do
				if type(ud) == "table" and type(ud.name) == "string" and stringSub(ud.name, 1, 4) == "zzz_" then
					list[#list + 1] = ud.name
				end
			end
		end
		tableSort(list)
		return list
	end

	local units = {}
	local function initTeamStats()
		if not spGetTeamList then
			return 0
		end
		local gaia = spGetGaiaTeamID and spGetGaiaTeamID() or -1
		local teams = spGetTeamList() or {}
		for i = 1, #teams do
			if teams[i] ~= gaia then
				units[teams[i]] = { team = teams[i], finished = 0, lost = 0, kills = 0 }
			end
		end
	end

	function gadget:Initialize()
		local modOpts = (spGetModOptions and spGetModOptions()) or {}
		local isTd = tostring(modOpts.td_mode or "") == "1"
		local isMoba = tostring(modOpts.moba_mode or "") == "1"
		local isGlasswake = tostring(modOpts.gw_enabled or "") == "1"
		local isReverseTd = tostring(modOpts.rtd_mode or "") == "1"
		-- TD, MOBA and Glasswake send their own mode-specific snapshots.
		-- Reverse TD simulates combat separately, so engine unit counts are unrelated.
		if not isTd and not isMoba and not isGlasswake and not isReverseTd then
			unitStatsMode = tostring(modOpts.wr_armsrace or "") == "1" and "armsrace"
				or tostring(modOpts.lt_enabled or "") == "1" and "lasttoll"
				or tostring(modOpts.scav_siege or "") == "1" and "scav"
				or modOpts.siege_preset and "siege" or "standard"
			initTeamStats()
		end
		customUnitsEnabled = collectCustomUnitsEnabled()
		customUnitsBuiltCount = 0

		GG = GG or {}
		GG.WR_EmitTelemetry = emitTelemetry
		GG.WR_JsonEncode = encodeJson
		GG.WR_JsonArray = markArray
		if unitStatsMode == "lasttoll" then GG.WR_EmitCampaign = emitCampaign end
	end

	function gadget:Shutdown()
		if GG then
			if GG.WR_EmitTelemetry == emitTelemetry then
				GG.WR_EmitTelemetry = nil
			end
			if GG.WR_JsonEncode == encodeJson then
				GG.WR_JsonEncode = nil
			end
			if GG.WR_JsonArray == markArray then
				GG.WR_JsonArray = nil
			end
			if GG.WR_EmitCampaign == emitCampaign then GG.WR_EmitCampaign = nil end
		end
	end

	function gadget:UnitCreated(unitID, unitDefID, unitTeam)
		if not unitStatsMode or unitStatsMode == "siege" then
			return
		end
		local ud = unitDefID and UnitDefs and UnitDefs[unitDefID]
		if type(ud) == "table" and type(ud.name) == "string" and stringSub(ud.name, 1, 4) == "zzz_" then
			customUnitsBuiltCount = customUnitsBuiltCount + 1
		end
	end

	function gadget:UnitFinished(_, _, team)
		local stats = units[team]
		if stats then stats.finished = stats.finished + 1 end
	end

	function gadget:UnitDestroyed(_, _, team, _, _, attackerTeam)
		local stats = units[team]
		if not stats then return end
		stats.lost = stats.lost + 1
		local attacker = units[attackerTeam]
		if attacker and not Spring.AreTeamsAllied(team, attackerTeam) then
			attacker.kills = attacker.kills + 1
		end
	end

	local function reportUnits(winningAllyTeams)
		local frame = mathMax(0, mathFloor(tonumber(spGetGameFrame and spGetGameFrame()) or 0))
		local winner = nil
		if type(winningAllyTeams) == "table" and winningAllyTeams[1] ~= nil then
			winner = winningAllyTeams[1]
		end
		local totals = {}
		for _, stats in pairs(units) do totals[#totals + 1] = stats end
		tableSort(totals, function(a, b) return a.team < b.team end)
		local extra = { units = markArray(totals) }
		if unitStatsMode == "lasttoll" then
			extra.campaign = campaign
		elseif unitStatsMode == "siege" then
			extra.siege = {
				anger = Spring.GetGameRulesParam("siege_anger"),
				waves = Spring.GetGameRulesParam("siege_wave_count"),
				queensKilled = Spring.GetGameRulesParam("siege_queens_killed"),
				bonus = Spring.GetGameRulesParam("siege_bonus"),
			}
		elseif unitStatsMode == "scav" then
			extra.strikes = Spring.GetGameRulesParam("siege_strikes") or 0
			extra.supplies = Spring.GetGameRulesParam("siege_supplies") or 0
			extra.repairs = Spring.GetGameRulesParam("siege_repairs") or 0
		end
		emitTelemetry({
			gameMode = unitStatsMode,
			armsRaceEra = unitStatsMode == "armsrace" and Spring.GetGameRulesParam("wr_ar_era") or nil,
			gameFrame = frame,
			durationSec = mathFloor(frame / 30),
			winner = winner,
			teamCount = #totals,
			extra = extra,
			customUnitsEnabled = markArray(customUnitsEnabled),
			customUnitsBuiltCount = customUnitsBuiltCount,
		})
	end

	emitCampaign = function(stageSeconds, completedStages, failure)
		campaign = {
			stageSeconds = markArray(stageSeconds),
			completedStages = completedStages,
			failure = failure,
		}
		reportUnits()
	end

	function gadget:GameOver(winningAllyTeams)
		if not unitStatsMode then return end
		-- The director already sent the terminal snapshot before the closing
		-- film. Do not count its duration or engine cleanup as gameplay.
		if campaign and (campaign.completedStages == #campaign.stageSeconds or campaign.failure) then return end
		reportUnits(winningAllyTeams)
	end
else
	--------------------------------------------------------------------------------
	-- Unsynced Half: Deterministic Single-Sender Election
	--------------------------------------------------------------------------------
	local spGetPlayerList = Spring.GetPlayerList
	local spGetPlayerInfo = Spring.GetPlayerInfo
	local spGetMyPlayerID = Spring.GetMyPlayerID
	local spSendLuaRulesMsg = Spring.SendLuaRulesMsg

	local MAX_TELEMETRY_WIRE_BYTES = 64 * 1024

	local function isDeterministicLeader()
		local myId = spGetMyPlayerID and spGetMyPlayerID()
		local activePlayers = (spGetPlayerList and spGetPlayerList(true)) or {}
		if #activePlayers == 0 then
			return true
		end
		local lowestNonSpec = nil
		local lowestAny = nil
		for i = 1, #activePlayers do
			local pid = activePlayers[i]
			if lowestAny == nil or pid < lowestAny then
				lowestAny = pid
			end
			local isSpec = false
			if spGetPlayerInfo then
				local _, _, spec = spGetPlayerInfo(pid, false)
				isSpec = (spec == true)
			end
			if not isSpec and (lowestNonSpec == nil or pid < lowestNonSpec) then
				lowestNonSpec = pid
			end
		end
		local leaderId = (lowestNonSpec ~= nil) and lowestNonSpec or lowestAny
		if leaderId == nil or myId == nil then
			return true
		end
		return myId == leaderId
	end

	local function OnTelemetryPayload(_, jsonStr)
		if type(jsonStr) ~= "string" or jsonStr == "" then
			return
		end
		if not isDeterministicLeader() then
			return
		end
		local wire = "WR_TELEMETRY:" .. jsonStr
		if #wire > MAX_TELEMETRY_WIRE_BYTES then
			return
		end
		if spSendLuaRulesMsg then
			spSendLuaRulesMsg(wire)
		end
	end

	function gadget:Initialize()
		if gadgetHandler.AddSyncAction then
			gadgetHandler:AddSyncAction("WR_TelemetryPayload", OnTelemetryPayload)
		end
	end

	function gadget:Shutdown()
		if gadgetHandler.RemoveSyncAction then
			gadgetHandler:RemoveSyncAction("WR_TelemetryPayload")
		end
	end
end
