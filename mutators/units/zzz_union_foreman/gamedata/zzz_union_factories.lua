-- Keep the original footprints, yard maps, waterlines and wrecks. Each
-- production model places its midpoint at the center of the new housing.
return function(roster)
    for key, factory in pairs(roster) do
        if factory.customparams.union_line then
            local id = "zzz_union_" .. key
            factory.objectname = id .. ".s3o"
            factory.buildpic = id .. ".png"
            factory.script = "zzz_union_factory.lua"
            factory.collisionvolumeoffsets = "0 0 0"
            factory.usepiececollisionvolumes = nil
            factory.customparams.model_author = "Within Reason"
            factory.customparams.normaltex = nil
        end
    end
end
