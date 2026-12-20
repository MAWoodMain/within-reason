function widget:GetInfo()
	return {
		name = "TD Clean UI & Plugin Sandbox",
		desc = "Session-only strict widget allowlist for Tower Defense mode: removes all stray stock RTS HUD, economy, build, spectator, and user plugin widgets without modifying saved BAR config.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 99999,
		handler = true,
		enabled = true,
	}
end

--------------------------------------------------------------------------------
-- Localized APIs
--------------------------------------------------------------------------------
local spGetModOptions = Spring.GetModOptions
local spEcho = Spring.Echo
local spGetConfigInt = Spring.GetConfigInt
local spSendCommands = Spring.SendCommands
local glSlaveMiniMap = gl and gl.SlaveMiniMap
local stringLower = string.lower
local stringSub = string.sub
local stringMatch = string.match
local tableSort = table.sort
local tableConcat = table.concat

--------------------------------------------------------------------------------
-- Explicitly Blocked Stock Files (checked FIRST before any prefix or hidden flag)
-- Critical: gui_spectator_hud.lua has hidden = true in stock BYAR and MUST be blocked.
--------------------------------------------------------------------------------
local EXPLICITLY_BLOCKED_FILES = {
	-- Spectator / Top Bar / Economy HUD
	["gui_spectator_hud.lua"] = true,
	["gui_top_bar.lua"] = true,
	["gui_top_bar_buttons.lua"] = true,
	["gui_ecostats.lua"] = true,
	["gui_converter_usage.lua"] = true,
	["gui_tax_buildspeed_debuff.lua"] = true,
	["gui_reclaiminfo.lua"] = true,

	-- Stock RTS Build / Order / Grid / Pregame UI
	["gui_buildmenu.lua"] = true,
	["gui_gridmenu.lua"] = true,
	["gui_ordermenu.lua"] = true,
	["gui_buildbar.lua"] = true,
	["gui_build_eta.lua"] = true,
	["gui_buildspacing.lua"] = true,
	["gui_buildsquare_gl4.lua"] = true,
	["gui_building_grid_gl4.lua"] = true,
	["gui_easyfacing.lua"] = true,
	["gui_pregame_build.lua"] = true,
	["gui_pregameui.lua"] = true,
	["gui_pregameui_draft.lua"] = true,
	["gui_factionpicker.lua"] = true,

	-- Stock Idle Builders / Unit State Icons / Groups
	["gui_idle_builders.lua"] = true,
	["gui_unit_idlebuilder_icons.lua"] = true,
	["gui_unit_energy_icons.lua"] = true,
	["gui_unit_firestate_icons.lua"] = true,
	["gui_unit_group_number.lua"] = true,
	["gui_unit_repeat_icon.lua"] = true,
	["gui_unit_wait_icons.lua"] = true,
	["gui_unitgroups.lua"] = true,
	["gui_selfd_icons.lua"] = true,
	["gui_flanking_icons.lua"] = true,

	-- Player Lists / Messages / Tooltips / Info Overlays
	["gui_advplayerslist.lua"] = true,
	["gui_advplayerslist_gameinfo.lua"] = true,
	["gui_advplayerslist_mascot.lua"] = true,
	["gui_advplayerslist_music_new.lua"] = true,
	["gui_advplayerslist_unittotals.lua"] = true,
	["gui_messages.lua"] = true,
	["death_messages.lua"] = true,
	["gui_tooltip.lua"] = true,
	["gui_info.lua"] = true,
	["gui_gameinfo.lua"] = true,
	["gui_game_type_info.lua"] = true,
	["gui_mapinfo.lua"] = true,
	["gui_keybind_info.lua"] = true,
	["gui_changelog_info.lua"] = true,
	["gui_screen_mode_info.lua"] = true,
	["gui_commanderhurt.lua"] = true,
	["gui_given_units.lua"] = true,
	["gui_unit_stats.lua"] = true,
	["gui_scavenger_info.lua"] = true,
	["gui_mission_info.lua"] = true,
	["gui_mission_battle_log.lua"] = true,

	-- End-game / Stats / Awards / Replay / Voting / Savegame
	["gui_teamstats.lua"] = true,
	["gui_awards.lua"] = true,
	["gui_raptorstatspanel.lua"] = true,
	["gui_scavstatspanel.lua"] = true,
	["gui_replaybuttons.lua"] = true,
	["gui_vote_interface.lua"] = true,
	["gui_savegame.lua"] = true,
	["gui_restart_with_state.lua"] = true,

	-- Stock RTS Voice Notifications & Command Audio
	["snd_notifications.lua"] = true,
	["snd_notifications_addon_ally_alerts.lua"] = true,
	["snd_notifications_addon_playerstatus.lua"] = true,
	["snd_notifications_addon_scavraptorstatus.lua"] = true,
	["snd_unit_finished.lua"] = true,
	["snd_command_sounds.lua"] = true,

	-- Stock RTS World/Camera Overlays not wanted in TD
	["gfx_showbuilderqueue.lua"] = true,
	["gfx_norush_timer_gl4.lua"] = true,
	["gfx_highlight_commander_wrecks.lua"] = true,
	["camera_player_tv.lua"] = true,
}

