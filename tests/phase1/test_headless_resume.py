"""End-to-end headless multi-client replay-to-live resume tests (Phase 1, Task 4).

Launches the patched ``spring-dedicated`` server in ``--resume-demo`` mode
against a sandboxed copy of a real BAR ``2026.09.03`` replay and connects two
stock ``spring-headless`` clients (Alice -> playerNum 0, Bob -> playerNum 1).

Verifies:
1. Both clients connect via fresh passwords into remapped ``playerNum``s.
2. Server emits ``STATE=WAITING_FOR_CLIENTS``, ``STATE=REPLAYING_DEMO``,
   ``STATE=SYNC_BARRIER`` (with matching sync checksums), ``PLAYERNAME_UPDATE``,
   and ``STATE=LIVE``.
3. Alice's unsynced test widget issues a real live unit order after ``STATE=LIVE``,
   and both clients advance 300+ live frames post-``T`` with matching sync
   checksums, swapped names applied, and zero desyncs.
4. Host BAR data directory mtimes remain completely untouched.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sandbox

REPO_ROOT = Path(__file__).resolve().parents[2]
BAR_DATA_DIR = Path.home() / ".var/app/info.beyondallreason.bar/data"
BAR_STATE_DIR = Path.home() / ".local/state/Beyond All Reason"
DEMO_FIXTURE = (
    BAR_DATA_DIR
    / "demos"
    / "2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz"
)
RESIGN_DEMO_FIXTURE = (
    BAR_DATA_DIR
    / "demos"
    / "2026-12-06_15-06-28-111_Supreme Isthmus v2.1_2026.09.03.sdfz"
)
SANDBOX_ROOT = REPO_ROOT / ".test-sandbox" / "headless_resume"

ALICE_SLOT = 0
ALICE_TEAM = 0
ALICE_NAME = "TestSwappedAlice"
ALICE_PASS = "resume_pw_alice_001"

BOB_SLOT = 1
BOB_TEAM = 1
BOB_NAME = "TestSwappedBob"
BOB_PASS = "resume_pw_bob_002"

POST_LIVE_FRAMES = 300


def _pick_free_udp_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _snapshot_bar_mtimes(bar_dir: Path, demo_file: Path) -> dict[str, int]:
    paths = [
        bar_dir,
        bar_dir / "demos",
        bar_dir / "maps",
        bar_dir / "packages",
        bar_dir / "pool",
        bar_dir / "rapid",
        bar_dir / "engine" / "recoil_2026.09.03",
        demo_file,
    ]
    snap: dict[str, int] = {}
    for p in paths:
        if p.exists():
            snap[str(p)] = p.stat().st_mtime_ns
    for f in ("springsettings.cfg", "infolog.txt"):
        fp = bar_dir / f
        if fp.exists():
            snap[str(fp)] = fp.stat().st_mtime_ns
    if BAR_STATE_DIR.exists():
        snap[str(BAR_STATE_DIR)] = BAR_STATE_DIR.stat().st_mtime_ns
        for child in BAR_STATE_DIR.iterdir():
            snap[str(child)] = child.stat().st_mtime_ns
    return snap


def _link_engine_base_assets(write_dir: Path, bar_data_dir: Path) -> None:
    """Symlink read-only engine base/fonts/luaui files needed under --isolation-dir."""
    engine_dir = bar_data_dir / sandbox.ENGINE_REL_DIR
    for name in ("base", "fonts", "luaui.lua", "cmdcolors.txt", "ctrlpanel.txt"):
        src = engine_dir / name
        if src.exists():
            dst = write_dir / name
            if dst.is_symlink():
                dst.unlink()
            elif dst.exists():
                continue
            os.symlink(src.resolve(), dst, target_is_directory=src.is_dir())


def _write_client_settings(write_dir: Path) -> None:
    settings = write_dir / "springsettings.cfg"
    settings.write_text(
        "\n".join(
            [
                "LogFlush = 1",
                "LuaUI = 1",
                "RecordDemo = 0",
                "HangTimeout = 60",
                "InitialNetworkTimeout = 60",
                "NetworkTimeout = 60",
                "ReconnectTimeout = 60",
                "",
            ]
        ),
        encoding="utf-8",
    )


def _write_server_settings(write_dir: Path) -> None:
    settings = write_dir / "springsettings.cfg"
    settings.write_text(
        "\n".join(
            [
                "LogFlush = 1",
                "ServerRecordDemos = 0",
                "InitialNetworkTimeout = 60",
                "NetworkTimeout = 60",
                "ReconnectTimeout = 60",
                "",
            ]
        ),
        encoding="utf-8",
    )


def _write_client_script(path: Path, port: int, name: str, password: str) -> None:
    path.write_text(
        "\n".join(
            [
                "[GAME]",
                "{",
                "    HostIP=127.0.0.1;",
                f"    HostPort={port};",
                "    IsHost=0;",
                f"    MyPlayerName={name};",
                f"    MyPasswd={password};",
                "}",
                "",
            ]
        ),
        encoding="utf-8",
    )


def _install_alice_widget(write_dir: Path, target_frame: int, end_frame: int) -> None:
    widgets_dir = write_dir / "LuaUI" / "Widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    widget_code = f"""
function widget:GetInfo()
    return {{
        name = "BarResumeTestAliceOrder",
        desc = "Issues a live unit order after resume handoff and reports post-T progress",
        author = "bar-resume",
        date = "2026",
        license = "GPL v2",
        layer = 0,
        enabled = true,
    }}
end

local TARGET_FRAME = {target_frame}
local END_FRAME = {end_frame}
local orderIssued = false
local reportedDone = false

function widget:GameFrame(f)
    if (not orderIssued) and f >= (TARGET_FRAME + 5) then
        local myTeam = Spring.GetMyTeamID()
        local units = Spring.GetTeamUnits(myTeam) or {{}}
        local orderedUnit = -1
        if #units > 0 then
            orderedUnit = units[1]
            local x, y, z = Spring.GetUnitPosition(orderedUnit)
            if x and y and z then
                Spring.GiveOrderToUnit(orderedUnit, CMD.MOVE, {{x + 64, y, z + 64}}, {{}})
            else
                Spring.GiveOrderToUnit(orderedUnit, CMD.STOP, {{}}, {{}})
            end
        end
        Spring.SendCommands("say [BarResumeTest] live order at frame " .. tostring(f))
        local myName = Spring.GetPlayerInfo(Spring.GetMyPlayerID())
        Spring.Echo("[BarResumeWidget] LIVE_ORDER_ISSUED frame=" .. tostring(f)
            .. " unit=" .. tostring(orderedUnit)
            .. " myName=" .. tostring(myName))
        orderIssued = true
    end

    if (not reportedDone) and f >= END_FRAME then
        local aliceName = Spring.GetPlayerInfo({ALICE_SLOT})
        local bobName = Spring.GetPlayerInfo({BOB_SLOT})
        local checksum = Spring.GetPrevFrameSyncChecksum and Spring.GetPrevFrameSyncChecksum() or 0
        Spring.Echo("[BarResumeWidget] LIVE_FRAME_REACHED frame=" .. tostring(f)
            .. " aliceName=" .. tostring(aliceName)
            .. " bobName=" .. tostring(bobName)
            .. " checksum=" .. tostring(checksum))
        reportedDone = true
    end
end
"""
    (widgets_dir / "bar_resume_test_alice.lua").write_text(widget_code, encoding="utf-8")


def _install_bob_widget(write_dir: Path, end_frame: int) -> None:
    widgets_dir = write_dir / "LuaUI" / "Widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    widget_code = f"""
function widget:GetInfo()
    return {{
        name = "BarResumeTestBobObserver",
        desc = "Observes swapped names and post-T live frame progress",
        author = "bar-resume",
        date = "2026",
        license = "GPL v2",
        layer = 0,
        enabled = true,
    }}
end

local END_FRAME = {end_frame}
local reportedDone = false

function widget:GameFrame(f)
    if (not reportedDone) and f >= END_FRAME then
        local aliceName = Spring.GetPlayerInfo({ALICE_SLOT})
        local bobName = Spring.GetPlayerInfo({BOB_SLOT})
        local checksum = Spring.GetPrevFrameSyncChecksum and Spring.GetPrevFrameSyncChecksum() or 0
        Spring.Echo("[BarResumeObserver] LIVE_FRAME_REACHED frame=" .. tostring(f)
            .. " aliceName=" .. tostring(aliceName)
            .. " bobName=" .. tostring(bobName)
            .. " checksum=" .. tostring(checksum))
        reportedDone = true
    end
