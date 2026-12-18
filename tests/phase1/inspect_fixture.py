"""Read-only inspector for Recoil 2026.09.03 ``.sdfz`` demo files.

Scans header, start script, and demo packet stream without modifying the source
file. Reports exact simulation frame counts (``NETMSG_KEYFRAME`` /
``NETMSG_NEWFRAME``), ``NETMSG`` opcode histogram, ``maxPlayerNum`` (including
``NETMSG_CREATE_NEWPLAYER``), and exact byte layout of packet #0
(``NETMSG_GAMEDATA``).
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import struct
import sys
import zlib
from collections import Counter
from pathlib import Path
from typing import Any

HEADER_SIZE = 352
HEADER_MAGIC = b"spring demofile\x00"
HEADER_STRUCT = struct.Struct("<16sii256s16sQ12i")
CHUNK_HEADER_STRUCT = struct.Struct("<fI")

# Verified against RecoilEngine tag 2026.09.03: rts/Net/Protocol/NetMessageTypes.h
NETMSG_NAMES: dict[int, str] = {
    1: "NETMSG_KEYFRAME",
    2: "NETMSG_NEWFRAME",
    3: "NETMSG_QUIT",
    4: "NETMSG_STARTPLAYING",
    5: "NETMSG_SETPLAYERNUM",
    6: "NETMSG_PLAYERNAME",
    7: "NETMSG_CHAT",
    8: "NETMSG_RANDSEED",
    9: "NETMSG_GAMEID",
    10: "NETMSG_PATH_CHECKSUM",
    11: "NETMSG_COMMAND",
    12: "NETMSG_SELECT",
    13: "NETMSG_PAUSE",
    14: "NETMSG_AICOMMAND",
    15: "NETMSG_AICOMMANDS",
    16: "NETMSG_AISHARE",
    19: "NETMSG_USER_SPEED",
    20: "NETMSG_INTERNAL_SPEED",
    21: "NETMSG_CPU_USAGE",
    22: "NETMSG_DIRECT_CONTROL",
    23: "NETMSG_DC_UPDATE",
    26: "NETMSG_SHARE",
    27: "NETMSG_SETSHARE",
    29: "NETMSG_PLAYERSTAT",
    30: "NETMSG_GAMEOVER",
    31: "NETMSG_MAPDRAW_OLD",
    32: "NETMSG_MAPDRAW",
    33: "NETMSG_SYNCRESPONSE",
    35: "NETMSG_SYSTEMMSG",
    36: "NETMSG_STARTPOS",
    38: "NETMSG_PLAYERINFO",
    39: "NETMSG_PLAYERLEFT",
    41: "NETMSG_SD_CHKREQUEST",
    42: "NETMSG_SD_CHKRESPONSE",
    43: "NETMSG_SD_BLKREQUEST",
    44: "NETMSG_SD_BLKRESPONSE",
    45: "NETMSG_SD_RESET",
    46: "NETMSG_GAMESTATE_DUMP",
    49: "NETMSG_LOGMSG",
    50: "NETMSG_LUAMSG",
    51: "NETMSG_TEAM",
    52: "NETMSG_GAMEDATA",
    53: "NETMSG_ALLIANCE",
    54: "NETMSG_CCOMMAND",
    60: "NETMSG_TEAMSTAT",
    61: "NETMSG_CLIENTDATA",
    65: "NETMSG_ATTEMPTCONNECT",
    66: "NETMSG_REJECT_CONNECT",
    70: "NETMSG_AI_CREATED",
    71: "NETMSG_AI_STATE_CHANGED",
    72: "NETMSG_REQUEST_TEAMSTAT",
    75: "NETMSG_CREATE_NEWPLAYER",
    76: "NETMSG_AICOMMAND_TRACKED",
    77: "NETMSG_GAME_FRAME_PROGRESS",
    78: "NETMSG_PING",
}


def parse_tdf_game_sections(script_text: str) -> dict[str, Any]:
    """Extract top-level [game] keys and [playerN]/[teamN]/[aiN] sections from start script."""
    stack: list[str] = []
    game_kv: dict[str, str] = {}
    players: dict[int, dict[str, str]] = {}
    teams: dict[int, dict[str, str]] = {}
    ais: dict[int, dict[str, str]] = {}

    section_re = re.compile(r"^\[([^\]]+)\]\s*$")
    kv_re = re.compile(r"^([^=\s]+)\s*=\s*(.*?)\s*;\s*$")

    pending_section: str | None = None
    for raw_line in script_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("//"):
            continue
        if line == "{":
            if pending_section is not None:
                stack.append(pending_section.lower())
                pending_section = None
            continue
        if line == "}":
            if stack:
                stack.pop()
            pending_section = None
            continue

        sec_m = section_re.match(line)
        if sec_m:
            pending_section = sec_m.group(1)
            continue

        kv_m = kv_re.match(line)
        if not kv_m or not stack:
            continue

        key, val = kv_m.group(1).lower(), kv_m.group(2)
        if stack == ["game"]:
            game_kv[key] = val
        elif len(stack) == 2 and stack[0] == "game":
            sec = stack[1]
            if sec.startswith("player") and sec[6:].isdigit():
                players.setdefault(int(sec[6:]), {})[key] = val
            elif sec.startswith("team") and sec[4:].isdigit():
                teams.setdefault(int(sec[4:]), {})[key] = val
            elif sec.startswith("ai") and sec[2:].isdigit():
                ais.setdefault(int(sec[2:]), {})[key] = val

    return {
        "game": game_kv,
        "players": players,
        "teams": teams,
        "ais": ais,
    }


def decode_ai_created_packet(payload: bytes) -> dict[str, Any]:
    """Decode NETMSG_AI_CREATED (opcode 70) wire layout."""
    if len(payload) < 6 or payload[0] != 70:
        raise ValueError(f"Invalid NETMSG_AI_CREATED packet: len={len(payload)}")
    return {
        "playerNum": payload[2],
        "skirmishAIId": payload[3],
        "team": payload[4],
        "name": payload[5:].split(b"\x00", 1)[0].decode("utf-8", errors="replace"),
    }


def decode_gamedata_packet(payload: bytes) -> dict[str, Any]:
    """Decode and verify exact byte layout of NETMSG_GAMEDATA (opcode 52)."""
    if len(payload) < 5 or payload[0] != 52:
        raise ValueError(f"Expected NETMSG_GAMEDATA (52), got opcode={payload[0] if payload else None}")

    packet_size, compressed_size = struct.unpack_from("<HH", payload, 1)
    comp_start = 5
    comp_end = comp_start + compressed_size
    expected_total = comp_end + 64 + 64 + 4

    if len(payload) != packet_size or len(payload) != expected_total:
        raise ValueError(
            f"NETMSG_GAMEDATA size mismatch: payload={len(payload)} header={packet_size} expected={expected_total}"
        )

    compressed = payload[comp_start:comp_end]
    setup_bytes = zlib.decompress(compressed)
    setup_text = setup_bytes.decode("utf-8", errors="replace")

    map_checksum = payload[comp_end : comp_end + 64].hex()
    mod_checksum = payload[comp_end + 64 : comp_end + 128].hex()
    (random_seed,) = struct.unpack_from("<I", payload, comp_end + 128)

    return {
        "opcode": payload[0],
        "packetSize": packet_size,
        "compressedSize": compressed_size,
        "compressedOffset": comp_start,
        "mapChecksumOffset": comp_end,
        "modChecksumOffset": comp_end + 64,
        "randomSeedOffset": comp_end + 128,
        "decompressedSetupSize": len(setup_bytes),
        "mapChecksumSha512": map_checksum,
        "modChecksumSha512": mod_checksum,
        "randomSeed": random_seed,
        "setupText": setup_text,
    }


def inspect_sdfz(sdfz_path: Path) -> dict[str, Any]:
    """Inspect an ``.sdfz`` replay file strictly read-only and return structured metadata."""
    with gzip.open(sdfz_path, "rb") as gz:
        header_bytes = gz.read(HEADER_SIZE)
        if len(header_bytes) != HEADER_SIZE:
            raise ValueError(f"Short header: {len(header_bytes)} bytes")

        (
            magic,
            version,
            header_size,
            version_raw,
            game_id_bytes,
            unix_time,
            script_size,
            demo_stream_size,
            game_time,
            wallclock_time,
            num_players,
            player_stat_size,
            player_stat_elem_size,
            num_teams,
            team_stat_size,
            team_stat_elem_size,
            team_stat_period,
            winning_ally_teams_size,
        ) = HEADER_STRUCT.unpack(header_bytes)

        if magic != HEADER_MAGIC:
            raise ValueError(f"Invalid magic: {magic!r}")
        if header_size != HEADER_SIZE:
            raise ValueError(f"Unexpected headerSize: {header_size}")

        version_string = version_raw.split(b"\x00", 1)[0].decode("utf-8", errors="replace")
        script_bytes = gz.read(script_size)
        if len(script_bytes) != script_size:
            raise ValueError(f"Truncated script: {len(script_bytes)}/{script_size}")
        script_text = script_bytes.decode("utf-8", errors="replace")
        parsed_script = parse_tdf_game_sections(script_text)

        stream_bytes = gz.read(demo_stream_size) if demo_stream_size > 0 else gz.read()
        if demo_stream_size > 0 and len(stream_bytes) != demo_stream_size:
            raise ValueError(f"Truncated demo stream: {len(stream_bytes)}/{demo_stream_size}")

    opcode_counts: Counter[int] = Counter()
    total_packets = 0
    sim_frame_count = 0
    keyframe_numbers: list[int] = []
    startplaying_mod_time: float | None = None
    first_frame_mod_time: float | None = None
    last_frame_mod_time: float | None = None
    packet0_info: dict[str, Any] | None = None
    created_players: list[dict[str, Any]] = []
    playerleft_events: list[dict[str, Any]] = []
    ai_created_events: list[dict[str, Any]] = []

    script_player_nums = list(parsed_script["players"].keys())
    max_player_num = max(script_player_nums) if script_player_nums else -1

    offset = 0
    stream_len = len(stream_bytes)
    while offset + CHUNK_HEADER_STRUCT.size <= stream_len:
        mod_game_time, pkt_len = CHUNK_HEADER_STRUCT.unpack_from(stream_bytes, offset)
        offset += CHUNK_HEADER_STRUCT.size
        if offset + pkt_len > stream_len:
            raise ValueError(f"Truncated packet #{total_packets} at offset {offset}: need {pkt_len} bytes")

        payload = stream_bytes[offset : offset + pkt_len]
        offset += pkt_len

        if pkt_len == 0:
            continue

        opcode = payload[0]
        opcode_counts[opcode] += 1

        if total_packets == 0 and opcode == 52:
            decoded = decode_gamedata_packet(payload)
            setup_Matches_script = decoded["setupText"] == script_text
            packet0_info = {
                k: v for k, v in decoded.items() if k != "setupText"
            }
            packet0_info["setupTextMatchesHeaderScript"] = setup_Matches_script

        if opcode in (1, 2):  # NETMSG_KEYFRAME / NETMSG_NEWFRAME
            sim_frame_count += 1
            if first_frame_mod_time is None:
                first_frame_mod_time = mod_game_time
            last_frame_mod_time = mod_game_time
            if opcode == 1 and len(payload) >= 5:
                (kf_num,) = struct.unpack_from("<i", payload, 1)
                keyframe_numbers.append(kf_num)
        elif opcode == 4 and startplaying_mod_time is None:  # NETMSG_STARTPLAYING
            startplaying_mod_time = mod_game_time
        elif opcode == 39 and len(payload) >= 3:  # NETMSG_PLAYERLEFT
            playerleft_events.append(
                {
                    "frame": sim_frame_count,
                    "playerNum": payload[1],
                    "intended": payload[2],
                }
            )
        elif opcode == 70 and len(payload) >= 6:  # NETMSG_AI_CREATED
            ai_info = decode_ai_created_packet(payload)
            ai_created_events.append(
                {
                    "frame": sim_frame_count,
                    **ai_info,
                }
            )
        elif opcode == 75 and len(payload) >= 6:  # NETMSG_CREATE_NEWPLAYER
            pnum = payload[3]
            spectator = bool(payload[4])
            team = payload[5]
            pname = payload[6:].split(b"\x00", 1)[0].decode("utf-8", errors="replace")
            max_player_num = max(max_player_num, pnum)
            created_players.append(
                {
                    "frame": sim_frame_count,
                    "playerNum": pnum,
                    "spectator": spectator,
                    "team": team,
                    "name": pname,
                }
            )

        total_packets += 1

    opcode_histogram = [
        {
            "opcode": op,
            "name": NETMSG_NAMES.get(op, f"UNKNOWN_{op}"),
            "count": count,
        }
        for op, count in sorted(opcode_counts.items())
    ]

    return {
        "file": str(sdfz_path),
        "header": {
            "version": version,
            "headerSize": header_size,
            "versionString": version_string,
            "gameID": game_id_bytes.hex(),
            "unixTime": unix_time,
            "scriptSize": script_size,
            "demoStreamSize": demo_stream_size,
            "gameTimeSec": game_time,
            "wallclockTimeSec": wallclock_time,
            "numPlayers": num_players,
            "numTeams": num_teams,
            "winningAllyTeamsSize": winning_ally_teams_size,
        },
        "script": {
            "gametype": parsed_script["game"].get("gametype", ""),
            "mapname": parsed_script["game"].get("mapname", ""),
            "startpostype": parsed_script["game"].get("startpostype", ""),
            "numScriptPlayers": len(parsed_script["players"]),
            "numScriptTeams": len(parsed_script["teams"]),
            "numScriptAIs": len(parsed_script["ais"]),
            "players": [
                {
                    "playerNum": pnum,
                    "name": pdata.get("name", ""),
                    "team": int(pdata["team"]) if "team" in pdata else None,
                    "spectator": pdata.get("spectator", "0") == "1",
                    "accountid": pdata.get("accountid", ""),
                }
                for pnum, pdata in sorted(parsed_script["players"].items())
            ],
        },
        "stream": {
            "bytesParsed": offset,
            "streamBytesTotal": stream_len,
            "totalPackets": total_packets,
            "simFrameCount": sim_frame_count,
            "firstKeyframeNum": keyframe_numbers[0] if keyframe_numbers else None,
            "lastKeyframeNum": keyframe_numbers[-1] if keyframe_numbers else None,
            "startPlayingModGameTime": startplaying_mod_time,
            "firstFrameModGameTime": first_frame_mod_time,
            "lastFrameModGameTime": last_frame_mod_time,
            "maxPlayerNum": max_player_num,
            "createdPlayers": created_players,
            "playerLeftEvents": playerleft_events,
            "aiCreatedEvents": ai_created_events,
            "opcodeHistogram": opcode_histogram,
        },
        "packet0GameData": packet0_info,
    }


def format_report(meta: dict[str, Any]) -> str:
    """Format inspection metadata as a readable console summary."""
    h = meta["header"]
    s = meta["script"]
    st = meta["stream"]
    p0 = meta["packet0GameData"]

    lines = [
        f"File: {meta['file']}",
        f"Engine: {h['versionString']} (demo v{h['version']}, headerSize={h['headerSize']}, gameID={h['gameID']})",
        f"Game: {s['gametype']} | Map: {s['mapname']} | StartPosType: {s['startpostype']}",
        (
            f"Sim Frames: {st['simFrameCount']} "
            f"(firstKeyframe={st['firstKeyframeNum']}, lastKeyframe={st['lastKeyframeNum']}, "
            f"headerGameTime={h['gameTimeSec']}s, wallclock={h['wallclockTimeSec']}s)"
        ),
        (
            f"modGameTime: startPlaying={st['startPlayingModGameTime']}s, "
            f"firstFrame={st['firstFrameModGameTime']}s, lastFrame={st['lastFrameModGameTime']}s"
        ),
        (
            f"Players: header.numPlayers={h['numPlayers']}, scriptPlayers={s['numScriptPlayers']}, "
            f"createdMidGame={len(st['createdPlayers'])}, maxPlayerNum={st['maxPlayerNum']}"
        ),
        f"Packets: {st['totalPackets']} ({st['bytesParsed']}/{st['streamBytesTotal']} bytes)",
        "",
        "Packet #0 (NETMSG_GAMEDATA):",
    ]
    if p0 is not None:
        lines.extend(
            [
                f"  opcode={p0['opcode']} packetSize={p0['packetSize']} compressedSize={p0['compressedSize']} "
                f"decompressedSetupSize={p0['decompressedSetupSize']} (matchesHeaderScript={p0['setupTextMatchesHeaderScript']})",
                f"  offsets: compressed={p0['compressedOffset']} mapChecksum={p0['mapChecksumOffset']} "
                f"modChecksum={p0['modChecksumOffset']} randomSeed={p0['randomSeedOffset']}",
                f"  mapChecksum={p0['mapChecksumSha512']}",
                f"  modChecksum={p0['modChecksumSha512']}",
                f"  randomSeed={p0['randomSeed']} (0x{p0['randomSeed']:08x})",
            ]
        )
    else:
        lines.append("  <none>")

    lines.append("")
    lines.append("NETMSG Opcode Histogram:")
    for entry in st["opcodeHistogram"]:
        lines.append(f"  {entry['opcode']:3d}  {entry['name']:<26s} {entry['count']:>8d}")

    if st["createdPlayers"]:
        lines.append("")
        lines.append(f"NETMSG_CREATE_NEWPLAYER events ({len(st['createdPlayers'])}):")
        for cp in st["createdPlayers"]:
            lines.append(
                f"  frame={cp['frame']} playerNum={cp['playerNum']} spec={cp['spectator']} "
                f"team={cp['team']} name={cp['name']}"
            )

    if st["playerLeftEvents"]:
        lines.append("")
        lines.append(f"NETMSG_PLAYERLEFT events ({len(st['playerLeftEvents'])}):")
        for pl in st["playerLeftEvents"]:
            lines.append(f"  frame={pl['frame']} playerNum={pl['playerNum']} intended={pl['intended']}")

    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    default_out = Path(__file__).resolve().parent / "fixture_meta.json"
    parser = argparse.ArgumentParser(description="Inspect a Recoil .sdfz replay file (read-only).")
    parser.add_argument("sdfz", type=Path, help="Path to .sdfz replay file")
    parser.add_argument(
        "--json-out",
        type=Path,
        default=default_out,
        help=f"Write JSON metadata to path (default: {default_out})",
    )
    parser.add_argument("--no-json", action="store_true", help="Do not write JSON metadata file")
    args = parser.parse_args(argv)

    meta = inspect_sdfz(args.sdfz)
    print(format_report(meta))

    if not args.no_json:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
        print(f"\nWrote metadata JSON: {args.json_out}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
