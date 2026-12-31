import { expect, it, vi } from 'vitest';
import type { SlotAssignment } from '@within-reason/shared';
import type { Accounts } from '../src/security/accounts.js';
import { Careers } from '../src/bar/careers.js';
import { poolFor, publicBar, type Career } from '../src/bar/public.js';
import { historyPage, strength } from '../src/metrics/history.js';
import { UserMetricsService } from '../src/metrics/userMetricsService.js';
import { balanceBySkill } from '../src/rooms/skillBalance.js';

const team = (name: string, winningTeam: boolean) => ({
  Players: [{ name, userId: name === 'Ace' ? 42 : 33, skill: '[21.50]' }], AIs: [], winningTeam,
});
const replay = {
  id: 'a'.repeat(32), startTime: '2026-01-01T00:00:00Z', durationMs: 120000,
  Map: { scriptName: 'Field' }, AllyTeams: [team('Ace',true), team('Botanist',false)],
};
const get = async (url: string) => {
  if (url.endsWith('cached-users')) return [{ username: 'Ace', id: 42 }];
  if (url.endsWith('leaderboard')) return [{season: 4}];
  if (url.endsWith('leaderboard/4')) return [{name: 'FFA', players:[{id:42,rating:25}]}];
  if (url.includes('/replays?')) {
    expect(new URL(url).searchParams.get('players')).toBe('Ace');
    return {data:[replay,replay]};
  }
  return replay;
};

it('resolves a unique case-insensitive ID, deduplicates and distinguishes dated ratings', async () => {
  const sync = publicBar(get);
  const data = await sync('aCe');
  expect(data).toMatchObject({playerId:42,name:'Ace',ratings:{
    Duel:{origin:'replay',value:21.5},FFA:{origin:'leaderboard',value:25},
  }});
  expect(data.matches).toHaveLength(1);
  expect(data.matches[0]).toMatchObject({source:'bar',result:'win',seconds:120,pool:'Duel'});
  expect(data.ratings['Large Team']).toBeUndefined();
  expect((await sync('missing')).issue).toBe('missing');
  await expect(sync('Ace',{...data,playerId:123})).rejects.toThrow();
  expect(poolFor([1,1,1])).toBe('FFA');
  expect(poolFor([5,5])).toBe('Small Team');
  expect(poolFor([6,6])).toBe('Large Team');
  expect(poolFor([4,5])).toBeUndefined();
});

it('does not mistake an unresolved result for defeat or another player’s skill for ours', async () => {
  const other = { ...replay, AllyTeams:[team('Ace',false),team('Opponent',false)] };
  const data = await publicBar(async url => url.includes('/replays?') ? {data:[other]}
    : url.endsWith(replay.id) ? {AllyTeams:[team('Opponent',true)]} : get(url))('Ace');
  expect(data.matches[0].result).toBe('unknown');
  expect(data.ratings.Duel).toBeUndefined();
});

it('shares in-flight work, respects unlinking during sync and clears persisted matches', async () => {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY, bar_username TEXT); INSERT INTO accounts VALUES ('1','Ace'),('2','Ace')");
  const sync = vi.fn(publicBar(get));
  const store = new Careers(db, sync);
  const request = store.load('1','Ace');
  const second = store.load('1','Ace');
  db.exec("UPDATE accounts SET bar_username=NULL WHERE id='1'");
  await Promise.all([request,second]);
  expect(sync).toHaveBeenCalledTimes(1);
  expect(store.cached('1')).toBeUndefined();
  await store.load('2','Ace');
  expect(store.cached('2')?.playerId).toBe(42);
  db.exec("UPDATE accounts SET bar_username='New' WHERE id='2'");
  expect(store.cached('2')).toBeUndefined();
  db.close();
});

function local(service: UserMetricsService, index: number) {
  const startedAt = new Date(Date.UTC(2026,1,index+1)).toISOString();
  const matchId = 'local' + index;
  const players = [{ name:'Commander', allyTeamId:0, isSpectator:false, browserSessionHash:'hash' },
    { name:'Other', allyTeamId:1, isSpectator:false }];
  service.start({matchId,startedAt,roomId:'room',roomMode:'custom',gameMode:'standard',gameType:'BAR',
    engineVersion:'e',mapName:'Local',players,settings:{players},modOptions:{}});
  players.forEach((p,i)=>service.join(matchId,i,p.name,startedAt));
  service.finish(matchId,startedAt,60,{status:'completed',winningAllyTeams:[1]});
}

it('paginates one chronology, filters stats and never turns BAR games into local records', async () => {
  const metrics = new UserMetricsService(':memory:', '');
  const bar = await publicBar(get)('Ace');
  for (let i=0;i<20;i++) local(metrics,i);
  const page = (source:string,n=0) => historyPage(metrics,['hash'],'',n,null,source,bar);
  expect(page('all')).toMatchObject({total:21,played:21,seconds:1320,wins:1,losses:20,favourite:'Local',
    trend:[{wins:0,games:10},{wins:0,games:10}]});
  expect(page('all',1).matches).toMatchObject([{source:'bar'}]);
  expect(page('bar')).toMatchObject({total:1,wins:1,favourite:'Field'});
  expect(page('wr').total).toBe(20);
  expect(historyPage(metrics,['hash'],'td',0,null,'all',bar).total).toBe(0);
  expect(historyPage(metrics,['hash'],'',0).total).toBe(20);
  metrics.close();
});

it('caps a self-reported seed, ignores stale values and lets established results override it', () => {
  const metrics = new UserMetricsService(':memory:', '');
  const rating = {value:1000,origin:'replay' as const,date:new Date().toISOString()};
  const profile: Career = {name:'Ace',matches:[],ratings:{Duel:rating}};
  const accounts = {owner:()=>({id:'1',barUsername:'Ace'}),browserHashes:()=>['hash'],
    careers:{cached:()=>profile}} as unknown as Accounts;
  const score = () => strength(accounts,metrics,'r','m','Duel');
  expect(score()).toBeCloseTo(1/3);
  rating.date = '2020-01-01';
  expect(score()).toBe(0);
  rating.date = new Date().toISOString();
  for(let i=0;i<10;i++) local(metrics,i);
  expect(score()).toBe(-10/16);
  metrics.close();
});

it('distributes skill across equal seats and keeps the original order for unknown players', () => {
  const slots = [4,2,3,1].map(n=>({claimedByMemberId:String(n)} as SlotAssignment));
  balanceBySkill(slots, Number);
  expect(slots.map(s=>s.allyTeamId)).toEqual([0,1,1,0]);
  balanceBySkill(slots,()=>0);
  expect(slots.map(s=>s.allyTeamId)).toEqual([0,1,0,1]);
});
