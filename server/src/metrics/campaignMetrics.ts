import type { DatabaseSync } from 'node:sqlite';
import { CAMPAIGNS, campaignForMode, type CampaignMetrics, type MatchTelemetrySnapshot } from '@within-reason/shared';
import { parseCampaignProgress } from '../orchestrator/campaignProgress.js';
import type { Query } from './queries.js';

function counter(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0x7fffffff;
}

// Never attribute an opponent, spectator or absent player's units to the crew.
// An incomplete team snapshot is missing data rather than a smaller army.
function crewTotals(db: DatabaseSync, id: string, rows: unknown) {
  if (!Array.isArray(rows) || rows.length > 256) return;
  const teams = new Set(db.prepare(`SELECT team_id FROM match_participants WHERE match_id=?
    AND is_ai=0 AND is_spectator=0 AND actually_joined IS NOT 0`).all(id).map(p => p.team_id));
  if (!teams.size) return;
  const seen = new Set<number>();
  let builds = 0, losses = 0;
  for (const row of rows) {
    if (!counter(row?.team) || seen.has(row.team) || !counter(row.finished) || !counter(row.lost)) return;
    seen.add(row.team);
    if (teams.delete(row.team)) {
      builds += row.finished;
      losses += row.lost;
    }
  }
  if (!teams.size) return { builds, losses };
}

// Called in the same transaction as match completion. A later finalization
// can add missing counters without destroying the first copy of a report.
export function saveCampaignSnapshot(db: DatabaseSync, id: string, mode: string, t?: MatchTelemetrySnapshot | null) {
  const campaign = campaignForMode(mode);
  if (!campaign) return;
  const extra = t?.gameMode === mode ? t.extra : undefined;
  const stages = parseCampaignProgress(extra?.campaign, t?.gameFrame, campaign.stagesPerMission);
  const totals = crewTotals(db, id, extra?.units);
  db.prepare(`UPDATE campaign_runs SET needs_snapshot=0,
    stage_seconds=coalesce(?,stage_seconds), completed_stages=coalesce(?,completed_stages),
    failure=CASE WHEN ? IS NULL THEN failure ELSE ? END,
    builds=coalesce(?,builds), losses=coalesce(?,losses) WHERE match_id=?`)
    .run(stages ? JSON.stringify(stages.stageSeconds) : null, stages?.completedStages ?? null,
      stages?.completedStages ?? null, stages?.failure ?? null,
      totals?.builds ?? null, totals?.losses ?? null, id);
}

function median(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

interface CampaignRun {
  mission: string;
  players: number;
  result: string | null;
  duration: number;
  stage_seconds: string | null;
  completed_stages: number | null;
  failure: string | null;
  builds: number | null;
  losses: number | null;
}

export function campaignMetrics(db: DatabaseSync, since: string, q: Query): CampaignMetrics[] {
  const results: CampaignMetrics[] = [];
  for (const campaign of CAMPAIGNS) {
    if ((q.mode && q.mode !== campaign.mode) || (q.campaignId && q.campaignId !== campaign.id)) continue;
    const stmt = db.prepare(`SELECT mission,human_player_count players,duration_sec duration,
      CASE WHEN outcome_status='completed' THEN outcome_result END result,
      stage_seconds,completed_stages,failure,builds,losses
      FROM campaign_runs JOIN counted_matches USING(match_id)
      WHERE mode=? AND campaign_id=? AND started_at>=? AND human_player_count BETWEEN ? AND ?
      AND (? IS NULL OR mode_pack_version=?) AND (? IS NULL OR mission=?)
      ORDER BY mission,players`);
    const rows = stmt.iterate(campaign.mode, campaign.id, since,
      Number(q.minHumans ?? 1), Number(q.maxHumans ?? 255),
      q.packVersion ?? null, q.packVersion ?? null, q.mission ?? null, q.mission ?? null);

    // Stream runs in crew/mission groups. Retain only the current group's
    // numbers for exact medians, never participants, match IDs or raw options.
    const groups: CampaignMetrics[] = [];
    let group: CampaignMetrics | undefined;
    let durations: number[] = [], timings: number[][] = [];
    function finish() {
      if (!group) return;
      const decided = group.victories + group.defeats;
      group.winRate = decided ? group.victories / decided : null;
      group.medianDurationSec = median(durations);
      group.stages.forEach((stage, i) => { stage.medianSeconds = median(timings[i]); });
      groups.push(group);
    }
    for (const record of rows) {
      const row = record as unknown as CampaignRun;
      if (!group || group.mission !== row.mission || group.players !== row.players) {
        finish();
        durations = [];
        timings = Array.from({ length: campaign.stagesPerMission }, () => []);
        group = {
          campaignId: campaign.id, mode: campaign.mode, mission: row.mission, players: row.players,
          plays: 0, victories: 0, defeats: 0, unfinished: 0, commandersLost: 0, resigned: 0,
          winRate: null, medianDurationSec: null, builds: 0, losses: 0, unitSamples: 0, stageSamples: 0,
          stages: timings.map((_, i) => ({ stage: i + 1, reached: 0, completed: 0, medianSeconds: null })),
        };
      }
      group.plays++;
      const victory = row.result === 'victory';
      const defeat = row.result === 'defeat';
      if (victory) group.victories++;
      else if (defeat) {
        group.defeats++;
        if (row.failure === 'commanders') group.commandersLost++;
        if (row.failure === 'resigned') group.resigned++;
      } else group.unfinished++;
      if (victory || defeat) durations.push(row.duration);
      if (row.builds !== null && row.losses !== null) {
        group.unitSamples++;
        group.builds += row.builds;
        group.losses += row.losses;
      }
      if (row.stage_seconds === null || row.completed_stages === null) continue;
      // Do not accept a client claim of clearing the last stage that conflicts
      // with the recorded outcome, or infer timings for a missing final packet.
      if (victory !== (row.completed_stages === group.stages.length)) continue;
      const seconds: number[] = JSON.parse(row.stage_seconds);
      group.stageSamples++;
      for (const [i, time] of seconds.entries()) {
        const stage = group.stages[i];
        if (!stage) continue;
        stage.reached++;
        if (i < row.completed_stages) {
          stage.completed++;
          timings[i].push(time);
        }
      }
    }
    finish();
    // Mission ids are stable identifiers. The campaign defines story order.
    groups.sort((a, b) => campaign.missions.indexOf(a.mission) - campaign.missions.indexOf(b.mission));
    results.push(...groups);
  }
  return results;
}
