-- Standard BAR dead (60% metal, resurrectable) + heap (25% metal) wreckages
-- using footprint-sized stock rubble models.
local DEAD_MODELS = {
    "Units/arm1x1a.s3o",
    "Units/arm2x2a.s3o",
    "Units/arm3x3a.s3o",
    "Units/arm4x4a.s3o",
    "Units/arm5x5a.s3o",
    "Units/arm6x6a.s3o",
    "Units/arm7x7a.s3o",
}
local HEAP_MODELS = {
    "Units/arm1x1b.s3o",
    "Units/arm2x2f.s3o",
    "Units/arm3x3f.s3o",
    "Units/arm4x4e.s3o",
    "Units/arm5x5d.s3o",
    "Units/arm6x6d.s3o",
    "Units/arm7x7d.s3o",
}

local function clampSize(n)
    n = math.floor(n or 2)
    if n < 1 then return 1 end
    if n > 7 then return 7 end
    return n
end

local function attach(unit, opts)
    opts = opts or {}
    local fx = unit.footprintx or 2
    local fz = unit.footprintz or fx
    local size = clampSize(math.max(fx, fz))
    local sea = opts.sea
    if sea == nil then
        sea = unit.floater == true or (unit.minwaterdepth or 0) > 0
    end
    local blocking = opts.blocking
    if blocking == nil then
        local mc = unit.movementclass or ""
        local waterCapable = sea
            or mc:find("HOVER", 1, true) ~= nil
            or mc:find("ATANK", 1, true) ~= nil
            or mc:find("ABOT", 1, true) ~= nil
        blocking = not waterCapable
    end
    local hp = unit.health or 100
    local metal = unit.metalcost or 0
    unit.corpse = "DEAD"
    unit.featuredefs = {
        dead = {
            blocking = blocking,
            category = "corpses",
            damage = math.max(1, math.floor(hp * 0.6)),
            featuredead = "HEAP",
            footprintx = fx,
            footprintz = fz,
            height = sea and 4 or 20,
            metal = math.max(1, math.floor(metal * 0.6)),
            object = DEAD_MODELS[size],
            reclaimable = true,
        },
        heap = {
            blocking = false,
            category = "heaps",
            damage = math.max(1, math.floor(hp * 0.3)),
            footprintx = fx,
            footprintz = fz,
            height = 4,
            metal = math.max(1, math.floor(metal * 0.25)),
            object = HEAP_MODELS[size],
            reclaimable = true,
            resurrectable = 0,
        },
    }
    return unit
end

local function wall(unit)
    unit.corpse = "ROCKTEETH"
    unit.featuredefs = {
        rockteeth = {
            animating = 0,
            animtrans = 0,
            blocking = false,
            category = "heaps",
            collisionvolumescales = "35.0 4.0 6.0",
            collisionvolumetype = "cylY",
            crushresistance = 0,
            damage = 500,
            footprintx = 2,
            footprintz = 2,
            height = 20,
            metal = 2,
            object = "Units/arm1x1b.s3o",
            reclaimable = true,
            resurrectable = 0,
            shadtrans = 1,
        },
    }
    return unit
end

return { attach = attach, wall = wall }
