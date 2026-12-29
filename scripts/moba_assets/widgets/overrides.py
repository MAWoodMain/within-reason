"""Reproduce the MOBA widgets from a pinned BAR package and a reviewable patch."""

import argparse
import difflib
import gzip
import hashlib
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
WIDGETS = ROOT / "mutators/moba-rift/luaui/widgets"
PATCH = HERE / "overrides.patch"
sys.path.insert(0, str(ROOT / "scripts"))
from rapid_package import rapid_files  # noqa: E402

# Beyond All Reason test-32279-1d0dc3b, Rapid 7f73e4132643185b0fc9d98c44b5b45c
UPSTREAM = {
    "gui_advplayerslist.lua": "167434ea9bfc6e6a62b603d5e96f3572ab9942a8d2654f4f05f423c7f7305846",
    "gui_advplayerslist_unittotals.lua": "28cddc70b8ebb0303ab98c5fb688405b1e3b1f4bde0a6575e78c39a761b2f754",
    "gui_chat.lua": "db5fbf30d3e1e8e2cfa159e109b84a548b4f69d597d30866cbc212822996152a",
}


def apply(folder, patch, reverse=False):
    cmd = ["git", "apply", "--no-index", "--whitespace=nowarn"]
    if reverse:
        cmd.append("--reverse")
    subprocess.run(cmd, cwd=folder, input=patch, check=True)


def diff(folder):
    lines = []
    for name in UPSTREAM:
        lines.extend(difflib.unified_diff(
            (folder / name).read_text(encoding="utf-8").splitlines(True),
            (WIDGETS / name).read_text(encoding="utf-8").splitlines(True),
            "a/" + name, "b/" + name,
        ))
    return "".join(lines).encode()


def verify(folder, package, refresh, rebuild):
    # All patch operations happen in the temporary directory. Neither command
    # mode writes to the source package or the user's pool.
    if package:
        files = dict(rapid_files(package))
        for name in UPSTREAM:
            source = files["luaui/widgets/" + name]
            (folder / name).write_bytes(gzip.decompress(source.read_bytes()))
    else:
        # CI can recover the pristine sources without having a BAR installation.
        for name in UPSTREAM:
            (folder / name).write_bytes((WIDGETS / name).read_text(encoding="utf-8").encode())
        apply(folder, PATCH.read_bytes(), reverse=True)

    for name, expected in UPSTREAM.items():
        actual = hashlib.sha256((folder / name).read_bytes()).hexdigest()
        if actual != expected:
            raise ValueError(f"Unexpected BAR widget revision for {name} ({actual})")

    patch = diff(folder) if refresh else PATCH.read_bytes()
    apply(folder, patch)
    if rebuild:
        for name in UPSTREAM:
            (WIDGETS / name).write_bytes((folder / name).read_bytes())
    elif diff(folder):
        raise ValueError("Packaged widgets differ from patched BAR sources")
    if refresh:
        PATCH.write_bytes(patch)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", type=Path, help="BAR Rapid .sdp package to use as the read-only base")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--refresh", action="store_true", help="Regenerate the patch from the packaged widgets")
    group.add_argument("--rebuild", action="store_true", help="Overwrite the three bundled widgets from the patch")
    args = parser.parse_args()
    if (args.refresh or args.rebuild) and not args.package:
        parser.error("Provide --package for a refresh or rebuild")
    with TemporaryDirectory() as tmp:
        verify(Path(tmp), args.package, args.refresh, args.rebuild)
    print("MOBA widget overrides verified")
