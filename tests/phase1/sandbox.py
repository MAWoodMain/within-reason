"""Isolated sandbox setup helper for Phase 1 tests.

Creates an isolated directory tree under ``sandbox_dir`` so Recoil binaries
write ``springsettings.cfg``, ``infolog.txt``, caches, and logs strictly inside
``write_dir``, while symlinking large read-only BAR assets (``maps``,
``packages``, ``pool``, ``rapid``, and ``AI``) from ``bar_data_dir``.
"""

from __future__ import annotations

import os
import shutil
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINE_REL_DIR = Path("engine") / "recoil_2026.09.03"
PATCHED_DEDICATED_BIN = REPO_ROOT / "engine-patch" / "build" / "spring-dedicated"


@dataclass(frozen=True)
class SandboxPaths:
    demo_copy: Path
    write_dir: Path
    headless_bin: Path
    dedicated_bin: Path


def _ensure_symlink(link_path: Path, target_path: Path) -> None:
    resolved_target = target_path.resolve()
    if link_path.is_symlink():
        if link_path.resolve() == resolved_target:
            return
        link_path.unlink()
    elif link_path.exists():
        raise FileExistsError(f"Refusing to overwrite non-symlink path: {link_path}")
    os.symlink(resolved_target, link_path, target_is_directory=resolved_target.is_dir())


def create_isolated_env(
    sandbox_dir: Path,
    bar_data_dir: Path,
    demo_src: Path,
    dedicated_bin: Path | None = None,
) -> SandboxPaths:
    """Create an isolated sandbox environment for running Recoil binaries.

    Never writes to ``bar_data_dir``. Copies ``demo_src`` into
    ``sandbox_dir/demos/`` and symlinks read-only data directories into
    ``sandbox_dir/write/``.
    """
    sandbox_dir = Path(sandbox_dir).resolve()
    bar_data_dir = Path(bar_data_dir).resolve()
    demo_src = Path(demo_src).resolve()

    if not bar_data_dir.is_dir():
        raise FileNotFoundError(f"BAR data directory not found: {bar_data_dir}")
    if not demo_src.is_file():
        raise FileNotFoundError(f"Demo file not found: {demo_src}")

    demos_dir = sandbox_dir / "demos"
    write_dir = sandbox_dir / "write"
    demos_dir.mkdir(parents=True, exist_ok=True)
    write_dir.mkdir(parents=True, exist_ok=True)

    demo_copy = demos_dir / demo_src.name
    shutil.copy2(demo_src, demo_copy)

    for subdir in ("maps", "packages", "pool", "rapid"):
        src = bar_data_dir / subdir
        if src.exists():
            _ensure_symlink(write_dir / subdir, src)

    engine_dir = bar_data_dir / ENGINE_REL_DIR
    ai_src = engine_dir / "AI"
    if ai_src.exists():
        _ensure_symlink(write_dir / "AI", ai_src)

    settings_path = write_dir / "springsettings.cfg"
    if not settings_path.exists():
        settings_path.touch()

    headless_bin = engine_dir / "spring-headless"
    if dedicated_bin is not None:
        resolved_dedicated = Path(dedicated_bin).resolve()
    elif PATCHED_DEDICATED_BIN.exists():
        resolved_dedicated = PATCHED_DEDICATED_BIN
    else:
        resolved_dedicated = engine_dir / "spring-dedicated"

    return SandboxPaths(
        demo_copy=demo_copy,
        write_dir=write_dir,
        headless_bin=headless_bin,
        dedicated_bin=resolved_dedicated,
    )
