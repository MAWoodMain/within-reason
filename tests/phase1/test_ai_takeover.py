"""End-to-end sharded spring-headless BARb AI takeover tests (Phase 1, Task 5).

Launches the patched ``spring-dedicated`` server in ``--resume-demo`` mode
against a sandboxed copy of a real BAR ``2026.09.03`` replay and connects:
- 1 human ``spring-headless`` client (Alice -> playerNum 0, team 0)
- 2 sharded ``spring-headless`` AI workers (Worker 0 -> playerNum 12,
  Worker 1 -> playerNum 13) each running ``within_reason_ai_worker.lua`` and
  reading ``<write_dir>/within_reason_worker.json``.

Test 1 (5:00, frame 9000):
  Splits 6 unfilled teams across both allyTeams (teams [1, 2, 3] on Worker 0,
  teams [6, 7, 8] on Worker 1) and verifies:
  1. Zero AIs are created during 0..targetFrame-1.
  2. At targetFrame, both workers attach BARb cleanly via /aicontrol with
     zero init failures.
  3. Server transitions to STATE=LIVE, runs 600+ live frames (20s sim time),
     BARb issues real NETMSG_AICOMMAND packets across both workers, and zero
     desyncs occur across server, human client, and both AI workers.
  4. Host BAR data directory mtimes remain completely untouched.

Test 2 (15:00, frame 27000):
  Tests mid-game / potentially commander-less base adoption across 2 sharded
  workers (teams [1, 2] on Worker 0, teams [6, 7] on Worker 1) for 600+ live
  frames with zero crashes and zero desyncs, logging base/commander metrics.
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
from dataclasses import dataclass
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sandbox

REPO_ROOT = Path(__file__).resolve().parents[2]
WIDGET_SRC = REPO_ROOT / "ai-worker" / "LuaUI" / "Widgets" / "within_reason_ai_worker.lua"
BAR_DATA_DIR = Path.home() / ".var/app/info.beyondallreason.bar/data"
DEMO_FIXTURE = (
    BAR_DATA_DIR
    / "demos"
    / "2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz"
)
SANDBOX_ROOT = REPO_ROOT / ".test-sandbox" / "ai_takeover"

HUMAN_SLOT = 0
HUMAN_TEAM = 0
HUMAN_NAME = "TestHumanAlice"
HUMAN_PASS = "resume_pw_human_001"

POST_LIVE_FRAMES = 600


@dataclass(frozen=True)
class WorkerSpec:
    worker_index: int
    player_num: int
    name: str
    password: str
    assignments: tuple[dict, ...]

    @property
    def assigned_teams(self) -> list[int]:
        return [int(a["teamId"]) for a in self.assignments]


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
    (write_dir / "springsettings.cfg").write_text(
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
    (write_dir / "springsettings.cfg").write_text(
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


def _install_human_observer_widget(
    write_dir: Path,
    target_frame: int,
    end_frame: int,
    ai_teams: list[int],
) -> None:
    widgets_dir = write_dir / "LuaUI" / "Widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    ai_teams_lua = ", ".join(str(t) for t in ai_teams)
    widget_code = f"""
function widget:GetInfo()
    return {{
        name = "BarResumeAITakeoverObserver",
        desc = "Verifies zero pre-T AIs, observes post-T BARb AI activity and sync checksum",
        author = "bar-resume",
        date = "2026",
        license = "GPL v2",
        layer = 0,
        enabled = true,
    }}
end

local TARGET_FRAME = {target_frame}
local END_FRAME = {end_frame}
local AI_TEAMS = {{{ai_teams_lua}}}
local AI_TEAM_SET = {{}}
for _, t in ipairs(AI_TEAMS) do
    AI_TEAM_SET[t] = true
end

local preTargetAIMax = 0
local reportedPreTarget = false
local reportedSnapshot = false
local reportedDone = false
local teamCmdCounts = {{}}
for _, t in ipairs(AI_TEAMS) do
    teamCmdCounts[t] = 0
end

local function countActiveAIs()
    local n = 0
    for _, t in ipairs(Spring.GetTeamList() or {{}}) do
        local _, _, _, isAI = Spring.GetTeamInfo(t, false)
        if isAI then
            n = n + 1
        end
    end
    return n
end

