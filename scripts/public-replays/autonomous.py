"""Credential-free child of the lease runner. Public table files stay in lease storage."""
from collections import Counter
from contextlib import closing
import gzip
import hashlib
import hmac
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import struct
import subprocess
import time

from collect import HERE, cache_map
from discover import BUILDS, MAPS, SANDBOX, TABLES, blocks, demo_url, download, screened
from worker_assets import ENGINE, assets

VERSIONS = tuple('Beyond All Reason test-' + b for b in BUILDS)
TTL = 7 * 86400


class JobError(Exception):
    def __init__(self, reason):
        self.reason = reason
        super().__init__(reason)


def key():
    path = SANDBOX / 'public-duel-pseudonyms.key'
    if not path.exists():
        with path.open('xb') as f:
            os.fchmod(f.fileno(), 0o600)
            f.write(os.urandom(32))
    salt = path.read_bytes()
    if len(salt) != 32:
        raise JobError('stale')
    return salt


def pseudo(salt, uid):
    return 'P' + hmac.digest(salt, str(uid).encode(), 'sha256').hex()[:16]


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def game_id(rid):
    return digest('bar-duel:R' + digest(rid)[:16])[:24]


def index():
    folder = SANDBOX / 'autonomous'
    folder.mkdir(mode=0o700, exist_ok=True)
    db = sqlite3.connect(folder / 'candidates.sqlite')
    db.execute('CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, last_sent INTEGER, payload TEXT)')
    db.execute('DELETE FROM jobs WHERE last_sent < ?', (time.time() - TTL,))
    db.commit()
    return db


def rows(work, minimum):
    # Read both tables once, including unsupported contexts only as aggregated counts.
    import duckdb
    with duckdb.connect(config={'threads': 1, 'memory_limit': '768MB',
                                'temp_directory': str(work / 'duckdb')}) as db:
        db.execute("""
            CREATE TEMP TABLE duels AS
            SELECT replay_id, game_version, map, engine, replay_file_name, start_time,
                   game_duration, winning_team, list(struct_pack(uid := user_id, mu := old_skill,
                   sigma := old_uncertainty, team := team_id) ORDER BY team_id) AS seats
            FROM read_parquet(?) JOIN read_parquet(?) USING(match_id)
            WHERE game_type='Duel' AND is_public AND is_ranked AND NOT has_deleted_player
              AND replay_id IS NOT NULL AND game_duration >= 365
            GROUP BY ALL HAVING count(*)=2 AND count(DISTINCT user_id)=2
              AND count(DISTINCT team_id)=2 AND count(old_skill)=2 AND count(old_uncertainty)=2
              AND max(greatest(0, old_skill-old_uncertainty)) >= ?
        """, [str(work / 'matches.parquet'), str(work / 'match_players.parquet'), minimum])
        # Reviews reflect recent releases, not every obsolete version ever published.
        unknown = db.execute("""
            SELECT map, game_version, engine, count(*) FROM duels
            WHERE start_time >= (SELECT max(start_time) FROM duels) - INTERVAL 90 DAY
              AND NOT (engine=? AND game_version IN (SELECT unnest(?)) AND map IN (SELECT unnest(?)))
            GROUP BY ALL ORDER BY 4 DESC, 1, 2
        """, [ENGINE, list(VERSIONS), list(MAPS)]).fetchall()
        candidates = db.execute("""
            SELECT replay_id, game_version, map, replay_file_name, start_time, game_duration,
                   winning_team, seats FROM duels
            WHERE engine=? AND game_version IN (SELECT unnest(?)) AND map IN (SELECT unnest(?))
            QUALIFY row_number() OVER (PARTITION BY map ORDER BY start_time DESC, replay_id) <= 1000
            ORDER BY start_time DESC, replay_id
        """, [ENGINE, list(VERSIONS), list(MAPS)]).fetchall()
    return candidates, unknown


