import type { FactionChoice, MobaLaneRole } from '../gameModes.js';
import type { LobbyPresetBot } from './catalog.js';
import type {
  AiKind, LobbyChatMessage, MatchStatus, MatchTelemetry, RoomState,
  StartPosType, TierStartBranch, TierStartConfig,
} from './lobby.js';
import type { CustomAllyTeamConfig, StartBoxRect } from './maps.js';

export interface UpdateCustomConfig {
  title?: string;
  mapName?: string;
  mapFileName?: string;
  gameType?: string;
  startPosType?: StartPosType;
  isFfa?: boolean;
  startBoxPresetIndex?: number | null;
  startBoxesSetEncoded?: string | null;
  allyTeams?: CustomAllyTeamConfig[];
  mapOptions?: Record<string, string>;
  presetName?: string | null;
  mutatorIds?: string[];
  enabledCustomUnits?: string[];
  tierStart?: TierStartConfig | null;
}

/** The server applies the complete preset before acknowledging this request. */
export interface ApplyPresetMessage {
  type: 'apply_preset';
  requestId: string;
  presetName: string;
  updates: Record<string, string>;
  config?: UpdateCustomConfig;
  bots?: LobbyPresetBot[];
}

export type ClientWsMessage =
  | { type: 'lobby_activity' }
  | { type: 'set_timestamp'; targetFrame: number }
  | { type: 'claim_slot'; playerNum: number }
  | { type: 'claim_spectator' }
  | { type: 'unclaim_slot'; playerNum?: number }
  | {
      type: 'set_slot_mode';
      playerNum: number;
      mode: 'ai' | 'unclaimed';
      aiShortName?: string;
      aiVersion?: string;
      aiOptions?: Record<string, string>;
    }
  | {
      type: 'set_all_unclaimed_mode';
      mode: 'ai' | 'unclaimed';
      aiShortName?: string;
      aiVersion?: string;
    }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_match' }
  | { type: 'force_start' }
  | { type: 'stop_match' }
  | ({ type: 'update_custom_config' } & UpdateCustomConfig)
  | ApplyPresetMessage
  | {
      type: 'set_mod_options';
      updates: Record<string, string | null>;
      replaceAll?: boolean;
      presetName?: string | null;
    }
  | {
      type: 'add_ai_slot';
      allyTeamId: number;
      aiShortName: string;
      aiVersion?: string;
      aiKind?: AiKind;
      aiOptions?: Record<string, string>;
      faction?: FactionChoice;
      handicap?: number;
      lane?: MobaLaneRole;
      startBranch?: TierStartBranch;
    }
  | { type: 'remove_slot'; playerNum: number }
  | {
      type: 'set_ally_team_count';
      count: number;
      startBoxes?: StartBoxRect[];
      startBoxPresetIndex?: number | null;
      startBoxesSetEncoded?: string | null;
    }
  | { type: 'move_to_team'; allyTeamId: number; playerNum?: number }
  | {
      type: 'update_slot_settings';
      playerNum?: number;
      faction?: FactionChoice;
      rgbColor?: [number, number, number];
      handicap?: number;
      aiShortName?: string;
      aiVersion?: string;
      aiKind?: AiKind;
      aiOptions?: Record<string, string>;
      lane?: MobaLaneRole | null;
      startBranch?: TierStartBranch | null;
    }
  | { type: 'balance_teams'; skill?: boolean }
  | { type: 'send_chat'; text: string }
  | { type: 'kick_member'; memberId: string }
  | { type: 'grant_edit_access'; targetMemberId: string }
  | { type: 'revoke_edit_access'; targetMemberId: string }
  | { type: 'leave_room' }
  | { type: 'close_room' };

/** IDs are scoped to one connection. Acknowledgement means accepted, not persisted. */
export type LobbyAction = { type: 'lobby_action'; id: number; command: ClientWsMessage };

export type ServerWsMessage =
  | { type: 'action_applied'; id: number }
  | { type: 'room_patch'; revision: number; changes: Partial<RoomState>; removed: (keyof RoomState)[] }
  | { type: 'afk_warning'; remainingMs: number | null }
  | { type: 'room_state'; state: RoomState; revision?: number }
  | { type: 'chat_message'; message: LobbyChatMessage }
  | {
      type: 'match_status';
      status: MatchStatus;
      detail?: string;
      currentFrame?: number;
      targetFrame?: number;
      telemetry?: MatchTelemetry;
    }
  | {
      type: 'launcher_handshake';
      launcherVersion: string | null;
      minRecommendedVersion: string;
      outdated: boolean;
      /** The native launch was rejected with HTTP 426. Other warnings are advisory. */
      blockedMap?: string;
    }
  | { type: 'preset_applied'; requestId: string }
  | { type: 'error'; code: string; message: string; requestId?: string; actionId?: number };
