import type { DirectorAction, DirectorGame, DirectorRequest } from '@within-reason/shared';
import { el } from '../../dom.js';
import { buildStatCard } from './summary.js';

const labels: Record<DirectorAction,string> = {
  pause:'Pause tuning', resume:'Resume tuning', manual:'Switch to manual', adaptive:'Switch to adaptive',
  voteeasy:'Vote too easy', votetough:'Vote too tough',
  easier:'−5%', harder:'+5%', ease10:'−10%', raise10:'+10%',
};
const hint=(text:string)=>el('span',{className:'field-hint',text});
const row=(...children:HTMLElement[])=>el('div',{className:'ops-row'},...children);

export class DirectorPanel {
  readonly root=el('div',{className:'ra-stack diag'});
  private status=el('span',{attrs:{role:'status'}});
  private body=el('div',{className:'ra-stack'});
  private abort=new AbortController();
  private timer=window.setInterval(()=>void this.load(),5000);
  private pending=false;
  private sent?:DirectorRequest;

  constructor(){
    this.root.append(hint('Client reports refresh every 5 seconds. Changes affect future enemy health only. The next wave stays as previewed.'),this.status,this.body);
    void this.load();
  }
  destroy(){ window.clearInterval(this.timer); this.abort.abort(); }

  private async load(change?:DirectorRequest){
    if(this.pending)return;
    this.pending=true;
    try {
      const options={signal:this.abort.signal,cache:'no-store' as const};
      if(change){
        const sent=await fetch('/api/admin/director',{...options,method:'POST',
          headers:{'Content-Type':'application/json'},body:JSON.stringify(change)});
        if(!sent.ok)throw Error(sent.status===409?'Game changed. Check the latest report.':'Could not send request.');
        this.sent=change;
      }
      const response=await fetch('/api/admin/director',options);
      if(!response.ok)throw Error('Live director unavailable. Check admin access.');
      const {games}:{games:DirectorGame[]}=await response.json();
      const sent=this.sent;
      const latest=games.find(g=>g.attempt===sent?.attempt);
      this.status.textContent=sent && latest ? latest.revision>sent.revision ?
        'Game reported revision '+latest.revision+' · '+latest.reason :
        'Sent '+labels[sent.action]+' · waiting for a new revision' : '';
      if(!latest || latest.revision>(sent?.revision??0)) this.sent=undefined;
      this.body.replaceChildren(...games.map(game=>this.card(game)));
      if(!games.length)this.body.append(el('section',{className:'panel ra-stack'},
        el('strong',{text:'No games reporting'}),hint('In a co-op Tower Defense lobby, choose Live director → Observe only, Manual tuning or Adaptive tuning before starting.')));
    } catch(error){
      this.status.textContent=(error as Error).message;
      this.body.replaceChildren();
    } finally { this.pending=false; }
  }

  private card(game:DirectorGame){
    const {attempt,wave,revision}=game;
    const seconds=Math.max(0,Math.floor((Date.now()-game.at)/1000));
    const mode=game.stopped?'Stopped by player':game.paused?'Paused':game.automatic?'Adaptive':game.mode==='observe'?'Observe only':'Manual';
    const card=el('section',{className:'panel ra-stack'},
      row(el('h3',{className:'panel-title',text:'Co-op TD · '+attempt.slice(0,8)}),el('strong',{text:mode}),
        hint((seconds>15?'Stale · ':'')+seconds+'s ago · revision '+revision)),
      row(buildStatCard(game.state==='PREP'?'Waves cleared':'Wave',String(wave)),
        buildStatCard('Lives',game.lives+' / '+game.maxLives),buildStatCard('Enemies left',String(game.creeps)),
        buildStatCard('HP from wave '+Math.max(1,game.effective),game.percent+'%')));
    const pressure=game.pressure;
    if(pressure?.expected){
      card.append(el('strong',{text:'Wave '+wave+' pressure'}),
        row(buildStatCard('Time / expected',pressure.seconds+'s / '+pressure.expected+'s'),
          buildStatCard('Furthest along route',pressure.furthest+'%'),
          buildStatCard('Peak DPS / needed',pressure.peakDps+' / '+pressure.requiredDps),
          buildStatCard('Opening metal',String(pressure.startingMetal))),
        hint('Votes · '+pressure.easy+' too easy · '+pressure.tough+' too tough'+
          (pressure.operatorVoted?' · Operator vote recorded':' · Admins and agents share one vote per wave')));
    }
    if(game.available.length){
      card.append(hint('Target HP stays between 70% and 130%. Wait two waves or 120 game seconds between adjustments.'),
        row(...game.available.map(action=>{
          const button=el('button',{className:'btn btn-secondary btn-sm',text:labels[action],attrs:{type:'button'}});
          button.onclick=()=>void this.load({attempt,wave,revision,action});
          return button;
        })));
    }
    const recent=game.history.filter((s,i,a)=>i===0 || s.revision!==a[i-1].revision || s.wave!==a[i-1].wave);
    card.append(el('strong',{text:'Recent reports'}),...recent.slice(-5).reverse().map(s=>
      row(hint(new Date(s.at).toLocaleTimeString()),el('span',{text:'Wave '+s.wave+' · '+s.lives+' lives'}),
        hint('Target '+s.percent+'% · '+s.reason+(s.pressure?.expected?' · '+s.pressure.seconds+'s · '+s.pressure.furthest+'% along route':'')))));
    return card;
  }
}
