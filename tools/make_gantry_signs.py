# Fabrique data/gantry_signs.png : panneaux de direction des portiques au-dessus des grands axes de Bamako
# (fond blanc, texte noir, flèche vers le bas, distance), 2 colonnes x 4 lignes de 512 x 192.
# Relancer : python tools/make_gantry_signs.py
import os
from PIL import Image, ImageDraw, ImageFont
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'gantry_signs.png'); F = 'C:/Windows/Fonts/'
def font(n, s):
    try: return ImageFont.truetype(F + n, s)
    except OSError: return ImageFont.load_default()
W, H = 512, 192
# ordre utilisé par js/street_props.js (GANTRY_DEST)
SIGNS = [('CENTRE VILLE', 'BAMAKO'), ('KOULIKORO', ''), ('SÉGOU', 'MARKALA'), ('KATI', ''), ('AÉROPORT', 'SÉNOU'), ('SIKASSO', ''), ('SIBY', 'GUINÉE'), ('KOULOUBA', '')]
atlas = Image.new('RGB', (W*2, H*4), (240, 240, 236))
for k, (l1, l2) in enumerate(SIGNS):
    im = Image.new('RGB', (W, H), (246, 246, 242)); d = ImageDraw.Draw(im)
    d.rectangle([6, 6, W - 7, H - 7], outline=(20, 20, 22), width=5)
    f1 = font('arialbd.ttf', 50 if l2 else 62)
    while d.textlength(l1, font=f1) > W - 60 and f1.size > 20: f1 = f1.font_variant(size=f1.size - 2)
    if l2: d.text((W//2, 52), l1, font=f1, fill=(15, 15, 18), anchor='mm'); d.text((W//2, 104), l2, font=font('arialbd.ttf', 44), fill=(15, 15, 18), anchor='mm')
    else: d.text((W//2, 72), l1, font=f1, fill=(15, 15, 18), anchor='mm')
    for ax in (130, W - 130):   # flèches vers le bas (une par voie)
        d.rectangle([ax - 7, 128, ax + 7, 158], fill=(15, 15, 18)); d.polygon([(ax - 22, 156), (ax + 22, 156), (ax, 182)], fill=(15, 15, 18))
    d.text((W//2, 165), '100 m', font=font('arialbd.ttf', 24), fill=(15, 15, 18), anchor='mm')
    atlas.paste(im, ((k % 2)*W, (k // 2)*H))
atlas.save(OUT, optimize=True); print('ok', len(SIGNS), 'panneaux de direction')
