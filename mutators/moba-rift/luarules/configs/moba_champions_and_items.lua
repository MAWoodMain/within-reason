-- Pure, dependency-free Lua 5.1 configuration for BAR MOBA Mode Champions,
-- D-Gun Ultimate scaling/mitigation, Recall, and Fountain Item Shop.
-- Loadable from both synced LuaRules and unsynced LuaUI via:
--   VFS.Include("luarules/configs/moba_champions_and_items.lua")

return {
	-- D-Gun Ultimate ("R") parameters
	dgunUnlockLevel = 4,
	dgunLevelScalePerLevel = 0.14,
	dgunMitigation = {
		structure = 0.15,
		epic = 0.40,
		minion = 0.75,
		commander = 1.0,
	},

	-- Recall ("B") channel duration
	recallChannelSeconds = 6.0,

	-- Fountain Item Shop parameters
	shopMaxSlots = 6,
	shopSellRefundRatio = 0.70,
	shopFountainBonusRadius = 80,

	-- Custom command IDs (above 34000 to avoid BAR conflicts)
	commandIds = {
		q = 34501,
		w = 34502,
		recall = 34503,
	},

	-- Aggregated stat caps (applied to combined modifiers)
	caps = {
		maxSpeedMult = 1.85,
		minReloadMult = 0.48,
		maxDamageMult = 2.40,
		maxRangeMult = 1.45,
		maxHealthMult = 2.60,
		minCdrMult = 0.55,
	},

	-- Ordered Champion Class IDs
	classOrder = {
		"marksman",
		"juggernaut",
		"mage",
		"support",
	},

	-- Champion Class definitions
	classes = {
		marksman = {
			id = "marksman",
			name = "Marksman",
			shortTag = "ADC",
			role = "Ranged Carry",
			color = { 0.96, 0.42, 0.22 },
			description = "Long-range precision carry with amplified firepower and reach at the cost of max HP.",
			statSummary = "+18% Range, +15% Damage, +8% Speed, -15% Max HP",
			stats = {
				rangeMult = 1.18,
				damageMult = 1.15,
				speedMult = 1.08,
				healthMult = 0.85,
			},
			abilities = {
				q = {
					id = "overclock",
					name = "Overclock",
					shortName = "OVC",
					cooldown = 10.0,
					manaCost = 140,
					duration = 4.5,
					kind = "buff",
					reloadMult = 0.62,
					description = "Overcharge weapons for -38% reload time for 4.5s.",
				},
				w = {
					id = "tactical_dash",
					name = "Tactical Dash",
					shortName = "DSH",
					cooldown = 14.0,
					manaCost = 180,
					duration = 2.2,
					kind = "buff",
					speedMult = 1.85,
					description = "Boost movement speed by +85% for 2.2s.",
				},
			},
		},

		juggernaut = {
			id = "juggernaut",
			name = "Juggernaut",
			shortTag = "TNK",
			role = "Frontline Bruiser",
			color = { 0.86, 0.66, 0.24 },
			description = "Heavily armored brawler with massive durability, passive HP regen, and close-quarters control.",
			statSummary = "+35% Max HP, +25 HP/s, -5% Range, -5% Speed",
			stats = {
				healthMult = 1.35,
				hpRegenFlat = 25,
				rangeMult = 0.95,
				speedMult = 0.95,
			},
			abilities = {
				q = {
					id = "seismic_slam",
					name = "Seismic Slam",
					shortName = "SLM",
					cooldown = 10.0,
					manaCost = 150,
					kind = "aoe_damage_slow",
					damage = 440,
					levelScale = 0.14,
					radius = 240,
					slowPct = 0.35,
					slowMult = 0.65,
					slowDuration = 2.5,
					description = "Deal 440 (+14%/lvl) AoE damage and slow enemies by 35% for 2.5s in a 240-elmo radius.",
				},
				w = {
					id = "iron_bastion",
					name = "Iron Bastion",
					shortName = "BST",
					cooldown = 16.0,
					manaCost = 200,
					duration = 3.5,
					kind = "buff",
					damageReduction = 0.45,
					speedMult = 1.20,
					description = "Gain 45% damage reduction and +20% speed for 3.5s.",
				},
			},
		},

		mage = {
			id = "mage",
			name = "Battle Mage",
			shortTag = "MGE",
			role = "Arcane Caster",
			color = { 0.48, 0.42, 0.98 },
			description = "High-mana spellcaster with rapid cycling, plasma AoE bursts, and a wall-crossing blink.",
			statSummary = "+450 Max Mana, +18 Mana/s, -18% Reload, -12% Max HP",
			stats = {
				manaStorageFlat = 450,
				manaRegenFlat = 18,
				reloadMult = 0.82,
				healthMult = 0.88,
			},
			abilities = {
				q = {
					id = "arcane_nova",
					name = "Arcane Nova",
					shortName = "NVA",
					cooldown = 9.0,
					manaCost = 180,
					kind = "aoe_damage",
					damage = 500,
					levelScale = 0.15,
					radius = 290,
					description = "Unleash a 500 (+15%/lvl) AoE plasma burst in a 290-elmo radius.",
				},
				w = {
					id = "phase_blink",
					name = "Phase Blink",
					shortName = "BLK",
					cooldown = 15.0,
					manaCost = 220,
					kind = "blink",
					distance = 260,
					crossesWalls = true,
					description = "Instantly blink 260 elmos forward along facing direction, crossing walls.",
				},
			},
		},

		support = {
			id = "support",
			name = "Vanguard Support",
			shortTag = "SUP",
			role = "Tactical Enchanter",
			color = { 0.20, 0.84, 0.68 },
			description = "Protective enchanter with bonus vision wards, allied nano-healing, and defensive team barriers.",
			statSummary = "+15% Max HP, +15 Mana/s, +1 Max Ward (4), -10% Damage",
			stats = {
				healthMult = 1.15,
				manaRegenFlat = 15,
				extraMaxWards = 1,
				damageMult = 0.90,
			},
			abilities = {
				q = {
					id = "nano_mend_pulse",
					name = "Nano-Mend Pulse",
					shortName = "MND",
					cooldown = 11.0,
					manaCost = 160,
					kind = "ally_heal",
					healMaxHpPct = 0.20,
					radius = 450,
					description = "Heal self and allied Commanders within 450 elmos for +20% max HP.",
				},
				w = {
					id = "aegis_barrier",
					name = "Aegis Barrier",
					shortName = "AGS",
					cooldown = 16.0,
					manaCost = 200,
					duration = 3.5,
					kind = "ally_buff",
					radius = 420,
					damageReduction = 0.35,
					speedMult = 1.25,
					description = "Grant self and allied Commanders within 420 elmos 35% damage reduction and +25% speed for 3.5s.",
				},
			},
		},
	},

	-- Ordered Fountain Shop Item IDs (3x3 grid)
	itemOrder = {
		"boots_swift",
		"infinity_core",
		"rapid_coil",
		"titan_plate",
		"mana_reactor",
		"siege_optics",
		"vampiric_siphon",
		"aegis_cloak",
		"oracle_sweeper",
	},

	-- Fountain Shop Item catalog
	items = {
		boots_swift = {
			id = "boots_swift",
			name = "Strider Boots",
			shortName = "BTS",
			cost = 350,
			unique = true,
			consumable = false,
			category = "mobility",
			color = { 0.32, 0.78, 0.96 },
			summary = "+22% Move Speed, +25% Turn Rate",
			stats = {
				speedBonus = 0.22,
				turnRateBonus = 0.25,
			},
		},

		infinity_core = {
			id = "infinity_core",
			name = "Infinity Core",
			shortName = "INF",
			cost = 1050,
			unique = false,
			consumable = false,
			category = "offense",
			color = { 0.96, 0.36, 0.24 },
			summary = "+28% Weapon Damage",
			stats = {
				damageBonus = 0.28,
			},
		},

		rapid_coil = {
			id = "rapid_coil",
			name = "Rapid-Fire Coil",
			shortName = "RPD",
			cost = 950,
			unique = false,
			consumable = false,
			category = "offense",
			color = { 0.98, 0.76, 0.20 },
			summary = "-20% Weapon Reload Time",
			stats = {
				reloadMult = 0.80,
			},
		},

		titan_plate = {
			id = "titan_plate",
			name = "Titan Plating",
			shortName = "TTN",
			cost = 950,
			unique = false,
			consumable = false,
			category = "defense",
			color = { 0.34, 0.82, 0.44 },
			summary = "+35% Max HP, +18 HP/s Regen",
			stats = {
				healthBonus = 0.35,
				hpRegenFlat = 18,
			},
		},

		mana_reactor = {
			id = "mana_reactor",
			name = "Arcane Reactor",
			shortName = "ARC",
			cost = 800,
			unique = false,
			consumable = false,
			category = "utility",
			color = { 0.38, 0.56, 0.98 },
			summary = "+600 Max Mana, +25 Mana/s, -18% Q/W/R CD",
			stats = {
				manaStorageFlat = 600,
				manaRegenFlat = 25,
				cdrMult = 0.82,
			},
		},

		siege_optics = {
			id = "siege_optics",
			name = "Sniper Optics",
			shortName = "OPT",
			cost = 1100,
			unique = true,
			consumable = false,
			category = "offense",
			color = { 0.94, 0.52, 0.82 },
			summary = "+20% Weapon Range, +150 Sight Radius",
			stats = {
				rangeBonus = 0.20,
				sightBonus = 150,
			},
		},

		vampiric_siphon = {
			id = "vampiric_siphon",
			name = "Nano-Siphon",
			shortName = "SPH",
			cost = 1000,
			unique = true,
			consumable = false,
			category = "offense",
			color = { 0.86, 0.18, 0.38 },
			summary = "+12% Weapon Damage, 15% Lifesteal",
			stats = {
				damageBonus = 0.12,
				lifestealPct = 0.15,
			},
		},

		aegis_cloak = {
			id = "aegis_cloak",
			name = "Phantom Cloak",
			shortName = "CLK",
			cost = 850,
			unique = true,
			consumable = false,
			category = "defense",
			color = { 0.62, 0.44, 0.94 },
			summary = "+15% Speed, Unlocks Tactical Cloak (20 Mana/s)",
			stats = {
				speedBonus = 0.15,
				enableCloak = true,
				cloakCost = 20,
			},
		},

		oracle_sweeper = {
			id = "oracle_sweeper",
			name = "Oracle Sweeper",
			shortName = "SWP",
			cost = 100,
			unique = false,
			consumable = true,
			category = "utility",
			color = { 0.96, 0.86, 0.34 },
			summary = "10s Pulse: Reveals & Destroys Enemy Wards (600r, +30g)",
			stats = {
				sweeperDuration = 10.0,
				sweeperRadius = 600,
				wardKillBounty = 30,
			},
		},
	},

	-- Deterministic 6-slot AI bot build paths per Champion Class
	botBuildPaths = {
		marksman = {
			"boots_swift",
			"infinity_core",
			"rapid_coil",
			"siege_optics",
			"vampiric_siphon",
			"infinity_core",
		},
		juggernaut = {
			"boots_swift",
			"titan_plate",
			"vampiric_siphon",
			"titan_plate",
			"aegis_cloak",
			"infinity_core",
		},
		mage = {
			"boots_swift",
			"mana_reactor",
			"infinity_core",
			"rapid_coil",
			"mana_reactor",
			"aegis_cloak",
		},
		support = {
			"boots_swift",
			"mana_reactor",
			"titan_plate",
			"aegis_cloak",
			"siege_optics",
			"titan_plate",
		},
	},
}
