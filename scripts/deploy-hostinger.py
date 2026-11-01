"""Deploy only Next's static export. No remote pruning or plaintext fallback."""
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
OUT = ROOT / 'out'
ORIGIN = 'https://app.hodoory.com'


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
    ftp.cwd('/public_html')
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


def verify(release):
    for attempt in range(18):
        try:
            request = urllib.request.Request(
                ORIGIN + '/hodoory-release.json?release=' + release + '&attempt=' + str(attempt),
                headers={'Cache-Control': 'no-cache'},
            )
            with urllib.request.urlopen(request, timeout=15) as response:
                if response.geturl().split('/')[2] != 'app.hodoory.com':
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
    with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=45) as ftp:
        ftp.connect(server, 21)
        ftp.host = tls_hostname(server)
        # Verify TLS certificate before sending credentials. Protect the data channel too.
        ftp.auth()
        ftp.login(user, password)
        ftp.prot_p()
        ftp.cwd('/public_html')  # Must already exist: never guess another site's directory.
        for path in files:
            rel = path.relative_to(OUT)
            ensure_dir(ftp, rel.parent)
            with path.open('rb') as content:
                upload(ftp, rel.name, content, release)
        ftp.cwd('/public_html')
        marker = json.dumps({'commit': release}).encode()
        upload(ftp, 'hodoory-release.json', io.BytesIO(marker), release)
    print('Uploaded ' + str(len(files)) + ' static files; retained existing remote files.')
    verify(release)


if __name__ == '__main__':
    try:
        main()
    except ssl.SSLCertVerificationError as error:
        sys.exit('FTPS certificate verification failed: ' + error.verify_message + '. Plaintext fallback is disabled.')
    except ftplib.error_perm as error:
        # Avoid echoing a server response that might contain credentials.
        sys.exit('FTP permission/login error ' + str(error)[:3] + '; check credentials and /public_html access.')
