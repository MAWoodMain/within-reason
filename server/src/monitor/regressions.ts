import type { Comparison,FeedbackPolicy } from '@within-reason/shared';

export interface Reading {
  at:number; build:string; cpu:number|null; memory:number; busy:number; running:number; failed:number;
}
export const metrics=['cpu','memory','failures'] as const;
const windowMs=300000;

// Newest first. Prefer withholding a comparison to mixing different pool sizes
// or comparing a rollout spike to ordinary traffic.
export function compareReadings(rows:Reading[],now:number):{comparison:Comparison|null;reason:string} {
  const unavailable=(reason:string)=>({comparison:null,reason});
  const current=rows[0];
  if(!current || now-current.at>45000 || current.at>now)return unavailable('Waiting for a fresh, stable reading.');
  const index=rows.findIndex(r=>r.build!==current.build);
  if(index<0)return unavailable('No earlier stable build in the comparison period.');
  const previous=rows[index].build;
  const sameLoad=(r:Reading)=>r.busy===current.busy && r.running===current.running && r.cpu!=null;
  const recent=rows.slice(0,index);
  if(current.at-recent.at(-1)!.at<2*windowMs+120000)return unavailable('Waiting for two five-minute windows after warm-up.');
  const earlier=rows.slice(index);
  const boundary=earlier.findIndex(r=>r.build!==previous);
  const prior=earlier.slice(0,boundary<0?undefined:boundary);
  const groups=[
    prior.filter(r=>r.at>=prior.at(-1)!.at+120000 && sameLoad(r)).slice(0,60),
    recent.filter(r=>current.at-r.at>=windowMs && current.at-r.at<2*windowMs && sameLoad(r)),
    recent.filter(r=>current.at-r.at<windowMs && sameLoad(r)),
  ];
  if(groups[0].length<30 || groups.slice(1).some(g=>g.length<20 || g[0].at-g.at(-1)!.at<210000))
    return unavailable('Insufficient readings with matching occupied and running worker counts.');
  const avg=(metric:typeof metrics[number])=>groups.map(group=>Math.round(10*group.reduce((n,row)=>
    n+(metric==='failures'?row.failed*100:Number(row[metric])),0)/group.length)/10);
  return {comparison:{at:current.at,current:current.build,previous,busy:current.busy,running:current.running,
    counts:groups.map(g=>g.length),metrics:{cpu:avg('cpu'),memory:avg('memory'),failures:avg('failures')}},reason:''};
}
export function signals(c:Comparison,policy:FeedbackPolicy) {
  return metrics.filter(k=>c.metrics[k].slice(1).every(n=>n>=c.metrics[k][0]+policy[k]));
}
