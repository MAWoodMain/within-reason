-- npm run verify:factions -- --matchups or --normal-arena [--pelagic] [--union] --seed=N
-- Pass both flags for the 64 Union vs Pelagic engagements only.
-- Order, Dust, Armada, Cortex, Legion. Numbers are whole units. Recheck
-- budgets against the engine's live definitions before scoring each fight.
function gadget:GetInfo()
    return {name = "Order field trials", layer = 500, enabled = true}
end

local fps = Game.gameSpeed
local deadline = (arenaSeed and 8000 or 1850) * fps
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then
            local speed = arenaSeed and 80 or 20
            Spring.SendCommands("setminspeed "..speed, "setmaxspeed "..speed)
        end
        if frame >= deadline or Spring.GetGameRulesParam("wr_matchups_done") then
            Spring.SendCommands("quitforce")
        end
    end
    return
end

local opponents = {"Dust", "Armada", "Cortex", "Legion"}
local groups = {
    {
        {"wheel", {"courier", 9}, {"zzz_dust_technical", 3}, {"armfav", 11}, {"corfav", 14}, {"legscout", 15}},
        {"foot", {"runner", 5}, {"zzz_dust_rebel", 4}, {"armflea", 9}, {"corfav", 7}, {"legscout", 8}},
        {"line", {"cantor", 3}, {"zzz_dust_rebel", 10}, {"armpw", 8}, {"corak", 10}, {"leggob", 15}},
        {"brawler", {"cantor", 9}, {"zzz_dust_angry_mob", 5}, {"armwar", 5}, {"corthud", 10}, {"legkark", 4, "legcen", 1}},
    },
    {
        {"husher", {"cantor", 4, "husher", 1}, {"zzz_dust_angry_mob", 2, "zzz_dust_rpg_trooper", 2}, {"armpw", 6, "armham", 3}, {"corak", 7, "corthud", 3}, {"legcen", 3, "legbal", 2}},
        {"flame", {"thurifer", 3, "cantor", 2}, {"zzz_dust_rebel", 10, "zzz_dust_rpg_trooper", 2}, {"armpw", 7, "armham", 2}, {"corak", 9, "corthud", 2}, {"legcen", 3, "leggob", 8}},
        {"escort", {"cantor", 3, "lancet", 4}, {"zzz_dust_scorpion", 3, "zzz_dust_rebel", 7}, {"armstump", 3, "armpw", 4}, {"corraid", 3, "corak", 4}, {"leggat", 2, "leggob", 9}},
        {"armor", {"pilgrim", 10}, {"zzz_dust_scorpion", 13}, {"armstump", 11}, {"corraid", 10}, {"leggat", 8}},
    },
    {
        {"armor_mix", {"pilgrim", 4, "lancer", 3}, {"zzz_dust_scorpion", 7, "zzz_dust_rpg_trooper", 6}, {"armstump", 6, "armjanus", 2}, {"corraid", 5, "corlevlr", 3}, {"leggat", 3, "legrail", 4}},
        {"shock", {"toller", 8}, {"zzz_dust_marauder", 11}, {"armzeus", 13}, {"corcan", 8}, {"legshot", 10}},
        {"augur", {"toller", 2, "augur", 2}, {"zzz_dust_marauder", 2, "zzz_dust_rocket_buggy", 4}, {"armzeus", 5, "armsptk", 1}, {"corcan", 3, "cormort", 1}, {"legshot", 3, "legsrail", 1}},
        {"platoon", {"toller", 3, "augur", 1, "organ", 2}, {"zzz_dust_marauder", 4, "zzz_dust_rocket_buggy", 4}, {"armzeus", 6, "armfido", 3}, {"corcan", 4, "cormort", 2}, {"legshot", 4, "legbart", 2}},
    },
    {
        {"assault", {"sexton", 5}, {"zzz_column_heavy_convoy", 4, "zzz_column_heavy_siege", 1}, {"armraz", 10}, {"cordemon", 5}, {"legkeres", 12}},
        {"lance", {"requiem", 9}, {"zzz_column_heavy_siege", 9}, {"armvang", 10}, {"corkarg", 13}, {"legerailtank", 5}},
    },
    {
        {"tank_hunter", {"lancer", 4}, {"zzz_dust_scorpion", 6}, {"armstump", 5}, {"corraid", 5}, {"leggat", 4}},
        {"heavy_mix", {"sexton", 2, "requiem", 6}, {"zzz_column_heavy_convoy", 3, "zzz_column_heavy_siege", 4}, {"armraz", 5, "armvang", 6}, {"cordemon", 2, "corkarg", 9}, {"legkeres", 3, "legerailtank", 4}},
    },
}

