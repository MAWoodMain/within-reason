"""Read installed assets or seed a dedicated private Linux worker cache."""
import hashlib
import os
from pathlib import Path
import platform
import subprocess

from discover import SANDBOX

ENGINE = '2026.09.03'
# Same Linux x86-64 release pinned by desktop/lib/install.cjs.
ENGINE_HASH = 'f4323cce98b522047f38019974ac4d6ee57df4c8ed1ef3a406f7b8a99813a205'
BINS = {
    'spring-headless': '0c7d8279577d1541e88f2bf7495418b0d1acfd2743c67e6bbf54a7430fd75948',
    'pr-downloader': 'cb11f3ce27b2188b3399d470d774d56ae2198ad5161af9d0b90440949e79f4dc',
}
# Reviewed Rapid package name and SHA-256 of the compressed manifest.
PACKAGES = {
    '32018-ad135b9': ('0da56b6f113ffc0f020a35ba05e387e5', '3590b892a4ea4aa0276e625072e6a690ff4781a476cb90462f444478667d2bf3'),
    '32071-e1cbffe': ('1fc9fa2b7dea1562a1d6839cdd92ef49', 'c0152ad464a16c571874dba36d37e5ad04b81ed8443b8d01194bf2ef980db031'),
    '32235-f9206a9': ('2551e97f3b3a997433acc342ad707dc0', 'a8c80665e2f527fb25a083522c36bb130246d727f1599877d9754b6d05dce805'),
    '32159-bd98fc0': ('3b34b33c9fa1378918274e65f5d2786a', '46ddee318872527a6d99f30123ab9194b503f265558eb528683eb2ddd097ca14'),
    '32279-1d0dc3b': ('7f73e4132643185b0fc9d98c44b5b45c', 'e5a59a494e87d23280bd4b957abc3a4cc5ecbb9abe58763f89dcecde664c0db7'),
    '32317-cc6cdd6': ('b7e5a4c260457fe1eabb4b17b2e67034', 'c9601e7176656284def14514fc8f1400c54d577842463ce021ce0b19656a6162'),
}


def verified(path, digest):
    if not path.is_file():
        return False
    with path.open('rb') as src:
        return hashlib.file_digest(src, 'sha256').hexdigest() == digest


def run(work, *args):
    # No shell, operator credentials, user config or writes into installed BAR.
    env = dict(PATH=os.environ['PATH'], HOME=str(work), TMPDIR=str(work), LANG='C',
               PRD_HTTP_SEARCH_URL='https://files-cdn.beyondallreason.dev/find',
               PRD_RAPID_USE_STREAMER='false',
               PRD_RAPID_REPO_MASTER='https://repos-cdn.beyondallreason.dev/repos.gz')
    subprocess.run(args, env=env, cwd=work, check=True, timeout=420, stdin=subprocess.DEVNULL,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def engine_ready(folder):
    return all(verified(folder / name, digest) for name, digest in BINS.items())


def engine_folder(work, cache, installed):
    if platform.system() != 'Linux' or platform.machine() != 'x86_64':
        raise ValueError('Unsupported worker platform')
    if installed and engine_ready(installed):
        return installed
    folder = cache / ('recoil_' + ENGINE)
    if engine_ready(folder):
        return folder
    archive = work / 'engine.7z'
    url = ('https://github.com/beyond-all-reason/RecoilEngine/releases/download/'
           f'{ENGINE}/recoil_{ENGINE}_amd64-linux.7z')
    run(work, 'curl', '--disable', '--fail', '--location', '--proto', '=https',
        '--proto-redir', '=https', '--max-redirs', '4', '--max-time', '180',
        '--max-filesize', '33025734', '--output', archive, url)
    if not verified(archive, ENGINE_HASH):
        raise ValueError('Unreviewed engine')
    extracted = work / 'engine'
    run(work, '7z', 'x', archive, '-o' + str(extracted), '-y')
    if not engine_ready(extracted):
        raise ValueError('Incomplete engine')
    for binary in BINS:
        (extracted / binary).chmod(0o700)
    if folder.exists():
        folder.rename(work / 'invalid-engine')
    extracted.rename(folder)
    return folder


def assets(work, version):
    build = version.removeprefix('Beyond All Reason test-')
    name, digest = PACKAGES[build]
    relative = Path('packages') / (name + '.sdp')
    cache = SANDBOX / 'autonomous' / 'assets'
    cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not cache.resolve().is_relative_to(SANDBOX.resolve()):
        raise ValueError('Unsafe asset cache')
    installed = Path(os.environ['BAR_DATA_DIR']).resolve() if os.getenv('BAR_DATA_DIR') else None
    engine = Path(os.environ['BAR_ENGINE_DIR']).resolve() if os.getenv('BAR_ENGINE_DIR') else None
    if not engine and installed:
        engine = installed / 'engine' / ('recoil_' + ENGINE)
    engine = engine_folder(work, cache, engine)
    if installed and verified(installed / relative, digest):
        return installed, engine
    # An interrupted download can leave the manifest present with missing
    # pool blobs. Only a completed validation promotes the cache entry.
    ready = cache / (name + '.ready')
    if not ready.exists() or not verified(cache / relative, digest):
        pr = engine / 'pr-downloader'
        args = [pr, '--filesystem-writepath', cache]
        run(work, *args, '--download-game', version)
        if not verified(cache / relative, digest):
            raise ValueError('Unreviewed game')
        run(work, *args, '--validate-sdp', cache / relative)
        ready.touch(mode=0o600)
    return cache, engine