end
"""
    (widgets_dir / "bar_resume_test_bob.lua").write_text(widget_code, encoding="utf-8")


def _terminate_process(proc: subprocess.Popen[str] | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    try:
        proc.terminate()
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)


def _read_text_safe(path: Path) -> str:
    if not path.is_file():
        return ""
    return path.read_text(encoding="utf-8", errors="replace")


def _assert_no_desyncs(label: str, text: str) -> None:
    desync_patterns = [
        r"Sync error for",
        r"\[DESYNC WARNING\]",
        r"\[BarResume\]\s+DESYNC",
        r"Desync detected",
    ]
    for pat in desync_patterns:
        matches = re.findall(pat, text, flags=re.IGNORECASE)
        assert not matches, f"Desync detected in {label} (pattern {pat!r}): {matches}"


@pytest.mark.parametrize("target_frame", [1800, 9000])
def test_headless_two_client_resume_zero_desyncs(target_frame: int):
    if not DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture not found: {DEMO_FIXTURE}")

    bar_mtimes_before = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)

    run_dir = SANDBOX_ROOT / f"frame_{target_frame}"
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)

    server_env = sandbox.create_isolated_env(run_dir / "server", BAR_DATA_DIR, DEMO_FIXTURE)
    alice_env = sandbox.create_isolated_env(run_dir / "alice", BAR_DATA_DIR, DEMO_FIXTURE)
    bob_env = sandbox.create_isolated_env(run_dir / "bob", BAR_DATA_DIR, DEMO_FIXTURE)

    for env_paths in (server_env, alice_env, bob_env):
        _link_engine_base_assets(env_paths.write_dir, BAR_DATA_DIR)

    _write_server_settings(server_env.write_dir)
    _write_client_settings(alice_env.write_dir)
    _write_client_settings(bob_env.write_dir)

    end_frame = target_frame + POST_LIVE_FRAMES
    _install_alice_widget(alice_env.write_dir, target_frame, end_frame)
    _install_bob_widget(bob_env.write_dir, end_frame)

    port = _pick_free_udp_port()
    resume_cfg = {
        "hostPort": port,
        "keepDemoChat": False,
        "handoffCountdownSec": 1,
        "slots": [
            {
                "playerNum": ALICE_SLOT,
                "role": "human",
                "newName": ALICE_NAME,
                "password": ALICE_PASS,
                "teamId": ALICE_TEAM,
            },
            {
                "playerNum": BOB_SLOT,
                "role": "human",
                "newName": BOB_NAME,
                "password": BOB_PASS,
                "teamId": BOB_TEAM,
            },
        ],
        "aiWorkers": [],
    }
    resume_cfg_path = run_dir / "resume.json"
    resume_cfg_path.write_text(json.dumps(resume_cfg, indent=2), encoding="utf-8")

    alice_script = run_dir / "alice_connect.txt"
    bob_script = run_dir / "bob_connect.txt"
    _write_client_script(alice_script, port, ALICE_NAME, ALICE_PASS)
    _write_client_script(bob_script, port, BOB_NAME, BOB_PASS)

    server_stdout_path = run_dir / "server_stdout.log"
    alice_stdout_path = run_dir / "alice_stdout.log"
    bob_stdout_path = run_dir / "bob_stdout.log"

    server_proc: subprocess.Popen[str] | None = None
    alice_proc: subprocess.Popen[str] | None = None
    bob_proc: subprocess.Popen[str] | None = None

    # Use patched binary if built, else fall back to sandbox default (stock fails RED).
    dedicated_bin = server_env.dedicated_bin
    headless_bin = alice_env.headless_bin

    server_cmd = [
        str(dedicated_bin),
        "--isolation-dir",
        str(server_env.write_dir),
        "--nocolor",
        "--resume-demo",
        str(server_env.demo_copy),
        "--resume-frame",
        str(target_frame),
        "--resume-config",
        str(resume_cfg_path),
    ]
    alice_cmd = [
        str(headless_bin),
        "--isolation-dir",
        str(alice_env.write_dir),
        "--nocolor",
        str(alice_script),
    ]
    bob_cmd = [
        str(headless_bin),
        "--isolation-dir",
        str(bob_env.write_dir),
        "--nocolor",
        str(bob_script),
    ]

    try:
        with (
            open(server_stdout_path, "w", encoding="utf-8") as srv_out,
            open(alice_stdout_path, "w", encoding="utf-8") as alice_out,
            open(bob_stdout_path, "w", encoding="utf-8") as bob_out,
        ):
            server_proc = subprocess.Popen(
                server_cmd,
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                cwd=str(server_env.write_dir),
                text=True,
            )

            # Wait for server to enter WAITING_FOR_CLIENTS (or fail fast on unpatched binary).
            wait_deadline = time.monotonic() + 20.0
            server_ready = False
            while time.monotonic() < wait_deadline:
                srv_text = _read_text_safe(server_stdout_path)
                if "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2" in srv_text:
                    server_ready = True
                    break
                if server_proc.poll() is not None:
                    break
                time.sleep(0.1)

            if not server_ready:
                srv_text = _read_text_safe(server_stdout_path)
                pytest.fail(
                    f"Server did not reach WAITING_FOR_CLIENTS (rc={server_proc.poll()}).\n"
                    f"Command: {' '.join(server_cmd)}\n"
                    f"Server output:\n{srv_text}"
                )

            alice_proc = subprocess.Popen(
                alice_cmd,
                stdout=alice_out,
                stderr=subprocess.STDOUT,
                cwd=str(alice_env.write_dir),
                text=True,
            )
            bob_proc = subprocess.Popen(
                bob_cmd,
                stdout=bob_out,
                stderr=subprocess.STDOUT,
                cwd=str(bob_env.write_dir),
                text=True,
            )

            # Wait until server verifies live sync at >= end_frame AND both widgets report completion.
            timeout_sec = 300.0 if target_frame >= 9000 else 150.0
            deadline = time.monotonic() + timeout_sec
            live_sync_reached = False
            alice_done = False
            bob_done = False

            while time.monotonic() < deadline:
                srv_text = _read_text_safe(server_stdout_path)
                alice_text = _read_text_safe(alice_stdout_path) + "\n" + _read_text_safe(alice_env.write_dir / "infolog.txt")
                bob_text = _read_text_safe(bob_stdout_path) + "\n" + _read_text_safe(bob_env.write_dir / "infolog.txt")

                if "[BarResume] DESYNC" in srv_text:
                    pytest.fail(f"Server reported DESYNC!\n{srv_text}")

                live_sync_matches = re.findall(
                    r"\[BarResume\]\s+LIVE_SYNC\s+frame=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
                    srv_text,
                )
                if any(int(fr) >= end_frame for fr, _ in live_sync_matches):
                    live_sync_reached = True

                if "[BarResumeWidget] LIVE_FRAME_REACHED" in alice_text:
                    alice_done = True
                if "[BarResumeObserver] LIVE_FRAME_REACHED" in bob_text:
                    bob_done = True

                if live_sync_reached and alice_done and bob_done:
                    break

                if server_proc.poll() is not None:
                    pytest.fail(
                        f"Server exited prematurely (rc={server_proc.poll()}).\n"
                        f"Server stdout:\n{srv_text[-4000:]}"
                    )
                if alice_proc.poll() is not None:
                    pytest.fail(
                        f"Alice exited prematurely (rc={alice_proc.poll()}).\n"
                        f"Alice log:\n{alice_text[-4000:]}\n"
                        f"Server stdout:\n{srv_text[-4000:]}"
                    )
                if bob_proc.poll() is not None:
                    pytest.fail(
                        f"Bob exited prematurely (rc={bob_proc.poll()}).\n"
                        f"Bob log:\n{bob_text[-4000:]}\n"
                        f"Server stdout:\n{srv_text[-4000:]}"
                    )

                time.sleep(0.5)

            assert live_sync_reached, (
                f"Timed out waiting for LIVE_SYNC >= {end_frame}.\n"
                f"Server stdout tail:\n{_read_text_safe(server_stdout_path)[-4000:]}"
            )
            assert alice_done, (
                f"Timed out waiting for Alice widget LIVE_FRAME_REACHED.\n"
                f"Alice log tail:\n{_read_text_safe(alice_env.write_dir / 'infolog.txt')[-4000:]}"
            )
            assert bob_done, (
                f"Timed out waiting for Bob observer LIVE_FRAME_REACHED.\n"
                f"Bob log tail:\n{_read_text_safe(bob_env.write_dir / 'infolog.txt')[-4000:]}"
            )
    finally:
        _terminate_process(alice_proc)
        _terminate_process(bob_proc)
        _terminate_process(server_proc)

    srv_text = _read_text_safe(server_stdout_path)
    srv_infolog = _read_text_safe(server_env.write_dir / "infolog.txt")
    alice_stdout = _read_text_safe(alice_stdout_path)
    alice_infolog = _read_text_safe(alice_env.write_dir / "infolog.txt")
    alice_log = alice_stdout + "\n" + alice_infolog
    bob_stdout = _read_text_safe(bob_stdout_path)
    bob_infolog = _read_text_safe(bob_env.write_dir / "infolog.txt")
    bob_log = bob_stdout + "\n" + bob_infolog

    # 1. Verify full state machine transitions on server stdout
    assert "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2" in srv_text
    assert f"[BarResume] STATE=REPLAYING_DEMO targetFrame={target_frame}" in srv_text
    assert f"[BarResume] STATE=SYNC_BARRIER frame={target_frame} synced=2/2" in srv_text
    assert f"[BarResume] STATE=LIVE frame={target_frame}" in srv_text

    # 2. Verify both clients authenticated into remapped playerNums
    assert f"[BarResume] CLIENT_CONNECTED player={ALICE_SLOT} name={ALICE_NAME}" in srv_text
    assert f"[BarResume] CLIENT_CONNECTED player={BOB_SLOT} name={BOB_NAME}" in srv_text

    # 3. Verify matching sync checksums at targetFrame
    barrier_checksums = dict(
        re.findall(
            rf"\[BarResume\]\s+SYNC_CHECKSUM\s+frame={target_frame}\s+player=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
            srv_text,
        )
    )
    assert str(ALICE_SLOT) in barrier_checksums, f"Missing Alice checksum at {target_frame}: {srv_text}"
    assert str(BOB_SLOT) in barrier_checksums, f"Missing Bob checksum at {target_frame}: {srv_text}"
    assert barrier_checksums[str(ALICE_SLOT)] == barrier_checksums[str(BOB_SLOT)], (
        f"Sync checksum mismatch at frame {target_frame}: {barrier_checksums}"
    )

    # 4. Verify NETMSG_PLAYERNAME updates emitted and applied on both clients,
    #    plus Alice's live order and identical client-side post-T sync checksums.
    assert f"[BarResume] PLAYERNAME_UPDATE player={ALICE_SLOT} name={ALICE_NAME}" in srv_text
    assert f"[BarResume] PLAYERNAME_UPDATE player={BOB_SLOT} name={BOB_NAME}" in srv_text

    order_match = re.search(
        r"\[BarResumeWidget\] LIVE_ORDER_ISSUED frame=(\d+) unit=(\d+) myName=(\S+)",
        alice_log,
    )
    assert order_match is not None, (
        f"Missing valid LIVE_ORDER_ISSUED (unit=(\\d+)) in Alice log:\n{alice_log[-2000:]}"
    )
    assert int(order_match.group(1)) >= target_frame + 5
    assert order_match.group(3) == ALICE_NAME
    assert f"<{ALICE_NAME}> [BarResumeTest] live order at frame" in alice_log
    assert f"<{ALICE_NAME}> [BarResumeTest] live order at frame" in bob_log

    alice_done_match = re.search(
        r"\[BarResumeWidget\] LIVE_FRAME_REACHED frame=(\d+) aliceName=(\S+) bobName=(\S+) checksum=(\S+)",
        alice_log,
    )
    bob_done_match = re.search(
        r"\[BarResumeObserver\] LIVE_FRAME_REACHED frame=(\d+) aliceName=(\S+) bobName=(\S+) checksum=(\S+)",
        bob_log,
    )
    assert alice_done_match is not None, f"Missing Alice LIVE_FRAME_REACHED in log:\n{alice_log[-2000:]}"
    assert bob_done_match is not None, f"Missing Bob LIVE_FRAME_REACHED in log:\n{bob_log[-2000:]}"
    assert int(alice_done_match.group(1)) >= end_frame
    assert int(bob_done_match.group(1)) >= end_frame
    assert alice_done_match.group(2) == ALICE_NAME
    assert alice_done_match.group(3) == BOB_NAME
    assert bob_done_match.group(2) == ALICE_NAME
    assert bob_done_match.group(3) == BOB_NAME
    assert alice_done_match.group(4) == bob_done_match.group(4), (
        f"Client-side checksums diverged at frame {end_frame}: "
        f"alice={alice_done_match.group(4)} bob={bob_done_match.group(4)}"
    )

    # 5. Verify zero desyncs across server and both clients
    _assert_no_desyncs("server_stdout", srv_text)
    _assert_no_desyncs("server_infolog", srv_infolog)
    _assert_no_desyncs("alice_log", alice_log)
    _assert_no_desyncs("bob_log", bob_log)

    # 6. Verify host BAR directory was never modified
    bar_mtimes_after = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)
    assert bar_mtimes_after == bar_mtimes_before, (
        f"Host BAR data dir was modified! before={bar_mtimes_before} after={bar_mtimes_after}"
    )


def test_invalid_resume_password_is_rejected():
    """Verify clients presenting an unrecognized password are rejected via NETMSG_REJECT_CONNECT."""
    if not DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture not found: {DEMO_FIXTURE}")

    bar_mtimes_before = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)

    run_dir = SANDBOX_ROOT / "invalid_password"
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)

    server_env = sandbox.create_isolated_env(run_dir / "server", BAR_DATA_DIR, DEMO_FIXTURE)
    client_env = sandbox.create_isolated_env(run_dir / "intruder", BAR_DATA_DIR, DEMO_FIXTURE)
    for env_paths in (server_env, client_env):
        _link_engine_base_assets(env_paths.write_dir, BAR_DATA_DIR)
    _write_server_settings(server_env.write_dir)
    _write_client_settings(client_env.write_dir)

    port = _pick_free_udp_port()
    resume_cfg = {
        "hostPort": port,
        "keepDemoChat": False,
        "handoffCountdownSec": 0,
        "slots": [
            {
                "playerNum": ALICE_SLOT,
                "role": "human",
                "newName": ALICE_NAME,
                "password": ALICE_PASS,
                "teamId": ALICE_TEAM,
            }
        ],
        "aiWorkers": [],
    }
    resume_cfg_path = run_dir / "resume.json"
    resume_cfg_path.write_text(json.dumps(resume_cfg, indent=2), encoding="utf-8")

    intruder_script = run_dir / "intruder_connect.txt"
    _write_client_script(intruder_script, port, ALICE_NAME, "wrong_password_xyz")

    server_stdout_path = run_dir / "server_stdout.log"
    intruder_stdout_path = run_dir / "intruder_stdout.log"

    server_proc: subprocess.Popen[str] | None = None
    client_proc: subprocess.Popen[str] | None = None
    try:
        with (
            open(server_stdout_path, "w", encoding="utf-8") as srv_out,
            open(intruder_stdout_path, "w", encoding="utf-8") as cli_out,
        ):
            server_proc = subprocess.Popen(
                [
                    str(server_env.dedicated_bin),
                    "--isolation-dir",
                    str(server_env.write_dir),
                    "--nocolor",
                    "--resume-demo",
                    str(server_env.demo_copy),
                    "--resume-frame",
                    "1800",
                    "--resume-config",
                    str(resume_cfg_path),
                ],
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                cwd=str(server_env.write_dir),
                text=True,
            )

            deadline = time.monotonic() + 20.0
            server_ready = False
            while time.monotonic() < deadline:
                if "[BarResume] STATE=WAITING_FOR_CLIENTS expected=1" in _read_text_safe(server_stdout_path):
                    server_ready = True
                    break
                assert server_proc.poll() is None, (
                    f"Server exited prematurely (rc={server_proc.poll()}).\n"
                    f"Server output:\n{_read_text_safe(server_stdout_path)}"
                )
                time.sleep(0.1)
            if not server_ready:
                pytest.fail(
                    f"Timed out waiting for WAITING_FOR_CLIENTS expected=1 (rc={server_proc.poll()}).\n"
                    f"Server output:\n{_read_text_safe(server_stdout_path)}"
                )

            client_proc = subprocess.Popen(
                [
                    str(client_env.headless_bin),
                    "--isolation-dir",
                    str(client_env.write_dir),
                    "--nocolor",
                    str(intruder_script),
                ],
                stdout=cli_out,
                stderr=subprocess.STDOUT,
                cwd=str(client_env.write_dir),
                text=True,
            )

            try:
                client_proc.wait(timeout=30.0)
            except subprocess.TimeoutExpired:
                pytest.fail(
                    f"Timed out waiting for intruder client to exit after invalid password.\n"
                    f"Server output:\n{_read_text_safe(server_stdout_path)[-4000:]}\n"
                    f"Client output:\n{_read_text_safe(intruder_stdout_path)[-4000:]}"
                )
    finally:
        _terminate_process(client_proc)
        _terminate_process(server_proc)

    client_log = _read_text_safe(intruder_stdout_path) + "\n" + _read_text_safe(client_env.write_dir / "infolog.txt")
    srv_text = _read_text_safe(server_stdout_path)
    assert "Invalid resume password" in client_log or "rejected connection" in client_log
    assert "[BarResume] CLIENT_CONNECTED" not in srv_text

    bar_mtimes_after = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)
    assert bar_mtimes_after == bar_mtimes_before


def test_out_of_order_dynamic_spectator_and_ai_worker_binding():
    """Verify out-of-order dynamic spectator (12) & AI worker (13) connect cleanly without PreGame crash."""
    if not DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture not found: {DEMO_FIXTURE}")

    bar_mtimes_before = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)

    run_dir = SANDBOX_ROOT / "dynamic_out_of_order"
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)

    server_env = sandbox.create_isolated_env(run_dir / "server", BAR_DATA_DIR, DEMO_FIXTURE)
    worker_env = sandbox.create_isolated_env(run_dir / "worker13", BAR_DATA_DIR, DEMO_FIXTURE)
    spec_env = sandbox.create_isolated_env(run_dir / "spec12", BAR_DATA_DIR, DEMO_FIXTURE)
    for env_paths in (server_env, worker_env, spec_env):
        _link_engine_base_assets(env_paths.write_dir, BAR_DATA_DIR)
    _write_server_settings(server_env.write_dir)
    _write_client_settings(worker_env.write_dir)
    _write_client_settings(spec_env.write_dir)

    port = _pick_free_udp_port()
    target_frame = 60
    resume_cfg = {
        "hostPort": port,
        "keepDemoChat": False,
        "handoffCountdownSec": 0,
        "slots": [
            {
                "playerNum": 12,
                "role": "spectator",
                "newName": "DynSpec12",
                "password": "pw_dynspec_12",
            }
        ],
        "aiWorkers": [
            {
                "workerIndex": 0,
                "playerNum": 13,
                "name": "AIWorker13",
                "password": "pw_aiworker_13",
                "assignedTeams": [2],
            }
        ],
    }
    resume_cfg_path = run_dir / "resume.json"
    resume_cfg_path.write_text(json.dumps(resume_cfg, indent=2), encoding="utf-8")

    worker_script = run_dir / "worker13_connect.txt"
    spec_script = run_dir / "spec12_connect.txt"
    _write_client_script(worker_script, port, "AIWorker13", "pw_aiworker_13")
    _write_client_script(spec_script, port, "DynSpec12", "pw_dynspec_12")

    server_stdout_path = run_dir / "server_stdout.log"
    worker_stdout_path = run_dir / "worker13_stdout.log"
    spec_stdout_path = run_dir / "spec12_stdout.log"

    server_proc: subprocess.Popen[str] | None = None
    worker_proc: subprocess.Popen[str] | None = None
    spec_proc: subprocess.Popen[str] | None = None
    try:
        with (
            open(server_stdout_path, "w", encoding="utf-8") as srv_out,
            open(worker_stdout_path, "w", encoding="utf-8") as w_out,
            open(spec_stdout_path, "w", encoding="utf-8") as s_out,
        ):
            server_proc = subprocess.Popen(
                [
                    str(server_env.dedicated_bin),
                    "--isolation-dir",
                    str(server_env.write_dir),
                    "--nocolor",
                    "--resume-demo",
                    str(server_env.demo_copy),
                    "--resume-frame",
                    str(target_frame),
                    "--resume-config",
                    str(resume_cfg_path),
                ],
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                cwd=str(server_env.write_dir),
                text=True,
            )

            deadline = time.monotonic() + 20.0
            while time.monotonic() < deadline:
                if "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2" in _read_text_safe(server_stdout_path):
                    break
                assert server_proc.poll() is None
                time.sleep(0.1)

            # Connect higher playerNum=13 FIRST to force players.resize(14) with gap at index 12.
            worker_proc = subprocess.Popen(
                [
                    str(worker_env.headless_bin),
                    "--isolation-dir",
                    str(worker_env.write_dir),
                    "--nocolor",
                    str(worker_script),
                ],
                stdout=w_out,
                stderr=subprocess.STDOUT,
                cwd=str(worker_env.write_dir),
                text=True,
            )

            w_deadline = time.monotonic() + 30.0
            while time.monotonic() < w_deadline:
                if "[BarResume] CLIENT_CONNECTED player=13 name=AIWorker13" in _read_text_safe(server_stdout_path):
                    break
                assert worker_proc.poll() is None, f"Worker13 exited early: {_read_text_safe(worker_stdout_path)[-2000:]}"
                time.sleep(0.1)
            assert "[BarResume] CLIENT_CONNECTED player=13 name=AIWorker13" in _read_text_safe(server_stdout_path)

            # Now connect lower dynamic spectator playerNum=12 into the gap slot.
            spec_proc = subprocess.Popen(
                [
                    str(spec_env.headless_bin),
                    "--isolation-dir",
                    str(spec_env.write_dir),
                    "--nocolor",
                    str(spec_script),
                ],
                stdout=s_out,
                stderr=subprocess.STDOUT,
                cwd=str(spec_env.write_dir),
                text=True,
            )

            live_deadline = time.monotonic() + 90.0
            while time.monotonic() < live_deadline:
                srv_text = _read_text_safe(server_stdout_path)
                if f"[BarResume] STATE=LIVE frame={target_frame}" in srv_text:
                    break
                assert server_proc.poll() is None
                assert worker_proc.poll() is None, f"Worker13 exited: {_read_text_safe(worker_stdout_path)[-2000:]}"
                assert spec_proc.poll() is None, f"Spec12 exited: {_read_text_safe(spec_stdout_path)[-2000:]}"
                time.sleep(0.25)
    finally:
        _terminate_process(spec_proc)
        _terminate_process(worker_proc)
        _terminate_process(server_proc)

    srv_text = _read_text_safe(server_stdout_path)
    worker_log = _read_text_safe(worker_stdout_path) + "\n" + _read_text_safe(worker_env.write_dir / "infolog.txt")
    spec_log = _read_text_safe(spec_stdout_path) + "\n" + _read_text_safe(spec_env.write_dir / "infolog.txt")

    assert "[BarResume] CLIENT_CONNECTED player=13 name=AIWorker13" in srv_text
    assert "[BarResume] CLIENT_CONNECTED player=12 name=DynSpec12" in srv_text
    assert f"[BarResume] STATE=REPLAYING_DEMO targetFrame={target_frame}" in srv_text
    assert f"[BarResume] STATE=SYNC_BARRIER frame={target_frame} synced=2/2" in srv_text
    assert "[BarResume] PLAYERNAME_UPDATE player=12 name=DynSpec12" in srv_text
    assert f"[BarResume] STATE=LIVE frame={target_frame}" in srv_text

    checksums = dict(
        re.findall(
            rf"\[BarResume\]\s+SYNC_CHECKSUM\s+frame={target_frame}\s+player=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
            srv_text,
        )
    )
    assert "12" in checksums and "13" in checksums
    assert checksums["12"] == checksums["13"], f"Checksum mismatch between dynamic spec 12 and worker 13: {checksums}"

    _assert_no_desyncs("server_stdout", srv_text)
    _assert_no_desyncs("worker13_log", worker_log)
    _assert_no_desyncs("spec12_log", spec_log)

    bar_mtimes_after = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)
    assert bar_mtimes_after == bar_mtimes_before


def _install_reconnect_bob_widget(write_dir: Path, start_frame: int) -> None:
    widgets_dir = write_dir / "LuaUI" / "Widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    widget_code = f"""
