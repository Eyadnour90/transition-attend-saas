"""Deploy a static export over FTPS. No remote pruning or plaintext fallback.

Defaults deploy the app (out/ -> app.hodoory.com). The marketing site sets HD_OUT, HD_ORIGIN,
HD_REMOTE_ROOT and HD_MARKER (website/dist -> hodoory.com)."""
import ftplib
import io
import ipaddress
import json
import os
from pathlib import Path
import re
import ssl
import socket
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
OUT = (ROOT / os.environ['HD_OUT']).resolve() if os.environ.get('HD_OUT') else ROOT / 'out'
ORIGIN = os.environ.get('HD_ORIGIN') or 'https://app.hodoory.com'
REMOTE_ROOT = os.environ.get('HD_REMOTE_ROOT') or '/public_html'
MARKER = os.environ.get('HD_MARKER') or 'hodoory-release.json'
if not re.fullmatch(r'https://[a-z0-9.-]+', ORIGIN) or not re.fullmatch(r'/[A-Za-z0-9_./-]*', REMOTE_ROOT) or '..' in REMOTE_ROOT or not re.fullmatch(r'[a-z0-9-]+\.json', MARKER):
    raise SystemExit('Invalid deploy target configuration')


def tls_hostname(server):
    # Hostinger's shared FTP certificate, inspected on this exact hPanel IP,
    # explicitly lists hstgr.io. Keep the IP as the connection target and verify
    # that provider identity against the system CA store (including expiry).
    if server == '145.79.20.136':
        return 'hstgr.io'
    try:
        address = ipaddress.ip_address(server)
    except ValueError:
        return server
    # The socket still connects to the configured IP. Use the provider's reverse
    # hostname for certificate verification only if forward DNS confirms that IP.
    try:
        hostname = socket.gethostbyaddr(server)[0].rstrip('.').lower()
        if not hostname.endswith(('.hstgr.io', '.hostinger.com')):
            return server
        addresses = {ipaddress.ip_address(row[4][0]) for row in socket.getaddrinfo(hostname, 21)}
        if address in addresses:
            print('Certificate hostname: ' + hostname)
            return hostname
    except OSError:
        pass
    return server


def export_files():
    files = sorted(p for p in OUT.rglob('*') if p.is_file())
    if not (OUT / 'index.html').is_file() or not (OUT / '.htaccess').is_file():
        raise ValueError('Missing static export or .htaccess')
    for path in files:
        rel = path.relative_to(OUT)
        if path.is_symlink() or any(c in str(rel) for c in '\r\n'):
            raise ValueError('Unsafe export path')
        if any(part.startswith('.') and part != '.htaccess' for part in rel.parts):
            raise ValueError('Unexpected hidden file in static export')
        if path.suffix.lower() in {'.sql', '.zip', '.py', '.ts', '.tsx'}:
            raise ValueError('Source/archive in static export')
    # Keep previously published hashed chunks for clients already using an old page.
    # Upload assets before page entry points and the worker; never delete remote files.
    return sorted(files, key=lambda p: (2 if p.name == 'sw.js' else 1 if p.suffix == '.html' else 0, str(p)))


def ensure_dir(ftp, relative):
    ftp.cwd(REMOTE_ROOT)
    for part in relative.parts:
        try:
            ftp.cwd(part)
        except ftplib.error_perm as error:
            if not str(error).startswith('550'):
                raise
            ftp.mkd(part)
            ftp.cwd(part)


def upload(ftp, name, content, release):
    temp = '.hodoory-' + release[:12] + '-' + name
    ftp.storbinary('STOR ' + temp, content)
    # A complete file replaces the old file only after its transfer has succeeded.
    ftp.rename(temp, name)



class ReliableUploader:
    """Reconnect only on transient transport failures; never relax TLS or permissions."""
    def __init__(self, connect):
        self.connect = connect
        self.ftp = None
        self.failures = 0

    def close(self):
        if self.ftp is not None:
            try:
                self.ftp.close()
            except OSError:
                pass
            self.ftp = None

    def send(self, relative, content_factory, release):
        if relative.is_absolute() or '..' in relative.parts or not relative.name:
            raise ValueError('Unsafe relative upload path')
        for attempt in range(3):
            try:
                if self.ftp is None:
                    self.ftp = self.connect()
                ensure_dir(self.ftp, relative.parent)
                # Reopen from byte zero after each failed transfer. Rename only follows
                # a complete STOR, so partially transferred files never become entrypoints.
                with content_factory() as content:
                    upload(self.ftp, relative.name, content, release)
                return
            except ssl.SSLCertVerificationError:
                self.close()
                raise
            except (OSError, EOFError, ftplib.error_temp) as error:
                self.close()
                self.failures += 1
                if attempt == 2 or self.failures >= 8:
                    raise RuntimeError('FTPS transient retry budget exhausted at ' + str(relative)) from None
                print('Reconnecting for ' + str(relative) + ' after ' + type(error).__name__, flush=True)
            except BaseException:
                self.close()
                raise


def secure_connection(server, user, password):
    ftp = ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=45)
    try:
        ftp.connect(server, 21)
        ftp.host = tls_hostname(server)
        # Identity is verified before any credential is sent; data stays encrypted.
        ftp.auth()
        ftp.login(user, password)
        ftp.prot_p()
        ftp.cwd(REMOTE_ROOT)
        return ftp
    except BaseException:
        ftp.close()
        raise


def verify(release):
    for attempt in range(18):
        try:
            request = urllib.request.Request(
                ORIGIN + '/' + MARKER + '?release=' + release + '&attempt=' + str(attempt),
                headers={'Cache-Control': 'no-cache'},
            )
            with urllib.request.urlopen(request, timeout=15) as response:
                if response.geturl().split('/')[2] != ORIGIN.split('/')[2]:
                    raise ValueError('Unexpected release verification redirect')
                if json.load(response).get('commit') == release:
                    print('Verified release at ' + ORIGIN)
                    return
        except (OSError, ValueError):
            pass
        time.sleep(10)
    raise RuntimeError('Files uploaded, but public HTTPS release verification failed')


def main():
    files = export_files()
    server, user, password = (os.environ.get(key, '') for key in ('FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD'))
    release = os.environ.get('GITHUB_SHA', '')
    if not all((server, user, password)) or not re.fullmatch(r'[0-9a-f]{40}', release):
        raise ValueError('Missing FTP secrets or valid release SHA')
    if any(c in server + user + password for c in '\r\n') or '://' in server or '/' in server:
        raise ValueError('Invalid FTP configuration')
    uploader = ReliableUploader(lambda: secure_connection(server, user, password))
    try:
        for index, path in enumerate(files, 1):
            rel = path.relative_to(OUT)
            uploader.send(rel, lambda path=path: path.open('rb'), release)
            if index % 25 == 0 or index == len(files):
                print('Transferred ' + str(index) + '/' + str(len(files)) + ' static files', flush=True)
        marker = json.dumps({'commit': release}).encode()
        uploader.send(Path(MARKER), lambda: io.BytesIO(marker), release)
    finally:
        uploader.close()
    print('Uploaded ' + str(len(files)) + ' static files; retained existing remote files.')
    verify(release)


if __name__ == '__main__':
    try:
        main()
    except ssl.SSLCertVerificationError as error:
        sys.exit('FTPS certificate verification failed: ' + error.verify_message + '. Plaintext fallback is disabled.')
    except ftplib.error_perm as error:
        # Avoid echoing a server response that might contain credentials.
        sys.exit('FTP permission/login error ' + str(error)[:3] + '; check credentials and ' + REMOTE_ROOT + ' access.')

