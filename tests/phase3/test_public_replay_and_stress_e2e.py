"""Polish 4: Real Public-Replay Missing-Map E2E & 9-AI 3-Worker Sharded Stress Test.

Exercises two realistic end-to-end scenarios against the real compiled Phase 1
``spring-dedicated`` binary, Phase 2 Node Lobby Server (``server/dist/src/index.js``),
and Phase 3 Go launcher binary (``launcher/dist/within-reason-launcher-linux-amd64``):

Test 1 — ``test_public_bar_rts_replay_missing_map_and_barb_e2e``:
  - Creates a sandboxed ``HOME`` so the persistent shared cache lives at
    ``SANDBOX_HOME/.within-reason/data`` (passed to the server via
    ``WITHIN_REASON_CACHE_DIR`` and auto-resolved by ``within-reason-launcher`` via
    ``HOME=SANDBOX_HOME``).
  - Creates a room via ``POST /api/rooms`` using the real public BAR replay URL
    ``https://bar-rts.com/replays/02d1246bd7affd694189f069c49809af``
    (``Aurelia v4.1``, a map NOT installed in the user's BAR directory) at
    ``targetFrame = 3600``.
  - Joins 1 human (``PlayerTest``) claiming Slot 1 (``Hompie1973``) and assigns
    Slot 0 (``[AoW]Vritrasura``) to ``BARb`` AI.
  - Starts the match and verifies ``MatchRunner`` emits a clear download status
    (``Downloading missing map Aurelia v4.1...``), downloads ``aurelia_v4.1.sd7``
    into ``SANDBOX_HOME/.within-reason/data/maps/`` via BAR CDN, and reaches
    ``WAITING_FOR_CLIENTS``.
  - Launches ``within-reason-launcher-linux-amd64`` WITHOUT ``--skip-download`` so
    ``EnsureAssets`` runs and confirms ``aurelia_v4.1.sd7`` is already cached in
    ``SANDBOX_HOME/.within-reason/data`` (zero duplicate download).
  - Verifies ``WAITING_FOR_CLIENTS -> REPLAYING_DEMO -> SYNC_BARRIER -> LIVE``
    with 120+ live frames, zero desyncs, clean ``BARb`` attachment and live AI
    commands, redacted token & cached-assets log entries in ``launcher.log``,
    clean ``stop_match`` teardown, and 100% untouched BAR directories.

Test 2 — ``test_nine_sharded_barb_ais_three_workers_e2e``:
  - Uploads a sandboxed copy of the local 12-player ``Kings Assault v1.3``
    fixture at ``targetFrame = 1800``.
  - Joins 1 human (``PlayerStress``) claiming Slot 0, leaves 2 slots unclaimed,
    and assigns 9 active slots across BOTH allyTeams to ``BARb`` AI (5 slots on
    allyTeam 0 -> 2 workers of 4 + 1; 4 slots on allyTeam 1 -> 1 worker of 4;
    total 3 concurrent ``spring-headless`` AI workers).
  - Launches ``PlayerStress`` via ``within-reason-launcher-linux-amd64`` and verifies
    4/4 connected clients at ``SYNC_BARRIER``, all 9 ``BARb`` AIs attaching
    cleanly without init failures, 300+ live frames with zero desyncs and live
    ``NETMSG_AICOMMAND``s across all 3 workers, zero surviving child processes
    after ``stop_match``, and 100% untouched BAR directories.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
SERVER_ENTRY = REPO_ROOT / "server" / "dist" / "src" / "index.js"
DEDICATED_BIN = REPO_ROOT / "engine-patch" / "build" / "spring-dedicated"
LAUNCHER_BIN = REPO_ROOT / "launcher" / "dist" / "within-reason-launcher-linux-amd64"

BAR_DATA_DIR = Path.home() / ".var/app/info.beyondallreason.bar/data"
BAR_STATE_DIR = Path.home() / ".local/state/Beyond All Reason"
HEADLESS_BIN = BAR_DATA_DIR / "engine" / "recoil_2026.09.03" / "spring-headless"
DEMO_FIXTURE = (
    BAR_DATA_DIR
    / "demos"
    / "2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz"
)

SANDBOX_BASE = REPO_ROOT / ".test-sandbox" / "phase3_public_and_stress"
HOST_SECRET = "phase3-polish4-host-secret-99"
PUBLIC_REPLAY_URL = "https://bar-rts.com/replays/02d1246bd7affd694189f069c49809af"


def _pick_free_tcp_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _pick_free_udp_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _snapshot_mtimes(
    bar_data_dir: Path,
    bar_state_dir: Path,
    extra_files: tuple[Path, ...] = (),
) -> dict[str, int]:
    candidates: list[Path] = [
        bar_data_dir,
        bar_data_dir / "demos",
        bar_data_dir / "maps",
        bar_data_dir / "packages",
        bar_data_dir / "pool",
        bar_data_dir / "rapid",
        bar_data_dir / "cache",
        bar_data_dir / "engine" / "recoil_2026.09.03",
        bar_data_dir / "engine" / "recoil_2026.09.03" / "springsettings.cfg",
        bar_data_dir / "springsettings.cfg",
        bar_data_dir / "infolog.txt",
        bar_state_dir,
        *extra_files,
    ]
    if bar_state_dir.is_dir():
        for name in ("springsettings.cfg", "infolog.txt", "demos", "maps", "packages", "cache"):
            candidates.append(bar_state_dir / name)

    snap: dict[str, int] = {}
    for p in candidates:
        if p.exists():
            snap[str(p)] = p.stat().st_mtime_ns
    return snap


def _http_json(
    method: str,
    url: str,
    *,
    body: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 15.0,
) -> tuple[int, dict[str, Any]]:
    req_headers = {"Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    data: bytes | None = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        req_headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw)
    except urllib.error.HTTPError as exc:
        err_raw = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(err_raw)
        except Exception:
            parsed = {"raw": err_raw}
        return exc.code, parsed


def _http_multipart_room_create(
    url: str,
    *,
    host_secret: str,
    fields: dict[str, str],
    file_field: str,
    file_name: str,
    file_bytes: bytes,
    timeout: float = 30.0,
) -> tuple[int, dict[str, Any]]:
    boundary = "----BarResumePolish4Boundary123456789"
    chunks: list[bytes] = []
    for k, v in fields.items():
        chunks.append(
            (
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="{k}"\r\n\r\n'
                f"{v}\r\n"
            ).encode("utf-8")
        )
    chunks.append(
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{file_field}"; filename="{file_name}"\r\n'
            "Content-Type: application/octet-stream\r\n\r\n"
        ).encode("utf-8")
    )
    chunks.append(file_bytes)
    chunks.append(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    payload = b"".join(chunks)

    req = urllib.request.Request(
        url,
        data=payload,
        method="POST",
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "X-Host-Secret": host_secret,
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        err_raw = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(err_raw)
        except Exception:
            parsed = {"raw": err_raw}
        return exc.code, parsed


class SimpleWSClient:
    """Minimal RFC 6455 WebSocket client using only Python stdlib."""

    def __init__(self, host: str, port: int, path_with_query: str, timeout: float = 10.0) -> None:
        self._sock = socket.create_connection((host, port), timeout=timeout)
        self._buf = bytearray()

        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        handshake = (
            f"GET {path_with_query} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "\r\n"
        ).encode("ascii")
        self._sock.sendall(handshake)

        header_end = -1
        while header_end == -1:
            chunk = self._sock.recv(4096)
            if not chunk:
                raise RuntimeError("WebSocket closed during handshake")
            self._buf.extend(chunk)
            header_end = self._buf.find(b"\r\n\r\n")

        header_bytes = bytes(self._buf[:header_end])
        del self._buf[: header_end + 4]
        header_text = header_bytes.decode("iso-8859-1")
        if " 101 " not in header_text.splitlines()[0]:
            raise RuntimeError(f"WebSocket handshake failed:\n{header_text}")

        expected_accept = base64.b64encode(
            hashlib.sha1((ws_key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        if expected_accept not in header_text:
            raise RuntimeError("WebSocket handshake returned unexpected Sec-WebSocket-Accept")

    def send_json(self, obj: dict[str, Any]) -> None:
        payload = json.dumps(obj).encode("utf-8")
        self._send_frame(opcode=0x1, payload=payload)

    def _send_frame(self, opcode: int, payload: bytes) -> None:
        mask = os.urandom(4)
        length = len(payload)
        header = bytearray([0x80 | (opcode & 0x0F)])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self._sock.sendall(bytes(header) + masked)

    def _recv_exact(self, n: int, timeout: float) -> bytes:
        self._sock.settimeout(timeout)
        while len(self._buf) < n:
            chunk = self._sock.recv(4096)
            if not chunk:
                raise EOFError("WebSocket connection closed")
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def recv_json(self, timeout: float = 5.0) -> dict[str, Any] | None:
        deadline = time.monotonic() + timeout
        fragments: list[bytes] = []
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return None
            try:
                head = self._recv_exact(2, remaining)
            except socket.timeout:
                return None

            fin = (head[0] & 0x80) != 0
            opcode = head[0] & 0x0F
            masked = (head[1] & 0x80) != 0
            length = head[1] & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._recv_exact(2, max(0.5, deadline - time.monotonic())))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._recv_exact(8, max(0.5, deadline - time.monotonic())))[0]

            mask_key = self._recv_exact(4, max(0.5, deadline - time.monotonic())) if masked else b""
            payload = self._recv_exact(length, max(0.5, deadline - time.monotonic()))
            if masked:
                payload = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))

            if opcode == 0x8:  # close
                raise EOFError("WebSocket received close frame")
            if opcode == 0x9:  # ping -> pong
                self._send_frame(0xA, payload)
                continue
            if opcode == 0xA:  # pong
                continue
            if opcode in (0x1, 0x0):
                fragments.append(payload)
                if fin:
                    return json.loads(b"".join(fragments).decode("utf-8"))

    def close(self) -> None:
        try:
            self._send_frame(0x8, b"")
        except Exception:
            pass
        try:
            self._sock.close()
        except Exception:
            pass


def _terminate_process(proc: subprocess.Popen[str] | None, timeout: float = 8.0) -> None:
    if proc is None or proc.poll() is not None:
        return
    try:
        proc.terminate()
        proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5.0)


def _read_text_safe(path: Path) -> str:
    if not path.is_file():
        return ""
    return path.read_text(encoding="utf-8", errors="replace")


def _assert_no_desyncs(label: str, text: str) -> None:
    patterns = [
        r"Sync error for",
        r"\[DESYNC WARNING\]",
        r"\[BarResume\]\s+DESYNC",
        r"Desync detected",
    ]
    for pat in patterns:
        matches = re.findall(pat, text, flags=re.IGNORECASE)
        assert not matches, f"Desync detected in {label} (pattern {pat!r}): {matches}"


def _assert_no_ai_init_errors(label: str, text: str) -> None:
    patterns = [
        r"Failed to initialize Skirmish AI",
        r"Could not load Skirmish AI",
        r"Failed loading Skirmish AI",
        r"\[WithinReasonAIWorker\]\s+ERROR:",
    ]
    for pat in patterns:
        matches = re.findall(pat, text, flags=re.IGNORECASE)
        assert not matches, f"AI init error in {label} (pattern {pat!r}): {matches}\nTail:\n{text[-2500:]}"


def _list_descendant_processes(root_pid: int) -> list[tuple[int, str]]:
    """Return [(pid, exe_basename)] for all live non-zombie descendants of root_pid via /proc."""
    children_by_ppid: dict[int, list[tuple[int, str]]] = {}
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        pid = int(entry)
        try:
            stat_text = Path(f"/proc/{pid}/stat").read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        rparen = stat_text.rfind(")")
        if rparen == -1:
            continue
        lparen = stat_text.find("(")
        comm = stat_text[lparen + 1 : rparen] if lparen != -1 else ""
        rest = stat_text[rparen + 2 :].split()
        if len(rest) < 2:
            continue
        state = rest[0]
        if state == "Z":
            continue
        try:
            ppid = int(rest[1])
        except ValueError:
            continue
        try:
            exe_name = os.path.basename(os.readlink(f"/proc/{pid}/exe"))
        except OSError:
            exe_name = comm
        children_by_ppid.setdefault(ppid, []).append((pid, exe_name))

    result: list[tuple[int, str]] = []
    stack = [root_pid]
    seen = {root_pid}
    while stack:
        cur = stack.pop()
        for child_pid, child_comm in children_by_ppid.get(cur, []):
            if child_pid in seen:
                continue
            seen.add(child_pid)
            result.append((child_pid, child_comm))
            stack.append(child_pid)
    return result


def _is_pid_alive(pid: int) -> bool:
    stat_path = Path(f"/proc/{pid}/stat")
    if not stat_path.exists():
        return False
    try:
        stat_text = stat_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return False
    rparen = stat_text.rfind(")")
    if rparen == -1:
        return False
    rest = stat_text[rparen + 2 :].split()
    return bool(rest) and rest[0] != "Z"


def _find_match_work_dir(server_tmp_dir: Path) -> Path | None:
    matches = sorted(server_tmp_dir.glob("within-reason-match-*"))
    return matches[0] if matches else None


def _wait_for_health(server_base: str, server_proc: subprocess.Popen[str], server_log_path: Path) -> None:
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        if server_proc.poll() is not None:
            pytest.fail(
                f"Lobby server exited early (rc={server_proc.poll()}):\n"
                f"{_read_text_safe(server_log_path)}"
            )
        try:
            code, body = _http_json("GET", f"{server_base}/api/health", timeout=2.0)
            if code == 200 and body.get("ok") is True:
                return
        except Exception:
            pass
        time.sleep(0.15)
    pytest.fail(f"Lobby server failed health check:\n{_read_text_safe(server_log_path)}")


def _assert_required_binaries() -> None:
    if not DEDICATED_BIN.is_file():
        pytest.fail(f"Patched spring-dedicated binary missing: {DEDICATED_BIN}")
    if not SERVER_ENTRY.is_file():
        pytest.fail(f"Phase 2 server build missing: {SERVER_ENTRY}")
    if not LAUNCHER_BIN.is_file():
        pytest.fail(f"Built Linux launcher binary missing: {LAUNCHER_BIN}")
    if not HEADLESS_BIN.is_file():
        pytest.skip(f"spring-headless not found: {HEADLESS_BIN}")
    if not BAR_DATA_DIR.is_dir():
        pytest.skip(f"BAR data directory not found: {BAR_DATA_DIR}")


def test_public_bar_rts_replay_missing_map_and_barb_e2e():
    """Real public bar-rts.com replay -> missing map CDN auto-download -> launcher cache hit -> LIVE + BARb."""
    _assert_required_binaries()

    # Confirm Aurelia v4.1 is genuinely absent from the read-only BAR install
    bar_maps_dir = BAR_DATA_DIR / "maps"
    if bar_maps_dir.is_dir():
        aurelia_existing = [p for p in bar_maps_dir.iterdir() if "aurelia" in p.name.lower()]
        assert not aurelia_existing, (
            f"Expected Aurelia v4.1 to be absent from read-only BAR dir, found: {aurelia_existing}"
        )

    mtimes_before = _snapshot_mtimes(BAR_DATA_DIR, BAR_STATE_DIR)

    sandbox_dir = SANDBOX_BASE / "public_replay_missing_map"
    if sandbox_dir.exists():
        shutil.rmtree(sandbox_dir)
    sandbox_dir.mkdir(parents=True, exist_ok=True)

    sandbox_home = sandbox_dir / "home"
    shared_cache_dir = sandbox_home / ".within-reason" / "data"
    server_tmp_dir = sandbox_dir / "server_tmp"
    launcher_tmp_dir = sandbox_dir / "launcher_tmp"
    sandbox_home.mkdir(parents=True, exist_ok=True)
    server_tmp_dir.mkdir(parents=True, exist_ok=True)
    launcher_tmp_dir.mkdir(parents=True, exist_ok=True)

    launcher_config_path = sandbox_dir / "launcher_config.json"
    launcher_log_path = sandbox_dir / "launcher.log"
    server_log_path = sandbox_dir / "lobby_server.log"
    launcher_stdout_path = sandbox_dir / "launcher_stdout.log"

    http_port = _pick_free_tcp_port()
    udp_port = _pick_free_udp_port()
    server_base = f"http://127.0.0.1:{http_port}"

    target_frame = 3600
    live_advance_frames = 120

    server_env = os.environ.copy()
    server_env.update(
        {
            "PORT": str(http_port),
            "BAR_HOST_PORT": str(udp_port),
            "BAR_HOST_IP": "127.0.0.1",
            "WITHIN_REASON_HOST_SECRET": HOST_SECRET,
            "BAR_DATA_DIR": str(BAR_DATA_DIR),
            "WITHIN_REASON_CACHE_DIR": str(shared_cache_dir),
            "BAR_DEDICATED_BIN": str(DEDICATED_BIN),
            "BAR_HEADLESS_BIN": str(HEADLESS_BIN),
            "TMPDIR": str(server_tmp_dir),
        }
    )

    server_proc: subprocess.Popen[str] | None = None
    launcher_proc: subprocess.Popen[str] | None = None
    ws_host: SimpleWSClient | None = None
    ws_player: SimpleWSClient | None = None

    observed_statuses: list[str] = []
    status_details: list[dict[str, Any]] = []
    max_live_frame = 0
    sync_barrier_detail = ""
    join_token = ""

    server_infolog_snapshot = ""
    worker_infolog_snapshot = ""
    launcher_isolated_dir: Path | None = None
    live_server_children: list[tuple[int, str]] = []
    ai_slot_team_id: int | None = None
    ai_worker_player_num: int | None = None

    try:
        with (
            open(server_log_path, "w", encoding="utf-8") as srv_out,
            open(launcher_stdout_path, "w", encoding="utf-8") as lnch_out,
        ):
            server_proc = subprocess.Popen(
                ["node", str(SERVER_ENTRY)],
                cwd=str(REPO_ROOT),
                env=server_env,
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                text=True,
            )
            _wait_for_health(server_base, server_proc, server_log_path)

            # 1. Create room from real public bar-rts.com replay URL
            create_status, created = _http_json(
                "POST",
                f"{server_base}/api/rooms",
                body={
                    "replayUrl": PUBLIC_REPLAY_URL,
                    "passcode": "aurelia-test",
                    "targetFrame": target_frame,
                },
                headers={"X-Host-Secret": HOST_SECRET},
                timeout=60.0,
            )
            assert create_status == 201, f"POST /api/rooms with public replayUrl failed ({create_status}): {created}"
            room_id = created["roomId"]
            host_token = created["hostToken"]
            initial_state = created["state"]
            assert initial_state["replay"]["mapName"] == "Aurelia v4.1", f"Unexpected map: {initial_state['replay']}"
            assert initial_state["replay"]["engineVersion"] == "2026.09.03", (
                f"Unexpected engine: {initial_state['replay']}"
            )
            assert initial_state["targetFrame"] == target_frame

            slots_by_num = {s["playerNum"]: s for s in initial_state["slots"]}
            assert 0 in slots_by_num and 1 in slots_by_num, f"Expected slots 0 & 1: {initial_state['slots']}"
            assert slots_by_num[0]["originalName"] == "[AoW]Vritrasura"
            assert slots_by_num[1]["originalName"] == "Hompie1973"
            ai_slot_team_id = int(slots_by_num[0]["teamId"])

            # 2. Join 1 human player (PlayerTest)
            join_status, joined = _http_json(
                "POST",
                f"{server_base}/api/rooms/{room_id}/join",
                body={"passcode": "aurelia-test", "displayName": "PlayerTest"},
            )
            assert join_status == 200, f"Join failed ({join_status}): {joined}"
            join_token = joined["joinToken"]

            # 3. Connect WebSockets, claim Slot 1, set Slot 0 to BARb AI, mark Ready
            ws_host = SimpleWSClient(
                "127.0.0.1",
                http_port,
                f"/ws?room={urllib.parse.quote(room_id)}&token={urllib.parse.quote(host_token)}",
            )
            ws_player = SimpleWSClient(
                "127.0.0.1",
                http_port,
                f"/ws?room={urllib.parse.quote(room_id)}&token={urllib.parse.quote(join_token)}",
            )
            assert ws_host.recv_json(timeout=5.0)["type"] == "room_state"
            assert ws_player.recv_json(timeout=5.0)["type"] == "room_state"

            ws_player.send_json({"type": "claim_slot", "playerNum": 1})
            ws_host.send_json(
                {
                    "type": "set_slot_mode",
                    "playerNum": 0,
                    "mode": "ai",
                    "aiShortName": "BARb",
                }
            )
            ws_player.send_json({"type": "set_ready", "ready": True})

            setup_deadline = time.monotonic() + 10.0
            setup_ok = False
            while time.monotonic() < setup_deadline:
                msg = ws_host.recv_json(timeout=1.0)
                if not msg:
                    continue
                if msg.get("type") == "error":
                    pytest.fail(f"WS error during setup: {msg}")
                if msg.get("type") == "room_state":
                    st = msg["state"]
                    s_map = {s["playerNum"]: s for s in st["slots"]}
                    m_map = {m["displayName"]: m for m in st["members"]}
                    if (
                        s_map[1]["mode"] == "human"
                        and s_map[1]["claimedByName"] == "PlayerTest"
                        and s_map[0]["mode"] == "ai"
                        and s_map[0].get("aiShortName") == "BARb"
                        and m_map["PlayerTest"]["ready"] is True
                    ):
                        setup_ok = True
                        break
            assert setup_ok, "Lobby setup state did not converge before start_match"

            # 4. Host starts match; wait cleanly for missing map auto-download + WAITING_FOR_CLIENTS
            ws_host.send_json({"type": "start_match"})

            saw_download_status = False
            dedicated_ready = False
            wait_clients_deadline = time.monotonic() + 180.0
            while time.monotonic() < wait_clients_deadline:
                if server_proc.poll() is not None:
                    pytest.fail(
                        f"Lobby server exited during start_match (rc={server_proc.poll()}):\n"
                        f"{_read_text_safe(server_log_path)}"
                    )
                msg = ws_host.recv_json(timeout=2.0)
                if not msg:
                    continue
                if msg.get("type") == "error":
                    pytest.fail(f"WS error during start_match: {msg}")
                if msg.get("type") == "match_status":
                    observed_statuses.append(msg["status"])
                    status_details.append(msg)
                    detail = msg.get("detail") or ""
                    if msg["status"] == "ERROR":
                        pytest.fail(f"MatchRunner entered ERROR during startup: {msg}")
                    if "Downloading missing map Aurelia v4.1" in detail:
                        saw_download_status = True
                    if msg["status"] == "WAITING_FOR_CLIENTS" and "expected=2" in detail:
                        dedicated_ready = True
                        break

            assert saw_download_status, (
                f"Expected clear map download status detail while pr-downloader ran. "
                f"Statuses={status_details}"
            )
            assert dedicated_ready, (
                f"Did not reach WAITING_FOR_CLIENTS expected=2. Statuses={status_details}\n"
                f"Server log:\n{_read_text_safe(server_log_path)}"
            )

            # Confirm MatchRunner downloaded aurelia_v4.1.sd7 into SANDBOX_HOME/.within-reason/data/maps/
            cached_map = shared_cache_dir / "maps" / "aurelia_v4.1.sd7"
            assert cached_map.is_file(), (
                f"Expected auto-downloaded map at {cached_map}; "
                f"cache maps dir contents: {list((shared_cache_dir / 'maps').glob('*')) if (shared_cache_dir / 'maps').exists() else '(missing)'}"
            )
            assert cached_map.stat().st_size > 1_000_000, f"Downloaded map unexpectedly small: {cached_map.stat().st_size}"
            cached_map_mtime_before_launcher = cached_map.stat().st_mtime_ns

            # 5. Invoke real compiled within-reason-launcher WITHOUT --skip-download and WITHOUT --isolated-dir
            #    so HOME=SANDBOX_HOME resolves the shared cache and EnsureAssets verifies cache hit!
            join_uri = (
                "within-reason://join?"
                + urllib.parse.urlencode(
                    {"server": server_base, "room": room_id, "token": join_token}
                )
            )
            launcher_env = os.environ.copy()
            launcher_env["HOME"] = str(sandbox_home)
            launcher_env["TMPDIR"] = str(launcher_tmp_dir)
            for k in ("WITHIN_REASON_BAR_DIR", "WITHIN_REASON_ENGINE_BIN", "WITHIN_REASON_LOG_FILE"):
                launcher_env.pop(k, None)

            launcher_cmd = [
                str(LAUNCHER_BIN),
                "join",
                join_uri,
                "--bar-dir",
                str(BAR_DATA_DIR),
                "--config",
                str(launcher_config_path),
                "--log-file",
                str(launcher_log_path),
                "--engine-bin",
                str(HEADLESS_BIN),
                "--wait",
            ]
            launcher_proc = subprocess.Popen(
                launcher_cmd,
                env=launcher_env,
                stdout=lnch_out,
                stderr=subprocess.STDOUT,
                text=True,
            )

            # 6. Watch WAITING_FOR_CLIENTS -> REPLAYING_DEMO -> SYNC_BARRIER -> LIVE + 120+ live frames
            live_target = target_frame + live_advance_frames
            match_deadline = time.monotonic() + 240.0
            reached_live_target = False

            while time.monotonic() < match_deadline:
                if launcher_proc.poll() is not None:
                    pytest.fail(
                        f"Launcher exited prematurely (rc={launcher_proc.poll()}).\n"
                        f"Launcher stdout:\n{_read_text_safe(launcher_stdout_path)[-3000:]}\n"
                        f"Launcher log:\n{_read_text_safe(launcher_log_path)}\n"
                        f"Statuses={status_details}"
                    )
                msg = ws_host.recv_json(timeout=1.0)
                if not msg:
                    continue
                if msg.get("type") == "error":
                    pytest.fail(f"Unexpected WS error during match: {msg}")
                if msg.get("type") == "match_status":
                    st = msg["status"]
                    observed_statuses.append(st)
                    status_details.append(msg)
                    if st == "ERROR":
                        pytest.fail(
                            f"MatchRunner entered ERROR: {msg}\n"
                            f"Launcher log:\n{_read_text_safe(launcher_log_path)}"
                        )
                    if st == "SYNC_BARRIER":
                        sync_barrier_detail = msg.get("detail") or ""
                    if st == "LIVE":
                        cur = msg.get("currentFrame") or 0
                        if cur > max_live_frame:
                            max_live_frame = cur
                        if max_live_frame >= live_target:
                            reached_live_target = True
                            break

            assert reached_live_target, (
                f"Timed out waiting for LIVE frame >= {live_target} (max_live_frame={max_live_frame}).\n"
                f"Statuses={status_details}\n"
                f"Launcher log:\n{_read_text_safe(launcher_log_path)}"
            )

            # Ensure cached map was never overwritten/re-downloaded by launcher
            assert cached_map.stat().st_mtime_ns == cached_map_mtime_before_launcher, (
                "Cached aurelia_v4.1.sd7 mtime changed during launcher invocation (unexpected re-download)!"
            )

            # Snapshot server & worker infologs + live child PIDs BEFORE stop_match deletes workDir
            work_dir = _find_match_work_dir(server_tmp_dir)
            assert work_dir is not None, f"Could not find within-reason-match-* in {server_tmp_dir}"
            resume_cfg = json.loads((work_dir / "resume.json").read_text(encoding="utf-8"))
            assert len(resume_cfg.get("aiWorkers", [])) == 1, f"Expected 1 AI worker: {resume_cfg}"
            ai_worker_player_num = int(resume_cfg["aiWorkers"][0]["playerNum"])

            # Wait briefly if needed for BARb AI_COMMAND to flush to lobby server stdout log
            ai_cmd_deadline = time.monotonic() + 15.0
            while time.monotonic() < ai_cmd_deadline:
                server_infolog_snapshot = (
                    _read_text_safe(server_log_path)
                    + "\n"
                    + _read_text_safe(work_dir / "server" / "infolog.txt")
                )
                worker_infolog_snapshot = _read_text_safe(work_dir / "worker-0" / "infolog.txt")
                if "[BarResume] AI_COMMAND" in server_infolog_snapshot:
                    break
                time.sleep(0.5)

            live_server_children = _list_descendant_processes(server_proc.pid)
            assert len(live_server_children) >= 2, (
                f"Expected spring-dedicated + 1 AI worker children while LIVE, got: {live_server_children}"
            )

            launch_dirs = sorted(launcher_tmp_dir.glob("within-reason-launch-*"))
            assert len(launch_dirs) == 1, f"Expected 1 isolated launcher dir in {launcher_tmp_dir}, got {launch_dirs}"
            launcher_isolated_dir = launch_dirs[0]

            # 7. Send stop_match and verify clean teardown
            ws_host.send_json({"type": "stop_match"})
            stop_deadline = time.monotonic() + 20.0
            stopped = False
            while time.monotonic() < stop_deadline:
                msg = ws_host.recv_json(timeout=1.0)
                if msg and msg.get("type") == "match_status" and msg.get("status") == "STOPPED":
                    stopped = True
                    break
            assert stopped, f"Did not receive STOPPED after stop_match. Statuses={status_details}"

            # Confirm all MatchRunner child processes exited and temp match dir cleaned up
            reap_deadline = time.monotonic() + 10.0
            while time.monotonic() < reap_deadline:
                if not any(_is_pid_alive(pid) for pid, _ in live_server_children):
                    break
                time.sleep(0.2)
            surviving = [(pid, comm) for pid, comm in live_server_children if _is_pid_alive(pid)]
            assert not surviving, f"Surviving MatchRunner child processes after stop_match: {surviving}"
            assert _find_match_work_dir(server_tmp_dir) is None, (
                f"Match temp directory was not cleaned up in {server_tmp_dir}"
            )

    finally:
        for ws in (ws_host, ws_player):
            if ws is not None:
                ws.close()
        _terminate_process(launcher_proc)
        _terminate_process(server_proc)

    # Verify ordered state transitions
    for required_state in ("WAITING_FOR_CLIENTS", "REPLAYING_DEMO", "SYNC_BARRIER", "LIVE"):
        assert required_state in observed_statuses, (
            f"Missing required match status {required_state}; observed={observed_statuses}"
        )
    assert (
        observed_statuses.index("WAITING_FOR_CLIENTS")
        < observed_statuses.index("REPLAYING_DEMO")
        < observed_statuses.index("SYNC_BARRIER")
        < observed_statuses.index("LIVE")
    ), f"Unexpected transition order: {observed_statuses}"

    assert "(2/2)" in sync_barrier_detail, (
        f"Expected (2/2) synced clients (1 human + 1 BARb worker) at SYNC_BARRIER, got: {sync_barrier_detail!r}"
    )
    assert max_live_frame >= target_frame + live_advance_frames

    # Verify BARb attached cleanly on Aurelia v4.1 and issued live commands
    _assert_no_ai_init_errors("aurelia_worker_0", worker_infolog_snapshot)
    assert re.search(rf"\[WithinReasonAIWorker\]\s+attached\s+team={ai_slot_team_id}\b", worker_infolog_snapshot), (
        f"Worker 0 did not attach team={ai_slot_team_id}:\n{worker_infolog_snapshot[-2500:]}"
    )
    assert re.search(
        rf"\[BarResume\]\s+AI_ATTACHED\s+player={ai_worker_player_num}\s+ai=\d+\s+team={ai_slot_team_id}\b",
        server_infolog_snapshot,
    ), f"Server missing AI_ATTACHED for team={ai_slot_team_id}:\n{server_infolog_snapshot[-2500:]}"
    assert re.search(
        rf"\[BarResume\]\s+AI_ALIVE\s+player={ai_worker_player_num}\s+ai=\d+\s+team={ai_slot_team_id}\b",
        server_infolog_snapshot,
    ), f"Server missing AI_ALIVE for team={ai_slot_team_id}:\n{server_infolog_snapshot[-2500:]}"
    assert re.search(
        rf"\[BarResume\]\s+AI_COMMAND\s+player={ai_worker_player_num}\s+ai=\d+\s+team={ai_slot_team_id}\s+count=\d+",
        server_infolog_snapshot,
    ), f"Server missing live AI_COMMAND from BARb on Aurelia v4.1:\n{server_infolog_snapshot[-2500:]}"

    # Verify zero desyncs across server, AI worker, human client, and lobby server
    _assert_no_desyncs("server_infolog", server_infolog_snapshot)
    _assert_no_desyncs("worker_0_infolog", worker_infolog_snapshot)
    assert launcher_isolated_dir is not None
    human_infolog = _read_text_safe(launcher_isolated_dir / "infolog.txt")
    assert len(human_infolog) > 0, f"Human client produced empty infolog in {launcher_isolated_dir}"
    _assert_no_desyncs("human_infolog", human_infolog)
    _assert_no_desyncs("lobby_server_log", _read_text_safe(server_log_path))

    # Verify launcher.log redacts token and proves cache hit (zero duplicate download)
    assert launcher_log_path.is_file(), f"Missing launcher log at {launcher_log_path}"
    launcher_log_text = _read_text_safe(launcher_log_path)
    assert "token=REDACTED" in launcher_log_text, f"Missing token=REDACTED in launcher.log:\n{launcher_log_text}"
    assert join_token not in launcher_log_text, f"Raw join token leaked in launcher.log!\n{launcher_log_text}"
    assert "pr-downloader: skipped (assets already present)" in launcher_log_text, (
        f"Expected cached-asset skip in launcher.log (zero duplicate download):\n{launcher_log_text}"
    )
    assert f"cacheDir={shared_cache_dir}" in launcher_log_text, (
        f"Expected launcher to use shared cacheDir={shared_cache_dir}:\n{launcher_log_text}"
    )
    assert "pr-downloader: downloaded" not in launcher_log_text, (
        f"Launcher unexpectedly re-downloaded assets:\n{launcher_log_text}"
    )

    # Verify the user's BAR directories are 100% untouched!
    mtimes_after = _snapshot_mtimes(BAR_DATA_DIR, BAR_STATE_DIR)
    assert mtimes_after == mtimes_before, (
        f"Host BAR directories were modified!\nbefore={mtimes_before}\nafter={mtimes_after}"
    )


def test_nine_sharded_barb_ais_three_workers_e2e():
    """12-player Kings Assault v1.3: 1 human + 9 BARb AIs sharded across 3 workers (4+1+4) -> 300+ live frames."""
    _assert_required_binaries()
    if not DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture not found: {DEMO_FIXTURE}")

    mtimes_before = _snapshot_mtimes(BAR_DATA_DIR, BAR_STATE_DIR, extra_files=(DEMO_FIXTURE,))

    sandbox_dir = SANDBOX_BASE / "nine_ai_three_workers_stress"
    if sandbox_dir.exists():
        shutil.rmtree(sandbox_dir)
    sandbox_dir.mkdir(parents=True, exist_ok=True)

    demo_copy = sandbox_dir / DEMO_FIXTURE.name
    shutil.copy2(DEMO_FIXTURE, demo_copy)

    sandbox_home = sandbox_dir / "home"
    shared_cache_dir = sandbox_home / ".within-reason" / "data"
    server_tmp_dir = sandbox_dir / "server_tmp"
    human_isolated = sandbox_dir / "client_playerstress"
    sandbox_home.mkdir(parents=True, exist_ok=True)
    server_tmp_dir.mkdir(parents=True, exist_ok=True)

    launcher_config_path = sandbox_dir / "launcher_config.json"
    launcher_log_path = sandbox_dir / "launcher.log"
    server_log_path = sandbox_dir / "lobby_server.log"
    launcher_stdout_path = sandbox_dir / "launcher_stdout.log"

    http_port = _pick_free_tcp_port()
    udp_port = _pick_free_udp_port()
    server_base = f"http://127.0.0.1:{http_port}"

    target_frame = 1800
    live_advance_frames = 300

    server_env = os.environ.copy()
    server_env.update(
        {
            "PORT": str(http_port),
            "BAR_HOST_PORT": str(udp_port),
            "BAR_HOST_IP": "127.0.0.1",
            "WITHIN_REASON_HOST_SECRET": HOST_SECRET,
            "BAR_DATA_DIR": str(BAR_DATA_DIR),
            "WITHIN_REASON_CACHE_DIR": str(shared_cache_dir),
            "BAR_DEDICATED_BIN": str(DEDICATED_BIN),
            "BAR_HEADLESS_BIN": str(HEADLESS_BIN),
            "TMPDIR": str(server_tmp_dir),
        }
    )

    server_proc: subprocess.Popen[str] | None = None
    launcher_proc: subprocess.Popen[str] | None = None
    ws_host: SimpleWSClient | None = None
    ws_human: SimpleWSClient | None = None

    observed_statuses: list[str] = []
    status_details: list[dict[str, Any]] = []
    max_live_frame = 0
    sync_barrier_detail = ""

    resume_cfg_snapshot: dict[str, Any] = {}
    server_infolog_snapshot = ""
    worker_infologs_snapshot: dict[int, str] = {}
    live_server_children: list[tuple[int, str]] = []
    expected_ai_teams: list[int] = []

    try:
        with (
            open(server_log_path, "w", encoding="utf-8") as srv_out,
            open(launcher_stdout_path, "w", encoding="utf-8") as lnch_out,
        ):
            server_proc = subprocess.Popen(
                ["node", str(SERVER_ENTRY)],
                cwd=str(REPO_ROOT),
                env=server_env,
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                text=True,
            )
            _wait_for_health(server_base, server_proc, server_log_path)

            # 1. Upload copied local 12-player Kings Assault v1.3 fixture at targetFrame=1800
            create_status, created = _http_multipart_room_create(
                f"{server_base}/api/rooms",
                host_secret=HOST_SECRET,
                fields={
                    "passcode": "stress-pass-9ai",
                    "targetFrame": str(target_frame),
                    "hostName": "StressHost",
                },
                file_field="replay",
                file_name=demo_copy.name,
                file_bytes=demo_copy.read_bytes(),
            )
            assert create_status == 201, f"POST /api/rooms failed ({create_status}): {created}"
            room_id = created["roomId"]
            host_token = created["hostToken"]
            initial_state = created["state"]
            assert initial_state["replay"]["mapName"] == "Kings Assault v1.3"
            assert initial_state["targetFrame"] == target_frame

            # 2. Join 1 human player (PlayerStress)
            join_status, joined = _http_json(
                "POST",
                f"{server_base}/api/rooms/{room_id}/join",
                body={"passcode": "stress-pass-9ai", "displayName": "PlayerStress"},
            )
            assert join_status == 200, f"Join failed ({join_status}): {joined}"
            human_token = joined["joinToken"]

            # 3. Connect WebSockets
            ws_host = SimpleWSClient(
                "127.0.0.1",
                http_port,
                f"/ws?room={urllib.parse.quote(room_id)}&token={urllib.parse.quote(host_token)}",
            )
            ws_human = SimpleWSClient(
                "127.0.0.1",
                http_port,
                f"/ws?room={urllib.parse.quote(room_id)}&token={urllib.parse.quote(human_token)}",
            )
            host_init = ws_host.recv_json(timeout=5.0)
            human_init = ws_human.recv_json(timeout=5.0)
            assert host_init and host_init["type"] == "room_state"
            assert human_init and human_init["type"] == "room_state"

            active_slots = [
                s for s in host_init["state"]["slots"]
                if s["originalStatus"] == "active" and s["allyTeamId"] is not None
            ]
            assert len(active_slots) == 12, f"Expected 12 active slots, got {len(active_slots)}"

            slot0 = next(s for s in active_slots if s["playerNum"] == 0)
            human_ally = slot0["allyTeamId"]
            other_ally = next(s["allyTeamId"] for s in active_slots if s["allyTeamId"] != human_ally)

            same_ally_remaining = [
                s for s in active_slots
                if s["allyTeamId"] == human_ally and s["playerNum"] != 0
            ]
            other_ally_slots = [
                s for s in active_slots
                if s["allyTeamId"] == other_ally
            ]
            assert len(same_ally_remaining) == 5 and len(other_ally_slots) == 6, (
                f"Expected 5 remaining on human allyTeam and 6 on enemy allyTeam; "
                f"got {len(same_ally_remaining)} and {len(other_ally_slots)}"
            )

            # Assign 5 BARb AIs on other_ally (-> 2 workers: 4 + 1) + 4 BARb AIs on human_ally (-> 1 worker: 4)
            # Leave 2 slots unclaimed (1 on each allyTeam)
            ai_slots_other = other_ally_slots[:5]
            ai_slots_same = same_ally_remaining[:4]
            ai_slots = ai_slots_other + ai_slots_same
            assert len(ai_slots) == 9
            expected_ai_teams = sorted(int(s["teamId"]) for s in ai_slots)

            ws_human.send_json({"type": "claim_slot", "playerNum": 0})
            for s in ai_slots:
                ws_host.send_json(
                    {
                        "type": "set_slot_mode",
                        "playerNum": s["playerNum"],
                        "mode": "ai",
                        "aiShortName": "BARb",
                    }
                )
            ws_human.send_json({"type": "set_ready", "ready": True})

            ai_player_nums = {s["playerNum"] for s in ai_slots}
            setup_deadline = time.monotonic() + 15.0
            setup_ok = False
            while time.monotonic() < setup_deadline:
                msg = ws_host.recv_json(timeout=1.0)
                if not msg:
                    continue
                if msg.get("type") == "error":
                    pytest.fail(f"WS error during setup: {msg}")
                if msg.get("type") == "room_state":
                    st = msg["state"]
                    s_map = {s["playerNum"]: s for s in st["slots"]}
                    m_map = {m["displayName"]: m for m in st["members"]}
                    unclaimed_count = sum(1 for s in st["slots"] if s["mode"] == "unclaimed")
                    if (
                        s_map[0]["mode"] == "human"
                        and s_map[0]["claimedByName"] == "PlayerStress"
                        and all(s_map[n]["mode"] == "ai" for n in ai_player_nums)
                        and unclaimed_count == 2
                        and m_map["PlayerStress"]["ready"] is True
                    ):
                        setup_ok = True
                        break
            assert setup_ok, "9-AI lobby setup state did not converge before start_match"

            # 4. Host starts match -> wait for WAITING_FOR_CLIENTS expected=4 (1 human + 3 AI workers)
            ws_host.send_json({"type": "start_match"})

            wait_clients_deadline = time.monotonic() + 40.0
            dedicated_ready = False
            while time.monotonic() < wait_clients_deadline:
                msg = ws_host.recv_json(timeout=1.0)
                if not msg:
                    continue
                if msg.get("type") == "error":
                    pytest.fail(f"WS error during start_match: {msg}")
                if msg.get("type") == "match_status":
                    observed_statuses.append(msg["status"])
                    status_details.append(msg)
                    if msg["status"] == "ERROR":
                        pytest.fail(f"MatchRunner entered ERROR during startup: {msg}")
                    if msg["status"] == "WAITING_FOR_CLIENTS" and "expected=4" in (msg.get("detail") or ""):
                        dedicated_ready = True
                        break
            assert dedicated_ready, (
                f"Did not receive WAITING_FOR_CLIENTS expected=4. Statuses={status_details}\n"
                f"Server log:\n{_read_text_safe(server_log_path)}"
            )

            # 5. Launch PlayerStress via real compiled within-reason-launcher
            join_uri = (
                "within-reason://join?"
                + urllib.parse.urlencode(
                    {"server": server_base, "room": room_id, "token": human_token}
                )
            )
            launcher_cmd = [
                str(LAUNCHER_BIN),
                "join",
                join_uri,
                "--bar-dir",
                str(BAR_DATA_DIR),
                "--config",
                str(launcher_config_path),
                "--log-file",
                str(launcher_log_path),
                "--engine-bin",
                str(HEADLESS_BIN),
                "--isolated-dir",
                str(human_isolated),
                "--skip-download",
                "--wait",
            ]
            launcher_proc = subprocess.Popen(
                launcher_cmd,
                stdout=lnch_out,
                stderr=subprocess.STDOUT,
                text=True,
            )

            # 6. Watch WAITING_FOR_CLIENTS -> REPLAYING_DEMO -> SYNC_BARRIER -> LIVE + 300+ live frames
            live_target = target_frame + live_advance_frames
            match_deadline = time.monotonic() + 360.0
            reached_live_target = False

            while time.monotonic() < match_deadline:
                if launcher_proc.poll() is not None:
                    pytest.fail(
                        f"PlayerStress launcher exited prematurely (rc={launcher_proc.poll()}).\n"
                        f"Launcher stdout:\n{_read_text_safe(launcher_stdout_path)[-3000:]}\n"
                        f"Human infolog:\n{_read_text_safe(human_isolated / 'infolog.txt')[-3000:]}\n"
                        f"Statuses={status_details}"
                    )
                msg = ws_host.recv_json(timeout=1.0)
                if not msg:
                    continue
                if msg.get("type") == "error":
                    pytest.fail(f"Unexpected WS error during match: {msg}")
                if msg.get("type") == "match_status":
                    st = msg["status"]
                    observed_statuses.append(st)
                    status_details.append(msg)
                    if st == "ERROR":
                        pytest.fail(
                            f"MatchRunner entered ERROR: {msg}\n"
                            f"Human infolog tail:\n{_read_text_safe(human_isolated / 'infolog.txt')[-2000:]}"
                        )
                    if st == "SYNC_BARRIER":
                        sync_barrier_detail = msg.get("detail") or ""
                    if st == "LIVE":
                        cur = msg.get("currentFrame") or 0
                        if cur > max_live_frame:
                            max_live_frame = cur
                        if max_live_frame >= live_target:
                            reached_live_target = True
                            break

            assert reached_live_target, (
                f"Timed out waiting for LIVE frame >= {live_target} (max_live_frame={max_live_frame}).\n"
                f"Statuses={status_details}\n"
                f"Human infolog tail:\n{_read_text_safe(human_isolated / 'infolog.txt')[-2500:]}"
            )

            # Snapshot resume.json, server telemetry + infolog, all 3 worker infologs, and live child PIDs BEFORE stop_match
            work_dir = _find_match_work_dir(server_tmp_dir)
            assert work_dir is not None, f"Could not find within-reason-match-* in {server_tmp_dir}"
            resume_cfg_snapshot = json.loads((work_dir / "resume.json").read_text(encoding="utf-8"))
            server_infolog_snapshot = (
                _read_text_safe(server_log_path)
                + "\n"
                + _read_text_safe(work_dir / "server" / "infolog.txt")
            )
            for w in resume_cfg_snapshot.get("aiWorkers", []):
                w_idx = int(w["workerIndex"])
                worker_infologs_snapshot[w_idx] = _read_text_safe(work_dir / f"worker-{w_idx}" / "infolog.txt")

            live_server_children = _list_descendant_processes(server_proc.pid)
            headless_children = [c for c in live_server_children if "spring-headless" in c[1]]
            dedicated_children = [c for c in live_server_children if "spring-dedicated" in c[1]]
            assert len(dedicated_children) == 1, (
                f"Expected 1 live spring-dedicated child, got: {live_server_children}"
            )
            assert len(headless_children) == 3, (
                f"Expected 3 live spring-headless AI worker children, got: {live_server_children}"
            )

            # 7. Send stop_match and verify zero surviving child processes
            ws_host.send_json({"type": "stop_match"})
            stop_deadline = time.monotonic() + 25.0
            stopped = False
            while time.monotonic() < stop_deadline:
                msg = ws_host.recv_json(timeout=1.0)
                if msg and msg.get("type") == "match_status" and msg.get("status") == "STOPPED":
                    stopped = True
                    break
            assert stopped, f"Did not receive STOPPED after stop_match. Statuses={status_details}"

            reap_deadline = time.monotonic() + 10.0
            while time.monotonic() < reap_deadline:
                if not any(_is_pid_alive(pid) for pid, _ in live_server_children):
                    break
                time.sleep(0.2)
            surviving = [(pid, comm) for pid, comm in live_server_children if _is_pid_alive(pid)]
            assert not surviving, f"Surviving child processes after stop_match: {surviving}"
            assert _find_match_work_dir(server_tmp_dir) is None, (
                f"Match temp directory was not cleaned up in {server_tmp_dir}"
            )

    finally:
        for ws in (ws_host, ws_human):
            if ws is not None:
                ws.close()
        _terminate_process(launcher_proc)
        _terminate_process(server_proc)

    # Verify ordered state transitions
    for required_state in ("WAITING_FOR_CLIENTS", "REPLAYING_DEMO", "SYNC_BARRIER", "LIVE"):
        assert required_state in observed_statuses, (
            f"Missing required match status {required_state}; observed={observed_statuses}"
        )
    assert (
        observed_statuses.index("WAITING_FOR_CLIENTS")
        < observed_statuses.index("REPLAYING_DEMO")
        < observed_statuses.index("SYNC_BARRIER")
        < observed_statuses.index("LIVE")
    ), f"Unexpected transition order: {observed_statuses}"

    # 3 AI workers + 1 human = 4/4 synced clients at SYNC_BARRIER
    assert "(4/4)" in sync_barrier_detail, (
        f"Expected (4/4) synced clients (1 human + 3 BARb AI workers) at SYNC_BARRIER, got: {sync_barrier_detail!r}"
    )
    assert max_live_frame >= target_frame + live_advance_frames

    # Verify exact 3-worker sharding: 4 + 1 + 4 = 9 BARb AIs
    workers = resume_cfg_snapshot.get("aiWorkers", [])
    assert len(workers) == 3, f"Expected 3 sharded AI workers, got {len(workers)}: {workers}"
    shard_sizes = [len(w["assignedTeams"]) for w in workers]
    assert sorted(shard_sizes) == [1, 4, 4], f"Expected worker shard sizes [1, 4, 4] (4+1+4), got {shard_sizes}: {workers}"
    assigned_all = sorted(int(t) for w in workers for t in w["assignedTeams"])
    assert assigned_all == expected_ai_teams, (
        f"Assigned AI teams {assigned_all} != expected {expected_ai_teams}"
    )

    # Verify all 9 BARb AIs attached cleanly without init failures across all 3 workers
    for w in workers:
        w_idx = int(w["workerIndex"])
        w_pnum = int(w["playerNum"])
        w_log = worker_infologs_snapshot[w_idx]
        _assert_no_ai_init_errors(f"worker_{w_idx}", w_log)
        _assert_no_desyncs(f"worker_{w_idx}_infolog", w_log)
        for team_id in w["assignedTeams"]:
            assert re.search(rf"\[WithinReasonAIWorker\]\s+attached\s+team={team_id}\b", w_log), (
                f"Worker {w_idx} missing attached log for team={team_id}:\n{w_log[-2000:]}"
            )
            assert re.search(
                rf"\[BarResume\]\s+AI_ATTACHED\s+player={w_pnum}\s+ai=\d+\s+team={team_id}\b",
                server_infolog_snapshot,
            ), f"Server missing AI_ATTACHED for worker {w_pnum} team={team_id}:\n{server_infolog_snapshot[-3000:]}"
            assert re.search(
                rf"\[BarResume\]\s+AI_ALIVE\s+player={w_pnum}\s+ai=\d+\s+team={team_id}\b",
                server_infolog_snapshot,
            ), f"Server missing AI_ALIVE for worker {w_pnum} team={team_id}:\n{server_infolog_snapshot[-3000:]}"

    # Verify live NETMSG_AICOMMANDs across all 3 workers and all 9 AI teams
    ai_cmd_matches = re.findall(
        r"\[BarResume\]\s+AI_COMMAND\s+player=(\d+)\s+ai=(\d+)\s+team=(\d+)\s+count=(\d+)",
        server_infolog_snapshot,
    )
    assert ai_cmd_matches, (
        f"No live AI_COMMAND logged by server for 9-AI stress test!\n{server_infolog_snapshot[-3000:]}"
    )
    players_with_cmds = {int(p) for p, _, _, _ in ai_cmd_matches}
    teams_with_cmds = {int(t) for _, _, t, _ in ai_cmd_matches}
    for w in workers:
        assert int(w["playerNum"]) in players_with_cmds, (
            f"Worker {w['workerIndex']} (player={w['playerNum']}) issued 0 live AI commands! "
            f"players_with_cmds={players_with_cmds}, teams_with_cmds={teams_with_cmds}"
        )
    assert set(expected_ai_teams).issubset(teams_with_cmds), (
        f"Expected all 9 BARb teams {expected_ai_teams} to issue live AI commands, got {sorted(teams_with_cmds)}"
    )

    # Verify zero desyncs across server, human client, and lobby server
    _assert_no_desyncs("server_infolog", server_infolog_snapshot)
    human_infolog = _read_text_safe(human_isolated / "infolog.txt")
    assert len(human_infolog) > 0, "Human client produced empty infolog.txt"
    _assert_no_desyncs("human_infolog", human_infolog)
    _assert_no_desyncs("lobby_server_log", _read_text_safe(server_log_path))

    # Verify the user's BAR directories are 100% untouched!
    mtimes_after = _snapshot_mtimes(BAR_DATA_DIR, BAR_STATE_DIR, extra_files=(DEMO_FIXTURE,))
    assert mtimes_after == mtimes_before, (
        f"Host BAR directories were modified!\nbefore={mtimes_before}\nafter={mtimes_after}"
    )