function widget:GetInfo()
    return {{
        name = "BarResumeReconnectBobObserver",
        desc = "Logs periodic frame checksums before and after Alice reconnects",
        author = "bar-resume",
        date = "2026",
        license = "GPL v2",
        layer = 0,
        enabled = true,
    }}
end

local START_FRAME = {start_frame}

function widget:GameFrame(f)
    if f >= START_FRAME and (f % 60) == 0 then
        local aliceName = Spring.GetPlayerInfo({ALICE_SLOT})
        local bobName = Spring.GetPlayerInfo({BOB_SLOT})
        local checksum = Spring.GetPrevFrameSyncChecksum and Spring.GetPrevFrameSyncChecksum() or 0
        Spring.Echo("[BarResumeReconnectBob] FRAME frame=" .. tostring(f)
            .. " aliceName=" .. tostring(aliceName)
            .. " bobName=" .. tostring(bobName)
            .. " checksum=" .. tostring(checksum))
    end
end
"""
    (widgets_dir / "bar_resume_reconnect_bob.lua").write_text(widget_code, encoding="utf-8")


def _install_reconnect_alice_widget(write_dir: Path, min_frame: int) -> None:
    widgets_dir = write_dir / "LuaUI" / "Widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    widget_code = f"""
function widget:GetInfo()
    return {{
        name = "BarResumeReconnectAlice",
        desc = "Verifies live control and periodic sync checksums after mid-game reconnect",
        author = "bar-resume",
        date = "2026",
        license = "GPL v2",
        layer = 0,
        enabled = true,
    }}
