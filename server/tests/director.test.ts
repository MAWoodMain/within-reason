import { describe, expect, it } from 'vitest';
import { availableActions, evaluateTdStandardRules } from '@within-reason/shared';
import { directorCommand, parseDirector } from '../src/games/director.js';
import { tdWaves, tdVfs } from './tdFixture.js';
import { runLuaFixture } from './luaFixture.js';

describe('co-op director', () => {
  it('runs the same adaptive game twice without external input or changing the announced wave', () => {
    const run = tdWaves.replace('td_mode="1"', 'td_mode="1",td_director="adaptive"') + `
      start(catMod.build({}))
      local before3, before4 = td.GetWavePlan(3).totalHp, td.GetWavePlan(4).totalHp
      clear(1)
      clear(2)
      assert(rules.td_director_status:find("^105:4:1:0:0:1:clean:2:"))
      assert(td.GetWavePlan(3).totalHp == before3)
      assert(td.GetWavePlan(4).totalHp > before4)
      clear(3)
      clear(4)
      assert(rules.td_director_status:find("^110:6:2"))
    `;
    runLuaFixture(run);
    runLuaFixture(run);
  });
  it('rejects player impersonation, duplicate changes and resume after defender stop', () => {
    runLuaFixture(tdWaves.replace('td_mode="1"', 'td_mode="1",td_director="manual"') + `
      start(catMod.build({}))
      clear(1)
      local function send(rev, action, id)
        gadget:GotChatMsg("wrd "..rev.." 1 "..frame.." "..action, id or 255)
      end
      send(0,"harder",0)
      send(0,"adaptive")
      send(0,"raise10")
      send(1,"raise10")
      send(0,"pause")
      assert(rules.td_director_status:find("^110:3:1:0:0:0:raise10"))
      send(1,"pause")
      assert(rules.td_director_status:find("^110:3:2:1:0:0:pause"))
      gadget:RecvLuaMsg("td_director_stop",0)
      send(3,"resume")
      assert(rules.td_director_status:find("^110:3:3:1:1:0:stopped"))
    `);
  });
  it('caps stacked adjustments, eases leaks and respects observation', () => {
    runLuaFixture(tdVfs + `
      Spring={SetGameRulesParam=function() end}
      local new=VFS.Include("luarules/configs/zzz_td_director.lua")
      local d=new("adaptive",0,30)
      for i=1,15 do d.clear(i,i*30,3,10,20) end
      assert(d.percent(20)==70)
      d=new("manual",0,30)
      for i=1,5 do
        local wave=i*2
        d.command("wrd "..(i-1).." "..wave.." 1 raise10",wave,1)
      end
      assert(d.percent(20)==130)
      d=new("observe",0,30)
      d.command("wrd 0 1 1 raise10",1,1)
      assert(d.percent(20)==100)
    `);
    expect(evaluateTdStandardRules({td_director:'manual'},[],false)).toContain('td_director=manual');
  });
  it('accepts only bounded, fresh and revision-matched commands', () => {
    const wire='wrd1:300:3:15:20:12:PREP:105:3:1:0:0:1:clean:1:120:30';
    const sample=parseDirector(wire,'adaptive',0)!;
    expect(parseDirector(wire,'off')).toBeUndefined();
    expect(parseDirector(wire+':extra','manual')).toBeUndefined();
    expect(parseDirector(wire.replace('105','150'),'adaptive')).toBeUndefined();
    const change={attempt:'synthetic',action:'easier' as const,wave:3,revision:1};
    expect(directorCommand(sample,change,10)).toBe('/luarules wrd 1 3 300 easier');
    expect(directorCommand(sample,{...change,revision:0},10)).toBeUndefined();
    expect(availableActions({...sample,totalWaves:4},1)).not.toContain('harder');
    expect(availableActions(sample,16000)).toEqual(['pause']);
    expect(availableActions({...sample,mode:'observe'},1)).toEqual([]);
  });
});
