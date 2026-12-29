-- First era in which a runtime BAR UnitDef can be built. Most units follow
-- BAR's tech and restriction tags. These roles straddle its normal tiers.
local byName = {
    -- Heavy T1 vehicles and warships. Keep scouts, constructors, light tanks,
    -- frigates and anti-air available from the start.
    armjanus = 2, corlevlr = 2, leggat = 2, legbar = 2,
    armroy = 2, corroy = 2, legnavydestro = 2, legnavyartyship = 2,

    -- Make genuine heavy armour reachable at five minutes. The same plants'
    -- advanced constructors and specialist vehicles still require era three.
    armavp = 2, armbull = 2, armcroc = 2,
    coravp = 2, correap = 2, corgol = 2, corparrow = 2, corban = 2,
    legavp = 2, legaheattank = 2, legfloat = 2, legmed = 2,

    -- Experimental ships are built at T2 shipyards.
    armepoch = 4, corblackhy = 4, corprince = 4,
    leganavyflagship = 4, leganavyartyship = 4,

    -- The tactical nuclear bomber has the ordinary aircraft weapon tag.
    armliche = 5,
}

return function(ud)
    local override = byName[ud.name]
    if override then return override end

    local cp = ud.customParams or {}
    local tech = tonumber(cp.techlevel) or 1
    local tags = cp.restrictions_inclusion or ""

    -- Endgame guns also carry the regular long-range artillery tag.
    if tags:find("_noendgamelrpc_", 1, true) then return 6 end
    if cp.unitgroup == "nuke" or tags:find("_notacnukes_", 1, true)
        or tags:find("_nolrpc_", 1, true) then
        return 5
    end
    if tech >= 3 then return 4 end
    if tech >= 2 then return 3 end

    -- BAR tags hover, amphibious and seaplane factories as T1.5. Air labs
    -- and drone hives carry the no-air tag even though they cannot fly.
    if tech >= 1.5 or ud.canFly or (ud.modCategories and ud.modCategories.hover)
        or tags:find("_noair_", 1, true) then
        return 2
    end
    return 1
end