end

local MIN_FRAME = {min_frame}
local orderIssued = false

function widget:GameFrame(f)
    if f >= MIN_FRAME and (f % 60) == 0 then
        local aliceName = Spring.GetPlayerInfo({ALICE_SLOT})
        local bobName = Spring.GetPlayerInfo({BOB_SLOT})
        local checksum = Spring.GetPrevFrameSyncChecksum and Spring.GetPrevFrameSyncChecksum() or 0
        Spring.Echo("[BarResumeReconnectAlice2] FRAME frame=" .. tostring(f)
            .. " aliceName=" .. tostring(aliceName)
            .. " bobName=" .. tostring(bobName)
            .. " checksum=" .. tostring(checksum))
    end

    if (not orderIssued) and f >= (MIN_FRAME + 60) then
        local myTeam = Spring.GetMyTeamID()
        local units = Spring.GetTeamUnits(myTeam) or {{}}
        local orderedUnit = -1
        if #units > 0 then
            orderedUnit = units[1]
            local x, y, z = Spring.GetUnitPosition(orderedUnit)
            if x and y and z then
                Spring.GiveOrderToUnit(orderedUnit, CMD.MOVE, {{x - 64, y, z - 64}}, {{}})
            else
                Spring.GiveOrderToUnit(orderedUnit, CMD.STOP, {{}}, {{}})
            end
        end
        Spring.SendCommands("say [BarResumeReconnect] alice2 back live at frame " .. tostring(f))
        local myName = Spring.GetPlayerInfo(Spring.GetMyPlayerID())
        Spring.Echo("[BarResumeReconnectAlice2] LIVE_ORDER_ISSUED frame=" .. tostring(f)
            .. " unit=" .. tostring(orderedUnit)
            .. " myName=" .. tostring(myName))
        orderIssued = true
    end
