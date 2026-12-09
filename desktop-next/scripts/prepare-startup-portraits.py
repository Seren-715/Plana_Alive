"""Align the model-redrawn expressions without changing the surrounding artwork.

Inputs are generated externally using the prompts in output/imagegen/startup-arona.
Keep those originals intact. This script only prepares the client PNG assets.
"""
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'output/imagegen/startup-arona'
ASSETS = ROOT / 'desktop-next/src/assets'

normal = Image.open(SOURCE / 'connecting-transparent.png').convert('RGBA')
happy = Image.open(SOURCE / 'complete-transparent.png').convert('RGBA')
assert normal.size == happy.size == (1024, 1536)

# The exposed eye on the viewer's right was too tall. Shorten it by 15%,
# anchoring the bottom so it still sits naturally behind the same hair tips.
# Extend the small skin slit above it; do not alter the other, >-shaped eye.
def shorten_right_eye(image):
    box = (653, 928, 741, 1120)
    patch = image.crop(box)
    width, height = patch.size
    old_top = 957 - box[1]
    new_top = old_top + 23
    base = 1110 - box[1]
    mesh = [
        ((0, 0, width, new_top), (0, 0, 0, old_top, width, old_top, width, 0)),
        ((0, new_top, width, base), (0, old_top, 0, base, width, base, width, old_top)),
        ((0, base, width, height), (0, base, 0, height, width, height, width, base)),
    ]
    resized = patch.transform(patch.size, Image.Transform.MESH, mesh, Image.Resampling.BICUBIC)
    fade = Image.new('L', patch.size)
    ImageDraw.Draw(fade).rounded_rectangle((5, 5, width - 5, height - 5), radius=9, fill=255)
    fade = fade.filter(ImageFilter.GaussianBlur(3))
    result = image.copy()
    result.paste(Image.composite(resized, patch, fade), box[:2])
    result.putalpha(image.getchannel('A'))
    return result

normal = shorten_right_eye(normal)

# Keep the first sprite's exact silhouette, braid, bow, hair and palette.
# The model's second edit supplies only the new eye and mouth, both inside skin.
mask = Image.new('L', normal.size)
draw = ImageDraw.Draw(mask)
draw.rounded_rectangle((320, 942, 470, 1132), radius=20, fill=255)
draw.rounded_rectangle((463, 1129, 634, 1248), radius=20, fill=255)
mask = mask.filter(ImageFilter.GaussianBlur(5))
aligned = Image.composite(happy, normal, mask)
aligned.putalpha(normal.getchannel('A'))

assert ImageChops.difference(normal.getchannel('A'), aligned.getchannel('A')).getbbox() is None
outside = ImageChops.difference(normal, aligned).convert('RGB')
outside.paste((0, 0, 0), (300, 920, 655, 1270))
assert outside.getbbox() is None, 'Expression edit changed surrounding artwork'

normal.save(ASSETS / 'startup-arona-connecting-hd.png', optimize=True)
aligned.save(ASSETS / 'startup-arona-complete-hd.png', optimize=True)
normal.save(SOURCE / 'connecting-refined.png', optimize=True)
aligned.save(SOURCE / 'complete-refined.png', optimize=True)

preview = Image.new('RGB', (920, 760), '#354e68')
for index, portrait in enumerate((normal, aligned)):
    thumbnail = portrait.copy()
    thumbnail.thumbnail((450, 675), Image.Resampling.LANCZOS)
    preview.paste(thumbnail, (index * 460 + (460 - thumbnail.width) // 2, 30), thumbnail)
preview.save(SOURCE / 'expressions-preview.jpg', quality=94)
report = {
    'model': 'gpt-image-2',
    'mode': 'explicit-api-fallback',
    'size': list(normal.size),
    'identicalAlpha': True,
    'identicalOutsideExpressionRegion': True,
    'exposedRightEyeHeightScale': 0.85,
    'background': 'local chroma-key removal; not native model transparency',
    'assets': ['startup-arona-connecting-hd.png', 'startup-arona-complete-hd.png'],
}
(SOURCE / 'asset-checks.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(json.dumps(report))
