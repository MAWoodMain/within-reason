function gadget:GetInfo()
    return {
        name = "Pelagic pressure hulls",
        desc = "Switch propulsion and weapons at the shore and deploy Barnacles",
        layer = 1, enabled = true,
    }
end

local audioKey = "zzz_pelagic_fx"
if not gadgetHandler:IsSyncedCode() then
    local function play(_, effect, id)
        local _, fullView = Spring.GetSpectatingState()
        if not fullView and not Spring.IsUnitInLos(id, Spring.GetMyAllyTeamID()) then return end
        local x, y, z = Spring.GetUnitPosition(id)
        if x then Spring.PlaySoundFile("sounds/zzz_pelagic_" .. effect .. ".wav", 0.7, x, y, z, "sfx") end
    end

    function gadget:Initialize()
        gadgetHandler:AddSyncAction(audioKey, play)
    end

    function gadget:Shutdown()
        gadgetHandler:RemoveSyncAction(audioKey)
    end

    return
end

local ANCHOR = 34581
local barnacle = UnitDefNames.zzz_pelagic_barnacle.id
local mudskipper = UnitDefNames.zzz_pelagic_mudskipper.id
local dual = {}
for _, name in ipairs({
    "commander", "mudskipper", "sandcrab", "barnacle", "hammerhead",
    "dreadnought", "cuttlefish", "lobster", "kraken",
}) do
    dual[UnitDefNames["zzz_pelagic_" .. name].id] = true
end
local mobile = {}
local visible = { inlos = true }

-- Use the sea floor for both walking and surface hulls. Position Y for a
-- hovering Mudskipper can be above sea level even in the middle of an ocean.
local function atSea(id)
    local x, _, z = Spring.GetUnitPosition(id)
    return x and Spring.GetGroundHeight(x, z) < -5
end

local function deckTarget(target)
    local def = UnitDefs[Spring.GetUnitDefID(target)]
    if not def then return false end
    if (def.moveDef and def.moveDef.smClass == Game.speedModClasses.Hover) or not atSea(target) then
        return true
    end
    -- Some ships' collision boxes sit entirely above the waterline.
    -- A torpedo will pass harmlessly underneath those hulls.
    local _, _, _, _, middle = Spring.GetUnitPosition(target, true)
    local _, height, _, _, offset = Spring.GetUnitCollisionVolumeData(target)
    return middle and height and middle + offset >= height * 0.5
end

local function transform(id, wet, anchored)
    local env = Spring.UnitScript.GetScriptEnv(id)
    if env and env.PelagicTransform then
        Spring.UnitScript.CallAsUnit(id, env.PelagicTransform, wet, anchored)
    end
end

local function configure(id, hull, wet)
    if hull.wet ~= nil and wet ~= hull.wet then SendToUnsynced(audioKey, "dive", id) end
    hull.wet = wet
    Spring.SetUnitRulesParam(id, "pelagic_wet", wet and 1 or 0, visible)
    if dual[hull.def] then
        -- Don't stop an attack march at the range of the inactive gun.
        local range = Spring.GetUnitWeaponState(id, wet and 2 or 1, "range")
        Spring.SetUnitMaxRange(id, range)
    end
    if hull.def == barnacle then
        Spring.SetUnitRulesParam(id, "pelagic_deployed", hull.anchored and 1 or 0, visible)
    end
    local speed = hull.anchored and 0 or (wet and 1.35 or nil)
    if GG.UnitAttributes then
        -- Stack with BAR slows, formation speeds and other effects.
        GG.UnitAttributes.SetUnitModifier(id, "speed", speed, "pelagic_propulsion")
    else
        local maximum = UnitDefs[hull.def].speed * (speed or 1)
        Spring.MoveCtrl.SetGroundMoveTypeData(id, {maxSpeed = maximum, maxWantedSpeed = maximum})
    end
    transform(id, wet, hull.anchored)
end

local function anchorButton(anchored)
    return {
        id = ANCHOR, type = CMDTYPE.ICON_MODE, action = "pelagicanchor", name = "Anchor",
        params = { anchored and "1" or "0", "pelagicmobile", "pelagicanchored" },
        tooltip = "Anchor to fire. Release the stabilizers to move again.",
    }
end

function gadget:UnitFinished(id, defID)
    local def = UnitDefs[defID]
    if not def.name:match("^zzz_pelagic_") or def.isAirUnit then return end
    local wet = atSea(id)
    if dual[defID] or defID == UnitDefNames.zzz_pelagic_tender.id
            or defID == UnitDefNames.zzz_pelagic_architect.id or defID == UnitDefNames.zzz_pelagic_skiff.id then
        local anchored = Spring.GetUnitRulesParam(id, "pelagic_deployed") == 1
        if defID == barnacle and not Spring.FindUnitCmdDesc(id, ANCHOR) then
            Spring.InsertUnitCmdDesc(id, anchorButton(anchored))
        end
        mobile[id] = { def = defID, anchored = anchored }
        configure(id, mobile[id], wet)
    else
        Spring.SetUnitRulesParam(id, "pelagic_wet", wet and 1 or 0, visible)
        transform(id, wet, false)
    end
end

function gadget:UnitDestroyed(id)
    mobile[id] = nil
end

function gadget:GameFrame(frame)
    if frame % 10 ~= 0 then return end
    for id, hull in pairs(mobile) do
        local wet = atSea(id)
        if wet ~= nil and wet ~= hull.wet then configure(id, hull, wet) end
    end
end

function gadget:AllowWeaponTarget(id, target, slot)
    local hull = mobile[id]
    if not hull or not dual[hull.def] or slot > 2 then return true end
    if hull.def == barnacle and not hull.anchored then return false end
    if hull.def == mudskipper and hull.wet and deckTarget(target) then return slot == 1 end
    return slot == (hull.wet and 2 or 1)
end

function gadget:AllowCommand(id, defID, team, cmd, params, options, tag, player, synced, lua, inserted)
    if cmd ~= ANCHOR then return true end
    local hull = mobile[id]
    if not inserted and hull and defID == barnacle and not Spring.GetUnitIsStunned(id)
            and not Spring.GetUnitTransporter(id) then
        local anchor = params[1] == 1 or (params[1] == nil and not hull.anchored)
        if hull.anchored == anchor then return false end
        hull.anchored = anchor
        configure(id, hull, hull.wet)
        Spring.EditUnitCmdDesc(id, Spring.FindUnitCmdDesc(id, ANCHOR), anchorButton(hull.anchored))
        SendToUnsynced(audioKey, "deploy", id)
    end
    return false
end

function gadget:Initialize()
    GG.PelagicDeckTarget = deckTarget
    gadgetHandler:RegisterCMDID(ANCHOR)
    gadgetHandler:RegisterAllowCommand(ANCHOR)
    for defID in pairs(dual) do
        for slot = 1, 2 do
            local weapon = UnitDefs[defID].weapons[slot].weaponDef
            if gadgetHandler.RegisterWeaponTarget then
                gadgetHandler:RegisterWeaponTarget(weapon)
            else
                Script.SetWatchAllowTarget(weapon, true)
            end
        end
    end
    for _, id in ipairs(Spring.GetAllUnits()) do
        if not Spring.GetUnitIsBeingBuilt(id) then self:UnitFinished(id, Spring.GetUnitDefID(id)) end
    end
end

function gadget:Shutdown()
    GG.PelagicDeckTarget = nil
end
