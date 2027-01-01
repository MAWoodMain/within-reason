-- Each attacker has its own target. Count only damage to that target,
-- including EMP. The vacuum's proximity blast can outlive its owner.
function gadget:GetInfo()
    return {name = "Union ground combat", layer = 500, enabled = true}
end
if not gadgetHandler:IsSyncedCode() then
    function gadget:GameFrame(frame)
        if frame == 1 then Spring.SendCommands("setminspeed 30", "setmaxspeed 30") end
        if frame > 2200 or Spring.GetGameRulesParam("union_done") then Spring.SendCommands("quitforce") end
    end
    return
end

local names = {
    "foreman", "pw", "rock", "ham", "jeth", "war", "fast",
    "zeus", "fido", "snipe", "aak", "spid", "fav", "art",
    "janus", "sam", "pincer", "croc", "mart", "merl", "york",
    "banth", "vang", "toaster", "spin", "fridge", "roomba", "blender",
}
local air = {jeth=true, aak=true, sam=true, york=true}
local gap = {merl=420, vang=440, banth=320, toaster=140, fav=135, pw=140, blender=170}
local targets, hits = {}, {}

function gadget:UnitDamaged(id, _, _, damage, emp, weapon, _, attacker)
    local test = targets[id]
    if not test or damage <= 0 or hits[test.key] then return end
    if test.key == "roomba" then
        if not WeaponDefs[weapon] or WeaponDefs[weapon].name ~= UnitDefNames.zzz_union_roomba.selfDExplosion then return end
    elseif attacker ~= test.source then return end
    if test.key == "spid" and not emp then return end
    hits[test.key] = true
    Spring.Echo("WR_FACTIONS hit", test.key, damage, emp and "EMP" or "damage")
end

local function deploy(i, key)
    local x, z = 420 + ((i-1)%4)*900, 780 + math.floor((i-1)/4)*420
    local unit = assert(Spring.CreateUnit("zzz_union_"..key, x, Spring.GetGroundHeight(x,z), z, 1, 0))
    local tx = x + (gap[key] or 195)
    local y = Spring.GetGroundHeight(tx,z) + (air[key] and 110 or 0)
    local enemy = assert(Spring.CreateUnit(air[key] and "armbrawl" or "armbull", tx, y, z, 3, 1))
    Spring.GiveOrderToUnit(enemy, CMD.FIRE_STATE, {0}, {})
    Spring.MoveCtrl.Enable(enemy)
    Spring.MoveCtrl.SetPosition(enemy, tx, y, z)
    Spring.SetUnitAlwaysVisible(enemy, true)
    targets[enemy] = {key=key, source=unit}
    Spring.GiveOrderToUnit(unit, CMD.FIRE_STATE, {1}, {})
    Spring.GiveOrderToUnit(unit, CMD.ATTACK, {enemy}, {})
end

function gadget:GameFrame(frame)
    if frame == 150 then
        for i, key in ipairs(names) do deploy(i, key) end
    elseif frame > 150 and frame % 30 == 0 then
        Spring.AddTeamResource(0, "e", 5000)
        local missing = {}
        for _, key in ipairs(names) do
            if not hits[key] then missing[#missing+1] = key end
        end
        if #missing == 0 or frame >= 2100 then
            Spring.Echo(#missing == 0 and "WR_FACTIONS PASS Union ground combat" or
                "WR_FACTIONS FAIL no hit from "..table.concat(missing, ", "))
            Spring.SetGameRulesParam("union_done", 1)
        end
    end
end
