function gadget:GetInfo()
	return {
		name = "Hell Raptors - Faction Builders",
		desc = "Share advanced economy with extra factions",
		author = "Within Reason",
		layer = 1, -- before the economy gadget removes extractors
		enabled = true,
	}
end

local registry = "luarules/configs/zzz_tier_start_config.lua"
if not gadgetHandler:IsSyncedCode() or not VFS.FileExists(registry) then return false end

function gadget:Initialize()
	local config = VFS.Include(registry)
	local apex = UnitDefNames.zzz_eco_t3_constructor
	local buildings = {}
	for id, def in pairs(UnitDefs) do
		if def.isBuilding and def.name:match("^zzz_eco_t[34]_") then
			buildings[#buildings + 1] = id
		end
	end
	table.sort(buildings)
	for commander, faction in pairs(config.CUSTOM_COMMANDERS) do
		if UnitDefNames[commander] then
			-- Several branches can share the same gantry or constructor.
			local seen = {}
			for _, branch in ipairs({ "bots", "vehicles", "air" }) do
				local builder = UnitDefNames[config.CONSTRUCTORS[faction][branch].t2[1]]
				local gantry = UnitDefNames[config.FACTORIES[faction][branch].t3[1]]
				if builder and not seen[builder] then
					for _, id in ipairs(buildings) do
						GG.DynamicBuildOptions.Add(id, builder.id)
					end
					seen[builder] = true
				end
				if gantry and not seen[gantry] then
					GG.DynamicBuildOptions.Add(apex.id, gantry.id)
					seen[gantry] = true
				end
			end
		end
	end
end
