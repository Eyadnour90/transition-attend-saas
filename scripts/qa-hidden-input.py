"""Read disposable QA credentials through hidden stdin; never echo or persist them."""
import json,subprocess,sys,termios
if len(sys.argv)!=3 or sys.argv[1] not in {'onboard','exercise','storage','refresh','expired-media','expiry','realtime','logout','revocation','clock'}:
    raise SystemExit('QA_PHASE_REQUIRED')
if sys.stdin.isatty():
    attr=termios.tcgetattr(sys.stdin)
    attr[3]&=~(termios.ECHO|termios.ICANON)
    termios.tcsetattr(sys.stdin,termios.TCSANOW,attr)
print('READY',flush=True)
raw=sys.stdin.readline(200000)
try:
    cfg=json.loads(raw)
except Exception:
    raise SystemExit('QA_CONFIG_PARSE_FAILED')
result=subprocess.run(['node','scripts/qa-authenticated-hosted.mjs',sys.argv[1],sys.argv[2]],input=raw,text=True,capture_output=True)
for output in (result.stdout,result.stderr):
    safe=output.replace(cfg.get('password','never-empty'),'[REDACTED]')
    if safe:print(safe,end='',flush=True)
sys.exit(result.returncode)
