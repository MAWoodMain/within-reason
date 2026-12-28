-- Dense, ordered build lists. BAR's home grid shows the first three options
-- from each category. Keep the basic economy and factories at the front.
local function menu(...)
    local result = {}
    for _, group in ipairs({...}) do
        for _, name in ipairs(group) do
            result[#result + 1] = "zzz_column_" .. name
        end
    end
    return result
end

local opening = {
    "base_mex", "base_solar", "base_wind", "base_depot", "strat_still",
    "barracks", "motor_pool", "airstrip", "base_radar", "base_wall", "base_nest",
}
local shore = {"wharf", "base_tide", "base_buoy", "base_torpedo"}
local construction = {
    "base_gun", "base_flak", "base_mortar", "base_jammer", "base_nano",
    "arsenal", "aerodrome",
}
local industry = {
    "base_moho", "base_reactor", "strat_bazaar", "base_depot", "base_nano",
    "base_longwave", "base_howitzer", "base_battery", "base_bastion",
    "strat_umbrella", "strat_shield", "foundry", "arsenal", "aerodrome",
    "barracks", "motor_pool", "airstrip",
}
local shipwright = {
    "base_mex", "base_depot", "base_fort", "drydock", "airstrip", "base_solar",
}
local offshore = {"base_turbine", "base_reef"}

local function withDefense(list, advanced)
    list[#list + 1] = advanced and "zzz_dust_scud_storm" or "zzz_dust_stinger_site"
    return list
end

return {
    marshal = withDefense(menu(opening, shore)),
    worker = withDefense(menu(opening, construction, shore, {"base_fort"})),
    engineer = withDefense(menu(industry, {"drydock", "base_reef"}), true),
    air1 = withDefense(menu(opening, construction, shore, {"base_fort", "drydock"})),
    air2 = withDefense(menu(industry, shore, offshore, {"drydock", "base_fort"}), true),
    sea1 = menu(shore, shipwright),
    sea2 = menu(shore, shipwright, offshore, {"base_moho", "base_reactor", "strat_umbrella", "aerodrome"}),
}
