import { approvalNoteLimit, automationRules, type AutomationState, type Rule } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';
import './automation.css';

const hint=(text:string)=>el('span',{className:'field-hint',text});
const link=(text:string,page:string)=>el('a',{text,attrs:{href:'/admin/'+page}});
const row=(...items:HTMLElement[])=>el('div',{className:'ops-row'},...items);
const panel=(name:string,...items:HTMLElement[])=>el('section',{className:'panel ra-stack'},
  el('h3',{className:'panel-title',text:name}),...items);
function button(text:string,onClick:()=>void,disabled=false,danger=false) {
  const node=el('button',{text,className:'btn btn-sm '+(danger?'auto-stop':'btn-secondary'),attrs:{type:'button'}});
  node.disabled=disabled;
  node.onclick=onClick;
  return node;
}
type State=AutomationState & {offline:boolean;principal:string};
type Report={findings:string[];comparison:{releases:{build:string;cpu:number;memory:number;disk:number;samples:number}[]}};
export const automationPages=['automation','rules','history','approvals','integrations'];
export class AutomationPanel {
  readonly root=el('div',{className:'ra-stack diag auto-panel'});
  private status=el('span',{attrs:{role:'status'},className:'field-hint'});
  private body=el('div',{className:'ra-stack'});
  private abort=new AbortController();
  private pending=false;
  private limit=30;
  constructor(private tab:string) {
    this.root.append(row(button('Refresh',()=>void this.load()),this.status),this.body);
    void this.load();
  }
  destroy() { this.abort.abort(); }
  private async api(path:string,body?:object) {
    const res=await fetch('/api/v1/monitor/'+path,{cache:'no-store',signal:this.abort.signal,
      ...(body && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
    if (!res.ok) throw Error(res.status===409?'State changed or request already pending. Refresh and review.':
      res.status===403?'Permission denied. Approval requires a different account.':'Automation unavailable. Check your administrator login.');
    return res.json();
  }
  private async load(body?:object) {
    if (this.pending) return;
    this.pending=true;
    this.status.textContent='Checking…';
    try {
      if (body) await this.api('automation',body);
      const s:State=await this.api('automation');
      this.render(s);
      this.status.textContent=(body?'Saved · ':'Updated ')+new Date().toLocaleTimeString()+(s.offline?' · Offline access. Only emergency stop is available.':'');
      if (this.tab==='automation') {
        const r:Report=await this.api('diagnose');
        this.body.append(panel('Diagnostic findings',...(r.findings.length?r.findings:['No warnings detected.']).map(hint),
          row(link('Service health','diagnostics'),link('Investigate incidents','incidents'))),
          panel('Release comparison',hint('Averages across retained samples. Game load can differ between releases.'),
          ...r.comparison.releases.map(v=>row(el('code',{text:v.build}),hint(v.samples+' samples'),
            hint('CPU '+v.cpu+'%'),hint('Memory '+v.memory+'%'),hint('Disk '+v.disk+'%')))));
      }
    } catch (e) { this.status.textContent=e instanceof Error?e.message:'Request failed'; }
    finally { this.pending=false; }
  }
  private render(s:State) {
    const pending=s.proposals.filter(p=>p.state==='pending');
    const change=(action:string,fields:object={})=>void this.load({action,revision:s.revision,...fields});
    const blocked=s.offline||s.stopped;
    const toggle=(key:Rule)=>row(el('span',{text:automationRules[key]}),
      button(s.rules[key]?'Disable':'Enable',()=>change('rule',{rule:key,enabled:!s.rules[key]}),s.offline),
      el('strong',{text:s.rules[key]?'Enabled':'Disabled',className:s.rules[key]?'diag-ok':''}));
    this.body.replaceChildren();
    if (this.tab==='automation') {
      this.body.append(el('div',{className:'admin-live-stats-grid'},
        buildStatCard('Controller policy',s.stopped?'Stopped':'Enabled',s.stopped?'is-danger':''),
        buildStatCard('Pending approvals',String(pending.length)),buildStatCard('Policy revision',String(s.revision))),
        panel('Automation controls',hint('Stopping cancels pending requests and pauses new actions. Running games continue. A switch or recovery in progress can finish.'),
          row(s.stopped?button('Resume automation',()=>{if(confirm('Resume controller actions?')) change('resume');},s.offline):
            button('Emergency stop',()=>change('stop'),false,true),
            link('Recovery rules','automation/rules'),link('Review approvals','approvals'),link('Action history','automation/history'))));
    } else if (this.tab==='rules') {
      this.body.append(panel('Automatic recovery',hint('Changes take effect on the next controller check. The emergency stop takes priority.'),
        ...Object.keys(automationRules).filter(k=>k!=='mcp').map(k=>toggle(k as Rule))),
        panel('Safety limits',hint('Occupied workers are protected. Service recovery also requires the recovery setting. Transactional rollback remains active during a failed switch.'),
          row(link('Worker limits','infrastructure'),link('Backup schedule','backups'),link('Deployment approval','releases'))));
    } else if (this.tab==='history') {
      this.body.append(panel('Recent actions',hint('Newest first · '+s.history.length+' retained records'),
        ...s.history.slice(0,this.limit).map(h=>el('div',{className:'diag-event'},hint(new Date(h.at).toLocaleString()),
          el('strong',{text:h.action}),hint(h.actor),el('span',{text:h.result}))),
        ...(s.history.length>this.limit?[button('Show more',()=>{this.limit+=30;this.render(s);})]:[])));
    } else if (this.tab==='approvals') {
      const note=el('textarea',{className:'input',attrs:{maxlength:String(approvalNoteLimit),rows:'2',
        placeholder:'What should change, why, and how will it affect players?'}});
      const request=(operation:'backup'|'lobby')=>change('request',{operation,note:note.value.trim()||undefined});
      this.body.append(el('details',{className:'panel approval-request'},
        el('summary',{text:'Request maintenance'}),el('div',{className:'ra-stack'},hint('A different administrator must approve within 15 minutes. Review the target before approving.'),
        el('label',{},'Note for reviewer (optional)',note),
        row(button('Request verified backup',()=>request('backup'),blocked),
          button('Request lobby restart',()=>request('lobby'),blocked)))),
        panel('Approval queue',hint(pending.length+' pending'),
          ...s.proposals.map(p=>el('div',{className:'ra-stack agent-event'},
            row(el('strong',{text:'#'+p.id+' · '+p.action}),hint(p.state),hint(p.actor)),
            el('div',{className:'approval-note'},el('strong',{text:'Requester note'}),
              el('p',{text:p.note ?? 'No note provided.'})),
            ...(p.sha?[el('code',{text:p.sha+' · revision '+p.revision})]:[]),
            ...(p.state==='pending'?[row(hint('Expires '+new Date(p.expires).toLocaleString()),
              button('Approve',()=>{if(confirm('Approve '+p.action+' request #'+p.id+'?'+
                (p.sha?'\nBuild '+p.sha+' · revision '+p.revision:'')+
                '\n\nRequester note\n'+(p.note ?? 'No note provided.'))) change('approve',{id:p.id});},blocked||p.owner===s.principal),
              button('Deny',()=>change('deny',{id:p.id}),blocked))]:[hint(p.reviewer??'')])))));
    } else {
      this.body.append(panel('Model Context Protocol',toggle('mcp'),
        hint('Connect a local client using standard input and output. The adapter uses the current CLI login and checks permissions on each call.'),
        el('code',{text:'wr mcp'}),hint('The switch controls the bundled adapter. Revoke a device to remove its API access.'),
        row(link('Linked devices','agents'),link('Manage permissions','agents/permissions'),link('Review audit','audit'))));
    }
  }
}
