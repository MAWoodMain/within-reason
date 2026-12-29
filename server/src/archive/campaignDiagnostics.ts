import { randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import express from 'express';
import { campaignOrders } from './campaignOrders.js';
import { CampaignReplayError, censorCampaignReplay } from '../analyzer/sanitizeReplay.js';
import { campaignReview, finishedMission, liveCampaignReview } from './campaignReview.js';
import type { MatchArchiveService } from './matchArchiveService.js';

const maxBytes = 16 * 1024 * 1024;
const lifetime = 15 * 60 * 1000;

export function campaignDiagnostics(archive: MatchArchiveService) {
  const router = express.Router();
  const refs = new Map<string, { id: string; mission: number; expires: number }>();
  let reading = false;

  router.use((req, res, next) => {
    if (Object.keys(req.query).length) return res.sendStatus(400);
    next();
  });
  router.get('/', async (_req, res) => {
    const { matches } = await archive.listMatches({mode: 'lasttoll', limit: 200});
    const now = Date.now();
    const rows = matches.flatMap(meta => {
      const mission = finishedMission(meta);
      if (!mission || meta.identitiesMasked || archive.maskStatus(meta.matchId)) return [];
      const ref = randomBytes(16).toString('hex');
      refs.set(ref, {id: meta.matchId, mission, expires: now + lifetime});
      const {result, durationSeconds, crewSize} = campaignReview({meta});
      return [{ref, mission, result, durationSeconds, crewSize, hasReplay: meta.hasReplay === true}];
    });
    for (const [key, entry] of refs) {
      if (refs.size <= 1000 && entry.expires > now) break;
      refs.delete(key);
    }
    res.json({matches: rows});
  });

  function lookup(ref: string) {
    const entry = refs.get(ref);
    if (entry && entry.expires > Date.now() && !archive.maskStatus(entry.id)) return entry;
    refs.delete(ref);
  }

  router.get('/:ref', async (req, res) => {
    const entry = lookup(req.params.ref);
    if (!entry) return res.sendStatus(404);
    const detail = await archive.getMatchDetail(entry.id);
    if (!detail || detail.meta.identitiesMasked || finishedMission(detail.meta) !== entry.mission ||
        !lookup(req.params.ref)) return res.sendStatus(404);
    res.json(liveCampaignReview(detail));
  });

  router.get('/:ref/:format', async (req, res) => {
    const format = req.params.format.toLowerCase();
    if (format !== 'orders' && format !== 'replay') return res.sendStatus(404);
    const ordersOnly = format === 'orders';
    const entry = lookup(req.params.ref);
    if (!entry) return res.sendStatus(404);
    if (reading) return res.sendStatus(429);
    reading = true;
    try {
      const initial = await archive.getMatchDetail(entry.id);
      if (!initial || initial.meta.identitiesMasked || finishedMission(initial.meta) !== entry.mission ||
          !lookup(req.params.ref)) return res.sendStatus(404);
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
      if (!current || current.meta.identitiesMasked || finishedMission(current.meta) !== entry.mission ||
          !lookup(req.params.ref)) return res.sendStatus(404);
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
