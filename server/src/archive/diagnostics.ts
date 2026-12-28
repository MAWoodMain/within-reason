import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { parseSdfzBuffer } from '../analyzer/sdfzParser.js';
import express from 'express';
import { CUSTOM_GAME_MODES as modes, isCustomGameMode, SKYFAIR_TOWERS, TD_BUILTIN_TOWERS, type AdminAnalyticsSummary, type AdminMatchDetailResponse,
  type CustomGameMode, type MatchArchiveMeta } from '@within-reason/shared';
import type { MatchArchiveService } from './matchArchiveService.js';

// Output is rebuilt from known scalars. Archived reports, extras, dictionary keys
// and even fields declared numeric in TypeScript may contain arbitrary JSON.
const categories = ['bug', 'balance', 'ui', 'pathing', 'crash', 'lag', 'note'];
const towers = new Set<string>([...SKYFAIR_TOWERS, ...TD_BUILTIN_TOWERS.map(t => t.id)]);
const minimum = 5;
function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
function rounded(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
}

function summary(s: AdminAnalyticsSummary) {
  if (count(s.matchCount) < minimum) return { suppressed: true };
  return {
    matches: count(s.matchCount), completed: count(s.completedCount),
    averageMinutes: rounded(s.avgDurationSec / 60),
    matchesWithErrors: count(s.matchesWithErrors),
    reports: categories.flatMap(category => {
      const n = count(s.reportCategoryCounts[category]);
      return n >= minimum ? [{ category, count: n }] : [];
    }),
    interviews: count(s.interviewCount) >= minimum ? count(s.interviewCount) : null,
    glasswake: s.glasswake && count(s.glasswake.decidedMatches) >= minimum ? {
      averageWave: count(s.glasswake.matchesWithWave) >= minimum ? rounded(s.glasswake.avgWaveReached) : null,
      victoryRate: rounded(s.glasswake.victoryRate),
    } : undefined,
    td: s.td && {
      averageWave: rounded(s.td.avgWaveReached), victoryRate: rounded(s.td.victoryRate),
      towers: s.td.towerStats.filter(row => towers.has(row.towerId) && count(row.matchesBuilt) >= minimum)
        .map(row => ({
          id: row.towerId, matches: row.matchesBuilt, built: count(row.totalBuilt),
          kills: count(row.totalKills), damagePerMetal: rounded(row.damagePerMetal),
          damagePerTowerWave: rounded(row.damagePerTowerWave),
        })),
    },
  };
}

function overview(meta: MatchArchiveMeta) {
  return {
    mode: isCustomGameMode(meta.gameMode) ? meta.gameMode : undefined,
    status: ['completed', 'error', 'stopped'].find(status => status === meta.outcome.status),
    minutes: Math.round(count(meta.durationSec) / 60),
    reports: count(meta.reportCount), errors: count(meta.clientErrorCount),
    desync: !!meta.serverDesync,
  };
}

function detail({ meta, reports, telemetry: t }: AdminMatchDetailResponse) {
  return {
    ...overview(meta),
    issues: reports.slice(0, 100).map(r => ({
      category: categories.find(c => c === r.category) ?? 'other',
      gameMinute: r.approxGameSec == null ? null : Math.floor(count(r.approxGameSec) / 60),
      errors: Array.isArray(r.context?.recentErrors) ? r.context.recentErrors.length : 0,
    })),
    waveReached: rounded(t?.waveReached),
    waves: t?.waves?.slice(0, 250).map(w => ({
      wave: count(w.wave), count: count(w.count), livesBefore: count(w.livesBefore),
      livesAfter: count(w.livesAfter), duration: rounded(w.durationSec),
    })),
    glasswake: meta.gameMode === 'glasswake' && t?.glasswake ? {
      swarmKills: count(t.glasswake.swarmKills),
      commanders: count(t.glasswake.commanders),
      supplies: count(t.glasswake.supplies),
      repairs: count(t.glasswake.repairs),
      crownHealthPercent: rounded(t.glasswake.crownHealthPercent),
    } : undefined,
    towers: Object.entries(t?.towers ?? {}).filter(([id]) => towers.has(id)).map(([id, row]) => ({
      id, built: count(row.built), kills: count(row.totalKills), damage: rounded(row.totalDamage),
      invested: rounded(row.totalMetalInvested),
    })),
    blueKills: rounded(t?.blueKills), redKills: rounded(t?.redKills),
    customUnitsBuilt: rounded(t?.customUnitsBuiltCount),
  };
}