local function countTeamUnitsAndCommanders(teamID)
    local units = Spring.GetTeamUnits(teamID) or {{}}
    local comms = 0
    for _, uID in ipairs(units) do
        local uDefID = Spring.GetUnitDefID(uID)
        local uDef = uDefID and UnitDefs[uDefID]
        if uDef and uDef.customParams and uDef.customParams.iscommander then
            comms = comms + 1
        end
    end
    return #units, comms
end

function widget:UnitCommand(unitID, unitDefID, unitTeam, cmdID, cmdParams, cmdOpts, cmdTag, synced)
    local f = Spring.GetGameFrame()
    if f > TARGET_FRAME and AI_TEAM_SET[unitTeam] then
        teamCmdCounts[unitTeam] = (teamCmdCounts[unitTeam] or 0) + 1
    end
end

function widget:GameFrame(f)
    if f < TARGET_FRAME then
        local aiCount = countActiveAIs()
        if aiCount > preTargetAIMax then
            preTargetAIMax = aiCount
        end
        if (not reportedPreTarget) and f == (TARGET_FRAME - 1) then
            Spring.Echo("[BarResumeHumanObserver] PRE_TARGET_AI_CHECK frame=" .. tostring(f)
                .. " maxAIs=" .. tostring(preTargetAIMax))
            reportedPreTarget = true
        end
    end

    if (not reportedSnapshot) and f >= (TARGET_FRAME + 1) then
        local parts = {{}}
        for _, t in ipairs(AI_TEAMS) do
            local _, leader, isDead, isAI = Spring.GetTeamInfo(t, false)
            local nUnits, nComms = countTeamUnitsAndCommanders(t)
            parts[#parts + 1] = string.format(
                "t%d(ai=%s,leader=%s,dead=%s,units=%d,comms=%d)",
                t, tostring(isAI), tostring(leader), tostring(isDead), nUnits, nComms
            )
        end
        Spring.Echo("[BarResumeHumanObserver] POST_TARGET_SNAPSHOT frame=" .. tostring(f)
            .. " " .. table.concat(parts, " "))
        reportedSnapshot = true
    end

    if (not reportedDone) and f >= END_FRAME then
        local activeAIs = countActiveAIs()
        local checksum = Spring.GetPrevFrameSyncChecksum and Spring.GetPrevFrameSyncChecksum() or 0
        local cmdParts = {{}}
        for _, t in ipairs(AI_TEAMS) do
            cmdParts[#cmdParts + 1] = string.format("t%d=%d", t, teamCmdCounts[t] or 0)
        end
        Spring.Echo("[BarResumeHumanObserver] LIVE_FRAME_REACHED frame=" .. tostring(f)
            .. " activeAIs=" .. tostring(activeAIs)
            .. " checksum=" .. tostring(checksum)
            .. " cmds=" .. table.concat(cmdParts, ","))
        reportedDone = true
    end
end
"""
    (widgets_dir / "bar_resume_ai_takeover_observer.lua").write_text(
        widget_code, encoding="utf-8"
    )


def _install_ai_worker_widget(
    write_dir: Path,
    target_frame: int,
    assignments: tuple[dict, ...],
) -> None:
    assert WIDGET_SRC.is_file(), f"Missing AI worker widget: {WIDGET_SRC}"
    widgets_dir = write_dir / "LuaUI" / "Widgets"
    widgets_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(WIDGET_SRC, widgets_dir / "within_reason_ai_worker.lua")

    worker_cfg = {
        "targetFrame": target_frame,
        "assignments": list(assignments),
    }
    config_dir = write_dir / "LuaUI" / "Config"
    config_dir.mkdir(parents=True, exist_ok=True)
    (config_dir / "within_reason_worker.json").write_text(
        json.dumps(worker_cfg, indent=2), encoding="utf-8"
    )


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


def _assert_no_ai_init_errors(label: str, text: str) -> None:
    error_patterns = [
        r"AI failed to init",
        r"Failed to load Skirmish AI",
        r"not allowed to let a Skirmish AI take over",
        r"not a valid Skirmish AI",
        r"not allowed to use /aicontrol",
        r"there is already an AI controlling this team",
    ]
    for pat in error_patterns:
        matches = re.findall(pat, text, flags=re.IGNORECASE)
        assert not matches, f"AI init error detected in {label} (pattern {pat!r}): {matches}"


def _run_sharded_ai_takeover(
    run_name: str,
    target_frame: int,
    workers: list[WorkerSpec],
    post_live_frames: int = POST_LIVE_FRAMES,
    timeout_sec: float = 360.0,
) -> dict[str, object]:
    if not DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture not found: {DEMO_FIXTURE}")

    assert WIDGET_SRC.is_file(), f"AI worker LuaUI widget does not exist yet: {WIDGET_SRC}"

    bar_mtimes_before = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)

    run_dir = SANDBOX_ROOT / run_name
    if run_dir.exists():
        shutil.rmtree(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)

    server_env = sandbox.create_isolated_env(run_dir / "server", BAR_DATA_DIR, DEMO_FIXTURE)
    human_env = sandbox.create_isolated_env(run_dir / "human", BAR_DATA_DIR, DEMO_FIXTURE)
    worker_envs = [
        sandbox.create_isolated_env(run_dir / f"worker_{w.worker_index}", BAR_DATA_DIR, DEMO_FIXTURE)
        for w in workers
    ]

    for env_paths in [server_env, human_env, *worker_envs]:
        _link_engine_base_assets(env_paths.write_dir, BAR_DATA_DIR)

    _write_server_settings(server_env.write_dir)
    _write_client_settings(human_env.write_dir)
    for w_env in worker_envs:
        _write_client_settings(w_env.write_dir)

    all_ai_teams = [t for w in workers for t in w.assigned_teams]
    end_frame = target_frame + post_live_frames

    _install_human_observer_widget(human_env.write_dir, target_frame, end_frame, all_ai_teams)
    for w, w_env in zip(workers, worker_envs):
        _install_ai_worker_widget(w_env.write_dir, target_frame, w.assignments)

    port = _pick_free_udp_port()
    resume_cfg = {
        "hostPort": port,
        "keepDemoChat": False,
        "handoffCountdownSec": 1,
        "slots": [
            {
                "playerNum": HUMAN_SLOT,
                "role": "human",
                "newName": HUMAN_NAME,
                "password": HUMAN_PASS,
                "teamId": HUMAN_TEAM,
            }
        ],
        "aiWorkers": [
            {
                "workerIndex": w.worker_index,
                "playerNum": w.player_num,
                "name": w.name,
                "password": w.password,
                "assignedTeams": w.assigned_teams,
            }
            for w in workers
        ],
    }
    resume_cfg_path = run_dir / "resume.json"
    resume_cfg_path.write_text(json.dumps(resume_cfg, indent=2), encoding="utf-8")

    human_script = run_dir / "human_connect.txt"
    _write_client_script(human_script, port, HUMAN_NAME, HUMAN_PASS)
    worker_scripts = []
    for w in workers:
        wp = run_dir / f"worker_{w.worker_index}_connect.txt"
        _write_client_script(wp, port, w.name, w.password)
        worker_scripts.append(wp)

    server_stdout_path = run_dir / "server_stdout.log"
    human_stdout_path = run_dir / "human_stdout.log"
    worker_stdout_paths = [run_dir / f"worker_{w.worker_index}_stdout.log" for w in workers]

    server_proc: subprocess.Popen[str] | None = None
    human_proc: subprocess.Popen[str] | None = None
    worker_procs: list[subprocess.Popen[str] | None] = [None] * len(workers)

    expected_clients = 1 + len(workers)
    server_cmd = [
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
    ]

    open_files = []
    try:
        srv_out = open(server_stdout_path, "w", encoding="utf-8")
        human_out = open(human_stdout_path, "w", encoding="utf-8")
        worker_outs = [open(p, "w", encoding="utf-8") for p in worker_stdout_paths]
        open_files = [srv_out, human_out, *worker_outs]

        server_proc = subprocess.Popen(
            server_cmd,
            stdout=srv_out,
            stderr=subprocess.STDOUT,
            cwd=str(server_env.write_dir),
            text=True,
        )

        wait_deadline = time.monotonic() + 20.0
        server_ready = False
        while time.monotonic() < wait_deadline:
            srv_text = _read_text_safe(server_stdout_path)
            if f"[BarResume] STATE=WAITING_FOR_CLIENTS expected={expected_clients}" in srv_text:
                server_ready = True
                break
            if server_proc.poll() is not None:
                break
            time.sleep(0.1)

        if not server_ready:
            pytest.fail(
                f"Server did not reach WAITING_FOR_CLIENTS expected={expected_clients} "
                f"(rc={server_proc.poll()}).\nServer output:\n{_read_text_safe(server_stdout_path)}"
            )

        human_proc = subprocess.Popen(
            [
                str(human_env.headless_bin),
                "--isolation-dir",
                str(human_env.write_dir),
                "--nocolor",
                str(human_script),
            ],
            stdout=human_out,
            stderr=subprocess.STDOUT,
            cwd=str(human_env.write_dir),
            text=True,
        )

        for idx, (w_env, w_script, w_out) in enumerate(zip(worker_envs, worker_scripts, worker_outs)):
            worker_procs[idx] = subprocess.Popen(
                [
                    str(w_env.headless_bin),
                    "--isolation-dir",
                    str(w_env.write_dir),
                    "--nocolor",
                    str(w_script),
                ],
                stdout=w_out,
                stderr=subprocess.STDOUT,
                cwd=str(w_env.write_dir),
                text=True,
            )

        deadline = time.monotonic() + timeout_sec
        live_sync_reached = False
        human_done = False

        while time.monotonic() < deadline:
            srv_text = _read_text_safe(server_stdout_path)
            human_log = _read_text_safe(human_stdout_path) + "\n" + _read_text_safe(human_env.write_dir / "infolog.txt")

            if "[BarResume] DESYNC" in srv_text:
                pytest.fail(f"Server reported DESYNC!\n{srv_text[-4000:]}")

            live_sync_matches = re.findall(
                r"\[BarResume\]\s+LIVE_SYNC\s+frame=(\d+)\s+checksum=0x([0-9a-fA-F]+)",
                srv_text,
            )
            if any(int(fr) >= end_frame for fr, _ in live_sync_matches):
                live_sync_reached = True

            if "[BarResumeHumanObserver] LIVE_FRAME_REACHED" in human_log:
                human_done = True

            if live_sync_reached and human_done:
                break

            if server_proc.poll() is not None:
                pytest.fail(
                    f"Server exited prematurely (rc={server_proc.poll()}).\n"
                    f"Server stdout:\n{srv_text[-4000:]}"
                )
            if human_proc.poll() is not None:
                pytest.fail(
                    f"Human client exited prematurely (rc={human_proc.poll()}).\n"
                    f"Human log:\n{human_log[-4000:]}\nServer stdout:\n{srv_text[-3000:]}"
                )
            for idx, wp in enumerate(worker_procs):
                if wp is not None and wp.poll() is not None:
                    w_log = _read_text_safe(worker_stdout_paths[idx]) + "\n" + _read_text_safe(worker_envs[idx].write_dir / "infolog.txt")
                    pytest.fail(
                        f"AI Worker {idx} exited prematurely (rc={wp.poll()}).\n"
                        f"Worker {idx} log:\n{w_log[-4000:]}\nServer stdout:\n{srv_text[-3000:]}"
                    )

            time.sleep(0.5)

        assert live_sync_reached, (
            f"Timed out waiting for LIVE_SYNC >= {end_frame}.\n"
            f"Server stdout tail:\n{_read_text_safe(server_stdout_path)[-4000:]}"
        )
        assert human_done, (
            f"Timed out waiting for human observer LIVE_FRAME_REACHED >= {end_frame}.\n"
            f"Human log tail:\n{_read_text_safe(human_env.write_dir / 'infolog.txt')[-4000:]}\n"
            f"Server stdout tail:\n{_read_text_safe(server_stdout_path)[-3000:]}"
        )
    finally:
        for wp in worker_procs:
            _terminate_process(wp)
        _terminate_process(human_proc)
        _terminate_process(server_proc)
        for fh in open_files:
            try:
                fh.close()
            except Exception:
                pass

    srv_text = _read_text_safe(server_stdout_path)
    srv_infolog = _read_text_safe(server_env.write_dir / "infolog.txt")
    human_log = _read_text_safe(human_stdout_path) + "\n" + _read_text_safe(human_env.write_dir / "infolog.txt")
    worker_logs = [
        _read_text_safe(p) + "\n" + _read_text_safe(env.write_dir / "infolog.txt")
        for p, env in zip(worker_stdout_paths, worker_envs)
    ]

    # 1. Server state machine transitions
    assert f"[BarResume] STATE=WAITING_FOR_CLIENTS expected={expected_clients}" in srv_text
    assert f"[BarResume] STATE=REPLAYING_DEMO targetFrame={target_frame}" in srv_text
    assert f"[BarResume] STATE=SYNC_BARRIER frame={target_frame} synced={expected_clients}/{expected_clients}" in srv_text
    assert f"[BarResume] STATE=LIVE frame={target_frame}" in srv_text

    # 2. Zero AIs created during 0..targetFrame-1
    pre_target_match = re.search(
        r"\[BarResumeHumanObserver\] PRE_TARGET_AI_CHECK frame=(\d+) maxAIs=(\d+)",
        human_log,
    )
    assert pre_target_match is not None, f"Missing PRE_TARGET_AI_CHECK in human log:\n{human_log[-2000:]}"
    assert int(pre_target_match.group(2)) == 0, (
        f"Expected 0 AIs before targetFrame {target_frame}, saw maxAIs={pre_target_match.group(2)}"
    )

    sync_barrier_pos = srv_text.find(f"[BarResume] STATE=SYNC_BARRIER frame={target_frame} synced={expected_clients}/{expected_clients}")
    first_ai_attach_pos = srv_text.find("[BarResume] AI_ATTACHED")
    assert first_ai_attach_pos != -1, f"Server never logged AI_ATTACHED:\n{srv_text[-4000:]}"
    assert first_ai_attach_pos > sync_barrier_pos, (
        f"AI_ATTACHED occurred before SYNC_BARRIER synced={expected_clients}/{expected_clients}!"
    )

    # 3. Every assigned team attached via /aicontrol on its sharded worker & reached AI_ALIVE on server
    for w, w_log in zip(workers, worker_logs):
        _assert_no_ai_init_errors(f"worker_{w.worker_index}", w_log)
        for team_id in w.assigned_teams:
            assert re.search(rf"\[WithinReasonAIWorker\]\s+attached\s+team={team_id}\b", w_log), (
                f"Worker {w.worker_index} did not log '[WithinReasonAIWorker] attached team={team_id}'.\n"
                f"Worker log tail:\n{w_log[-3000:]}"
            )
            assert re.search(
                rf"\[BarResume\]\s+AI_ATTACHED\s+player={w.player_num}\s+ai=\d+\s+team={team_id}\b",
                srv_text,
            ), f"Server missing AI_ATTACHED for worker {w.player_num} team={team_id}.\n{srv_text[-3000:]}"
            assert re.search(
                rf"\[BarResume\]\s+AI_ALIVE\s+player={w.player_num}\s+ai=\d+\s+team={team_id}\b",
                srv_text,
            ), f"Server missing AI_ALIVE for worker {w.player_num} team={team_id}.\n{srv_text[-3000:]}"

    # 4. BARb actually issues real NETMSG_AICOMMAND packets in Live mode across workers
    ai_cmd_matches = re.findall(
        r"\[BarResume\]\s+AI_COMMAND\s+player=(\d+)\s+ai=(\d+)\s+team=(\d+)\s+count=(\d+)",
        srv_text,
    )
    assert ai_cmd_matches, f"No BARb NETMSG_AICOMMAND logged by server in Live mode!\n{srv_text[-4000:]}"

    teams_with_server_cmds: dict[int, int] = {}
    players_with_server_cmds: set[int] = set()
    for p_str, _ai_str, t_str, c_str in ai_cmd_matches:
        p_num = int(p_str)
        t_num = int(t_str)
        c_num = int(c_str)
        players_with_server_cmds.add(p_num)
        teams_with_server_cmds[t_num] = max(teams_with_server_cmds.get(t_num, 0), c_num)

    for w in workers:
        assert w.player_num in players_with_server_cmds, (
            f"Worker {w.worker_index} (player={w.player_num}) issued 0 NETMSG_AICOMMANDs!\n"
            f"Observed commands: {teams_with_server_cmds}"
        )
    assert len(teams_with_server_cmds) >= len(all_ai_teams), (
        f"Expected all {len(all_ai_teams)} BARb teams ({all_ai_teams}) to issue NETMSG_AICOMMANDs, "
        f"got: {teams_with_server_cmds}"
    )

    # 5. Human observer confirms active AIs and 600+ live frames reached
    human_done_match = re.search(
        r"\[BarResumeHumanObserver\] LIVE_FRAME_REACHED frame=(\d+) activeAIs=(\d+) checksum=(\S+) cmds=(\S+)",
        human_log,
    )
    assert human_done_match is not None, f"Missing LIVE_FRAME_REACHED in human log:\n{human_log[-2000:]}"
    assert int(human_done_match.group(1)) >= end_frame
    assert int(human_done_match.group(2)) >= len(all_ai_teams), (
        f"Expected >= {len(all_ai_teams)} active AIs on human client, saw {human_done_match.group(2)}"
    )

    # 6. Zero desyncs across server, human client, and every AI worker
    _assert_no_desyncs("server_stdout", srv_text)
    _assert_no_desyncs("server_infolog", srv_infolog)
    _assert_no_desyncs("human_log", human_log)
    for w, w_log in zip(workers, worker_logs):
        _assert_no_desyncs(f"worker_{w.worker_index}_log", w_log)

    # 7. Host BAR data dir strictly untouched
    bar_mtimes_after = _snapshot_bar_mtimes(BAR_DATA_DIR, DEMO_FIXTURE)
    assert bar_mtimes_after == bar_mtimes_before, (
        f"Host BAR data dir was modified! before={bar_mtimes_before} after={bar_mtimes_after}"
    )

    snapshot_line = ""
    snap_match = re.search(r"\[BarResumeHumanObserver\] POST_TARGET_SNAPSHOT .*", human_log)
    if snap_match:
        snapshot_line = snap_match.group(0)

    return {
        "target_frame": target_frame,
        "end_frame": end_frame,
        "teams_with_server_cmds": teams_with_server_cmds,
        "human_done_line": human_done_match.group(0),
        "snapshot_line": snapshot_line,
    }


def test_sharded_barb_ai_takeover_5min_zero_desyncs():
    """Resume at 5:00 (frame 9000) with 1 human + 2 sharded AI workers splitting 6 teams."""
    workers = [
        WorkerSpec(
            worker_index=0,
            player_num=12,
            name="WithinReasonAI_0",
            password="resume_pw_ai_worker_0",
            assignments=(
                {"teamId": 1, "aiShortName": "BARb", "aiVersion": "stable", "name": "BARb_1", "options": {}},
                {"teamId": 2, "aiShortName": "BARb", "aiVersion": "stable", "name": "BARb_2", "options": {}},
                {"teamId": 3, "aiShortName": "BARb", "aiVersion": "", "name": "BARb_3", "options": {}},
            ),
        ),
        WorkerSpec(
            worker_index=1,
            player_num=13,
            name="WithinReasonAI_1",
            password="resume_pw_ai_worker_1",
            assignments=(
                {"teamId": 6, "aiShortName": "BARb", "aiVersion": "stable", "name": "BARb_6", "options": {}},
                {"teamId": 7, "aiShortName": "BARb", "aiVersion": "stable", "name": "BARb_7", "options": {}},
                {"teamId": 8, "aiShortName": "BARb", "aiVersion": "", "name": "BARb_8", "options": {}},
            ),
        ),
    ]
    result = _run_sharded_ai_takeover(
        run_name="takeover_5min_frame_9000",
        target_frame=9000,
        workers=workers,
        post_live_frames=POST_LIVE_FRAMES,
        timeout_sec=360.0,
    )
    print("\n[5min BARb summary]", json.dumps(result, indent=2))


def test_sharded_barb_ai_takeover_15min_midgame_adoption():
    """Resume at 15:00 (frame 27000) with 1 human + 2 sharded AI workers for mid-game base adoption."""
    workers = [
        WorkerSpec(
            worker_index=0,
            player_num=12,
            name="WithinReasonAI_0",
            password="resume_pw_ai_worker_0_15m",
            assignments=(
                {"teamId": 1, "aiShortName": "BARb", "aiVersion": "stable", "name": "BARb_1", "options": {}},
                {"teamId": 2, "aiShortName": "BARb", "aiVersion": "stable", "name": "BARb_2", "options": {}},
            ),
        ),
        WorkerSpec(
            worker_index=1,
            player_num=13,
            name="WithinReasonAI_1",
            password="resume_pw_ai_worker_1_15m",
            assignments=(
                {"teamId": 6, "aiShortName": "BARb", "aiVersion": "stable", "name": "BARb_6", "options": {}},
                {"teamId": 7, "aiShortName": "BARb", "aiVersion": "stable", "name": "BARb_7", "options": {}},
            ),
        ),
    ]
    result = _run_sharded_ai_takeover(
        run_name="takeover_15min_frame_27000",
        target_frame=27000,
        workers=workers,
        post_live_frames=POST_LIVE_FRAMES,
        timeout_sec=780.0,
    )
    print("\n[15min BARb summary]", json.dumps(result, indent=2))