end
"""
    (widgets_dir / "bar_resume_reconnect_alice2.lua").write_text(widget_code, encoding="utf-8")


def _parse_reconnect_frames(log_text: str, tag: str) -> dict[int, tuple[str, str, str]]:
    out: dict[int, tuple[str, str, str]] = {}
    for frame_str, alice_name, bob_name, checksum in re.findall(
        rf"\[{re.escape(tag)}\] FRAME frame=(\d+) aliceName=(\S+) bobName=(\S+) checksum=(\S+)",
        log_text,
    ):
        out[int(frame_str)] = (alice_name, bob_name, checksum)
    return out


def test_midgame_reconnect_after_live_handoff():
    """Verify mid-game crash and fresh-process reconnect after STATE=LIVE catches up with zero desyncs."""
    if not DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture not found: {DEMO_FIXTURE}")

    bar_mtimes_before = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)

    target_frame = 1800
    kill_frame = target_frame + 60       # 1860: kill Alice1 ~60 frames after STATE=LIVE
    bob_solo_target = kill_frame + 60    # 1920: advance ~60 more frames while Bob keeps playing

    run_dir = SANDBOX_ROOT / "midgame_reconnect_1800"
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)

    server_env = sandbox.create_isolated_env(run_dir / "server", BAR_DATA_DIR, DEMO_FIXTURE)
    alice1_env = sandbox.create_isolated_env(run_dir / "alice1", BAR_DATA_DIR, DEMO_FIXTURE)
    bob_env = sandbox.create_isolated_env(run_dir / "bob", BAR_DATA_DIR, DEMO_FIXTURE)

    for env_paths in (server_env, alice1_env, bob_env):
        _link_engine_base_assets(env_paths.write_dir, BAR_DATA_DIR)

    _write_server_settings(server_env.write_dir)
    _write_client_settings(alice1_env.write_dir)
    _write_client_settings(bob_env.write_dir)

    _install_alice_widget(alice1_env.write_dir, target_frame, kill_frame)
    _install_reconnect_bob_widget(bob_env.write_dir, target_frame)

    port = _pick_free_udp_port()
    resume_cfg = {
        "hostPort": port,
        "keepDemoChat": False,
        "handoffCountdownSec": 1,
        "slots": [
            {
                "playerNum": ALICE_SLOT,
                "role": "human",
                "newName": ALICE_NAME,
                "password": ALICE_PASS,
                "teamId": ALICE_TEAM,
            },
            {
                "playerNum": BOB_SLOT,
                "role": "human",
                "newName": BOB_NAME,
                "password": BOB_PASS,
                "teamId": BOB_TEAM,
            },
        ],
        "aiWorkers": [],
    }
    resume_cfg_path = run_dir / "resume.json"
    resume_cfg_path.write_text(json.dumps(resume_cfg, indent=2), encoding="utf-8")

    alice1_script = run_dir / "alice1_connect.txt"
    bob_script = run_dir / "bob_connect.txt"
    _write_client_script(alice1_script, port, ALICE_NAME, ALICE_PASS)
    _write_client_script(bob_script, port, BOB_NAME, BOB_PASS)

    server_stdout_path = run_dir / "server_stdout.log"
    alice1_stdout_path = run_dir / "alice1_stdout.log"
    alice2_stdout_path = run_dir / "alice2_stdout.log"
    bob_stdout_path = run_dir / "bob_stdout.log"

    server_proc: subprocess.Popen[str] | None = None
    alice1_proc: subprocess.Popen[str] | None = None
    alice2_proc: subprocess.Popen[str] | None = None
    bob_proc: subprocess.Popen[str] | None = None
    alice2_env: sandbox.SandboxPaths | None = None

    bob_frame_at_reconnect_connect = 0
    caught_up_frame = 0
    shared_post_reconnect_frames: list[int] = []

    try:
        with (
            open(server_stdout_path, "w", encoding="utf-8") as srv_out,
            open(alice1_stdout_path, "w", encoding="utf-8") as a1_out,
            open(alice2_stdout_path, "w", encoding="utf-8") as a2_out,
            open(bob_stdout_path, "w", encoding="utf-8") as bob_out,
        ):
            server_proc = subprocess.Popen(
                [
                    str(server_env.dedicated_bin),
                    "--isolation-dir",
                    str(server_env.write_dir),
                    "--nocolor",
                    "--resume-demo",
                    str(server_env.demo_copy),
                    "--resume-frame",
                    str(target_frame),
                    "--resume-config",
                    str(resume_cfg_path),
                ],
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                cwd=str(server_env.write_dir),
                text=True,
            )

            wait_deadline = time.monotonic() + 20.0
            server_ready = False
            while time.monotonic() < wait_deadline:
                if "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2" in _read_text_safe(server_stdout_path):
                    server_ready = True
                    break
                if server_proc.poll() is not None:
                    break
                time.sleep(0.1)
            if not server_ready:
                pytest.fail(
                    f"Server did not reach WAITING_FOR_CLIENTS (rc={server_proc.poll()}).\n"
                    f"Server output:\n{_read_text_safe(server_stdout_path)}"
                )

            alice1_proc = subprocess.Popen(
                [
                    str(alice1_env.headless_bin),
                    "--isolation-dir",
                    str(alice1_env.write_dir),
                    "--nocolor",
                    str(alice1_script),
                ],
                stdout=a1_out,
                stderr=subprocess.STDOUT,
                cwd=str(alice1_env.write_dir),
                text=True,
            )
            bob_proc = subprocess.Popen(
                [
                    str(bob_env.headless_bin),
                    "--isolation-dir",
                    str(bob_env.write_dir),
                    "--nocolor",
                    str(bob_script),
                ],
                stdout=bob_out,
                stderr=subprocess.STDOUT,
                cwd=str(bob_env.write_dir),
                text=True,
            )

            # 1-2. Wait for STATE=LIVE and advance ~60 live frames (to kill_frame=1860).
            phase1_deadline = time.monotonic() + 150.0
            reached_kill_frame = False
            while time.monotonic() < phase1_deadline:
                srv_text = _read_text_safe(server_stdout_path)
                alice1_text = _read_text_safe(alice1_stdout_path) + "\n" + _read_text_safe(alice1_env.write_dir / "infolog.txt")
                bob_text = _read_text_safe(bob_stdout_path) + "\n" + _read_text_safe(bob_env.write_dir / "infolog.txt")

                if "[BarResume] DESYNC" in srv_text:
                    pytest.fail(f"Server reported DESYNC before kill!\n{srv_text}")
                assert server_proc.poll() is None, f"Server exited early:\n{srv_text[-3000:]}"
                assert alice1_proc.poll() is None, f"Alice1 exited early:\n{alice1_text[-3000:]}"
                assert bob_proc.poll() is None, f"Bob exited early:\n{bob_text[-3000:]}"

                bob_frames = _parse_reconnect_frames(bob_text, "BarResumeReconnectBob")
                if (
                    f"[BarResume] STATE=LIVE frame={target_frame}" in srv_text
                    and "[BarResumeWidget] LIVE_FRAME_REACHED" in alice1_text
                    and max(bob_frames.keys(), default=0) >= kill_frame
                ):
                    reached_kill_frame = True
                    break
                time.sleep(0.25)

            assert reached_kill_frame, (
                f"Timed out waiting for Alice1 & Bob to reach frame {kill_frame}.\n"
                f"Server stdout tail:\n{_read_text_safe(server_stdout_path)[-3000:]}"
            )

            # Kill Alice1 abruptly (SIGKILL) to simulate a hard crash/drop.
            alice1_proc.kill()
            alice1_proc.wait(timeout=5)
            alice1_proc = None

            # 3. Advance ~60 more live frames while Bob keeps playing solo.
            solo_deadline = time.monotonic() + 30.0
            bob_solo_frame = 0
            while time.monotonic() < solo_deadline:
                srv_text = _read_text_safe(server_stdout_path)
                bob_text = _read_text_safe(bob_stdout_path) + "\n" + _read_text_safe(bob_env.write_dir / "infolog.txt")
                assert server_proc.poll() is None, f"Server exited while Alice was dead:\n{srv_text[-3000:]}"
                assert bob_proc.poll() is None, f"Bob exited while Alice was dead:\n{bob_text[-3000:]}"
                bob_frames = _parse_reconnect_frames(bob_text, "BarResumeReconnectBob")
                bob_solo_frame = max(bob_frames.keys(), default=0)
                if bob_solo_frame >= bob_solo_target:
                    break
                time.sleep(0.2)

            assert bob_solo_frame >= bob_solo_target, (
                f"Bob did not advance to {bob_solo_target} after Alice1 crash (max={bob_solo_frame}).\n"
                f"Server stdout tail:\n{_read_text_safe(server_stdout_path)[-3000:]}"
            )

            # 4. Launch a fresh spring-headless process for Alice2 (same password, fresh temp dir).
            alice2_env = sandbox.create_isolated_env(run_dir / "alice2", BAR_DATA_DIR, DEMO_FIXTURE)
            _link_engine_base_assets(alice2_env.write_dir, BAR_DATA_DIR)
            _write_client_settings(alice2_env.write_dir)
            _install_reconnect_alice_widget(alice2_env.write_dir, bob_solo_frame)

            alice2_script = run_dir / "alice2_connect.txt"
            _write_client_script(alice2_script, port, ALICE_NAME, ALICE_PASS)

            alice2_proc = subprocess.Popen(
                [
                    str(alice2_env.headless_bin),
                    "--isolation-dir",
                    str(alice2_env.write_dir),
                    "--nocolor",
                    str(alice2_script),
                ],
                stdout=a2_out,
                stderr=subprocess.STDOUT,
                cwd=str(alice2_env.write_dir),
                text=True,
            )

            # 5. Wait for Alice2 to reconnect, fast-forward packetCache, rejoin live play,
            #    issue a live order, and stay synced with Bob for 120+ live frames.
            reconnect_deadline = time.monotonic() + 180.0
            reconnect_verified = False
            while time.monotonic() < reconnect_deadline:
                srv_text = _read_text_safe(server_stdout_path)
                bob_text = _read_text_safe(bob_stdout_path) + "\n" + _read_text_safe(bob_env.write_dir / "infolog.txt")
                alice2_text = _read_text_safe(alice2_stdout_path) + "\n" + _read_text_safe(alice2_env.write_dir / "infolog.txt")

                if "[BarResume] DESYNC" in srv_text:
                    pytest.fail(f"Server reported DESYNC during/after reconnect!\n{srv_text}")
                assert server_proc.poll() is None, f"Server exited after reconnect:\n{srv_text[-3000:]}"
                assert bob_proc.poll() is None, f"Bob exited after reconnect:\n{bob_text[-3000:]}"
                assert alice2_proc.poll() is None, (
                    f"Alice2 exited prematurely (rc={alice2_proc.poll()}).\n"
                    f"Alice2 log:\n{alice2_text[-3000:]}\n"
                    f"Server stdout:\n{srv_text[-3000:]}"
                )

                alice_connects = srv_text.count(f"[BarResume] CLIENT_CONNECTED player={ALICE_SLOT} name={ALICE_NAME}")
                bob_frames = _parse_reconnect_frames(bob_text, "BarResumeReconnectBob")
                if alice_connects >= 2 and bob_frame_at_reconnect_connect == 0:
                    bob_frame_at_reconnect_connect = max(bob_frames.keys(), default=bob_solo_frame)

                if bob_frame_at_reconnect_connect > 0:
                    alice2_frames = _parse_reconnect_frames(alice2_text, "BarResumeReconnectAlice2")
                    max_a2 = max(alice2_frames.keys(), default=0)
                    max_bob = max(bob_frames.keys(), default=0)
                    if caught_up_frame == 0 and max_a2 > bob_frame_at_reconnect_connect and (max_bob - max_a2) <= 60:
                        caught_up_frame = max_a2

                    if caught_up_frame > 0:
                        shared_post_reconnect_frames = sorted(
                            f
                            for f in (set(alice2_frames.keys()) & set(bob_frames.keys()))
                            if f >= caught_up_frame
                        )
                        live_sync_frames = [
                            int(fr)
                            for fr, _ in re.findall(
                                r"\[BarResume\]\s+LIVE_SYNC\s+frame=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
                                srv_text,
                            )
                        ]
                        if (
                            len(shared_post_reconnect_frames) >= 3
                            and (shared_post_reconnect_frames[-1] - shared_post_reconnect_frames[0]) >= 120
                            and any(fr >= shared_post_reconnect_frames[-1] for fr in live_sync_frames)
                            and "[BarResumeReconnectAlice2] LIVE_ORDER_ISSUED" in alice2_text
                            and f"<{ALICE_NAME}> [BarResumeReconnect] alice2 back live at frame" in bob_text
                        ):
                            reconnect_verified = True
                            break

                time.sleep(0.5)

            assert reconnect_verified, (
                f"Timed out verifying post-reconnect live sync.\n"
                f"bob_frame_at_reconnect_connect={bob_frame_at_reconnect_connect}, "
                f"caught_up_frame={caught_up_frame}, "
                f"shared_post_reconnect_frames={shared_post_reconnect_frames}\n"
                f"Server stdout tail:\n{_read_text_safe(server_stdout_path)[-4000:]}\n"
                f"Alice2 log tail:\n{_read_text_safe(alice2_env.write_dir / 'infolog.txt')[-3000:]}"
            )
    finally:
        _terminate_process(alice1_proc)
        _terminate_process(alice2_proc)
        _terminate_process(bob_proc)
        _terminate_process(server_proc)

    assert alice2_env is not None
    srv_text = _read_text_safe(server_stdout_path)
    srv_infolog = _read_text_safe(server_env.write_dir / "infolog.txt")
    alice1_log = _read_text_safe(alice1_stdout_path) + "\n" + _read_text_safe(alice1_env.write_dir / "infolog.txt")
    alice2_log = _read_text_safe(alice2_stdout_path) + "\n" + _read_text_safe(alice2_env.write_dir / "infolog.txt")
    bob_log = _read_text_safe(bob_stdout_path) + "\n" + _read_text_safe(bob_env.write_dir / "infolog.txt")

    # 1. Server authenticated Alice twice (initial resume + mid-game reconnect)
    #    and emitted CLIENT_DISCONNECTED before replacing the stale link.
    assert srv_text.count(f"[BarResume] CLIENT_CONNECTED player={ALICE_SLOT} name={ALICE_NAME}") == 2
    assert f"[BarResume] CLIENT_DISCONNECTED player={ALICE_SLOT}" in srv_text
    assert f"[BarResume] STATE=LIVE frame={target_frame}" in srv_text

    # 2. Both Alice2 and Bob report identical client-side checksums across 120+ post-catchup live frames.
    assert caught_up_frame > bob_frame_at_reconnect_connect
    alice2_frames = _parse_reconnect_frames(alice2_log, "BarResumeReconnectAlice2")
    bob_frames = _parse_reconnect_frames(bob_log, "BarResumeReconnectBob")
    shared = sorted(
        f for f in (set(alice2_frames.keys()) & set(bob_frames.keys())) if f >= caught_up_frame
    )
    assert len(shared) >= 3 and (shared[-1] - shared[0]) >= 120, (
        f"Expected >=120 post-reconnect live frames shared between Alice2 and Bob; got {shared}"
    )
    for f in shared:
        a_alice, a_bob, a_chk = alice2_frames[f]
        b_alice, b_bob, b_chk = bob_frames[f]
        assert a_alice == ALICE_NAME and b_alice == ALICE_NAME
        assert a_bob == BOB_NAME and b_bob == BOB_NAME
        assert a_chk == b_chk, f"Checksum diverged at post-reconnect frame {f}: alice2={a_chk} bob={b_chk}"

    # 3. Server LIVE_SYNC confirmed post-reconnect frames with zero desyncs.
    live_sync_map = {
        int(fr): chk
        for fr, chk in re.findall(
            r"\[BarResume\]\s+LIVE_SYNC\s+frame=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
            srv_text,
        )
    }
    post_reconnect_server_syncs = [fr for fr in sorted(live_sync_map) if fr >= shared[0]]
    assert len(post_reconnect_server_syncs) >= 2 and post_reconnect_server_syncs[-1] >= shared[-1], (
        f"Missing server LIVE_SYNC after reconnect (shared={shared}, server={post_reconnect_server_syncs})"
    )

    # 4. Reconnected Alice2 issued a real unit order and live chat observed by Bob.
    a2_order = re.search(
        r"\[BarResumeReconnectAlice2\] LIVE_ORDER_ISSUED frame=(\d+) unit=(\d+) myName=(\S+)",
        alice2_log,
    )
    assert a2_order is not None, f"Missing Alice2 post-reconnect LIVE_ORDER_ISSUED:\n{alice2_log[-2000:]}"
    assert a2_order.group(3) == ALICE_NAME
    assert f"<{ALICE_NAME}> [BarResumeReconnect] alice2 back live at frame" in bob_log

    # 5. Zero desyncs anywhere.
    _assert_no_desyncs("server_stdout", srv_text)
    _assert_no_desyncs("server_infolog", srv_infolog)
    _assert_no_desyncs("alice1_log", alice1_log)
    _assert_no_desyncs("alice2_log", alice2_log)
    _assert_no_desyncs("bob_log", bob_log)

    # 6. Host BAR directories remained completely untouched.
    bar_mtimes_after = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)
    assert bar_mtimes_after == bar_mtimes_before, (
        f"Host BAR data/state dir was modified! before={bar_mtimes_before} after={bar_mtimes_after}"
    )


def test_reconnect_during_waiting_for_clients():
    """Verify immediate endpoint takeover & CLIENT_DISCONNECTED telemetry during WAITING_FOR_CLIENTS."""
    if not DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture not found: {DEMO_FIXTURE}")

    bar_mtimes_before = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)

    target_frame = 1800
    end_frame = target_frame + 120

    run_dir = SANDBOX_ROOT / "waiting_for_clients_reconnect"
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)

    server_env = sandbox.create_isolated_env(run_dir / "server", BAR_DATA_DIR, DEMO_FIXTURE)
    alice1_env = sandbox.create_isolated_env(run_dir / "alice1", BAR_DATA_DIR, DEMO_FIXTURE)
    alice2_env = sandbox.create_isolated_env(run_dir / "alice2", BAR_DATA_DIR, DEMO_FIXTURE)
    bob_env = sandbox.create_isolated_env(run_dir / "bob", BAR_DATA_DIR, DEMO_FIXTURE)

    for env_paths in (server_env, alice1_env, alice2_env, bob_env):
        _link_engine_base_assets(env_paths.write_dir, BAR_DATA_DIR)

    _write_server_settings(server_env.write_dir)  # ReconnectTimeout = 60
    _write_client_settings(alice1_env.write_dir)
    _write_client_settings(alice2_env.write_dir)
    _write_client_settings(bob_env.write_dir)

    _install_alice_widget(alice2_env.write_dir, target_frame, end_frame)
    _install_bob_widget(bob_env.write_dir, end_frame)

    port = _pick_free_udp_port()
    resume_cfg = {
        "hostPort": port,
        "keepDemoChat": False,
        "handoffCountdownSec": 1,
        "slots": [
            {
                "playerNum": ALICE_SLOT,
                "role": "human",
                "newName": ALICE_NAME,
                "password": ALICE_PASS,
                "teamId": ALICE_TEAM,
            },
            {
                "playerNum": BOB_SLOT,
                "role": "human",
                "newName": BOB_NAME,
                "password": BOB_PASS,
                "teamId": BOB_TEAM,
            },
        ],
        "aiWorkers": [],
    }
    resume_cfg_path = run_dir / "resume.json"
    resume_cfg_path.write_text(json.dumps(resume_cfg, indent=2), encoding="utf-8")

    alice1_script = run_dir / "alice1_connect.txt"
    alice2_script = run_dir / "alice2_connect.txt"
    bob_script = run_dir / "bob_connect.txt"
    _write_client_script(alice1_script, port, ALICE_NAME, ALICE_PASS)
    _write_client_script(alice2_script, port, ALICE_NAME, ALICE_PASS)
    _write_client_script(bob_script, port, BOB_NAME, BOB_PASS)

    server_stdout_path = run_dir / "server_stdout.log"
    alice1_stdout_path = run_dir / "alice1_stdout.log"
    alice2_stdout_path = run_dir / "alice2_stdout.log"
    bob_stdout_path = run_dir / "bob_stdout.log"

    server_proc: subprocess.Popen[str] | None = None
    alice1_proc: subprocess.Popen[str] | None = None
    alice2_proc: subprocess.Popen[str] | None = None
    bob_proc: subprocess.Popen[str] | None = None

    takeover_elapsed_sec = -1.0

    try:
        with (
            open(server_stdout_path, "w", encoding="utf-8") as srv_out,
            open(alice1_stdout_path, "w", encoding="utf-8") as a1_out,
            open(alice2_stdout_path, "w", encoding="utf-8") as a2_out,
            open(bob_stdout_path, "w", encoding="utf-8") as bob_out,
        ):
            server_proc = subprocess.Popen(
                [
                    str(server_env.dedicated_bin),
                    "--isolation-dir",
                    str(server_env.write_dir),
                    "--nocolor",
                    "--resume-demo",
                    str(server_env.demo_copy),
                    "--resume-frame",
                    str(target_frame),
                    "--resume-config",
                    str(resume_cfg_path),
                ],
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                cwd=str(server_env.write_dir),
                text=True,
            )

            wait_deadline = time.monotonic() + 20.0
            while time.monotonic() < wait_deadline:
                if "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2" in _read_text_safe(server_stdout_path):
                    break
                assert server_proc.poll() is None, (
                    f"Server exited early (rc={server_proc.poll()}).\n{_read_text_safe(server_stdout_path)}"
                )
                time.sleep(0.1)
            assert "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2" in _read_text_safe(server_stdout_path)

            # 2. Launch Alice1 and wait for CLIENT_CONNECTED player=0 AND INGAME (finished loading)
            #    so we also prove gp.myState resets from INGAME back to CONNECTED on takeover.
            alice1_proc = subprocess.Popen(
                [
                    str(alice1_env.headless_bin),
                    "--isolation-dir",
                    str(alice1_env.write_dir),
                    "--nocolor",
                    str(alice1_script),
                ],
                stdout=a1_out,
                stderr=subprocess.STDOUT,
                cwd=str(alice1_env.write_dir),
                text=True,
            )

            a1_deadline = time.monotonic() + 45.0
            a1_ingame = False
            while time.monotonic() < a1_deadline:
                srv_text = _read_text_safe(server_stdout_path)
                a1_text = _read_text_safe(alice1_stdout_path)
                assert server_proc.poll() is None, f"Server exited early:\n{srv_text[-2000:]}"
                assert alice1_proc.poll() is None, (
                    f"Alice1 exited early:\n{a1_text[-2000:]}"
                )
                if (
                    f"[BarResume] CLIENT_CONNECTED player={ALICE_SLOT} name={ALICE_NAME}" in srv_text
                    and "[Game::ClientReadNet]" in a1_text
                ):
                    # Brief pause so Alice1's NETMSG_PLAYERNAME is processed (gp.myState = INGAME).
                    time.sleep(0.5)
                    a1_ingame = True
                    break
                time.sleep(0.15)
            assert a1_ingame, (
                f"Alice1 did not reach INGAME during WAITING_FOR_CLIENTS.\n"
                f"Server stdout:\n{_read_text_safe(server_stdout_path)[-3000:]}"
            )
            assert "[BarResume] STATE=REPLAYING_DEMO" not in _read_text_safe(server_stdout_path)

            # 3. SIGKILL Alice1 while Bob still hasn't joined (still in WAITING_FOR_CLIENTS).
            alice1_proc.kill()
            alice1_proc.wait(timeout=5)
            alice1_proc = None
            kill_time = time.monotonic()

            # 4. Immediately (<2s, far below ReconnectTimeout=60) launch Alice2 with same password.
            alice2_proc = subprocess.Popen(
                [
                    str(alice2_env.headless_bin),
                    "--isolation-dir",
                    str(alice2_env.write_dir),
                    "--nocolor",
                    str(alice2_script),
                ],
                stdout=a2_out,
                stderr=subprocess.STDOUT,
                cwd=str(alice2_env.write_dir),
                text=True,
            )

            # 5. Assert immediate endpoint takeover (<25s, well below ReconnectTimeout=60) with
            #    CLIENT_DISCONNECTED followed by the second CLIENT_CONNECTED.
            takeover_deadline = time.monotonic() + 25.0
            took_over = False
            while time.monotonic() < takeover_deadline:
                srv_text = _read_text_safe(server_stdout_path)
                assert server_proc.poll() is None, f"Server exited during takeover:\n{srv_text[-2000:]}"
                assert alice2_proc.poll() is None, (
                    f"Alice2 was rejected/exited during takeover (rc={alice2_proc.poll()}).\n"
                    f"Alice2 log:\n{_read_text_safe(alice2_stdout_path)[-2000:]}\n"
                    f"Server stdout:\n{srv_text[-2000:]}"
                )
                if (
                    f"[BarResume] CLIENT_DISCONNECTED player={ALICE_SLOT}" in srv_text
                    and srv_text.count(f"[BarResume] CLIENT_CONNECTED player={ALICE_SLOT} name={ALICE_NAME}") >= 2
                ):
                    takeover_elapsed_sec = time.monotonic() - kill_time
                    took_over = True
                    break
                time.sleep(0.1)

            assert took_over, (
                f"Alice2 did not immediately replace stale Alice1 link in WAITING_FOR_CLIENTS!\n"
                f"Server stdout:\n{_read_text_safe(server_stdout_path)[-3000:]}\n"
                f"Alice2 log:\n{_read_text_safe(alice2_stdout_path)[-2000:]}"
            )
            assert takeover_elapsed_sec < 25.0, f"Takeover took too long ({takeover_elapsed_sec:.1f}s)"
            assert "[BarResume] STATE=REPLAYING_DEMO" not in _read_text_safe(server_stdout_path)

            # 6. Now launch Bob (player=1). Because Alice2's myState reset to CONNECTED,
            #    server waits for BOTH Alice2 and Bob to send NETMSG_PLAYERNAME before REPLAYING_DEMO.
            bob_proc = subprocess.Popen(
                [
                    str(bob_env.headless_bin),
                    "--isolation-dir",
                    str(bob_env.write_dir),
                    "--nocolor",
                    str(bob_script),
                ],
                stdout=bob_out,
                stderr=subprocess.STDOUT,
                cwd=str(bob_env.write_dir),
                text=True,
            )

            # 7. Wait for catch-up to 1800, SYNC_BARRIER 2/2, STATE=LIVE, and 120+ live frames.
            deadline = time.monotonic() + 180.0
            live_sync_reached = False
            alice2_done = False
            bob_done = False
            while time.monotonic() < deadline:
                srv_text = _read_text_safe(server_stdout_path)
                alice2_text = _read_text_safe(alice2_stdout_path) + "\n" + _read_text_safe(alice2_env.write_dir / "infolog.txt")
                bob_text = _read_text_safe(bob_stdout_path) + "\n" + _read_text_safe(bob_env.write_dir / "infolog.txt")

                if "[BarResume] DESYNC" in srv_text:
                    pytest.fail(f"Server reported DESYNC!\n{srv_text}")
                assert server_proc.poll() is None, f"Server exited prematurely:\n{srv_text[-3000:]}"
                assert alice2_proc.poll() is None, f"Alice2 exited prematurely:\n{alice2_text[-3000:]}"
                assert bob_proc.poll() is None, f"Bob exited prematurely:\n{bob_text[-3000:]}"

                live_sync_matches = re.findall(
                    r"\[BarResume\]\s+LIVE_SYNC\s+frame=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
                    srv_text,
                )
                if any(int(fr) >= end_frame for fr, _ in live_sync_matches):
                    live_sync_reached = True
                if "[BarResumeWidget] LIVE_FRAME_REACHED" in alice2_text:
                    alice2_done = True
                if "[BarResumeObserver] LIVE_FRAME_REACHED" in bob_text:
                    bob_done = True

                if live_sync_reached and alice2_done and bob_done:
                    break
                time.sleep(0.5)

            assert live_sync_reached and alice2_done and bob_done, (
                f"Timed out waiting for post-takeover live sync (live_sync={live_sync_reached}, "
                f"alice2={alice2_done}, bob={bob_done}).\n"
                f"Server stdout tail:\n{_read_text_safe(server_stdout_path)[-4000:]}"
            )
    finally:
        _terminate_process(alice1_proc)
        _terminate_process(alice2_proc)
        _terminate_process(bob_proc)
        _terminate_process(server_proc)

    srv_text = _read_text_safe(server_stdout_path)
    srv_infolog = _read_text_safe(server_env.write_dir / "infolog.txt")
    alice2_log = _read_text_safe(alice2_stdout_path) + "\n" + _read_text_safe(alice2_env.write_dir / "infolog.txt")
    bob_log = _read_text_safe(bob_stdout_path) + "\n" + _read_text_safe(bob_env.write_dir / "infolog.txt")

    # Verify ordering: CLIENT_CONNECTED(1) < CLIENT_DISCONNECTED < CLIENT_CONNECTED(2) < REPLAYING_DEMO
    connect_tok = f"[BarResume] CLIENT_CONNECTED player={ALICE_SLOT} name={ALICE_NAME}"
    disconn_tok = f"[BarResume] CLIENT_DISCONNECTED player={ALICE_SLOT}"
    first_conn_idx = srv_text.find(connect_tok)
    disconn_idx = srv_text.find(disconn_tok)
    second_conn_idx = srv_text.find(connect_tok, first_conn_idx + len(connect_tok))
    replay_idx = srv_text.find(f"[BarResume] STATE=REPLAYING_DEMO targetFrame={target_frame}")
    assert first_conn_idx >= 0 and disconn_idx > first_conn_idx and second_conn_idx > disconn_idx and replay_idx > second_conn_idx, (
        f"Unexpected telemetry ordering: first_conn={first_conn_idx}, disconn={disconn_idx}, "
        f"second_conn={second_conn_idx}, replay={replay_idx}\n{srv_text[-3000:]}"
    )

    assert f"[BarResume] CLIENT_CONNECTED player={BOB_SLOT} name={BOB_NAME}" in srv_text
    assert f"[BarResume] STATE=SYNC_BARRIER frame={target_frame} synced=2/2" in srv_text
    assert f"[BarResume] PLAYERNAME_UPDATE player={ALICE_SLOT} name={ALICE_NAME}" in srv_text
    assert f"[BarResume] PLAYERNAME_UPDATE player={BOB_SLOT} name={BOB_NAME}" in srv_text
    assert f"[BarResume] STATE=LIVE frame={target_frame}" in srv_text

    barrier_checksums = dict(
        re.findall(
            rf"\[BarResume\]\s+SYNC_CHECKSUM\s+frame={target_frame}\s+player=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
            srv_text,
        )
    )
    assert str(ALICE_SLOT) in barrier_checksums and str(BOB_SLOT) in barrier_checksums
    assert barrier_checksums[str(ALICE_SLOT)] == barrier_checksums[str(BOB_SLOT)], (
        f"Sync checksum mismatch at frame {target_frame}: {barrier_checksums}"
    )

    alice2_done_match = re.search(
        r"\[BarResumeWidget\] LIVE_FRAME_REACHED frame=(\d+) aliceName=(\S+) bobName=(\S+) checksum=(\S+)",
        alice2_log,
    )
    bob_done_match = re.search(
        r"\[BarResumeObserver\] LIVE_FRAME_REACHED frame=(\d+) aliceName=(\S+) bobName=(\S+) checksum=(\S+)",
        bob_log,
    )
    assert alice2_done_match is not None and bob_done_match is not None
    assert int(alice2_done_match.group(1)) >= end_frame and int(bob_done_match.group(1)) >= end_frame
    assert alice2_done_match.group(2) == ALICE_NAME and bob_done_match.group(2) == ALICE_NAME
    assert alice2_done_match.group(3) == BOB_NAME and bob_done_match.group(3) == BOB_NAME
    assert alice2_done_match.group(4) == bob_done_match.group(4), (
        f"Post-live client checksums diverged: alice2={alice2_done_match.group(4)} bob={bob_done_match.group(4)}"
    )

    _assert_no_desyncs("server_stdout", srv_text)
    _assert_no_desyncs("server_infolog", srv_infolog)
    _assert_no_desyncs("alice2_log", alice2_log)
    _assert_no_desyncs("bob_log", bob_log)

    bar_mtimes_after = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)
    assert bar_mtimes_after == bar_mtimes_before


def _install_resigned_slot_widget(
    write_dir: Path,
    *,
    tag: str,
    slot_a: int,
    slot_b: int,
    resigned_player: int,
    resigned_team: int,
    target_frame: int,
    end_frame: int,
    issue_order: bool,
) -> None:
    widgets_dir = write_dir / "LuaUI" / "Widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    order_block = ""
    if issue_order:
        order_block = f"""
    if (not orderIssued) and f >= ({target_frame} + 5) then
        local myTeam = Spring.GetMyTeamID()
        local units = Spring.GetTeamUnits(myTeam) or {{}}
        local orderedUnit = -1
        if #units > 0 then
            orderedUnit = units[1]
            local x, y, z = Spring.GetUnitPosition(orderedUnit)
            if x and y and z then
                pcall(Spring.GiveOrderToUnit, orderedUnit, CMD.MOVE, {{x + 48, y, z + 48}}, {{}})
            else
                pcall(Spring.GiveOrderToUnit, orderedUnit, CMD.STOP, {{}}, {{}})
            end
        end
        Spring.SendCommands("say [BarResumeResignTest] live action at frame " .. tostring(f))
        local myName = Spring.GetPlayerInfo(Spring.GetMyPlayerID())
        Spring.Echo("[{tag}] LIVE_ORDER_ISSUED frame=" .. tostring(f)
            .. " unit=" .. tostring(orderedUnit)
            .. " myName=" .. tostring(myName))
        orderIssued = true
    end
