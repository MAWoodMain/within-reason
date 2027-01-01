// Private worker protocol and administrator views. Times are Unix milliseconds.
export interface ReplaySettings {
  enabled: boolean;
  minRating: number;
  intervalMinutes: number;
  dailyLimit: number;
}
export interface ReplayCandidate {
  id: string;
  playerKey: string;
  map: string;
  build: string;
  duration: number;
  rating: number;
  uncertainty: number;
}
export interface ReplayDiscovery {
  candidates: ReplayCandidate[];
  quarantine: Record<string, number>;
  reviews: { map: string; build: string; count: number }[];
}
export interface ReplayJob {
  id: string;
  kind: 'discover' | 'observe';
  lease: string;
  minRating: number;
}
export interface ReplayQueueStatus {
  settings: ReplaySettings;
  lastSeen: number | null;
  lastScan: number | null;
  nextScan: number | null;
  storageBytes: number | null;
  active: {kind: ReplayJob['kind']; map: string | null; started: number} | null;
  queued: number;
  retrying: number;
  importedToday: number;
  imported24h: number;
  failed24h: number;
  quarantine: ReplayDiscovery['quarantine'];
  reviews: ReplayDiscovery['reviews'];
  upcoming: {map: string; rating: number; uncertainty: number}[];
  recent: {time: number; kind: string; map: string | null; reason: string}[];
}
export interface ReplayServiceStatus extends ReplayQueueStatus {
  now: number;
  blocked: 'unconfigured' | 'disabled' | 'live' | 'cooldown' | 'maintenance' | 'capacity' | null;
  mapCache?: {enabled:boolean; total:number; ready:number; failed:number; bytes:number; phase:string};
  library: {
    games: number;
    bytes: number;
    maps: {map: string; games: number}[];
    ratings: {label: string; games: number}[];
  };
}

export interface MapCacheReport {
  enabled: boolean;
  phase: string;
  running: boolean;
  total: number;
  ready: number;
  failed: number;
  bytes: number;
  diskBytes: number;
  freeBytes: number;
  active?: string;
  received: number;
  expected: number;
  refreshed?: number;
  maps: {name:string; file:string; state:string; bytes:number; error?:string}[];
  preview?: {token:string; files:string[]; bytes:number};
  removed?: number;
}
export type MapCacheCommand =
  | {action:'enable'|'disable'|'refresh'}
  | {action:'verify'|'download'; file:string}
  | {action:'unused'|'clear'; confirm?:string};
