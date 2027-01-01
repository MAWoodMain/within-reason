function script.Killed(recentDamage, maxHealth)
    if UnitDefs[unitDefID].customParams.objectify then return 1 end
    return recentDamage > maxHealth * .5 and 2 or 1
end
