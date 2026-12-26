"""Draws the flying saucer and its pilot: themes/effects/ufo.webp.

    pip install numpy pillow
    python3 scripts/ufo/bake.py

It is seen from a little above, like the 3D board. Its lights and beam are drawn live by js/ufo.js,
which also needs to know the picture's size and where the saucer's middle is (UFO, at its top).
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'themes' / 'effects' / 'ufo.webp'
W, H, SS = 640, 400, 2        # size of the picture, and how many samples across each pixel
SPAN, MID = 1.12, 0.6         # half the picture's width in saucer radiuses, and how far down its middle is
w, h = W * SS, H * SS
sc = SPAN / (w / 2)
X, Y = np.meshgrid((np.arange(w) + .5 - w / 2) * sc, (h * MID - np.arange(h) - .5) * sc)
a = np.radians(24)
f = np.array([0, -np.sin(a), -np.cos(a)])      # the way we look
up, rt = np.array([0, np.cos(a), -np.sin(a)]), np.array([1., 0, 0])
O = X[..., None] * rt + Y[..., None] * up - f * 2.5
L = np.array([-.6, .7, .45])
L /= np.linalg.norm(L)                         # the sun
DOME = .5                                      # the glass dome's radius


def smooth(a, b, k):
    """The nearer of two shapes, melted together over a distance k."""
    t = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b * (1 - t) + a * t - k * t * (1 - t)


def blob(p, c, r, turn=0.):
    """A stretched ball at c with radiuses r, turned around the line of sight."""
    q = p - np.array(c)
    if turn:
        co, si = np.cos(turn), np.sin(turn)
        q = np.stack([q[..., 0] * co + q[..., 1] * si, -q[..., 0] * si + q[..., 1] * co, q[..., 2]], -1)
    return (np.linalg.norm(q / np.array(r), axis=-1) - 1) * min(r)


def body(p):
    r, y = np.hypot(p[..., 0], p[..., 2]), p[..., 1]
    lens = np.maximum(np.hypot(r, y + 1.62) - 1.88, np.hypot(r, y - 1.95) - 2.17)
    rim = np.hypot(r - .94, y) - .055
    pod = np.maximum(np.hypot(r, y + .12) - .36, y + .14)
    collar = np.hypot(r - DOME, y - .19) - .045
    return np.minimum(np.minimum(lens, rim), np.minimum(pod, collar))


def dome(p):
    return np.maximum(np.sqrt(p[..., 0] ** 2 + ((p[..., 1] - .16) * 1.02) ** 2 + p[..., 2] ** 2) - DOME, .16 - p[..., 1])


def eyes(p):
    """Two big, slanted, almond eyes that wrap around the face."""
    return np.minimum(blob(p, (-.068, .408, .132), (.078, .046, .04), -.48), blob(p, (.068, .408, .132), (.078, .046, .04), .48))


def skin(p):
    """A grey: a wide skull that narrows to a small chin, a thin neck and narrow shoulders."""
    skull = blob(p, (0, .45, 0), (.168, .15, .17))
    face = blob(p, (0, .345, .04), (.088, .115, .1))
    head = smooth(skull, face, .08)
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    neck = np.maximum(np.hypot(x, z) - .034, np.abs(y - .22) - .07)
    chest = blob(p, (0, .09, -.01), (.25, .1, .12))
    return smooth(smooth(head, neck, .03), chest, .05)


def pilot(p):
    return np.minimum(skin(p), eyes(p))


def march(sdf, far=5, steps=70):
    t = np.zeros((h, w))
    for _ in range(steps):
        t += sdf(O + f * t[..., None]) * .85
    p = O + f * t[..., None]
    on = (np.abs(sdf(p)) < .01) & (t < far)
    e = .002
    n = np.stack([sdf(p + np.eye(3)[i] * e) - sdf(p - np.eye(3)[i] * e) for i in range(3)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    return p, n, on, t


def env(r):
    """What a mirror would show: the night sky, a bright horizon, the beam's green below, and the sun."""
    y = r[..., 1:2]
    sky = np.array([.10, .16, .30]) * (1 - y) + np.array([.36, .46, .66]) * np.clip(y, 0, 1)
    hor = np.exp(-(y / .13) ** 2) * np.array([.85, .92, 1.05])
    below = np.clip(-y, 0, 1) * np.array([.12, .42, .36])
    s = np.clip(r @ L, 0, 1)[..., None]
    return np.where(y > 0, sky, np.array([.05, .07, .13])) + hor * .5 + below + s ** 6 * .7 + s ** 60 * 2.2


