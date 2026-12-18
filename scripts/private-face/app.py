"""Single private worker. No public model APIs or persistent image files."""
import os, secrets, time, threading
from uuid import UUID
from urllib.parse import quote
from fastapi import FastAPI, Header, Form, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from cryptography.fernet import Fernet,InvalidToken
import httpx
from vision import infer,verify,np

url=os.environ['SUPABASE_URL'].rstrip('/')
service=os.environ['SUPABASE_SERVICE_ROLE_KEY']
public=os.environ['SUPABASE_ANON_KEY']
cipher=Fernet(os.environ['FACE_KEY'].encode())
origin=os.environ['APP_ORIGIN']
if not url.startswith('https://') or not origin.startswith('https://'):raise RuntimeError('TLS required')
app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
app.add_middleware(CORSMiddleware,allow_origins=[origin],allow_methods=['POST'],allow_headers=['Authorization','Content-Type'])
pending={}
lock=threading.Lock()
inference=threading.BoundedSemaphore(1)

def headers(key,auth):return {'apikey':key,'Authorization':auth}
def rpc(name,body,auth=None):
    r=httpx.post(url+'/rest/v1/rpc/'+name,json=body,headers=headers(public,auth) if auth else headers(service,'Bearer '+service),timeout=10,trust_env=False)
    if not r.is_success:raise HTTPException(403,'Denied')
    return r.json()

@app.post('/face/{op}')
def face(op:str,t:UUID=Form(),e:UUID=Form(),authorization:str=Header(),frames:list[bytes]=File(default=[]),m:UUID|None=Form(None),nonce:str=Form('')):
    if not authorization.startswith('Bearer ') or op not in ('issue','verify','enroll','remove'):raise HTTPException(403)
    ids=dict(t=str(t),e=str(e))
    ctx=rpc('face_context',dict(**ids,manage=op in ('enroll','remove')),authorization)
    args=dict(**ids,u=ctx['user'],s=ctx['session'])
    if op=='remove':return rpc('private_face_worker',dict(**args,op=op))
    if op=='issue':
        if not ctx['enabled']:raise HTTPException(403)
        with lock:
            now=time.monotonic()
            for k in list(pending):
                if pending[k][1]<=now or pending[k][0]==args:pending.pop(k)
            if len(pending)>=500:raise HTTPException(429)
            nonce=secrets.token_urlsafe(24)
            direction=secrets.choice([-1,1])
            order=[0,direction,-direction,0]
            pending[nonce]=(args,now+75,order)
        return dict(nonce=nonce,order=order)
    if not inference.acquire(False):raise HTTPException(429)
    try:
        prefix=(str(t)+':'+str(e)+':').encode()
        if op=='enroll':
            if len(frames)!=1:raise ValueError()
            vector,offset=infer(frames[0])
            if abs(offset)>.16:raise ValueError()
            encrypted=cipher.encrypt(prefix+vector.astype('<f8').tobytes()).decode()
            return rpc('private_face_worker',dict(**args,op=op,enc=encrypted))
        with lock: challenge=pending.pop(nonce,None)
        if not challenge or challenge[0]!=args or challenge[1]<=time.monotonic() or len(frames)!=3 or not m:raise ValueError()
        args['m']=str(m)
        item=rpc('private_face_worker',dict(**args,op='read'))
        data=cipher.decrypt(item['encrypted'])
        if not data.startswith(prefix):raise ValueError()
        vector=np.frombuffer(data[len(prefix):],dtype='<f8')
        path=item['path']
        if not path.startswith(str(t)+'/'+ctx['user']+'/') or '..' in path:raise ValueError()
        r=httpx.get(url+'/storage/v1/object/authenticated/attend-attendance/'+quote(path,safe='/'),headers=headers(service,'Bearer '+service),trust_env=False,timeout=10)
        if not r.is_success or not verify(vector,frames+[r.content],challenge[2],.48) or time.monotonic()>=challenge[1]:raise ValueError()
        return rpc('private_face_worker',dict(**args,op='pass',v=item['version']))
    except (ValueError,OSError,InvalidToken,RuntimeError):raise HTTPException(422,'Verification failed') from None
    finally:inference.release()
