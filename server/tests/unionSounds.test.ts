import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { runLuaFixture } from './luaFixture.js';

const pack = resolve(import.meta.dirname, '../../mutators/units/zzz_union_foreman');
const machines = ['foreman', 'roomba', 'spin', 'toaster', 'fridge', 'fryer', 'dishwasher', 'blender'];
const buildings = [
  'lab', 'vp', 'ap', 'sy', 'alab', 'avp', 'aap', 'asy', 'shltx',
  'mex', 'moho', 'makr', 'mmkr', 'mstor', 'estor', 'drag', 'rad',
  'solar', 'win', 'advsol', 'geo', 'fus', 'afus',
  'tide', 'fmkr', 'uwms', 'uwes', 'uwfus', 'uwmme', 'uwmmm',
  'nanotc', 'nanotcplat',
];

it('ships distinct mono PCM effects for each appliance and command with room for overlapping shots', () => {
  const clips = [
    ...machines, ...buildings, 'line', 'power', 'ready', 'move', 'attack', 'build',
    ...machines.map(name => name + '_fire'),
  ];
  const distinct = new Set<string>();
  for (const name of clips) {
    const dir = name.endsWith('_fire') ? 'weapons' : '';
    const wav = readFileSync(join(pack, 'sounds', dir, 'zzz_union_' + name + '.wav'));
    expect(wav.toString('ascii', 8, 16)).toBe('WAVEfmt ');
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(44100);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.toString('ascii', 36, 40)).toBe('data');
    expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
    const pcm = wav.subarray(44);
    distinct.add(pcm.toString('base64'));
    expect(pcm.readInt16LE(0)).toBe(0);
    expect(pcm.readInt16LE(pcm.length - 2)).toBe(0);
    let peak = 0;
    for (let i = 0; i < pcm.length; i += 2) peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
    expect(peak, name).toBeGreaterThan(0);
    expect(peak, name).toBeLessThan(32767);
  }
  expect(distinct.size).toBe(clips.length);
});

it('plays only local Union controls and rings once per capped production run', () => {
  runLuaFixture(`
    widget = {}
    CMD = { MOVE = 10, ATTACK = 20 }
    UnitDefs = {
        [11] = { name = "armcom" },
        [12] = { name = "zzz_union_vp", customParams = {union_line = "1"} },
        [13] = { name = "zzz_union_cv", customParams = {} },
    }
    local now, enabled, spectator, bonus, played = 0, 1, false, 0, nil
    Spring = {
        GetTimer = function() return now end,
        DiffTimers = function(a,b) return a-b end,
        GetConfigInt = function() return enabled end,
        GetSpectatingState = function() return spectator end,
        GetMyTeamID = function() return 1 end,
        GetUnitTeam = function(id) return id == 21 and 2 or 1 end,
        GetUnitDefID = function(id) return id == 21 and 1 or id end,
        GetSelectedUnits = function() return {1} end,
        GetUnitRulesParam = function(id, key)
            assert(id == 12 and key == "union_line_bonus")
            return bonus
        end,
        PlaySoundFile = function(path, gain, channel)
            assert(channel == "ui" and gain > 0 and not played)
            played = path
        end,
    }
    for id, name in ipairs({${machines.map(m => JSON.stringify(m)).join(', ')}}) do
        UnitDefs[id] = {name = "zzz_union_" .. name, customParams = {}}
    end
    for id, name in ipairs({${buildings.map(m => JSON.stringify(m)).join(', ')}}) do
        UnitDefs[id + 100] = {name = "zzz_union_" .. name, customParams = {}}
    end
    dofile("mutators/units/zzz_union_foreman/luaui/widgets/zzz_union_chimes.lua")
    widget:Initialize()
    local function heard(name)
        assert(played == "sounds/zzz_union_" .. name .. ".wav", name)
        now, played = now + 1, nil
    end
    for id = 1, 8 do
        widget:SelectionChanged({id})
        heard(UnitDefs[id].name:sub(11))
    end
    widget:SelectionChanged({11, 21})
    widget:SelectionChanged({11})
    assert(not played)
    widget:SelectionChanged({12})
    heard("vp")
    for id = 101, 100 + ${buildings.length} do
        widget:SelectionChanged({id})
        heard(UnitDefs[id].name:sub(11))
    end
    widget:SelectionChanged({13})
    heard("power")
    assert(widget:CommandNotify(CMD.MOVE) == false)
    widget:CommandNotify(CMD.ATTACK) -- suppress rapid repeat
    heard("move")
    widget:CommandNotify(CMD.ATTACK)
    heard("attack")
    widget:CommandNotify(-3)
    heard("build")
    enabled = 0
    widget:CommandNotify(CMD.ATTACK)
    enabled, spectator = 1, true
    widget:CommandNotify(CMD.ATTACK)
    spectator = false
    assert(not played)
    local function rollOut(speed, team)
        bonus = speed
        widget:UnitFromFactory(1, 1, team or 1, 12, 12)
        now = now + 6
    end
    rollOut(15, 2)
    rollOut(12)
    assert(not played)
    rollOut(15)
    heard("ready")
    rollOut(15)
    rollOut(3)
    assert(not played)
    rollOut(15)
    heard("ready")
  `);
});
