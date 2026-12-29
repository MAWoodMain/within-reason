"""Create an independent key. Only its verifier goes to the server."""
import hashlib
import os
from pathlib import Path
import re
import secrets
import sys
from urllib.parse import urlsplit

from launcher import read_private

def pair(home, origin=None):
    base = home / '.config/within-reason/diagnostics'
    base.mkdir(exist_ok=True, parents=True, mode=0o700)
    if base.is_symlink() or base.stat().st_uid != os.getuid() or base.stat().st_mode & 0o077:
        raise ValueError()
    saved = base / 'origin'
    if not saved.exists() and origin:
        url = urlsplit(origin)
        if (url.scheme != 'https' or not url.hostname or url.username or url.password or
                url.path not in ('', '/') or url.query or url.fragment):
            raise ValueError()
        with saved.open('x', encoding='ascii') as out:
            out.write(origin)
    if not read_private(saved) or (origin and read_private(saved) != origin):
        raise ValueError()
    path = base / 'campaign.token'
    if not path.exists():
        with path.open('x', encoding='ascii') as out:
            out.write(secrets.token_hex(32))
    token = read_private(path)
    if not re.fullmatch('[0-9a-f]{64}', token):
        raise ValueError()
    return hashlib.sha256(token.encode('ascii')).hexdigest()

if __name__ == '__main__':
    os.umask(0o077)
    try:
        print('WITHIN_REASON_CAMPAIGN_REVIEW_KEY_SHA256=' + pair(Path.home(), os.getenv('WITHIN_REASON_URL')))
    except (ValueError, OSError):
        sys.exit('Check private directory permissions and the configured HTTPS origin.')
