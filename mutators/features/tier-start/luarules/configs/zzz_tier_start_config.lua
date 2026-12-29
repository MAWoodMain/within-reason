-- =============================================================================
-- Tier Start (Skip-Start Mode) — Declarative Unit & Economy Registry
-- =============================================================================
--
-- This config file is the SINGLE SOURCE OF TRUTH for all factories,
-- constructors, economy structures, stockpiles, and placement constants used by
-- `luarules/gadgets/zzz_tier_start.lua`.
--
-- DESIGN PRINCIPLES FOR FUTURE AGENTS:
--   1. Every unit slot is an ordered preference list resolved at runtime
--      against `UnitDefNames[name]`. Optional custom units (e.g. `zzz_eco_t3_*`,
--      `zzz_eco_t4_*`, or future T3 constructors / T4 factories) activate
--      automatically when loaded and fall back cleanly when absent.
--   2. Cumulative factory spawning walks `t1 .. targetTier` in `FACTORIES`.
--      Adding a T4 factory simply requires adding its unit name(s) to
--      `FACTORIES[faction][branch].t4` — no placement logic changes needed.
--   3. Constructor resolution walks downward from `targetTier` to `t2`. If a
--      future T3/T4 constructor cannot build T2 structures, set
--      `Config.CONSTRUCTORS.keepT2Constructor = true` (or
--      `keepT2Constructor = true` on a branch table) so both the high-tier
--      and T2 constructors spawn together.
--   4. Economy blueprints pair each power tier (`id`) with matched converter
--      entries (`matchPowerId`), and the gadget always enforces an 80%
--      energy-stall safety cap (`converterDraw <= 0.80 * spawnedEnergyMake`).
--   5. T3/T4 starts are land-only in v1 (`WATER_ALLOWED_TIERS = { t2 = true }`)
--      because custom `zzz_eco_t3_*` and `zzz_eco_t4_*` structures have
--      `maxwaterdepth = 0`. Once underwater T3/T4 eco units exist, add
--      `t3_water` / `t4_water` blueprints and enable them in
--      `WATER_ALLOWED_TIERS` (plus lift the lobby UI/server guard).
--
-- Strict Lua 5.1 compatible (Recoil / BAR LuaRules environment).
-- =============================================================================

local Config = {}

-- Ordered selectable Tier Start levels.
Config.TIER_ORDER = { "t2", "t3", "t4" }

-- Lookup map from tier id to 1-based ordinal index in TIER_ORDER.
Config.TIER_INDEX = {
	t2 = 1,
	t3 = 2,
	t4 = 3,
}

-- Full cumulative factory ladder order (includes t1 base factory).
Config.FACTORY_TIER_ORDER = { "t1", "t2", "t3", "t4" }

-- Tiers where Sea / pure-water starts are permitted (v1: T2 only).
Config.WATER_ALLOWED_TIERS = {
	t2 = true,
}

-- Commander unitDef.name prefixes used for in-game faction detection.
Config.FACTION_PREFIXES = {
	arm = "arm",
	cor = "cor",
	leg = "leg",
}

Config.DEFAULT_FACTION = "arm"

-- Valid starting branch identifiers accepted from `zzz_tier_start_team_branches`.
Config.VALID_BRANCHES = {
	auto = true,
	bots = true,
	vehicles = true,
	air = true,
	sea = true,
}

-- Deterministic land branch rotation for `auto` slots in team games (>= 2 allies).
-- Weighted toward ground branches (bots/vehicles) with a smaller air share.
Config.AUTO_LAND_TEAM_ROTATION = {
	"bots",
	"vehicles",
	"bots",
	"air",
	"vehicles",
}

-- Global tuning & safety invariants (consumed by zzz_tier_start.lua).
Config.PLACEMENT = {
	METAL_SPOT_CLAIM_RADIUS = 1400,
	WATER_SEARCH_RADIUS = 1400,
	DRY_LAND_SEARCH_RADIUS = 1400,
	VOLATILE_SPACING_IDEAL = 128,
	VOLATILE_SPACING_RELAXED = 64,
	VOLATILE_SPACING_MIN = 16,
	NANO_BUILD_DISTANCE_RATIO = 0.85,
	ENERGY_STALL_MAX_CONVERTER_RATIO = 0.80,
	STOCKPILE_STORAGE_CLAMP_RATIO = 0.90,
	ECO_SCALE_MIN = 0.5,
	ECO_SCALE_MAX = 3.0,
	ECO_SCALE_DEFAULT = 1.0,
}

