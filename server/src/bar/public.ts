import type { BarPool, BarProfile, HistoryMatch } from '@within-reason/shared';

const api = 'https://api.bar-rts.com';
const leaderboard = 'https://server5.beyondallreason.info/teiserver/api/public/leaderboard';
export type Career = BarProfile & { matches: HistoryMatch[] };
export type Reader = (url: string, limit?: number) => Promise<unknown>;

// Only fixed public hosts. Never forward a browser's credentials or follow redirects.
const read: Reader = async (url, limit = 6_000_000) => {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(9000) });
  if (!res.ok || !res.body) throw Error('BAR unavailable');
  const chunks: Uint8Array[] = [];
  const reader = res.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    limit -= value.length;
    if (limit < 0) {
      await reader.cancel();
      throw Error('BAR response too large');
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
};

function shared<T>(load: () => Promise<T>) {
  let until = 0;
  let pending: Promise<T> | undefined;
  return () => {
    if (!pending || Date.now() >= until) {
      until = Date.now() + 3600_000;
      pending = load().catch(error => { until = Date.now() + 60_000; throw error; });
    }
    return pending;
  };
}

export function poolFor(sizes: number[]): BarPool | undefined {
  if (sizes.length > 2 && sizes.every(n => n === 1)) return 'FFA';
  if (sizes.length !== 2 || sizes[0] !== sizes[1] || !sizes[0]) return;
  return sizes[0] === 1 ? 'Duel' : sizes[0] <= 5 ? 'Small Team' : 'Large Team';
}

type Team = { Players: { name: string; userId?: number; skill?: string }[]; AIs: unknown[]; winningTeam: boolean };
type Replay = { id: string; startTime: string; durationMs: number; Map: { scriptName: string }; AllyTeams: Team[] };

function match(r: Replay, name: string): HistoryMatch | undefined {
  if (!/^[a-f0-9]{32}$/i.test(r.id) || !Number.isFinite(Date.parse(r.startTime)) ||
      !Number.isFinite(r.durationMs) || r.durationMs < 0 || typeof r.Map?.scriptName !== 'string') return;
  const teams = r.AllyTeams;
  const mine = teams.filter(t => t.Players.some(p => p.name === name));
  if (mine.length !== 1) return;
  const bots = teams.reduce((n,t) => n + t.AIs.length, 0);
  const sizes = teams.map(t => t.Players.length);
  const decided = teams.filter(t => t.winningTeam === true).length === 1;
  return {
    source: 'bar', id: r.id, started: new Date(r.startTime).toISOString(), map: r.Map.scriptName,
    game: 'standard', mode: 'standard', status: 'finished', seconds: Math.round(r.durationMs / 1000),
    humans: sizes.reduce((a,b) => a+b, 0), bots, pool: bots ? undefined : poolFor(sizes),
    result: decided ? (mine[0].winningTeam ? 'win' : 'loss') : 'unknown',
    difficulty: null, wave: null, lives: null, blue: null, red: null,
  };
}

type Board = { name: BarPool; players: { id: number; rating: number }[] };
const pools: BarPool[] = ['Duel', 'Small Team', 'Large Team', 'FFA'];
export function publicBar(get: Reader = read) {
  const directory = shared(async () => {
    const rows = await get(api + '/cached-users', 32_000_000);
    if (!Array.isArray(rows) || !rows.length) throw Error('No directory');
    const names = new Map<string, number | null>();
    const ids = new Map<number, string>();
    for (const {username,id} of rows) {
      if (typeof username !== 'string' || !Number.isSafeInteger(id) || id <= 0) continue;
      const key = username.toLowerCase();
      names.set(key, names.has(key) ? null : id);
      ids.set(id, username);
    }
    return { names, ids };
  });
  const boards = shared(async () => {
    const seasons = await get(leaderboard) as {season: number}[];
    const latest = Math.max(...seasons.map(s => s.season).filter(Number.isSafeInteger));
    if (!(latest > 0)) throw Error('No season');
    const data = await get(leaderboard + '/' + latest);
    if (!Array.isArray(data)) throw Error('No leaderboard');
    return data as Board[];
  });

  return async (name: string, previous?: Career): Promise<Career> => {
    const { names, ids } = await directory();
    // A rename may move the username to someone else. Follow only the pinned ID.
    const playerId = previous?.playerId ?? names.get(name.toLowerCase());
    const canonical = playerId && ids.get(playerId);
    if (!playerId || !canonical || names.get(canonical.toLowerCase()) !== playerId) {
      if (previous?.playerId) throw Error('BAR ID unavailable');
      return { name, matches: [], ratings: {}, issue: 'missing' };
    }
    const ratings: Career['ratings'] = {};
    const rows = new Map<string,HistoryMatch>();
    const career: Career = { name: canonical, playerId, ratings, matches: [] };
    const board = boards().catch(() => []);
    for (let page = 1; page <= 4; page++) {
      const params = new URLSearchParams({ players: canonical, limit: '250', page: String(page) });
      const {data} = await get(api + '/replays?' + params) as { data: Replay[] };
      if (!Array.isArray(data)) throw Error('No replay list');
      for (const r of data) {
        const item = match(r, canonical);
        if (item) rows.set(item.id, item);
        else career.issue = 'partial';
      }
      if (data.length < 250) break;
      if (page === 4) career.truncated = true;
    }
    career.matches = [...rows.values()].sort((a,b) => b.started.localeCompare(a.started));
    const rankings = await board;
    for (const pool of pools) {
      const entry = rankings.find(b => b.name === pool)?.players.find(p => p.id === playerId);
      if (entry && Number.isFinite(entry.rating)) {
        ratings[pool] = { value: entry.rating, origin: 'leaderboard', date: new Date().toISOString() };
        continue;
      }
      const latest = career.matches.find(m => m.pool === pool);
      if (!latest) continue;
      const old = previous?.ratings[pool];
      if (old?.origin === 'replay' && old.date === latest.started) {
        ratings[pool] = old;
        continue;
      }
      try {
        const detail = await get(api + '/replays/' + latest.id) as Replay;
        const player = detail.AllyTeams.flatMap(t => t.Players).find(p => p.userId === playerId);
        const skill = /^\[(-?\d+(?:\.\d+)?)\]$/.exec(player?.skill ?? '');
        if (skill && Number.isFinite(Number(skill[1]))) {
          ratings[pool] = { value: Number(skill[1]), date: latest.started, origin: 'replay' };
        }
      } catch { career.issue = 'partial'; }
    }
    career.synced = Date.now();
    return career;
  };
}
