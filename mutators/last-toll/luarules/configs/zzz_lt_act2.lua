-- Act II. Tick every half simulation second. Construction and combat are
-- shared. Dispatch controls never depend on which player owns the vehicle.
local function startCamp(m)
    for i, team in ipairs(m.teams) do
        local p = m.layout["start" .. i]
        m.spawn("zzz_votive_solar", m.offset(p, -176, -175), team)
        m.spawn("zzz_votive_mex", m.offset(p, -272, 222), team)
    end
end

local function objective(m, name, point)
    local id = m.spawn(name, point, m.enemy)
    if id then Spring.SetUnitAlwaysVisible(id, true) end
    return id
end

-- Do not treat a recycled ID as an emplacement that players already broke.
local function remaining(id, name)
    if id and Spring.GetUnitDefID(id) == UnitDefNames[name].id then return id end
end

local function status(done)
    return done and "done" or "target"
end

local function count(first, second)
    return (first and 1 or 0) + (second and 1 or 0)
end

local function strait(m)
    local l = m.layout
    startCamp(m)
    local land = m.teams[2] or m.teams[1]
    m.spawn("zzz_votive_arsenal", m.offset(l.start2, 0, -230), land)
    m.spawn("zzz_votive_ferryman", m.offset(l.start2, 186, 0), land)
    m.spawn("zzz_votive_crusader", m.offset(l.start2, 186, 100), land)
    m.spawn("zzz_votive_abbot", m.offset(l.e, 300, -240))
    m.spawn("zzz_votive_psalm", m.offset(l.e, 300, 240))
    local anchorage = m.offset(l.e, 450, 0)
    local sub = m.spawn("zzz_lt_plumb", anchorage)
    local eye = objective(m, "zzz_lt_eye", l.a)
    local north = objective(m, "corpun", l.c)
    local south = objective(m, "corpun", l.d)
    m.spawn("corrl", m.offset(l.c, 160, 160), m.enemy)
    m.spawn("corrl", m.offset(l.d, 160, -160), m.enemy)
    local cable = m.offset(l.a, 0, 820)
    local blind, dock, harbor, counterattack, replacement, surveying
    local sampling, salvo = 0, 75

    return function()
        north, south = remaining(north, "corpun"), remaining(south, "corpun")
        dock = dock or m.built("dock", l.e, 650)
        harbor = harbor or m.built("harbor", l.b, 650)
        if not blind then
            if not sub or Spring.GetUnitDefID(sub) ~= UnitDefNames.zzz_lt_plumb.id then
                surveying, sub = false, nil
                replacement = replacement or (m.time + 30)
                if m.time >= replacement and m.built("dock", l.e, 650) then
                    sub = m.spawn("zzz_lt_plumb", anchorage)
                    replacement = nil
                end
            elseif m.near(sub, cable, 240) then
                surveying = false
                sampling = sampling + 0.5
            elseif m.action == 1 then
                -- Both Cantors may send the sub, even if its owner disconnected.
                m.move(sub, cable)
                surveying = true
            elseif surveying and not Spring.GetUnitCurrentCommand(sub) then
                surveying = false
            end
            if sampling >= 15 or m.hp(eye) <= 0 then
                blind = true
                if m.hp(eye) > 0 then Spring.DestroyUnit(eye, false, true) end
                m.mid()
            elseif m.time >= salvo then
                -- The rangefinder knows the surveyed berth, never hidden units.
                salvo = salvo + 75
                Spring.SpawnCEG("genericshellexplosion-medium", l.e[1], 0, l.e[2], 0, 1, 0)
                for _, id in ipairs(Spring.GetUnitsInCylinder(l.e[1], l.e[2], 220)) do
                    if Spring.GetUnitAllyTeam(id) == 0 then Spring.AddUnitDamage(id, 350, 0, eye) end
                end
            elseif salvo - m.time <= 12 then
                m.mark(l.e, "Salvo in " .. math.ceil(salvo - m.time) .. "s", 220, "danger")
            end
        end
        if m.stage == 1 then
            m.mark(l.e, "Western Dock", 650, status(dock))
            m.mark(l.a, "Needle Eye", 120, status(blind))
            local hint = "Build a Dock with a Ferryman. Destroy the tower or hold Plumb over its cable for 15s."
            if not blind then
                m.mark(cable, "Survey cable", 240)
                if replacement then
                    hint = "A working Dock can replace Plumb in "
                        .. math.max(0, math.ceil(replacement - m.time)) .. "s."
                else
                    m.mark(m.pos(sub), "Plumb", 55, "vehicle")
                end
            else
                hint = "The tower is down. Have a Ferryman build a Dock in the western bay."
            end
            m.show("Build a Dock and blind the Needle Eye", hint,
                blind and "Eye offline" or ("Cable " .. math.floor(sampling) .. "/15s"),
                not blind and sub and not surveying and not m.near(sub, cable, 240) and "Send Plumb" or nil)
            if dock and blind then
                m.advance()
                if m.teams[2] then m.raid(1, 25, "sea") end
            end
        elseif m.stage == 2 then
            m.mark(l.b, "Eastern Harbor", 650)
            m.mark({3900, 4880}, "Seabed crossing", 220, "vehicle")
            m.show("Build a Harbor in the eastern bay",
                "Build with a Warden from the Dock or a Ferryman from the Arsenal. Abbots hunt subs.",
                "Harbor 0/1")
            if harbor then
                m.spawn("zzz_votive_cathedral", m.offset(l.b, -900, 0))
                m.line(1)
                m.advance()
            end
        else
            local n, s = not north, not south
            m.mark(l.c, "North gun", 140, status(n))
            m.mark(l.d, "South gun", 140, status(s))
            m.show("Destroy both coast guns",
                "Spot for the Cathedral with aircraft or land Crusaders behind the guns.",
                "Guns " .. count(n, s) .. "/2")
            if n and s then return m.win() end
            if (n or s) and not counterattack then
                counterattack = true
                m.raid(n and 1 or 2, 18, "torpedo")
            end
        end
    end
