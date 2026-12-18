"""Offline backup restore and rollback checks without opening a network socket."""
import importlib.util
from io import BytesIO
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import threading
import unittest
from unittest.mock import patch
import urllib.request
import warnings
import zipfile

SPEC = importlib.util.spec_from_file_location('alpine_backend_restore', Path(__file__).parents[1] / 'app' / 'backend.py')
backend = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(backend)


class RestoreTest(unittest.TestCase):
    def setUp(self):
        scratch = Path(__file__).resolve().parents[1] / '.test-work'
        scratch.mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=scratch)
        self.store = backend.Store(self.temp.name)

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def changed_state(self):
        state = self.store.get()
        state['meta']['scenario'] = 'after-backup'
        self.store.save(state, '测试变更')

    def test_preview_and_restore_keeps_rollback_copy(self):
        attachment = Path(self.temp.name) / 'uploads' / 'IMG-TEST.png'
        attachment.write_bytes(b'original')
        backup = self.store.backup()
        attachment.write_bytes(b'newer')
        self.changed_state()
        preview = self.store.preview_restore(BytesIO(backup), len(backup))['preview']
        self.assertEqual(preview['map_count'], 1)
        self.assertEqual(preview['active_map_name'], '喀纳斯景区 · 演示路网')
        self.assertEqual(self.store.get()['meta']['scenario'], 'after-backup')
        result = self.store.apply_restore(preview['token'], True)
        self.assertTrue(result['restored'])
        self.assertEqual(self.store.get()['meta']['scenario'], 'normal')
        self.assertEqual(attachment.read_bytes(), b'original')
        rollback = Path(self.temp.name) / 'backups' / result['rollback_name']
        self.assertTrue((rollback / 'alpineops.sqlite3').is_file())
        self.assertTrue((rollback / 'uploads').is_dir())
        self.assertEqual((rollback / 'uploads' / 'IMG-TEST.png').read_bytes(), b'newer')
        previous = sqlite3.connect(rollback / 'alpineops.sqlite3')
        try:
            self.assertIn('after-backup', previous.execute('SELECT payload FROM state WHERE id=1').fetchone()[0])
        finally:
            previous.close()

    def test_stale_preview_never_replaces_newer_data(self):
        backup = self.store.backup()
        token = self.store.preview_restore(BytesIO(backup), len(backup))['preview']['token']
        self.changed_state()
        with self.assertRaises(backend.ApiError) as error:
            self.store.apply_restore(token, True)
        self.assertEqual(error.exception.code, 'stale_restore')
        self.assertEqual(self.store.get()['meta']['scenario'], 'after-backup')

    def test_unsafe_zip_and_corrupt_sqlite_are_rejected(self):
        good = self.store.backup()
        for bad_name in ('AlpineOps-backup/uploads/../escape.png', '/absolute.png'):
            with self.subTest(bad_name=bad_name):
                altered = BytesIO()
                with zipfile.ZipFile(BytesIO(good)) as source, zipfile.ZipFile(altered, 'w') as output:
                    for entry in source.infolist(): output.writestr(entry, source.read(entry))
                    output.writestr(bad_name, b'x')
                payload = altered.getvalue()
                with self.assertRaises(backend.ApiError):
                    self.store.preview_restore(BytesIO(payload), len(payload))
        corrupted = BytesIO()
        with zipfile.ZipFile(corrupted, 'w') as output:
            output.writestr('AlpineOps-backup/alpineops.sqlite3', b'not a database')
        payload = corrupted.getvalue()
        with self.assertRaises(backend.ApiError):
            self.store.preview_restore(BytesIO(payload), len(payload))
        self.assertEqual(self.store.get()['meta']['scenario'], 'normal')

    def test_duplicate_zip_member_is_rejected(self):
        good = self.store.backup()
        altered = BytesIO()
        with zipfile.ZipFile(BytesIO(good)) as source, zipfile.ZipFile(altered, 'w') as output:
            for entry in source.infolist(): output.writestr(entry, source.read(entry))
            with warnings.catch_warnings():
                warnings.simplefilter('ignore', UserWarning)
                output.writestr('AlpineOps-backup/alpineops.sqlite3', b'duplicate')
        payload = altered.getvalue()
        with self.assertRaisesRegex(backend.ApiError, '重复'):
            self.store.preview_restore(BytesIO(payload), len(payload))

    def test_symbolic_link_zip_member_is_rejected(self):
        good = self.store.backup()
        altered = BytesIO()
        with zipfile.ZipFile(BytesIO(good)) as source, zipfile.ZipFile(altered, 'w') as output:
            for entry in source.infolist(): output.writestr(entry, source.read(entry))
            link = zipfile.ZipInfo('AlpineOps-backup/uploads/link.png')
            link.create_system = 3
            link.external_attr = 0o120777 << 16
            output.writestr(link, b'target')
        payload = altered.getvalue()
        with self.assertRaisesRegex(backend.ApiError, '符号链接'):
            self.store.preview_restore(BytesIO(payload), len(payload))

    def test_backup_from_future_app_version_is_rejected(self):
        good = self.store.backup()
        database_name = 'AlpineOps-backup/alpineops.sqlite3'
        altered = BytesIO()
        with zipfile.ZipFile(BytesIO(good)) as source:
            database = sqlite3.connect(':memory:')
            try:
                database.deserialize(source.read(database_name))
                state = json.loads(database.execute('SELECT payload FROM state WHERE id=1').fetchone()[0])
                state['meta']['app_version'] = '9.0'
                database.execute('UPDATE state SET payload=? WHERE id=1', (json.dumps(state),))
                database.commit()
                future_database = database.serialize()
            finally:
                database.close()
            with zipfile.ZipFile(altered, 'w') as output:
                for entry in source.infolist():
                    output.writestr(entry, future_database if entry.filename == database_name else source.read(entry))
        payload = altered.getvalue()
        with self.assertRaisesRegex(backend.ApiError, '更新版本'):
            self.store.preview_restore(BytesIO(payload), len(payload))

    def test_failed_install_rolls_back_database_and_uploads(self):
        backup = self.store.backup()
        self.changed_state()
        token = self.store.preview_restore(BytesIO(backup), len(backup))['preview']['token']
        original_replace = backend.os.replace
        calls = 0
        def fail_once(source, destination):
            nonlocal calls
            calls += 1
            if calls == 4: raise OSError('simulated install failure')
            return original_replace(source, destination)
        with patch.object(backend.os, 'replace', side_effect=fail_once):
            with self.assertRaises(backend.ApiError) as error:
                self.store.apply_restore(token, True)
        self.assertEqual(error.exception.code, 'restore_rolled_back')
        self.assertEqual(self.store.get()['meta']['scenario'], 'after-backup')
        self.assertTrue((Path(self.temp.name) / 'uploads').is_dir())
        self.assertFalse((Path(self.temp.name) / 'restore-in-progress.json').exists())

    def test_interrupted_swap_is_recovered_on_next_start(self):
        self.changed_state()
        root = Path(self.temp.name)
        self.store.close()
        rollback_name = 'alpineops-pre-restore-TEST-abc123'
        rollback = root / 'backups' / rollback_name
        rollback.mkdir(parents=True)
        os.replace(root / 'alpineops.sqlite3', rollback / 'alpineops.sqlite3')
        os.replace(root / 'uploads', rollback / 'uploads')
        (root / 'restore-in-progress.json').write_text(json.dumps({'rollback_name': rollback_name}), encoding='utf-8')
        self.store = backend.Store(root)
        self.assertEqual(self.store.get()['meta']['scenario'], 'after-backup')
        self.assertTrue((root / 'uploads').is_dir())
        self.assertFalse((root / 'restore-in-progress.json').exists())


