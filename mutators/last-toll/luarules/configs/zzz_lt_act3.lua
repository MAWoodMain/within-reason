-- Act III: The relief. The director steps each closure every half second.
local act = {}
local function count(a, b)
    return (a and 1 or 0) + (b and 1 or 0)
end

local function seconds(value)
    return math.ceil(value) .. "s"
end

-- These positions correspond to the deposits in the two home aprons.
-- Leave the third deposit free to let the players expand their economy.
local function works(m, mission)
    for i, team in ipairs(m.teams) do
        local p = m.layout["start" .. i]
        local function deploy(name, dx, dz)
            m.spawn("zzz_votive_" .. name, m.offset(p, dx, dz), team)
        end
        local heavy = mission == 8
        local last = mission == 9
        deploy(last and "chapel" or "forge", -208, -164)
        deploy(last and "deacon" or "prelate", -72, 48)
        deploy(heavy and "reactor" or "solar", 180, 30)
        for _, dx in ipairs({-272, 272}) do
            deploy(heavy and "moho" or "mex", dx, 222)
        end
        deploy("toller", 0, -120)
        deploy("toller", 72, -120)
        deploy(last and "deacon" or "runner", 90, 54)
        deploy(last and "cantor" or "organ", 0, 124)
    end
end

-- Please acknowledge receipt
act[7] = function(m)
    local l = m.layout
    works(m, 7)
    local basilica = m.offset(l.start1, -640, -290)
    m.spawn("zzz_votive_basilica", basilica, m.teams[1], 0.35)
    local vault = m.story("vault", l.c)
    m.guard(vault, 0.1)
    -- Prevent the adjacent garrison from firing directly at the shutters.
    Spring.SetUnitNeutral(vault, true)
    local guns = {}
    for i, point in ipairs({l.a, l.b}) do
        guns[i] = m.spawn("corhlt", point, m.enemy)
        m.spawn("corstorm", m.offset(point, 135, -70), m.enemy)
        m.spawn("corcan", m.offset(l.c, 210, i == 1 and -120 or 120), m.enemy)
    end

    local clerk, sent, mine, reactor
    local uploaded = 0
    return function()
        -- Record early kills while the players are still building their base.
        -- A recycled unit ID must not become a new terrace gun.
        for i = 1, 2 do
            if guns[i] and m.hp(guns[i]) <= 0 then guns[i] = nil end
        end
        if m.stage == 1 then
            mine = mine or m.built("moho", l.e, 400)
            reactor = reactor or m.built("reactor")
            m.mark(l.e, "Deep Tithe", 400, mine and "done" or "target")
            m.mark(basilica, "Damaged Basilica", 120, "vehicle")
            m.show(mine and "Build a Votive Reactor" or "Build a Deep Tithe on the outer seam",
                "Use a Prelate for the mine and reactor. Repair the Basilica to field a Carillon.",
                "Works " .. count(mine, reactor) .. "/2")
            if mine and reactor then m.advance() end
        elseif m.stage == 2 then
            local taken = 0
            for i, point in ipairs({l.a, l.b}) do
                if guns[i] then
                    m.mark(point, i == 1 and "North gun" or "South gun", 90, "danger")
                else
                    taken = taken + 1
                end
            end
            m.mark(l.c, "Carbon Vault", 350)
            if taken < 2 then
                m.show("Destroy both terrace guns", "Scout ahead of your artillery. Avoid hitting the archive.",
                    "Guns down " .. taken .. "/2")
            elseif m.hp(vault) < 0.5 then
                m.show("Repair the archive shutters to 50%", "Send a builder or a High Cantor to repair the Carbon Vault.",
                    "Shutters " .. math.floor(m.hp(vault) * 100) .. "%")
            else
                local secured, time = m.secure("archive", l.c, 350, 10)
                m.show("Secure the Carbon Vault", "Keep ground forces inside the ring and drive away the guards.",
                    "Secured " .. math.floor(time) .. "/10s")
                if secured then
                    clerk = m.story("clerk", m.offset(l.c, 112, -96))
                    if clerk then
                        m.mid()
                        m.advance()
                    else
                        m.show("Make room for the Clerk", "Free one unit slot so the trolley can leave the vault.", "Unit limit")
                    end
                end
            end
        else
            m.mark(l.d, "Rail exit", 350)
            m.mark(m.pos(clerk), "The Clerk", 90, "vehicle")
            if not sent then
                m.show("Dispatch the Clerk", "Clear the north rail line. Armored columns will try to take the exit.",
                    "Copy ready", "Send Clerk")
                if m.action == 1 then
                    sent = true
                    m.line(1)
                    m.raid(1, 16, "tank")
                    m.raid(2, 25, "tank")
                end
            elseif not m.travel(clerk, l.d, 240) then
                m.show("Escort the Clerk north", "Keep the track to the junction open for the records trolley.", "In transit")
            else
                local clear = m.clear(l.d, 350)
                if clear then uploaded = uploaded + 0.5 end
                m.show("Broadcast the archived order",
                    clear and "Keep the exit clear while the Clerk transmits to Saint Vesper." or "Clear the rail exit to resume transmission.",
                    "Sent " .. math.floor(uploaded) .. "/30s")
                if uploaded >= 30 then m.win() end
            end
        end
    end