def refl(n):
    return f - 2 * (n @ f)[..., None] * n


# The metal body.
p, n, on, t = march(body)
ang, r = np.arctan2(p[..., 2], p[..., 0]), np.hypot(p[..., 0], p[..., 2])
seam = 1 - .45 * np.exp(-((((ang / (2 * np.pi) * 20) % 1) - .5) / .03) ** 2) * (r > .56) * (r < .88)
seam *= 1 - .4 * np.exp(-((r - .7) / .008) ** 2)
c = env(refl(n)) * np.array([.80, .84, .92]) * .72 + np.clip(n @ L, 0, 1)[..., None] * np.array([.30, .32, .36])
c *= seam[..., None]
c[(p[..., 1] < -.14) & (r < .37)] = np.array([.65, 1.0, .88])   # the beam's lamp, underneath
out = np.zeros((h, w, 4))
out[on, :3] = c[on]
out[on, 3] = 1

# Inside the dome: the cabin, lit from its floor, and the pilot.
p2, n2, on2, t2 = march(dome)
glass = on2 & (~on | (t2 < t))
depth = np.clip((p2[..., 1:2] - .16) / DOME, 0, 1)
cabin = np.array([.03, .07, .10]) + np.array([.10, .34, .30]) * (1 - depth) ** 2.5
pp, pn, pon, pt = march(pilot, steps=90)
is_eye = eyes(pp) < skin(pp) + .002
key = np.clip(pn @ L, 0, 1)[..., None]
floor = np.clip(-pn[..., 1:2] * .7 + .45, 0, 1)                  # the green light from below
facing = np.clip(-(pn @ f), 0, 1)[..., None]
suit = (pp[..., 1:2] < .2) * 1.
tone = np.array([.62, .66, .62]) * (1 - suit) + np.array([.13, .17, .24]) * suit   # grey skin, and a dark suit
flesh = tone * (.24 + key * .9 + facing * .22) + np.array([.10, .38, .32]) * floor * .5
flesh *= np.clip((pp[..., 1:2] - .12) / .16, .35, 1)             # darker down in the cabin
# The small things of a face: nostrils and a thin mouth.
x, y, front = pp[..., 0], pp[..., 1], pp[..., 2] > 0
for cx in (-.013, .013):
    flesh[front & (((x - cx) / .006) ** 2 + ((y - .328) / .009) ** 2 < 1)] *= .35
flesh[front & (np.abs(x) < .03 * (1 - ((y - .287) / .005) ** 2).clip(0)) & (np.abs(y - .287) < .005)] *= .4
shine = np.clip(refl(pn) @ L, 0, 1)[..., None]
gloss = np.array([.010, .012, .02]) + env(refl(pn)) * (.10 + .5 * (1 - facing) ** 3) + shine ** 40 * 1.6
inside = np.where(pon[..., None], np.where(is_eye[..., None], gloss, flesh), cabin)
fresnel = (1 - np.abs(n2 @ f))[..., None] ** 2.4
sheen = env(refl(n2)) * (.07 + .9 * fresnel)
out[glass, :3] = (inside * (1 - .5 * fresnel) + sheen * .6)[glass]
out[glass, 3] = 1

out[..., :3] = np.clip(out[..., :3], 0, 1) ** (1 / 1.7)
al = out[..., 3:]
o = np.dstack([out[..., :3] * al, al]).reshape(H, SS, W, SS, 4).mean((1, 3))
o[..., :3] /= np.maximum(o[..., 3:], 1e-4)
Image.fromarray((np.clip(o, 0, 1) * 255).astype('u1'), 'RGBA').save(OUT, quality=90)
print('wrote', OUT)
