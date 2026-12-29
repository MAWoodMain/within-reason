"""Install the offline Linux operator app and read-only diagnostics CLI for this user."""
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import tkinter  # Verify the operator GUI dependency before changing anything.

SRC = Path(__file__).resolve().parent
ROOT = SRC.parents[1]


def write(path, data, mode):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        os.fchmod(f.fileno(), mode)
    os.replace(f.name, path)


def install(home):
    os.umask(0o077)
    app = home / ".local/lib/within-reason/campaign-review"
    commands = home / ".local/bin"
    desktop = home / ".local/share/applications"
    for path in (app, commands, desktop):
        path.mkdir(parents=True, exist_ok=True)
    if app.is_symlink() or app.stat().st_uid != os.getuid():
        raise ValueError("Unsafe application directory")
    app.chmod(0o700)
    # Install a fixed copy. Future branch changes cannot run against private inputs.
    bundle = subprocess.check_output([
        ROOT / "node_modules/.bin/esbuild", SRC / "input.ts", "--bundle", "--format=esm",
        "--platform=node", "--target=node22", "--log-level=error"
    ], cwd=ROOT)
    write(app / "input.mjs", bundle, 0o600)
    for name in ("review_store.py", "window.py", "read.mjs"):
        write(app / name, (SRC / name).read_bytes(), 0o600)
    write(app / "icon.png", (ROOT / "web/public/icon-192.png").read_bytes(), 0o600)
    # Neither entry point needs the operator's shell profile or server credentials.
    launcher = f"""#!/usr/bin/python3 -I
import sys
sys.dont_write_bytecode = True
sys.path.insert(0, {str(app)!r})
from window import main
main()
"""
    reader = f"""#!/bin/sh
exec /usr/bin/env -i HOME={shlex.quote(str(home))} /usr/bin/node {shlex.quote(str(app / 'read.mjs'))} "$@"
"""
    write(commands / "wr-prepare-review", launcher.encode(), 0o700)
    write(commands / "wr-match-review", reader.encode(), 0o700)
    write(app / "live.mjs", (SRC / "live.mjs").read_bytes(), 0o600)
    live = (SRC / "launcher.py").read_text() + f"\nlaunch(Path({str(home)!r}))\n"
    write(commands / "wr-campaign-replays", live.encode(), 0o700)
    entry = f"""[Desktop Entry]
Type=Application
Name=Within Reason Campaign Review
Comment=Review a Last Toll match bundle and approve an offline balance report
Exec="{commands / 'wr-prepare-review'}"
Icon={app / 'icon.png'}
Categories=Game;StrategyGame;
Terminal=false
"""
    write(desktop / "within-reason-campaign-review.desktop", entry.encode(), 0o600)


if __name__ == "__main__":
    if not sys.platform.startswith("linux") or not shutil.which("/usr/bin/node"):
        sys.exit("Requires Linux with /usr/bin/node (22 or later).")
    install(Path.home())
    print("Installed Within Reason Campaign Review, wr-match-review and wr-campaign-replays for this user.")
