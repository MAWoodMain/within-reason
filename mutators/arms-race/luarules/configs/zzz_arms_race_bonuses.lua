-- The synced gadget and choice cards share the same era and slot indices.
return {
    [2] = {
        { name = "Ore Convoys", description = "+4 metal per second.", metal = 4 },
        { name = "Hull Plating", description = "+10% health for mobile units.",
          target = "mobile", attribute = "maxHealth", factor = 1.10 },
        { name = "Recon Optics", description = "+12% sight range for units and structures.",
          attribute = "losRadius", factor = 1.12 },
    },
    [3] = {
        { name = "Assembly Lines", description = "+20% build power for factories and builders.",
          target = "builder", attribute = "buildSpeed", factor = 1.20 },
        { name = "Power Grid", description = "+350 energy per second.", energy = 350 },
        { name = "Bunkers", description = "+20% health for structures.",
          target = "structure", attribute = "maxHealth", factor = 1.20 },
    },
    [4] = {
        { name = "Mass Production", description = "Experimental units cost 15% less metal and energy.",
          experimentalCost = 0.85 },
        { name = "Shield Capacitors", description = "Active shields regain an extra 3% of capacity per second.",
          shieldCharge = 0.03 },
        { name = "Precision Targeting", description = "+10% weapon range for units and structures.",
          weapon = "maxWeaponRange", factor = 1.10 },
    },
    [5] = {
        { name = "Heavy Batteries", description = "+15% weapon damage for structures.",
          target = "structure", weapon = "damage", factor = 1.15 },
        { name = "Deep Mining", description = "+20 metal per second.", metal = 20 },
        { name = "Rapid Fire", description = "Mobile units take 10% less time to reload.",
          target = "mobile", weapon = "reloadTime", factor = 0.90 },
    },
    [6] = {
        { name = "Overkill", description = "+15% weapon damage for units and structures.",
          weapon = "damage", factor = 1.15 },
        { name = "Last Stand", description = "+20% health for units and structures.",
          attribute = "maxHealth", factor = 1.20 },
        { name = "War Economy", description = "+30% build power for factories and builders.",
          target = "builder", attribute = "buildSpeed", factor = 1.30 },
    },
}
