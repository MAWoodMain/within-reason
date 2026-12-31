#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const help = `Within Reason CLI · v1
  wr auth login [--server https://play.example.com] [--name NAME] [--no-browser]
  wr auth status | wr auth logout
  wr rooms | presets | presets create FILE.json
  wr status | workers | history | releases | matches MODE
  wr monitor | monitor set --revision N [--cpu N] [--memory N] [--disk N] [--days N] [--delay SECONDS]
  wr logs [--service ROLE] [--level LEVEL] [--search TEXT] [--before ID]
  wr incidents | incidents ID [--before EVENT] | incidents ack ID
  wr scale SPARE --revision N
  wr deploy SHA --revision N | rollback SHA --revision N
Use --json for machine output. Login instructions go to stderr.
The current account and approved grants determine access. See /cli to revoke a device.`;
const dir = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'within-reason', 'cli');
const file = join(dir, 'session.json');
const args = process.argv.slice(2);
function flag(key, value = false) {
  const i = args.indexOf(key);
  if (i < 0) return;
  if (value && (!args[i+1] || args[i+1].startsWith('--'))) throw Error('Missing value for ' + key);
  return args.splice(i, value ? 2 : 1).at(-1);
}
const json = !!flag('--json');
function read(path) {
  try { return readFileSync(path, 'utf8').trim(); }
  catch (e) { if (e.code !== 'ENOENT') throw Error('Cannot read CLI configuration.'); }
}
function origin(input) {
  let u;
  try { u = new URL(input); } catch { throw Error('Set the site with wr auth login --server https://play.example.com'); }
  if (u.username || u.password || u.search || u.hash || u.pathname !== '/' ||
      (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(u.hostname)))) {
    throw Error('Use an HTTPS origin without credentials, query or path.');
  }
  return u.origin;
}
async function request(site, path, body, token, namespace = 'agents') {
  const response = await fetch(site + '/api/v1/' + namespace + '/' + path, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { ...(token && {Authorization: 'Bearer ' + token}), 'Content-Type':'application/json' },
    body: body && JSON.stringify(body),
  });
  if (path === 'token' && [202,429].includes(response.status)) return null;
  if (!response.ok) throw Error(({
    400:'Invalid arguments.', 401:'Session expired or revoked. Run wr auth login.',
    403:'Permission denied. Check the approving account and CLI grants.',
    404:'Command unavailable on this server.', 409:'State changed. Check the current revision.',
    410:'Pairing expired. Run wr auth login again.', 428:'Review account notices in your browser.',
    429:'Rate limited. Try again later.', 503:'Service unavailable. Try again later.',
  })[response.status] || 'Server returned HTTP ' + response.status);
  try { return await response.json(); } catch { throw Error('Unexpected response. Check the server URL.'); }
}
function openBrowser(url) {
  const [cmd, ...params] = process.platform === 'darwin' ? ['open',url] :
    process.platform === 'win32' ? ['rundll32.exe','url.dll,FileProtocolHandler',url] : ['xdg-open',url];
  const child = spawn(cmd, params, { detached:true, stdio:'ignore' });
  child.on('error', ()=>console.error('Open the address above in your browser.'));
  child.unref();
}
async function login() {
  const site = origin(flag('--server', true) || read(join(dir,'server')));
  const name = flag('--name', true) || 'CLI ' + hostname().replace(/[^a-z0-9._-]/gi,'-').slice(0,40);
  const manual = flag('--no-browser');
  if (args.length) throw Error(help);
  if (read(file)) throw Error('Already connected. Use wr auth logout before switching accounts.');
  mkdirSync(dir, {recursive:true, mode:0o700});
  const {code,device} = await request(site,'device',{name});
  if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code) || !/^[\w-]{43}$/.test(device)) throw Error('Invalid pairing response.');
  console.error('Open ' + site + '/cli and enter ' + code + '\nApprove only your own request. Code expires in 10 minutes.');
  if (!manual) openBrowser(site + '/cli');
  const end = Date.now()+600000;
  while (Date.now()<end) {
    await wait(5000);
    const result = await request(site,'token',{device});
    if (!result) continue;
    if (!/^wr1_[\w-]{43}$/.test(result.token)) throw Error('Invalid credential response.');
    const tmp = file + '.' + randomUUID();
    try {
      writeFileSync(tmp, JSON.stringify({site,token:result.token}), {mode:0o600,flag:'wx',flush:true});
      linkSync(tmp,file);
    } catch {
      await request(site,'logout',{},result.token).catch(()=>{});
      throw Error('Could not save login. Check file permissions and review devices at /cli.');
    } finally { try { unlinkSync(tmp); } catch { /* No file was created. */ } }
    return {connected:true,site,id:result.id};
  }
  throw Error('Code expired. Run wr auth login again.');
}
async function main() {
  if (!args.length || args.includes('--help')) return help;
  let cmd = args.shift();
  if (cmd === 'auth') {
    cmd = args.shift();
    if (cmd === 'login') return login();
    if (cmd === 'status') cmd = 'me';
    else if (cmd !== 'logout') throw Error(help);
  }
  if (!read(file)) throw Error('Run wr auth login first.');
  if (process.platform !== 'win32' && (statSync(file).mode & 0o077)) throw Error('CLI session must be private (mode 0600).');
  let config;
  try { config = JSON.parse(read(file)); } catch { throw Error('Invalid session file.'); }
  const site = origin(config.site);
  const send = (path,body)=>request(site,path,body,config.token);
  const monitor = (path, body) => request(site,path,body,config.token,'monitor');
  if (cmd === 'monitor') {
    if (!args.length) return monitor('status');
    if (args.shift() !== 'set') throw Error(help);
    const revision = flag('--revision', true);
    const changes = {};
    for (const key of ['cpu','disk','memory','days','delay']) {
      const value = flag('--'+key,true);
      if (value === undefined) continue;
      if (!/^\d+$/.test(value)) throw Error(help);
      changes[key] = Number(value);
    }
    if (args.length || !/^\d+$/.test(revision) || !Object.keys(changes).length) throw Error(help);
    const {policy} = await monitor('status');
    return monitor('settings',{revision:Number(revision),policy:{...policy,...changes}});
  }
  if (cmd === 'logs' || cmd === 'incidents') {
    const query = new URLSearchParams();
    for (const key of cmd === 'logs' ? ['service','level','search','before'] : ['before']) {
      const value = flag('--'+key,true);
      if (value !== undefined) query.set(key==='search'?'q':key,value);
    }
    if (cmd === 'incidents' && args.length===2 && args[0]==='ack' && /^\d+$/.test(args[1]) && !query.size)
      return monitor('incidents/'+args[1]+'/ack',{});
    if (cmd === 'incidents' && args.length===1 && /^\d+$/.test(args[0])) return monitor('incidents/'+args[0]+'?'+query);
    if (args.length || (cmd === 'incidents' && query.size)) throw Error(help);
    return monitor(cmd+'?'+query);
  }
  if (cmd === 'logout' && !args.length) {
    try { await send('logout',{}); } catch (e) { if (!e.message.startsWith('Session expired')) throw e; }
    unlinkSync(file);
    return {connected:false};
  }
  if (cmd === 'matches' && args.length === 1) return send('matches/summary?mode='+encodeURIComponent(args[0]));
  if (cmd === 'presets' && args.length === 2 && args[0] === 'create') {
    let data;
    try { data = JSON.parse(readFileSync(args[1],'utf8')); } catch { throw Error('Expected a preset JSON file.'); }
    if (!data?.name || !data.modOptions) throw Error('Expected name and modOptions.');
    return send('presets', data);
  }
  if (['scale','deploy','rollback'].includes(cmd)) {
    const rev = flag('--revision',true);
    if (!/^\d+$/.test(rev) || args.length !== 1 || (cmd === 'scale' && !/^\d+$/.test(args[0]))) throw Error(help);
    return send(cmd,{ revision:Number(rev), ...(cmd==='scale'?{spare:Number(args[0])}:{sha:args[0]}) });
  }
  if (args.length) throw Error(help);
  if (cmd === 'workers') return (await send('status')).workers ?? [];
  if (['me','rooms','presets','status','history','releases'].includes(cmd)) return send(cmd);
  throw Error(help);
}
try {
  const value = await main();
  console.log(!json && typeof value === 'string' ? value : JSON.stringify(value,null,json?0:2));
} catch (err) {
  console.error(json ? JSON.stringify({error:err.message}) : err.message);
  process.exitCode = 1;
}