class RestoreHttpTest(unittest.TestCase):
    def test_zip_preview_and_confirmed_apply_endpoints(self):
        scratch = Path(__file__).resolve().parents[1] / '.test-work'
        scratch.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=scratch) as data_dir:
            server = backend.create_server(data_dir=data_dir, static_dir=Path(__file__).parents[1] / 'app' / 'static')
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                url = 'http://127.0.0.1:' + str(server.server_address[1])
                backup = server.store.backup()
                state = server.store.get()
                state['meta']['scenario'] = 'after-backup'
                server.store.save(state, '测试 HTTP 恢复')
                preview_request = urllib.request.Request(url + '/api/restore/preview', data=backup,
                                                        headers={'Content-Type': 'application/zip'})
                with urllib.request.urlopen(preview_request) as response:
                    preview = json.load(response)['preview']
                apply_request = urllib.request.Request(url + '/api/restore/apply',
                                                      data=json.dumps({'token': preview['token'], 'confirmed': True}).encode(),
                                                      headers={'Content-Type': 'application/json'})
                with urllib.request.urlopen(apply_request) as response:
                    result = json.load(response)
                self.assertTrue(result['restored'])
                self.assertEqual(result['state']['meta']['scenario'], 'normal')
                with urllib.request.urlopen(url + '/api/state') as response:
                    self.assertEqual(json.load(response)['meta']['scenario'], 'normal')
            finally:
                server.shutdown(); server.server_close(); worker.join()


if __name__ == '__main__': unittest.main()
