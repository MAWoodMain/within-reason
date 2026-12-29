import type { ApplyPresetMessage, UpdateCustomConfig } from '@within-reason/shared';

export type ModOptionsConfigUpdatePayload = Pick<UpdateCustomConfig, 'enabledCustomUnits' | 'tierStart' | 'mutatorIds'>;
export type PresetRequest = Omit<ApplyPresetMessage, 'type' | 'requestId'>;
export type ScheduleOptionUpdate = (key: string, value: string | null, delayMs: number) => void;

export interface ModOptionsPanelProps {
  onSetModOptions: (params: {
    updates: Record<string, string | null>;
    replaceAll?: boolean;
    presetName?: string | null;
  }) => void;
  onUpdateCustomConfig?: (patch: ModOptionsConfigUpdatePayload) => void;
  onApplyPreset?: (request: PresetRequest) => Promise<void>;
}
