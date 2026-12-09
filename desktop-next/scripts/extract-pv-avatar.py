"""Isolate the two small Arona heads from the user-requested PV reference.

Input: locally downloaded 1080p 2nd PV, frames at 7.067 and 7.267 seconds.
The hand-defined silhouette excludes the PV background, labels, and scan rings.
Source/provenance is recorded in docs/shittim-background-references.md.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

root = Path(__file__).resolve().parents[2]
reference = root / 'output/startup-connection/reference'
assets = root / 'desktop-next/src/assets'
# Coordinates are in a 600 x 720 enlarged crop for reproducible edge editing.
outline = [(93,96),(121,121),(148,158),(190,215),(221,270),(273,271),
           (294,244),(328,220),(362,200),(405,177),(444,159),
           (433,193),(410,239),(382,286),(360,316),(379,342),(397,378),
           (413,426),(425,491),(437,524),(456,550),(465,573),(468,594),
           (459,611),(445,622),(428,629),(410,632),(414,645),(424,655),
           (422,669),(411,677),(400,677),(403,690),(410,695),(397,694),
           (388,682),(385,670),(377,657),(371,639),(349,640),(328,646),
           (302,651),(272,653),(239,652),(219,651),(201,650),(189,655),
           (167,653),(154,652),(144,655),(128,651),(113,644),(102,633),
           (95,615),(94,592),(98,564),(105,536),(106,501),(105,469),
           (109,430),(115,399),(127,366),(143,336),(158,315),(164,302),
           (153,278),(141,251),(132,224),(121,185),(112,152),(102,123)]
for frame, name in [('hd-003.png','connecting'),('hd-009.png','complete')]:
    image = Image.open(reference / frame).convert('RGB').crop((1000,190,1300,550))
    image = image.resize((600,720),Image.Resampling.LANCZOS)
    mask = Image.new('L',(1200,1440))
    ImageDraw.Draw(mask).polygon([(x*2,y*2) for x,y in outline],fill=255)
    mask = mask.resize((600,720),Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(.55))
    # Reduce the photographed screen's pale haze without redrawing her features.
    image = ImageEnhance.Color(image).enhance(1.16)
    image = ImageEnhance.Contrast(image).enhance(1.08)
    image.putalpha(mask)
    image = image.crop((84,80,480,708)).resize((198,314),Image.Resampling.LANCZOS)
    image.save(assets / f'startup-arona-{name}.png')
print('Extracted PV chibi heads; full PV remains in local reference output only.')
