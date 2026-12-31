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

    def test_start_suggestions_are_map_specific(self):
        fixture = json.loads(Path(__file__).with_name('suggestions.test.json').read_text())
        options = json.loads(Path(__file__).with_name('standard.json').read_text())
        options['mapmetadata_startpos'] = fixture['value']
        self.assertTrue(discover.standard(options, map_name=fixture['map']))
        self.assertFalse(discover.standard(options, map_name='Otago 1.43'))
        for change in [dict(mapmetadata_startpos=fixture['value']+'x'),
                       dict(mapmetadata_startbox_override=fixture['value']), dict(easytax='1')]:
            self.assertFalse(discover.standard({**options, **change}, map_name=fixture['map']))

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

    def test_map_options(self):
        def valid(m, s):
            return discover.standard_map('[mapoptions]\n{\n' + s + ';\n}', m)
        self.assertTrue(valid('Otago 1.43', 'waterlevel=0'))
        self.assertFalse(valid('Otago 1.43', 'waterlevel=1'))
        self.assertFalse(valid('Otago 1.43', 'dry=0'))
        self.assertTrue(valid('Gasbag Grabens 1.1.1', 'metal=normal'))
        self.assertFalse(valid('Gasbag Grabens 1.1.1', 'metal=high'))

    def test_cache_verifies_content_and_ignores_mirror_urls(self):
        name = 'Otago 1.43'
        catalog = dict(springname=name, category='map', filename='otago_1.43.sd7',
                       size=4, md5='a'*32, mirrors=['https://example.org/other'])
        def fetch(url, target, limit):
            self.assertTrue(url.startswith('https://files-cdn.beyondallreason.dev/'))
            target.write_bytes(json.dumps([catalog]).encode() if 'find?' in url else b'test')
        with TemporaryDirectory() as tmp, patch.object(collect, 'SANDBOX', Path(tmp)), \
                patch.object(collect, 'download', side_effect=fetch) as dl:
            with self.assertRaises(ValueError):
                collect.cache_map(name)
            self.assertEqual(list(Path(tmp).rglob('*.sd7')), [])
            with patch.dict(collect.MAP_SETTINGS[name], sha256=collect.hashlib.sha256(b'test').hexdigest()):
                collect.cache_map(name)
                collect.cache_map(name)
            self.assertEqual(dl.call_count, 4)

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