--------------------------------------------------------------------------------
-- Strict Curated Stock BAR Widget Allowlist (lowercase filenames, fromZip only)
--------------------------------------------------------------------------------
local ALLOWED_STOCK_FILES = {
	-- Core UI / Font / GL4 APIs (zero distracting HUD clutter)
	["gui_flowui.lua"] = true,
	["gui_fonthandler.lua"] = true,
	["gui_language.lua"] = true,
	["gui_cache_icons.lua"] = true,
	["api_playernames.lua"] = true,
	["api_ignore.lua"] = true,
	["api_shared_state.lua"] = true,
	["api_screencopy_manager.lua"] = true,
	["api_unit_tracker_gl4.lua"] = true,
	["tweakdefs_unit_translations.lua"] = true,

	-- Essential UX: Chat, Minimap, Options, Pause, Rejoin, Volume OSD, Selector
	["gui_chat.lua"] = true,
	["gui_minimap.lua"] = true,
	["minimap_relative.lua"] = true,
	["minimap_rotation_manager.lua"] = true,
	["gui_options.lua"] = true,
	["gui_pausescreen.lua"] = true,
	["gui_rejoinprogress.lua"] = true,
	["snd_volume_osd.lua"] = true,
	["widget_selector.lua"] = true,

	-- World Visuals & Native BAR Tower Rank Chevrons
	["gui_cursor.lua"] = true,
	["gui_selectionbox.lua"] = true,
	["gui_selectedunits_gl4.lua"] = true,
	["gui_healthbars_gl4.lua"] = true,
	["gui_rank_icons_gl4.lua"] = true,
	["gui_attackrange_gl4.lua"] = true,
	["gui_attack_aoe.lua"] = true,
	["gui_defenserange_gl4.lua"] = true,
	["gui_ground_ao_plates_gl4.lua"] = true,
	["gui_team_platter.lua"] = true,
	["map_edge_extension2.lua"] = true,
	["map_grass_gl4.lua"] = true,
	["map_lighting_adjuster.lua"] = true,
	["map_blockout_gl4.lua"] = true,

	-- Non-UI Command & Camera Helpers
	["cmd_gamespeed.lua"] = true,
	["cmd_resolution_switcher.lua"] = true,
	["cmd_autoquit.lua"] = true,
	["cmd_bar_hotkeys.lua"] = true,
	["gui_overview_cam_tab_hold.lua"] = true,
	["gui_overview_keep_camera_position.lua"] = true,
}

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local S = {
	tdActive = false,
	elapsed = 0,
	sweepAccum = 0,
	auditEmitted = false,
	totalRemovedCount = 0,
}

local function isTdMode()
	local opts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(opts.td_mode or "") == "1"
end

local function basenameLower(path)
	if type(path) ~= "string" or path == "" then
		return ""
	end
	local norm = path:gsub("\\", "/")
	local base = stringMatch(norm, "([^/]+)$") or norm
	return stringLower(base)
end

local function isTdOwnedWidget(base, nameLow)
	if stringSub(base, 1, 7) == "gui_td_"
		or stringSub(base, 1, 7) == "gfx_td_"
		or stringSub(base, 1, 7) == "snd_td_"
		or stringSub(base, 1, 7) == "zzz_td_"
	then
		return true
	end
	if stringSub(nameLow, 1, 3) == "td " then
		return true
	end
	return false
end

