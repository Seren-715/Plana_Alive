"""Repair the lower-right attribution area using its surrounding gradient."""
from pathlib import Path
import argparse
import numpy as np
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("destination", type=Path)
args = parser.parse_args()
source = np.array(Image.open(args.source).convert("RGBA"))
result = source.copy()
height, width = source.shape[:2]
x0, y0, x1, y1 = int(width * .78), int(height * .89), width, int(height * .99)
patch = source[y0:y1, x0:x1, :3].astype(np.float32)
ph, pw = patch.shape[:2]

def terms(x, y):
    return np.stack([np.ones_like(x), x, y, x*x, x*y, y*y,
                     x*x*x, x*x*y, x*y*y, y*y*y], axis=-1)

sy, sx = np.mgrid[0:ph:8, 0:pw:8].astype(np.float32)
samples = patch[::8, ::8]
# White lettering is substantially brighter than the blue/lilac background.
background = samples.min(axis=-1) < 234
design = terms(sx / pw, sy / ph)
coefficients = np.linalg.lstsq(design[background], samples[background], rcond=None)[0]
yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
repair = terms(xx / pw, yy / ph) @ coefficients
distance = np.minimum.reduce([xx, yy, pw - 1 - xx, ph - 1 - yy])
feather = np.clip(distance / 48, 0, 1)[..., None]
result[y0:y1, x0:x1, :3] = np.clip(np.rint(patch * (1 - feather) + repair * feather), 0, 255).astype(np.uint8)
args.destination.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray(result).save(args.destination, optimize=True)
assert np.array_equal(source[:y0], result[:y0]), "Upper image changed"
assert np.array_equal(source[:, :x0], result[:, :x0]), "Central artwork changed"
assert np.array_equal(source[y1:], result[y1:]), "Lower edge changed"
print(f"Saved {args.destination} ({width} x {height}); central artwork unchanged")
