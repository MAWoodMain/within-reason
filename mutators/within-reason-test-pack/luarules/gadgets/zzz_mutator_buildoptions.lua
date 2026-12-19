local gadget = gadget

function gadget:GetInfo()
	return {
		name = "Within Reason Custom Mutator Build Options",
		desc = "Registers custom mutator units and buildings via GG.DynamicBuildOptions",
		author = "Within Reason Custom Pack",
		date = "2026.12.18",
		license = "GNU GPL, v2 or later",
		layer = 1,
		enabled = true,
	}
end

if not gadgetHandler:IsSyncedCode() then
	return
end

local BUILD_MAP = {
	zzz_test_arc_spire = {
		"armcom", "corcom", "legcom",
		"armck", "corck", "legck",
		"armcv", "corcv", "legcv",
		"armca", "corca", "legca",
		"armack", "corack", "legack",
		"armacv", "coracv", "legacv",
	},
	zzz_test_rail_bastion = {
		"armcom", "corcom", "legcom",
		"armck", "corck", "legck",
		"armcv", "corcv", "legcv",
		"armca", "corca", "legca",
		"armack", "corack", "legack",
		"armacv", "coracv", "legacv",
	},
	zzz_test_prism_tank = {
		"armcom", "corcom", "legcom",
		"armvp", "corvp", "legvp",
		"armavp", "coravp", "legavp",
		"armlab", "corlab", "leglab",
	},
	zzz_test_sky_striker = {
		"armcom", "corcom", "legcom",
		"armap", "corap", "legap",
		"armaap", "coraap", "legaap",
	},
}

function gadget:Initialize()
	if not GG.DynamicBuildOptions or not GG.DynamicBuildOptions.Add then
		Spring.Log("zzz_mutator_buildoptions", LOG.WARNING, "GG.DynamicBuildOptions.Add unavailable")
		return
	end
	for builtName, builders in pairs(BUILD_MAP) do
		local builtDef = UnitDefNames[builtName]
		if builtDef then
			for _, builderName in ipairs(builders) do
				local builderDef = UnitDefNames[builderName]
				if builderDef then
					GG.DynamicBuildOptions.Add(builtDef.id, builderDef.id)
				end
			end
		end
	end
end
