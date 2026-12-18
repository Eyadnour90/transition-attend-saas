"""Private CPU inference. No remote model downloads or image persistence."""
from pathlib import Path
import io, sys, math
import dlib
import numpy as np
from PIL import Image,ImageOps
from functools import lru_cache

@lru_cache(maxsize=1)
def models():
    root=next(Path(x)/"face_recognition_models/models" for x in sys.path if (Path(x)/"face_recognition_models/models").is_dir())
    return (dlib.get_frontal_face_detector(),dlib.shape_predictor(str(root/"shape_predictor_5_face_landmarks.dat")),
            dlib.face_recognition_model_v1(str(root/"dlib_face_recognition_resnet_model_v1.dat")))

def infer(raw):
    if not 0 < len(raw) <= 2_000_000: raise ValueError("size")
    with Image.open(io.BytesIO(raw), formats=["JPEG","PNG","WEBP"]) as im:
        if im.width*im.height>6000000: raise ValueError("pixels")
        im=ImageOps.exif_transpose(im).convert("RGB")
        im.thumbnail((720,720))
        pixels=np.array(im)
    detector,predict,recognize=models()
    faces=detector(pixels,0)
    if len(faces)!=1 or faces[0].width()<75: raise ValueError("one clear face required")
    shape=predict(pixels,faces[0])
    pts=np.array([(p.x,p.y) for p in shape.parts()],dtype=float)
    right,left=pts[:2].mean(axis=0),pts[2:4].mean(axis=0)
    eye=right-left
    if np.linalg.norm(eye)<28: raise ValueError("too small")
    offset=float(np.dot(pts[4]-(right+left)/2,eye)/np.dot(eye,eye))
    return np.array(recognize.compute_face_descriptor(pixels,shape,0)),offset

def verify(reference,frames,order,threshold):
    if not 0<threshold<=0.6 or len(frames)!=4 or sorted(order)!=[-1,0,0,1]:return False
    offsets=[]
    for raw in frames:
        vector,yaw=infer(raw)
        if not np.linalg.norm(reference-vector)<threshold:return False
        offsets.append(yaw)
    if abs(offsets[0])>.16 or abs(offsets[-1])>.16:return False
    return all((offsets[i]-offsets[0])*order[i]>.14 for i in (1,2))