end

-- The last pour
act[8] = function(m)
    local l = m.layout
    works(m, 8)
    m.story("hall", l.c)
    local boss = m.spawn("zzz_lt_assessor", l.d, m.enemy)
    m.guard(boss, true)
    Spring.SetUnitAlwaysVisible(boss, true)
    Spring.GiveOrderToUnit(boss, CMD.MOVE_STATE, {0}, 0)
    local forks, names = {l.a, l.b}, {"North", "East"}
    local tugs, secured, winches = {}, {}, {}
    local basilica, scribe, lane, window, retry, sweep, breached, firstChoice
    local broken = 0
    for i, p in ipairs(forks) do
        tugs[i] = m.spawn("corcv", m.offset(p, 148, -96), m.enemy)
        m.spawn("corraid", m.offset(p, -64, 170), m.enemy)
    end

    local function lockTracks()
        Spring.GiveOrderToUnit(boss, CMD.STOP, {}, 0)
        local p = m.pos(boss)
        -- Flash along the two treads as the molten charge reaches the fork.
        for dx = -64, 64, 128 do
            for dz = -96, 96, 48 do
                Spring.SpawnCEG("genericshellexplosion-medium", p[1]+dx, Spring.GetGroundHeight(p[1],p[2])+8,
                    p[2]+dz, 0, 1, 0)
            end
        end
        for i, dx in ipairs({-200, 200}) do
            -- Separate hardpoints can be destroyed independently. Each one
            -- controls one side of the cutter and powers the hull shield.
            local winch = m.spawn("corhlt", m.offset(p, dx, 0), m.enemy)
            if winch then
                winches[i] = winch
                Spring.SetUnitAlwaysVisible(winch, true)
            else
                -- A hardpoint denied a slot at the unit cap starts broken.
                broken = broken + 1
            end
        end
        m.mid()
        m.advance()
    end

    local function fight()
        if m.hp(boss) <= 0 then m.win() return end
        local hull = m.pos(boss)
        for i = 1, 2 do
            local id = winches[i]
            if id and m.hp(id) <= 0 then
                winches[i] = nil
                broken = broken + 1
                m.line(broken)
                m.raid(i, 12, "tank")
            elseif id then
                m.mark(m.pos(id), i == 1 and "West winch" or "East winch", 96, "danger")
            end
        end
        m.mark(hull, broken == 2 and "Assessor" or "Shielded hull", 128, "danger")
        if broken == 2 then
            m.guard(boss, false)
            if m.hp(boss) <= 0.5 and not breached then
                breached = true
                m.raid(lane, 15, "siege")
            end
            m.show("Destroy the Assessor",
                breached and "The inner wall is breached! Finish the dredger before reinforcements arrive."
                    or "The track winches are down. Concentrate fire on the hull.",
                "Hull " .. math.ceil(m.hp(boss) * 100) .. "%")
            return
        end
        if not sweep or not winches[sweep.side] then
            local side = winches[1] and 1 or 2
            sweep = {side = side, hit = m.time + 14}
        end
        local danger = m.offset(hull, sweep.side == 1 and -350 or 350, 160)
        local remaining = sweep.hit - m.time
        if remaining <= 8 then
            m.mark(danger, "Cutter " .. seconds(remaining), 330, "danger")
        end
        m.show("Destroy both winches", remaining > 8 and "The winches power the hull shield and cutters. Stay clear of the marked sweep."
            or (sweep.side == 1 and "West cutter sweeping! Move east." or "East cutter sweeping! Move west."),
            "Winches down " .. broken .. "/2")
        if remaining <= 0 then
            for dx = -240, 240, 80 do
                local x, z = danger[1]+dx, danger[2]
                Spring.SpawnCEG("genericshellexplosion-medium", x, Spring.GetGroundHeight(x,z)+8, z, 0, 1, 0)
            end
            local units = Spring.GetUnitsInCylinder(danger[1], danger[2], 330)
            for _, id in ipairs(units) do
                if Spring.GetUnitAllyTeam(id) == 0 and not UnitDefs[Spring.GetUnitDefID(id)].canFly then
                    Spring.AddUnitDamage(id, 840, 0, boss)
                end
            end
            sweep = {side = winches[3 - sweep.side] and 3 - sweep.side or sweep.side, hit = m.time + 20}
        end
    end

    return function()
        if m.stage == 3 then return fight() end
        for i, p in ipairs(forks) do
            if tugs[i] and m.hp(tugs[i]) <= 0 then tugs[i] = nil end
            if not lane then
                secured[i] = secured[i] or m.secure("channel" .. i, p, 360, 10)
                m.mark(p, names[i] .. " spillway", 360, secured[i] and "done" or "target")
            end
        end
        if m.stage == 1 then
            basilica = basilica or m.built("basilica", l.e, 650)
            scribe = scribe or m.built("scribe", l.e, 650)
            if not (basilica and scribe) then
                m.mark(l.e, "Basilica + Scribe", 650)
                m.show("Build a Basilica and Scribe", "Use the Prelate at the levee. The Forge trains more Prelates.",
                    "Industry " .. count(basilica, scribe) .. "/2")
            else
                m.show("Secure either spillway", "Clear one ring and keep ground troops inside for 10s. Either spillway will do.",
                    "Open " .. count(secured[1], secured[2]) .. "/2")
                if secured[1] or secured[2] then m.advance() end
            end
        elseif retry and m.time < retry then
            m.show("Prepare the next pour", "Return to the Casting Hall controls when the ladle is full.",
                "Refill " .. seconds(retry - m.time))
            m.mark(l.c, "Casting Hall", 128)
        elseif not lane then
            -- Keep the first button stable if the other player opens a second route.
            firstChoice = firstChoice or (secured[1] and 1 or 2)
            local other = 3 - firstChoice
            m.mark(l.c, "Casting Hall", 128)
            m.show("Arm a spillway", "Choose a secured channel. Then destroy the marked tug to lure the Assessor.",
                "Ladle ready", "Arm " .. names[firstChoice], secured[other] and "Arm " .. names[other] or nil)
            if m.action then
                lane = m.action == 1 and firstChoice or other
                tugs[lane] = tugs[lane] or m.spawn("corcv", m.offset(forks[lane], 200, -160), m.enemy)
                if tugs[lane] then Spring.SetUnitAlwaysVisible(tugs[lane], true) end
            end
        elseif tugs[lane] then
            m.mark(m.pos(tugs[lane]), "Salvage tug", 110, "danger")
            m.show("Destroy the salvage tug", "The Assessor will come to retrieve the wreck.", names[lane] .. " armed")
        else
            m.mark(forks[lane], "Iron run", 320, "danger")
            m.mark(m.pos(boss), "Assessor", 128, "vehicle")
            if not window and m.travel(boss, forks[lane], 180) then window = m.time + 20 end
            if not window then
                m.show("Lure the Assessor onto the fork", "Move out of the spill area. Pour when its tracks are in the ring.",
                    "Dredger approaching")
            elseif m.time >= window then
                lane, window, retry = nil, nil, m.time + 30
                m.move(boss, l.d)
            else
                m.show("Pour the molten iron", "Lock the tracks before the Assessor clears the spillway.",
                    "Window " .. seconds(window - m.time), "Pour")
                if m.action == 1 then lockTracks() end
            end
        end
    end