// Never forward a demo packet or parser object. Emit only coarse relative
// times, match-local slots and tactical positions on a 64-elmo grid.
export async function tacticalReplay(input: Buffer) {
  const { summary, preview } = await parseSdfzBuffer(input, 64 * 1024 * 1024);
  const slots = new Map<number, number>();
  function slot(player: number) {
    if (!slots.has(player)) slots.set(player, slots.size + 1);
    return slots.get(player)!;
  }
  return {
    durationSeconds: Math.round(summary.totalFrames / 30),
    gridElmos: 64,
    starts: preview.startPositions.map(p => [slot(p.playerNum), Math.round(p.x / 64), Math.round(p.z / 64)]),
    orders: preview.commandSamples.map(([frame, player, kind, x, z]) =>
      [Math.floor(frame / 30), slot(player), kind, Math.round(x / 64), Math.round(z / 64)]),
    activity: preview.activityBuckets.map(b => count(b.total)),
    departures: preview.timelineEvents.filter(e => e.type === 'disconnect' || e.type === 'resign')
      .map(e => [Math.floor(e.frame / 30), slot(e.playerNum), e.type === 'resign' ? 1 : 0]),
  };
}

export function diagnosticsRouter(archive: MatchArchiveService, allowDetail: boolean) {
  const router = express.Router();
  const cache = new Map<CustomGameMode, { expires: number; data: Promise<ReturnType<typeof summary>> }>();
  router.get('/summary', async (req, res) => {
    const mode = req.query.mode;
    if (!isCustomGameMode(mode) || Object.keys(req.query).length !== 1) {
      res.status(400).json({ error: `Specify only one mode from ${modes.join(', ')}` });
      return;
    }
    // Fixed window, no custom filters or small-group lookups. Suppression is
    // risk reduction, not proof that five matches represent five people.
    let cached = cache.get(mode);
    if (!cached || cached.expires <= Date.now()) {
      const data = archive.getAnalyticsSummary({ mode, days: 30 }).then(summary);
      cached = { expires: Date.now() + 3600000, data };
      cache.set(mode, cached);
      data.catch(() => { if (cache.get(mode) === cached) cache.delete(mode); });
    }
    res.json({ mode, days: 30, ...await cached.data });
  });

  if (allowDetail) {
    // Short-lived, bounded references. Never accept a real match ID from callers.
    const refs = new Map<string, { id: string; expires: number }>();
    function resolve(ref: string) {
      const entry = refs.get(ref);
      if (entry && entry.expires > Date.now()) return entry.id;
      refs.delete(ref);
      return undefined;
    }
    router.get('/matches', async (req, res) => {
      const mode = req.query.mode;
      if (!isCustomGameMode(mode) || Object.keys(req.query).length !== 1) return res.sendStatus(400);
      const { matches } = await archive.listMatches({ mode, limit: 50 });
      const now = Date.now();
      const rows = matches.filter(m => m.endedAt && m.outcome.status !== 'in_progress').map(m => {
        const ref = randomBytes(16).toString('hex');
        refs.set(ref, { id: m.matchId, expires: now + 900000 });
        return { ref, ...overview(m) };
      });
      for (const [key, entry] of refs) {
        if (refs.size <= 1000 && entry.expires > now) break;
        refs.delete(key);
      }
      res.json({ matches: rows });
    });
    let reading = false;
    router.get('/matches/:ref/tactics', async (req, res) => {
      const id = resolve(req.params.ref);
      if (!id || Object.keys(req.query).length) return res.sendStatus(404);
      if (reading) return res.sendStatus(429);
      reading = true;
      try {
        const path = await archive.getMatchFilePath(id, 'replay');
        if (!path) return res.sendStatus(404);
        if ((await stat(path)).size > 16 * 1024 * 1024) return res.sendStatus(413);
        res.json(await tacticalReplay(await readFile(path)));
      } catch {
        res.status(422).json({ error: 'Tactical replay unavailable' });
      } finally { reading = false; }
    });
    router.get('/matches/:ref', async (req, res) => {
      const id = resolve(req.params.ref);
      if (!id || Object.keys(req.query).length) return res.sendStatus(404);
      const match = await archive.getMatchDetail(id);
      if (!match) return res.sendStatus(404);
      res.json(detail(match));
    });
  }
  router.use((_req, res) => res.status(404).json({ error: 'Diagnostic unavailable' }));
  router.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: 'Diagnostic unavailable' });
  });
  return router;
}
