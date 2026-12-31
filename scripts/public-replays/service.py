"""POSIX worker for one server-issued public replay lease at a time. Run on a dedicated host."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener

from discover import MAP_SETTINGS, NoRedirect, SANDBOX

ROOT = SANDBOX / 'autonomous'
HEARTBEAT = 3
JOB_SECONDS = 14 * 60
RESERVE = 4 * 1024**3
MAX_RESULT = 1024**2
MAX_UPLOAD = 16 * 1024**2


class Revoked(Exception):
    """Server withdrew permission to work. Never submit a stale result."""


class Server:
    def __init__(self, origin, token):
        parsed = urlsplit(origin)
        local = parsed.scheme == 'http' and parsed.hostname in ('localhost', '127.0.0.1', '::1')
        if (not parsed.hostname or parsed.username is not None or parsed.password is not None or
                parsed.path not in ('', '/') or parsed.query or parsed.fragment or
                (parsed.scheme != 'https' and not local) or not re.fullmatch(r'[!-~]{32,}', token)):
            raise ValueError('Invalid worker configuration')
        self.url = origin.rstrip('/') + '/api/strategy-library/worker/'
        self.auth = 'Bearer ' + token
        self.storage = None
        self.refresh_storage_at = 0
        self.client = build_opener(ProxyHandler({}), NoRedirect)

    def post(self, action, payload, evidence=None):
        headers = {'Authorization': self.auth}
        if evidence is None:
            body = json.dumps(payload, allow_nan=False).encode()
            headers['Content-Type'] = 'application/json'
        else:
            body = evidence
            headers.update({'Content-Type': 'application/octet-stream', 'Content-Encoding': 'gzip',
                            'X-Replay-Lease': payload['lease'], 'Content-Length': str(len(body))})
        req = Request(self.url + action, data=body, headers=headers, method='POST')
        try:
            with self.client.open(req, timeout=4 if action == 'heartbeat' else 12) as reply:
                if reply.status != 200 or reply.headers.get_content_type() != 'application/json':
                    raise ValueError('Invalid response')
                data = reply.read(MAX_RESULT + 1)
                if len(data) > MAX_RESULT:
                    raise ValueError('Oversized response')
                result = json.loads(data)
                if not isinstance(result, dict):
                    raise ValueError('Invalid response')
                return result
        except HTTPError as error:
            error.close()
            if error.code == 409:
                raise Revoked from None
            raise


def check_active(server, lease):
    # DNS and slowly trickling responses can exceed a socket timeout. Bound
    # the entire round trip so a partition cannot leave Recoil running.
    active = []
    def beat():
        try:
            active.append(server.post('heartbeat', {'lease': lease}).get('active') is True)
        except Exception:
            pass

    check = threading.Thread(target=beat, daemon=True)
    check.start()
    check.join(5)
    if active != [True]:
        raise Revoked


def fetch_cached_map(server, lease, name, stop):
    """Keep credentials in the parent. Cache misses fall back to the existing CDN path."""
    if not isinstance(name, str) or name not in MAP_SETTINGS:
        return
    folder = SANDBOX / 'public-maps'
    target = folder / (name.lower().replace(' ', '_') + '.sd7')
    if target.exists():
        return
    req = Request(server.url + 'map', data=json.dumps({'lease': lease}).encode(),
                  headers={'Authorization': server.auth, 'Content-Type': 'application/json'})
    try:
        folder.mkdir(exist_ok=True, mode=0o700)
        with server.client.open(req, timeout=6) as reply, tempfile.TemporaryDirectory(dir=folder) as tmp:
            if reply.status != 200 or reply.headers.get_content_type() != 'application/octet-stream':
                return
            archive = Path(tmp) / 'archive'
            digest = hashlib.sha256()
            size = 0
            started = last = time.monotonic()
            with archive.open('xb') as out:
                while chunk := reply.read1(256 * 1024):
                    size += len(chunk)
                    now = time.monotonic()
                    if size > 256 * 1024**2 or now - started > 180:
                        return
                    if stop.is_set():
                        raise Revoked
                    if now - last >= HEARTBEAT:
                        check_active(server, lease)
                        last = now
                    digest.update(chunk)
                    out.write(chunk)
            if digest.hexdigest() == MAP_SETTINGS[name]['sha256']:
                archive.replace(target)
    except HTTPError as error:
        error.close()
    except (OSError, ValueError):
        pass


def child(work):
    """Runs under the sanitized child environment, before downloads or playback."""
    os.nice(15)
    if hasattr(os, 'sched_setaffinity'):
        os.sched_setaffinity(0, {min(os.sched_getaffinity(0))})
    for key, cap in ((resource.RLIMIT_CPU, JOB_SECONDS), (resource.RLIMIT_FSIZE, 2 * 1024**3),
                     (resource.RLIMIT_CORE, 0)):
        _, hard = resource.getrlimit(key)
        bound = cap if hard == resource.RLIM_INFINITY else min(cap, hard)
        resource.setrlimit(key, (bound, bound))
    from autonomous import discover_jobs, observe_job, JobError
    job = json.loads((work / 'job.json').read_bytes())
    try:
        result = (discover_jobs if job['kind'] == 'discover' else observe_job)(work, job)
    except JobError as error:
        result = {'failure': error.reason}
    (work / 'result.json').write_text(json.dumps(result, allow_nan=False))


def run_group(work, job, server, stop):
    lease = job['lease']
    # No secrets (including the lease) in files or command lines.
    config = {key: job[key] for key in ('id', 'kind', 'minRating')}
    (work / 'job.json').write_text(json.dumps(config, allow_nan=False))
    env = {k: os.environ[k] for k in ('HOME', 'PATH', 'BAR_DATA_DIR', 'BAR_ENGINE_DIR')
           if k in os.environ}
    env.update(TMPDIR=str(work), OMP_NUM_THREADS='1', OPENBLAS_NUM_THREADS='1')
    check_active(server, lease)
    if stop.is_set():
        raise Revoked
    process = subprocess.Popen([sys.executable, '-B', str(Path(__file__).resolve()), '--child'],
                               cwd=work, start_new_session=True, env=env,
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.monotonic() + JOB_SECONDS
    try:
        while True:
            try:
                code = process.wait(timeout=HEARTBEAT)
                break
            except subprocess.TimeoutExpired:
                if stop.is_set():
                    raise Revoked
                if time.monotonic() >= deadline:
                    return {'failure': 'timeout'}
                if shutil.disk_usage(work).free < RESERVE:
                    return {'failure': 'storage'}
                check_active(server, lease)
                if stop.is_set():
                    raise Revoked
    finally:
        # Terminate the entire private session, including downloads, Node
        # and Recoil, before removing files or returning to idle.
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait()
    output = work / 'result.json'
    if code or not output.is_file() or output.stat().st_size > MAX_RESULT:
        return {'failure': 'worker'}
    return json.loads(output.read_bytes())


def storage_bytes(root):
    # Rapid's cache can contain hundreds of thousands of files. Walk once
    # at startup and at most every five minutes, never on every poll.
    return sum(p.stat().st_size for folder in (root, root.parent / 'public-maps')
               for p in folder.rglob('*') if not p.is_symlink() and p.is_file())


def cycle(server, root, stop):
    if shutil.disk_usage(root).free < RESERVE:
        raise OSError('Insufficient storage')
    if server.storage is None or time.monotonic() >= server.refresh_storage_at:
        server.storage = storage_bytes(root)
        server.refresh_storage_at = time.monotonic() + 300
    if stop.is_set():
        raise Revoked
    claim = server.post('claim', {'storageBytes': server.storage})
    job = claim['job']
    if job is None:
        return max(3, min(300, int(claim['pollSeconds'])))
    if job['kind'] not in ('discover', 'observe'):
        raise ValueError('Unknown job')
    lease = job['lease']
    if job['kind'] == 'observe' and claim.get('cachedMap'):
        fetch_cached_map(server, lease, claim['cachedMap'], stop)
    with tempfile.TemporaryDirectory(dir=root, prefix='lease-') as directory:
        work = Path(directory)
        result = run_group(work, job, server, stop)
        if stop.is_set():
            raise Revoked
        evidence = None
        payload = {'lease': lease}
        if 'failure' in result:
            action = 'failed'
            reason = result['failure']
            payload['reason'] = reason if re.fullmatch(r'[a-z_]{1,32}', reason) else 'worker'
        elif job['kind'] == 'discover':
            action = 'discovered'
            payload.update({k: result[k] for k in ('candidates', 'quarantine', 'reviews')})
        else:
            action = 'import'
            path = work / 'evidence.jsonl.gz'
            if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= MAX_UPLOAD:
                action = 'failed'
                payload['reason'] = 'observer'
            else:
                evidence = path.read_bytes()
        check_active(server, lease)
        if stop.is_set():
            raise Revoked
        server.post(action, payload, evidence)
        print('Replay worker:', action, flush=True)
    return 3


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument('--trusted-public-duels', required=True, action='store_true')
    parser.add_argument('--once', action='store_true', help='Poll once and finish at most one job')
    args = parser.parse_args()
    server = Server(os.environ['WITHIN_REASON_URL'], os.environ['WITHIN_REASON_REPLAY_IMPORT_TOKEN'])
    stop = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (ROOT / 'worker.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for leftover in ROOT.glob('lease-*'):
            if leftover.is_dir() and not leftover.is_symlink():
                shutil.rmtree(leftover)
        while not stop.is_set():
            try:
                delay = cycle(server, ROOT, stop)
            except Revoked:
                print('Replay worker: lease interrupted', flush=True)
                delay = 10
            except Exception as error:
                print('Replay worker: retrying after', type(error).__name__, file=sys.stderr, flush=True)
                if args.once:
                    return 1
                delay = 60
            if args.once:
                break
            stop.wait(delay)
    return 0


if __name__ == '__main__':
    os.umask(0o077)
    try:
        if sys.argv[1:] == ['--child'] and Path.cwd().parent == ROOT.resolve():
            child(Path.cwd())
        else:
            sys.exit(main())
    except Exception as error:
        sys.exit('Replay worker unavailable (' + type(error).__name__ + '). Check configuration.')
