from vision import infer, verify
import sys,io
import numpy as np
from PIL import Image
photo=open(sys.argv[1],"rb").read()
crop=io.BytesIO(); Image.open(io.BytesIO(photo)).crop((90,0,350,260)).save(crop,format="PNG");photo=crop.getvalue()
ref,yaw=infer(photo)
buffer=io.BytesIO()
Image.open(io.BytesIO(photo)).save(buffer,format="JPEG",quality=80)
other,_=infer(buffer.getvalue())
assert np.linalg.norm(ref-other)<.48
assert not verify(ref,[photo]*4,[0,1,-1,0],.48)
assert not verify(ref,[photo]*4,[0,-1,1,0],.48)
print("Same face after JPEG conversion; repeated photo rejected in both directions")
