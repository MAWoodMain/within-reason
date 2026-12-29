-- Return independent, dense menus. The two aircraft plants have an open
-- gangway too, so their amphibious constructors can leave on foot.
local function menu(...)
    local result = {}
    for _, group in ipairs({...}) do
        for _, key in ipairs(group) do
            result[#result + 1] = "zzz_pelagic_" .. key
        end
    end
    return result
end

local opening = {
    "mex", "solar", "wind", "tidal", "yard", "air", "turret", "aa",
    "radar", "converter", "storage",
}
local expansion = { "nano", "advanced", "air2" }
local deep = { "moho", "fusion", "refinery", "gantry", "stormbreak", "abyssal" }
local coastal = { "tender", "sandcrab", "mudskipper", "barnacle", "skiff", "cuttlefish" }

return {
    commander = menu(opening),
    tender = menu(opening, expansion),
    architect = menu(deep, expansion, opening),
    yard = menu(coastal),
    advanced = menu({ "architect", "lobster", "angler", "hammerhead", "kraken" }),
    air = menu({ "tender", "ray", "petrel" }),
    air2 = menu({ "architect", "osprey", "albatross" }),
    gantry = menu({ "dreadnought", "shelf" }),
    shelf = menu(coastal, { "angler" }),
}
