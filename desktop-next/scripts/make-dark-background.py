"""Recolor the supplied wallpaper without redrawing its mark or attribution."""
from pathlib import Path
import argparse
import numpy as np
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("destination", type=Path)
args = parser.parse_args()
image = Image.open(args.source).convert("RGBA")
pixels = np.asarray(image)
height, width = pixels.shape[:2]

# The left margin contains uninterrupted background at every row. Estimate its
# base separately per scanline so the existing smooth gradient stays smooth.
margin = pixels[:, int(width * .04):int(width * .22):8, :3].astype(np.float32)
source_base = np.median(margin, axis=1)[:, None, :]
t = np.linspace(0, 1, height, dtype=np.float32)[:, None, None]
dark_top = np.array([14, 21, 34], dtype=np.float32)
dark_bottom = np.array([27, 21, 40], dtype=np.float32)
dark_base = dark_top * (1 - t) + dark_bottom * t
foreground = np.array([115, 125, 157], dtype=np.float32)
result = np.empty_like(pixels)

# Process strips to avoid several full-resolution floating-point image copies.
for start in range(0, height, 128):
    end = min(start + 128, height)
    rgb = pixels[start:end, :, :3].astype(np.float32)
    base = source_base[start:end]
    whitening = np.clip(np.mean((rgb - base) / np.maximum(255 - base, 1), axis=2, keepdims=True), 0, 1)
    texture = np.clip(rgb - base - whitening * (255 - base), -6, 6) * .1
    # Keep pale source compression/blur artifacts quiet in the dark palette.
    whitening = np.maximum(0, (whitening - .12) / .88) ** 2.0
    recolored = dark_base[start:end] * (1 - whitening) + foreground * whitening + texture
    result[start:end, :, :3] = np.clip(np.rint(recolored), 0, 255).astype(np.uint8)
result[:, :, 3] = pixels[:, :, 3]
args.destination.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray(result).save(args.destination, optimize=True)
print(f"Saved {args.destination} ({width} x {height})")
