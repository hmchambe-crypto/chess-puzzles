"""Draws the flying saucer that comes for captured pieces: themes/effects/ufo.webp.

    pip install numpy pillow
    python3 scripts/ufo/bake.py

It is seen from a little above, like the 3D board. Its lights and beam are drawn live by js/ufo.js,
which also needs to know the picture's size and where the saucer's middle is (UFO, at its top).
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'themes' / 'effects' / 'ufo.webp'
W,H,SS=520,300,2; w,h=W*SS,H*SS
sc=1.12/(w/2); X,Y=np.meshgrid((np.arange(w)+.5-w/2)*sc,(h*.55-np.arange(h)-.5)*sc)
a=np.radians(24); f=np.array([0,-np.sin(a),-np.cos(a)]); up=np.array([0,np.cos(a),-np.sin(a)]); rt=np.array([1.,0,0])
O=X[...,None]*rt+Y[...,None]*up-f*2.5
def body(p):
    r=np.hypot(p[...,0],p[...,2]); y=p[...,1]
    lens=np.maximum(np.hypot(r,y+1.62)-1.88,np.hypot(r,y-1.95)-2.17)
    rim=np.hypot(r-.94,y)-.055
    pod=np.maximum(np.hypot(r,(y+.12)*1.0)-.36,y+.14)
    collar=np.hypot(r-.43,y-.20)-.045
    return np.minimum(np.minimum(lens,rim),np.minimum(pod,collar))
def dome(p): return np.maximum(np.sqrt(p[...,0]**2+((p[...,1]-.16)*1.02)**2+p[...,2]**2)-.43,.16-p[...,1])
def march(sdf):
    t=np.zeros((h,w)); 
    for _ in range(70): t+=sdf(O+f*t[...,None])*.85
    p=O+f*t[...,None]; on=(np.abs(sdf(p))<.01)&(t<5)
    e=.002; n=np.stack([sdf(p+np.eye(3)[i]*e)-sdf(p-np.eye(3)[i]*e) for i in range(3)],-1); n/=np.linalg.norm(n,axis=-1,keepdims=True)+1e-9
    return p,n,on,t
def env(r):
    y=r[...,1:2]; sky=np.array([.10,.16,.30])*(1-y)+np.array([.36,.46,.66])*np.clip(y,0,1)
    hor=np.exp(-(y/.13)**2)*np.array([.85,.92,1.05]); below=np.clip(-y,0,1)*np.array([.12,.42,.36])
    L=np.array([-.6,.7,.45]); L=L/np.linalg.norm(L); s=np.clip((r@L),0,1)[...,None]
    return np.where(y>0,sky,np.array([.05,.07,.13]))+hor*.5+below+s**6*.7+s**60*2.2
def refl(n): return f-2*(n@f)[...,None]*n
L=np.array([-.6,.7,.45]); L/=np.linalg.norm(L)
p,n,on,t=march(body); ang=np.arctan2(p[...,2],p[...,0]); r=np.hypot(p[...,0],p[...,2])
seam=1-.45*np.exp(-((((ang/(2*np.pi)*20)%1)-.5)/.03)**2)*(r>.5)*(r<.88)
seam*=1-.4*np.exp(-((r-.68)/.008)**2)
c=env(refl(n))*np.array([.80,.84,.92])*.72+np.clip(n@L,0,1)[...,None]*np.array([.30,.32,.36])
c*=seam[...,None]; pod=(p[...,1]<-.14)&(r<.37); c[pod]=np.array([.65,1.0,.88])*1.0
out=np.zeros((h,w,4)); out[on,:3]=c[on]; out[on,3]=1
p2,n2,on2,t2=march(dome); g=on2&(~on|(t2<t))
fr=(1-np.abs(n2@f))[...,None]**2.4; glass=env(refl(n2))*(.22+.9*fr)+np.array([.10,.42,.38])*.55*(1.1-(p2[...,1:2]-.16))
# a little pilot: a round head with two dark eyes
def ell(cx,cy,rx,ry): return ((X-cx)/rx)**2+((Y-cy)/ry)**2<1
base=np.array([.05,.13,.17])*np.ones((h,w,3)); base[ell(0,.27,.17,.10)]=[.20,.42,.36]; base[ell(0,.42,.145,.135)]=[.50,.86,.70]; base[ell(-.045,.45,.09,.07)]=[.60,.95,.80]
for s in(-1,1): base[ell(s*.062,.405,.044,.058)]=[.02,.03,.05]; base[ell(s*.062-.014,.427,.012,.014)]=[.9,1,1]
out[g,:3]=(base*.95+glass*.62)[g]; out[g,3]=1
out[...,:3]=np.clip(out[...,:3],0,1)**(1/1.7)
al=out[...,3:]; o=np.dstack([out[...,:3]*al,al]).reshape(H,SS,W,SS,4).mean((1,3)); o[...,:3]/=np.maximum(o[...,3:],1e-4)
Image.fromarray((np.clip(o,0,1)*255).astype('u1'),'RGBA').save(OUT,quality=90)
print('wrote', OUT)
