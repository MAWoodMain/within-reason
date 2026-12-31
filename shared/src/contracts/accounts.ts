import type { CustomGameMode } from '../gameModes.js';
import type { GlasswakeSummary } from './archive.js';

/** Private account data. Never include in room state, player stats or launch scripts. */
export interface PlayerAccount {
  /** Number of completed missions from the start of each story, keyed by campaign ID. */
  campaignProgress?: Record<string, number>;
  id: string;
  /** Self-reported only. Never use as proof of BAR identity. */
  barUsername?: string;
  email: string;
  name: string;
  can_host: boolean;
  admin: boolean;
}

export interface PrivacyVersion {
  adultsOnly?: boolean;
  version: number;
  digest: string;
  summary: string;
  material: boolean;
  publishedAt: number;
  effectiveAt: number;
}

export interface PrivacyDocument extends PrivacyVersion {
  markdown: string;
}

export interface PrivacyStatus {
  adultConfirmed?: boolean;
  current: PrivacyVersion | null;
  upcoming: PrivacyVersion | null;
  required: boolean;
  accountId?: string;
}

export interface HistoryMatch {
  source?: "bar" | "wr";
  pool?: BarPool | null;
  id: string;
  started: string;
  seconds: number;
  mode: CustomGameMode | 'resume';
  game: CustomGameMode;
  map: string;
  status: string;
  result: string;
  humans: number;
  bots: number;
  difficulty: string | null;
  wave: number | null;
  lives: number | null;
  blue: number | null;
  red: number | null;
}

export interface MatchHistory {
  bar?: BarProfile;
  favourite?: string;
  trend?: { wins: number; games: number }[];
  total: number;
  played: number;
  wins: number;
  losses: number;
  seconds: number;
  matches: HistoryMatch[];
  pageSize: number;
}

export interface HistoryPlayer {
  name: string;
  mine: number;
  ai: number;
  spectator: number;
  team: number | null;
  side: number | null;
  faction: string | null;
  result: string;
  defeated: string | null;
  left: string | null;
  lane: string | null;
  champion: string | null;
  level: number | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  gold: number | null;
}

export interface MatchSummary extends HistoryMatch {
  armsRaceEra?: number;
  glasswake?: GlasswakeSummary;
  players: HistoryPlayer[];
  waves: { wave: number; lives: number | null; enemies: number | null }[];
  towers: {
    type: string;
    built: number;
    kills: number;
    damage: number;
    damagePerTowerWave: number | null;
    damagePerMetalWave: number | null;
  }[];
  lanes: { lane: number; kills: number; leaks: number; place: number }[];
  units: { team: number; finished: number; lost: number; kills: number }[];
  customUnits: number | null;
}

export interface HistoryReviewRow {
  participant: number;
  slot: number;
  match: string;
  name: string;
  map: string;
  mode: string;
  started: string;
  seconds: number;
  spectator: number;
  imported: number;
}

export type BarPool = 'Duel' | 'Small Team' | 'Large Team' | 'FFA';
export interface BarRating {
  value: number;
  origin: 'leaderboard' | 'replay';
  date: string;
}
export interface BarProfile {
  name: string;
  playerId?: number;
  ratings: Partial<Record<BarPool, BarRating>>;
  synced?: number;
  issue?: 'missing' | 'offline' | 'partial';
  truncated?: boolean;
}
