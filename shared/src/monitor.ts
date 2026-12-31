export const logKinds = ['disk full','out of memory','database busy','connection failed','timeout',
  'worker control delayed','controller waiting','error','warning','log sample unavailable'] as const;
export interface ServiceReading {
  role: string; state: string; build?: string; started?: number; restarts?: number;
  cpu?: number; memory?: number; counts: Partial<Record<typeof logKinds[number], number>>;
}
export interface MonitorSample {
  at: number; cpu: number | null; disk: number; memory: number; rx: number | null; tx: number | null;
  lobby: boolean; frontend: boolean; collector: boolean; rows: ServiceReading[];
  release?: string; target?: string; failed?: boolean;
  app?: { at: number; revision: number; waiting: number; slots: { busy: boolean; online: boolean; fenced: boolean }[];
    backup: number | null; verified: boolean; hours: number; alerts: number; heartbeat: number };
}
export interface MonitorEvent {
  id: number; at: number; service: string; level: string; message: string; count: number;
}
export interface Incident {
  id: number; service: string; reason: string; opened: number; closed: number | null; acknowledged: number | null;
}
export const monitorLimits = { cpu: [1,100], disk: [1,100], memory: [1,100], delay: [0,300], days: [1,30] } as const;
export type MonitorPolicy = Record<keyof typeof monitorLimits, number>;
export interface MonitorStatus {
  latest: MonitorSample | null; samples: Pick<MonitorSample,'at'|'memory'|'cpu'|'rx'|'tx'|'disk'>[];
  policy: MonitorPolicy; revision: number; open: number; writable: boolean;
}
