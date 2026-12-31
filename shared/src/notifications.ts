export const noticeDefaults = {
  incidents:true, recovery:true, failures:true, approvals:true, releases:false,
  escalateMinutes:15, schedule:'daily' as 'daily'|'weekly'|'off', hour:8,
};
export type NoticePolicy=typeof noticeDefaults;
export type Subscription='off'|'alerts'|'reports'|'all';
export type NoticeKind='feedback'|'opened'|'escalated'|'recovered'|'failure'|'approval'|'release'|'gap'|'report'|'test'|'settings';
export interface Notice {
  id:number; sourceKey:string; at:number; kind:NoticeKind; title:string; body:string;
  incident:number|null; build:string|null; delivery:string|null; attempts:number|null;
}
export interface NoticeView {
  revision:number; policy:NoticePolicy; subscription:Subscription; writable:boolean;
  mailer:boolean; queued:number; failed:number; subscribers:number; items:Notice[];
  cursor:number; gap:boolean; more:boolean;
}
