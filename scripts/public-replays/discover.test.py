"""Offline checks. Run python3 -B scripts/public-replays/discover.test.py."""
from io import BytesIO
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

    def test_versioned_flag(self):
        options = json.loads(Path(discover.__file__).with_name('standard.json').read_text())
        del options['ci_test_run']
        self.assertFalse(discover.standard(options))
        for build in discover.BUILDS[1:]:
            version = 'Beyond All Reason test-' + build
            self.assertTrue(discover.standard(options, version))
            self.assertFalse(discover.standard(dict(options, ci_test_run='1'), version))
            self.assertFalse(discover.standard(dict(options, startmetal='1200'), version))

    @patch('discover.shutil.which', return_value='/usr/bin/curl')
    @patch('discover.subprocess.Popen')
    def test_curl_is_bounded_and_rejects_redirects(self, popen, _which):
        proc = popen.return_value.__enter__.return_value
        proc.wait.return_value = 0
        with TemporaryDirectory() as tmp:
            for status, limit, error in [(b'200', 4, None), (b'302', 4, OSError), (b'200', 3, ValueError)]:
                proc.stdout = BytesIO(b'body')
                proc.stderr = BytesIO(status)
                target = Path(tmp) / f'{status.decode()}-{limit}'
                if error:
                    with self.assertRaises(error):
                        discover.download(discover.TABLES, target, limit)
                else:
                    discover.download(discover.TABLES, target, limit)
                    self.assertEqual(target.read_bytes(), b'body')
                self.assertEqual(popen.call_args.kwargs['env'], {})
                self.assertEqual(popen.call_args.args[0][1], '--disable')
                self.assertNotIn('--location', popen.call_args.args[0])

    def test_download_target(self):
        self.assertEqual(discover.demo_url('a b.sdfz'), discover.DEMOS + 'a%20b.sdfz')
        for name in ('../demo.sdfz', 'https://example.org/demo.sdfz', 'a%2Fb.sdfz', 'a.sdfz?key=a', 'demo.lua'):
            with self.assertRaises(ValueError):
                discover.demo_url(name)

    @patch('collect.subprocess.run')
    def test_worker_failure_categories(self, run):
        failures = {}
        for code in (20, 21, 22, 1):
            run.return_value.returncode = code
            self.assertFalse(collect.launch('observer', [], failures=failures))
        run.side_effect = collect.subprocess.TimeoutExpired('worker', 300)
        self.assertFalse(collect.launch('observer', [], failures=failures))
        self.assertEqual(failures, dict(desync=1, lua_error=1, fatal=1, other=1, timeout=1))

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