-- Keep the original Order-only benchmark and add the other six pairings in
-- batches of three. Roster indices follow the rows above, starting with Order.
local names = {"order", "dust", "armada", "cortex", "legion", "pelagic", "union"}
local prefixes = { [1] = "zzz_votive_", [6] = "zzz_pelagic_", [7] = "zzz_union_" }
local batches = {{{1,2},{1,3},{1,4},{1,5}}}
local headToHead = union and pelagic
if arenaSeed then
    if pelagic or union then
        if union then assert(UnitDefNames.zzz_union_foreman, "missing Union commander") end
        if pelagic then assert(UnitDefNames.zzz_pelagic_commander, "missing Pelagic commander") end
        -- Both sweeps reuse the five original opposing rosters and metal budgets.
        local side = pelagic and 6 or 7
        batches = headToHead and {{{7,6}}} or {{{side,1},{side,2},{side,3},{side,4},{side,5}}}
        local assembly = {
            wheel = {"sandcrab", 8},
            foot = {"sandcrab", 4},
            line = {"mudskipper", 2},
            brawler = {"mudskipper", 6},
            husher = {"mudskipper", 3, "sandcrab", 1},
            flame = {"mudskipper", 1, "sandcrab", 10},
            escort = {"sandcrab", 5, "mudskipper", 3},
            armor = {"mudskipper", 11},
            armor_mix = {"mudskipper", 6, "cuttlefish", 3},
            shock = {"hammerhead", 4, "lobster", 1},
            augur = {"hammerhead", 1, "lobster", 1, "kraken", 1},
            platoon = {"hammerhead", 1, "lobster", 2, "kraken", 2},
            assault = {"dreadnought", 6, "hammerhead", 1},
            lance = {"dreadnought", 6, "kraken", 4},
            tank_hunter = {"mudskipper", 2, "cuttlefish", 4},
            heavy_mix = {"hammerhead", 6, "dreadnought", 5, "kraken", 4},
        }
        local appliances = {
            wheel = {"fav", 11}, foot = {"roomba", 3},
            line = {"pw", 8}, brawler = {"toaster", 12},
            husher = {"spin", 2, "roomba", 4}, flame = {"toaster", 6},
            escort = {"spin", 3, "toaster", 2}, armor = {"spin", 11},
            armor_mix = {"spin", 6, "janus", 2}, shock = {"fridge", 4, "zeus", 2},
            augur = {"fridge", 2}, platoon = {"fridge", 2, "fido", 3},
            assault = {"blender", 10}, lance = {"blender", 5, "vang", 5},
            tank_hunter = {"spin", 5}, heavy_mix = {"blender", 4, "vang", 6},
        }
        for _,group in ipairs(groups) do
            for _,list in ipairs(group) do
                list[7] = assert(assembly[list[1]], list[1])
                list[8] = assert(appliances[list[1]], list[1])
            end
        end
    else
        batches[2] = {{2,3},{2,4},{2,5}}
        batches[3] = {{3,4},{3,5},{4,5}}
    end
    -- A stray long-range shot can cross the entire map into another
    -- formation along the firing axis. Give the last two groups the
    -- full map width. Still reject any damage between adjacent lanes.
    for i = #groups, 4, -1 do
        table.insert(groups, i+1, {table.remove(groups[i])})
    end
