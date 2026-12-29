-- The names on the night sheet
local chapters = {}

chapters[1] = function(m)
    local p = m.layout
    local suit = m.story("suit", p.d, 0.18)
    m.story("lift", p.c)
    m.spawn("zzz_votive_runner",m.offset(p.start1,110,-90))
    if m.teams[2] then
        m.spawn("zzz_votive_cantor",m.offset(p.start2,-110,-90),m.teams[2])
        m.spawn("zzz_votive_cantor",m.offset(p.start2,110,-90),m.teams[2])
    end
    local lit, count, route = {}, 0, {}
    return function()
        if m.stage == 1 then
            local need, hint
            if not m.built("mex") then
                need, hint = "Build a Tithe", "Select the High Cantor and build a Tithe on a metal deposit by the rail yard."
                m.mark(m.offset(p.start1,-272,222),"Metal deposit",110)
            elseif not m.built("solar") then
                need, hint = "Build a Solar Shrine", "Build a Solar Shrine in your base. It supplies energy for your Chapel."
            elseif not m.built("chapel") then
                need, hint = "Build a Chapel", "The Chapel trains Deacons for repairs and Cantors to guard the lift. Leave the entrance clear."
            end
            if need then
                if need ~= "Build a Tithe" then m.mark(p.start1,"Deployment",430) end
                m.show(need,hint,"Muster Yard")
            else
                m.mark(m.pos(suit),"Forty-One",100,"vehicle")
                m.show("Repair Forty-One to 50%", "Select a Deacon or High Cantor and right-click the damaged suit.",
                    math.floor(m.hp(suit)*100) .. "% repaired")
                if m.hp(suit) >= 0.5 then m.mid() m.advance() end
            end
        elseif m.stage == 2 then
            for i, point in ipairs({p.a,p.b}) do
                if not lit[i] and m.built("solar",point,350) then
                    lit[i], count = true, count + 1
                    if count == 1 then
                        m.line(1)
                        route = {{point[1],p.d[2]},point,{point[1],p.e[2]},p.e}
                    end
                    m.raid(i,30,"probe")
                end
                m.mark(point,i == 1 and "West lamp" or "East lamp",350,lit[i] and "done" or "target")
            end
            m.show("Power the freight lift","Build a Solar Shrine in each marked yard. Send guards ahead of your builders.",
                "Lamps " .. count .. "/2")
            if count == 2 then m.advance() end
        else
            local done, elapsed = m.secure("lift",p.c,420,60)
            m.mark(p.c,"Freight Lift",420)
            m.show("Hold the Freight Lift", "Keep ground troops inside the ring for 60 seconds. Clear out raiders so the lift can move.",
                "Lift " .. math.floor(elapsed) .. "/60 s")
            if done then m.win() end
        end
        if route[1] and m.travel(suit,route[1],210) then table.remove(route,1) end
    end
end

