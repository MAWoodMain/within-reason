-- Each builder gets its own ordered list, even when sharing opening options.
local function menu(...)
    local result = {}
    for _, name in ipairs({...}) do
        result[#result + 1] = "zzz_votive_" .. name
    end
    return result
end

return {
    commander = menu("mex", "solar", "chapel", "tower", "dock", "tide"),
    deacon = menu("mex", "solar", "chapel", "tower", "dock", "tide",
                  "forge", "radar", "reactor", "moho", "spire"),
    chapel = menu("deacon", "runner", "cantor", "chime"),
    forge = menu("toller", "organ"),
    dock = menu("cutter", "diver"),
    spire = menu("swift", "vesper"),
}
