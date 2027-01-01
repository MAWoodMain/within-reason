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
  wr notifications status | notifications list [--after ID]
  wr notifications subscribe alerts|reports|all|off --revision N | notifications test --revision N
  wr notifications set --revision N [--schedule daily|weekly|off] [--hour UK_HOUR] [--escalate MINUTES]
    [--incidents on|off] [--recovery on|off] [--failures on|off] [--approvals on|off] [--releases on|off]
  wr reports [daily|weekly]
  wr director list | watch | ACTION ATTEMPT --wave N --revision N
    ACTION: pause, resume, manual, adaptive, easier, harder, ease10, raise10, voteeasy, votetough
  wr feedback status | feedback list [--before ID] | feedback show ID
  wr feedback set --revision N [--enabled on|off] [--cpu N] [--memory N] [--failures N] [--repeat N]
  wr feedback open|tracking|resolved|dismissed ID --revision N
  wr feedback publish ID --revision N --confirm-public
  wr feedback link ID NUMBER --revision N | feedback release ID --revision N
  wr mcp | integrations | diagnose [incident ID]
  wr automation status | automation rules | automation history | automation stop
  wr automation resume --revision N | automation rule KEY on|off --revision N
  wr approvals | approvals approve|deny ID --revision N
  wr remediation plan ID | remediation execute ID [--note TEXT] | remediation request backup|lobby [--note TEXT]
  wr backups status | list | create | verify ID | test ID | restore ID
  wr backups policy --revision N --quarters N --hours N --days N --weeks N --months N
  Restore writes a private, isolated copy only. No running service is changed.
  wr map-cache status | list | enable | disable | refresh
  wr map-cache verify|download FILE
  wr map-cache unused|clear [--confirm PREVIEW_TOKEN]
  wr scale SPARE --revision N
  wr deploy SHA --revision N [--note TEXT] | rollback SHA --revision N [--note TEXT]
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
const directorActions=['pause','resume','manual','adaptive','easier','harder','ease10','raise10','voteeasy','votetough'];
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
  const control = body=>monitor('automation',body);
  const note = ['deploy','rollback'].includes(cmd) || (cmd==='remediation' && args[0]!=='plan')
    ? flag('--note',true) : undefined;
  const propose = (operation,fields={})=>{
    const message=fields.note ?? note;
    if (message!==undefined && (!message.trim() || message.length>500))
      throw Error('Use 1–500 characters for the approval note.');
    return control({action:'request',operation,...fields,note:message});
  };
  const integer = value=>/^\d+$/.test(value) && Number.isSafeInteger(Number(value));
  if (cmd==='mcp' && !args.length) return serveMcp(send,monitor,control,propose);
  if (cmd==='backups') {
    const action=args.shift()??'status';
    if (action==='policy') {
      const revision=flag('--revision',true);
      const policy=Object.fromEntries(['quarters','hours','days','weeks','months'].map(k=>[k,flag('--'+k,true)]));
      if(args.length || !integer(revision) || !Object.values(policy).every(integer))throw Error(help);
      return monitor('backups',{revision:Number(revision),action,
        policy:Object.fromEntries(Object.entries(policy).map(([k,v])=>[k,Number(v)]))});
    }
    const {points,...status}=await monitor('backups');
    if(!args.length && action==='status')return {...status,count:points.length,newest:points[0]};
    if(!args.length && action==='list')return points;
    if(action==='create'&&!args.length || ['verify','test','restore'].includes(action)&&args.length===1&&integer(args[0]))
      return monitor('backups',{action,revision:status.revision,...(args.length&&{id:Number(args[0])})});
    throw Error(help);
  }
  if (cmd==='map-cache') {
    const confirm = flag('--confirm',true);
    const [action='status',file] = args;
    if (['unused','clear'].includes(action) && args.length===1 && (confirm===undefined || /^[a-f0-9-]{36}$/.test(confirm))) {
      const {preview,removed}=await send('map-cache',{action,confirm});
      return {preview,removed};
    }
    if (confirm!==undefined) throw Error(help);
    if (['verify','download'].includes(action) && args.length===2 && /^[\w][\w().-]{0,190}\.sd[7z]$/.test(file)) {
      const {maps,...summary}=await send('map-cache',{action,file});
      return {...summary,map:maps.find(m=>m.file===file)};
    }
    if (args.length>1 || !['status','list','enable','disable','refresh'].includes(action)) throw Error(help);
    const {maps,...summary}=await send('map-cache',['list','status'].includes(action)?undefined:{action});
    return action==='list'?maps:{...summary,failures:maps.filter(m=>m.error)};
  }
  if(cmd==='director') {
    const wave=flag('--wave',true), revision=flag('--revision',true);
    const [action='list',attempt]=args;
    if (!wave && !revision && args.length<=1) {
      if(action==='list') return send('director');
      if(action==='watch') {
        for (;;) {
          const {games}=await send('director');
          console.log(JSON.stringify(games.map(({history,...sample})=>sample)));
          await wait(5000);
        }
      }
    }
    if(args.length!==2 || !directorActions.includes(action) || !integer(wave) || !integer(revision)) throw Error(help);
    return send('director',{action,attempt,wave:Number(wave),revision:Number(revision)});
  }
  if(cmd==='feedback') {
    const action=args.shift()??'list';
    const revision=flag('--revision',true);
    const publish=flag('--confirm-public');
    if(publish && action!=='publish')throw Error(help);
    const sendFeedback=body=>monitor('feedback',{...body,revision:Number(revision)});
    if(action==='list'){
      const before=flag('--before',true);
      if(args.length || (before!==undefined&&!integer(before)))throw Error(help);
      return monitor('feedback'+(before?'?before='+before:''));
    }
    if(action==='status'&&!args.length){
      const {issues,...status}=await monitor('feedback');
      return status;
    }
    if(action==='set') {
      const changes={};
      for(const key of ['cpu','memory','failures','repeat']){
        const v=flag('--'+key,true);
        if(v!==undefined){if(!integer(v))throw Error(help);changes[key]=Number(v);}
      }
      const enabled=flag('--enabled',true);
      if(enabled!==undefined) {
        if(!['on','off'].includes(enabled))throw Error(help);
        changes.enabled=enabled==='on';
      }
      if(!integer(revision)||args.length||!Object.keys(changes).length)throw Error(help);
      return sendFeedback({action:'policy',policy:{...(await monitor('feedback')).policy,...changes}});
    }
    if(!integer(args[0]))throw Error(help);
    const id=Number(args.shift());
    if(action==='show'&&!args.length)return monitor('feedback/'+id);
    if(!integer(revision))throw Error('Read the current revision before making a change.');
    if(action==='link'&&args.length===1&&integer(args[0]))
      return sendFeedback({id,action,number:Number(args[0])});
    if(args.length)throw Error(help);
    if(['open','tracking','resolved','dismissed','release'].includes(action))return sendFeedback({id,action});
    if(action!=='publish'||!publish)throw Error('Review wr feedback show ID first. Publishing requires --confirm-public.');
    const {issue,draft,writable}=await monitor('feedback/'+id);
    if(!writable||issue.id!==id||issue.revision!==Number(revision)||issue.reserved||issue.github)
      throw Error('Review the latest issue and check permissions before publishing.');
    if(!/^[a-zA-Z ]{1,80}$/.test(draft.title)||typeof draft.body!=='string'||draft.body.length>1800||
      !draft.body.endsWith('<!-- within-reason-feedback-'+id+' -->'))throw Error('Invalid issue draft.');
    await sendFeedback({action:'reserve',id});
    const number=await publishIssue(draft);
    try { await monitor('feedback',{action:'link',id,revision:Number(revision)+1,number}); }
    catch { throw Error('Created GitHub issue #'+number+'. Link it manually after refreshing. Do not publish again.'); }
    return {id,number,url:'https://github.com/MAWoodMain/within-reason/issues/'+number};
  }
  if (cmd==='notifications') {
    const revision=flag('--revision',true);
    const after=flag('--after',true);
    const action=args.shift()??'status';
    const read=()=>monitor('notifications');
    if(action==='list' && !args.length && (after===undefined||integer(after)))
      return monitor('notifications'+(after===undefined?'':'?after='+after));
    if(after!==undefined) throw Error(help);
    if(action==='status' && !args.length) {
      const {items,...status}=await read();
      return status;
    }
    if(!integer(revision))throw Error('Read wr notifications status and supply --revision N.');
    const save=body=>monitor('notifications',{revision:Number(revision),...body});
    if(action==='test' && !args.length)return save({action});
    if(action==='subscribe' && args.length===1 && ['alerts','reports','all','off'].includes(args[0]))
      return save({action,mode:args[0]});
    if(action==='set') {
      const update={};
      for(const key of ['incidents','recovery','failures','approvals','releases']) {
        const v=flag('--'+key,true);
        if(v===undefined)continue;
        if(!['on','off'].includes(v)) throw Error(help);
        update[key]=v==='on';
      }
      const schedule=flag('--schedule',true), hour=flag('--hour',true), threshold=flag('--escalate',true);
      if(schedule!==undefined)update.schedule=schedule;
      if(hour!==undefined)update.hour=Number(hour);
      if(threshold!==undefined)update.escalateMinutes=Number(threshold);
      if(args.length||!Object.keys(update).length)throw Error(help);
      return save({action:'policy',policy:{...(await read()).policy,...update}});
    }
    throw Error(help);
  }
  if(cmd==='reports' && args.length<=1 && ['daily','weekly'].includes(args[0]??'daily'))
    return monitor('reports?period='+(args[0]??'daily'));
  if (cmd==='diagnose') {
    if (!args.length) return monitor('diagnose');
    if (args.length===2 && args[0]==='incident' && integer(args[1])) return monitor('diagnose?id='+args[1]);
    throw Error(help);
  }
  if (cmd==='remediation' && args.length===2) {
    const [action,id]=args;
    if (action==='request' && ['backup','lobby'].includes(id)) return propose(id);
    if (!integer(id) || !['plan','execute'].includes(action)) throw Error(help);
    const report=await monitor('diagnose?id='+id);
    if (action==='plan') return report;
    if (!report.plan) throw Error('No eligible action for this incident.');
    return propose(report.plan);
  }
  if (cmd==='automation' || cmd==='integrations' || cmd==='approvals') {
    const revision=flag('--revision',true);
    const [action,key,value]=args;
    if (cmd==='integrations' && !args.length) {
      const {rules,scopes:projected,revision,offline}=await control();
      const scopes=offline?projected:(await send('me')).agent.scopes;
      return {mcp:rules.mcp,command:'wr mcp',transport:'stdio',revision,scopes};
    }
    if (cmd==='approvals') {
      if (!args.length) {
        const {revision,proposals}=await control();
        return {revision,proposals};
      }
      if (args.length===2 && ['approve','deny'].includes(action) && integer(key) && integer(revision))
        return control({action,id:Number(key),revision:Number(revision)});
    }
    if (cmd==='automation') {
      if (action==='stop' && args.length===1) return control({action});
      if (action==='resume' && args.length===1 && integer(revision)) return control({action,revision:Number(revision)});
      if (action==='rule' && args.length===3 && ['on','off'].includes(value) && integer(revision))
        return control({action,revision:Number(revision),rule:key,enabled:value==='on'});
      if (args.length<=1 && ['status','rules','history'].includes(action??'status')) {
        const {revision,stopped,rules,history,proposals,offline}=await control();
        if (action==='history') return {history};
        return {revision,stopped,rules,offline,pending:proposals.filter(p=>p.state==='pending').length};
      }
    }
    throw Error(help);
  }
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
    return cmd==='scale' ? send(cmd,{revision:Number(rev),spare:Number(args[0])})
      : propose(cmd,{revision:Number(rev),sha:args[0]});
  }
  if (args.length) throw Error(help);
  if (cmd === 'workers') return (await send('status')).workers ?? [];
  if (['me','rooms','presets','status','history','releases'].includes(cmd)) return send(cmd);
  throw Error(help);
}
try {
  const value = await main();
  if (value!==undefined) console.log(!json && typeof value === 'string' ? value : JSON.stringify(value,null,json?0:2));
} catch (err) {
  console.error(json ? JSON.stringify({error:err.message}) : err.message);
  process.exitCode = 1;
}
// Local stdio transport. No shell dispatch, client-selected URLs or arbitrary HTTP paths.
async function serveMcp(send,monitor,control,propose) {
  const {createInterface}=await import('node:readline');
  const number={type:'integer',minimum:0};
  const sha={type:'string',pattern:'^[0-9a-f]{40}$'};
  const note={type:'string',maxLength:500,pattern:'\\S',
    description:'Tell the reviewer what will change, why it is needed and the expected impact on players. Omit secrets and private details.'};
  const registry=new Map();
  function tool(name,description,properties,run,scope,write=false) {
    registry.set(name,{definition:{name,description,inputSchema:{type:'object',properties,
      required:Object.keys(properties),additionalProperties:false},annotations:{readOnlyHint:!write}},run,scope});
  }
  tool('health','Read service health, worker capacity and reservations',{},()=>send('status'));
  tool('monitor','Read independent resource trends and service health',{},()=>monitor('status'));
  tool('backups','List private recovery point metadata, health and retention',{},()=>monitor('backups'),'events.read');
  for (const action of ['create','verify','test','restore','policy']) {
    const fields=action==='policy'?{quarters:number,hours:number,days:number,weeks:number,months:number}:
      action==='create'?{}:{id:number};
    tool('backup_'+action,action==='restore'?'Restore a private isolated copy without touching live data':
      'Queue backup '+action+' using the current status revision',{revision:number,...fields},
      ({revision,...args})=>monitor('backups',{revision,action,...(action==='policy'?{policy:args}:args)}),'monitor.manage',true);
  }
  tool('development_feedback','Read private issues and release comparisons',{},()=>monitor('feedback'));
  tool('development_issue','Review evidence and the proposed public text',{id:number},a=>monitor('feedback/'+a.id));
  tool('notifications','Read operations events after a saved cursor',{after:number},a=>monitor('notifications?after='+a.after));
  tool('health_report','Preview the last 24 hours of service health',{},()=>monitor('reports?period=daily'));
  tool('diagnose','Check capacity, recent incidents and release regressions',{},()=>monitor('diagnose'));
  tool('incidents','List recent incidents',{},()=>monitor('incidents'));
  tool('timeline','Read incident timeline',{id:number},a=>monitor('incidents/'+a.id));
  tool('logs','Read sanitised service events',{},()=>monitor('logs'));
  tool('releases','Inspect candidates, current release and rollback target',{},()=>send('releases'));
  tool('automation','Read recovery rules, requests and recent history',{},async()=>{
    const {revision,stopped,rules,proposals,history}=await control();
    return {revision,stopped,rules,proposals,history:history.slice(0,50)};
  });
  tool('plan','Diagnose an incident and preview a possible action',{id:number},a=>monitor('diagnose?id='+a.id));
  tool('request_maintenance','Request a backup or lobby restart for independent approval',
    {action:{type:'string',enum:['backup','lobby']},note},a=>propose(a.action,{note:a.note}),'automation.request',true);
  for (const action of ['deploy','rollback']) tool('request_'+action,'Request '+action+' for independent approval',
    {sha,revision:number,note},a=>propose(action,a),'releases.'+action,true);
  tool('acknowledge','Acknowledge an open incident',{id:number},a=>monitor('incidents/'+a.id+'/ack',{}),'monitor.manage',true);
  tool('director_games','Read opted-in TD wave samples and allowed changes',{},()=>send('director'),'director.read');
  tool('director_change','Request one listed change. Check the next sample to confirm.',
    {attempt:{type:'string',pattern:'^[a-f0-9-]{36}$'},wave:number,revision:number,action:{type:'string',enum:directorActions}},
    a=>send('director',a),'director.manage',true);
  tool('scale','Adjust spare capacity within the existing pool limits',{revision:number,spare:number},a=>send('scale',a),'workers.scale',true);
  tool('stop_automation','Emergency stop. Pending requests will be cancelled.',{},()=>control({action:'stop'}),'automation.manage',true);
  const write=value=>process.stdout.write(JSON.stringify(value)+'\n');
  let ready=false;
  for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    let message;
    try { message=JSON.parse(line); } catch { write({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}); continue; }
    const {id,method,params}=message??{};
    if (id===undefined) continue;
    const reply=result=>write({jsonrpc:'2.0',id,result});
    const fail=(code,message)=>write({jsonrpc:'2.0',id,error:{code,message}});
    if (message.jsonrpc!=='2.0') { fail(-32600,'Invalid request'); continue; }
    if (method==='initialize') {
      ready=true;
      reply({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'within-reason',version:'1.0.0'}});
      continue;
    }
    if (method==='ping') { reply({}); continue; }
    if (!ready || !['tools/list','tools/call'].includes(method)) { fail(-32601,'Method unavailable'); continue; }
    try {
      const {rules,scopes,offline}=await control();
      if (!rules.mcp) throw Error('MCP disabled by administrator.');
      // Scaling belongs to the lobby, outside the independent monitor projection.
      if (!offline && (method==='tools/list' || ['scale','director_games','director_change'].includes(params?.name))) {
        const {agent}=await send('me');
        scopes.push(...agent.scopes.filter(s=>['workers.scale','director.read','director.manage'].includes(s)));
      }
      const visible=t=>!t.scope || (scopes.includes(t.scope) && (!offline || t.definition.name==='stop_automation'));
      if (method==='tools/list') { reply({tools:[...registry.values()].filter(visible).map(t=>t.definition)}); continue; }
      const t=registry.get(params?.name);
      if (!t || !visible(t)) { fail(-32602,'Tool unavailable'); continue; }
      const a=params.arguments??{}, fields=t.definition.inputSchema.properties;
      if (typeof a!=='object'||Array.isArray(a)||Object.keys(a).length!==Object.keys(fields).length ||
          Object.entries(fields).some(([key,f])=>f.type==='integer'?!Number.isSafeInteger(a[key])||a[key]<0:
            typeof a[key]!=='string'||(f.enum?!f.enum.includes(a[key]):!new RegExp(f.pattern).test(a[key])))) {
        fail(-32602,'Invalid arguments'); continue;
      }
      reply({content:[{type:'text',text:JSON.stringify(await t.run(a))}]});
    } catch (e) {
      if (method==='tools/list') fail(-32000,'Check CLI permissions and MCP settings.');
      else reply({isError:true,content:[{type:'text',text:e.message}]});
    }
  }
}

// Keep GitHub credentials on the reviewing workstation. The server cannot
// choose the repository, command line flags or an executable.
function publishIssue(draft) {
  return new Promise((resolve,reject)=>{
    const failed=()=>reject(Error('Publication uncertain. Check GitHub for the draft marker, then link or release the reservation.'));
    const child=spawn('gh',['issue','create','--repo','github.com/MAWoodMain/within-reason',
      '--title',draft.title,'--body-file','-'],{stdio:['pipe','pipe','ignore'],timeout:30000,
      env:{...process.env,GH_PROMPT_DISABLED:'1'}});
    let output='';
    child.stdout.on('data',part=>{output=(output+part).slice(-500);});
    child.once('error',failed);
    child.stdin.on('error',failed);
    child.once('close',code=>{
      const match=/^https:\/\/github\.com\/MAWoodMain\/within-reason\/issues\/(\d+)$/im.exec(output.trim());
      if(code===0&&match)resolve(Number(match[1]));else failed();
    });
    child.stdin.end(draft.body);
  });
}