"""
    widget_code = f"""
function widget:GetInfo()
    return {{
        name = "BarResumeResignTest_{tag}",
        desc = "Verifies live resume past a pre-T player resignation",
        author = "bar-resume",
        date = "2026",
        license = "GPL v2",
        layer = 0,
        enabled = true,
    }}
end

local END_FRAME = {end_frame}
local orderIssued = false
local reportedDone = false

function widget:GameFrame(f)
{order_block}
    if (not reportedDone) and f >= END_FRAME then
        local nameA = Spring.GetPlayerInfo({slot_a})
        local nameB = Spring.GetPlayerInfo({slot_b})
        local _, _, resignedSpec = Spring.GetPlayerInfo({resigned_player})
        local _, _, resignedTeamDead = Spring.GetTeamInfo({resigned_team})
        local checksum = Spring.GetPrevFrameSyncChecksum and Spring.GetPrevFrameSyncChecksum() or 0
        Spring.Echo("[{tag}] LIVE_FRAME_REACHED frame=" .. tostring(f)
            .. " nameA=" .. tostring(nameA)
            .. " nameB=" .. tostring(nameB)
            .. " resignedSpec=" .. tostring(resignedSpec)
            .. " resignedTeamDead=" .. tostring(resignedTeamDead)
            .. " checksum=" .. tostring(checksum))
        reportedDone = true
    end
