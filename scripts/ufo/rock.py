"""Draws the tumbling asteroid that strikes captured pieces: themes/effects/rock.webp.

    pip install numpy pillow
    python3 scripts/ufo/rock.py

48 views of it, 160px each, 8 to a row (ROCK, at the top of js/ufo.js).
"""
import os
os.environ['OPENBLAS_NUM_THREADS'] = '1'
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'themes' / 'effects' / 'rock.webp'
rng=np.random.default_rng(11)
W,H=1024,512
lon=(np.arange(W)+.5)/W*2*np.pi; lat=((np.arange(H)+.5)/H-.5)*np.pi
D=np.stack([np.cos(lat)[:,None]*np.cos(lon),np.cos(lat)[:,None]*np.sin(lon),np.repeat(np.sin(lat)[:,None],W,1)],-1).astype('f4')
def uv(n):
    v=rng.normal(size=(n,3)); return (v/np.linalg.norm(v,axis=1,keepdims=True)).astype('f4')
r=np.ones((H,W),'f4'); alb=np.zeros((H,W),'f4')
for f,a in ((1.7,.13),(3.4,.06),(7,.03),(15,.014),(32,.007)):
    for k in uv(7):
        w=np.sin((D@(k*f))+rng.uniform(0,6.28)); r+=a*w/2.2; alb+=a*w
for c in uv(34):                       # craters: a bowl with a raised lip
    R=rng.choice([.12,.17,.24,.36],p=[.4,.3,.2,.1]); x=np.arccos(np.clip(D@c,-1,1))/R
    r+=R*.30*(np.where(x<1,x**2-1,0)*.75+np.exp(-((x-1.05)/.22)**2)*.28)
r/=np.sqrt((r**2).mean())
N=48; S=320; P=160; sheet=Image.new('RGBA',(8*P,6*P))
ext=1.32; g=(np.arange(S)+.5)/S*2*ext-ext; X,Y=np.meshgrid(g.astype('f4'),g.astype('f4'))
def samp(m,d):
    i=(np.arcsin(np.clip(d[...,2],-1,1))/np.pi+.5)*H-.5; j=(np.arctan2(d[...,1],d[...,0])/(2*np.pi)%1)*W-.5
    i0=np.floor(i).astype(int); j0=np.floor(j).astype(int); a=(i-i0); b=(j-j0)
    q=lambda y,x:m[np.clip(y,0,H-1),x%W]
    return (q(i0,j0)*(1-b)+q(i0,j0+1)*b)*(1-a)+(q(i0+1,j0)*(1-b)+q(i0+1,j0+1)*b)*a
def rot(a):
    ax=np.array([.5,.8,.33]); ax/=np.linalg.norm(ax); K=np.array([[0,-ax[2],ax[1]],[ax[2],0,-ax[0]],[-ax[1],ax[0],0]])
    return (np.eye(3)+np.sin(a)*K+(1-np.cos(a))*K@K).astype('f4')
L=np.array([-.55,-.62,.56]); L/=np.linalg.norm(L); F=np.array([.75,.35,-.15]); F/=np.linalg.norm(F)
def view(n):
    M=rot(2*np.pi*n/N)
    Z=np.full((S,S),-9.); z=np.sqrt(np.maximum(1.31**2-X**2-Y**2,0)).astype('f4'); on=np.zeros((S,S),bool)
    for _ in range(34):
        p=np.stack([X,Y,z],-1); l=np.linalg.norm(p,axis=-1); d=(p/np.maximum(l,1e-6)[...,None])@M
        gap=l-samp(r,d); hit=(gap<.008)&~on; Z[hit]=z[hit]; on|=hit
        z=np.where(on,z,z-np.clip(gap*.7,.004,.2))
    on&=z>-.6
    zz=np.where(on,z,np.nan); h=g[1]-g[0]
    gx=np.nan_to_num(np.gradient(zz,axis=1)/h); gy=np.nan_to_num(np.gradient(zz,axis=0)/h)
    nn=np.stack([-gx,-gy,np.ones_like(gx)],-1); nn/=np.linalg.norm(nn,axis=-1,keepdims=True)
    p=np.stack([X,Y,z],-1); d=(p/np.linalg.norm(p,axis=-1)[...,None])@M
    cav=np.clip((samp(r,d)-1)*2.2+.75,.35,1.15); al=np.clip(1+samp(alb,d)*.7,.7,1.3)
    k=np.clip(nn@L,0,1); f=np.clip(nn@F,0,1)
    base=np.array([.33,.29,.265])
    c=base*(al*cav)[...,None]*(k[...,None]*np.array([1.25,1.2,1.15])+f[...,None]*np.array([.12,.17,.3])+.13)
    c=np.clip(c,0,1)**(1/1.9)
    a=on.astype(float); out=np.dstack([c*a[...,None],a]).reshape(P,2,P,2,4).mean((1,3))
    out[...,:3]/=np.maximum(out[...,3:],1e-4)
    return (np.clip(out,0,1)*255).astype('u1')
if __name__ == '__main__':
    with Pool() as pool:
        for n, o in enumerate(pool.imap(view, range(N))):
            sheet.paste(Image.fromarray(o, 'RGBA'), ((n % 8) * P, n // 8 * P))
    sheet.save(OUT, quality=86, method=6)
    print('wrote', OUT)
