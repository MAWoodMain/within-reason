"""Full-stack Phase 1 + Phase 2 + Phase 3 End-to-End Test.

Drives the complete pipeline with zero mocks on the critical path:
  1. Starts the real Phase 2 Node Lobby Server (``server/dist/src/index.js``)
     pointing at the real Phase 1 patched ``spring-dedicated`` binary and
     read-only BAR data directory.
  2. Uploads a sandboxed copy of a real BAR ``2026.09.03`` replay via
     ``POST /api/rooms`` with ``X-Host-Secret``.
  3. Verifies ``GET /api/rooms/:id`` and WebSocket ``room_state``.
  4. Joins 2 players via ``POST /api/rooms/:id/join``, claims 2 active slots,
     assigns 2 unfilled active slots to ``BARb`` AI via WebSocket, marks both
     players ready, and triggers ``start_match``.
  5. Once ``spring-dedicated`` reaches ``WAITING_FOR_CLIENTS``, invokes the real
     compiled Linux binary ``launcher/dist/within-reason-launcher-linux-amd64``
     for BOTH players with ``within-reason://join?...`` URIs, passing
     ``--engine-bin <spring-headless>``, ``--isolated-dir <sandbox>``,
     ``--skip-download``, and ``--wait``.
  6. Verifies the full transition:
     ``WAITING_FOR_CLIENTS -> REPLAYING_DEMO -> SYNC_BARRIER -> LIVE``
     with both human clients + ``BARb`` AI worker synced (3/3), advancing
     live frames past ``targetFrame`` with ZERO desyncs.
  7. Sends ``stop_match`` over WebSocket, verifies clean teardown, and asserts
     the user's BAR directories are 100% untouched.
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

SANDBOX_ROOT = REPO_ROOT / ".test-sandbox" / "phase3_e2e"
HOST_SECRET = "phase3-e2e-host-secret-01"
ROOM_PASSCODE = "e2e-room-pass-42"
TARGET_FRAME = 1800
LIVE_ADVANCE_FRAMES = 120


def _pick_free_tcp_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _pick_free_udp_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _snapshot_mtimes(bar_data_dir: Path, bar_state_dir: Path, demo_file: Path) -> dict[str, int]:
    candidates = [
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
        demo_file,
        bar_state_dir,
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
    boundary = "----BarResumePhase3E2EBoundary987654321"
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


def test_full_stack_phase1_phase2_phase3_launcher_e2e():
    if not DEMO_FIXTURE.is_file():
        pytest.skip(f"Local BAR replay fixture not found: {DEMO_FIXTURE}")
    if not DEDICATED_BIN.is_file():
        pytest.fail(f"Patched spring-dedicated binary missing: {DEDICATED_BIN}")
    if not SERVER_ENTRY.is_file():
        pytest.fail(f"Phase 2 server build missing: {SERVER_ENTRY}")
    if not LAUNCHER_BIN.is_file():
        pytest.fail(f"Built Linux launcher binary missing: {LAUNCHER_BIN}")
    if not HEADLESS_BIN.is_file():
        pytest.skip(f"spring-headless not found: {HEADLESS_BIN}")

    mtimes_before = _snapshot_mtimes(BAR_DATA_DIR, BAR_STATE_DIR, DEMO_FIXTURE)

    if SANDBOX_ROOT.exists():
        shutil.rmtree(SANDBOX_ROOT)
    SANDBOX_ROOT.mkdir(parents=True, exist_ok=True)

    demo_copy = SANDBOX_ROOT / DEMO_FIXTURE.name
    shutil.copy2(DEMO_FIXTURE, demo_copy)

    server_tmp_dir = SANDBOX_ROOT / "server_tmp"
    server_tmp_dir.mkdir(parents=True, exist_ok=True)
    p1_isolated = SANDBOX_ROOT / "client_player1"
    p2_isolated = SANDBOX_ROOT / "client_player2"

    http_port = _pick_free_tcp_port()
    udp_port = _pick_free_udp_port()
    server_base = f"http://127.0.0.1:{http_port}"

    server_log_path = SANDBOX_ROOT / "lobby_server.log"
    p1_log_path = SANDBOX_ROOT / "launcher_p1.log"
    p2_log_path = SANDBOX_ROOT / "launcher_p2.log"

    server_env = os.environ.copy()
    server_env.update(
        {
            "PORT": str(http_port),
            "BAR_HOST_PORT": str(udp_port),
            "BAR_HOST_IP": "127.0.0.1",
            "WITHIN_REASON_HOST_SECRET": HOST_SECRET,
            "BAR_DATA_DIR": str(BAR_DATA_DIR),
            "BAR_DEDICATED_BIN": str(DEDICATED_BIN),
            "BAR_HEADLESS_BIN": str(HEADLESS_BIN),
            "TMPDIR": str(server_tmp_dir),
        }
    )

    server_proc: subprocess.Popen[str] | None = None
    p1_proc: subprocess.Popen[str] | None = None
    p2_proc: subprocess.Popen[str] | None = None
    ws_host: SimpleWSClient | None = None
    ws_p1: SimpleWSClient | None = None
    ws_p2: SimpleWSClient | None = None

    observed_statuses: list[str] = []
    status_details: list[dict[str, Any]] = []
    max_live_frame = 0

    try:
        with (
            open(server_log_path, "w", encoding="utf-8") as srv_out,
            open(p1_log_path, "w", encoding="utf-8") as p1_out,
            open(p2_log_path, "w", encoding="utf-8") as p2_out,
        ):
            server_proc = subprocess.Popen(
                ["node", str(SERVER_ENTRY)],
                cwd=str(REPO_ROOT),
                env=server_env,
                stdout=srv_out,
                stderr=subprocess.STDOUT,
                text=True,
            )

            # 1. Wait for /api/health
            health_deadline = time.monotonic() + 15.0
            healthy = False
            while time.monotonic() < health_deadline:
                if server_proc.poll() is not None:
                    pytest.fail(
                        f"Lobby server exited early (rc={server_proc.poll()}):\n"
                        f"{_read_text_safe(server_log_path)}"
                    )
                try:
                    code, body = _http_json("GET", f"{server_base}/api/health", timeout=2.0)
                    if code == 200 and body.get("ok") is True:
                        healthy = True
                        break
                except Exception:
                    pass
                time.sleep(0.15)
            assert healthy, f"Lobby server failed health check:\n{_read_text_safe(server_log_path)}"

            # 2. Upload copied .sdfz fixture via POST /api/rooms with X-Host-Secret
            create_status, created = _http_multipart_room_create(
                f"{server_base}/api/rooms",
                host_secret=HOST_SECRET,
                fields={
                    "passcode": ROOM_PASSCODE,
                    "targetFrame": str(TARGET_FRAME),
                    "hostName": "LobbyHost",
                },
                file_field="replay",
                file_name=demo_copy.name,
                file_bytes=demo_copy.read_bytes(),
            )
            assert create_status == 201, f"POST /api/rooms failed ({create_status}): {created}"
            room_id = created["roomId"]
            host_token = created["hostToken"]
            initial_state = created["state"]
            assert initial_state["targetFrame"] == TARGET_FRAME
            assert initial_state["replay"]["engineVersion"] == "2026.09.03"
            assert initial_state["replay"]["mapName"] == "Kings Assault v1.3"

            # 3. Verify GET /api/rooms/:id
            get_status, room_resp = _http_json(
                "GET",
                f"{server_base}/api/rooms/{room_id}?token={urllib.parse.quote(host_token)}",
            )
            assert get_status == 200, f"GET /api/rooms/:id failed ({get_status}): {room_resp}"
            assert room_resp["state"]["roomId"] == room_id

            # 4. Join 2 players via POST /api/rooms/:id/join
            j1_status, j1 = _http_json(
                "POST",
                f"{server_base}/api/rooms/{room_id}/join",
                body={"passcode": ROOM_PASSCODE, "displayName": "LauncherAlice"},
            )
            assert j1_status == 200, f"Join player 1 failed ({j1_status}): {j1}"
            p1_token = j1["joinToken"]

            j2_status, j2 = _http_json(
                "POST",
                f"{server_base}/api/rooms/{room_id}/join",
                body={"passcode": ROOM_PASSCODE, "displayName": "LauncherBob"},
            )
            assert j2_status == 200, f"Join player 2 failed ({j2_status}): {j2}"
            p2_token = j2["joinToken"]

            # 5. Connect WebSockets for host, player 1, player 2 & verify initial room_state
            ws_host = SimpleWSClient(
                "127.0.0.1",
                http_port,
                f"/ws?room={urllib.parse.quote(room_id)}&token={urllib.parse.quote(host_token)}",
            )
            ws_p1 = SimpleWSClient(
                "127.0.0.1",
                http_port,
                f"/ws?room={urllib.parse.quote(room_id)}&token={urllib.parse.quote(p1_token)}",
            )
            ws_p2 = SimpleWSClient(
                "127.0.0.1",
                http_port,
                f"/ws?room={urllib.parse.quote(room_id)}&token={urllib.parse.quote(p2_token)}",
            )

            host_init = ws_host.recv_json(timeout=5.0)
            p1_init = ws_p1.recv_json(timeout=5.0)
            p2_init = ws_p2.recv_json(timeout=5.0)
            assert host_init and host_init["type"] == "room_state"
            assert p1_init and p1_init["type"] == "room_state"
            assert p2_init and p2_init["type"] == "room_state"

            active_slots = [
                s for s in host_init["state"]["slots"]
                if s["originalStatus"] == "active" and s["allyTeamId"] is not None
            ]
            assert len(active_slots) >= 4, f"Expected >= 4 active slots, got {len(active_slots)}"

            slot_p1 = active_slots[0]["playerNum"]
            slot_p2 = active_slots[1]["playerNum"]
            # Pick 2 unfilled slots on the same allyTeam so 1 sharded BARb worker covers them cleanly
            remaining = [s for s in active_slots[2:] if s["allyTeamId"] == active_slots[2]["allyTeamId"]]
            ai_slots = [s["playerNum"] for s in remaining[:2]]
            assert len(ai_slots) >= 1

            # Claim 2 active slots, assign unfilled slot(s) to BARb AI, mark ready
            ws_p1.send_json({"type": "claim_slot", "playerNum": slot_p1})
            ws_p2.send_json({"type": "claim_slot", "playerNum": slot_p2})
            for ai_slot in ai_slots:
                ws_host.send_json(
                    {
                        "type": "set_slot_mode",
                        "playerNum": ai_slot,
                        "mode": "ai",
                        "aiShortName": "BARb",
                    }
                )
            ws_p1.send_json({"type": "set_ready", "ready": True})
            ws_p2.send_json({"type": "set_ready", "ready": True})

            # Wait until room_state reflects both claims, AI slot(s), and ready flags
            setup_deadline = time.monotonic() + 10.0
            setup_ok = False
            while time.monotonic() < setup_deadline:
                msg = ws_host.recv_json(timeout=1.0)
                if not msg:
                    continue
                if msg.get("type") == "error":
                    pytest.fail(f"Unexpected WS error during lobby setup: {msg}")
                if msg.get("type") == "room_state":
                    st = msg["state"]
                    slots_by_num = {s["playerNum"]: s for s in st["slots"]}
                    members_by_name = {m["displayName"]: m for m in st["members"]}
                    if (
                        slots_by_num[slot_p1]["mode"] == "human"
                        and slots_by_num[slot_p2]["mode"] == "human"
                        and all(slots_by_num[n]["mode"] == "ai" for n in ai_slots)
                        and members_by_name["LauncherAlice"]["ready"] is True
                        and members_by_name["LauncherBob"]["ready"] is True
                    ):
                        setup_ok = True
                        break
            assert setup_ok, "Lobby setup state did not converge before start_match"

            # 6. Host starts the match
            ws_host.send_json({"type": "start_match"})

            # Wait until spring-dedicated is bound and emits WAITING_FOR_CLIENTS with expected=3
            wait_clients_deadline = time.monotonic() + 30.0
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
                    if msg["status"] == "WAITING_FOR_CLIENTS" and "expected=" in (msg.get("detail") or ""):
                        dedicated_ready = True
                        break
            assert dedicated_ready, (
                f"Did not receive spring-dedicated WAITING_FOR_CLIENTS (expected=...). "
                f"Statuses={status_details}\nServer log:\n{_read_text_safe(server_log_path)}"
            )

            # 7. Invoke the REAL compiled Linux bar-resume-launcher binary for BOTH players!
            p1_uri = (
                "within-reason://join?"
                + urllib.parse.urlencode(
                    {"server": server_base, "room": room_id, "token": p1_token}
                )
            )
            p2_uri = (
                "within-reason://join?"
                + urllib.parse.urlencode(
                    {"server": server_base, "room": room_id, "token": p2_token}
                )
            )

            launcher_config_path = SANDBOX_ROOT / "launcher_config.json"
            p1_cmd = [
                str(LAUNCHER_BIN),
                "join",
                p1_uri,
                "--config",
                str(launcher_config_path),
                "--engine-bin",
                str(HEADLESS_BIN),
                "--isolated-dir",
                str(p1_isolated),
                "--skip-download",
                "--wait",
            ]
            p2_cmd = [
                str(LAUNCHER_BIN),
                "join",
                p2_uri,
                "--config",
                str(launcher_config_path),
                "--engine-bin",
                str(HEADLESS_BIN),
                "--isolated-dir",
                str(p2_isolated),
                "--skip-download",
                "--wait",
            ]

            p1_proc = subprocess.Popen(
                p1_cmd,
                stdout=p1_out,
                stderr=subprocess.STDOUT,
                text=True,
            )
            p2_proc = subprocess.Popen(
                p2_cmd,
                stdout=p2_out,
                stderr=subprocess.STDOUT,
                text=True,
            )

            # 8. Watch full transition WAITING_FOR_CLIENTS -> REPLAYING_DEMO -> SYNC_BARRIER -> LIVE
            #    and confirm live simulation advances >= TARGET_FRAME + LIVE_ADVANCE_FRAMES with zero desyncs
            live_target = TARGET_FRAME + LIVE_ADVANCE_FRAMES
            match_deadline = time.monotonic() + 240.0
            reached_live_target = False
            sync_barrier_detail = ""

            while time.monotonic() < match_deadline:
                if p1_proc.poll() is not None:
                    pytest.fail(
                        f"Player 1 launcher exited prematurely (rc={p1_proc.poll()}).\n"
                        f"P1 log:\n{_read_text_safe(p1_log_path)[-4000:]}\n"
                        f"P1 infolog:\n{_read_text_safe(p1_isolated / 'infolog.txt')[-4000:]}\n"
                        f"Statuses={status_details}"
                    )
                if p2_proc.poll() is not None:
                    pytest.fail(
                        f"Player 2 launcher exited prematurely (rc={p2_proc.poll()}).\n"
                        f"P2 log:\n{_read_text_safe(p2_log_path)[-4000:]}\n"
                        f"P2 infolog:\n{_read_text_safe(p2_isolated / 'infolog.txt')[-4000:]}\n"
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
                            f"P1 infolog tail:\n{_read_text_safe(p1_isolated / 'infolog.txt')[-2000:]}\n"
                            f"P2 infolog tail:\n{_read_text_safe(p2_isolated / 'infolog.txt')[-2000:]}"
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
                f"P1 log:\n{_read_text_safe(p1_log_path)[-2000:]}\n"
                f"P1 infolog:\n{_read_text_safe(p1_isolated / 'infolog.txt')[-2000:]}\n"
                f"P2 infolog:\n{_read_text_safe(p2_isolated / 'infolog.txt')[-2000:]}"
            )

            # 9. Verify stop_match tears down cleanly
            ws_host.send_json({"type": "stop_match"})
            stop_deadline = time.monotonic() + 20.0
            stopped = False
            while time.monotonic() < stop_deadline:
                msg = ws_host.recv_json(timeout=1.0)
                if msg and msg.get("type") == "match_status" and msg.get("status") == "STOPPED":
                    stopped = True
                    break
            assert stopped, f"Did not receive STOPPED after stop_match. Statuses={status_details}"

    finally:
        for ws in (ws_host, ws_p1, ws_p2):
            if ws is not None:
                ws.close()
        _terminate_process(p1_proc)
        _terminate_process(p2_proc)
        _terminate_process(server_proc)

    # Verify exact state-machine sequence occurred in order
    for required_state in ("WAITING_FOR_CLIENTS", "REPLAYING_DEMO", "SYNC_BARRIER", "LIVE"):
        assert required_state in observed_statuses, (
            f"Missing required match status {required_state}; observed={observed_statuses}"
        )
    idx_wait = observed_statuses.index("WAITING_FOR_CLIENTS")
    idx_replay = observed_statuses.index("REPLAYING_DEMO")
    idx_sync = observed_statuses.index("SYNC_BARRIER")
    idx_live = observed_statuses.index("LIVE")
    assert idx_wait < idx_replay < idx_sync < idx_live, (
        f"Unexpected match status transition order: {observed_statuses}"
    )

    # 2 human launcher clients + 1 sharded BARb AI worker = 3/3 synced at SyncBarrier
    assert "(3/3)" in sync_barrier_detail, (
        f"Expected 3/3 synced clients (2 humans + 1 BARb AI worker) at SYNC_BARRIER, got: {sync_barrier_detail!r}"
    )
    assert max_live_frame >= TARGET_FRAME + LIVE_ADVANCE_FRAMES

    # Verify both launcher isolated dirs received script.txt, springsettings.cfg, infolog.txt
    for label, iso_dir, expected_name in (
        ("player1", p1_isolated, "LauncherAlice"),
        ("player2", p2_isolated, "LauncherBob"),
    ):
        script_text = _read_text_safe(iso_dir / "script.txt")
        assert f"MyPlayerName={expected_name};" in script_text, f"{label} script.txt mismatch:\n{script_text}"
        assert f"HostPort={udp_port};" in script_text, f"{label} script.txt wrong port:\n{script_text}"
        infolog = _read_text_safe(iso_dir / "infolog.txt")
        assert len(infolog) > 0, f"{label} produced empty infolog.txt"
        assert str(iso_dir) in infolog, f"{label} infolog did not use isolated write dir {iso_dir}"
        _assert_no_desyncs(f"{label}_infolog", infolog)

    _assert_no_desyncs("lobby_server_log", _read_text_safe(server_log_path))

    # Verify the user's BAR directories are 100% untouched!
    mtimes_after = _snapshot_mtimes(BAR_DATA_DIR, BAR_STATE_DIR, DEMO_FIXTURE)
    assert mtimes_after == mtimes_before, (
        f"Host BAR directories were modified!\nbefore={mtimes_before}\nafter={mtimes_after}"
    )