local function isAllowedWidget(w, ki)
	if w == widget then
		return true
	end

	local info = w.whInfo or (type(w.GetInfo) == "function" and w:GetInfo()) or nil
	local name = (info and type(info.name) == "string") and info.name or ""
	local nameLow = stringLower(name)
	local filename = (ki and ki.filename) or (info and info.filename) or ""
	local base = basenameLower(filename)

	-- 1. Block all local/third-party user plugins (fromZip == false) FIRST
	local fromZip
	if ki and ki.fromZip ~= nil then
		fromZip = ki.fromZip
	elseif info and info.fromZip ~= nil then
		fromZip = info.fromZip
	end
	if fromZip == false then
		return false
	end

	-- 2. Always allow all TD mutator widgets (packaged inside the mode .sdz)
	if isTdOwnedWidget(base, nameLow) then
		return true
	end

	-- 2b. Allow universal Within Reason widgets (bug reporter, custom unit shape fallbacks, etc.)
	if stringSub(base, 1, 7) == "gui_wr_" or base == "gui_wr_bug_report.lua" or nameLow == "within reason bug reporter" then
		return true
	end

	-- 3. Check EXPLICITLY_BLOCKED_FILES before any allowlist or prefix rule (even if hidden = true!)
	if base ~= "" and EXPLICITLY_BLOCKED_FILES[base] then
		return false
	end

	-- 4. Require an identifiable stock filename
	if base == "" then
		return false
	end

	-- 5. Strict stock allowlist (explicitly keeps gui_rank_icons_gl4.lua, etc.)
	if ALLOWED_STOCK_FILES[base] then
		return true
	end

	-- 6. Allow safe stock camera_* helpers (camera_player_tv.lua already blocked above)
	if stringSub(base, 1, 7) == "camera_" then
		return true
	end

	-- 7. Allow stock rendering shader/fx helpers and non-UI api_* helpers
	--    (all unknown gui_*, snd_*, stats_*, unit_*, cmd_* remain strictly blocked)
	if stringSub(base, 1, 4) == "gfx_" or stringSub(base, 1, 4) == "api_" then
		return true
	end

	return false
end

local function sweepDisallowedWidgets(emitAudit)
	if not S.tdActive or not widgetHandler or type(widgetHandler.widgets) ~= "table" then
		return 0, 0
	end
	local known = widgetHandler.knownWidgets or {}
	local toRemove = {}
	local keptList = {}
	local keptMinimap = false

	for i = 1, #widgetHandler.widgets do
		local w = widgetHandler.widgets[i]
		if w then
			local wName = w.whInfo and w.whInfo.name
			local ki = wName and known[wName] or nil
			if w == widget or isAllowedWidget(w, ki) then
				local filename = (ki and ki.filename) or (w.whInfo and w.whInfo.filename) or wName or "unknown"
				local base = basenameLower(filename)
				keptList[#keptList + 1] = base
				if base == "gui_minimap.lua" then
					keptMinimap = true
				end
			else
				toRemove[#toRemove + 1] = w
			end
		end
	end

	-- Session-only in-memory removal (never modifies saved BAR user config)
	for i = 1, #toRemove do
		if widgetHandler.RemoveWidget then
			pcall(widgetHandler.RemoveWidget, widgetHandler, toRemove[i])
		end
	end

	local removedCount = #toRemove
	local keptCount = #keptList
	S.totalRemovedCount = S.totalRemovedCount + removedCount

	-- Removed stock widgets like gui_pip_minimap.lua call gl.SlaveMiniMap(false) in Shutdown(),
	-- which breaks the kept gui_minimap.lua DrawScreen() call. Re-assert slave mode when needed.
	if removedCount > 0 and keptMinimap and glSlaveMiniMap then
		pcall(glSlaveMiniMap, true)
		if spGetConfigInt and spSendCommands and spGetConfigInt("MinimapMinimize", 0) == 1 then
			pcall(spSendCommands, "minimap minimize 1")
		end
	end

	if emitAudit and not S.auditEmitted and spEcho then
		S.auditEmitted = true
		tableSort(keptList)
		spEcho(
			"TD_UI_AUDIT:kept=" .. tostring(keptCount)
			.. ";removed=" .. tostring(removedCount)
			.. ";kept_list=" .. tableConcat(keptList, ",")
		)
	end

	return removedCount, keptCount
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
function widget:Initialize()
	if not isTdMode() then
		widgetHandler:RemoveWidget(self)
		return
	end

	S.tdActive = true
	S.elapsed = 0
	S.sweepAccum = 0
	S.auditEmitted = false
	S.totalRemovedCount = 0

	sweepDisallowedWidgets(true)
end

function widget:GameStart()
	if S.tdActive then
		sweepDisallowedWidgets(false)
	end
end

function widget:Update(dt)
	if not S.tdActive then
		return
	end
	local step = dt or 0
	S.elapsed = S.elapsed + step
	S.sweepAccum = S.sweepAccum + step
	local interval = (S.elapsed < 10.0) and 0.4 or 1.5
	if S.sweepAccum >= interval then
		S.sweepAccum = 0
		sweepDisallowedWidgets(false)
	end
end
