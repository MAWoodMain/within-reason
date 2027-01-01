import type { MapCacheReport } from '@within-reason/shared';
import type { RequestHandler } from 'express';
import { lstatSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { link, lstat, readdir, rm, statfs } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const catalogue = 'https://maps-metadata.beyondallreason.dev/latest/live_maps.validated.json';
const maxArchive = 512 * 1024 ** 2;
const reserve = 5 * 1024 ** 3;
type Entry = {fileName:string; md5:string; springName:string};

export function parseCatalogue(value: unknown): Entry[] {
  if (!Array.isArray(value) || !value.length || value.length > 1000) throw Error('Invalid catalogue');
  const names = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry.fileName !== 'string' || !/^[\w][\w().-]{0,190}\.sd[7z]$/.test(entry.fileName) ||
        typeof entry.md5 !== 'string' || !/^[a-f0-9]{32}$/.test(entry.md5) ||
        typeof entry.springName !== 'string' || !entry.springName || names.has(entry.fileName.toLowerCase())) {
      throw Error('Invalid map entry');
    }
    names.add(entry.fileName.toLowerCase());
  }
  return value;
}

async function response(url:string, limit:number, signal:AbortSignal) {
  const res = await fetch(url,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(300_000)])});
  if (res.status !== 200 || !res.body || Number(res.headers.get('content-length')) > limit) {
    await res.body?.cancel();
    throw Error('Invalid response');
  }
  return res;
}

// Match the official BAR content address. Playback separately checks the reviewed SHA-256.
async function cacheArchive(root:string, entry:Entry, signal:AbortSignal,
    replace:boolean, verifyOnly:boolean, busy:()=>boolean, progress:(bytes:number,total:number)=>void) {
  const {fileName, md5} = entry;
  const dest = path.join(root,'maps',fileName);
  const existing = await lstat(dest).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  const hash = createHash('md5');
  if (existing && !existing.isFile()) throw Error('Unexpected map file');
  if (existing && !replace) {
    if (existing.size > maxArchive) throw Error('Unexpected map file');
    for await (const chunk of createReadStream(dest,{signal})) hash.update(chunk);
    if (hash.digest('hex') !== md5) throw Error('Existing archive differs');
    return existing.size;
  }
  if (verifyOnly) throw Error('Missing archive');
  const disk = await statfs(root);
  if (disk.bavail * disk.bsize < reserve + maxArchive) throw Error('Storage reserve');
  const temp = path.join(root,'.preload-'+randomUUID());
  let size = 0;
  try {
    const res = await response('https://files-cdn.beyondallreason.dev/file/'+md5+'/'+fileName,maxArchive,signal);
    await pipeline(async function* () {
      for await (const chunk of res.body!) {
        size += chunk.length;
        if (size > maxArchive) throw Error('Oversized archive');
        progress(size, Number(res.headers.get('content-length')) || 0);
        hash.update(chunk);
        yield chunk;
      }
    }, createWriteStream(temp,{flags:'wx',mode:0o644}),{signal});
    if (!size || hash.digest('hex') !== md5) throw Error('Archive mismatch');
    signal.throwIfAborted();
    // Atomic publication without replacing a concurrent game download.
    if (replace && existing) {
      const now = lstatSync(dest);
      if (busy() || !now.isFile() || fingerprint(now)!==fingerprint(existing)) throw Error('Archive in use or changed');
      renameSync(temp,dest);
    } else await link(temp,dest);
    return size;
  } finally {
    await rm(temp,{force:true});
  }
}

function fingerprint(s: import('node:fs').Stats) {
  return [s.dev,s.ino,s.size,s.mtimeMs].join(':');
}
type Row = MapCacheReport['maps'][number];
type Known = {entry:Entry; stamp:string};
class Invalid extends Error {
  constructor(readonly status:number, message:string) { super(message); }
}
const failures = new Set(['Missing archive','Storage reserve','Archive mismatch','Existing archive differs',
  'Unexpected map file','Oversized archive','Archive in use or changed','Invalid response']);

export class MapCache {
  private readonly marker:string;
  private readonly index:string;
  private timer?:NodeJS.Timeout;
  private controller?:AbortController;
  private closed = false;
  private files = new Map<string,string>();
  private entries = new Map<string,Entry>();
  private known = new Map<string,Known>();
  private rows = new Map<string,Row>();
  private refreshTime?:number;
  private preview?:{action:string; token:string; expires:number; files:string[]};
  private active?:string;
  private received=0;
  private expected=0;
  readonly status = {enabled:false, total:0, ready:0, failed:0, bytes:0, phase:'off'};

