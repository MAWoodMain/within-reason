// Private operator-side projection. Only review is eligible for export after
// inspection. privateNotes may contain personal data and is for local display.
import { LAST_TOLL_MAPS } from '../../shared/src/lastTollMaps.js';
import { tacticalReplay } from '../../server/src/archive/tacticalReplay.js';
import { parseCampaignProgress } from '../../server/src/orchestrator/campaignProgress.js';

interface Input {
  meta: unknown;
  telemetry?: unknown;
  reports?: unknown[];
  interviews?: unknown[];
  replay?: string;
}

const tags = ['Mission objectives', 'Story and dialogue', 'Cutscenes', 'Enemy tactics', 'Co-op balance'];
const categories = ['bug', 'balance', 'ui', 'pathing', 'crash', 'lag', 'note'];
const difficulties = ['too_easy', 'just_right', 'too_hard'];
const maxSeconds = 86400;
const maxCount = 10_000_000;
const maxReplay = 16 * 1024 * 1024;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function counter(n: unknown, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
}

function seconds(value: unknown) {
  return typeof value === 'number' && value >= 0 && value <= maxSeconds ? Math.floor(value) : null;
}

// Telemetry contains the enemy team as well. If a team is missing, do not
// present a subset of the co-op crew's forces as its total.
function crew(players: unknown, units: unknown) {
  const missing = {crewSize: null, crewBuilt: null, crewLost: null};
  if (!Array.isArray(players) || players.length > 256) return missing;
  const humans = players.map(record).filter(p => p.isSpectator === false &&
    (p.isAi === false || p.isAi === undefined) && p.allyTeamId === 0);
  if (humans.length < 1 || humans.length > 2) return missing;
  const crewSize = humans.length;
  const roster = {...missing, crewSize};
  const teams = new Set(humans.map(p => p.teamId));
  if (teams.size !== crewSize || !Array.isArray(units) || units.length !== crewSize + 1) return roster;
  const seen = new Set<number>();
  let crewBuilt = 0;
  let crewLost = 0;
  for (const unit of units) {
    const {team, finished, lost} = record(unit);
    if (!counter(team, crewSize) || seen.has(team)) return roster;
    seen.add(team);
    if (!teams.delete(team)) continue;
    if (!counter(finished, maxCount) || !counter(lost, maxCount)) return roster;
    crewBuilt += finished;
    crewLost += lost;
  }
  return teams.size || crewBuilt > maxCount || crewLost > maxCount
    ? roster : {crewSize, crewBuilt, crewLost};
}

async function replayForMission(text: unknown, mission: number) {
  if (typeof text !== 'string' || !text || text.length > 4 * Math.ceil(maxReplay / 3)) return null;
  const bytes = Buffer.from(text, 'base64');
  if (bytes.length > maxReplay || bytes.toString('base64') !== text) return null;
  try {
    const replay = await tacticalReplay(bytes, LAST_TOLL_MAPS[mission - 1].name);
    if (replay.durationSeconds > maxSeconds || replay.departures.length > 256 ||
        replay.activity.length > maxSeconds / 15 ||
        replay.orders.some(order => !counter(order[0], maxSeconds)) ||
        replay.departures.some(event => !counter(event[0], maxSeconds))) return null;
    return replay;
  } catch {
    // A bad recording should not make the accompanying interviews unusable.
    return null;
  }
}

function playerKey(row: Record<string, unknown>) {
  return typeof row.playerName === 'string' ? row.playerName.trim().toLowerCase() : '';
}

function feedback(meta: Record<string, unknown>, input: Input) {
  const privateNotes: string[] = [];
  function note(label: string, value: unknown) {
    if (typeof value !== 'string' || !value.trim() || privateNotes.length >= 256) return;
    privateNotes.push(label + ' — ' + value.trim().slice(0, 2000));
  }

  // Do not revive expired feedback from old bundle downloads. Masked matches
  // must not provide text, ratings or associated report data.
  const start = typeof meta.startedAt === 'string' ? Date.parse(meta.startedAt) : NaN;
  const age = Date.now() - start;
  function rows(list: unknown) {
    if (meta.identitiesMasked || !(age >= 0 && age < 90 * 86400000) || !Array.isArray(list)) return [];
    return list.slice(-4096).map(record).filter(row => row.matchId === undefined || row.matchId === meta.matchId);
  }
  const sources = rows(input.reports).slice(0, 100);
  const reports = sources.map((row, i) => {
    const category = categories.find(c => c === row.category) ?? 'other';
    const second = seconds(row.approxGameSec) ??
      (counter(row.gameFrame, 30 * maxSeconds) ? Math.floor(row.gameFrame / 30) : null);
    const label = 'Report ' + (i + 1) + (second === null ? '' : ' at ' + second + 's');
    note(label, row.note);
    note(label + ' follow-up', row.postGameNote);
    return {category, second};
  });

  // The archive is an append-only revision history. Evaluate the last
  // submission per player, without including their identity in the review.
  const latest = new Map<string | number, Record<string, unknown>>();
  rows(input.interviews).forEach((row, i) => latest.set(playerKey(row) || i, row));
  const interviews = [...latest.values()].slice(0, 32).map((row, i) => {
    const label = 'Interview ' + (i + 1);
    note(label, row.freeText);
    const annotations = record(row.reportAnnotations);
    for (const [j, report] of sources.entries()) {
      if (typeof report.reportId !== 'string' || !Object.hasOwn(annotations, report.reportId) ||
          playerKey(row) !== playerKey(report) || annotations[report.reportId] === report.postGameNote) continue;
      note(label + ' on report ' + (j + 1), annotations[report.reportId]);
    }
    const picked = Array.isArray(row.tags) ? row.tags : [];
    return {
      funRating: counter(row.funRating, 5) && row.funRating > 0 ? row.funRating : null,
      difficulty: difficulties.find(d => d === row.difficulty) ?? null,
      tags: tags.filter(t => picked.includes(t)),
    };
  });
  return {reports, interviews, privateNotes};
}

export async function extract(input: Input) {
  const meta = record(input.meta);
  const option = record(meta.modOptions).lt_mission;
  const outcome = record(meta.outcome);
  if (meta.gameMode !== 'lasttoll' || typeof option !== 'string' || !/^[1-9]$/.test(option) ||
      !['completed', 'error', 'stopped'].some(s => s === outcome.status) ||
      typeof meta.endedAt !== 'string' || !Number.isFinite(Date.parse(meta.endedAt))) {
    throw new Error('Select a finished Last Toll match');
  }
  const mission = Number(option);
  const telemetry = record(input.telemetry);
  const extra = telemetry.gameMode === 'lasttoll' ? record(telemetry.extra) : {};
  const frame = counter(telemetry.gameFrame, maxSeconds * 30) ? telemetry.gameFrame : undefined;
  const progress = parseCampaignProgress(extra.campaign, frame, 3);
  const {reports, interviews, privateNotes} = feedback(meta, input);
  return {
    review: {
      mission,
      result: outcome.status === 'completed'
        ? ['victory', 'defeat', 'draw'].find(r => r === outcome.result) ?? 'unknown' : 'unknown',
      durationSeconds: seconds(meta.durationSec),
      stageSeconds: progress?.stageSeconds ?? null,
      completedStages: progress?.completedStages ?? null,
      failure: progress?.failure ?? null,
      ...crew(meta.players, extra.units),
      reports,
      interviews,
      replay: await replayForMission(input.replay, mission),
    },
    privateNotes,
  };
}