end
"""
    (widgets_dir / f"bar_resume_resign_{tag.lower()}.lua").write_text(widget_code, encoding="utf-8")


def test_resume_after_player_resigned_before_target_frame():
    """Verify TS analyzer + live two-client resume strictly after a pre-T resignation/team_died event."""
    if not RESIGN_DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture with early resignation not found: {RESIGN_DEMO_FIXTURE}")

    bar_mtimes_before = _snapshot_bar_mtimes(BAR_DATA_DIR, RESIGN_DEMO_FIXTURE)

    run_dir = SANDBOX_ROOT / "resigned_before_target_frame"
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)

    server_env = sandbox.create_isolated_env(run_dir / "server", BAR_DATA_DIR, RESIGN_DEMO_FIXTURE)
    alpha_env = sandbox.create_isolated_env(run_dir / "alpha", BAR_DATA_DIR, RESIGN_DEMO_FIXTURE)
    beta_env = sandbox.create_isolated_env(run_dir / "beta", BAR_DATA_DIR, RESIGN_DEMO_FIXTURE)

    for env_paths in (server_env, alpha_env, beta_env):
        _link_engine_base_assets(env_paths.write_dir, BAR_DATA_DIR)

    _write_server_settings(server_env.write_dir)
    _write_client_settings(alpha_env.write_dir)
    _write_client_settings(beta_env.write_dir)

    # 1. Run pure-TS analyzer on the sandbox copy to locate earliest resignation/team_died
    #    and verify resigned status strictly after that event.
    analyzer_script = r"""
import fs from "node:fs";
import { parseSdfzBuffer } from "./server/dist/src/analyzer/sdfzParser.js";
import { analyzeAtFrame } from "./server/dist/src/analyzer/timeline.js";