  constructor(private root:string, private busy:()=>boolean) {
    this.marker = path.join(root,'.preload-live-maps');
    this.index = path.join(root,'.verified-live-maps.json');
    try {
      const records:Known[] = JSON.parse(readFileSync(this.index,'utf8'));
      for (const record of records) {
        const [entry] = parseCatalogue([record.entry]);
        if (typeof record.stamp === 'string') this.known.set(entry.fileName,record);
      }
    } catch { this.known.clear(); }
    if (existsSync(this.marker)) {
      this.status.enabled=true;
      this.start();
    }
  }
  private save() {
    const temp = this.index+'.'+randomUUID();
    try {
      writeFileSync(temp,JSON.stringify([...this.known.values()]),{flag:'wx',mode:0o600});
      renameSync(temp,this.index);
    } finally { rmSync(temp,{force:true}); }
  }
  configure(enabled:boolean) {
    if (enabled) {
      mkdirSync(path.join(this.root,'maps'),{recursive:true});
      writeFileSync(this.marker,'enabled\n');
      this.status.enabled=true;
      if (!this.controller) this.start();
    } else {
      rmSync(this.marker,{force:true});
      this.stop();
      this.files.clear();
      Object.assign(this.status,{enabled:false,phase:'off'});
    }
  }
  file(map:string) { return this.status.enabled ? this.files.get(map) : undefined; }
  close() { this.closed = true; this.stop(); }
  private stop() {
    clearTimeout(this.timer);
    this.controller?.abort();
    this.controller = undefined;
    this.preview = undefined;
    this.active = undefined;
    for (const row of this.rows.values()) if (row.state==='checking') row.state='pending';
  }
  private start(entry?:Entry, replace=false) {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.preview=undefined;
    const controller = this.controller = new AbortController();
    const signal = controller.signal;
    this.status.phase = entry ? 'checking map' : 'checking catalogue';
    const task = entry ? this.process(entry,signal,replace,true) : this.scan(signal);
    void task.then(()=>{
      if (signal.aborted) return;
      this.save();
      this.status.phase = this.status.failed ? 'retry pending' : 'complete';
    }).catch(() => {
      if (!signal.aborted) this.status.phase = this.status.phase==='checking catalogue' ? 'catalogue unavailable' : 'cache unavailable';
    }).finally(() => {
      if (signal.aborted) return;
      this.controller = undefined;
      this.active=undefined;
      if (this.status.enabled) {
        const due=(this.refreshTime || 0)+86400000-Date.now();
        this.timer = setTimeout(()=>this.start(),this.status.phase==='complete' ? Math.max(1,due) : 1800000);
        this.timer.unref();
      }
    });
  }
  private async idle(signal:AbortSignal) {
    signal.throwIfAborted();
    while (this.busy()) {
      this.status.phase = 'waiting for idle';
      await delay(15000,undefined,{signal,ref:false});
    }
    signal.throwIfAborted();
  }
  private recount() {
    const rows=[...this.rows.values()];
    const ready=rows.filter(r=>r.state==='verified');
    Object.assign(this.status,{total:rows.length,ready:ready.length,failed:rows.filter(r=>r.state==='failed').length,
      bytes:ready.reduce((sum,r)=>sum+r.bytes,0)});
  }
  private async process(entry:Entry,signal:AbortSignal,replace=false,single=false) {
    await this.idle(signal);
    signal.throwIfAborted();
    const row=this.rows.get(entry.fileName)!;
    this.active=entry.springName;
    this.received=this.expected=0;
    this.status.phase=replace?'downloading': single?'verifying':this.status.enabled?'preloading':'verifying';
    row.state='checking';
    delete row.error;
    this.recount();
    try {
      const size=await cacheArchive(this.root,entry,signal,replace,!replace && (single || !this.status.enabled),
        this.busy,(received,expected)=>{if(!signal.aborted){this.received=received;this.expected=expected;}});
      const file=path.join(this.root,'maps',entry.fileName);
      const stat=await lstat(file);
      signal.throwIfAborted();
      if (!stat.isFile() || stat.size!==size) throw Error('Archive in use or changed');
      this.known.set(entry.fileName,{entry,stamp:fingerprint(stat)});
      this.files.set(entry.springName,file);
      Object.assign(row,{state:'verified',bytes:size});
    } catch(error) {
      signal.throwIfAborted();
      this.files.delete(entry.springName);
      row.state='failed';
      row.error=error instanceof Error && failures.has(error.message) ? error.message : 'Read or download failed';
    }
    this.recount();
  }
  private async scan(signal:AbortSignal) {
    // Let the lobby finish binding its reservation and maintenance hooks.
    await Promise.resolve();
    await this.idle(signal);
    signal.throwIfAborted();
    this.status.phase='checking catalogue';
    const limit=1024**2;
    const chunks:Uint8Array[]=[];
    let bytes=0;
    for await (const chunk of (await response(catalogue,limit,signal)).body!) {
      if ((bytes+=chunk.length)>limit) throw Error('Oversized catalogue');
      chunks.push(chunk);
    }
    const entries=parseCatalogue(JSON.parse(Buffer.concat(chunks).toString()));
    signal.throwIfAborted();
    mkdirSync(path.join(this.root,'maps'),{recursive:true});
    this.refreshTime=Date.now();
    this.entries.clear();
    this.rows.clear();
    for (const {fileName,md5,springName} of entries) {
      this.entries.set(fileName,{fileName,md5,springName});
      this.rows.set(fileName,{name:springName,file:fileName,state:'pending',bytes:0});
    }
    this.recount();
    for (const [name,file] of this.files) {
      const entry=this.entries.get(path.basename(file));
      if (entry?.springName!==name || this.known.get(entry.fileName)?.entry.md5!==entry.md5) this.files.delete(name);
    }
    for (const name of await readdir(this.root)) {
      if (!/^\.preload-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(name)) continue;
      const temp=path.join(this.root,name);
      const stat=await lstat(temp).catch(()=>undefined);
      if (stat?.isFile() && Date.now()-stat.mtimeMs>3600000) await rm(temp,{force:true});
    }
    for (const entry of this.entries.values()) await this.process(entry,signal);
  }