-- =============================================================================
-- FACTORIES
-- =============================================================================
-- Schema:
--   Config.FACTORIES[faction][branch][tier] = { "<preferred_unit>", "<fallback_unit>", ... }
--
-- For a given `targetTier`, the gadget collects the first loaded UnitDef from
-- each tier in `t1 .. targetTier` (ignoring empty lists) and spawns them
-- largest / highest-tier first so experimental gantries claim prime flat space.
Config.FACTORIES = {
	arm = {
		bots = {
			t1 = { "armlab" },
			t2 = { "armalab" },
			t3 = { "armshltx" },
			t4 = {}, -- Extension point: register future Armada T4 bot factory here
		},
		vehicles = {
			t1 = { "armvp" },
			t2 = { "armavp" },
			t3 = { "armshltx" },
			t4 = {}, -- Extension point: register future Armada T4 vehicle factory here
		},
		air = {
			t1 = { "armap" },
			t2 = { "armaap" },
			t3 = { "armshltx" },
			t4 = {}, -- Extension point: register future Armada T4 air/land factory here
		},
		sea = {
			t1 = { "armsy" },
			t2 = { "armasy" },
			t3 = {}, -- Disallowed in v1 (see WATER_ALLOWED_TIERS)
			t4 = {},
		},
	},
	cor = {
		bots = {
			t1 = { "corlab" },
			t2 = { "coralab" },
			t3 = { "corgant" },
			t4 = {}, -- Extension point: register future Cortex T4 bot factory here
		},
		vehicles = {
			t1 = { "corvp" },
			t2 = { "coravp" },
			t3 = { "corgant" },
			t4 = {}, -- Extension point: register future Cortex T4 vehicle factory here
		},
		air = {
			t1 = { "corap" },
			t2 = { "coraap" },
			t3 = { "corgant" },
			t4 = {}, -- Extension point: register future Cortex T4 air/land factory here
		},
		sea = {
			t1 = { "corsy" },
			t2 = { "corasy" },
			t3 = {}, -- Disallowed in v1 (see WATER_ALLOWED_TIERS)
			t4 = {},
		},
	},
	leg = {
		bots = {
			t1 = { "leglab" },
			t2 = { "legalab" },
			t3 = { "leggant" },
			t4 = {}, -- Extension point: register future Legion T4 bot factory here
		},
		vehicles = {
			t1 = { "legvp" },
			t2 = { "legavp" },
			t3 = { "leggant" },
			t4 = {}, -- Extension point: register future Legion T4 vehicle factory here
		},
		air = {
			t1 = { "legap" },
			t2 = { "legaap" },
			t3 = { "leggant" },
			t4 = {}, -- Extension point: register future Legion T4 air/land factory here
		},
		sea = {
			t1 = { "legsy" },
			t2 = { "legadvshipyard" },
			t3 = {}, -- Disallowed in v1 (see WATER_ALLOWED_TIERS)
			t4 = {},
		},
	},
}

