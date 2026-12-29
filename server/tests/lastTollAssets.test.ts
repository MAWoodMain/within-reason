import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { hasValidImageMagic, parseS3oHeader } from '../src/mutators/index.js';
import { runLuaFixture } from './luaFixture.js';

const root = path.resolve(import.meta.dirname, '../../mutators/last-toll');
const read = (name: string) => fs.readFileSync(path.join(root, name));

// The S3O root and each child supply the names available to piece() in LuaUnitScript.
function modelPieces(data: Buffer) {
  const names = new Set<string>();
  const visit = (offset: number) => {
    const start = data.readUInt32LE(offset);
    const name = data.toString('ascii', start, data.indexOf(0, start));
    expect(name).toMatch(/^[a-z0-9_]+$/);
    expect(names.has(name)).toBe(false);
    names.add(name);
    const count = data.readUInt32LE(offset + 4);
    const children = data.readUInt32LE(offset + 8);
    for (let i = 0; i < count; i++) visit(data.readUInt32LE(children + i * 4));
  };
  visit(data.readUInt32LE(36));
  return [...names];
}

it('binds the eighteen mission actors to their actual textures, scripts and animated pieces', () => {
  const { units } = JSON.parse(read('pack.json').toString());
  const labels = JSON.parse(read('language/en/zzz_lt_assets.json').toString()).units;
  expect(units).toHaveLength(18);
  const actors: string[] = [];
  for (const unit of units) {
    const id = unit.id;
    expect(id).toMatch(/^zzz_lt_[a-z]+$/);
    expect(labels.names[id]).toBe(unit.name);
    expect(labels.descriptions[id]).toBe(unit.description);
    const model = read(`objects3d/${id}.s3o`);
    const header = parseS3oHeader(model);
    if (!header.ok) throw new Error(`${id}: ${header.error}`);
    for (const file of [`unittextures/${header.tex1}`, `unittextures/${header.tex2}`, `unitpics/${id}.png`]) {
      expect(hasValidImageMagic(file, read(file)), file).toBe(true);
      expect(unit.files).toContain(file);
    }
    const pieces = modelPieces(model).map(name => `["${name}"]=true`).join(',');
    actors.push(`${id}={mobile=${unit.kind === 'unit'}, pieces={${pieces}}}`);
  }

  runLuaFixture(`
    local actors = {${actors.join(',')}}
    local defs = dofile("mutators/last-toll/units/zzz_lt_assets.lua")
    x_axis, y_axis, z_axis = 1, 2, 3
    SFX = {SHATTER=1}
    function noop() end
    Signal, SetSignalMask, WaitForTurn, Explode = noop, noop, noop, noop
    Sleep = coroutine.yield
    unitID, unitDefID = 1, 1
    local rules = {}
    Spring = {
      GetGameRulesParam = function(key) return rules[key] end,
      GetUnitVelocity = function() return 0,0,2 end, GetUnitDirection = function() return 0,0,1 end,
      GetGameFrame = function() return 5 end,
    }
    local count = 0
    for id, def in pairs(defs) do
      local actor = assert(actors[id], id)
      assert(def.objectname == id..".s3o" and def.buildpic == id..".png")
      assert(not def.capturable and not def.reclaimable and def.cantbetransported)
      assert(def.repairable and not def.buildoptions and def.health > 0)
      if actor.mobile then
        assert(def.canmove and def.speed > 0 and (def.movementclass or def.canfly))
      else
        assert(not def.canmove and #def.yardmap == def.footprintx*def.footprintz)
      end
      local threads, animated = {}, false
      function piece(name) assert(actor.pieces[name], id.." missing "..name) return name end
      function animate(name, axis) assert(actor.pieces[name] and axis) animated = true end
      Turn, Spin, StopSpin, Move = animate, animate, animate, animate
      function StartThread(fn) threads[#threads+1] = coroutine.create(fn) end
      UnitDefs, script = {{customParams=def.customparams}}, {}
      dofile("mutators/last-toll/scripts/"..def.script)
      script.Create()
      if actor.mobile then script.StartMoving() end
      for step = 1,4 do
        rules.lt_stage, rules.lt_phase = math.min(step,3), step == 4 and 3 or 2
        for _,thread in ipairs(threads) do
          if coroutine.status(thread) ~= "dead" then assert(coroutine.resume(thread)) end
        end
      end
      if actor.mobile then script.StopMoving() end
      if id == "zzz_lt_assessor" then
        assert(def.weapondefs.cutter.damage.default > 0)
        assert(script.AimWeapon1(1,.2) and script.QueryWeapon1()=="flare")
      else
        assert(not def.weapons)
      end
      assert(animated and script.Killed()==0, id)
      count = count+1
    end
    assert(count==18)
  `);
});