end

-- Someone to take nights
act[9] = function(m)
    local l = m.layout
    works(m, 9)
    local car = m.story("car", l.d)
    local yards, names = {l.a, l.b, l.c}, {"West", "East", "North"}
    local ready, relieved, scribes, defenses = {}, {}, {}, {}
    local active, queued, returning, landing, via, blocked, first
    local hold = 0
    for _, p in ipairs(yards) do m.story("pump", p) end

    local function prep(i)
        local p = yards[i]
        scribes[i] = scribes[i] or m.built("scribe", p, 430)
        defenses[i] = defenses[i] or m.built("tower", p, 430) or m.built("belfry", p, 430)
        local built = scribes[i] and defenses[i]
        if built and not ready[i] then ready[i] = m.secure("yard" .. i, p, 430, 10) end
        local need = not scribes[i] and "Scribe" or not defenses[i] and "Watchtower or Belfry" or "Secure"
        m.mark(p, names[i] .. " / " .. (relieved[i] and "Home" or ready[i] and "Ready" or need),
            430, relieved[i] and "done" or "target")
    end

    local function dispatch(i)
        active = i
        m.raid(i == 2 and 2 or 1, 15, "column")
    end

    local function refit()
        prep(1)
        prep(2)
        local progress = "Relieved " .. count(relieved[1], relieved[2]) .. "/2"
        if not active then
            first = first or ready[1] and not relieved[1] and 1 or ready[2] and not relieved[2] and 2
            if not first then
                m.show("Refit both pump courts", "Have Deacons build a Scribe plus a Watchtower or Belfry at each. Hold each ring for 10s.", progress)
            else
                local other = 3 - first
                m.show("Send the Night Car", "Exchange twelve volunteers for twelve workers on each trip.",
                    progress, "Send " .. names[first], ready[other] and not relieved[other] and "Send " .. names[other] or nil)
                if m.action then
                    dispatch(m.action == 1 and first or other)
                    first = nil
                end
            end
            return
        end

        local other = 3 - active
        local nextCall = not queued and ready[other] and not relieved[other] and "Queue " .. names[other] or nil
        if m.action == 1 and nextCall then queued = other end
        local target = returning and l.d or yards[active]
        m.mark(target, returning and "School gate" or "Exchange", 240)
        m.show("Escort the " .. names[active] .. " watch",
            queued and "Next stop queued: " .. names[queued] or "Keep the road and loading rings clear for the car.",
            progress, nextCall)
        if m.travel(car, target, 220) and m.clear(target, 300) then
            if not returning then
                returning = true
                m.spawn("zzz_votive_toller", m.offset(target, -104, 104), m.teams[active] or m.teams[1])
            else
                relieved[active], active, returning = true, nil, false
                if relieved[1] and relieved[2] then
                    m.mid()
                    m.line(1)
                    m.advance()
                elseif queued then
                    dispatch(queued)
                    queued = nil
                end
            end
        end
    end

    local function northWatch()
        prep(3)
        if not ready[3] then
            m.show("Prepare the north pump", "Build a Scribe plus a Watchtower or Belfry. Hold the ring with ground troops for 10s.", "On duty 24/40")
        elseif not active then
            m.show("Send the last fifteen volunteers", "Send the Night Car north and defend the loading ring.", "On duty 24/40", "Send North")
            if m.action == 1 then dispatch(3) end
        elseif not m.travel(car, l.c, 220) then
            m.show("Escort the Night Car north", "Assemble your guard inside the north ring.", "On duty 24/40")
        else
            if m.clear(l.c, 430) then hold = hold + 0.5 end
            if hold >= 45 and not landing then
                landing = true
                local shuttle = m.spawn("zzz_votive_ark", m.offset(l.c, 0, 340), m.teams[1])
                if shuttle then m.move(shuttle, m.offset(l.c, -120, 0)) end
                m.spawn("zzz_votive_prelate", m.offset(l.c, -120, 72), m.teams[1])
                m.line(2)
                m.raid(2, 12, "tank")
            end
            m.show("Hold the north pump", "Keep the ring clear for 90s. The timer pauses while enemies are inside.",
                (landing and "40/40" or "39/40") .. "  Hold " .. math.floor(hold) .. "/90s")
            if hold >= 90 then
                m.line(3)
                m.advance()
            end
        end
    end

    local function sendHome()
        if not via then
            m.mark(l.a, "West road", 230)
            m.mark(l.b, "East road", 230)
            m.show("Choose the road home", "Escort the last sixteen workers past a pump and back to the school gate.",
                "Car loaded", "Via West", "Via East")
            if m.action then
                via = m.action
                blocked = true
                m.raid(via, 10, "tank")
            end
        elseif blocked then
            local p = yards[via]
            m.mark(p, names[via] .. " road", 430)
            m.show("Clear the " .. names[via] .. " road", "Intercept the salvage column and escort the Night Car through.",
                "Returning")
            if m.travel(car, p, 220) and m.clear(p, 430) then blocked = false end
        else
            m.mark(l.d, "School gate", 320)
            if not m.travel(car, l.d, 220) or not m.clear(l.d, 320) then
                m.show("Escort the last car home", "Clear the ring at the school gate.", "Returning")
            else
                m.show("Send the watch home", "Open the gate to put Senn and her crew on the last shuttle to Saint Vesper.", "All 40 relieved", "Open school gate")
                if m.action == 1 then m.win() end
            end
        end
    end

    return function()
        m.mark(m.pos(car), "Night Car", 96, "vehicle")
        if m.stage == 1 then refit()
        elseif m.stage == 2 then northWatch()
        else sendHome() end
    end
end

return act
