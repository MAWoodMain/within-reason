import type {
  CustomAllyTeamConfig, CustomLobbyConfig, MobaLaneRole, SlotAssignment, StartPosType,
} from '@within-reason/shared';
import type { CustomConfigPatch, CustomLaunchPlan } from '../roomModel.js';

export type Options = Record<string, string>;
export type ModePhase = 'create' | 'edit' | 'launch';

interface LaunchRoster {
  lobby: CustomLobbyConfig;
  slots: SlotAssignment[];
  humans: SlotAssignment[];
  bots: SlotAssignment[];
  disconnected: boolean;
}

// Mutate the draft script only. No mode may alter the room during script generation.
interface LaunchContext {
  script: CustomLaunchPlan['customScriptInput'];
  allocateWorker: () => number;
  firstWorker?: number;
  defenderColor: [number, number, number];
  lanes: Array<{ teamId: number; lane: MobaLaneRole }>;
}

interface SeatLimit {
  limit: number;
  full: string;
}

export interface RoomRules {
  title?: (options: Options) => string;
  defaults?: Readonly<Options>;
  defaultMap?: string;
  initialMap?: (requested: unknown, options: Options) => string;
  normalize?: (options: Options, explicit: Record<string, string | null>, phase: ModePhase) => Options;
  validate?: (config: CustomConfigPatch, options: Options, phase: ModePhase) => void;
  fixedTeams?: (options: Options) => CustomAllyTeamConfig[];
  fixedMap?: (options: Options) => { name: string; fileName: string };
  startPosType?: StartPosType;
  teamCountLock?: string;
  standardLayout?: boolean;
  seats?: SeatLimit;
  teamSeats?: (lobby: CustomLobbyConfig) => SeatLimit | undefined;
  defaultFaction?: SlotAssignment['faction'];
  hostColor?: readonly [number, number, number];
  startBoxPresetIndex?: number;
  preservePlayerNumbers?: (lobby: CustomLobbyConfig) => boolean;
  validateRoster?: (roster: LaunchRoster) => void;
  // Remove this mode's reserved keys from every other mode's script.
  reservedOptions?: RegExp;
  launch?: (context: LaunchContext) => void;
}
