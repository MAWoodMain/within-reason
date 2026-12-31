"""Sequential operator-only public duel batch. Retain PADL locally, upload only with --import."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from discover import arguments, discover, output_directory

HERE = Path(__file__).resolve().parent
UPLOAD_ENV = ('WITHIN_REASON_URL', 'WITHIN_REASON_REPLAY_IMPORT_TOKEN')


def launch(script, args, upload=False, failures=None):
    # Do not inherit NODE_OPTIONS, operator credentials or host configuration.
    allowed = ('PATH', *UPLOAD_ENV) if upload else ('PATH', 'HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME')
    try:
        result = subprocess.run(
            ['node', str(script), *args], cwd=HERE.parents[1],
            env={key: os.environ[key] for key in allowed if key in os.environ},
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=300, check=False)
        code = result.returncode
    except subprocess.TimeoutExpired:
        code = None
    if failures is not None and code != 0:
        reason = {20: 'desync', 21: 'lua_error', 22: 'fatal', None: 'timeout'}.get(code, 'other')
        failures[reason] = failures.get(reason, 0) + 1
    return code == 0


def collect(args, out):
    observed = imported = 0
    failures = {}
    with tempfile.TemporaryDirectory(dir=out) as temp:
        private = Path(temp)
        counts = discover(args, private)
        for number in range(1, counts['accepted'] + 1):
            base = private / f'duel-{number}'
            padl = out / f'duel-{number}.jsonl.gz'
            if not launch(HERE / 'observe.mjs', ['--trusted-public-duel', base.with_suffix('.sdfz'),
                                                 base.with_suffix('.json'), padl], failures=failures):
                continue
            observed += 1
            if args.upload and launch(HERE.parent / 'strategy-library.mjs', ['import', padl], upload=True):
                imported += 1
    return dict(**counts, observation_failures=failures, observed=observed, imported=imported)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument('--trusted-public-duels', action='store_true', required=True,
                        help='Run the trusted operator observer against public replays')
    parser.add_argument('--import', dest='upload', action='store_true',
                        help='Send each successful PADL stream to the configured strategy library')
    args = arguments(parser)
    if args.upload and not all(os.getenv(key) for key in UPLOAD_ENV):
        parser.error('Import requires WITHIN_REASON_URL and WITHIN_REASON_REPLAY_IMPORT_TOKEN')
    out = output_directory()
    counts = collect(args, out)
    print(json.dumps(dict(directory=str(out), **counts)))
    return 0 if counts['imported' if args.upload else 'observed'] == args.count else 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except ImportError:
        sys.exit("Install DuckDB 1.5.2 in the worker environment.")
    except Exception as error:
        sys.exit(f"Public replay batch failed ({type(error).__name__}). Check worker dependencies.")
