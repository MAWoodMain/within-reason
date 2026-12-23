import type { Request, Response } from 'express';
import { normalizePlayerKey, type HistoryReviewRow } from '@within-reason/shared';
import type { Accounts } from '../security/accounts.js';
import type { MatchArchiveService } from '../archive/matchArchiveService.js';
import type { UserMetricsService } from './userMetricsService.js';

// Mounted behind requireAdminAuth. A name narrows the review list but cannot grant access.
export function historyReview(accounts: Accounts, metrics: UserMetricsService | undefined, archive: MatchArchiveService) {
  return (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    if (!req.is('application/json')) return res.sendStatus(403);
    if (!metrics) return res.status(503).json({ message: 'Statistics unavailable.' });
    const id = String(req.params.id);
    if (!accounts.hasAccount(id)) return res.status(404).json({ message: 'Account no longer exists.' });
    const { name, linked, page, selected } = req.body ?? {};
    if (typeof name !== 'string' || name.length > 128 || typeof linked !== 'boolean' ||
        (!linked && !normalizePlayerKey(name)) || !Number.isSafeInteger(page) || page < 0 || page > 1e7)
      return res.status(400).json({ message: 'Check the player name and page.' });

    const db = metrics.db;
    const owner = metrics.historyOwner(id);
    const size = 25;
    const rows = db.prepare(`SELECT p.id participant, p.slot_index + 1 slot, m.match_id AS "match", p.display_name name,
      m.map_name map, m.mode, m.started_at started, m.duration_sec seconds,
      p.is_spectator spectator, m.backfilled imported
      FROM match_participants p JOIN matches m USING(match_id)
      LEFT JOIN history_links l ON l.participant=p.id
      WHERE ${linked ? 'l.owner=?' : `p.player_key=? AND l.owner IS NULL AND
        (p.browser_session_hash IS NULL OR p.browser_session_hash NOT IN (SELECT value FROM json_each(?)))`}
        AND p.is_ai=0 AND p.actually_joined IS NOT 0 AND p.player_key IS NOT NULL
        AND m.ended_at IS NOT NULL AND m.outcome_status!='in_progress'
      ORDER BY m.started_at DESC, p.id DESC LIMIT ? OFFSET ?`)
      .all(...(linked ? [owner] : [normalizePlayerKey(name), JSON.stringify(accounts.linkedBrowsers())]),
        size + 1, size * page) as unknown as HistoryReviewRow[];
    const available = rows.slice(0, size).filter(row => !archive.maskStatus(row.match));
    if (selected === undefined) return res.json({ rows: available, more: rows.length > size });
    if (!Array.isArray(selected) || !selected.length || selected.length > size)
      return res.status(400).json({ message: 'Select one or more games on this page.' });

    // Recheck every selection against the current page. Reject stale reviews as a batch.
    const verified = available.filter(row => selected.some(item =>
      item?.participant === row.participant && item?.match === row.match));
    if (verified.length !== selected.length)
      return res.status(409).json({ message: 'The available games changed. Refresh and check the selection again.' });
    const ids = JSON.stringify(verified.map(row => row.participant));
    if (linked) {
      db.prepare('DELETE FROM history_links WHERE owner=? AND participant IN (SELECT value FROM json_each(?))')
        .run(owner, ids);
    } else {
      db.prepare('INSERT INTO history_links(owner,participant) SELECT ?,value FROM json_each(?)').run(owner, ids);
    }
    return res.json({ changed: verified.length });
  };
}
