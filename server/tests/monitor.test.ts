import { expect, it } from 'vitest';
import type { MonitorSample } from '@within-reason/shared';
import { MonitorStore } from '../src/monitor/store.js';
import { cachedGrant, monitorApp } from '../src/monitor/http.js';
import { cleanRows } from '../src/monitor/sample.js';
import { once } from 'node:events';

function sample(at: number, lobby = true): MonitorSample {
  return {at, cpu:30, memory:40, disk:50, rx:42, tx:43, lobby, frontend:true, collector:true,
    app:{at,revision:1,slots:[],waiting:0,backup:at,verified:true,hours:24,alerts:0,heartbeat:at},
    rows:[{role:'replay',state:'healthy',counts:{}}]};
}

it('opens once per sustained fault, preserves acknowledgement, recovers and reopens', () => {
  const store = new MonitorStore(':memory:');
  try {
    const now = Date.now()-600000;
    store.record(sample(now,false));
    expect(store.incidents()).toHaveLength(0);
    store.record(sample(now+60000,false));
    const id = Number(store.incidents()[0].id);
    expect(store.acknowledge(id,'test')).toBe(200);
    expect(store.acknowledge(id,'test')).toBe(409);
    store.record(sample(now+70000,false));
    expect(store.incidents()).toHaveLength(1);
    store.record(sample(now+80000));
    expect(store.incidents()[0].closed).toBe(now+80000);
    expect(store.detail(id,1e9)?.events.some(row=>String(row.message).startsWith('Recovered'))).toBe(true);
    store.record(sample(now+90000,false));
    store.record(sample(now+160000,false));
    expect(store.incidents()).toHaveLength(2);
    expect(store.status().open).toBe(1);
    expect(store.status().samples.length).toBeGreaterThan(0);
  } finally { store.close(); }
});

it('does not treat loss of telemetry as recovery and rejects stale policy writes', () => {
  const store = new MonitorStore(':memory:');
  try {
    const policy = {...store.status().policy,delay:0};
    expect(store.configure(0,{...policy,days:0},'test')).toBe(400);
    expect(store.configure(0,policy,'test')).toBe(200);
    expect(store.configure(0,policy,'test')).toBe(409);
    const s = sample(Date.now());
    s.rows[0].state='unhealthy';
    store.record(s);
    store.record({...s,at:s.at+1000,collector:false,rows:[]});
    expect(store.status().open).toBe(2);
    store.record({...s,at:s.at+1500,rows:[]});
    expect(store.status().open).toBe(1);
    store.record(sample(s.at+2000));
    expect(store.status().open).toBe(0);
  } finally { store.close(); }
});

it('only accepts predefined labels and counts log windows once',()=>{
  const input = [{role:'slot1',state:'healthy',counts:{warning:2, privateString:1}},
    {role:'privateString',state:'running',counts:{}}];
  expect(JSON.stringify(cleanRows(input,true))).not.toContain('privateString');
  expect(cleanRows(input,true)[0].counts).toEqual({warning:2});
  expect(cleanRows(input,false)[0].counts).toEqual({});
});

it('bounds outage access by both credential expiry and publication time',()=>{
  const grant = {digest:'test',actor:'test',scopes:['events.read'],expires:3000000};
  const feed = {at:1,grants:[grant]};
  expect(cachedGrant('test',feed,100)).toEqual(grant);
  expect(cachedGrant('test',feed,1900000)).toBeUndefined();
  expect(cachedGrant('test',{...feed,at:2999999},3000000)).toBeUndefined();
});

it('serves independent timelines and denies writes with cached or read-only access', async()=>{
  const store = new MonitorStore(':memory:');
  const grant = {digest:'test',actor:'test',scopes:['events.read'],expires:Date.now()+60000,offline:false};
  const server = monitorApp(store,async()=>grant).listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const address = server.address();
    if (!address || typeof address==='string') throw Error();
    const url = 'http://127.0.0.1:'+address.port+'/api/v1/monitor/';
    const write = () => fetch(url+'settings',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({revision:0,policy:store.status().policy})});
    expect((await fetch(url+'incidents')).status).toBe(200);
    expect((await fetch(url+'status')).status).toBe(403);
    expect((await fetch(url+'STATUS/')).status).toBe(403);
    expect((await write()).status).toBe(403);
    grant.scopes.push('monitor.manage');
    grant.offline=true;
    expect((await write()).status).toBe(403);
    grant.offline=false;
    expect((await write()).status).toBe(200);
    expect((await write()).status).toBe(409);
  } finally { server.close(); store.close(); }
});
