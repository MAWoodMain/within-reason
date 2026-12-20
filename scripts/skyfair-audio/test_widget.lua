-- Runs with Lua 5.1+ from the repository root, using a mocked unsynced Spring API.
local function equal(actual, expected, message)
	assert(actual == expected, (message or "mismatch") .. ": " .. tostring(actual) .. " ~= " .. tostring(expected))
end

local options, config, rules, map, played = {}, {}, {}, {}, {}
local streams, stops, streamDuration = 0, 0, 0
local removed = false
local function unit(id, def, x, z)
	map[id] = { def = def, x = x or 0, y = 0, z = z or 0, params = {} }
end
local function reset(opts)
	options, config, rules, map, played = opts, {}, {}, {}, {}
	streams, stops, streamDuration, removed = 0, 0, 0, false
	widget = {}
	widgetHandler = { RemoveWidget = function() removed = true end }
	UnitDefs = {
		[1] = { name = "zzz_skyfair_springneedle" },
		[2] = { name = "zzz_skyfair_lanternhouse" },
		[3] = { name = "zzz_skyfair_pip" },
		[4] = { name = "zzz_skyfair_twinpod" },
		[5] = { name = "zzz_skyfair_clamp" },
		[6] = { name = "zzz_skyfair_drummajor" },
		[7] = { name = "zzz_skyfair_grandwhale" },
		[8] = { name = "zzz_skyfair_mistbell" },
		[9] = { name = "armcom" },
	}
	Spring = {
		GetModOptions = function() return options end,
		GetConfigInt = function(k, default) return config[k] or default end,
		GetGameRulesParam = function(k) return rules[k] end,
		GetUnitRulesParam = function(id, k) return map[id] and map[id].params[k] end,
		GetUnitPosition = function(id)
			local u = map[id]
			if u then return u.x, u.y, u.z end
		end,
		GetUnitDefID = function(id) return map[id] and map[id].def end,
		GetAllUnits = function()
			local all = {}
			for id in pairs(map) do all[#all+1] = id end
			return all
		end,
		PlaySoundFile = function(path, volume, ...)
			played[#played+1] = { path = path, volume = volume, args = {...} }
		end,
		PlaySoundStream = function(path)
			equal(path, "sounds/skyfair/waterfront.ogg", "ambience path")
			streams, streamDuration = streams+1, 18
		end,
		StopSoundStream = function() stops, streamDuration = stops+1, 0 end,
		GetSoundStreamTime = function() return 0, streamDuration end,
	}
	dofile("mutators/tower-defense/luaui/widgets/snd_td_skyfair.lua")
end
local function count(path)
	local n = 0
	for _, p in ipairs(played) do if p.path == path then n = n+1 end end
	return n
end
local function common(name) return "sounds/skyfair/" .. name .. ".wav" end

reset({td_mode = "0", td_layout = "whaletail_pier"})
widget:Initialize()
widget:Update(1)
equal(removed, true, "non-TD removed")
equal(#played, 0, "non-TD silent")
equal(streams, 0, "non-TD has no ambience")

reset({td_mode = "1", td_layout = "serpentine", td_creep_pack = "builtin"})
widget:Initialize()
equal(removed, true, "ordinary TD removed")

reset({td_mode = "1", td_layout = "whaletail_pier", td_creep_pack = "skyfair"})
unit(101, 1, 100, 100)
unit(102, 2, 100, 100)
unit(103, 8, 150, 150)
rules.td_state, rules.td_wave = "PREP", 0
rules.td_stats_leaks, rules.td_stats_towers_built = 0, 0
widget:Initialize()
widget:Update(.01)
equal(streams, 1, "pier ambience started")
map[101].params.td_skyfair_fire = 4
map[103].params.td_stealth_revealed = 1
widget:GameFrame(6)
equal(count("sounds/skyfair/springneedle.wav"), 1, "tower fire")
equal(count("sounds/skyfair/lanternhouse.wav"), 1, "lantern first contact")
widget:GameFrame(7)
equal(count("sounds/skyfair/springneedle.wav"), 1, "fire deduplicated")
equal(count("sounds/skyfair/lanternhouse.wav"), 1, "contact deduplicated")

unit(200, 6, 0, 0)
widget:UnitCreated(200, 6)
equal(count(common("boss_drum")), 1, "boss arrival")
unit(201, 7, 0, 0)
widget:UnitCreated(201, 7)
equal(count(common("boss_whale")), 1, "whale arrival")
unit(202, 9, 0, 0)
widget:UnitCreated(202, 9)
widget:UnitDestroyed(202, 9, 0, 101)
equal(#played, 4, "unrelated unit silent")
widget:Update(.36)

unit(300, 4, 0, 0)
widget:UnitCreated(300, 4)
widget:UnitDestroyed(300, 4, 0, 101)
equal(count(common("seam_1")), 1, "split seam")
unit(301, 5, 0, 0)
widget:UnitCreated(301, 5)
widget:UnitDestroyed(301, 5, 0, 101)
equal(count(common("armor_1")), 1, "armor crack")
unit(302, 3, 0, 0)
widget:UnitCreated(302, 3)
widget:UnitDestroyed(302, 3, 1, nil)
widget:Update(.07)
equal(count(common("pop_1")), 0, "leak has no pop")

for i = 1, 5 do
	unit(400+i, 3, i*10, 0)
	widget:UnitCreated(400+i, 3)
	widget:UnitDestroyed(400+i, 3, 0, 101)
end
widget:Update(.059)
equal(count(common("pop_1")), 0, "pop waits for grouping")
widget:Update(.002)
equal(count(common("pop_1")), 1, "nearby pops grouped")
equal(count(common("pop_2")), 0, "one grouped pop")

for i = 1, 12 do
	unit(500+i, 3, i*1000, 0)
	widget:UnitCreated(500+i, 3)
	widget:UnitDestroyed(500+i, 3, 0, 101)
end
widget:Update(.061)
local pops = 0
for i = 1, 4 do pops = pops + count(common("pop_" .. i)) end
equal(pops, 8, "simultaneous pops capped at eight")

rules.td_stats_leaks, rules.td_stats_towers_built = 2, 1
rules.td_last_event = "8:sell:Sold tower"
rules.td_state, rules.td_wave = "WAVE_ACTIVE", 1
widget:GameFrame(8)
equal(count(common("leak")), 1, "leaks prioritized")
equal(count(common("build")), 1, "build event")
equal(count(common("sell")), 1, "sell event")
equal(count(common("wave_start")), 1, "wave event")
rules.td_last_event = "9:levelup:Tower upgraded"
widget:GameFrame(9)
equal(count(common("rank")), 1, "rank event")
rules.td_state = "VICTORY"
widget:GameFrame(10)
equal(count(common("victory")), 1, "victory event")

config.snd_volmaster = 0
local before = #played
rules.td_stats_leaks = 3
widget:GameFrame(11)
widget:Update(1)
equal(#played, before, "master mute")
equal(stops, 1, "muted ambience stopped")
config.snd_volmaster = 100
config.snd_volmusic = 0
widget:Update(1)
equal(streams, 1, "music volume respected")
config.snd_volmusic = 100
widget:Update(1)
equal(streams, 2, "ambience resumes")
streamDuration = 0
widget:Update(1)
equal(streams, 3, "ambience loops")
widget:Shutdown()
equal(stops, 2, "shutdown stops ambience")

reset({td_mode = "1", td_layout = "serpentine", td_creep_pack = "skyfair", td_enabled_towers = ""})
rules.td_stats_towers_built = 0
widget:Initialize()
rules.td_stats_towers_built = 1
widget:GameFrame(1)
widget:Update(1)
equal(count(common("build")), 1, "shared events with custom towers disabled")
equal(streams, 0, "no ambience outside pier")
rules.td_state = "DEFEAT"
widget:GameFrame(2)
equal(count(common("defeat")), 1, "defeat event")
widget:Shutdown()

reset({td_mode = "1", td_layout = "serpentine", td_creep_pack = "builtin",
       td_enabled_towers = "zzz_skyfair_lanternhouse"})
unit(101, 2, 0, 0)
unit(102, 9, 200, 0)
map[102].params.td_stealth_revealed = 0
widget:Initialize()
widget:GameFrame(3)
map[102].params.td_stealth_revealed = 1
widget:GameFrame(6)
equal(count("sounds/skyfair/lanternhouse.wav"), 1, "mixed roster Lantern contact")
widget:Shutdown()

-- Mixed creep pack ("all") on an original map with stock towers keeps Skyfair creep audio without pier ambience.
reset({td_mode = "1", td_layout = "serpentine", td_creep_pack = "all",
       td_enabled_towers = "zzz_td_twr_llt"})
widget:Initialize()
equal(removed, false, "mixed creep pack stays active")
unit(601, 3, 100, 100)
widget:UnitCreated(601, 3)
widget:UnitDestroyed(601, 3, 1, 999)
widget:Update(.07)
equal(count(common("pop_1")), 1, "mixed creep pack Pip pop")
equal(streams, 0, "mixed creep pack has no waterfront ambience outside pier")
widget:Shutdown()

-- Mixed creep pack ("all") without any Skyfair creeps loaded still removes itself.
reset({td_mode = "1", td_layout = "serpentine", td_creep_pack = "all",
       td_enabled_towers = "zzz_td_twr_llt"})
UnitDefs = { [9] = { name = "armcom" } }
widget:Initialize()
equal(removed, true, "mixed creep pack without Skyfair creeps removed")
print("Skyfair widget checks passed")
