// A browser can delegate only capabilities the account already holds.
// Keep the approved ceiling separate from the administrator's active subset.
export const capabilities = [
  ['rooms.read', 'View lobby availability', 'player', true],
  ['presets.read', 'List lobby presets', 'player', true],
  ['presets.create', 'Create shared lobby presets', 'host', false],
  ['health.read', 'Inspect workers and service health', 'admin', true],
  ['history.read', 'Read resource history and alerts', 'admin', true],
  ['events.read', 'Read deployment events', 'admin', true],
  ['monitor.manage', 'Acknowledge incidents and change monitoring settings', 'admin', false],
  ['automation.request', 'Request service maintenance', 'admin', false],
  ['automation.manage', 'Stop or configure automation', 'admin', false],
  ['automation.approve', 'Review other accounts’ maintenance requests', 'admin', false],
  ['matches.summary', 'Read anonymous match summaries', 'admin', true],
  ['director.read', 'Watch opted-in co-op wave stats', 'admin', false],
  ['director.manage', 'Tune opted-in Tower Defense games', 'admin', false],
  ['maps.manage', 'Preload, repair and remove cached game maps', 'admin', false],
  ['workers.scale', 'Adjust spare workers within the server limit', 'admin', true],
  ['releases.deploy', 'Deploy the verified candidate', 'admin', false],
  ['releases.rollback', 'Roll back and pause automatic updates', 'admin', false],
] as const;
export type Scope = typeof capabilities[number][0];
export function allowedScopes(account: { admin: boolean; can_host: boolean }) {
  return capabilities.filter(([, , role]) => role === 'player' ||
    (role === 'admin' ? account.admin : account.can_host)).map(([scope]) => scope);
}
export interface AgentInfo {
  id: string; name: string; owner: string; created: number; expires: number; lastUsed: number | null;
  approved: Scope[]; scopes: Scope[]; revision: number;
}
export interface AgentEvent {
  at: number; agent: string; actor: string; action: string; result: number; detail: string;
}
