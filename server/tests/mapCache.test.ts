import { createHash } from 'node:crypto';
import { mkdirSync, realpathSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prepareDedicatedDirectory, prepareCustomWorkerDirectories } from '../src/orchestrator/matchIsolation.js';
import { MapCache, parseCatalogue } from '../src/orchestrator/mapCache.js';

const entry = {fileName:'test_v1.sd7',springName:'Test V1',md5:createHash('md5').update('archive').digest('hex')};
let root:string, cache:MapCache;
beforeEach(() => { root = mkdtempSync(join(tmpdir(),'wr-maps-')); });
afterEach(() => {
  cache?.close();
  vi.unstubAllGlobals();
  rmSync(root,{recursive:true,force:true});
});

it('rejects traversal, ambiguous filenames and invalid content addresses',()=>{
  for (const fileName of ['../map.sd7','maps/a.sdz','map.sd7?','map.zip']) {
    expect(()=>parseCatalogue([{...entry,fileName}])).toThrow();
  }
  expect(()=>parseCatalogue([entry,entry])).toThrow();
  expect(()=>parseCatalogue([{...entry,md5:'bad'}])).toThrow();
});

it('opts in, ignores remote URLs, verifies on restart and retains files when disabled',async()=>{
  const fetch = vi.fn(async (url:string) => url.endsWith('.json') ?
    Response.json([{...entry,downloadURL:'https://example.org/bad'}]) : new Response('archive'));
  vi.stubGlobal('fetch',fetch);
  cache = new MapCache(root,()=>false);
  expect(fetch).not.toHaveBeenCalled();
  cache.configure(true);
  await vi.waitFor(()=>expect(cache.status.phase).toBe('complete'));
  expect(fetch.mock.calls[1][0]).toBe('https://files-cdn.beyondallreason.dev/file/'+entry.md5+'/'+entry.fileName);
  const archive = join(root,'maps',entry.fileName);
  expect(cache.file(entry.springName)).toBe(archive);
  cache.close();
  cache = new MapCache(root,()=>false);
  await vi.waitFor(()=>expect(cache.status.bytes).toBe(7));
  expect(fetch).toHaveBeenCalledTimes(3);
  cache.configure(false);
  expect(cache.file(entry.springName)).toBeUndefined();
  expect(readFileSync(archive,'utf8')).toBe('archive');
});

it('rejects corrupt downloads and preserves existing conflicts',async()=>{
  vi.stubGlobal('fetch',async (url:string)=>url.endsWith('.json') ? Response.json([entry]) : new Response('bad'));
  cache = new MapCache(root,()=>false);
  cache.configure(true);
  await vi.waitFor(()=>expect(cache.status.failed).toBe(1));
  expect(readdirSync(join(root,'maps'))).toEqual([]);
  expect(readdirSync(root).some(name=>name.startsWith('.preload-') && name !== '.preload-live-maps')).toBe(false);
  const file=join(root,'maps',entry.fileName);
  writeFileSync(file,'other');
  cache.configure(true);
  await vi.waitFor(()=>expect(cache.status.phase).toBe('retry pending'));
  expect(readFileSync(file,'utf8')).toBe('other');
  expect(cache.file(entry.springName)).toBeUndefined();
});

it('waits behind a live game and cancels without starting a download',async()=>{
  const fetch = vi.fn();
  vi.stubGlobal('fetch',fetch);
  cache = new MapCache(root,()=>true);
  cache.configure(true);
  await vi.waitFor(()=>expect(cache.status.phase).toBe('waiting for idle'));
  cache.configure(false);
  expect(fetch).not.toHaveBeenCalled();
});

