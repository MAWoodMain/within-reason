import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';

type Sample = {t:number;load:number;memory:number;rss:number;games:number};
type Status = {
  revision:number; capacityRevision:number; policy:Record<string,boolean|number>;
  latest?:Sample; samples:Sample[]; alerts:{name:string;since:number;ack:number}[];
  backups:{file:string;verified:boolean;maximum:number}[];
};
const hint = (text:string)=>el('p',{className:'field-hint',text});
const panel = (text:string)=>el('section',{className:'panel ra-stack'},el('h3',{className:'panel-title',text}));
const row = (...nodes:HTMLElement[])=>el('div',{className:'ops-row'},...nodes);
function button(text:string,action:()=>void) {
  const b = el('button',{text,className:'btn btn-secondary btn-sm',attrs:{type:'button'}});
  b.onclick = action;
  return b;
}
function chart(samples:Sample[],key:'memory'|'load') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 600 90');
  svg.setAttribute('preserveAspectRatio','none');
  const line = document.createElementNS(svg.namespaceURI,'polyline');
  const max = Math.max(100,...samples.map(s=>s[key]));
  const duration = samples.at(-1)!.t-samples[0].t || 1;
  line.setAttribute('points',samples.map(s=>(s.t-samples[0].t)*600/duration+','+(88-s[key]*86/max)).join(' '));
  svg.append(line);
  return el('div',{className:'ops-chart '+key},
    row(el('strong',{text:key==='memory'?'Memory used':'Load per CPU'}),hint('Peak '+Math.max(...samples.map(s=>s[key]))+'%')),
    svg,row(hint(new Date(samples[0].t).toLocaleDateString()),hint(new Date(samples.at(-1)!.t).toLocaleDateString())));
}

export class ResiliencePanel {
  private message = el('p',{attrs:{role:'status'},className:'field-hint'});
  private content = el('div',{className:'ra-stack'});
  readonly root = el('div',{className:'ra-stack'},this.message,this.content);
  private abort = new AbortController();
  private dirty = false;
  private pending = false;
  private timer;
  constructor(private expire:()=>void, private tab:string) {
    void this.load();
    this.timer = window.setInterval(()=>{ if (!this.dirty) void this.load(); },60000);
  }
  destroy() { window.clearInterval(this.timer); this.abort.abort(); }
  private async load(body?:object) {
    if (this.pending) return;
    this.pending = this.content.inert = true;
    this.message.textContent = body?'Applying changes…':'Refreshing…';
    try {
      const response = await fetch('/api/admin/resilience',{signal:this.abort.signal,cache:'no-store',
        ...(body && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
      if (response.status===401) return this.expire();
      if (!response.ok) throw Error(String(response.status));
      this.render(await response.json());
      this.message.textContent = (body?'Changes applied · ':'Updated ')+new Date().toLocaleTimeString();
      this.dirty = false;
    } catch (error) {
      this.message.replaceChildren(document.createTextNode(String(error).includes('409')?'Settings changed. Reload before saving. ':
        'Operation unavailable. Check worker deployment and storage. '),button('Reload',()=>void this.load()));
    } finally { this.pending = this.content.inert = false; }
  }
  private render(s:Status) {
    const send = (action:string,extra={})=>void this.load({action,revision:s.revision,capacityRevision:s.capacityRevision,...extra});
    const policy = {...s.policy};
    const monitoring = this.tab==='monitoring';
    this.content.replaceChildren();
    if (monitoring) {
      const latest = s.latest ?? s.samples.at(-1);
      if (latest) {
        this.content.append(el('div',{className:'admin-live-stats-grid'},
          buildStatCard('Load per CPU',latest.load+'%'),buildStatCard('Host memory',latest.memory+'%'),
          buildStatCard('Lobby memory',latest.rss+' MiB'),buildStatCard('Game slots in use',String(latest.games))));
        const history = panel('Resource history');
        history.append(hint('Peak readings over the last '+policy.days+' days · Collected every minute'),
          s.samples.length > 1 ? el('div',{className:'ops-grid'},chart(s.samples,'load'),chart(s.samples,'memory'))
            : hint('Collecting readings for the first chart interval…'));
        this.content.append(history);
      }
      const alerts = panel('Active alerts');
      if (!s.alerts.length) alerts.append(hint('No active alerts'));
      for (const {name,since,ack} of s.alerts) alerts.append(row(el('strong',{text:name}),hint(new Date(since).toLocaleString()),
        ack?hint('Acknowledged'):button('Acknowledge',()=>send('ack',{name,since}))));
      this.content.append(alerts);
    } else {
      const list = panel('Configuration backups');
      list.append(row(hint('Server limits, timers, scaling and recovery settings only. Games and player data stay untouched.'),
        button('Back up now',()=>send('backup'))));
      if (!s.backups.length) list.append(hint('No backups yet'));
      for (const {file,verified,maximum} of s.backups) {
        const when = new Date(parseInt(file)).toLocaleString();
        const restore = button('Restore',()=>{
          if (confirm('Replace current settings and recovery policy with the backup from '+when+'?')) send('restore',{file});
        });
        restore.disabled = !verified;
        list.append(row(el('strong',{text:when}),hint(verified?'Verified · '+maximum+' game slots':'Verification failed'),restore));
      }
      this.content.append(list);
    }
    const form = el('form',{className:'panel ra-stack'},el('h3',{className:'panel-title',text:monitoring?'Alert thresholds & retention':'Recovery policy'}));
    const inputs = el('div',{className:'ops-grid'});
    const field = (key:string,text:string,min=1,max=100)=>{
      const toggle = typeof policy[key]==='boolean';
      const input = el('input',{attrs:toggle?{type:'checkbox'}:{type:'number',min:String(min),max:String(max),required:''}});
      if (toggle) input.checked = !!policy[key]; else input.value = String(policy[key]);
      input.oninput = ()=>{ this.dirty=true; policy[key]=toggle?input.checked:input.valueAsNumber; };
      inputs.append(el('label',{},text,input));
    };
    if (monitoring) {
      field('memory','Host memory (%)'); field('load','Load per CPU (%)',1,500); field('days','History (days)',1,30);
    } else {
      field('hours','Backup interval (hours, 0 to pause)',0,168); field('keep','Backups to keep',1,30);
      field('persistRooms','Recover waiting rooms'); field('blueGreen','Prewarm lobby before updates');
      field('autoRecover','Restart unhealthy gateway, frontend and replay services');
    }
    form.append(inputs,el('div',{},el('button',{className:'btn btn-primary btn-sm',text:'Save settings',attrs:{type:'submit'}})));
    form.onsubmit = e=>{
      e.preventDefault();
      if (s.policy.persistRooms && !policy.persistRooms && !confirm('Clear saved waiting rooms and block updates until rooms empty?')) return;
      send('save',{policy});
    };
    this.content.append(form);
  }
}
