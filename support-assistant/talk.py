#!/usr/bin/env python3
"""Hodoory support assistant client. One session = one conversation (see README.md)."""
import json, os, sys, time, urllib.request, urllib.error

API = os.environ.get('HODOORY_SUPPORT_API', 'https://pemnpcomfhlbflxkaiur.supabase.co/functions/v1/support-bridge')
RAW = 'https://raw.githubusercontent.com/Eyadnour90/transition-attend-saas/main/support-assistant/'
KEEP = os.path.expanduser('~/.hodoory-support.json')
WAIT = int(os.environ.get('HODOORY_SUPPORT_WAIT', '540'))


def call(do, **body):
    s = json.load(open(KEEP))
    data = json.dumps({**s, 'do': do, **body}).encode()
    for n in range(4):
        try:
            req = urllib.request.Request(API, data, {'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=80) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            text = e.read().decode('utf-8', 'replace')
            if e.code == 400:
                sys.exit('مااتنفّذش: ' + text)
            err = f'HTTP {e.code}'
        except Exception as e:  # network
            err = str(e)
        time.sleep(2 + 2 * n)
    sys.exit('مفيش اتصال بالسيرفر: ' + err)


def text(arg):
    return sys.stdin.read() if arg == '-' else arg


def out(r):
    if r.get('state') == 'closed':
        print('المحادثة اتقفلت. وقف.')
    elif r.get('state') == 'human':
        print('حد من الفريق بيرد بنفسه. وقف.')
    else:
        for f in r.get('fixes') or []:
            print(f"== نتيجة بلاغ العطل ({f['result']}): {f['answer']}\nبلّغ العميل بالنتيجة دلوقتي.")
        for m in r.get('messages') or []:
            if isinstance(m, dict):
                print(f"[{ {'customer': 'العميل', 'you': 'إنت', 'team': 'الفريق'}[m['from']] }] {m['body']}")
            else:
                print('[العميل] ' + m)
    sys.stdout.flush()


def wait():
    end = time.time() + WAIT
    while time.time() < end:
        r = call('wait')
        if r.get('state') != 'idle':
            return out(r)
    call('end')
    print('مفيش رسايل جديدة، المحادثة اتقفلت. وقف.')


def guide(name):
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), name)
    if os.path.exists(here):
        return open(here, encoding='utf-8').read()
    with urllib.request.urlopen(RAW + name, timeout=20) as r:
        return r.read().decode()


def main(a):
    do = a[0] if a else ''
    if do == 'start':
        with open(os.open(KEEP, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600), 'w') as f:
            json.dump({'request': a[1], 'token': a[2]}, f)
        r = call('start')
        if r.get('state') == 'fix':
            print(json.dumps(r, ensure_ascii=False, indent=1))
        elif r.get('state') == 'start':
            print(guide('rules.md') + '\n' + guide('knowledge.md'))
            print(f"\n==== المحادثة ====\nنوع العميل: {r['who']} · الاسم: {r['name']} · لغة الواجهة: {r.get('lang') or 'ar'} · {r.get('subject') or r.get('page') or ''}")
            out(r)
        else:
            out(r)
    elif do == 'say':
        r = call('say', body=text(a[1]))
        if r.get('state') != 'ok':
            return out(r)
        print('اتبعت. مستني رد العميل…', flush=True)
        if '--more' not in a:
            wait()
    elif do == 'wait':
        wait()
    elif do == 'facts':
        print(json.dumps(call('facts', employee=a[1] if len(a) > 1 else ''), ensure_ascii=False, indent=1))
    elif do == 'fix':
        print(json.dumps(call('fix', area=a[1], summary=text(a[2]))))
    elif do == 'escalate':
        print(json.dumps(call('escalate', reason=text(a[1]))))
    elif do == 'end':
        out(call('end', resolved='--resolved' in a))
    elif do == 'ping':
        print(json.dumps(call('ping')))
    elif do == 'done':
        print(json.dumps(call('done', result=a[1], answer=a[2], ownerNote=a[3] if len(a) > 3 else None)))
    else:
        sys.exit('start REQUEST TOKEN | say TEXT [--more] | wait | facts [EMPLOYEE] | fix AREA SUMMARY | escalate REASON | end [--resolved] | ping | done fixed|no_bug|owner ANSWER [OWNER_NOTE]')


main(sys.argv[1:])
