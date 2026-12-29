#!/usr/bin/python3 -I
"""Keep the campaign credential in the installed reader's isolated environment."""
import os
from pathlib import Path
import stat
import sys

def read_private(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'r', encoding='ascii') as stream:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or
                info.st_mode & 0o077 or info.st_nlink != 1 or info.st_size > 2048):
            raise ValueError()
        return stream.read().strip()

def launch(home):
    base = home / '.config/within-reason/diagnostics'
    app = home / '.local/lib/within-reason/campaign-review/live.mjs'
    env = {}
    if sys.argv[1:] != ['--help']:
        try:
            env['WITHIN_REASON_URL'] = read_private(base / 'origin')
            env['WITHIN_REASON_CAMPAIGN_REVIEW_TOKEN'] = read_private(base / 'campaign.token')
        except (ValueError, OSError):
            sys.exit('Campaign review is not paired on this computer.')
    os.execve('/usr/bin/node', ['node', str(app), *sys.argv[1:]], env)
