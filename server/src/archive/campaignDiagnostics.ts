import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isCustomGameMode, TD_DIFFICULTIES, TD_WAVE_PRESETS, type CustomGameMode, type MatchArchiveMeta } from '@within-reason/shared';
import { diagnosticDetail } from './diagnostics.js';
import type { ReplayScope } from '../analyzer/replayScope.js';
import { randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import express from 'express';
import { campaignOrders } from './campaignOrders.js';
import { CampaignReplayError, censorCampaignReplay } from '../analyzer/sanitizeReplay.js';
import { campaignReview, finishedMission, liveCampaignReview } from './campaignReview.js';
import type { MatchArchiveService } from './matchArchiveService.js';

const maxBytes = 16 * 1024 * 1024;
const lifetime = 15 * 60 * 1000;

const levels = ['review', 'orders', 'replay'] as const;
type Level = typeof levels[number];

// Operator-owned, atomically replaced without restarting a running lobby.
// Only an absent policy has legacy behaviour. Invalid policies deny access.
function allowed(archive: MatchArchiveService, mode: CustomGameMode, level: Level) {
  try {
    const grants = JSON.parse(readFileSync(join(archive.archiveDir, '.review-grants.json'), 'utf8'));
    return !!grants && typeof grants === 'object' && !Array.isArray(grants) &&
      Object.keys(grants).every(k => isCustomGameMode(k) && levels.includes(grants[k])) &&
      levels.indexOf(grants[mode]) >= levels.indexOf(level);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' && mode === 'lasttoll';
  }
}

function target(meta: MatchArchiveMeta, mode: CustomGameMode): ReplayScope | null {
  if (meta.gameMode !== mode || meta.identitiesMasked || !meta.endedAt || !Number.isFinite(Date.parse(meta.endedAt)) ||
      !['completed', 'error', 'stopped'].includes(meta.outcome.status)) return null;
  if (mode === 'lasttoll') return finishedMission(meta);
  return { mode, mapName: meta.mapName, gameType: meta.gameType };
}

function overview(meta: MatchArchiveMeta) {
  const options = meta.modOptions ?? {};
  return {
    mode: meta.gameMode,
    result: meta.outcome.status === 'completed'
      ? ['victory','defeat','draw'].find(r => r === meta.outcome.result) ?? 'unknown' : 'unknown',
    durationSeconds: Number.isFinite(meta.durationSec) ? Math.round(meta.durationSec) : null,
    crewSize: meta.players.filter(p => !p.isAi && !p.isSpectator).length,
    ...(meta.gameMode === 'td' ? {
      variant: ['coop','versus'].find(v => v === options.td_variant),
      difficulty: TD_DIFFICULTIES.find(d => d.id === options.td_difficulty)?.id,
      preset: TD_WAVE_PRESETS.find(p => p.id === options.td_wave_preset)?.id,
    } : {}),
  };
}

export function campaignDiagnostics(archive: MatchArchiveService) {
  const router = express.Router();
  const refs = new Map<string, { id: string; mode: CustomGameMode; mission: ReplayScope; expires: number }>();
  let reading = false;

  router.use((req, res, next) => {
    if (Object.keys(req.query).length && (req.path !== '/' || Object.keys(req.query).length !== 1 || !isCustomGameMode(req.query.mode))) return res.sendStatus(400);
    next();
  });
  router.get('/', async (req, res) => {
    const mode = req.query.mode ?? 'lasttoll';
    if (!isCustomGameMode(mode) || !allowed(archive, mode, 'review')) return res.sendStatus(400);
    const { matches } = await archive.listMatches({mode, limit: 200});
    if (!allowed(archive, mode, 'review')) return res.sendStatus(404);
    const now = Date.now();
    const rows = matches.flatMap<Record<string, unknown>>(meta => {
      const mission = target(meta, mode);
      if (!mission || meta.identitiesMasked || archive.maskStatus(meta.matchId)) return [];
      const ref = randomBytes(16).toString('hex');
      refs.set(ref, {id: meta.matchId, mode, mission, expires: now + lifetime});
      if (typeof mission === 'object') return [{ref, ...overview(meta), hasReplay: meta.hasReplay === true}];
      const {result, durationSeconds, crewSize} = campaignReview({meta});
      return [{ref, mission, result, durationSeconds, crewSize, hasReplay: meta.hasReplay === true}];
    });
    for (const [key, entry] of refs) {
      if (refs.size <= 1000 && entry.expires > now) break;
      refs.delete(key);
    }
    res.json({matches: rows});
  });

  function lookup(ref: string, level: Level = 'review') {
    const entry = refs.get(ref);
    if (entry && entry.expires > Date.now() && !archive.maskStatus(entry.id)) {
      return allowed(archive, entry.mode, level) ? entry : undefined;
    }
    refs.delete(ref);
  }

  function valid(meta: MatchArchiveMeta, ref: string, level: Level) {
    const entry = lookup(ref, level);
    if (!entry || entry.id !== meta.matchId) return false;
    const current = target(meta, entry.mode);
    return typeof current === 'object' && current && typeof entry.mission === 'object'
      ? current.mapName === entry.mission.mapName && current.gameType === entry.mission.gameType
      : current === entry.mission;
  }

  router.get('/:ref', async (req, res) => {
    const entry = lookup(req.params.ref);
    if (!entry) return res.sendStatus(404);
    const detail = await archive.getMatchDetail(entry.id);
    if (!detail || !valid(detail.meta, req.params.ref, 'review')) return res.sendStatus(404);
    res.json(entry.mode === 'lasttoll' ? liveCampaignReview(detail) :
      {...diagnosticDetail(detail), ...overview(detail.meta)});
  });

  router.get('/:ref/:format', async (req, res) => {
    const format = req.params.format.toLowerCase();
    if (format !== 'orders' && format !== 'replay') return res.sendStatus(404);
    const ordersOnly = format === 'orders';
    const entry = lookup(req.params.ref, format);
    if (!entry) return res.sendStatus(404);
    if (reading) return res.sendStatus(429);
    reading = true;
    try {
      const initial = await archive.getMatchDetail(entry.id);
      if (!initial || !valid(initial.meta, req.params.ref, format)) return res.sendStatus(404);
      const path = await archive.getMatchFilePath(entry.id, 'replay');
      if (!path) return res.sendStatus(404);
      const file = await open(path, 'r');
      let censored;
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > maxBytes) return res.sendStatus(413);
        const data = await file.readFile();
        censored = ordersOnly ? await campaignOrders(data, entry.mission) :
          await censorCampaignReplay(data, entry.mission);
      } finally {
        await file.close();
      }
      // An account deletion may have started or completed while rewriting.
      const current = await archive.getMatchDetail(entry.id);
      if (!current || !valid(current.meta, req.params.ref, format)) return res.sendStatus(404);
      if (ordersOnly) return res.json(censored);
      res.set('X-WR-Replay', 'censored-campaign-v1');
      res.set('X-Content-Type-Options', 'nosniff');
      res.type('application/octet-stream').send(censored);
    } catch (err) {
      if (err instanceof CampaignReplayError) res.set('X-WR-Replay-Check', err.phase);
      res.status(422).json({error: 'Censored replay unavailable'});
    } finally {
      reading = false;
    }
  });

  router.use((_req, res) => res.sendStatus(404));
  router.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({error: 'Campaign review unavailable'});
  });
  return router;
}
