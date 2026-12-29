local bonuses = VFS.Include("luarules/configs/zzz_arms_race_bonuses.lua")

return function(requiredEra, choices)
    local effects = {}
    local shields = {}
    local warned = false

    -- BAR composes named modifiers, preserving health fractions, veterancy
    -- and reload progress. A separate source per era lets bonuses stack.
    local function modify(id, defID, era, bonus, enable, created)
        if bonus.metal or bonus.energy then return end
        local ud = UnitDefs[defID]
        if not ud or (bonus.target == "mobile" and ud.isImmobile)
            or (bonus.target == "structure" and not ud.isImmobile)
            or (bonus.target == "builder" and not ud.isBuilder) then return end

        if bonus.shieldCharge then
            shields[id] = nil
            if enable then
                for slot, weapon in ipairs(ud.weapons) do
                    local power = WeaponDefs[weapon.weaponDef].shieldPower or 0
                    if power > 0 then
                        shields[id] = { slot = slot, max = power, charge = power * bonus.shieldCharge }
                        break
                    end
                end
            end
            return
        end

        local attrs = GG.UnitAttributes
        if not (attrs and attrs.SetUnitModifier and attrs.SetUnitWeaponModifier) then
            if not warned then
                Spring.Echo("[Arms Race] Update BAR to enable unit and weapon bonuses. Income and shield bonuses remain active.")
                warned = true
            end
            return
        end

        local source = "arms_race_" .. era
        local factor = enable and bonus.factor or nil
        if bonus.experimentalCost then
            -- Keep a discounted unit's cost when gifted, so its new owner
            -- cannot reclaim it at full price. Completed units get no rebate.
            if enable and requiredEra[defID] == 4 and (created or Spring.GetUnitIsBeingBuilt(id)) then
                attrs.SetUnitModifier(id, "metalCost", bonus.experimentalCost, source)
                attrs.SetUnitModifier(id, "energyCost", bonus.experimentalCost, source)
            end
        elseif bonus.attribute then
            attrs.SetUnitModifier(id, bonus.attribute, factor, source)
        elseif bonus.weapon and ud.weapons[1] then
            attrs.SetUnitWeaponModifier(id, attrs.WEAPON_ALL, bonus.weapon, factor, source)
        end
    end

    function effects.Apply(teamID, era, index)
        local bonus = bonuses[era][index]
        if bonus.metal or bonus.energy then return end
        for _, id in ipairs(Spring.GetTeamUnits(teamID)) do
            modify(id, Spring.GetUnitDefID(id), era, bonus, true)
        end
    end

    local function applyChoices(id, defID, teamID, enable, created)
        local picks = choices[teamID]
        if not picks then return end
        for era = 2, 6 do
            local bonus = bonuses[era][picks[era]]
            if bonus then modify(id, defID, era, bonus, enable, created) end
        end
    end

    function effects.UnitCreated(id, defID, teamID)
        applyChoices(id, defID, teamID, true, true)
    end

    function effects.UnitGiven(id, defID, teamID, oldTeam)
        applyChoices(id, defID, oldTeam, false)
        applyChoices(id, defID, teamID, true)
    end

    function effects.UnitDestroyed(id)
        shields[id] = nil
    end

    function effects.GameFrame(frame)
        if frame % Game.gameSpeed ~= 0 then return end
        for teamID, picks in pairs(choices) do
            local _, _, dead = Spring.GetTeamInfo(teamID, false)
            if not dead then
                for era = 2, 6 do
                    local bonus = bonuses[era][picks[era]]
                    if bonus then
                        if bonus.metal then Spring.AddTeamResource(teamID, "metal", bonus.metal) end
                        if bonus.energy then Spring.AddTeamResource(teamID, "energy", bonus.energy) end
                    end
                end
            end
        end

        -- Only inspect shield generators with this bonus. BAR implements
        -- shield downtime separately from the engine's enabled flag.
        local state = GG.Shields and GG.Shields.GetUnitShieldState or Spring.GetUnitShieldState
        for id, shield in pairs(shields) do
            local enabled, power = state(id)
            if enabled == 1 and power and power >= 0 and power < shield.max
                and Spring.GetUnitIsActive(id) and not Spring.GetUnitIsStunned(id) then
                Spring.SetUnitShieldState(id, shield.slot, math.min(power + shield.charge, shield.max))
            end
        end
    end

    return effects
end
