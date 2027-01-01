-- npm run verify:factions -- --union --exercise=naval
-- One shooter per trial in a deep-water bay. Require attributed damage on
-- the correct target class, including secondary AA and anti-sub weapons.
function gadget:GetInfo()
    return {name = "Union naval gunnery", layer = 500, enabled = true}
end

if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 45", "setmaxspeed 45") end
        if frame >= 16000 or Spring.GetGameRulesParam("union_naval_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local surface, air, submerged = "armbats", "armbrawl", "armsub"
local trials = {
    {"decade",surface}, {"pt",surface}, {"pt",air}, {"pship",surface},
    {"sub",surface}, {"subk",submerged}, {"dishwasher",surface}, {"dishwasher",submerged},
    {"crus",surface,2}, {"crus",submerged}, {"aas",air,2}, {"bats",surface},
    {"mship",surface}, {"mship",air}, {"fhlt",surface}, {"frt",air}, {"fflak",air},
    {"tl",submerged}, {"atl",submerged},
}
local shooter, target, start, hit, weapons, approach
local x, z = 4650, 1400
local index, failures = 0, 0

function gadget:UnitDamaged(id, _, _, damage, emp, weapon, _, attacker)
    if id == target and attacker == shooter and not emp and weapon and weapon >= 0 and damage > 0 and not weapons[weapon] then
        weapons[weapon] = true
        hit = hit + 1
        Spring.Echo("WR_FACTIONS naval hit", trials[index][1], trials[index][2], WeaponDefs[weapon].name, damage)
    end
end

function gadget:GameFrame(frame)
    if frame < 150 or frame % 10 ~= 0 then return end
    if approach then
        local px = Spring.GetUnitPosition(shooter)
        if px < x - 50 and frame - approach < 180 then return end
        if px < x - 50 then
            Spring.Echo("WR_FACTIONS FAIL naval movement", trials[index][1])
            failures = failures + 1
        end
        approach = nil
    elseif start then
        local required = trials[index][3] or 1
        if hit < required and frame - start < 540 then return end
        if hit < required then
            Spring.Echo("WR_FACTIONS FAIL naval miss", trials[index][1], trials[index][2])
            failures = failures + 1
        end
        for _, id in ipairs({shooter, target}) do
            if Spring.ValidUnitID(id) then Spring.DestroyUnit(id, false, true) end
        end
        start, target, shooter = nil, nil, nil
        return
    else
        index = index + 1
        if index > #trials then
            if failures == 0 then Spring.Echo("WR_FACTIONS PASS Union naval gunnery", #trials) end
            Spring.SetGameRulesParam("union_naval_done", 1)
            gadgetHandler:RemoveGadget(self)
            return
        end
        local def = UnitDefNames["zzz_union_" .. trials[index][1]]
        local mobile = def.speed > 0
        shooter = assert(Spring.CreateUnit(def.id, mobile and x - 100 or x, 0, z, 1, 0), def.name)
        if mobile then
            Spring.GiveOrderToUnit(shooter, CMD.MOVE, {x+60, 0, z}, {})
            approach = frame
            return
        end
    end
    local key, opponent = unpack(trials[index])
    local distance = opponent == air and 380 or key == "mship" and 430 or 230
    local y = opponent == air and 130 or opponent == submerged and -45 or 0
    target = assert(Spring.CreateUnit(opponent, x + distance, y, z, 3, 1), opponent)
    Spring.GiveOrderToUnit(target, CMD.FIRE_STATE, {0}, {})
    Spring.GiveOrderToUnit(target, CMD.MOVE_STATE, {0}, {})
    Spring.GiveOrderToUnit(shooter, CMD.ATTACK, {target}, {})
    start, hit, weapons = frame, 0, {}
end
