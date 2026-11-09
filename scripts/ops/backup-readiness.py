"""Inspect prerequisites and prepare a private backup directory. Never exports data or prints secrets."""
import importlib.util
import json
import os
from pathlib import Path
import urllib.request

root = Path(__file__).resolve().parents[2]
names = ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_URL', 'SUPABASE_DB_PASSWORD', 'SUPABASE_SERVICE_ROLE_KEY', 'BACKUP_ENCRYPTION_KEY', 'FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD']
report = {'secretPresence': {name: bool(os.environ.get(name)) for name in names}, 'exportsData': False, 'writesRemoteFiles': False}
if all(os.environ.get(n) for n in ['FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD']):
    spec = importlib.util.spec_from_file_location('hosting_transport', root / 'scripts/deploy-hostinger.py')
    transport = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(transport)
    ftp = None
    try:
        ftp = transport.secure_connection(*(os.environ[n] for n in ['FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD']))
        ftp.cwd('/')
        names_at_root = [Path(name.rstrip('/')).name for name in ftp.nlst()]
        report['hosting'] = {'verifiedTls': True, 'rootContainsPublicHtml': 'public_html' in names_at_root, 'existingPrivateBackupDirectory': 'hodoory-private-backups' in names_at_root}
        if 'public_html' in names_at_root:
            if 'hodoory-private-backups' not in names_at_root:
                ftp.mkd('/hodoory-private-backups')
                report['createdPrivateDirectory'] = True
            ftp.sendcmd('SITE CHMOD 700 /hodoory-private-backups')
            ftp.cwd('/hodoory-private-backups')
            report['hosting']['privateBackupDirectoryPrepared'] = True
            report['hosting']['privateDirectoryPermissions'] = '700'

    except Exception as e:
        report['hosting'] = {'ready': False, 'errorType': type(e).__name__}
    finally:
        if ftp is not None:
            ftp.close()
if os.environ.get('SUPABASE_ACCESS_TOKEN'):
    try:
        request = urllib.request.Request('https://api.supabase.com/v1/projects/pemnpcomfhlbflxkaiur/config/auth', headers={'Authorization': 'Bearer ' + os.environ['SUPABASE_ACCESS_TOKEN']})
        with urllib.request.urlopen(request, timeout=20) as response:
            cfg = json.load(response)
        allowed = ['smtp_host', 'smtp_port', 'smtp_sender_name', 'smtp_admin_email', 'mailer_autoconfirm', 'password_min_length', 'password_hibp_enabled', 'rate_limit_email_sent', 'uri_allow_list']
        report['authSettings'] = {k: cfg.get(k) for k in allowed}
    except Exception as e:
        report['authSettings'] = {'errorType': type(e).__name__}
report['missingForProductionBackup'] = [n for n in ['SUPABASE_DB_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'BACKUP_ENCRYPTION_KEY'] if not os.environ.get(n)]
print(json.dumps(report, sort_keys=True))
