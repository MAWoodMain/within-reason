"""Unit tests for ``tests/phase1/inspect_fixture.py`` wire decoders."""

from __future__ import annotations

import gzip
import struct
import zlib
from pathlib import Path

from inspect_fixture import (
    CHUNK_HEADER_STRUCT,
    HEADER_MAGIC,
    HEADER_STRUCT,
    decode_ai_created_packet,
    inspect_sdfz,
)


def _build_gamedata_packet(setup_text: str, random_seed: int = 123456) -> bytes:
    compressed = zlib.compress(setup_text.encode("utf-8"))
    packet_size = 5 + len(compressed) + 64 + 64 + 4
    return (
        struct.pack("<BHH", 52, packet_size, len(compressed))
        + compressed
        + (b"\x11" * 64)
        + (b"\x22" * 64)
        + struct.pack("<I", random_seed)
    )


def _build_ai_created_packet(player_num: int, skirmish_ai_id: int, team: int, name: str) -> bytes:
    name_bytes = name.encode("utf-8") + b"\x00"
    packet_size = 5 + len(name_bytes)
    return struct.pack("<BBBBB", 70, packet_size, player_num, skirmish_ai_id, team) + name_bytes


def test_decode_ai_created_packet_wire_offsets():
    pkt = _build_ai_created_packet(player_num=12, skirmish_ai_id=3, team=7, name="BARb_worker0")
    decoded = decode_ai_created_packet(pkt)
    assert decoded == {
        "playerNum": 12,
        "skirmishAIId": 3,
        "team": 7,
        "name": "BARb_worker0",
    }


def test_inspect_sdfz_parses_ai_created_from_stream(tmp_path: Path):
    script = "[game]\n{\n\tmapname=TestMap;\n\tgametype=TestGame;\n\t[player0]\n\t{\n\t\tname=Alice;\n\t\tteam=0;\n\t}\n}\n"
    packets = [
        (0.0, _build_gamedata_packet(script)),
        (1.0, struct.pack("<Bi", 1, 0)),  # NETMSG_KEYFRAME 0
        (1.5, _build_ai_created_packet(player_num=12, skirmish_ai_id=2, team=5, name="BARb_5")),
    ]
    stream = b"".join(CHUNK_HEADER_STRUCT.pack(t, len(p)) + p for t, p in packets)
    script_bytes = script.encode("utf-8")
    header = HEADER_STRUCT.pack(
        HEADER_MAGIC,
        5,
        352,
        b"2026.09.03".ljust(256, b"\x00"),
        b"\xaa" * 16,
        1700000000,
        len(script_bytes),
        len(stream),
        10,
        12,
        1,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
    )

    sdfz_path = tmp_path / "synthetic.sdfz"
    with gzip.open(sdfz_path, "wb") as gz:
        gz.write(header + script_bytes + stream)

    meta = inspect_sdfz(sdfz_path)
    assert meta["stream"]["simFrameCount"] == 1
    assert meta["stream"]["aiCreatedEvents"] == [
        {
            "frame": 1,
            "playerNum": 12,
            "skirmishAIId": 2,
            "team": 5,
            "name": "BARb_5",
        }
    ]
