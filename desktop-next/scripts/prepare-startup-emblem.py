"""Extract the actual Council insignia from the user's logo-gallery image.

Only crop, remove the white background and reverse the single ink color.
No generated or approximated geometry is substituted for the supplied logo.
"""
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'output/startup-connection/reference/council-logo-gallery.jpg'
ASSET = ROOT / 'desktop-next/src/assets/startup-council-emblem.png'

crop = Image.open(SOURCE).convert('RGB').crop((735, 174, 889, 335))
# Flatten JPEG noise in the solid ink and retain antialiased boundaries.
alpha = ImageOps.grayscale(crop).point(lambda v: round(max(0, min(1, (210-v)/90))*255))
alpha = alpha.resize((616, 644), Image.Resampling.LANCZOS)
emblem = Image.new('RGBA', alpha.size, 'white')
emblem.putalpha(alpha)
emblem.save(ASSET, optimize=True)
preview = Image.new('RGB', emblem.size, '#141525')
preview.paste(emblem, (0, 0), emblem)
preview.save(SOURCE.with_name('council-logo-clean-preview.png'))
print(ASSET)
