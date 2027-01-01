import { backupLimits, tiers, type BackupStatus, type BackupCommand } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import './replay-analysis.css';

const time=(at?:number)=>at ? new Date(at).toLocaleString() : 'None yet';
const size=(n:number)=>n>=2**30?(n/2**30).toFixed(1)+' GiB':(n/2**20).toFixed(1)+' MiB';
const hint=(text:string)=>el('p',{className:'field-hint',text});
const row=(...items:HTMLElement[])=>el('div',{className:'ops-row'},...items);
const panel=(label:string,...items:HTMLElement[])=>el('section',{className:'panel ra-stack'},
  el('h3',{className:'panel-title',text:label}),...items);
function button(text:string,click:()=>void,disabled=false) {
  const b=el('button',{text,className:'btn btn-secondary btn-sm',attrs:{type:'button'}});
  b.disabled=disabled;
  b.onclick=click;
  return b;
}
export class BackupPanel {
  private body=el('div',{className:'ra-stack'});
  private message=el('span',{className:'field-hint',attrs:{role:'status'}});
  private abort=new AbortController();
  private timer?:number;
  private selected?:number;
  private busy=false;
  private dirty=false;
  readonly root=el('div',{className:'ra-stack'},
    row(button('Refresh',()=>void this.load()),el('a',{text:'Settings snapshots',attrs:{href:'/admin/backups'}}),this.message),this.body);
  constructor(){void this.load();}
  destroy(){this.abort.abort();window.clearTimeout(this.timer);}
  private async load(body?:object) {
    if(this.busy)return;
    this.busy=true;
    window.clearTimeout(this.timer);
    try {
      const url='/api/v1/monitor/backups';
      const request={signal:this.abort.signal,cache:'no-store' as const};
      if(body){
        const response=await fetch(url,{...request,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
        if(!response.ok)throw Error(response.status===409?'Another job or policy change took precedence. Refresh before retrying.':
          response.status===400?'Check the selected point and retention limits.':'Backup request rejected. Check permissions.');
      }
      const response=await fetch(url,request);
      if(!response.ok)throw Error('Backup service unavailable. Check the monitor and recovery worker.');
      const state=await response.json() as BackupStatus;
      this.message.textContent=state.alert || (state.running?'Running · '+state.running:state.pending?'Queued':'Updated '+time(state.heartbeat));
      this.render(state);
      this.dirty=false;
      this.timer=window.setTimeout(()=>{if(!this.dirty)void this.load();},state.running||state.pending?3000:30000);
    }catch(error){this.message.textContent=error instanceof Error?error.message:'Backup service unavailable';}
    finally{this.busy=false;}
  }
  private render(s:BackupStatus){
    const blocked=!s.writable||!!s.running||!!s.pending;
    const run=(command:BackupCommand)=>void this.load({...command,revision:s.revision});
    const summary=panel('Database backups',el('div',{className:'admin-live-stats-grid'},
      buildStatCard('Latest backup',time(s.points[0]?.id)),buildStatCard('Recovery points',String(s.points.length)),
      buildStatCard('Compressed data',size(s.usedBytes)),buildStatCard('Array space free',size(s.freeBytes)),
      buildStatCard('Last restore drill',time(s.testAt)),buildStatCard('Last verified point',time(s.verified))),
      row(button('Back up now',()=>run({action:'create'}),blocked),hint('Every 15 minutes · automatic restore drill daily')),
      hint('Includes nine databases and deployment configuration. Maps, recordings and other bulk files are excluded.'),
      el('details',{},el('summary',{text:'Covered files'}),...s.coverage.map(file=>hint(file))));
    if(s.last)summary.append(hint([time(s.last.at),s.last.action,s.last.success?'Succeeded':'Failed',s.last.actor].join(' · ')));
    if(s.staged)summary.append(hint('Private recovery copy '+s.staged+' ready until '+time(s.stagedUntil)+'. Live data is unchanged.'));
    const select=el('select',{className:'input',attrs:{'aria-label':'Recovery point'}});
    for(const p of s.points) select.append(el('option',{text:time(p.id)+' · '+size(p.bytes)+' · '+p.build.slice(0,8)+(p.manual?' · Manual':''),
      attrs:{value:String(p.id)}}));
    if(s.points.some(p=>p.id===this.selected))select.value=String(this.selected);
    select.onchange=()=>{this.selected=Number(select.value);};
    const disabled=blocked||!s.points.length;
    const recovery=panel('Restore a point in time',select,
      hint('Verify checks hashes and databases. Test restore rebuilds the entire snapshot and removes the test copy. Restore keeps a private copy on the array for 24 hours. Only an offline operator can switch live data.'),
      row(button('Verify',()=>run({action:'verify',id:Number(select.value)}),disabled),
      button('Test restore',()=>run({action:'test',id:Number(select.value)}),disabled),
      button('Restore isolated copy',()=>{
        const id=Number(select.value);
        if(confirm('Restore '+time(id)+' to private staging for 24 hours? Live services will keep their current data.'))run({action:'restore',id});
      },disabled||!!s.staged)));
    const policy={...s.policy};
    const labels={quarters:'15-minute intervals',hours:'Hours',days:'Days',weeks:'Weeks',months:'Months'};
    const fields=tiers.map(k=>{
      const input=el('input',{className:'input',attrs:{type:'number',value:String(policy[k]),min:'1',max:String(backupLimits[k]),required:''}});
      input.disabled=blocked;
      input.oninput=()=>{this.dirty=true;policy[k]=input.valueAsNumber;};
      return el('label',{},labels[k],input);
    });
    const retention=panel('Retention',hint('Keep the latest point in each UTC interval. A single snapshot can satisfy several intervals. Manual copies stay at least 24 hours.'),
      el('div',{className:'admin-live-stats-grid'},...fields),
      button('Save retention',()=>{
        if(!fields.every(f=>f.querySelector('input')!.reportValidity()))return;
        if(tiers.some(k=>policy[k]<s.policy[k])&&!confirm('Shorter retention can remove older points after the next successful backup. Continue?'))return;
        run({action:'policy',policy});
      },blocked));
    this.body.replaceChildren(summary,recovery,retention);
  }
}