-- =============================================================================
-- CONSTRUCTORS
-- =============================================================================
-- Schema:
--   Config.CONSTRUCTORS[faction][branch] = {
--       t2 = { "<t2_con>" },
--       t3 = { "<optional_future_t3_con>" },
--       t4 = { "<optional_future_t4_con>" },
--       keepT2Constructor = false, -- Set true if a future T3/T4 con cannot build T2 structures
--   }
--
-- Resolution walks downward from `targetTier` -> `t2` and spawns the first
-- loaded candidate. If a T3/T4 constructor resolves AND `keepT2Constructor` is
-- true (either globally on `CONSTRUCTORS.keepT2Constructor` or on the branch),
-- the `t2` constructor is spawned alongside it.
Config.CONSTRUCTORS = {
	keepT2Constructor = true,
	arm = {
		bots = {
			t2 = { "armack" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		vehicles = {
			t2 = { "armacv" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		air = {
			t2 = { "armaca" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		sea = {
			t2 = { "armacsub" },
			t3 = {},
			t4 = {},
			keepT2Constructor = false,
		},
	},
	cor = {
		bots = {
			t2 = { "corack" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		vehicles = {
			t2 = { "coracv" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		air = {
			t2 = { "coraca" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		sea = {
			t2 = { "coracsub" },
			t3 = {},
			t4 = {},
			keepT2Constructor = false,
		},
	},
	leg = {
		bots = {
			t2 = { "legack" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		vehicles = {
			t2 = { "legacv" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		air = {
			t2 = { "legaca" },
			t3 = { "zzz_eco_t3_constructor" },
			t4 = {},
			keepT2Constructor = true,
		},
		sea = {
			t2 = { "leganavyconsub" },
			t3 = {},
			t4 = {},
			keepT2Constructor = false,
		},
	},
}

-- =============================================================================
-- ECONOMY BLUEPRINTS (ecoScale = 1.0 baseline)
-- =============================================================================
-- Entry schema for every role list (`mex`, `power`, `converter`, `nano`,
-- `storage`, `metalStorage`, `energyStorage`):
--   {
--       id           = "<optional tag for converter matchPowerId pairing>",
--       matchPowerId = "<optional power id this converter entry pairs with>",
--       units        = { "<custom_unit_id>" } OR { { arm = "...", cor = "...", leg = "..." } },
--       baseCount    = <number at ecoScale = 1.0>,
--       minCount     = <minimum count after scaling>,
--       role         = "mex" | "power" | "converter" | "nano" | "storage",
--       volatile     = <true for explosive reactors needing rear spacing>,
--       water        = <true for underwater / floating naval structures>,
--       energyMake   = <fallback E/s if UnitDefs[id].energyMake is unavailable>,
--       energyDraw   = <fallback E/s draw if customParams.energyconv_capacity is unavailable>,
--   }
--
-- Storage behavior:
--   The gadget checks `storage` (combined metal+energy vaults) first. If none
--   is loaded (e.g. T2 or stock-only T3), it spawns both `metalStorage` and
--   `energyStorage`.
Config.ECONOMY = {
	-- -------------------------------------------------------------------------
	-- T2 LAND (1.0x baseline)
	-- 3 T2 Moho, 1 T2 Fusion (~1000-1100 E/s), 1 T2 Converter (600 E/s),
	-- 1 custom T2 Nano (WT 600) or 2 stock Nanos (WT 200 each), 1 M + 1 E store.
	-- -------------------------------------------------------------------------
	t2_land = {
		mex = {
			{
				units = { { arm = "armmoho", cor = "cormoho", leg = "legmoho" } },
				baseCount = 3,
				minCount = 1,
				role = "mex",
			},
		},
		power = {
			{
				id = "stock_t2_fus",
				units = { { arm = "armfus", cor = "corfus", leg = "legfus" } },
				baseCount = 1,
				minCount = 1,
				role = "power",
				volatile = true,
				energyMake = 1000,
			},
		},
		converter = {
			{
				matchPowerId = "stock_t2_fus",
				units = { { arm = "armmmkr", cor = "cormmkr", leg = "legadveconv" } },
				baseCount = 1,
				minCount = 0,
				role = "converter",
				energyDraw = 600,
			},
		},
		nano = {
			{
				units = { "zzz_eco_t2_nano_turret" },
				baseCount = 1,
				minCount = 1,
				role = "nano",
			},
			{
				units = { { arm = "armnanotc", cor = "cornanotc", leg = "legnanotc" } },
				baseCount = 2,
				minCount = 1,
				role = "nano",
			},
		},
		storage = {},
		metalStorage = {
			{
				units = { { arm = "armmstor", cor = "cormstor", leg = "legmstor" } },
				baseCount = 1,
				minCount = 1,
				role = "storage",
			},
		},
		energyStorage = {
			{
				units = { { arm = "armestor", cor = "corestor", leg = "legestor" } },
				baseCount = 1,
				minCount = 1,
				role = "storage",
			},
		},
		stockpile = {
			metal = 2500,
			energy = 6000,
		},
	},

	-- -------------------------------------------------------------------------
	-- T2 WATER (1.0x baseline — pure-water Sea starts; nano entry also reused
	-- for floating shipyard nanos on T2 Coastal Sea starts).
	-- -------------------------------------------------------------------------
	t2_water = {
		mex = {
			{
				units = { { arm = "armuwmme", cor = "coruwmme", leg = "leganavalmex" } },
				baseCount = 3,
				minCount = 1,
				role = "mex",
				water = true,
			},
		},
		power = {
			{
				id = "stock_t2_uwfus",
				units = { { arm = "armuwfus", cor = "coruwfus", leg = "leganavalfusion" } },
				baseCount = 1,
				minCount = 1,
				role = "power",
				volatile = true,
				water = true,
				energyMake = 1000,
			},
		},
		converter = {
			{
				matchPowerId = "stock_t2_uwfus",
				units = { { arm = "armuwmmm", cor = "coruwmmm", leg = "leganavaleconv" } },
				baseCount = 1,
				minCount = 0,
				role = "converter",
				water = true,
				energyDraw = 600,
			},
		},
		nano = {
			{
				units = { { arm = "armnanotcplat", cor = "cornanotcplat", leg = "legnanotcplat" } },
				baseCount = 2,
				minCount = 1,
				role = "nano",
				water = true,
			},
		},
		storage = {},
		metalStorage = {
			{
				units = { { arm = "armuwadvms", cor = "coruwadvms", leg = "leguwmstore" } },
				baseCount = 1,
				minCount = 1,
				role = "storage",
				water = true,
			},
		},
		energyStorage = {
			{
				units = { { arm = "armuwadves", cor = "coruwadves", leg = "leguwestore" } },
				baseCount = 1,
				minCount = 1,
				role = "storage",
				water = true,
			},
		},
		stockpile = {
			metal = 2500,
			energy = 6000,
		},
	},

	-- -------------------------------------------------------------------------
	-- T3 LAND (1.0x baseline — land-only in v1)
	-- Automatically upgrades to custom `zzz_eco_t3_*` units when enabled, and
	-- falls back cleanly to stock BAR AFUS + Moho + T2 Converters/Nanos.
	-- -------------------------------------------------------------------------
	t3_land = {
		mex = {
			{
				units = { "zzz_eco_t3_metal_extractor" },
				baseCount = 4,
				minCount = 1,
				role = "mex",
			},
			{
				units = { { arm = "armmoho", cor = "cormoho", leg = "legmoho" } },
				baseCount = 4,
				minCount = 1,
				role = "mex",
			},
		},
		power = {
			{
				id = "custom_t3_fus",
				units = { "zzz_eco_t3_fusion_reactor" },
				baseCount = 1,
				minCount = 1,
				role = "power",
				volatile = true,
				energyMake = 14000,
			},
			{
				id = "stock_afus",
				units = { { arm = "armafus", cor = "corafus", leg = "legafus" } },
				baseCount = 2,
				minCount = 1,
				role = "power",
				volatile = true,
				energyMake = 3000,
			},
		},
		converter = {
			-- Paired with Custom T3 Fusion (+14,000 E/s -> 3 x 3,500 = 10,500 E/s draw)
			{
				matchPowerId = "custom_t3_fus",
				units = { "zzz_eco_t3_energy_converter" },
				baseCount = 3,
				minCount = 0,
				role = "converter",
				energyDraw = 3500,
			},
			-- If Custom T3 Fusion is enabled without Custom T3 Converter, use stock T2 Converters
			{
				matchPowerId = "custom_t3_fus",
				units = { { arm = "armmmkr", cor = "cormmkr", leg = "legadveconv" } },
				baseCount = 14,
				minCount = 0,
				role = "converter",
				energyDraw = 600,
			},
			-- Paired with Stock AFUS (2 x 3,000 = 6,000 E/s -> 6 x 600 = 3,600 E/s draw)
			{
				matchPowerId = "stock_afus",
				units = { { arm = "armmmkr", cor = "cormmkr", leg = "legadveconv" } },
				baseCount = 6,
				minCount = 0,
				role = "converter",
				energyDraw = 600,
			},
			-- Universal fallback
			{
				units = { { arm = "armmmkr", cor = "cormmkr", leg = "legadveconv" } },
				baseCount = 6,
				minCount = 0,
				role = "converter",
				energyDraw = 600,
			},
		},
		nano = {
			{
				units = { "zzz_eco_t3_nano_spire" },
				baseCount = 2,
				minCount = 1,
				role = "nano",
			},
			{
				units = { "zzz_eco_t2_nano_turret" },
				baseCount = 3,
				minCount = 1,
				role = "nano",
			},
			{
				units = { { arm = "armnanotc", cor = "cornanotc", leg = "legnanotc" } },
				baseCount = 6,
				minCount = 1,
				role = "nano",
			},
		},
		storage = {
			{
				units = { "zzz_eco_t3_resource_vault" },
				baseCount = 1,
				minCount = 1,
				role = "storage",
			},
		},
		metalStorage = {
			{
				units = { { arm = "armmstor", cor = "cormstor", leg = "legmstor" } },
				baseCount = 2,
				minCount = 1,
				role = "storage",
			},
		},
		energyStorage = {
			{
				units = { { arm = "armestor", cor = "corestor", leg = "legestor" } },
				baseCount = 2,
				minCount = 1,
				role = "storage",
			},
		},
		stockpile = {
			metal = 8000,
			energy = 25000,
		},
	},

	-- -------------------------------------------------------------------------
	-- T4 LAND (1.0x baseline — land-only in v1)
	-- Uses custom `zzz_eco_t4_*` suite with clean fallback cascade to T3/stock.
	-- -------------------------------------------------------------------------
	t4_land = {
		mex = {
			{
				units = { "zzz_eco_t3_metal_extractor" },
				baseCount = 4,
				minCount = 1,
				role = "mex",
			},
			{
				units = { { arm = "armmoho", cor = "cormoho", leg = "legmoho" } },
				baseCount = 4,
				minCount = 1,
				role = "mex",
			},
		},
		power = {
			{
				id = "custom_t4_singularity",
				units = { "zzz_eco_t4_singularity_reactor" },
				baseCount = 1,
				minCount = 1,
				role = "power",
				volatile = true,
				energyMake = 70000,
			},
			{
				id = "custom_t3_fus",
				units = { "zzz_eco_t3_fusion_reactor" },
				baseCount = 2,
				minCount = 1,
				role = "power",
				volatile = true,
				energyMake = 14000,
			},
			{
				id = "stock_afus",
				units = { { arm = "armafus", cor = "corafus", leg = "legafus" } },
				baseCount = 4,
				minCount = 1,
				role = "power",
				volatile = true,
				energyMake = 3000,
			},
		},
		converter = {
			-- Paired with T4 Singularity (+70,000 E/s -> 3 x 17,500 = 52,500 E/s draw)
			{
				matchPowerId = "custom_t4_singularity",
				units = { "zzz_eco_t4_matter_synthesizer" },
				baseCount = 3,
				minCount = 0,
				role = "converter",
				energyDraw = 17500,
			},
			{
				matchPowerId = "custom_t4_singularity",
				units = { "zzz_eco_t3_energy_converter" },
				baseCount = 12,
				minCount = 0,
				role = "converter",
				energyDraw = 3500,
			},
			-- Paired with T3 Fusion fallback (2 x 14,000 = 28,000 E/s -> 6 x 3,500 = 21,000 E/s)
			{
				matchPowerId = "custom_t3_fus",
				units = { "zzz_eco_t3_energy_converter" },
				baseCount = 6,
				minCount = 0,
				role = "converter",
				energyDraw = 3500,
			},
			-- Paired with Stock AFUS fallback (4 x 3,000 = 12,000 E/s -> 12 x 600 = 7,200 E/s)
			{
				matchPowerId = "stock_afus",
				units = { { arm = "armmmkr", cor = "cormmkr", leg = "legadveconv" } },
				baseCount = 12,
				minCount = 0,
				role = "converter",
				energyDraw = 600,
			},
			-- Universal fallback (capped automatically by 80% energy-stall guard)
			{
				units = { { arm = "armmmkr", cor = "cormmkr", leg = "legadveconv" } },
				baseCount = 12,
				minCount = 0,
				role = "converter",
				energyDraw = 600,
			},
		},
		nano = {
			{
				units = { "zzz_eco_t4_nano_array" },
				baseCount = 2,
				minCount = 1,
				role = "nano",
			},
			{
				units = { "zzz_eco_t3_nano_spire" },
				baseCount = 3,
				minCount = 1,
				role = "nano",
			},
			{
				units = { "zzz_eco_t2_nano_turret" },
				baseCount = 4,
				minCount = 1,
				role = "nano",
			},
			{
				units = { { arm = "armnanotc", cor = "cornanotc", leg = "legnanotc" } },
				baseCount = 6,
				minCount = 1,
				role = "nano",
			},
		},
		storage = {
			{
				units = { "zzz_eco_t4_quantum_vault" },
				baseCount = 1,
				minCount = 1,
				role = "storage",
			},
			{
				units = { "zzz_eco_t3_resource_vault" },
				baseCount = 2,
				minCount = 1,
				role = "storage",
			},
		},
		metalStorage = {
			{
				units = { { arm = "armmstor", cor = "cormstor", leg = "legmstor" } },
				baseCount = 3,
				minCount = 1,
				role = "storage",
			},
		},
		energyStorage = {
			{
				units = { { arm = "armestor", cor = "corestor", leg = "legestor" } },
				baseCount = 3,
				minCount = 1,
				role = "storage",
			},
		},
		stockpile = {
			metal = 25000,
			energy = 100000,
		},
	},
}

-- =============================================================================
-- RUNTIME RESOLUTION HELPERS
-- =============================================================================

-- Custom factions use the live commander, since the lobby side can still be
-- Armada after a pregame switch. Share the stock scale, placement and optional
-- high-tier economy. Replace only the per-faction parts of each blueprint.
Config.CUSTOM_COMMANDERS = {}

local function registerFaction(key, commander, branches, land, water)
	Config.CUSTOM_COMMANDERS[commander] = key
	Config.FACTORIES[key] = {}
	Config.CONSTRUCTORS[key] = {}
	for branch, units in pairs(branches) do
		Config.FACTORIES[key][branch] = {
			t1 = { units[1] }, t2 = { units[2] }, t3 = { units[3] }, t4 = {},
		}
		Config.CONSTRUCTORS[key][branch] = {
			t2 = { units.builder },
			t3 = branch == "sea" and {} or { "zzz_eco_t3_constructor" },
		}
	end

	for name, blueprint in pairs(Config.ECONOMY) do
		local sea = name == "t2_water"
		local eco = sea and water or land
		for _, role in ipairs({ "mex", "power", "converter", "nano" }) do
			for _, entry in ipairs(blueprint[role]) do
				local choices = entry.units[1]
				if type(choices) == "table" and choices.arm then
					choices[key] = eco[role]
					-- Match the output of the stock power tier with smaller
					-- reactors. Underwater converters use the basic model.
					local count
					if role == "power" then
						count = math.floor(entry.baseCount * entry.energyMake / eco.energyMake + 0.5)
					elseif role == "converter" and sea then
						count = eco.converters
					end
					if count then
						entry.counts = entry.counts or {}
						entry.counts[key] = count
					end
				end
			end
		end
		-- Combined faction depots follow optional shared vaults and precede
		-- separate stock metal and energy stores.
		table.insert(blueprint.storage, {
			units = { { [key] = eco.storage } }, role = "storage", water = sea,
			-- Size smaller depots for the same opening metal, even away from mex spots.
			baseCount = math.ceil(blueprint.stockpile.metal / Config.PLACEMENT.STOCKPILE_STORAGE_CLAMP_RATIO / eco.metalStorage),
			minCount = 1,
		})
	end
end

registerFaction("column", "zzz_column_marshal", {
	bots = { "zzz_column_barracks", "zzz_column_arsenal", "zzz_column_foundry", builder = "zzz_column_engineer" },
	vehicles = { "zzz_column_motor_pool", "zzz_column_arsenal", "zzz_column_foundry", builder = "zzz_column_engineer" },
	air = { "zzz_column_airstrip", "zzz_column_aerodrome", "zzz_column_foundry", builder = "zzz_column_air_forge" },
	sea = { "zzz_column_wharf", "zzz_column_drydock", builder = "zzz_column_sea_salvager" },
}, {
	mex = "zzz_column_base_moho", power = "zzz_column_base_reactor", energyMake = 750,
	converter = "zzz_column_strat_bazaar", nano = "zzz_column_base_nano", storage = "zzz_column_base_depot", metalStorage = 1500,
}, {
	mex = "zzz_column_base_moho", power = "zzz_column_base_turbine", energyMake = 1000,
	converter = "zzz_column_strat_still", converters = 8, storage = "zzz_column_base_depot", metalStorage = 1500,
	nano = "armnanotcplat", -- The Column has no floating construction turret.
})

registerFaction("votive", "zzz_votive_commander", {
	bots = { "zzz_votive_chapel", "zzz_votive_forge", "zzz_votive_basilica", builder = "zzz_votive_prelate" },
	vehicles = { "zzz_votive_arsenal", "zzz_votive_forge", "zzz_votive_basilica", builder = "zzz_votive_prelate" },
	air = { "zzz_votive_spire", "zzz_votive_aerie", "zzz_votive_basilica", builder = "zzz_votive_archon" },
	sea = { "zzz_votive_dock", "zzz_votive_harbor", builder = "zzz_votive_bishop" },
}, {
	mex = "zzz_votive_moho", power = "zzz_votive_reactor", energyMake = 600,
	converter = "zzz_votive_mint", nano = "zzz_votive_scribe", storage = "zzz_votive_vault", metalStorage = 1500,
}, {
	mex = "zzz_votive_moho", power = "zzz_votive_current", energyMake = 700,
	converter = "zzz_votive_mill", converters = 8, nano = "zzz_votive_anchor", storage = "zzz_votive_font", metalStorage = 1500,
})

-- A single pressure-rated yard serves walkers, vehicles and submarines.
local pelagicEconomy = {
	mex = "zzz_pelagic_moho", power = "zzz_pelagic_fusion", energyMake = 1000,
	converter = "zzz_pelagic_refinery", converters = 1, nano = "zzz_pelagic_nano",
	storage = "zzz_pelagic_storage", metalStorage = 3000,
}
registerFaction("pelagic", "zzz_pelagic_commander", {
	bots = { "zzz_pelagic_yard", "zzz_pelagic_advanced", "zzz_pelagic_gantry", builder = "zzz_pelagic_architect" },
	vehicles = { "zzz_pelagic_yard", "zzz_pelagic_advanced", "zzz_pelagic_gantry", builder = "zzz_pelagic_architect" },
	air = { "zzz_pelagic_air", "zzz_pelagic_air2", "zzz_pelagic_gantry", builder = "zzz_pelagic_architect" },
	sea = { "zzz_pelagic_yard", "zzz_pelagic_advanced", builder = "zzz_pelagic_architect" },
}, pelagicEconomy, pelagicEconomy)

registerFaction("union", "zzz_union_foreman", {
	bots = { "zzz_union_lab", "zzz_union_alab", "zzz_union_shltx", builder = "zzz_union_ack" },
	vehicles = { "zzz_union_vp", "zzz_union_avp", "zzz_union_shltx", builder = "zzz_union_acv" },
	air = { "zzz_union_ap", "zzz_union_aap", "zzz_union_shltx", builder = "zzz_union_aca" },
	sea = { "zzz_union_sy", "zzz_union_asy", builder = "zzz_union_acsub" },
}, {
	mex = "zzz_union_moho", power = "zzz_union_fus", energyMake = 750,
	converter = "zzz_union_mmkr", nano = "zzz_union_nanotc", storage = "zzz_union_mstor", metalStorage = 3000,
}, {
	mex = "zzz_union_uwmme", power = "zzz_union_uwfus", energyMake = 1200,
	converter = "zzz_union_uwmmm", converters = 1, nano = "zzz_union_nanotcplat", storage = "zzz_union_uwms", metalStorage = 3000,
})

local function extractDefID(ud)
	if type(ud) == "table" then
		return ud.id
	elseif type(ud) == "number" then
		return ud
	end
	return nil
end

-- Resolve a single unit name or faction-keyed table `{ arm=..., cor=..., leg=... }`
-- into a concrete lowercase unit name string.
local function resolveCandidateName(candidate, faction)
	if type(candidate) == "string" then
		return candidate
	elseif type(candidate) == "table" then
		local f = faction or Config.DEFAULT_FACTION
		local picked = candidate[f] or candidate[Config.DEFAULT_FACTION]
		if type(picked) == "string" then
			return picked
		end
	end
	return nil
end

-- Resolve the first loaded unitDefID from `candidates` against `unitDefNames`.
-- Accepts:
--   - a string unit name (e.g. "armalab")
--   - an array of strings (e.g. { "zzz_custom_lab", "armalab" })
--   - an array containing faction-keyed tables (e.g. { { arm = "armmoho", cor = "cormoho", leg = "legmoho" } })
-- Returns: unitDefID (number or nil), unitName (string or nil).
function Config.resolveFirstUnitDefID(candidates, unitDefNames, faction)
	local udNames = unitDefNames or UnitDefNames
	if not udNames or not candidates then
		return nil, nil
	end

	if type(candidates) == "string" then
		local defID = extractDefID(udNames[candidates])
		if defID then
			return defID, candidates
		end
		return nil, nil
	end

	if type(candidates) ~= "table" then
		return nil, nil
	end

	-- Support passing a single faction-keyed table directly.
	if candidates.arm or candidates.cor or candidates.leg then
		local name = resolveCandidateName(candidates, faction)
		if name then
			local defID = extractDefID(udNames[name])
			if defID then
				return defID, name
			end
		end
		return nil, nil
	end

	for i = 1, #candidates do
		local name = resolveCandidateName(candidates[i], faction)
		if name then
			local defID = extractDefID(udNames[name])
			if defID then
				return defID, name
			end
		end
	end

	return nil, nil
end

-- Resolve the first matching economy blueprint entry from an ordered list.
-- If `matchPowerId` is provided, tries entries matching `entry.matchPowerId == matchPowerId`
-- first, then falls back to entries with `entry.matchPowerId == nil`.
-- Returns: entry (table or nil), defID (number or nil), unitName (string or nil).
function Config.resolveEconomyEntry(entries, unitDefNames, faction, matchPowerId)
	if type(entries) ~= "table" then
		return nil, nil, nil
	end

	if matchPowerId then
		for i = 1, #entries do
			local entry = entries[i]
			if entry and entry.matchPowerId == matchPowerId then
				local defID, unitName = Config.resolveFirstUnitDefID(entry.units, unitDefNames, faction)
				if defID then
					return entry, defID, unitName
				end
			end
		end
	end

	for i = 1, #entries do
		local entry = entries[i]
		if entry and entry.matchPowerId == nil then
			local defID, unitName = Config.resolveFirstUnitDefID(entry.units, unitDefNames, faction)
			if defID then
				return entry, defID, unitName
			end
		end
	end

	-- Last-resort scan if all entries carried a matchPowerId that didn't match.
	for i = 1, #entries do
		local entry = entries[i]
		if entry then
			local defID, unitName = Config.resolveFirstUnitDefID(entry.units, unitDefNames, faction)
			if defID then
				return entry, defID, unitName
			end
		end
	end

	return nil, nil, nil
end

-- Detect faction from a live commander's unitDef.name.
function Config.detectFaction(commanderName)
	if type(commanderName) == "string" then
		local lower = string.lower(commanderName)
		if Config.CUSTOM_COMMANDERS[lower] then return Config.CUSTOM_COMMANDERS[lower] end
		for faction, prefix in pairs(Config.FACTION_PREFIXES) do
			if string.sub(lower, 1, #prefix) == prefix then
				return faction
			end
		end
	end
	return Config.DEFAULT_FACTION
end

-- Return the cumulative factory tier list from `t1` up through `targetTier`.
-- Example: getFactoryTierLadder("t3") -> { "t1", "t2", "t3" }
function Config.getFactoryTierLadder(targetTier)
	local result = {}
	for i = 1, #Config.FACTORY_TIER_ORDER do
		local t = Config.FACTORY_TIER_ORDER[i]
		result[#result + 1] = t
		if t == targetTier then
			break
		end
	end
	return result
end

return Config
