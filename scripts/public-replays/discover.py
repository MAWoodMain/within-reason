"""Bounded public ranked duel discovery. Requires Python 3.11+ and DuckDB.
Use only with official Parquet tables. Replay headers and sidecars are private.
"""
import argparse
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import time
import tempfile
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, build_opener

TABLES = "https://data-marts.beyondallreason.dev/"
DEMOS = "https://storage.uk.cloud.ovh.net/v1/AUTH_10286efc0d334efd917d476d7183232e/BAR/demos/"
MAP_SETTINGS = json.loads((Path(__file__).resolve().parents[2] / "server/src/strategy/duelMaps.json").read_text())
START_SUGGESTIONS = json.loads(Path(__file__).with_name("startSuggestions.json").read_text())
MAPS = tuple(MAP_SETTINGS)
BUILDS = ("32317-cc6cdd6", "32279-1d0dc3b", "32235-f9206a9", "32159-bd98fc0",
          "32071-e1cbffe", "32018-ad135b9")
SANDBOX = Path(__file__).resolve().parents[2] / ".test-sandbox"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def copy_limited(response, out, limit):
    while chunk := response.read(1024 * 1024):
        limit -= len(chunk)
        if limit < 0:
            raise ValueError("size limit exceeded")
        out.write(chunk)


def download(url, path, limit):
    # The official table host can stall or reject urllib requests. Use curl
    # when available, without shell configuration, credentials or redirects.
    curl = shutil.which('curl')
    if curl:
        command = [curl, '--disable', '--silent', '--fail', '--globoff', '--proto', '=https',
                   '--max-time', '180', '--max-filesize', str(limit), '--write-out',
                   '%{stderr}%{response_code}', url]
        with path.open('xb') as out, subprocess.Popen(
                command, env={}, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                stderr=subprocess.PIPE) as proc:
            try:
                copy_limited(proc.stdout, out, limit)
                if proc.wait() or proc.stderr.read() != b'200':
                    raise OSError('Public download failed')
            finally:
                if proc.poll() is None:
                    proc.kill()
        return
    with build_opener(NoRedirect).open(url, timeout=45) as response, path.open("xb") as out:
        if response.status != 200:
            raise ValueError("HTTP failure")
        copy_limited(response, out, limit)


def candidates(tables, version, map_name, minimum, limit):
    import duckdb
    with duckdb.connect(config={"threads": 2, "memory_limit": "1GB"}) as db:
        rows = db.execute("""
            SELECT replay_id, game_version, map, replay_file_name, start_time, game_duration,
                   winning_team, list(struct_pack(uid := user_id, mu := old_skill,
                   sigma := old_uncertainty, team := team_id) ORDER BY team_id) AS seats
            FROM read_parquet(?) JOIN read_parquet(?) USING(match_id)
            WHERE game_type='Duel' AND is_public AND is_ranked AND NOT has_deleted_player
              AND replay_id IS NOT NULL AND game_duration >= 365 AND engine='2026.09.03'
              AND game_version=? AND map IN (SELECT unnest(?))
            GROUP BY ALL HAVING count(*)=2 AND count(DISTINCT user_id)=2
              AND count(DISTINCT team_id)=2 AND count(old_skill)=2 AND count(old_uncertainty)=2
              AND max(greatest(0, old_skill-old_uncertainty)) >= ?
            ORDER BY start_time DESC, replay_id LIMIT ?
        """, [str(tables / "matches.parquet"), str(tables / "match_players.parquet"),
              version, [map_name] if map_name else list(MAPS), minimum, limit]).fetchall()
    for rid, build, game_map, filename, start, duration, winner, seats in rows:
        if not all(math.isfinite(p['mu']) and math.isfinite(p['sigma']) and p['sigma'] >= 0 for p in seats):
            continue
        players = [dict(user_id=p['uid'], old_skill=p['mu'], old_uncertainty=p['sigma'],
                        won=None if winner is None else winner == p['team']) for p in seats]
        yield filename, dict(replay_id=rid, engine="2026.09.03", game_version=build, map=game_map,
                             date=start.date().isoformat(), game_duration=duration,
                             is_public=True, is_ranked=True, game_type="Duel",
                             has_deleted_player=False, players=players)


def blocks(script, name):
    for body in re.findall(r'\[' + name + r'\]\s*\{([^{}]*)\}', script, re.I):
        result = {}
        for line in body.splitlines():
            if not line.strip():
                continue
            key, sep, value = line.strip().partition('=')
            key = key.lower()
            if not sep or not value.endswith(';') or key in result:
                raise ValueError("ambiguous settings")
            result[key] = value[:-1]
        yield result


