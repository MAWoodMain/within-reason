-- Keep common bite impacts small. Large bursts mark siege and boss shells.
local function sparks(count, size, speed, life, colors)
    return {
        air = true, ground = true, water = true, underwater = true,
        class = "CSimpleParticleSystem", count = 1,
        properties = {
            airdrag = 0.92, colormap = colors, directional = true,
            emitrot = 28, emitrotspread = 68, emitvector = "0, 1, 0",
            gravity = "0, -0.14, 0", numparticles = count,
            particlelife = life, particlelifespread = life * 0.4,
            particlesize = size, particlesizespread = size * 0.45,
            particlespeed = speed, particlespeedspread = speed * 0.8,
            pos = "0, 1, 0", sizegrowth = -0.12, texture = "plasma",
        },
    }
end

local amber = "1 0.97 0.6 0.98   1 0.48 0.07 0.8   0.4 0.15 0.01 0"
local glass = "0.9 1 1 1   0.1 0.8 0.85 0.75   0.05 0.21 0.34 0"
return {
    zzz_gw_glint = {
        usedefaultexplosions = false,
        flecks = sparks(4, 2, 1.5, 5, amber),
    },
    zzz_gw_fracture = {
        usedefaultexplosions = false,
        shards = sparks(12, 3.2, 2, 14, glass),
        heart = sparks(6, 4, 1.4, 10, amber),
    },
    zzz_gw_chime = {
        usedefaultexplosions = false,
        shards = sparks(18, 4, 4.5, 18, amber),
        spray = sparks(12, 5, 2.5, 14, glass),
        groundflash = {
            circlealpha = 0.55, circlegrowth = 3.6, flashalpha = 0.52,
            flashsize = 54, ttl = 13, color = { 1, 0.53, 0.14 },
        },
    },
}
