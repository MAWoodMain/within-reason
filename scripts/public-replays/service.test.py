"""Offline protocol and cancellation checks for the dedicated worker."""
from contextlib import redirect_stdout
import io
import os
import select
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch

import service


JOB = dict(id='a'*24, kind='observe', lease='lease-secret', minRating=31.8)


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / 'worker'
        self.root.mkdir()
        self.stop = threading.Event()
        self.server = Mock(storage=None)
        self.free = patch.object(service, 'RESERVE', 0)
        self.free.start()
        self.addCleanup(self.free.stop)

    def test_map_cache_requires_reviewed_content_and_never_sends_a_filename(self):
        name = 'Otago 1.43'
        server = service.Server('http://127.0.0.1:9999/', 'x'*32)
        target = self.root / 'public-maps' / 'otago_1.43.sd7'
        response = Mock(status=200)
        response.headers.get_content_type.return_value = 'application/octet-stream'
        response.read1.side_effect = [b'bad', b'', b'archive', b'']
        digest = service.hashlib.sha256(b'archive').hexdigest()
        with patch('service.SANDBOX',self.root), patch.dict(service.MAP_SETTINGS,{name:{'sha256':digest}}), \
                patch.object(server.client,'open') as send:
            send.return_value.__enter__.return_value = response
            service.fetch_cached_map(server,'lease','../bad',self.stop)
            send.assert_not_called()
            service.fetch_cached_map(server,'lease',name,self.stop)
            self.assertFalse(target.exists())
            service.fetch_cached_map(server,'lease',name,self.stop)
            self.assertEqual(target.read_bytes(),b'archive')
            self.assertEqual(service.json.loads(send.call_args.args[0].data),{'lease':'lease'})
            service.fetch_cached_map(server,'lease',name,self.stop)
            self.assertEqual(send.call_count,2)

    def test_blocked_server_never_starts_work(self):
        self.server.post.return_value = dict(job=None, reason='live', pollSeconds=30)
        with patch('service.run_group') as run:
            with patch('service.storage_bytes', return_value=12) as usage:
                for _ in range(3):
                    self.assertEqual(service.cycle(self.server, self.root, self.stop), 30)
                usage.assert_called_once()
            run.assert_not_called()
            self.assertEqual(list(self.root.iterdir()), [])

    def test_success_revalidates_before_import_and_deletes_files(self):
        self.server.post.side_effect = [dict(job=JOB), dict(active=True), dict(inserted=1)]

        def observe(work, *_):
            (work / 'evidence.jsonl.gz').write_bytes(b'evidence')
            (work / 'private').write_bytes(b'sidecar')
            return {}

        with patch('service.run_group', side_effect=observe), redirect_stdout(io.StringIO()):
            service.cycle(self.server, self.root, self.stop)
        self.assertEqual([call.args[0] for call in self.server.post.call_args_list],
                         ['claim', 'heartbeat', 'import'])
        self.server.post.assert_called_with('import', {'lease': JOB['lease']}, b'evidence')
        self.assertEqual(list(self.root.iterdir()), [])

    def test_revocation_before_discovery_commit_discards_results(self):
        self.server.post.side_effect = [dict(job=dict(JOB, kind='discover')), dict(active=False)]
        result = dict(candidates=[], quarantine={}, reviews=[])
        with patch('service.run_group', return_value=result), self.assertRaises(service.Revoked):
            service.cycle(self.server, self.root, self.stop)
        self.assertEqual(self.server.post.call_count, 2)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_shutdown_during_final_check_suppresses_upload(self):
        def response(action, *_):
            if action == 'claim':
                return dict(job=JOB)
            self.assertEqual(action, 'heartbeat')
            self.stop.set()
            return {'active': True}
        self.server.post.side_effect = response
        with patch('service.run_group', return_value={'failure': 'settings'}), self.assertRaises(service.Revoked):
            service.cycle(self.server, self.root, self.stop)
        self.assertEqual(self.server.post.call_count, 2)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_control_origin_and_gzip_contract(self):
        for url in ['http://example.com', 'https://example.org/x', 'https://user@example.com',
                    'https://example.com?x=1', 'file:///a']:
            with self.assertRaises(ValueError):
                service.Server(url, 'x'*32)
        server = service.Server('http://127.0.0.1:9999/', 'x'*32)
        response = Mock(status=200)
        response.headers.get_content_type.return_value = 'application/json'
        response.read.return_value = b'{}'
        with patch.object(server.client, 'open') as send:
            send.return_value.__enter__.return_value = response
            server.post('import', {'lease': JOB['lease']}, b'compressed')
        req = send.call_args.args[0]
        self.assertEqual(req.data, b'compressed')
        self.assertEqual(req.get_header('Content-encoding'), 'gzip')
        self.assertEqual(req.get_header('X-replay-lease'), JOB['lease'])
        self.assertNotIn('lease-secret', req.full_url)

    def test_real_process_group_cancelled_on_live_signal_and_lost_connection(self):
        spawn = subprocess.Popen
        for reply in [dict(active=False), TimeoutError()]:
            with self.subTest(reply=reply), tempfile.TemporaryDirectory(dir=self.root) as wd:
                work = Path(wd)
                self.server.post.side_effect = [dict(active=True), reply]
                workers = []
                read_end, write_end = os.pipe()
                self.addCleanup(os.close, read_end)
                def stand_in(command, **kwargs):
                    self.assertTrue(kwargs['start_new_session'])
                    self.assertNotIn('WITHIN_REASON_REPLAY_IMPORT_TOKEN', kwargs['env'])
                    self.assertNotIn('lease-secret', (work / 'job.json').read_text())
                    # A grandchild keeps the pipe open until it also receives the group signal.
                    script = ('import os,time; '
                              'pid=os.fork(); '
                              'os.write(' + str(write_end) + ',b"ready") if not pid else None; '
                              'time.sleep(10)')
                    workers.append(spawn([sys.executable, '-c', script], pass_fds=(write_end,), **kwargs))
                    os.close(write_end)
                    self.assertTrue(select.select([read_end], [], [], 3)[0])
                    self.assertEqual(os.read(read_end, 5), b'ready')
                    return workers[-1]

                with patch.object(service, 'HEARTBEAT', .05), patch('service.subprocess.Popen', stand_in), \
                        patch.dict(os.environ, WITHIN_REASON_REPLAY_IMPORT_TOKEN='private'), \
                        self.assertRaises(service.Revoked):
                    service.run_group(work, JOB, self.server, self.stop)
                self.assertLess(workers[0].returncode, 0)
                self.assertTrue(select.select([read_end], [], [], 2)[0])
                self.assertEqual(os.read(read_end, 1), b'')


if __name__ == '__main__':
    unittest.main()