end
local waves = {}
for _, group in ipairs(groups) do
    for _, long in ipairs({false, true}) do
        for _, sign in ipairs({1, -1}) do
            for _,batch in ipairs(batches) do
                waves[#waves+1] = {group=group, long=long, sign=sign, batch=batch}
            end
        end
    end
end

local members, lanes, terrain = {}, {}, {}
local deckHits = {}
local margins = {}
local wave, scored, nextWave, begin, crossHit = 0, 0, 5 * fps
local function deploy(lane, team, faction, list, direction, gap, spacing)
    local side = {lane=lane, cost=0, units={}}
    local rank = 0
    for i=1,#list,2 do
        local name = (prefixes[faction] or "") .. list[i]
        local def = assert(UnitDefNames[name], name)
        if pelagic and faction == 6 then deckHits[def.id] = deckHits[def.id] or 0 end
        local left = list[i+1]
        while left > 0 do
            local count = math.min(left, 7)
            local x = lane.x - direction * (gap / 2 + rank * spacing)
            for j=1,count do
                local z = lane.z + (j - (count+1)/2) * spacing
                local id = assert(Spring.CreateUnit(def.id, x, Spring.GetGroundHeight(x,z), z, direction == 1 and 1 or 3, team), name)
                Spring.GiveOrderToUnit(id, CMD.FIRE_STATE, {0}, {})
                Spring.GiveOrderToUnit(id, CMD.MOVE_STATE, {1}, {})
                members[id] = side
                side.cost = side.cost + def.metalCost
                side.units[#side.units+1] = {id=id, cost=def.metalCost, x=lane.x+direction*gap/2, z=z}
            end
            left, rank = left-count, rank+1
        end
    end
    return side
end

function gadget:UnitDamaged(id, _, _, damage, emp, weapon, _, attacker)
    local a,b = members[attacker],members[id]
    if a and b and a ~= b and weapon and weapon >= 0 and damage > 0 then
        if a.lane ~= b.lane then crossHit = a.lane.label .. " to " .. b.lane.label end
        if not emp then
            a.first = a.first or Spring.GetGameFrame()
            local source = Spring.GetUnitDefID(attacker)
            if deckHits[source] and weapon == UnitDefs[source].weapons[1].weaponDef then
                deckHits[source] = deckHits[source] + 1
            end
            if source == UnitDefNames.zzz_votive_lancer.id or source == UnitDefNames.zzz_votive_requiem.id then
                a.beamHits = (a.beamHits or 0) + 1
            end
        end
    end
end

local function value(side)
    local metal = 0
    for _,u in ipairs(side.units) do
        local hp, max = Spring.GetUnitHealth(u.id)
        if hp and hp > 0 then metal = metal + u.cost * math.min(1, hp/max) end
    end
    return 100 * metal / side.cost
end

local function setup(frame)
    -- Fresh terrain between waves. Keep the original map features.
    for _,id in ipairs(Spring.GetAllFeatures()) do
        if not terrain[id] then Spring.DestroyFeature(id) end
    end
    wave, begin, lanes = wave+1, frame + fps, {}
    local w = waves[wave]
    for row, list in ipairs(w.group) do
        local heavy = tonumber(UnitDefNames["zzz_votive_" .. list[2][1]].customParams.techlevel) == 3
        local gap = heavy and (w.long and 1450 or 450) or (w.long and 850 or 230)
        local step = heavy and 116 or 64
        if arenaSeed then
            gap = gap + (arenaSeed % 9 - 4) * 16
            step = step + (arenaSeed % 5) * 6
        end
        for i, pair in ipairs(w.batch) do
            local a,b = unpack(pair)
            local lane = {gap=gap, heavy=heavy, formation=list[1], opponent=i, label=list[1].." "..(arenaSeed and names[b] or opponents[b-1]),
                x=Game.mapSizeX * (row-0.5) / #w.group, z=Game.mapSizeZ * (i-0.5) / #w.batch}
            lane.a = deploy(lane, 0, a, list[1+a], w.sign, gap, step)
            lane.b = deploy(lane, 1, b, list[1+b], -w.sign, gap, step)
            local ratio = lane.a.cost / lane.b.cost
            -- Each original cost is within 6.5% of Order. Comparing two
            -- rounded armies directly may compound those differences.
            assert(math.abs(ratio - 1) <= (union and 0.09 or arenaSeed and 0.14 or 0.065),
                lane.label.." budget "..lane.a.cost.."/"..lane.b.cost)
            lanes[#lanes+1] = lane
        end
    end
end

local function engage(lane)
    for _,side in ipairs({lane.a,lane.b}) do
        for _,u in ipairs(side.units) do
            Spring.GiveOrderToUnit(u.id, CMD.FIRE_STATE, {2}, {})
            Spring.GiveOrderToUnit(u.id, CMD.FIGHT, {u.x,Spring.GetGroundHeight(u.x,u.z),u.z}, {})
        end
    end
end

local function record(lane, frame)
    local a,b,w = lane.a,lane.b,waves[wave]
    local va,vb = value(a),value(b)
    if not lane.stop and (va==0 or vb==0 or frame-begin >= (lane.heavy and 75 or 50)*fps) then
        lane.stop = frame
        for _,side in ipairs({a,b}) do
            for _,u in ipairs(side.units) do
                if Spring.ValidUnitID(u.id) then
                    Spring.GiveOrderToUnit(u.id, CMD.FIRE_STATE, {0}, {})
                    Spring.GiveOrderToUnit(u.id, CMD.STOP, {}, {})
                end
            end
        end
    end
    if not lane.stop or frame < lane.stop + 3*fps then return end
    assert(a.first or b.first, "no hits "..lane.label)
    if arenaSeed then
        local pair = w.batch[lane.opponent]
        Spring.Echo(string.format("WR_FACTIONS arena a=%s b=%s comp=%s budget=%d gap=%d dir=%d costA=%d costB=%d leftA=%.5f leftB=%.5f seed=%d time=%.2f",
            names[pair[1]], names[pair[2]], lane.formation, math.floor((a.cost+b.cost)/2+0.5), lane.gap,
            w.sign,a.cost,b.cost,va/100,vb/100,arenaSeed,(lane.stop-begin)/fps))
    else
        Spring.Echo(string.format("WR_FACTIONS ground %s gap=%d dir=%d metal=%d/%d left=%.1f/%.1f margin=%+.1f time=%.1f beamTicks=%d",
            lane.label,lane.gap,w.sign,a.cost,b.cost,va,vb,va-vb,(lane.stop-begin)/fps,a.beamHits or 0))
        local row = margins[lane.formation] or {}
        row[lane.opponent] = (row[lane.opponent] or 0) + (va - vb) / 4
        margins[lane.formation] = row
    end
    lane.done, scored = true, scored+1
    for _,side in ipairs({a,b}) do
        for _,u in ipairs(side.units) do
            if Spring.ValidUnitID(u.id) then Spring.DestroyUnit(u.id, false, true) end
        end
    end
end

local function run(frame)
    assert(not crossHit, "lanes crossed "..tostring(crossHit))
    assert(frame < deadline - fps, "ground timeout")
    for team=0,1 do
        if wave==0 then Spring.SetTeamResource(team, "es", 100000) end
        if frame % fps == 0 then Spring.AddTeamResource(team, "e", 100000) end
    end
    if frame < nextWave then return end
    if frame == nextWave then
        if wave == 0 then for _,id in ipairs(Spring.GetAllFeatures()) do terrain[id]=true end end
        members = {}
        setup(frame)
    elseif frame == begin then
        for _,lane in ipairs(lanes) do engage(lane) end
    elseif frame > begin then
        local done = true
        for _,lane in ipairs(lanes) do
            if not lane.done then record(lane, frame) end
            if not lane.done then done = false end
        end
        if done then
            if wave == #waves then
                if arenaSeed then
                    local expected = headToHead and 64 or (pelagic or union) and 320 or 640
                    assert(scored == expected, "missing arena trials")
                    -- A mixed army can still make contact while one of its
                    -- types never fires. Exclude death explosions and torpedoes.
                    for def, hits in pairs(deckHits) do
                        assert(hits > 0, "no deck weapon hits for " .. UnitDefs[def].name)
                    end
                    return true
                end
                assert(scored == 256, "missing trials")
                for _,group in ipairs(groups) do
                    for _,list in ipairs(group) do
                        local row = margins[list[1]]
                        Spring.Echo(string.format("WR_FACTIONS mean %s Dust=%+.1f Armada=%+.1f Cortex=%+.1f Legion=%+.1f",
                            list[1], unpack(row)))
                    end
                end
                return true
            end
            nextWave = frame + 5 * fps
        end
    end
end

function gadget:GameFrame(frame)
    if frame % 5 ~= 0 or frame < 5*fps then return end
    local ok, result = pcall(run, frame)
    if not ok or result then
        Spring.Echo(ok and "WR_FACTIONS PASS ground" or "WR_FACTIONS FAIL "..tostring(result))
        Spring.SetGameRulesParam("wr_matchups_done", 1)
        gadgetHandler:RemoveGadget(self)
    end
end
