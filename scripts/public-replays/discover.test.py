"""Offline checks. Run python3 -B scripts/public-replays/discover.test.py."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import collect
import discover


class DiscoveryTests(unittest.TestCase):
    def test_options_allow_only_reviewed_differences(self):
        defaults = json.loads(Path(discover.__file__).with_name('standard.json').read_text())
        self.assertTrue(discover.standard(dict(defaults, techsplit='0', date_day='11')))
        for key, value in [('techsplit', '1'), ('startmetal', '1200'), ('unknown', '0'),
                           ('multiplier_buildpower', '2'), ('mapmetadata_startbox_override', '1')]:
            self.assertFalse(discover.standard({**defaults, key: value}))
        with self.assertRaises(ValueError):
            list(discover.blocks('[modoptions]\n{\nstartmetal=1;\nstartmetal=2;\n}', 'modoptions'))

    def test_download_target(self):
        self.assertEqual(discover.demo_url('a b.sdfz'), discover.DEMOS + 'a%20b.sdfz')
        for name in ('../demo.sdfz', 'https://example.org/demo.sdfz', 'a%2Fb.sdfz', 'a.sdfz?key=a', 'demo.lua'):
            with self.assertRaises(ValueError):
                discover.demo_url(name)

    @patch('collect.subprocess.run')
    @patch('collect.discover')
    def test_upload_opt_in_and_worker_environment(self, discover_mock, run):
        discover_mock.return_value = dict(accepted=1, failed=0, rejected=0)
        run.return_value.returncode = 0
        env = dict(WITHIN_REASON_URL='http://localhost', WITHIN_REASON_REPLAY_IMPORT_TOKEN='fixture',
                   OTHER_SECRET='fixture', NODE_OPTIONS='unwanted')
        with TemporaryDirectory() as tmp, patch.dict('os.environ', env):
            destination = Path(tmp)
            self.assertEqual(collect.collect(SimpleNamespace(upload=False), destination)['imported'], 0)
            self.assertEqual(run.call_count, 1)
            self.assertFalse(set(env).intersection(run.call_args.kwargs['env']))
            self.assertEqual(collect.collect(SimpleNamespace(upload=True), destination)['imported'], 1)
            self.assertEqual(run.call_count, 3)
            self.assertEqual(set(env).intersection(run.call_args.kwargs['env']), set(collect.UPLOAD_ENV))
            self.assertEqual(run.call_args.args[0][2], 'import')
            run.return_value.returncode = 1
            self.assertEqual(collect.collect(SimpleNamespace(upload=True), destination)['imported'], 0)
            self.assertEqual(run.call_count, 4)
            self.assertEqual(list(destination.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