  private cleanup(action:string,confirm?:string) {
    if (this.busy() || this.controller || (action==='clear' && this.status.enabled))
      throw new Invalid(409,'Wait for idle and turn off preloading before clearing the cache.');
    if (!this.refreshTime || Date.now()-this.refreshTime>86400000 || this.status.phase==='catalogue unavailable')
      throw new Invalid(409,'Refresh the catalogue before cleanup.');
    const current=new Set([...this.entries.keys()].map(f=>f.toLowerCase()));
    const files:string[]=[];
    let bytes=0;
    for (const [file,known] of this.known) {
      if (action==='unused' && current.has(file.toLowerCase())) continue;
      const stat=lstatSync(path.join(this.root,'maps',file),{throwIfNoEntry:false});
      if (!stat?.isFile() || fingerprint(stat)!==known.stamp) continue;
      files.push(file);
      bytes+=stat.size;
    }
    if (confirm===undefined) {
      const token=randomUUID();
      this.preview={action,token,expires:Date.now()+300000,files};
      return {preview:{token,files,bytes}};
    }
    const plan=this.preview;
    if (!plan || plan.action!==action || plan.token!==confirm || Date.now()>plan.expires ||
        JSON.stringify(plan.files)!==JSON.stringify(files)) throw new Invalid(409,'Preview cleanup again.');
    this.preview=undefined;
    for (const file of files) {
      unlinkSync(path.join(this.root,'maps',file));
      const map=this.known.get(file)!.entry.springName;
      if (this.files.get(map)===path.join(this.root,'maps',file)) this.files.delete(map);
      this.known.delete(file);
      const row=this.rows.get(file);
      if (row) Object.assign(row,{state:'missing',bytes:0,error:undefined});
    }
    this.recount();
    this.save();
    return {removed:files.length};
  }

  async report(input?:unknown):Promise<MapCacheReport> {
    let extra={};
    if (input!==undefined) {
      if (!input || typeof input!=='object' || Array.isArray(input)) throw new Invalid(400,'Invalid command.');
      const {action,file,confirm}=input as Record<string,unknown>;
      const keys=Object.keys(input).sort().join(',');
      if ((action==='clear'||action==='unused') && (keys==='action'||(keys==='action,confirm' && typeof confirm==='string'))) {
        extra=this.cleanup(action,confirm as string|undefined);
      } else if ((action==='verify'||action==='download') && keys==='action,file' && typeof file==='string' && this.entries.has(file)) {
        if (this.controller || this.busy()) throw new Invalid(409,'Cache or game server busy.');
        this.start(this.entries.get(file),action==='download');
      } else if (action==='refresh' && keys==='action') {
        if (this.controller) throw new Invalid(409,'Scan already running.');
        this.start();
      } else if ((action==='enable'||action==='disable') && keys==='action') this.configure(action==='enable');
      else throw new Invalid(400,'Unknown command or map. Refresh the catalogue first.');
    }
    const folder=path.join(this.root,'maps');
    const disk=await statfs(this.root).catch(()=>null);
    const sizes=new Map<string,number>();
    for (const file of await readdir(folder).catch(()=>[])) {
      if (!/\.sd[7z]$/i.test(file)) continue;
      const s=await lstat(path.join(folder,file)).catch(()=>null);
      if (s?.isFile()) sizes.set(file,s.size);
    }
    return {...this.status, running:!!this.controller, active:this.active,received:this.received,expected:this.expected,
      refreshed:this.refreshTime, freeBytes:disk?disk.bavail*disk.bsize:0,
      diskBytes:[...sizes.values()].reduce((a,b)=>a+b,0),maps:[...this.rows.values()].map(row=>({...row,bytes:sizes.get(row.file)??0})),...extra};
  }
}

export function cacheHandler(cache:MapCache):RequestHandler {
  return async (req,res)=>{
    res.set('Cache-Control','no-store');
    if (req.method==='POST' && (!req.is('application/json') || !req.body ||
        (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site')!=='same-origin'))) return res.sendStatus(403);
    try {
      const result=await cache.report(req.method==='POST'?req.body:undefined);
      if(req.method==='POST') res.locals.detail=[req.body.action,req.body.file,result.removed].filter(Boolean).join(' ');
      res.json(result);
    } catch (e) {
      if (e instanceof Invalid) return res.status(e.status).json({message:e.message});
      res.status(503).json({message:'Map cache unavailable.'});
    }
  };
}
