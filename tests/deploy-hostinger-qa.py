"""Isolated transport-fault tests. No real credentials, sockets or uploads."""
import importlib.util
import io
from pathlib import Path
import ssl
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('deploy', Path(__file__).resolve().parents[1] / 'scripts/deploy-hostinger.py')
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)

class FakeFTP:
    def __init__(self, error=None):
        self.error, self.closed, self.renames, self.data, self.dirs = error, False, [], [], []
    def cwd(self, path):
        self.dirs.append(str(path))
    def storbinary(self, command, content):
        if self.error:
            content.read(3)
            raise self.error
        self.data.append((command, content.read()))
    def rename(self, old, new):
        self.renames.append((old, new))
    def close(self):
        self.closed = True

class TransportTests(unittest.TestCase):
    def test_partial_transfer_reconnects_rewinds_and_only_renames_complete_file(self):
        first, second = FakeFTP(TimeoutError()), FakeFTP()
        connections = iter([first, second])
        u = deploy.ReliableUploader(lambda: next(connections))
        u.send(Path('_next/static/chunk.js'), lambda: io.BytesIO(b'complete-content'), 'a' * 40)
        self.assertTrue(first.closed)
        self.assertEqual(first.renames, [])
        self.assertEqual(second.data[0][1], b'complete-content')
        self.assertEqual(second.renames[0][1], 'chunk.js')
        self.assertEqual(second.dirs[:1], ['/public_html'])
        u.close()
        self.assertTrue(second.closed)
    def test_transient_failures_are_bounded_and_never_publish_a_partial_entrypoint(self):
        sessions = []
        def connect():
            ftp = FakeFTP(EOFError())
            sessions.append(ftp)
            return ftp
        with self.assertRaisesRegex(RuntimeError, 'budget exhausted'):
            deploy.ReliableUploader(connect).send(Path('index.html'), lambda: io.BytesIO(b'html'), 'a' * 40)
        self.assertEqual(len(sessions), 3)
        self.assertTrue(all(x.closed and not x.renames for x in sessions))
    def test_global_failure_budget_does_not_restart_forever_across_files(self):
        calls = []
        def connect():
            ftp = FakeFTP(TimeoutError()) if len(calls) % 2 == 0 else FakeFTP()
            calls.append(ftp)
            return ftp
        u = deploy.ReliableUploader(connect)
        for index in range(7):
            u.send(Path(str(index) + '.js'), lambda: io.BytesIO(b'asset'), 'a' * 40)
            u.close()
        with self.assertRaisesRegex(RuntimeError, 'budget exhausted'):
            u.send(Path('eighth.js'), lambda: io.BytesIO(b'asset'), 'a' * 40)
        self.assertEqual(u.failures, 8)
        self.assertEqual(len(calls), 15)
    def test_release_marker_is_uploaded_last_and_https_verification_follows(self):
        ftp = FakeFTP()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ['app.js', 'index.html', 'sw.js', '.htaccess']:
                (root / name).write_text('fixture')
            env = {'FTP_SERVER': 'example.invalid', 'FTP_USERNAME': 'fake', 'FTP_PASSWORD': 'fake', 'GITHUB_SHA': 'a' * 40}
            with patch.object(deploy, 'OUT', root), patch.dict(deploy.os.environ, env), patch.object(deploy, 'secure_connection', return_value=ftp), patch.object(deploy, 'verify') as verify:
                deploy.main()
                verify.assert_called_once_with('a' * 40)
        self.assertEqual(ftp.renames[-1][1], 'hodoory-release.json')
        self.assertEqual(ftp.renames[-2][1], 'sw.js')
        self.assertTrue(ftp.closed)
    def test_certificate_rejection_is_never_retried(self):
        calls = []
        def connect():
            calls.append(True)
            raise ssl.SSLCertVerificationError('test rejection')
        with self.assertRaises(ssl.SSLCertVerificationError):
            deploy.ReliableUploader(connect).send(Path('index.html'), lambda: io.BytesIO(b'html'), 'a' * 40)
        self.assertEqual(len(calls), 1)
    def test_permissions_are_not_treated_as_transient_disconnects(self):
        calls, ftp = [], FakeFTP(deploy.ftplib.error_perm('530 denied'))
        def connect():
            calls.append(True)
            return ftp
        with self.assertRaises(deploy.ftplib.error_perm):
            deploy.ReliableUploader(connect).send(Path('index.html'), lambda: io.BytesIO(b'html'), 'a' * 40)
        self.assertEqual(len(calls), 1)
        self.assertEqual(ftp.renames, [])
        self.assertTrue(ftp.closed)
    def test_upload_path_cannot_escape_the_existing_site_root(self):
        def never():
            self.fail('Unsafe path opened a connection')
        u = deploy.ReliableUploader(never)
        for path in [Path('../other-site/index.html'), Path('/public_html/index.html')]:
            with self.assertRaises(ValueError):
                u.send(path, lambda: io.BytesIO(b'html'), 'a' * 40)
    def test_secure_connection_verifies_identity_before_login_and_protects_data(self):
        events = []
        class Connection:
            def connect(self, server, port): events.append('connect')
            def auth(self): events.append('certificate verified')
            def login(self, user, password): events.append('login')
            def prot_p(self): events.append('encrypted data')
            def cwd(self, root): events.append(root)
            def close(self): events.append('closed')
        ftp = Connection()
        with patch.object(deploy.ftplib, 'FTP_TLS', return_value=ftp) as factory:
            self.assertIs(deploy.secure_connection('145.79.20.136', 'fake-user', 'fake-password'), ftp)
            context = factory.call_args.kwargs['context']
            self.assertTrue(context.check_hostname)
            self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertEqual(events, ['connect', 'certificate verified', 'login', 'encrypted data', '/public_html'])
        self.assertEqual(ftp.host, 'hstgr.io')

if __name__ == '__main__':
    unittest.main()
