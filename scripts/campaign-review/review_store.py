"""Offline operator side. The diagnostics reader has no dependency on this module."""
import base64
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import tempfile
import time
import zipfile

APP = Path(__file__).resolve().parent
STORE = Path.home() / ".local/state/within-reason/campaign-reviews"
MIB = 1024 * 1024
LIFETIME = 24 * 60 * 60 * 1000
REF = re.compile(r"[0-9a-f]{16}")


def _member(archive, name, cap):
    # Only read the named member into memory. Never extract files from the ZIP.
    try:
        info = archive.getinfo(name)
    except KeyError:
        return None
    if info.file_size > cap or info.compress_type not in (zipfile.ZIP_DEFLATED, zipfile.ZIP_STORED):
        raise ValueError("Unsupported bundle member")
    with archive.open(info) as src:
        data = src.read(cap + 1)
    if len(data) != info.file_size:
        raise ValueError("Incomplete bundle member")
    return data


def _rows(raw):
    rows = []
    for line in (raw or b"").splitlines():
        if line.strip():
            if len(rows) >= 1000:
                raise ValueError("Too many feedback rows")
            rows.append(json.loads(line))
    return rows


def load_bundle(path):
    """Return the public projection and separate local-only operator notes."""
    source = Path(path)
    if source.suffix.lower() != ".zip" or not source.is_file() or source.stat().st_size > 128 * MIB:
        raise ValueError("Select a match bundle ZIP under 128 MiB.")
    with zipfile.ZipFile(source) as archive:
        names = archive.namelist()
        if len(names) > 16 or len(set(names)) != len(names):
            raise ValueError("Unexpected bundle layout")
        data = {
            "meta": json.loads(_member(archive, "meta.json", MIB) or b"null"),
            "telemetry": json.loads(_member(archive, "telemetry.json", 2*MIB) or b"null"),
            "reports": _rows(_member(archive, "reports.jsonl", 2*MIB)),
            "interviews": _rows(_member(archive, "interviews.jsonl", MIB)),
        }
        if "match.sdfz" in names and archive.getinfo("match.sdfz").file_size <= 16*MIB:
            data["replay"] = base64.b64encode(_member(archive, "match.sdfz", 16*MIB)).decode("ascii")
    result = subprocess.run(
        ["/usr/bin/node", "--max-old-space-size=384", str(APP / "input.mjs")],
        input=json.dumps(data, ensure_ascii=False).encode(), env={}, cwd=APP,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30,
    )
    if result.returncode:
        raise ValueError("Cannot read this campaign bundle.")
    return json.loads(result.stdout)


def _directory():
    STORE.mkdir(mode=0o700, parents=True, exist_ok=True)
    attrs = STORE.lstat()
    if (not stat.S_ISDIR(attrs.st_mode) or attrs.st_uid != os.getuid()
            or stat.S_IMODE(attrs.st_mode) != 0o700):
        raise PermissionError("Review directory must be private.")


def _now():
    return time.time_ns() // 1_000_000


def list_reviews():
    _directory()
    rows = []
    for path in STORE.glob("*.json"):
        if not REF.fullmatch(path.stem):
            continue
        try:
            attrs = path.lstat()
            if (not stat.S_ISREG(attrs.st_mode) or attrs.st_uid != os.getuid()
                    or attrs.st_mode & 0o077 or attrs.st_size > 2*MIB):
                continue
            data = json.loads(path.read_bytes())
            if data.get("version") != 1:
                continue
            if data["expiresAt"] <= _now():
                path.unlink()
            else:
                rows.append({"ref": path.stem, "mission": int(data["review"]["mission"])})
        except (OSError, AttributeError, ValueError, TypeError, KeyError):
            continue
    return rows


def publish(review, notes):
    # Deliberately never accept the full parser response or its privateNotes.
    if not isinstance(review, dict) or "mission" not in review or "privateNotes" in review:
        raise ValueError("Expected a reviewed campaign run.")
    if not isinstance(notes, str) or len(notes) > 2000:
        raise ValueError("Shorten reviewed feedback to 2,000 characters.")
    list_reviews()
    data = json.dumps({"version": 1, "expiresAt": _now() + LIFETIME,
                       "feedback": notes.strip(), "review": review},
                      allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode()
    if len(data) > 2*MIB:
        raise ValueError("Review is too large.")
    ref = secrets.token_hex(8)
    with tempfile.NamedTemporaryFile(dir=STORE) as tmp:
        tmp.write(data)
        tmp.flush()
        os.link(tmp.name, STORE / (ref + ".json"))
    return ref


def revoke(ref):
    if not REF.fullmatch(ref):
        raise ValueError("Invalid review reference.")
    _directory()
    (STORE / (ref + ".json")).unlink(missing_ok=True)