def select(work, minimum):
    salt = key()
    pool, unknown = rows(work, minimum)
    quarantine, reviews = Counter(), Counter()
    for name, build, engine, count in unknown:
        reason = 'unknown_engine' if engine != ENGINE else 'unknown_build' if build not in VERSIONS else 'unknown_map'
        quarantine[reason] += count
        if all(isinstance(x, str) and x.strip() and re.fullmatch(r"[A-Za-z0-9 _.,+()'-]{1,80}", x) for x in (name, build)):
            reviews[name, build] += count

    with closing(index()) as db:
        prior = dict(db.execute('SELECT id, last_sent FROM jobs'))
        ranked = []
        for rid, build, name, filename, start, duration, winner, seats in pool:
            if not (isinstance(rid, str) and re.fullmatch('[a-f0-9]{32}', rid) and start
                    and 365 <= duration <= 86400 and all(
                        math.isfinite(p['mu']) and math.isfinite(p['sigma']) and 0 <= p['sigma'] <= 100
                        and abs(p['mu']) <= 100 and str(p['uid']).isdigit() for p in seats)):
                quarantine['invalid_metadata'] += 1
                continue
            try:
                demo_url(filename)
            except ValueError:
                quarantine['invalid_metadata'] += 1
                continue
            p = max(seats, key=lambda s: s['mu'] - s['sigma'])
            ident = game_id(rid)
            player = digest('bar-observer:' + pseudo(salt, p['uid']))[:24]
            candidate = dict(id=ident, map=name, build=build, duration=duration, playerKey=player,
                             rating=max(0, p['mu'] - p['sigma']), uncertainty=p['sigma'])
            players = [dict(player_key=pseudo(salt, s['uid']), old_skill=s['mu'], old_uncertainty=s['sigma'],
                            won=None if winner is None else winner == s['team']) for s in seats]
            meta = dict(replay_id=rid, engine=ENGINE, game_version=build, map=name, date=start.date().isoformat(),
                        game_duration=duration, is_public=True, is_ranked=True, game_type='Duel',
                        has_deleted_player=False, players=players)
            ranked.append((candidate, json.dumps([filename, meta], allow_nan=False)))
        # Retract records which no longer meet eligibility (including public
        # status and account deletion) even when the original lease is queued.
        current = {c['id'] for c, _ in ranked}
        db.executemany('DELETE FROM jobs WHERE id=?', ((k,) for k in prior.keys() - current))
        # Fresh candidates first, then rotate older pages. Spread submissions across
        # maps and focal seats so one popular map cannot fill the server queue.
        ranked.sort(key=lambda r: (prior.get(r[0]['id'], 0), -r[0]['rating']))
        selected, maps, players, sent = [], Counter(), Counter(), set()
        now = int(time.time())
        while ranked and len(selected) < 400:
            leftover = []
            for c, payload in ranked:
                if c['id'] in sent:
                    continue
                if maps[c['map']] or players[c['playerKey']]:
                    leftover.append((c, payload))
                    continue
                selected.append(c)
                sent.add(c['id'])
                maps[c['map']] += 1
                players[c['playerKey']] += 1
                db.execute('INSERT OR REPLACE INTO jobs VALUES(?,?,?)', (c['id'], now, payload))
                if len(selected) == 400:
                    break
            ranked = leftover
            maps.clear()
            players.clear()
        db.commit()
    return dict(candidates=selected, quarantine=dict(quarantine), reviews=[
        dict(map=m, build=b, count=n) for (m, b), n in reviews.most_common(25)])


def discover_jobs(work: Path, config: dict):
    if not work.resolve().is_relative_to(SANDBOX.resolve()):
        raise JobError('unavailable')
    for name in ('matches.parquet', 'match_players.parquet'):
        download(TABLES + name, work / name, 1024**3)
    return select(work, config['minRating'])


def restore_players(path, meta, salt):
    # Recover ephemeral account IDs solely from this replay and join by HMAC.
    with gzip.open(path) as demo:
        size = struct.unpack_from('<i', demo.read(352), 304)[0]
        if not 0 < size <= 1024**2:
            return False
        script = demo.read(size).decode('utf8')
    active = {pseudo(salt, p['accountid']): p['accountid']
              for p in blocks(script, r'player\d+') if p.get('spectator') == '0'}
    for player in meta['players']:
        player['user_id'] = active[player.pop('player_key')]
    return screened(path, meta)


def observe_job(work: Path, config: dict):
    if not work.resolve().is_relative_to(SANDBOX.resolve()):
        raise JobError('unavailable')
    with closing(index()) as db:
        row = db.execute('SELECT payload FROM jobs WHERE id=?', (config['id'],)).fetchone()
    if not row:
        raise JobError('stale')
    filename, meta = json.loads(row[0])
    if (game_id(meta['replay_id']) != config['id'] or meta['map'] not in MAPS or
            meta['game_version'] not in VERSIONS or meta['engine'] != ENGINE):
        raise JobError('stale')
    demo, sidecar = work / 'duel.sdfz', work / 'duel.json'
    try:
        download(demo_url(filename), demo, 50 * 1024**2)
    except (ValueError, OSError) as e:
        raise JobError('unavailable') from e
    try:
        if not restore_players(demo, meta, key()):
            raise JobError('settings')
    except (OSError, EOFError, struct.error, ValueError, KeyError) as e:
        raise JobError('settings') from e
    try:
        cache_map(meta['map'], staging=work)
        data, engine = assets(work, meta['game_version'])
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as e:
        raise JobError('assets') from e
    sidecar.write_text(json.dumps(meta))
    result = subprocess.run(['node', HERE / 'observe.mjs', '--trusted-public-duel', demo, sidecar,
                             work / 'evidence.jsonl.gz'], cwd=work, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=240,
                            env=dict(PATH=os.environ['PATH'], HOME=str(work), TMPDIR=str(work),
                                     BAR_DATA_DIR=str(data), BAR_ENGINE_DIR=str(engine)))
    if result.returncode:
        raise JobError({20: 'desync', 21: 'lua_error', 22: 'fatal'}.get(result.returncode, 'observer'))
    return {}
