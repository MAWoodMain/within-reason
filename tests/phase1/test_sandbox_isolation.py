import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import sandbox


def _make_fake_bar_data(root: Path) -> tuple[Path, Path]:
    bar_data = root / "bar_data"
    for sub in ("maps", "packages", "pool", "rapid", "demos"):
        (bar_data / sub).mkdir(parents=True)
    (bar_data / "maps" / "test_map.sd7").write_bytes(b"map-bytes")
    (bar_data / "packages" / "pkg.sdp").write_bytes(b"pkg-bytes")

    engine_dir = bar_data / "engine" / "recoil_2026.09.03"
    (engine_dir / "AI" / "Skirmish" / "BARb").mkdir(parents=True)
    (engine_dir / "AI" / "Skirmish" / "BARb" / "AIInfo.lua").write_text("-- barb\n")

    headless = engine_dir / "spring-headless"
    headless.write_text("#!/bin/sh\n")
    headless.chmod(0o755)

    dedicated = engine_dir / "spring-dedicated"
    dedicated.write_text("#!/bin/sh\n")
    dedicated.chmod(0o755)

    (bar_data / "springsettings.cfg").write_text("OriginalSetting = 1\n")
    (bar_data / "infolog.txt").write_text("original infolog\n")

    demo_src = bar_data / "demos" / "sample_match.sdfz"
    demo_src.write_bytes(b"fake-sdfz-payload")
    return bar_data, demo_src


def test_sandbox_copies_demo_and_never_modifies_bar_dir(tmp_path: Path):
    bar_data, demo_src = _make_fake_bar_data(tmp_path)
    sandbox_dir = tmp_path / "sandbox"

    bar_stat_before = bar_data.stat().st_mtime_ns
    demo_stat_before = demo_src.stat().st_mtime_ns
    settings_before = (bar_data / "springsettings.cfg").read_text()
    infolog_before = (bar_data / "infolog.txt").read_text()

    paths = sandbox.create_isolated_env(sandbox_dir, bar_data, demo_src)

    # Returned SandboxPaths fields
    assert paths.demo_copy == sandbox_dir / "demos" / demo_src.name
    assert paths.demo_copy.is_file()
    assert not paths.demo_copy.is_symlink()
    assert paths.demo_copy.read_bytes() == b"fake-sdfz-payload"

    assert paths.write_dir.is_dir()
    assert sandbox_dir in paths.write_dir.parents or paths.write_dir == sandbox_dir
    assert paths.headless_bin == bar_data / "engine" / "recoil_2026.09.03" / "spring-headless"
    assert paths.dedicated_bin.name == "spring-dedicated"

    # Read-only asset symlinks exist inside write_dir
    for name in ("maps", "packages", "pool", "rapid"):
        link = paths.write_dir / name
        assert link.is_symlink(), f"{name} must be symlinked into write_dir"
        assert link.resolve() == (bar_data / name).resolve()

    ai_link = paths.write_dir / "AI"
    assert ai_link.is_symlink()
    assert ai_link.resolve() == (bar_data / "engine" / "recoil_2026.09.03" / "AI").resolve()

    # springsettings.cfg and infolog.txt must NOT be symlinks to bar_data
    local_settings = paths.write_dir / "springsettings.cfg"
    assert local_settings.exists()
    assert not local_settings.is_symlink()
    local_infolog = paths.write_dir / "infolog.txt"
    assert not local_infolog.is_symlink()

    # Mutating demo_copy or writing inside write_dir leaves bar_data untouched
    paths.demo_copy.write_bytes(b"mutated")
    local_settings.write_text("SandboxSetting = 2\n")
    local_infolog.write_text("sandbox log\n")

    assert demo_src.read_bytes() == b"fake-sdfz-payload"
    assert bar_data.stat().st_mtime_ns == bar_stat_before
    assert demo_src.stat().st_mtime_ns == demo_stat_before
    assert (bar_data / "springsettings.cfg").read_text() == settings_before
    assert (bar_data / "infolog.txt").read_text() == infolog_before


def test_sandbox_is_idempotent_on_rerun(tmp_path: Path):
    bar_data, demo_src = _make_fake_bar_data(tmp_path)
    sandbox_dir = tmp_path / "sandbox"

    first = sandbox.create_isolated_env(sandbox_dir, bar_data, demo_src)
    second = sandbox.create_isolated_env(sandbox_dir, bar_data, demo_src)

    assert first.demo_copy == second.demo_copy
    assert first.write_dir == second.write_dir
    for name in ("maps", "packages", "pool", "rapid", "AI"):
        assert (second.write_dir / name).is_symlink()