chapters[2] = function(m)
    local p = m.layout
    local train = m.story("train",p.d,0.27)
    m.story("fare",p.c)
    m.spawn("zzz_votive_tinker",m.offset(p.start1,120,0))
    for i = 1, 3 do
        m.spawn("zzz_votive_pilgrim",m.offset(p.start2,100*i,-160),m.teams[2])
    end
    m.spawn("corllt",m.offset(p.a,310,-130),m.enemy)
    m.spawn("corthud",m.offset(p.a,185,60),m.enemy)
    m.spawn("corak",m.offset(p.b,170,-120),m.enemy)
    m.spawn("corgator",m.offset(p.b,260,75),m.enemy)
    m.spawn("corstorm",m.offset(p.b,330,-40),m.enemy)
    if m.teams[2] then
        m.spawn("corstorm",m.offset(p.a,330,40),m.enemy)
        m.spawn("corgator",m.offset(p.b,120,65),m.enemy)
    end
    m.spawn("corthud",m.offset(p.c,-140,130),m.enemy)
    local route, segment, chosen, spotted = nil, 1
    local displayed = {}
    local roads = {
        {{660,1970},{1720,1060},p.a,{3990,1060},p.c},
        {{2120,3110},p.b,{4510,3110},{5330,2270},p.c}
    }
    return function()
        if m.stage == 1 then
            for _, point in ipairs({p.a,p.b}) do
                for _, id in ipairs(Spring.GetUnitsInCylinder(point[1],point[2],560)) do
                    if Spring.GetUnitAllyTeam(id) == 0 then spotted = true end
                end
            end
            local site, fraction = m.construction("arsenal")
            local health = m.hp(train)
            local repaired = health >= 0.75
            if fraction < 1 then
                if site then m.mark(m.pos(site),"Arsenal",100)
                else m.mark(p.start1,"Suggested site",430) end
            end
            -- When repairs are the active order, Locate should prefer the
            -- engine to the bridge markers, even if no scouting has happened.
            if not repaired then m.mark(p.d,"Turnspit",120,fraction == 1 and "target" or "vehicle") end
            if not spotted then
                m.mark(p.a,"North bridge",560)
                m.mark(p.b,"South bridge",560)
            end
            if fraction < 1 then
                local hint = site and "Right-click the Arsenal with a builder to finish it. If metal runs out, pause other builds."
                    or "Only the Arsenal counts. Select your High Cantor or Tinker and place it on flat, dry ground. Scribes can only assist."
                if repaired then hint = hint .. " Turnspit ready." end
                if spotted then hint = hint .. " Bridge scouted." end
                m.show(site and "Finish the Arsenal" or "Build an Arsenal",hint,
                    "Arsenal " .. math.floor(100*fraction) .. "%",nil,nil,"zzz_votive_arsenal")
            elseif not repaired then
                m.show("Repair Turnspit to 75%", "Select a Tinker or High Cantor and right-click Turnspit.",
                    "Turnspit " .. math.floor(100*health) .. "% HP")
            elseif not spotted then
                m.show("Scout either crossing", "Send one unit to either bridge. Expect guns to the north or aircraft to the south.",
                    "Engine ready")
            else
                m.advance()
            end
        elseif m.stage == 2 then
            local available = {}
            for i, point in ipairs({p.a,p.b}) do
                local safe = m.secure("bridge"..i,point,400,10)
                local ready = safe and m.clear(point,400) and m.built("scribe",point,400)
                if safe then m.line(1) end
                m.mark(point,i == 1 and "North" or "South",400,ready and "done" or "target")
                if ready then available[#available+1] = i end
            end
            -- A raid can close a route between the click and this tick.
            local requested = displayed[m.action]
            chosen = requested and (requested == available[1] or requested == available[2]) and requested
            displayed = available
            local names = {"Send north","Send south"}
            m.show(#available > 0 and "Dispatch Turnspit" or "Secure a bridge and build a Scribe",
                #available > 0 and "Choose an open route below. Send guards ahead of the train."
                or "Hold one ring with ground troops for 10s. Have a Tinker build a Scribe inside it.",
                "Routes ready " .. #available .. "/2",names[available[1]],names[available[2]])
            if chosen then
                route = roads[chosen]
                m.raid(chosen,22,chosen == 1 and "column" or "air")
                m.raid(3-chosen,46,"intercept")
                m.advance()
            end
        else
            local goal = route[segment]
            local clear, escort = m.clear(goal,340)
            local atDepot = segment == #route
            m.mark(m.pos(train),"Turnspit",90,"vehicle")
            m.mark(goal,atDepot and "Fare House" or "Signal "..segment,340,clear and "target" or "danger")
            local order = clear and "Escort Turnspit to the Fare House" or "Clear the track ahead"
            if clear and atDepot and not escort then order = "Send troops to the Fare House" end
            m.show(order, atDepot and "Clear the depot and keep a mobile ground unit inside the ring until Turnspit arrives."
                or "Clear the next ring. Send ground troops ahead to defend the Fare House.",
                "Signal " .. segment .. "/" .. #route)
            if not clear then
                Spring.GiveOrderToUnit(train,CMD.STOP,{},0)
            elseif m.travel(train,goal,170) then
                if goal == p.a or goal == p.b then m.mid() end
                if not atDepot then segment = segment + 1
                elseif escort then m.win() end
            end
        end
    end
end

chapters[3] = function(m)
    local p = m.layout
    local switch = m.story("switch",p.d)
    local starter = m.spawn("zzz_votive_solar",p.c)
    m.guard(starter,0.1)
    Spring.SetUnitAlwaysVisible(starter,true)
    for i, team in ipairs(m.teams) do
        local start = p["start"..i]
        m.spawn("zzz_votive_chapel",m.offset(start,0,-230),team)
        m.spawn("zzz_votive_deacon",m.offset(start,138,0),team)
        m.spawn("zzz_votive_cantor",m.offset(start,-138,0),team)
    end
    local pads, joined, powered = {p.a,p.b}, {}, {}
    local jack, driving, reversing, stalled
    local displayed = {}
    local count, cables, elapsed = 0, 0, 0
    return function()
        if m.time % 1 == 0 then
            for _, team in ipairs(m.teams) do Spring.AddTeamResource(team,"energy",(2-cables)*40) end
        end
        if m.stage == 1 then
            for i, point in ipairs(pads) do
                if not powered[i] and m.secure("pad"..i,point,400,10) and m.built("solar",point,400) then
                    powered[i],count = true, count + 1
                    m.raid(i,25,"flank")
                end
                m.mark(point,i == 1 and "West" or "East",400,powered[i] and "done" or "target")
            end
            m.show("Restore both transformer pads","Build a Solar Shrine inside each ring. Secure each with ground troops for 10s.",
                "Transformers " .. count .. "/2")
            if count == 2 then m.advance() end
        elseif m.stage == 2 then
            if not jack then
                m.mark(p.d,"Weigh Switch",500)
                m.show("Build a Vault by the Weigh Switch","Have a Deacon or High Cantor build the Vault inside the ring to get Copper Jack.","Mill bonus +80 E/s")
                if m.built("vault",p.d,500) then jack = m.story("jack",m.offset(p.d,-130,0)) end
                return
            end
            local lanes, actions = {}, {}
            for i, point in ipairs(pads) do
                local side = i == 1 and "west" or "east"
                m.mark(point,side .. " transformer",400,joined[i] and "done" or "target")
                if not joined[i] then
                    lanes[#lanes+1] = i
                    actions[#actions+1] = (m.near(jack,point,400) and "Connect " or "Drive ") .. side
                end
            end
            m.mark(m.pos(jack),"Copper Jack",110,"vehicle")
            local lane = lanes[m.action]
            if lane and displayed[m.action] == actions[m.action] and m.near(jack,pads[lane],400) then
                joined[lane], cables, driving = true, cables + 1, nil
                if cables == 1 then m.line(1) end
            elseif lane then
                driving = lane
            end
            if driving and m.travel(jack,pads[driving],310) then driving = nil end
            displayed = actions
            m.show("Lay the two feeder cables",
                "Drive Copper Jack to a pad, then press Connect. New mill bonus +" .. math.max(0,1-cables)*40 .. " E/s.",
                "Cables " .. cables .. "/2",actions[1],actions[2])
            if cables == 2 then m.advance() end
        else
            m.mark(p.c,"Pump starter",400)
            if not reversing then
                m.mark(m.pos(switch),"Reverse feed",120)
                m.show("Send power north","Post guards at the pump starter, then press Reverse feed to restore power.", "Waves 0/2", "Reverse feed")
                if m.action == 1 then
                    reversing = true
                    m.raid(1,18,"column")
                    m.raid(2,54,"tank")
                end
                return
            end
            if m.hp(starter) < 0.25 then stalled = true end
            if stalled and m.hp(starter) >= 0.5 then stalled = false end
            if not stalled and m.clear(p.c,400) then elapsed = elapsed + 0.5 end
            if elapsed == 30 then m.mid() end
            m.show(stalled and "Repair the starter to 50%" or "Protect the pump starter",
                "Clear enemy ground units from the north ring. Repair the starter if it stalls.",
                math.floor(elapsed) .. "/90 s  •  " .. math.floor(m.hp(starter)*100) .. "% HP")
            if elapsed >= 90 then m.win() end
        end
    end
end

return chapters
