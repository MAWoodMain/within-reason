-- Loaded by atlas-custom.py with sources in scope. Every Include gets fresh
-- tables just as in Recoil. No access to the host filesystem or shell.
local env = {
    pairs = pairs, ipairs = ipairs, tostring = tostring, tonumber = tonumber,
    math = math, table = table, string = string, VFS = {},
}
function env.VFS.Include(path)
    local text = assert(sources[path], "Unknown unit dependency " .. path)
    return assert(load(text, path, "t", env))()
end

local units = {}
-- The explosion table uses BAR helpers to derive Scavenger variants.
function table.copy(t)
    local copy = {}
    for key, value in pairs(t) do copy[key] = value end
    return copy
end
function env.lowerkeys(t)
    local lower = {}
    for key, value in pairs(t) do lower[key:lower()] = value end
    return lower
end
local explosions = env.VFS.Include("weapons/unit_explosions.lua")
for name in pairs(sources) do
    if name:match("^units/zzz_") then
        for id, unit in pairs(env.VFS.Include(name)) do
            assert(not units[id], "Duplicate unit " .. id)
            local death = explosions[(unit.explodeas or ""):lower()]
            unit.deathSound = death and death.soundhit
            -- Private designs can reuse assets from another pack. Track the defining file.
            unit.atlasSource = name
            units[id] = unit
        end
    end
end

local function encode(value)
    if type(value) == "string" then
        return '"' .. value:gsub('[%c\\"]', function(c)
            return string.format("\\u%04x", c:byte())
        end) .. '"'
    end
    if type(value) ~= "table" then return tostring(value) end
    local out = {}
    if #value > 0 then
        for i, child in ipairs(value) do out[i] = encode(child) end
        return "[" .. table.concat(out, ",") .. "]"
    end
    for key, child in pairs(value) do
        out[#out + 1] = encode(tostring(key)) .. ":" .. encode(child)
    end
    return "{" .. table.concat(out, ",") .. "}"
end
return encode(units)
