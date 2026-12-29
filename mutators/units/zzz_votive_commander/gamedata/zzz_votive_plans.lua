-- Each constructor gets its own ordered menu. Keep the three early land
-- factories together for the home grid. A port can start a whole water base.
local function menu(...)
    local result = {}
    for _, group in ipairs({...}) do
        for _, name in ipairs(group) do
            result[#result + 1] = "zzz_votive_" .. name
        end
    end
    return result
end

local opening = {"mex", "solar", "wind", "chapel", "arsenal", "spire", "tower", "belfry", "radar", "wall"}
local industry = {"vault", "mill", "scribe", "veil", "forge", "aerie"}
local advanced = {
    "moho", "reactor", "mint", "vault", "scribe", "basilica", "forge", "aerie",
    "rampart", "choir", "beacon", "veil", "pall", "aegis", "matins", "relic",
}
local shore = {"dock", "tide", "buoy", "reef"}
local offshore = {"breakwater", "halo", "font", "anchor", "harbor"}
local deep = {"current", "moho"}

return {
    commander = menu(opening, {"mill", "vault"}, shore, {"font"}),
    deacon = menu(opening, industry, shore, offshore),
    tinker = menu(opening, industry, shore),
    acolyte = menu(opening, industry, shore, offshore),
    ferryman = menu(shore, offshore, opening, {"scribe", "vault"}),
    prelate = menu(advanced, opening, shore, offshore),
    archon = menu(advanced, opening, shore, offshore, {"current"}),
    warden = menu(shore, offshore, {"mex", "solar", "spire"}),
    bishop = menu(deep, shore, offshore, {"mex", "aerie", "beacon", "pall", "aegis"}),

    chapel = menu({"deacon", "runner", "cantor", "chime", "thurifer", "lancet", "curate", "husher"}),
    arsenal = menu({"tinker", "courier", "pilgrim", "censer", "reliquary", "lancer",
                    "confessor", "shroud", "ferryman", "crusader"}),
    forge = menu({"prelate", "toller", "organ", "penitent", "exarch", "martyr", "mantle", "augur"}),
    basilica = menu({"sexton", "requiem", "carillon"}),
    spire = menu({"acolyte", "mote", "swift", "vesper", "incense", "ark", "petrel"}),
    aerie = menu({"archon", "seraph", "eclipse", "judgement", "oracle", "herald"}),
    dock = menu({"warden", "skiff", "cutter", "diver", "psalm", "abbot", "almoner"}),
    harbor = menu({"bishop", "cathedral", "dirge", "knell", "sanctum"}),
}
