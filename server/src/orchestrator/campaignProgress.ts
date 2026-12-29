export interface CampaignProgress {
  stageSeconds: number[];
  completedStages: number;
  failure?: 'commanders' | 'resigned';
}

// Stage timings are client observations, never evidence of a match result.
// Check both incoming snapshots and telemetry read during archive backfill.
export function parseCampaignProgress(
  value: unknown,
  gameFrame: number | undefined,
  stages: number,
): CampaignProgress | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !Number.isSafeInteger(stages) || stages < 1 ||
      gameFrame === undefined || !Number.isInteger(gameFrame) || gameFrame < 0 || gameFrame > 0x7fffffff) {
    return undefined;
  }
  const { stageSeconds, completedStages, failure } = value as Record<string, unknown>;
  if (!Array.isArray(stageSeconds) || typeof completedStages !== 'number' ||
      !Number.isInteger(completedStages) || completedStages < 0 || completedStages > stages) return undefined;

  // One duration per reached stage, including the current stage. A crew may
  // resign during the opening film before the first stage starts.
  const reached = Math.min(stages, completedStages + 1);
  if (stageSeconds.length !== reached && !(completedStages === 0 && stageSeconds.length === 0)) return undefined;
  if (failure !== undefined &&
      (completedStages === stages || (failure !== 'commanders' && failure !== 'resigned'))) return undefined;

  let remaining = Math.floor(gameFrame / 30);
  for (const seconds of stageSeconds) {
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > remaining) return undefined;
    remaining -= seconds;
  }
  return { stageSeconds: [...stageSeconds], completedStages, ...(failure ? { failure } : {}) };
}
