import type { Notice, NoticeView } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import './notifications.css';

export const notificationPages=['notifications','subscriptions','reports'];
const hint=(text:string)=>el('span',{className:'field-hint',text});
const row=(...nodes:HTMLElement[])=>el('div',{className:'ops-row'},...nodes);
const panel=(title:string,...nodes:HTMLElement[])=>el('section',{className:'panel ra-stack'},
  el('h3',{className:'panel-title',text:title}),...nodes);
const link=(text:string,path:string)=>el('a',{text,attrs:{href:'/admin/'+path}});
function button(text:string,fn:()=>void,disabled=false) {
  const node=el('button',{text,className:'btn btn-secondary btn-sm',attrs:{type:'button'}});
  node.disabled=disabled;
  node.onclick=fn;
  return node;
}
function choice(values:string[],value:string) {
  const select=el('select',{className:'input'});
  for(const v of values)select.append(el('option',{text:v,attrs:{value:v}}));
  select.value=value;
  return select;
}
function card(n:Notice) {
  const finding=n.kind==='feedback'?/^feedback\/(\d+)$/.exec(n.sourceKey)?.[1]:undefined;
  const path=finding?'feedback/'+finding:n.incident?'incidents/'+n.incident:n.kind==='approval'?'approvals':
    n.kind==='release'?'releases':n.kind==='failure'?'automation/history':null;
  return el('article',{className:'notice-entry notice-'+n.kind},
    row(el('strong',{text:n.title}),hint(new Date(n.at).toLocaleString())),
    el('div',{className:'notice-text',text:n.body.split('\n/admin/')[0]}),
    row(hint('#'+n.id+(n.build?' · '+n.build:'')),...(n.delivery?[hint('Email · '+n.delivery+' · '+n.attempts+' attempts')]:[]),
      ...(path?[link('Review →',path)]:[])));
}
export class NotificationPanel {
  readonly root=el('div',{className:'ra-stack diag notices'});
  private body=el('div',{className:'ra-stack'});
  private status=el('span',{className:'field-hint',attrs:{role:'status'}});
  private abort=new AbortController();
  private pending=false;
  private period='daily';
  private timer?:number;
  constructor(private tab:string) {
    this.root.append(row(button('Refresh',()=>void this.load()),this.status),this.body);
    void this.load();
    if(tab==='notifications')this.timer=window.setInterval(()=>void this.load(),30000);
  }
  destroy(){this.abort.abort();window.clearInterval(this.timer);}
  private async request(path:string,body?:object) {
    const res=await fetch('/api/v1/monitor/'+path,{cache:'no-store',signal:this.abort.signal,
      ...(body && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
    if(!res.ok)throw Error(res.status===409?'State changed. Refresh and review your subscription.':
      res.status===429?'Wait one minute before sending another test.':
      res.status===403?'Check your account permissions.':'Notifications unavailable. Check the monitor connection.');
    return res.json();
  }
  private async load(body?:object) {
    if(this.pending)return;
    this.pending=true;
    this.status.textContent='Checking…';
    try {
      if(body)await this.request('notifications',body);
      const v:NoticeView=await this.request('notifications');
      const p=v.policy;
      const save=(fields:object)=>void this.load({revision:v.revision,...fields});
      this.body.replaceChildren(el('div',{className:'admin-live-stats-grid'},
        buildStatCard('Mail worker',v.mailer?'Ready':'Unavailable',v.mailer?'':'is-danger'),
        buildStatCard('My emails',v.subscription),buildStatCard('My queue',String(v.queued)),
        buildStatCard('Failed emails',String(v.failed),v.failed?'is-danger':'')));
      if(this.tab==='notifications') {
        this.body.append(panel('Operations inbox',row(link('Alert settings','notifications/settings'),link('Health reports','reports'),link('Open incidents','incidents')),
          hint(v.items.length?'Latest 100 notices · Delivery status is personal · Refreshes every 30 seconds':'No notices yet.'),
          ...v.items.map(card)));
      } else if(this.tab==='subscriptions') {
        const mode=choice(['off','alerts','reports','all'],v.subscription);
        const minutes=el('input',{className:'input',attrs:{type:'number',min:'1',max:'1440',value:String(p.escalateMinutes)}});
        const fields=[['incidents','New incidents and escalation'],['recovery','Recovery'],['approvals','Approval requests'],
          ['failures','Failed repairs and rollbacks'],['releases','Successful deployments']] as const;
        const toggles=fields.map(([key,label])=>{
          const box=el('input',{attrs:{type:'checkbox'}});
          box.checked=p[key];
          return {key,box,node:el('label',{},box,' '+label)};
        });
        this.body.append(panel('My email subscription',
          hint('Delivery uses the verified address on your administrator account. Alerts and reports are both included with “all”.'),
          row(el('label',{},'Email me ',mode),button('Save subscription',()=>save({action:'subscribe',mode:mode.value}),!v.writable),
            button('Send test email',()=>save({action:'test'}),!v.writable||!v.mailer||v.subscription==='off')),
          hint(v.subscribers+' subscribed accounts · Changes apply to your account across devices.')),
          panel('Shared notification rules',hint('These settings affect every subscriber and the shared inbox.'),
            ...toggles.map(t=>t.node),el('label',{},'Escalate once after this many minutes without acknowledgement ',minutes),
            row(button('Save alert rules',()=>save({action:'policy',policy:{...p,escalateMinutes:minutes.valueAsNumber,
              ...Object.fromEntries(toggles.map(t=>[t.key,t.box.checked]))}}),!v.writable),link('Report schedule','reports'))));
      } else {
        const schedule=choice(['off','daily','weekly'],p.schedule);
        const hour=choice(Array.from({length:24},(_,i)=>String(i).padStart(2,'0')+':00'),String(p.hour).padStart(2,'0')+':00');
        const preview=await this.request('reports?period='+this.period);
        this.body.append(panel('Shared report schedule',hint('UK local time, including summer time. Weekly reports run on Monday.'),
          row(el('label',{},'Frequency ',schedule),el('label',{},'Time ',hour),
            button('Save schedule',()=>save({action:'policy',policy:{...p,schedule:schedule.value,hour:parseInt(hour.value)}}),!v.writable)),
          link('Manage my subscription','notifications/settings')),
          panel('Preview · '+this.period,row(...['daily','weekly'].map(period=>button(period==='daily'?'Last 24 hours':'Last seven days',
            ()=>{this.period=period;void this.load();},period===this.period))),el('div',{className:'notice-text',text:preview.summary}),
            hint('Previews do not send email. Scheduled reports appear in the inbox.')),
          panel('Recent reports',...v.items.filter(n=>n.kind==='report').map(card),link('All notifications','notifications')));
      }
      this.status.textContent=(body?'Saved · ':'Updated ')+new Date().toLocaleTimeString()+(v.writable?'':' · Read only');
    } catch(e){ this.status.textContent=e instanceof Error?e.message:'Unable to load notifications.'; }
    finally{this.pending=false;}
  }
}
