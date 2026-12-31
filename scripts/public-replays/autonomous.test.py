"""Offline discovery, identity, asset and quarantine checks."""
from datetime import datetime
import gzip
import hashlib
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

import autonomous as auto
import worker_assets as assets


def duel(n, rating, name=auto.MAPS[0], player=987654321):
    return (f'{n:032x}', auto.VERSIONS[0], name, 'duel.sdfz', datetime(2026, 12, 1), 500, 1,
            [dict(uid=101, mu=20, sigma=5, team=0), dict(uid=player, mu=rating + 3, sigma=3, team=1)])


class AutonomousTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.work = Path(temp.name)
        self.enterContext(patch.object(auto, 'SANDBOX', self.work))
        self.enterContext(patch.object(assets, 'SANDBOX', self.work))

    def select(self, pool, unknown=()):
        with patch.object(auto, 'rows', return_value=(pool, unknown)):
            return auto.select(self.work, 31.8)

    def test_identity_and_review_isolation(self):
        batch = self.select([duel(1, 47)], [('New Arena', auto.VERSIONS[0], auto.ENGINE, 7),
                                             ('other', 'future', auto.ENGINE, 4),
                                             ('private://example', 'future', 'v0', 1)])
        self.assertEqual(batch['quarantine'], dict(unknown_map=7, unknown_build=4, unknown_engine=1))
        self.assertEqual(len(batch['reviews']), 2)
        self.assertNotIn('987654321', json.dumps(batch))
        self.assertNotIn('duel.sdfz', json.dumps(batch))
        c, = batch['candidates']
        self.assertEqual(c['rating'], 47)
        self.assertEqual(c['duration'], 500)
        self.assertEqual(c['playerKey'], auto.digest('bar-observer:' + auto.pseudo(auto.key(), 987654321))[:24])
        self.assertEqual(c['id'], auto.game_id(f'{1:032x}'))
        with auto.closing(auto.index()) as db:
            payload = db.execute('SELECT payload FROM jobs').fetchone()[0]
            self.assertNotIn('987654321', payload)
        self.select([])  # Deleted or no longer public.
        with self.assertRaisesRegex(auto.JobError, 'stale'):
            auto.observe_job(self.work, c)

    def test_diverse_first_page_and_rotation(self):
        pool = [duel(n, 45) for n in range(401)] + [duel(401, 38, auto.MAPS[1], 104)]
        page = self.select(pool)['candidates']
        self.assertEqual(len(page), 400)
        self.assertEqual([c['map'] for c in page[:2]], list(auto.MAPS[:2]))
        next_page = self.select(pool)['candidates']
        self.assertNotIn(next_page[0]['id'], {c['id'] for c in page})

    def test_disabled_settings_do_not_start_assets(self):
        c, = self.select([duel(1, 47)])['candidates']
        script = b'[player0]\n{\nspectator=0;\naccountid=987654321;\n}'
        data = bytes(304) + struct.pack('<i', len(script)) + bytes(44) + script
        def fake_download(_, target, limit):
            target.write_bytes(gzip.compress(data))
        with patch.object(auto, 'download', fake_download), patch.object(auto, 'assets') as start:
            with self.assertRaisesRegex(auto.JobError, 'settings'):
                auto.observe_job(self.work, c)
            start.assert_not_called()

    def test_engine_not_extracted_until_verified(self):
        def run(work, *args):
            (work / 'engine.7z').write_bytes(b'wrong')
        with patch.object(assets, 'run', side_effect=run) as calls, \
                patch.object(assets.platform, 'system', return_value='Linux'), \
                patch.object(assets.platform, 'machine', return_value='x86_64'):
            with self.assertRaisesRegex(ValueError, 'Unreviewed engine'):
                assets.engine_folder(self.work, self.work, None)
            self.assertEqual(calls.call_count, 1)

    def test_isolated_rapid_cache_validates_before_reuse(self):
        game = auto.VERSIONS[0]
        package = ('a'*32, hashlib.sha256(b'fixture').hexdigest())
        def run(work, binary, flag, cache, action, target):
            self.assertEqual(flag, '--filesystem-writepath')
            self.assertTrue(cache.is_relative_to(work))
            if action == '--download-game':
                self.assertEqual(target, game)
                (cache / 'packages').mkdir()
                (cache / 'packages' / (package[0] + '.sdp')).write_bytes(b'fixture')
            else:
                self.assertEqual(action, '--validate-sdp')
        with patch.object(assets, 'run', side_effect=run) as calls, \
                patch.object(assets, 'engine_folder', return_value=self.work), \
                patch.dict(assets.PACKAGES, {auto.BUILDS[0]: package}):
            assets.assets(self.work, game)
            assets.assets(self.work, game)
            self.assertEqual(calls.call_count, 2)
            with self.assertRaises(KeyError):
                assets.assets(self.work, 'Beyond All Reason test-unknown')


if __name__ == '__main__':
    unittest.main()
