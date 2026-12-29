import type { SlotMode } from './lobby.js';
import type { MutatorArchiveSpec } from './units.js';

/**
 * Matches Phase 1 CResumeController::LoadConfig JSON schema verbatim
 * (engine-patch/RecoilEngine/rts/Net/ResumeController.cpp).
 */
export interface ResumeSlotConfigJson {
  playerNum: number;
  role: SlotMode;
  newName?: string;
  password?: string;
  teamId?: number;
  aiShortName?: string;
  aiVersion?: string;
}

/**
 * Matches Phase 1 CResumeController::LoadConfig aiWorkers[] schema verbatim.
 */
export interface ResumeAIWorkerConfigJson {
  workerIndex: number;
  playerNum: number;
  name: string;
  password: string;
  assignedTeams: number[];
}

/**
 * Matches Phase 1 CResumeController::LoadConfig root JSON schema verbatim.
 */
export interface ResumeConfigJson {
  hostPort?: number;
  keepDemoChat?: boolean;
  handoffCountdownSec?: number;
  slots: ResumeSlotConfigJson[];
  aiWorkers?: ResumeAIWorkerConfigJson[];
}

export interface ManagedMapSpec {
  name: string;
  version: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
}

export interface LaunchPayload {
  managedMap?: ManagedMapSpec;
  engineVersion: string;
  gameType: string;
  mapName: string;
  hostIp: string;
  hostPort: number;
  myPlayerName: string;
  myPasswd: string;
  mutators?: MutatorArchiveSpec[];
}
