// Fixed cadence. Each policy value is the number of UTC buckets to retain.
export const backupDefaults = { quarters: 96, hours: 168, days: 30, weeks: 12, months: 12 };
export const backupLimits = { quarters: 192, hours: 336, days: 90, weeks: 52, months: 36 };
export type Retention = typeof backupDefaults;
export const tiers = Object.keys(backupDefaults) as (keyof Retention)[];
export function validRetention(value: unknown): value is Retention {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== tiers.length) return false;
  const policy = value as Retention;
  return tiers.every(k => Number.isInteger(policy[k]) && policy[k] >= 1 && policy[k] <= backupLimits[k]);
}
export type BackupCommand =
  | { action: 'create' }
  | { action: 'policy'; policy: Retention }
  | { action: 'verify' | 'test' | 'restore'; id: number };
export interface RecoveryPoint {
  id: number;
  bytes: number;
  build: string;
  manual: boolean;
}
export interface BackupStatus {
  heartbeat: number;
  policy: Retention;
  points: RecoveryPoint[];
  coverage: string[];
  usedBytes: number;
  freeBytes: number;
  running?: string;
  verified?: number;
  tested?: number;
  testAt?: number;
  staged?: number;
  stagedUntil?: number;
  damaged?: number[];
  failure?: string;
  last?: { at: number; action: string; actor: string; id?: number; success: boolean };
  revision: number;
  writable?: boolean;
  pending?: boolean;
  alert?: string;
}
export function validBackupCommand(body: BackupCommand, status: BackupStatus) {
  if (!body || typeof body !== 'object') return false;
  switch (body.action) {
    case 'create': return true;
    case 'policy': return validRetention(body.policy);
    case 'verify': case 'test': case 'restore':
      return Number.isSafeInteger(body.id) && status.points.some(p => p.id === body.id);
    default: return false;
  }
}
