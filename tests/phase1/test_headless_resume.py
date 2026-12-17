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
DEMO_FIXTURE = (
    BAR_DATA_DIR
    / "demos"
    / "2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz"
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

    assert "[BarResumeWidget] LIVE_ORDER_ISSUED" in alice_log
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
            while time.monotonic() < deadline:
                if "[BarResume] STATE=WAITING_FOR_CLIENTS expected=1" in _read_text_safe(server_stdout_path):
                    break
                assert server_proc.poll() is None
                time.sleep(0.1)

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

            client_proc.wait(timeout=30.0)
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
