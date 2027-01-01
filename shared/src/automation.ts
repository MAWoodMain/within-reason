export const automationRules = {
  restart: 'Restart an idle worker after 45 seconds without a heartbeat',
  replace: 'Replace a repeatedly failing idle worker with its pinned image',
  scale: 'Scale workers within the configured pool limits',
  backup: 'Retry failed settings backups',
  rollback: 'Restore the previous build after a failed deployment health check',
  services: 'Recover unhealthy frontend, replay and gateway services',
  mcp: 'Allow the bundled MCP adapter',
};
export type Rule = keyof typeof automationRules;
export type Rules = Record<Rule,boolean>;
export type Operation = 'backup'|'lobby'|'deploy'|'rollback';
export const approvalNoteLimit = 500;
export interface Proposal {
  note?: string;
  id:number; action:Operation; actor:string; owner:string; expires:number; revision?:number; sha?:string;
  state:'pending'|'approved'|'denied'|'expired'|'dispatched'; reviewer?:string;
}
export interface Activity { id:number; at:number; action:string; result:string; actor:string }
export interface AutomationState {
  revision:number; stopped:boolean; rules:Rules; proposals:Proposal[]; history:Activity[];
}
