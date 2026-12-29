import { SKYFAIR_TOWERS, TD_BUILTIN_TOWERS } from '@within-reason/shared';
import { it } from 'vitest';
import { buildTdTweakDefs } from '../src/rooms/tdTweakDefs.js';
import { runLuaFixture } from './luaFixture.js';

it.each([false, true])('clones just the available TD tower rigs with Skyfair=%s', (skyfair) => {
  const stock = TD_BUILTIN_TOWERS.map(t => JSON.stringify(t.sourceUnitDef));
  const optional = skyfair ? SKYFAIR_TOWERS.map(id => JSON.stringify(id)) : [];
  runLuaFixture(`
    VFS = { Include = function(path) return dofile("mutators/tower-defense/"..path) end }
    UnitDefs = {}
    for _, id in ipairs({${stock.join(',')}}) do
      UnitDefs[id] = {
        script=id..".cob", footprintx=2, footprintz=2, usepiececollisionvolumes=true,
        customparams={normaltex="stock.dds"},
        weapons={{def="gun"}}, weapondefs={gun={damage={default=100}, reloadtime=1}},
      }
    end
    for _, id in ipairs({${optional.join(',')}}) do
      UnitDefs[id] = dofile("mutators/units/"..id.."/units/"..id..".lua")[id]
    end
    ${buildTdTweakDefs()}

    local forms = VFS.Include("luarules/configs/zzz_td_progression.lua").evolutions
    local function asset(path)
      local file = assert(io.open("mutators/tower-defense/"..path, "rb"))
      local data = file:read("*a")
      file:close()
      return data
    end
    for i = 1, 2 do
      assert(asset("unittextures/zzz_td_evolved_"..i..".png"):sub(2, 4) == "PNG")
    end
    local count = 0
    for id, ud in pairs(UnitDefs) do
      if id:match("^zzz_td_evo_") then
        count = count + 1
        local baseId = ud.customparams.td_base_tower
        local base = UnitDefs[baseId]
        assert(base.customparams.td_evolved_def == id and not ud.customparams.td_evolved_def)
        assert(ud.objectname == id..".s3o" and ud.buildpic == id..".png")
        local model = asset("objects3d/"..ud.objectname)
        assert(model:sub(1, 11) == "Spring unit")
        assert(model:find("zzz_td_evolved_1.png", 1, true) and model:find("zzz_td_evolved_2.png", 1, true))
        assert(asset("unitpics/"..ud.buildpic):sub(2, 4) == "PNG")
        assert(ud.customparams.i18n_en_humanname == forms[baseId].name)
        assert(ud.customparams.i18n_en_tooltip == forms[baseId].description)
        assert(ud.footprintx == base.footprintx and ud.footprintz == base.footprintz)
        if baseId:match("^zzz_skyfair_") then
          assert(ud.script == base.script and ud.script == baseId..".lua")
        else
          assert(ud.script == "zzz_td_evolved.lua" and not ud.usepiececollisionvolumes)
          assert(not ud.customparams.normaltex and base.customparams.normaltex == "stock.dds")
        end
        for key, weapon in pairs(base.weapondefs or {}) do
          local clone = ud.weapondefs[key]
          assert(clone.damage ~= weapon.damage and clone.damage.default == weapon.damage.default)
          assert(clone.reloadtime == weapon.reloadtime)
        end
      end
    end
    assert(count == ${stock.length + optional.length})
    assert(UnitDefs.armhlt.weapondefs.gun.damage.default == 100)
    assert(UnitDefs.zzz_td_evo_hlt.weapondefs.gun.damage.default == 185)
  `);
});