def standard(settings, version="Beyond All Reason test-32317-cc6cdd6", map_name=None):
    # Compare the entire normalized option set. New options need review.
    variable = {'date_year', 'date_month', 'date_day', 'date_hour', 'mapmetadata_startboxes_set',
                'allowpausegameplay', 'allowunitcontrolwidgets'}
    disabled = {'beta_tractorbeam', 'techsplit', 'techsplit_balance'}
    if any(settings.get(k, '0') not in ('0', '1') for k in ('allowpausegameplay', 'allowunitcontrolwidgets')):
        return False
    actual = {k: v for k, v in settings.items() if k not in variable and not (k in disabled and v == '0')}
    defaults = json.loads(Path(__file__).with_name('standard.json').read_text())
    # Only 32317 defines this flag among the six reviewed modoptions.lua files.
    if version in {'Beyond All Reason test-' + build for build in
                   ('32018-ad135b9', '32071-e1cbffe', '32159-bd98fc0', '32235-f9206a9', '32279-1d0dc3b')}:
        del defaults['ci_test_run']
    # Only exact reviewed UI suggestions, never start box overrides.
    suggestions = actual.get('mapmetadata_startpos')
    if suggestions and hashlib.sha256(suggestions.encode()).hexdigest() == START_SUGGESTIONS.get(map_name):
        actual['mapmetadata_startpos'] = ''
    return actual == defaults


def standard_map(script, name):
    options = list(blocks(script, 'mapoptions'))
    if name not in MAP_SETTINGS or len(options) > 1:
        return False
    defaults = MAP_SETTINGS[name]['options']
    return not options or all(defaults.get(k) == v for k, v in options[0].items())


def screened(path, metadata):
    with gzip.open(path) as demo:
        header = demo.read(352)
        if (len(header) != 352 or not header.startswith(b'spring demofile') or
                header[280:296].hex() != metadata['replay_id']):
            return False
        size = struct.unpack_from('<i', header, 304)[0]
        if not 0 < size <= 1024 * 1024:
            return False
        raw = demo.read(size)
        if len(raw) != size:
            return False
        script = raw.decode('utf-8')
    if (re.findall(r'^gametype=(.*?);', script, re.I | re.M) != [metadata['game_version']] or
            re.findall(r'^mapname=(.*?);', script, re.I | re.M) != [metadata['map']] or
            re.findall(r'^numrestrictions=(.*?);', script, re.I | re.M) != ['0'] or
            any(blocks(script, 'restrict')) or re.search(r'\[ai\d+\]', script, re.I)):
        return False
    options = list(blocks(script, 'modoptions'))
    teams = list(blocks(script, r'team\d+'))
    players = [p for p in blocks(script, r'player\d+') if p.get('spectator') == '0']
    return (len(options) == 1 and standard(options[0], metadata['game_version'], metadata['map']) and
            standard_map(script, metadata['map']) and
            len(teams) == 2 and all(float(t.get('handicap', 0)) == 0 for t in teams) and
            len(players) == 2 and {p.get('team') for p in players} == {'0', '1'} and
            {p.get('accountid') for p in players} == {str(p['user_id']) for p in metadata['players']})


def demo_url(name):
    if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9_ .()-]{1,200}\.sdfz', name):
        raise ValueError("invalid replay filename")
    return DEMOS + quote(name, safe='')


def arguments(parser):
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--tables', type=Path, help='Private official matches and match_players Parquet directory')
    source.add_argument('--fetch-tables', action='store_true', help='Download both official public tables temporarily')
    parser.add_argument('--count', type=int, choices=range(1, 21), required=True)
    parser.add_argument('--map', choices=MAPS)
    parser.add_argument('--build', choices=BUILDS, default=BUILDS[0])
    parser.add_argument('--min-rating', type=float, default=0, help='At least one seat with this pregame BAR rating')
    args = parser.parse_args()
    if not math.isfinite(args.min_rating) or args.min_rating < 0:
        parser.error('Invalid minimum rating')
    return args


def discover(args, out):
    accepted = rejected = failed = 0
    with tempfile.TemporaryDirectory(dir=out) as temp:
        tables = args.tables.resolve() if args.tables else Path(temp)
        if args.fetch_tables:
            for name in ('matches.parquet', 'match_players.parquet'):
                download(TABLES + name, tables / name, 1024 ** 3)
        if not tables.is_relative_to(SANDBOX.resolve()) or any(ch in str(tables) for ch in '*?[]'):
            raise ValueError('Use a private directory under .test-sandbox')
        version = 'Beyond All Reason test-' + args.build
        for name, metadata in candidates(tables, version, args.map, args.min_rating, args.count * 3):
            target = out / f'duel-{accepted+1}.sdfz'
            partial = Path(temp) / 'partial'
            partial.unlink(missing_ok=True)
            try:
                time.sleep(0.4)
                download(demo_url(name), partial, 64 * 1024 ** 2)
                if not screened(partial, metadata):
                    rejected += 1
                    continue
            except (ValueError, OSError, EOFError):
                failed += 1
                continue
            target.with_suffix('.json').write_text(json.dumps(metadata, allow_nan=False))
            partial.rename(target)
            accepted += 1
            if accepted == args.count:
                break
    return dict(accepted=accepted, rejected=rejected, failed=failed)


def output_directory():
    os.umask(0o077)
    SANDBOX.mkdir(exist_ok=True)
    return Path(tempfile.mkdtemp(prefix='public-duels-', dir=SANDBOX))


def main():
    args = arguments(argparse.ArgumentParser(description=__doc__))
    out = output_directory()
    counts = discover(args, out)
    print(json.dumps(dict(directory=str(out), **counts)))
    return 0 if counts['accepted'] == args.count else 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except ImportError:
        sys.exit("Install DuckDB 1.5.2 in the worker environment.")
    except Exception as error:
        sys.exit(f"Public replay discovery failed ({type(error).__name__}). Check official tables and local paths.")
