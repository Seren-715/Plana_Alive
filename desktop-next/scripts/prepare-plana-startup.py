"""Prepare matching Plana expression sprites from the authorized image API.

Keep originals and prompts in output/imagegen/startup-plana. Restore opaque
interior colors after key removal, including Plana's tiny magenta pupil.
"""
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'output/imagegen/startup-plana'
ASSETS = ROOT / 'desktop-next/src/assets'


def restore_interior(name):
    raw = Image.open(SOURCE / f'{name}-v3-raw.png').convert('RGBA')
    keyed = Image.open(SOURCE / f'{name}-v3-transparent.png').convert('RGBA')
    assert raw.size == keyed.size == (1024, 1536)
    alpha = keyed.getchannel('A').filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    keyed.putalpha(alpha)
    solid = alpha.point(lambda value: 255 if value > 110 else 0)
    # Do not fill enclosed holes: gaps between hair strands must stay clear.
    # The muted purple eye uses no key-magenta, so no hole restoration is needed.
    interior = solid.filter(ImageFilter.MinFilter(7))
    restored = Image.composite(raw, keyed, interior)
    return restored


normal = restore_interior('connecting')
happy = restore_interior('complete')

# Use only the new facial expression, leaving hair, bow and overall framing
# pixel-identical. This prevents a model-generated position change at the cut.
mask = Image.new('L', normal.size)
draw = ImageDraw.Draw(mask)
draw.rounded_rectangle((623, 967, 749, 1137), radius=16, fill=255)
draw.rounded_rectangle((491, 1139, 613, 1228), radius=14, fill=255)
mask = mask.filter(ImageFilter.GaussianBlur(3))
aligned = Image.composite(happy, normal, mask)
aligned.putalpha(normal.getchannel('A'))
assert ImageChops.difference(normal.getchannel('A'), aligned.getchannel('A')).getbbox() is None
outside = ImageChops.difference(normal, aligned).convert('RGB')
outside.paste((0, 0, 0), (607, 951, 765, 1153))
outside.paste((0, 0, 0), (475, 1123, 629, 1244))
assert outside.getbbox() is None, 'Expression changed outside the face'

# Shorten the forehead-to-chin region equally for both expressions. Keep the
# ribbon's upper silhouette unchanged rather than flattening the whole sprite.
def compact_face(portrait):
    width, height = portrait.size
    mesh = [
        ((0, 0, width, 630), (0, 0, 0, 630, width, 630, width, 0)),
        ((0, 630, width, 1195), (0, 630, 0, 1340, width, 1340, width, 630)),
        ((0, 1195, width, height), (0, 1340, 0, height, width, height, width, 1340)),
    ]
    return portrait.transform(portrait.size, Image.Transform.MESH, mesh, Image.Resampling.BICUBIC)

normal, aligned = compact_face(normal), compact_face(aligned)
assert ImageChops.difference(normal.getchannel('A'), aligned.getchannel('A')).getbbox() is None

for name, portrait in [('connecting', normal), ('complete', aligned)]:
    portrait.save(ASSETS / f'startup-plana-{name}-hd.png', optimize=True)
    portrait.save(SOURCE / f'{name}-refined.png', optimize=True)

preview = Image.new('RGB', (920, 760), '#141525')
for index, portrait in enumerate((normal, aligned)):
    thumbnail = portrait.copy()
    thumbnail.thumbnail((450, 675), Image.Resampling.LANCZOS)
    preview.paste(thumbnail, (index * 460 + (460 - thumbnail.width) // 2, 30), thumbnail)
preview.save(SOURCE / 'expressions-preview.jpg', quality=94)
report = {
    'model': 'gpt-image-2',
    'mode': 'explicit-api-fallback',
    'size': list(normal.size),
    'styleReference': 'startup-arona-connecting-hd.png (user-designated style and eye)',
    'identityReference': 'plana-original-reference.png (user-provided original illustration)',
    'identicalAlpha': True,
    'identicalOutsideExpressionRegion': True,
    'interiorMagentaPreserved': True,
    'faceHeightScale': 565 / 710,
    'background': 'local chroma-key removal; not native model transparency',
    'assets': ['startup-plana-connecting-hd.png', 'startup-plana-complete-hd.png'],
}
(SOURCE / 'asset-checks.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(json.dumps(report))