it('mounts only the selected cached archive for dedicated and headless processes',()=>{
  const isolation = {workDir:join(root,'work'),barDataDir:join(root,'bar'),assetCacheDir:root,
    engineDir:join(root,'engine'),mapName:"Devil's Postpiles 1.1.1"};
  mkdirSync(join(root,'maps'));
  const name = 'devil_s_postpiles_1.1.1.sd7';
  writeFileSync(join(root,'maps',name),'selected');
  writeFileSync(join(root,'maps','other.sd7'),'other');
  writeFileSync(join(root,'.preload-live-maps'),'enabled');
  const dedicated = prepareDedicatedDirectory(isolation);
  const [worker] = prepareCustomWorkerDirectories(isolation,8452,[{
    workerIndex:0,playerNum:0,name:'Worker',password:'test',
  }]);
  for (const dir of [dedicated,worker.writeDir]) {
    expect(readdirSync(join(dir,'maps'))).toEqual([name]);
    expect(realpathSync(join(dir,'maps',name))).toBe(join(root,'maps',name));
  }
  const fallback = prepareDedicatedDirectory({...isolation,workDir:join(root,'other'),mapName:'Unknown'});
  expect(readdirSync(join(fallback,'maps'))).toHaveLength(2);
});

it('verifies without downloading, restores just the selected map and protects live games',async()=>{
  let active=false;
  const fetch=vi.fn(async (url:string)=>url.endsWith('.json')?Response.json([entry]):new Response('archive'));
  vi.stubGlobal('fetch',fetch);
  cache=new MapCache(root,()=>active);
  await cache.report({action:'refresh'});
  await vi.waitFor(()=>expect(cache.status.failed).toBe(1));
  expect(fetch).toHaveBeenCalledTimes(1);
  await expect(cache.report({action:'download',file:'../bad.sd7'})).rejects.toMatchObject({status:400});
  const file=join(root,'maps',entry.fileName);
  writeFileSync(file,'broken');
  await cache.report({action:'verify',file:entry.fileName});
  await vi.waitFor(async()=>expect((await cache.report()).maps[0].error).toBe('Existing archive differs'));
  expect(fetch).toHaveBeenCalledTimes(1);
  active=true;
  await expect(cache.report({action:'download',file:entry.fileName})).rejects.toMatchObject({status:409});
  active=false;
  await cache.report({action:'download',file:entry.fileName});
  await vi.waitFor(()=>expect(cache.status.ready).toBe(1));
  expect(readFileSync(file,'utf8')).toBe('archive');
  expect((await cache.report()).diskBytes).toBe(7);
});

it('previews only retired verified maps and refuses stale or unconfirmed deletion',async()=>{
  let entries=[entry];
  vi.stubGlobal('fetch',async (url:string)=>url.endsWith('.json')?Response.json(entries):new Response('archive'));
  cache=new MapCache(root,()=>false);
  cache.configure(true);
  await vi.waitFor(()=>expect(cache.status.ready).toBe(1));
  const file=join(root,'maps',entry.fileName);
  writeFileSync(join(root,'maps','custom.sd7'),'local');
  cache.close();
  entries=[{...entry,springName:'Test V2',fileName:'test_v2.sd7'}];
  cache=new MapCache(root,()=>false);
  await vi.waitFor(()=>expect(cache.status.ready).toBe(1));
  await expect(cache.report({action:'clear'})).rejects.toMatchObject({status:409});
  const {preview}=await cache.report({action:'unused'});
  expect(preview?.files).toEqual([entry.fileName]);
  await expect(cache.report({action:'unused',confirm:'wrong'})).rejects.toMatchObject({status:409});
  expect(readFileSync(file,'utf8')).toBe('archive');
  expect((await cache.report({action:'unused',confirm:preview!.token})).removed).toBe(1);
  cache.configure(false);
  const all=await cache.report({action:'clear'});
  expect(all.preview?.files).toEqual(['test_v2.sd7']);
  writeFileSync(join(root,'maps','test_v2.sd7'),'changed!');
  await expect(cache.report({action:'clear',confirm:all.preview!.token})).rejects.toMatchObject({status:409});
  expect(readFileSync(join(root,'maps','custom.sd7'),'utf8')).toBe('local');
});
