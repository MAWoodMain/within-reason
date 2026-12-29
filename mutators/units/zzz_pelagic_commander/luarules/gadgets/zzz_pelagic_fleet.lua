function gadget:GetInfo()
    return {
        name = "Pelagic fleet operations",
        desc = "Launch reconnaissance decoys and carrier patrols, restrict deep-water construction",
        layer = 1, enabled = true,
    }
end

if not gadgetHandler:IsSyncedCode() then return false end

local DECOY = 34582
local LIFE = 20 * Game.gameSpeed
local RELOAD = 30 * Game.gameSpeed
local LAUNCH = 8 * Game.gameSpeed
local shelf = UnitDefNames.zzz_pelagic_shelf.id
local angler = UnitDefNames.zzz_pelagic_angler.id
local deepBuild = {
    [UnitDefNames.zzz_pelagic_advanced.id] = angler,
    [UnitDefNames.zzz_pelagic_gantry.id] = shelf,
}
local decoyButton = {
    id = DECOY, type = CMDTYPE.ICON, name = "Decoy", action = "pelagicdecoy",
    tooltip = "Release a controllable sonar decoy for 20 seconds. Recharges in 30 seconds.",
}

local carriers, home, expires, recharge, pending = {}, {}, {}, {}, {}

local function shallow(id, product)
    local x, _, z = Spring.GetUnitPosition(id)
    return x and Spring.GetGroundHeight(x, z) > -UnitDefs[product].minWaterDepth
end

function gadget:UnitCreated(id, defID)
    local product = deepBuild[defID]
    if product and shallow(id, product) then
        local index = Spring.FindUnitCmdDesc(id, -product)
        if index then Spring.EditUnitCmdDesc(id, index, { disabled = true }) end
    end
end

function gadget:UnitFinished(id, defID)
    if defID == angler then
        if not Spring.FindUnitCmdDesc(id, DECOY) then Spring.InsertUnitCmdDesc(id, decoyButton) end
    elseif defID == shelf then
        carriers[id] = { nextLaunch = Spring.GetGameFrame() + LAUNCH, fighters = {}, count = 0 }
    end
end

local function ready(id)
    return not Spring.GetUnitIsStunned(id) and not Spring.GetUnitTransporter(id)
end

function gadget:AllowCommand(id, defID, team, cmd, params, options, tag, player, synced, lua, inserted)
    if cmd == DECOY then
        if not inserted and defID == angler and not recharge[id] and ready(id) then
            -- Create on the next simulation tick, outside command dispatch.
            pending[id] = team
        end
        return false
    end
    local product = deepBuild[defID]
    if product and cmd == -product and not options.right then return not shallow(id, product) end
    return true
end

local function deploy(id, team, frame)
    if Spring.GetUnitTeam(id) ~= team or not ready(id) then return end
    local x, y, z = Spring.GetUnitPosition(id)
    local dx, _, dz = Spring.GetUnitDirection(id)
    local tx, tz = x + 48 * dx, z + 48 * dz
    if tx < 0 or tx > Game.mapSizeX or tz < 0 or tz > Game.mapSizeZ or Spring.GetGroundHeight(tx,tz) > -34 then
        tx, tz = x, z
    end
    local decoy = Spring.CreateUnit("zzz_pelagic_decoy", tx, y, tz, 0, team)
    if not decoy then return end
    expires[decoy] = frame + LIFE
    recharge[id] = frame + RELOAD
    Spring.EditUnitCmdDesc(id, Spring.FindUnitCmdDesc(id, DECOY), { disabled = true })
    SendToUnsynced("zzz_pelagic_fx", "sonar", id)
    local gx, gz = tx + 600 * dx, tz + 600 * dz
    Spring.GiveOrderToUnit(decoy, CMD.MOVE, {
        math.max(0, math.min(Game.mapSizeX, gx)), 0, math.max(0, math.min(Game.mapSizeZ, gz)),
    }, 0)
end

local function launch(id, wing, frame)
    if not ready(id) then return end
    local team = Spring.GetUnitTeam(id)
    if not Spring.UseTeamResource(team, "energy", 300) then return end
    local pad = Spring.GetUnitPieceMap(id).pad
    local x, y, z = Spring.GetUnitPiecePosDir(id, pad)
    local fighter = Spring.CreateUnit("zzz_pelagic_shrimp", x, y + 6, z, Spring.GetUnitBuildFacing(id), team)
    if not fighter then
        Spring.AddTeamResource(team, "energy", 300)
        return
    end
    home[fighter] = id
    wing.fighters[fighter] = true
    wing.count = wing.count + 1
    wing.nextLaunch = frame + LAUNCH
    Spring.SetUnitNoSelect(fighter, true)
    Spring.GiveOrderToUnit(fighter, CMD.GUARD, {id}, 0)
end

function gadget:GameFrame(frame)
    for id, team in pairs(pending) do
        pending[id] = nil
        deploy(id, team, frame)
    end
    if frame % 10 ~= 0 then return end
    for id, deadline in pairs(expires) do
        if frame >= deadline then Spring.DestroyUnit(id, false, true) end
    end
    for id, deadline in pairs(recharge) do
        if frame >= deadline then
            recharge[id] = nil
            Spring.EditUnitCmdDesc(id, Spring.FindUnitCmdDesc(id, DECOY), { disabled = false })
        end
    end
    for id, wing in pairs(carriers) do
        if wing.count < 4 and frame >= wing.nextLaunch then launch(id, wing, frame) end
    end
end

local function retire(id)
    local wing = carriers[id]
    if wing then
        carriers[id] = nil
        for fighter in pairs(wing.fighters) do
            home[fighter] = nil
            Spring.DestroyUnit(fighter, false, true)
        end
    elseif home[id] then
        local parent = carriers[home[id]]
        parent.fighters[id] = nil
        parent.count = parent.count - 1
        parent.nextLaunch = Spring.GetGameFrame() + LAUNCH
        home[id] = nil
    end
end

function gadget:UnitDestroyed(id)
    pending[id], expires[id], recharge[id] = nil, nil, nil
    retire(id)
end

function gadget:UnitGiven(id, defID)
    if carriers[id] then
        retire(id)
        self:UnitFinished(id, defID)
    end
end

function gadget:Initialize()
    gadgetHandler:RegisterCMDID(DECOY)
    gadgetHandler:RegisterAllowCommand(DECOY)
    gadgetHandler:RegisterAllowCommand(-angler)
    gadgetHandler:RegisterAllowCommand(-shelf)
    for _, id in ipairs(Spring.GetAllUnits()) do
        local defID = Spring.GetUnitDefID(id)
        self:UnitCreated(id, defID)
        if not Spring.GetUnitIsBeingBuilt(id) then self:UnitFinished(id, defID) end
    end
end
