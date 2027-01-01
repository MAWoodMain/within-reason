import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync,
  renameSync, rmSync, statfsSync, statSync, unlinkSync, writeFileSync, openSync, closeSync, fsyncSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip, createGunzip } from 'node:zlib';
import { tiers, type Retention, type RecoveryPoint } from '@within-reason/shared';

const { DatabaseSync, backup } = process.getBuiltinModule('node:sqlite');
export const databases: Record<string, string[]> = {
  'lobby/accounts.sqlite': ['accounts','campaign_progress'],
  'lobby/infrastructure.sqlite': ['changes'],
  'lobby/operations/history.sqlite': ['policy','samples'],
  'lobby/strategies.sqlite': ['games'],
  'lobby/game-service/control/games.sqlite': ['games','waiting','workers'],
  'lobby/game-service/metrics.sqlite': ['schema_migrations'],
  'monitor/monitor.sqlite': ['incidents','samples'],
  'monitor/feedback.sqlite': ['issues'],
  'monitor/delivery/notifications.sqlite': ['notices','deliveries'],
};
export const configs = ['controller/stack.json','controller/release.json','controller/gateway.conf',
  'monitor/control/state.json','mail/mail.json'];
export const coverage = [...Object.keys(databases), ...configs];
export const quarter = 900000, day = 86400000;
const pointName = /^\d{13}$/;
type Manifest = RecoveryPoint & { version: 1; files: Record<string, string> };
export function retain(points: RecoveryPoint[], policy: Retention, now: number) {
  const keep = new Set<number>();
  const buckets = Object.fromEntries(tiers.map(k => [k, new Set<number>()])) as Record<keyof Retention, Set<number>>;
  for (const {id, manual} of [...points].sort((a,b) => b.id-a.id)) {
    const date = new Date(id);
    const keys = { quarters: Math.floor(id/quarter), hours: Math.floor(id/3600000),
      days: Math.floor(id/day), weeks: Math.floor((id/day+3)/7),
      months: date.getUTCFullYear()*12+date.getUTCMonth() };
    for (const tier of tiers) {
      const set = buckets[tier];
      if (set.size < policy[tier] && !set.has(keys[tier])) {
        set.add(keys[tier]);
        keep.add(id);
      }
    }
    if (manual && now-id < day) keep.add(id);
  }
  return keep;
}
export function atomic(file: string, value: unknown) {
  writeFileSync(file+'.tmp', JSON.stringify(value), { mode: 0o600, flush: true });
  renameSync(file+'.tmp',file);
}
function flush(path: string) {
  const fd=openSync(path,'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}
function check(file: string, name: string) {
  if (!statSync(file).size) throw Error('Empty file');
  if (!databases[name]) {
    if (name.endsWith('.json')) {
      const data=JSON.parse(readFileSync(file,'utf8'));
      if (!data || typeof data!=='object' || (name==='controller/stack.json' && !data.services?.lobby) ||
          (name==='controller/release.json' && !/^[a-f0-9]{40}$/.test(data.current?.sha))) throw Error('Invalid configuration');
    }
    return;
  }
  const db=new DatabaseSync(file,{readOnly:true});
  try {
    const result=db.prepare('PRAGMA integrity_check').all();
    if (result.length!==1 || result[0].integrity_check!=='ok') throw Error('Integrity check failed');
    for (const table of databases[name]) db.prepare('SELECT 1 FROM '+table+' LIMIT 1').get();
  } finally { db.close(); }
}
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
async function hashFile(file:string) {
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// Immutable local bundles. A remote sink can consume only completed manifests.
// Inputs, destinations and filenames never come from a request.
export class Vault {
  constructor(readonly root: string, readonly source: string) {
    mkdirSync(root,{recursive:true,mode:0o700});
    for(const name of ['.building','.checking','.retired'])rmSync(join(root,name),{recursive:true,force:true});
  }
  private path(id:number) {
    if (!Number.isSafeInteger(id) || !pointName.test(String(id))) throw Error('Invalid snapshot');
    return join(this.root,String(id));
  }
  free() { const f=statfsSync(this.root); return f.bavail*f.bsize; }
  private read(folder:string): Manifest {
    const {manifest, checksum}=JSON.parse(readFileSync(join(folder,'manifest.json'),'utf8'));
    if (manifest.version!==1 || checksum!==digest(JSON.stringify(manifest)) ||
        !coverage.every(name=>/^[0-9a-f]{64}$/.test(manifest.files[name]))) throw Error('Invalid manifest');
    return manifest;
  }
  damaged: number[] = [];
  list(): RecoveryPoint[] {
    this.damaged=[];
    return readdirSync(this.root).filter(name=>pointName.test(name)).sort().reverse().flatMap(name=>{
      try {
        const {id,bytes,build,manual}=this.read(join(this.root,name));
        if (String(id)!==name || !Number.isSafeInteger(id) || !Number.isSafeInteger(bytes) ||
            !/^[0-9a-f]{40}$/.test(build)) throw Error('Snapshot mismatch');
        return [{id,bytes,build,manual}];
      } catch {
        // Keep the original for diagnosis. Other points must remain restorable.
        this.damaged.push(Number(name));
        return [];
      }
    });
  }
  async create(id:number, manual:boolean) {
    const destination=this.path(id);
    const work=join(this.root,'.building');
    if (existsSync(destination)) throw Error('Already exists');
    const size=coverage.reduce((sum,name)=>sum+statSync(join(this.source,name)).size,0);
    if(this.free()<size*3+1024**3) throw Error('Low space');
    rmSync(work,{recursive:true,force:true});
    mkdirSync(work,{mode:0o700});
    try {
      const manifest: Manifest={version:1,id,manual,bytes:0,build:'',files:{}};
      for (const name of coverage) {
        const input=join(this.source,name);
        const raw=join(work,'copy');
        if (databases[name]) {
          const db=new DatabaseSync(input,{readOnly:true});
          try {
            db.exec('PRAGMA busy_timeout=3000');
            await backup(db,raw,{rate:256});
          } finally { db.close(); }
          // Produce a standalone database even if its source has an active WAL.
          const copy=new DatabaseSync(raw);
          try { copy.exec('PRAGMA journal_mode=DELETE'); } finally { copy.close(); }
        } else writeFileSync(raw,readFileSync(input),{mode:0o600});
        check(raw,name);
        if(name==='controller/release.json') manifest.build=JSON.parse(readFileSync(raw,'utf8')).current.sha;
        const file=join(work,name+'.gz');
        mkdirSync(dirname(file),{recursive:true,mode:0o700});
        manifest.files[name]=await hashFile(raw);
        await pipeline(createReadStream(raw),createGzip({level:3}),createWriteStream(file,{mode:0o600}));
        flush(file);
        manifest.bytes+=statSync(file).size;
        unlinkSync(raw);
      }
      atomic(join(work,'manifest.json'),{manifest,checksum:digest(JSON.stringify(manifest))});
      await this.unpack(work,id);
      for(const folder of new Set(coverage.map(name=>dirname(join(work,name))))) flush(folder);
      flush(work);
      renameSync(work,destination);
      flush(this.root);
    } finally { rmSync(work,{recursive:true,force:true}); }
  }
  private async unpack(folder:string,id:number,mode:'verify'|'test'|'restore'='verify') {
    const manifest=this.read(folder);
    if(manifest.id!==id)throw Error('Wrong point');
    const tmp=join(this.root,'.checking');
    rmSync(tmp,{recursive:true,force:true});
    mkdirSync(tmp,{mode:0o700});
    try {
      for(const name of coverage) {
        const raw=join(tmp,name);
        mkdirSync(dirname(raw),{recursive:true,mode:0o700});
        await pipeline(createReadStream(join(folder,name+'.gz')),createGunzip(),createWriteStream(raw,{mode:0o600}));
        if (await hashFile(raw)!==manifest.files[name]) throw Error('Checksum mismatch');
        check(raw,name);
        if(mode==='verify') unlinkSync(raw);
      }
      if (mode==='test') {
        // Reopen the entire restored tree together before discarding the drill.
        for(const name of coverage) check(join(tmp,name),name);
      }
      if (mode==='restore') {
        atomic(join(tmp,'restored.json'),{id,at:Date.now(),files:manifest.files});
        const target=join(this.root,'restore-'+id);
        if (existsSync(target)) throw Error('Already staged');
        renameSync(tmp,target);
      }
    } finally { rmSync(tmp,{recursive:true,force:true}); }
  }
  async verify(id:number,mode:'verify'|'test'|'restore') {
    await this.unpack(this.path(id),id,mode);
  }
  // Offline recovery uses a separate empty output volume and a read-only vault.
  async recoverFrom(readOnlyVault:string,id:number) {
    if(!Number.isSafeInteger(id) || !pointName.test(String(id))) throw Error('Invalid snapshot');
    await this.unpack(join(readOnlyVault,String(id)),id,'restore');
  }
  prune(policy:Retention,now:number) {
    const points=this.list();
    if (this.damaged.length) return;
    const keep=retain(points,policy,now);
    for (const {id} of points) if(!keep.has(id)) {
      const retired=join(this.root,'.retired');
      renameSync(this.path(id),retired);
      rmSync(retired,{recursive:true});
    }
  }
}
