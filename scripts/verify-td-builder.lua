-- Exercise the shipped widget with deterministic screen rays and a fake HUD.
-- The verifier runs in a test-only archive with no graphical client.
return function(variant)
	local mx, my, shift, hud = 0, 0, false, false
	local sent = {}
	local metal = 250
	local params = {
		td_arena_grid = string.rep("P", 28 * 20),
		td_lane_count = 2, td_lane_1_team = 0, td_lane_1_lives = 10,
		td_lane_1_min_x = 0, td_lane_1_min_z = 0, td_lane_1_max_x = 160, td_lane_1_max_z = 160,
		td_lane_1_metal = 450,
	}
	local api = {
		GetModOptions = function() return { td_mode = "1", td_variant = variant } end,
		GetGameRulesParam = function(key) return params[key] end,
		GetMyTeamID = function() return 0 end,
		GetTeamResources = function() return metal end,
		GetUnitsInRectangle = function() return {1} end,
		GetUnitPosition = function() return 64, 0, 32 end,
		GetMouseState = function() return mx, my end,
		GetModKeyState = function() return false, false, false, shift end,
		TraceScreenRay = function(x, y) return "ground", {x, 0, y} end,
		SendLuaRulesMsg = function(msg) sent[#sent + 1] = msg end,
	}
	local w, wg = {}, { TDHud = {isPointInside = function() return hud end} }
	local glStub = setmetatable({}, { __index = function() return function() end end })
	local env = setmetatable({
		widget = w, WG = wg, Spring = api, GL = {}, gl = glStub,
		UnitDefNames = {}, UnitDefs = {},
	}, { __index = _G })
	VFS.Include("luaui/widgets/gui_td_builder.lua", env)
	w:Initialize()
	local builder = wg.TDBuilder
	assert(builder.startBuild({ id = "test", cost = 100, footprint = {2, 2} }))
	shift = true
	w:MousePress(32, 32, 1)
	mx, my = 224, 35
	w:DrawWorld()
	local row = builder.getState().row
	local n = variant == "versus" and 3 or 2
	assert(row.count == n and row.cost == 100 * n and row.remaining == (variant == "versus" and 150 or 50), "row budget")
	assert(not row[2].ok and not row[5].ok and #sent == 0, "preview exclusions")
	w:MouseRelease(mx, my, 1)
	assert(#sent == n and sent[2] == "td_build:test:96.0:32.0:0" and builder.isActive(), "skip occupied and repeat")
	w:MousePress(128, 128, 1)
	hud = true
	w:MouseRelease(128, 96, 1)
	hud = false
	assert(#sent == n, "release over HUD")
	w:MousePress(128, 128, 1)
	w:MouseRelease(126, 96, 1)
	assert(sent[n + 2] == "td_build:test:128.0:96.0:0", "reverse column")
	w:MousePress(128, 128, 1)
	w:KeyPress(27, {}, false)
	w:MouseRelease(128, 96, 1)
	assert(#sent == n + 2, "escape")
	shift = false
	builder.startBuild({id = "test", cost = 100})
	w:MousePress(32, 32, 1)
	w:MouseRelease(32, 32, 1)
	assert(#sent == n + 3 and not builder.isActive(), "single click")

	local mercury = VFS.Include("luarules/configs/zzz_td_catalog.lua").towersByDef.zzz_td_twr_mercury
	local ud = UnitDefNames[mercury.id]
	metal = 2 * mercury.cost
	params.td_lane_1_metal = metal
	assert(builder.startBuild(mercury))
	w:MousePress(32, 112, 1)
	mx, my = 96, 112
	w:DrawWorld()
	row = builder.getState().row
	assert(row.count == 2 and row[2].x - row[1].x == ud.xsize * 8, "Mercury row spacing")
	w:MouseRelease(mx, my, 1)
	assert(#sent == n + 5 and sent[n + 5] == "td_build:zzz_td_twr_mercury:96.0:112.0:0", "Mercury row release")
end
