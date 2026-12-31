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
  return res.body;
}

// Match the official BAR content address. Playback separately checks the reviewed SHA-256.
async function cacheArchive(root:string, entry:Entry, signal:AbortSignal) {
  const {fileName, md5} = entry;
  const dest = path.join(root,'maps',fileName);
  const existing = await lstat(dest).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  const hash = createHash('md5');
  if (existing) {
    if (!existing.isFile() || existing.size > maxArchive) throw Error('Unexpected map file');
    for await (const chunk of createReadStream(dest,{signal})) hash.update(chunk);
    if (hash.digest('hex') !== md5) throw Error('Existing archive differs');
    return existing.size;
  }
  const disk = await statfs(root);
  if (disk.bavail * disk.bsize < reserve + maxArchive) throw Error('Storage reserve');
  const temp = path.join(root,'.preload-'+randomUUID());
  let size = 0;
  try {
    const body = await response('https://files-cdn.beyondallreason.dev/file/'+md5+'/'+fileName,maxArchive,signal);
    await pipeline(async function* () {
      for await (const chunk of body) {
        size += chunk.length;
        if (size > maxArchive) throw Error('Oversized archive');
        hash.update(chunk);
        yield chunk;
      }
    }, createWriteStream(temp,{flags:'wx',mode:0o644}),{signal});
    if (!size || hash.digest('hex') !== md5) throw Error('Archive mismatch');
    signal.throwIfAborted();
    // Atomic publication without replacing a concurrent game download.
    await link(temp,dest);
    return size;
  } finally {
    await rm(temp,{force:true});
  }
}

export class MapCache {
  private readonly marker:string;
  private timer?:NodeJS.Timeout;
  private controller?:AbortController;
  private closed = false;
  private files = new Map<string,string>();
  readonly status = {enabled:false, total:0, ready:0, failed:0, bytes:0, phase:'off'};

  constructor(private root:string, private busy:()=>boolean) {
    this.marker = path.join(root,'.preload-live-maps');
    if (existsSync(this.marker)) this.start();
  }
  configure(enabled:boolean) {
    if (enabled) {
      mkdirSync(path.join(this.root,'maps'),{recursive:true});
      writeFileSync(this.marker,'enabled\n');
      if (!this.controller) this.start();
    } else {
      rmSync(this.marker,{force:true});
      this.stop();
      this.files.clear();
      Object.assign(this.status,{enabled:false,phase:'off'});
    }
  }
  file(map:string) {
    return this.status.enabled ? this.files.get(map) : undefined;
  }
  close() { this.closed = true; this.stop(); }
  private stop() {
    clearTimeout(this.timer);
    this.controller?.abort();
    this.controller = undefined;
  }
  private start() {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.status.enabled = true;
    const controller = this.controller = new AbortController();
    const signal = controller.signal;
    void this.scan(signal).catch(() => {
      if (!signal.aborted) this.status.phase = 'catalogue unavailable';
    }).finally(() => {
      if (signal.aborted) return;
      this.controller = undefined;
      this.timer = setTimeout(()=>this.start(),this.status.phase === 'complete' ? 86400000 : 1800000);
      this.timer.unref();
    });
  }
  private async idle(signal:AbortSignal) {
    while (this.busy()) {
      this.status.phase = 'waiting for idle';
      await delay(15000,undefined,{signal,ref:false});
    }
  }
  private async scan(signal:AbortSignal) {
    await this.idle(signal);
    signal.throwIfAborted();
    this.status.phase = 'checking catalogue';
    const limit = 1024 ** 2;
    const chunks:Uint8Array[] = [];
    let bytes = 0;
    for await (const chunk of await response(catalogue,limit,signal)) {
      if ((bytes += chunk.length) > limit) throw Error('Oversized catalogue');
      chunks.push(chunk);
    }
    const entries = parseCatalogue(JSON.parse(Buffer.concat(chunks).toString()));
    signal.throwIfAborted();
    mkdirSync(path.join(this.root,'maps'),{recursive:true});
    // A hard stop can leave an unpublished transfer outside maps/. Only
    // reclaim our own UUID files older than the five minute transfer limit.
    for (const name of await readdir(this.root)) {
      if (!/^\.preload-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(name)) continue;
      const temp = path.join(this.root,name);
      const stat = await lstat(temp).catch(()=>undefined);
      if (stat?.isFile() && Date.now()-stat.mtimeMs > 3600000) await rm(temp,{force:true});
    }
    signal.throwIfAborted();
    const current = new Set(entries.map(entry=>entry.springName));
    for (const map of this.files.keys()) if (!current.has(map)) this.files.delete(map);
    Object.assign(this.status,{total:entries.length,ready:0,failed:0,bytes:0});
    for (const entry of entries) {
      await this.idle(signal);
      signal.throwIfAborted();
      this.status.phase = 'preloading';
      try {
        const size = await cacheArchive(this.root,entry,signal);
        signal.throwIfAborted();
        this.files.set(entry.springName,path.join(this.root,'maps',entry.fileName));
        this.status.bytes += size;
        this.status.ready++;
      } catch {
        signal.throwIfAborted();
        this.files.delete(entry.springName);
        this.status.failed++;
      }
    }
    this.status.phase = this.status.failed ? 'retry pending' : 'complete';
  }
}