end

local function hush(m)
    local l = m.layout
    startCamp(m)
    local support = m.teams[2] or m.teams[1]
    m.spawn("zzz_votive_deacon", m.offset(l.start1, 170, 0))
    m.spawn("zzz_votive_mantle", m.offset(l.start1, 320, 0))
    m.spawn("zzz_votive_toller", m.offset(l.start1, 220, 110))
    m.spawn("zzz_votive_toller", m.offset(l.start2, 220, -110), support)
    m.spawn("zzz_votive_augur", m.offset(l.start2, 170, 0), support)
    local rig = m.story("sister", m.offset(l.start1, 0, 370))
    m.story("well", l.c)
    local jammers, hammers = {}, {}
    for lane, p in ipairs({l.a, l.b}) do
        jammers[lane] = objective(m, "corjamt", p)
        m.spawn("corthud", m.offset(p, -180, 0), m.enemy)
        m.spawn("corllt", m.offset(p, 0, lane == 1 and 155 or -155), m.enemy)
        -- Each operating hammer powers a supporting artillery crew.
        hammers[lane] = m.spawn("zzz_votive_organ", m.offset(l.c, -470, lane == 1 and -330 or 330),
            m.teams[lane] or m.teams[1])
    end
    local forge, vigil, silence, sample = nil, nil, {}, 0
    return function()
        forge = forge or m.built("forge", l.d, 650)
        vigil = vigil or m.built("radar", l.a, 500) or m.built("radar", l.b, 500)
        if m.stage == 1 then
            for i = 1, 2 do jammers[i] = remaining(jammers[i], "corjamt") end
            local n, s = not jammers[1], not jammers[2]
            m.mark(l.d, "Forge", 650, status(forge))
            m.mark(l.a, "North jammer", 125, status(n))
            m.mark(l.b, "South jammer", 125, status(s))
            m.show("Build a Forge and destroy both jammers",
                "Send a Deacon to build the Forge. Send Tollers up both ridges to silence the jammers.",
                "Jammers " .. count(n, s) .. "/2")
            if forge and n and s then m.advance() end
            return
        end

        local parked = m.near(rig, l.c, 320)
        m.mark(l.c, "Listening Well", 320, status(parked))
        m.mark(m.pos(rig), "Still Sister", 55, "vehicle")
        if m.stage == 2 then
            local first = not silence[1] and 1 or not silence[2] and 2
            local lane = m.action == 1 and first or m.action == 2 and 2
            if lane and not silence[lane] then
                if not silence[1] and not silence[2] then m.mid() end
                silence[lane] = true
                local crew = hammers[lane]
                if crew and Spring.GetUnitDefID(crew) == UnitDefNames.zzz_votive_organ.id then
                    Spring.DestroyUnit(crew, false, true)
                end
                m.raid(lane, 16, "flank")
            elseif not first and not parked and m.action == 1 then
                m.move(rig, m.offset(l.c, -160, 0))
            end
            if not vigil then
                m.mark(l.a, "North Vigil site", 500)
                m.mark(l.b, "South Vigil site", 500)
            end
            local hint = not vigil and "Build a Vigil on either ridge. Each hammer you stop costs you one Organ."
                or not parked and "Move the Still Sister into the ring around the well."
                or "Stop both hammer lines to hear Senn. Each one you stop costs you one Organ."
            m.show("Build a Vigil and stop both hammers", hint,
                "Lines quiet " .. count(silence[1], silence[2]) .. "/2",
                not silence[1] and "Stop north" or not silence[2] and "Stop south"
                    or not parked and "Send rig" or nil,
                not silence[1] and not silence[2] and "Stop south" or nil)
            if vigil and parked and silence[1] and silence[2] then m.advance() end
        else
            local clear = m.clear(l.c, 430)
            if parked and clear then
                sample = sample + 0.5
                if sample == 10 then
                    m.line(1)
                    -- A last group emerges at the eastern pit entrance, close
                    -- enough to threaten the recording before it finishes.
                    for i = -1, 1 do
                        local scout = m.spawn("corfav", m.offset(l.e, -210, i * 90), m.enemy)
                        if scout then m.move(scout, l.c) end
                    end
                end
            end
            if not clear then m.mark(l.c, "Interference", 430, "danger") end
            if not parked and m.action == 1 then m.move(rig, m.offset(l.c, -160, 0)) end
            m.show("Record 20 seconds of clear signal",
                not parked and "Move the Still Sister back to the Listening Well."
                or not clear and "Clear the pit to resume recording."
                or "Keep the rig inside the ring. Watch the eastern entrance.",
                "Signal " .. math.floor(sample) .. "/20s", not parked and "Send rig" or nil)
            if sample >= 20 then m.win() end
        end
    end
