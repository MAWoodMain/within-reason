import type { MapCacheCommand, MapCacheReport } from '@within-reason/shared';
import { adminMapCache, ApiError } from '../../api.js';
import { el } from '../../dom.js';
import './replay-analysis.css';
import './map-cache.css';

function size(n:number) {
  const i = n ? Math.min(4,Math.floor(Math.log2(n)/10)) : 0;
  return (n/1024**i).toFixed(i ? 2 : 0)+' '+['B','KiB','MiB','GiB','TiB'][i];
}
const hint=(text:string)=>el('p',{className:'field-hint',text});
const heading=(text:string)=>el('h3',{className:'admin-section-heading',text});
function button(text:string, run:()=>void, disabled=false) {
  const b=el('button',{className:'btn btn-secondary btn-sm',attrs:{type:'button'},text});
  b.disabled=disabled;
  b.addEventListener('click',run);
  return b;
}
const row=(...children:HTMLElement[])=>el('div',{className:'ra-actions'},...children);
const card=(label:string,value:string)=>el('div',{className:'admin-stat-card'},
  el('span',{className:'admin-stat-label',text:label}),el('strong',{className:'admin-stat-value',text:value}));

export class MapCachePanel {
  private controller=new AbortController();
  private timer?:number;
  private busy=false;
  private data?:MapCacheReport;
  private status=el('div',{className:'ra-stack'});
  private notice=el('p',{attrs:{role:'status'},className:'field-hint',text:'Checking storage…'});
  private query=el('input',{attrs:{type:'search',placeholder:'Search maps or filenames','aria-label':'Search maps'}});
  private failures=el('input',{attrs:{type:'checkbox'}});
  private table=el('div',{className:'map-cache-list'});
  private cleanup=el('div',{className:'ra-stack'});
  private confirm=el('div',{className:'ra-stack'});
  readonly root=el('div',{className:'ra-dashboard'},
    el('section',{className:'panel ra-stack'},this.status,this.notice),
    el('section',{className:'panel ra-stack'},
      el('div',{className:'ra-heading'},heading('Map archives'),row(this.query,el('label',{},this.failures,' Failed only'))),
      this.table),
    el('section',{className:'panel ra-stack'},heading('Cache cleanup'),
      hint('Preview verified archives that have left the catalogue. Clearing all verified maps requires preloading to be off. Local additions and campaign files stay in place.'),
      this.cleanup,this.confirm));

  constructor(private expire:()=>void) {
    this.query.addEventListener('input',()=>this.renderMaps());
    this.failures.addEventListener('change',()=>this.renderMaps());
    void this.load();
  }
  destroy() { this.controller.abort(); window.clearTimeout(this.timer); }
  private renderMaps() {
    const s=this.data;
    if(!s) return;
    const q=(this.query.value||'').trim().toLowerCase();
    const matches=s.maps.filter(m=>(!this.failures.checked||m.error) && (m.name+' '+m.file).toLowerCase().includes(q));
    this.table.replaceChildren(...matches.map(m=>{
      const action=(label:string,op:'verify'|'download')=>{
        const b=button(label,()=>void this.load({action:op,file:m.file}),s.running);
        b.setAttribute('aria-label',label+' '+m.name);
        return b;
      };
      return el('div',{className:'map-cache-item'},
        el('div',{},el('strong',{text:m.name}),hint(m.file+' · '+size(m.bytes))),
        el('span',{className:'ra-badge '+(m.error?'is-bad':m.state==='verified'?'is-good':''),text:m.error||m.state}),
        row(action('Verify','verify'),action(m.bytes?'Re-download':'Download','download')));
    }));
    if (!matches.length) this.table.append(hint(s.maps.length?'No matching maps.':'Refresh the catalogue to see individual maps.'));
  }
  private async load(command?:MapCacheCommand) {
    if(this.busy || this.controller.signal.aborted) return;
    this.busy=true;
    window.clearTimeout(this.timer);
    if(command) this.confirm.replaceChildren();
    try {
      const s=await adminMapCache(this.controller.signal,command);
      if(this.controller.signal.aborted) return;
      this.data=s;
      const toggle=button(s.enabled?'Stop preloading':'Preload all maps',()=>void this.load({action:s.enabled?'disable':'enable'}));
      const refresh=button('Refresh catalogue',()=>void this.load({action:'refresh'}),s.running);
      const progress=el('progress',{attrs:{max:String(s.total||1),value:String(s.ready+s.failed),'aria-label':'Catalogue checked'}});
      this.status.replaceChildren(
        el('div',{className:'ra-heading'},heading('Shared map cache'),row(refresh,toggle)),
        hint('Automatic preload is '+(s.enabled?'on. New maps download daily while idle. Stopping keeps existing files.':'off. Refresh checks existing files. Allow 26 GiB free to preload all maps.')),
        el('div',{className:'admin-live-stats-grid'},card('Verified',s.ready+' / '+s.total),card('Failed',String(s.failed)),
          card('Map storage',size(s.diskBytes)),card('Free space',size(s.freeBytes))),
        el('div',{className:'ra-heading'},el('strong',{text:s.phase+(s.active?' · '+s.active:'')}),
          s.active && s.received ? hint(size(s.received)+(s.expected?' / '+size(s.expected):'')) :
          hint(s.refreshed?'Catalogue fetched '+new Date(s.refreshed).toLocaleString():'')),progress);
      this.renderMaps();
      const preview=(action:'unused'|'clear')=>void this.load({action});
      this.cleanup.replaceChildren(row(button('Preview unused versions',()=>preview('unused'),s.running),
        button('Preview full cleanup',()=>preview('clear'),s.enabled||s.running)));
      if (s.preview && (command?.action==='clear'||command?.action==='unused')) {
        const {files,token,bytes}=s.preview;
        this.confirm.replaceChildren(heading(files.length+' archives · '+size(bytes)),
          el('div',{className:'map-cache-preview'},...files.map(hint)),
          row(button('Cancel',()=>this.confirm.replaceChildren()),
            button('Delete listed archives',()=>void this.load({action:command.action,confirm:token}),!files.length)));
      }
      this.notice.textContent=s.removed!==undefined ? 'Removed '+s.removed+' archives.' : '';
      this.notice.className='field-hint';
    } catch(e) {
      if(this.controller.signal.aborted) return;
      if(e instanceof ApiError && e.status===401) return this.expire();
      this.notice.className='ra-error';
      this.notice.textContent=e instanceof ApiError?e.message:'Could not load map cache. Retrying shortly.';
      this.confirm.replaceChildren();
    } finally {
      this.busy=false;
      if(!this.controller.signal.aborted) this.timer=window.setTimeout(()=>void this.load(),this.data?.running?3000:30000);
    }
  }
}
