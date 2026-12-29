"""Offline installation and privacy smoke tests using a synthetic campaign bundle."""
import json
from pathlib import Path
import struct
import gzip
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from zipfile import ZipFile, ZIP_DEFLATED

from install import install
from pair import pair


def recording():
    script = (b"[GAME]{Mapname=The Switchback 1.0;Gametype=Test;[PLAYER0]{Name=PRIVATE;Team=0;}"
              b"[TEAM0]{TeamLeader=0;AllyTeam=0;}[ALLYTEAM0]{NumAllies=0;}}")
    cmd = bytearray(29)
    cmd[0] = 11
    struct.pack_into("<i", cmd, 4, -1)
    struct.pack_into("<Ifff", cmd, 13, 3, 128, 0, 256)
    stream = b"".join(struct.pack("<fI", 0, len(p)) + p for p in [bytes([2]), cmd])
    header = bytearray(352)
    header[:15] = b"spring demofile"
    struct.pack_into("<ii", header, 16, 5, 352)
    struct.pack_into("<ii", header, 304, len(script), len(stream))
    return gzip.compress(header + script + stream)


def fixture(path, demo):
    now = datetime.now(timezone.utc)
    meta = {"gameMode":"lasttoll", "roomId":"PRIVATE", "matchId":"PRIVATE",
            "mapName":"The Switchback 1.0", "modOptions":{"lt_mission":"2"},
            "players":[{"name":"PRIVATE", "teamId":0, "allyTeamId":0, "isSpectator":False}],
            "durationSec":360, "startedAt":(now-timedelta(minutes=6)).isoformat(),
            "endedAt":now.isoformat(), "outcome":{"status":"completed", "result":"victory"}}
    telemetry = {"gameMode":"lasttoll", "gameFrame":9900,
                 "extra":{"campaign":{"stageSeconds":[120,60,120], "completedStages":3},
                          "units":[{"team":0,"finished":21,"lost":4},{"team":1,"finished":17,"lost":11}]}}
    with ZipFile(path, "w", compression=ZIP_DEFLATED) as bundle:
        bundle.writestr("meta.json", json.dumps(meta))
        bundle.writestr("telemetry.json", json.dumps(telemetry))
        bundle.writestr("match.sdfz", demo)
        bundle.writestr("dedicated-infolog.txt", "PRIVATE")
        bundle.writestr("script-sanitized.txt", "PRIVATE")
        bundle.writestr("reports.jsonl", json.dumps({"category":"ui","note":"PRIVATE","approxGameSec":98}))
        bundle.writestr("interviews.jsonl", json.dumps({"playerName":"PRIVATE","freeText":"PRIVATE",
                                                      "difficulty":"too_easy","tags":["Enemy tactics","PRIVATE"]}))


class CampaignReview(unittest.TestCase):
    def test_approval(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            install(home)
            cli = home / ".local/bin/wr-campaign-replays"
            self.assertIn(b"--replay", subprocess.check_output([cli, "--help"], env={}, cwd=home))
            verifier = pair(home, "https://play.example.com")
            self.assertEqual(verifier, pair(home))
            self.assertRegex(verifier, r"^[0-9a-f]{64}$")
            key = home / ".config/within-reason/diagnostics/campaign.token"
            self.assertEqual(key.stat().st_mode & 0o777, 0o600)
            key.chmod(0o644)
            with self.assertRaises(ValueError):
                pair(home)
            self.assertNotEqual(subprocess.run([cli, "--list"], env={}, cwd=home, capture_output=True).returncode, 0)
            sys.path.insert(0, str(home / ".local/lib/within-reason/campaign-review"))
            import review_store as store
            store.STORE = home / ".local/state/within-reason/campaign-reviews"
            def read(*args):
                return json.loads(subprocess.check_output([home/".local/bin/wr-match-review", *args],
                                                         env={}, cwd=home))
            source = home / "test.zip"
            fixture(source, recording())
            data = store.load_bundle(source)
            self.assertEqual(read("--list"), {"reviews":[]})
            self.assertIn("PRIVATE", str(data["privateNotes"]))
            ref = store.publish(data["review"], "Bridge was under-defended.")
            self.assertEqual(read("--list")["reviews"][0]["ref"], ref)
            result = read("--review", ref)
            self.assertEqual(result["mission"], 2)
            self.assertEqual(result["stageSeconds"], [120,60,120])
            self.assertEqual(result["crewLost"], 4)
            self.assertEqual(result["reports"], [{"category":"ui","second":98}])
            self.assertEqual(result["interviews"][0]["difficulty"], "too_easy")
            self.assertEqual(result["untrustedFeedback"]["text"], "Bridge was under-defended.")
            self.assertEqual(read("--tactics", ref)["orders"][0][2:], [2,2,4])
            report = store.STORE / (ref+".json")
            self.assertNotIn("PRIVATE",report.read_text())
            self.assertEqual(report.stat().st_mode & 0o777,0o600)
            store.revoke(ref)
            self.assertFalse(report.exists())
            self.assertEqual(read("--list"), {"reviews":[]})
            with self.assertRaises(ValueError):
                store.publish(data, "wrong object")
            with self.assertRaises(ValueError):
                store.revoke("../test")
            with ZipFile(source, "w", compression=ZIP_DEFLATED) as bundle:
                bundle.writestr("meta.json", " "*(1024*1024+1))
            with self.assertRaises(ValueError):
                store.load_bundle(source)


if __name__ == "__main__":
    unittest.main()