end

local function schoolRun(m)
    local l = m.layout
    startCamp(m)
    local support = m.teams[2] or m.teams[1]
    m.spawn("zzz_votive_swift", m.offset(l.start1, 190, 0))
    m.spawn("zzz_votive_swift", m.offset(l.start2, 190, 0), support)
    m.spawn("zzz_votive_pilgrim", m.offset(l.start1, 0, -210))
    m.spawn("zzz_votive_pilgrim", m.offset(l.start2, 0, -210), support)
    local school = m.story("school", l.c, 0.22)
    local pad = m.offset(l.d, 330, 0)
    local kite = m.story("kite", pad)
    local west = objective(m, "corflak", l.a)
    local east = objective(m, "corflak", l.b)
    for _, p in ipairs({l.a, l.b}) do
        m.spawn("corllt", m.offset(p, 0, 180), m.enemy)
    end
    local spire, belfry, lane, leg, abort, firstRoute
    local landed = 0
    return function()
        west, east = remaining(west, "corflak"), remaining(east, "corflak")
        local w, e = not west, not east
        spire = spire or m.built("spire", l.d, 1300)
        belfry = belfry or m.built("belfry", l.c, 560)
        if m.stage == 1 then
            m.mark(l.d, "Southern Spire", 1300, status(spire))
            m.mark(l.a, "West flak", 150, status(w))
            m.mark(l.b, "East flak", 150, status(e))
            m.show("Build a Spire and open one flight path",
                "Send troops up either ridge to destroy the flak gun. Kite only needs one clear route.",
                "Routes open " .. count(w, e) .. "/2")
            if spire and (w or e) then
                m.raid(w and 1 or 2, 26, "air")
                m.advance()
            end
        elseif m.stage == 2 then
            local repaired = m.hp(school) >= 0.6
            m.mark(l.c, "Windlass School", 560, status(repaired and belfry))
            m.show("Repair the school to 60% and build a Belfry",
                "Train an Acolyte at the Spire. Fly it to the roof to repair the school and build a Belfry.",
                "School " .. math.floor(m.hp(school) * 100) .. "% / 60%")
            if repaired and belfry then m.advance() end
        else
            local progress = "Classes home " .. landed .. "/2"
            m.mark(m.pos(kite), "Kite", 70, "vehicle")
            if not lane then
                m.mark(l.a, "West flight path", 150, status(w))
                m.mark(l.b, "East flight path", 150, status(e))
                m.show("Dispatch Kite for the next class",
                    "Escort the aircraft with Swifts. Each round trip brings one class home.",
                    progress, w and "Fly west" or "Fly east", w and e and "Fly east" or nil)
                if m.action and firstRoute then
                    -- Honor the route that was displayed on the button, even
                    -- if a partner cleared the other platform this tick.
                    lane, leg, abort = m.action == 1 and firstRoute or 2, 1, false
                    m.guard(kite, 0.1)
                end
                firstRoute = w and 1 or 2
                return
            end
            if not abort and m.hp(kite) <= 0.25 then
                abort, leg = true, 4
                m.guard(kite, true)
            end
            local path = lane == 1 and l.a or l.b
            local target = ({path, l.c, path, pad})[leg]
            local label = leg == 4 and "Home pad" or leg == 2 and "School roof" or "Air corridor"
            m.mark(target, label, 230)
            m.show(abort and "Kite is returning for repairs" or "Cover the school flight",
                abort and "Kite took too much damage. The crew will repair it at home. Send Swifts next time."
                or leg <= 2 and "Keep the route to the school roof clear."
                or "A class is aboard. Intercept fighters on the way home.", progress)
            if not m.travel(kite, target, 230) then return end
            leg = leg + 1
            if leg > 4 then
                m.guard(kite, true)
                local _, maxHealth = Spring.GetUnitHealth(kite)
                Spring.SetUnitHealth(kite, maxHealth)
                if not abort then
                    landed = landed + 1
                    if landed == 2 then return m.win() end
                    m.mid()
                    m.line(1)
                    m.raid(lane, 14, "air")
                end
                lane = nil
            end
        end
    end
end

return { [4] = strait, [5] = hush, [6] = schoolRun }
