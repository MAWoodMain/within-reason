function widget:GetInfo()
	return {
		name = "MOBA Clean UI & Plugin Sandbox",
		desc = "Session-only curated widget allowlist for MOBA mode: removes distracting stock RTS UI/sound widgets and random user plugins without modifying saved BAR config.",
		author = "Within Reason",
		date = "2026",
		license = "GNU GPL, v2 or later",
		layer = 99999,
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

--------------------------------------------------------------------------------
-- Curated Stock BAR Widget Allowlist (filenames, lowercase, stock fromZip only)
--------------------------------------------------------------------------------
local ALLOWED_STOCK_FILES = {
	-- Core UI / Font / GL4 APIs (zero distracting HUD clutter)
	["gui_flowui.lua"] = true,
	["gui_fonthandler.lua"] = true,
	["gui_language.lua"] = true,
	["gui_cache_icons.lua"] = true,
	["gui_infolos.lua"] = true,
	["api_playernames.lua"] = true,
	["api_ignore.lua"] = true,
	["api_shared_state.lua"] = true,
	["api_screencopy_manager.lua"] = true,
	["api_unit_tracker_gl4.lua"] = true,
	["tweakdefs_unit_translations.lua"] = true,

	-- Essential menus, chat, minimap, spectator & volume OSD
	["gui_chat.lua"] = true,
	["gui_minimap.lua"] = true,
	["minimap_relative.lua"] = true,
	["minimap_rotation_manager.lua"] = true,
	["gui_advplayerslist.lua"] = true, -- MOBA-patched version hiding lane teams
	["gui_options.lua"] = true,
	["gui_pausescreen.lua"] = true,
	["gui_rejoinprogress.lua"] = true,
	["gui_spec_next_alive_player.lua"] = true,
	["gui_spectate_selected.lua"] = true,
	["snd_volume_osd.lua"] = true,
	["snd_mapmark_ping.lua"] = true,
	["widget_selector.lua"] = true,

	-- World visuals, healthbars, cursor, selection & range rings
	["gui_cursor.lua"] = true,
	["gui_selectionbox.lua"] = true,
	["gui_selectedunits_gl4.lua"] = true,
	["gui_healthbars_gl4.lua"] = true,
	["gui_com_nametags.lua"] = true,
	["gui_commands_fx.lua"] = true,
	["gui_mouse_fx.lua"] = true,
	["gui_mapmarks_fx.lua"] = true,
	["gui_ally_cursors.lua"] = true,
	["gui_attackrange_gl4.lua"] = true,
	["gui_attack_aoe.lua"] = true,
	["gui_defenserange_gl4.lua"] = true,
	["gui_show_orders.lua"] = true,
	["gui_team_platter.lua"] = true,
	["gui_ground_ao_plates_gl4.lua"] = true,
	["gui_ground_ao_plates_features_gl4.lua"] = true,
	["gui_los_view_gl4.lua"] = true,
	["gui_center_n_select.lua"] = true,
	["gui_overview_cam_tab_hold.lua"] = true,
	["gui_overview_keep_camera_position.lua"] = true,

	-- Map visuals
	["map_edge_extension2.lua"] = true,
	["map_grass_gl4.lua"] = true,
	["map_lighting_adjuster.lua"] = true,
	["map_blockout_gl4.lua"] = true,
	["map_auto_mapmark_eraser.lua"] = true,

	-- Essential non-UI command & selection helpers
	["cmd_attack_no_ally.lua"] = true,
	["cmd_dgun_no_ally.lua"] = true,
	["cmd_customformations2.lua"] = true,
	["cmd_comselect.lua"] = true,
	["cmd_commandinsert.lua"] = true,
	["cmd_no_duplicate_orders.lua"] = true,
	["cmd_no_self_selection.lua"] = true,
	["cmd_stop_selfd.lua"] = true,
	["cmd_bar_hotkeys.lua"] = true,
	["cmd_gamespeed.lua"] = true,
	["cmd_resolution_switcher.lua"] = true,
	["cmd_autoquit.lua"] = true,
	["unit_smart_select.lua"] = true,
	["unit_waypoint_dragger_2.lua"] = true,
	["unit_dgun_stall_assist.lua"] = true,
}

-- Additional build-grid helpers allowed ONLY when moba_commander_mode == "standard"
local STANDARD_BUILD_FILES = {
	["gui_gridmenu.lua"] = true,
	["gui_buildmenu.lua"] = true,
	["gui_buildsquare_gl4.lua"] = true,
	["gui_buildspacing.lua"] = true,
	["gui_easyfacing.lua"] = true,
}

-- Stock gfx_ / camera_ files that are NOT wanted in MOBA mode
local EXCLUDED_STOCK_PREFIX_FILES = {
	["gfx_showbuilderqueue.lua"] = true,
	["gfx_norush_timer_gl4.lua"] = true,
	["gfx_highlight_commander_wrecks.lua"] = true,
	["camera_player_tv.lua"] = true,
}

--------------------------------------------------------------------------------
-- State
--------------------------------------------------------------------------------
local mobaActive = false
local allowStandardBuild = false
local elapsed = 0
local sweepAccum = 0
local totalRemovedCount = 0

local function isMobaMode()
	local opts = (spGetModOptions and spGetModOptions()) or {}
	return tostring(opts.moba_mode or "") == "1"
end

local function basenameLower(path)
	if type(path) ~= "string" or path == "" then
		return ""
	end
	local norm = path:gsub("\\", "/")
	local base = stringMatch(norm, "([^/]+)$") or norm
	return stringLower(base)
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

	-- 1. Always allow all MOBA mutator widgets and MOBA test/telemetry probes
	if stringSub(nameLow, 1, 5) == "moba " then
		return true
	end
	if stringSub(base, 1, 9) == "gui_moba_"
		or stringSub(base, 1, 9) == "snd_moba_"
		or stringSub(base, 1, 9) == "gfx_moba_"
		or stringSub(base, 1, 9) == "zzz_moba_"
	then
		return true
	end

	-- 1b. Allow universal Within Reason widgets (bug reporter, custom unit shape fallback, etc.)
	if base == "gui_wr_bug_report.lua"
		or stringSub(base, 1, 7) == "gui_wr_"
		or stringSub(base, 1, 7) == "gfx_wr_"
		or stringSub(base, 1, 7) == "snd_wr_"
		or nameLow == "within reason bug reporter"
	then
		return true
	end

	-- 2. Always preserve hidden engine-backing library widgets
	if (ki and ki.hidden) or (info and info.hidden) then
		return true
	end

	-- 3. Block all random third-party/user local widgets (fromZip == false)
	local fromZip = (ki and ki.fromZip ~= nil) and ki.fromZip or (info and info.fromZip)
	if fromZip == false then
		return false
	end

	-- 4. Curated stock BAR allowlist (from archive)
	if base == "" then
		return false
	end
	if ALLOWED_STOCK_FILES[base] then
		return true
	end
	if allowStandardBuild and STANDARD_BUILD_FILES[base] then
		return true
	end
	if EXCLUDED_STOCK_PREFIX_FILES[base] then
		return false
	end
	if stringSub(base, 1, 4) == "gfx_" or stringSub(base, 1, 7) == "camera_" then
		return true
	end

	return false
end

local function sweepDisallowedWidgets()
	if not mobaActive or not widgetHandler or type(widgetHandler.widgets) ~= "table" then
		return 0
	end
	local known = widgetHandler.knownWidgets or {}
	local toRemove = {}
	local keptMinimap = false

	for i = 1, #widgetHandler.widgets do
		local w = widgetHandler.widgets[i]
		if w and w ~= widget then
			local wName = w.whInfo and w.whInfo.name
			local ki = wName and known[wName] or nil
			if not isAllowedWidget(w, ki) then
				toRemove[#toRemove + 1] = w
			else
				local filename = (ki and ki.filename) or (w.whInfo and w.whInfo.filename) or wName or ""
				if basenameLower(filename) == "gui_minimap.lua" then
					keptMinimap = true
				end
			end
		end
	end

	-- Session-only in-memory removal (NEVER calls DisableWidget / SaveConfigData)
	for i = 1, #toRemove do
		if widgetHandler.RemoveWidget then
			pcall(widgetHandler.RemoveWidget, widgetHandler, toRemove[i])
		end
	end

	-- Removed stock widgets like gui_pip_minimap.lua call gl.SlaveMiniMap(false) in Shutdown(),
	-- which breaks the kept gui_minimap.lua DrawScreen() call. Re-assert slave mode when needed.
	if #toRemove > 0 and keptMinimap and glSlaveMiniMap then
		pcall(glSlaveMiniMap, true)
		if spGetConfigInt and spSendCommands and spGetConfigInt("MinimapMinimize", 0) == 1 then
			pcall(spSendCommands, "minimap minimize 1")
		end
	end

	totalRemovedCount = totalRemovedCount + #toRemove
	return #toRemove
end

--------------------------------------------------------------------------------
-- Widget Callins
--------------------------------------------------------------------------------
function widget:Initialize()
	if not isMobaMode() then
		widgetHandler:RemoveWidget(self)
		return
	end

	local opts = (spGetModOptions and spGetModOptions()) or {}
	allowStandardBuild = tostring(opts.moba_commander_mode or "hero_only") == "standard"
	mobaActive = true
	elapsed = 0
	sweepAccum = 0

	local removed = sweepDisallowedWidgets()
	if spEcho and removed > 0 then
		spEcho("[MOBA Clean Mode] Removed " .. tostring(removed) .. " non-MOBA widget(s)/plugin(s) for this session")
	end
end

function widget:GameStart()
	if mobaActive then
		sweepDisallowedWidgets()
	end
end

function widget:Update(dt)
	if not mobaActive then
		return
	end
	local step = dt or 0
	elapsed = elapsed + step
	sweepAccum = sweepAccum + step
	local interval = (elapsed < 8.0) and 0.5 or 2.0
	if sweepAccum >= interval then
		sweepAccum = 0
		sweepDisallowedWidgets()
	end
end