const demoPath = process.argv[1];
const parsed = await parseSdfzBuffer(fs.readFileSync(demoPath));
const resignEvents = parsed.events.filter(
  (e) => e.type === "resign" || e.type === "giveaway" || e.type === "team_died"
);
if (resignEvents.length === 0) {
  throw new Error("No resign/giveaway/team_died events found");
}
const first = resignEvents[0];
const targetFrame = first.frame + 300;
const beforeSnap = analyzeAtFrame(parsed, Math.max(0, first.frame - 30));
const afterSnap = analyzeAtFrame(parsed, targetFrame);
const resignedAfter = afterSnap.players.filter((p) => p.status === "resigned");
const activeAfter = afterSnap.players.filter((p) => p.status === "active" && !p.isAI);
console.log(JSON.stringify({
  firstEvent: first,
  targetFrame,
  beforeStatuses: Object.fromEntries(
    resignedAfter.map((r) => [
      r.playerNum,
      beforeSnap.players.find((p) => p.playerNum === r.playerNum)?.status ?? null,
    ])
  ),
  resignedAfter: resignedAfter.map((p) => ({ playerNum: p.playerNum, teamId: p.teamId, name: p.name, status: p.status })),
  activeAfter: activeAfter.map((p) => ({ playerNum: p.playerNum, teamId: p.teamId, allyTeamId: p.allyTeamId, name: p.name })),
}));
"""
    analyzer_proc = subprocess.run(
        ["node", "--input-type=module", "-e", analyzer_script, str(server_env.demo_copy)],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    )
    analysis = json.loads(analyzer_proc.stdout.strip())
    resign_frame = int(analysis["firstEvent"]["frame"])
    target_frame = int(analysis["targetFrame"])
    assert target_frame == resign_frame + 300
    assert len(analysis["resignedAfter"]) >= 1, f"Analyzer did not mark any player resigned at {target_frame}: {analysis}"

    resigned_entry = analysis["resignedAfter"][0]
    resigned_player = int(resigned_entry["playerNum"])
    resigned_team = int(resigned_entry["teamId"])
    assert analysis["beforeStatuses"][str(resigned_player)] == "active", (
        f"Expected resigned player {resigned_player} to be active before frame {resign_frame}: {analysis}"
    )

    # Pick two active non-resigned human slots (prefer opposing allyTeams).
    active_list = analysis["activeAfter"]
    assert len(active_list) >= 2
    slot_a_info = active_list[0]
    slot_b_info = next(
        (p for p in active_list[1:] if p["allyTeamId"] != slot_a_info["allyTeamId"]),
        active_list[1],
    )
    slot_a = int(slot_a_info["playerNum"])
    team_a = int(slot_a_info["teamId"])
    slot_b = int(slot_b_info["playerNum"])
    team_b = int(slot_b_info["teamId"])

    alpha_name = "ResignSwappedAlpha"
    alpha_pass = "resume_pw_resign_alpha"
    beta_name = "ResignSwappedBeta"
    beta_pass = "resume_pw_resign_beta"
    end_frame = target_frame + 120

    _install_resigned_slot_widget(
        alpha_env.write_dir,
        tag="ResignAlpha",
        slot_a=slot_a,
        slot_b=slot_b,
        resigned_player=resigned_player,
        resigned_team=resigned_team,
        target_frame=target_frame,
        end_frame=end_frame,
        issue_order=True,
    )
    _install_resigned_slot_widget(
        beta_env.write_dir,
        tag="ResignBeta",
        slot_a=slot_a,
        slot_b=slot_b,
        resigned_player=resigned_player,
        resigned_team=resigned_team,
        target_frame=target_frame,
        end_frame=end_frame,
        issue_order=False,
    )

    port = _pick_free_udp_port()
    resume_cfg = {
        "hostPort": port,
        "keepDemoChat": False,
        "handoffCountdownSec": 1,
        "slots": [
            {
                "playerNum": slot_a,
                "role": "human",
                "newName": alpha_name,
                "password": alpha_pass,
                "teamId": team_a,
            },
            {
                "playerNum": slot_b,
                "role": "human",
                "newName": beta_name,
                "password": beta_pass,
                "teamId": team_b,
            },
        ],
        "aiWorkers": [],
    }
    resume_cfg_path = run_dir / "resume.json"
    resume_cfg_path.write_text(json.dumps(resume_cfg, indent=2), encoding="utf-8")

    alpha_script = run_dir / "alpha_connect.txt"
    beta_script = run_dir / "beta_connect.txt"
    _write_client_script(alpha_script, port, alpha_name, alpha_pass)
    _write_client_script(beta_script, port, beta_name, beta_pass)

    server_stdout_path = run_dir / "server_stdout.log"
    alpha_stdout_path = run_dir / "alpha_stdout.log"
    beta_stdout_path = run_dir / "beta_stdout.log"

    server_proc: subprocess.Popen[str] | None = None
    alpha_proc: subprocess.Popen[str] | None = None
    beta_proc: subprocess.Popen[str] | None = None

    try:
        with (
            open(server_stdout_path, "w", encoding="utf-8") as srv_out,
            open(alpha_stdout_path, "w", encoding="utf-8") as a_out,
            open(beta_stdout_path, "w", encoding="utf-8") as b_out,
        ):
            server_proc = subprocess.Popen(
                [
                    str(server_env.dedicated_bin),
                    "--isolation-dir",
                    str(server_env.write_dir),
                    "--nocolor",
                    "--resume-demo",
                    str(server_env.demo_copy),
                    "--resume-frame",
                    str(target_frame),
                    "--resume-config",
                    str(resume_cfg_path),
                ],
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                cwd=str(server_env.write_dir),
                text=True,
            )

            wait_deadline = time.monotonic() + 20.0
            while time.monotonic() < wait_deadline:
                if "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2" in _read_text_safe(server_stdout_path):
                    break
                assert server_proc.poll() is None, (
                    f"Server exited early:\n{_read_text_safe(server_stdout_path)}"
                )
                time.sleep(0.1)
            assert "[BarResume] STATE=WAITING_FOR_CLIENTS expected=2" in _read_text_safe(server_stdout_path)

            alpha_proc = subprocess.Popen(
                [
                    str(alpha_env.headless_bin),
                    "--isolation-dir",
                    str(alpha_env.write_dir),
                    "--nocolor",
                    str(alpha_script),
                ],
                stdout=a_out,
                stderr=subprocess.STDOUT,
                cwd=str(alpha_env.write_dir),
                text=True,
            )
            beta_proc = subprocess.Popen(
                [
                    str(beta_env.headless_bin),
                    "--isolation-dir",
                    str(beta_env.write_dir),
                    "--nocolor",
                    str(beta_script),
                ],
                stdout=b_out,
                stderr=subprocess.STDOUT,
                cwd=str(beta_env.write_dir),
                text=True,
            )

            deadline = time.monotonic() + 240.0
            live_sync_reached = False
            alpha_done = False
            beta_done = False
            while time.monotonic() < deadline:
                srv_text = _read_text_safe(server_stdout_path)
                alpha_text = _read_text_safe(alpha_stdout_path) + "\n" + _read_text_safe(alpha_env.write_dir / "infolog.txt")
                beta_text = _read_text_safe(beta_stdout_path) + "\n" + _read_text_safe(beta_env.write_dir / "infolog.txt")

                if "[BarResume] DESYNC" in srv_text:
                    pytest.fail(f"Server reported DESYNC!\n{srv_text}")
                assert server_proc.poll() is None, f"Server exited early:\n{srv_text[-3000:]}"
                assert alpha_proc.poll() is None, f"Alpha exited early:\n{alpha_text[-3000:]}"
                assert beta_proc.poll() is None, f"Beta exited early:\n{beta_text[-3000:]}"

                live_sync_matches = re.findall(
                    r"\[BarResume\]\s+LIVE_SYNC\s+frame=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
                    srv_text,
                )
                if any(int(fr) >= end_frame for fr, _ in live_sync_matches):
                    live_sync_reached = True
                if "[ResignAlpha] LIVE_FRAME_REACHED" in alpha_text:
                    alpha_done = True
                if "[ResignBeta] LIVE_FRAME_REACHED" in beta_text:
                    beta_done = True

                if live_sync_reached and alpha_done and beta_done:
                    break
                time.sleep(0.5)

            assert live_sync_reached and alpha_done and beta_done, (
                f"Timed out waiting for post-resignation live sync (live_sync={live_sync_reached}, "
                f"alpha={alpha_done}, beta={beta_done}).\n"
                f"Server stdout tail:\n{_read_text_safe(server_stdout_path)[-4000:]}"
            )
    finally:
        _terminate_process(alpha_proc)
        _terminate_process(beta_proc)
        _terminate_process(server_proc)

    srv_text = _read_text_safe(server_stdout_path)
    srv_infolog = _read_text_safe(server_env.write_dir / "infolog.txt")
    alpha_log = _read_text_safe(alpha_stdout_path) + "\n" + _read_text_safe(alpha_env.write_dir / "infolog.txt")
    beta_log = _read_text_safe(beta_stdout_path) + "\n" + _read_text_safe(beta_env.write_dir / "infolog.txt")

    assert f"[BarResume] STATE=REPLAYING_DEMO targetFrame={target_frame}" in srv_text
    assert f"[BarResume] STATE=SYNC_BARRIER frame={target_frame} synced=2/2" in srv_text
    assert f"[BarResume] PLAYERNAME_UPDATE player={slot_a} name={alpha_name}" in srv_text
    assert f"[BarResume] PLAYERNAME_UPDATE player={slot_b} name={beta_name}" in srv_text
    assert f"[BarResume] STATE=LIVE frame={target_frame}" in srv_text

    barrier_checksums = dict(
        re.findall(
            rf"\[BarResume\]\s+SYNC_CHECKSUM\s+frame={target_frame}\s+player=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
            srv_text,
        )
    )
    assert str(slot_a) in barrier_checksums and str(slot_b) in barrier_checksums
    assert barrier_checksums[str(slot_a)] == barrier_checksums[str(slot_b)], (
        f"Sync checksum mismatch at frame {target_frame}: {barrier_checksums}"
    )

    order_match = re.search(
        r"\[ResignAlpha\] LIVE_ORDER_ISSUED frame=(\d+) unit=(\d+) myName=(\S+)",
        alpha_log,
    )
    assert order_match is not None, f"Missing Alpha LIVE_ORDER_ISSUED:\n{alpha_log[-2000:]}"
    assert order_match.group(3) == alpha_name
    assert f"<{alpha_name}> [BarResumeResignTest] live action at frame" in beta_log

    alpha_done_match = re.search(
        r"\[ResignAlpha\] LIVE_FRAME_REACHED frame=(\d+) nameA=(\S+) nameB=(\S+) resignedSpec=(\S+) resignedTeamDead=(\S+) checksum=(\S+)",
        alpha_log,
    )
    beta_done_match = re.search(
        r"\[ResignBeta\] LIVE_FRAME_REACHED frame=(\d+) nameA=(\S+) nameB=(\S+) resignedSpec=(\S+) resignedTeamDead=(\S+) checksum=(\S+)",
        beta_log,
    )
    assert alpha_done_match is not None and beta_done_match is not None
    assert int(alpha_done_match.group(1)) >= end_frame and int(beta_done_match.group(1)) >= end_frame
    assert alpha_done_match.group(2) == alpha_name and beta_done_match.group(2) == alpha_name
    assert alpha_done_match.group(3) == beta_name and beta_done_match.group(3) == beta_name
    assert alpha_done_match.group(4) == "true" and beta_done_match.group(4) == "true", (
        f"Expected resigned player {resigned_player} to be spectator in live engine; "
        f"alpha={alpha_done_match.groups()} beta={beta_done_match.groups()}"
    )
    assert alpha_done_match.group(5) == "true" and beta_done_match.group(5) == "true", (
        f"Expected resigned team {resigned_team} to be dead in live engine; "
        f"alpha={alpha_done_match.groups()} beta={beta_done_match.groups()}"
    )
    assert alpha_done_match.group(6) == beta_done_match.group(6), (
        f"Client-side checksums diverged at frame {end_frame}: "
        f"alpha={alpha_done_match.group(6)} beta={beta_done_match.group(6)}"
    )

    _assert_no_desyncs("server_stdout", srv_text)
    _assert_no_desyncs("server_infolog", srv_infolog)
    _assert_no_desyncs("alpha_log", alpha_log)
    _assert_no_desyncs("beta_log", beta_log)

    bar_mtimes_after = _snapshot_bar_mtimes(BAR_DATA_DIR, RESIGN_DEMO_FIXTURE)
    assert bar_mtimes_after == bar_mtimes_before, (
        f"Host BAR data/state dir was modified! before={bar_mtimes_before} after={bar_mtimes_after}"
    )
