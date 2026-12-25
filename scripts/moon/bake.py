"""Makes the Moon's pictures in themes/skies/ from NASA's maps of it.

    pip install numpy pillow
    python3 scripts/moon/bake.py lroc_color_poles_8k.tif ldem_16_uint.tif

Both files are from NASA's CGI Moon Kit: https://svs.gsfc.nasa.gov/4720
moon.webp is the side that faces Earth, evenly lit. moon-slopes.webp is how steeply the ground
rises toward the east (left half) and the north (right half), so js/moon.js can light the craters.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
OUT = Path(__file__).resolve().parents[2] / 'themes' / 'skies'
SIZE = 1800
STEEP = 0.6  # the steepest slope that's kept (js/moon.js uses the same number)

# Longitude and latitude under each point of the disk, drawn at twice the size.
n = SIZE * 2
axis = (np.arange(n, dtype=np.float32) + .5) / n * 2 - 1
x, y = np.meshgrid(axis, -axis)
far = np.maximum(1, np.hypot(x, y) / .9995)  # just past the edge: repeat the edge
x, y = x / far, y / far
lat = np.arcsin(y)
lon = np.arctan2(x, np.sqrt(np.maximum(0, 1 - x * x - y * y)))


def sample(grid):
    """Reads a whole-Moon map (longitude 0 in the middle) at every point of the disk."""
    h, w = grid.shape
    u = (lon / (2 * np.pi) + .5) * w - .5
    v = np.clip((.5 - lat / np.pi) * h - .5, 0, h - 1.001)
    u0, v0 = np.floor(u).astype(np.int32), np.floor(v).astype(np.int32)
    fu, fv = u - u0, v - v0
    a, b = u0 % w, (u0 + 1) % w
    return ((grid[v0, a] * (1 - fu) + grid[v0, b] * fu) * (1 - fv)
            + (grid[v0 + 1, a] * (1 - fu) + grid[v0 + 1, b] * fu) * fv)


def shrink(a):
    return a.reshape(SIZE, 2, SIZE, 2).mean(axis=(1, 3))


color = np.asarray(Image.open(sys.argv[1]).convert('RGB'))
disk = np.dstack([shrink(sample(color[..., i].astype(np.float32))) for i in range(3)])
OUT.mkdir(exist_ok=True)
Image.fromarray(np.clip(disk + .5, 0, 255).astype(np.uint8)).save(OUT / 'moon.webp', quality=88, method=6)

height = np.asarray(Image.open(sys.argv[2])).astype(np.float32) * .5  # half meters
rows, cols = height.shape
step = np.pi * 1737400 / rows  # meters between two rows
wide = np.maximum(.02, np.cos((.5 - (np.arange(rows) + .5) / rows) * np.pi))[:, None].astype(np.float32)
east = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * step * wide)
north = -np.gradient(height, step, axis=0)
slopes = np.hstack([shrink(sample(east)), shrink(sample(north))])
code = np.sign(slopes) * np.sqrt(np.minimum(1, np.abs(slopes) / STEEP))  # finer steps for gentle slopes
Image.fromarray((code * 127 + 128).astype(np.uint8)).save(OUT / 'moon-slopes.webp', quality=62, method=6)
