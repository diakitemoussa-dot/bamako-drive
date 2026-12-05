# Fabrique les images des façades de Bamako Drive :
#   data/facade_signs.png : 32 enseignes peintes (4 colonnes x 8 lignes de 256 x 128 px)
#   data/facade_tex.png   : 5 matières en niveaux de gris, teintées par le jeu (256 x 1280) :
#       0 tôle ondulée rouillée, 1 rideau métallique, 2 porte en fer à motifs, 3 porte en fer à barreaux, 4 enduit peint de devanture
# Relancer : python tools/make_facade_textures.py
import os, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(__file__); OUT = os.path.join(HERE, '..', 'data')
FONTS = 'C:/Windows/Fonts/'
def font(name, size):
    try: return ImageFont.truetype(FONTS + name, size)
    except OSError: return ImageFont.load_default()
random.seed(11); rng = np.random.default_rng(11)

# --- enseignes : (texte principal, sous-texte, fond, encre, pictogramme)
SIGNS = [
    ('ALIMENTATION', 'GÉNÉRALE', (245, 240, 225), (180, 30, 30), 'basket'),
    ('QUINCAILLERIE', 'DU FLEUVE', (30, 80, 160), (255, 220, 60), 'tools'),
    ('PHARMACIE', 'DU MARCHÉ', (245, 245, 240), (20, 140, 60), 'cross'),
    ('COUTURE', 'CHEZ FANTA', (250, 215, 60), (120, 20, 90), 'scissors'),
    ('COIFFURE', 'DAMES · AWA', (200, 40, 110), (255, 245, 230), 'comb'),
    ('RESTAURANT', 'CHEZ TANTI', (230, 120, 30), (255, 255, 240), 'bowl'),
    ('BOULANGERIE', 'DU NIGER', (245, 230, 190), (120, 60, 20), 'bread'),
    ("TRANSFERT D'ARGENT", 'ENVOI · RETRAIT', (20, 120, 70), (255, 255, 255), 'money'),
    ('CRÉDIT · RECHARGE', 'CABINE', (255, 200, 0), (30, 30, 30), 'phone'),
    ('PIÈCES DÉTACHÉES', 'MOTOS JAKARTA', (40, 40, 45), (250, 210, 60), 'wheel'),
    ('ATELIER', 'DE SOUDURE', (60, 90, 130), (255, 255, 255), 'tools'),
    ('TÉLÉPHONES', '& ACCESSOIRES', (10, 90, 170), (255, 255, 255), 'phone'),
    ('BOUTIQUE', 'BARAKA', (245, 245, 235), (20, 70, 160), 'basket'),
    ('DIBITERIE', 'GRILLADES', (150, 30, 25), (255, 230, 120), 'fire'),
    ('BROCHETTES', 'CHEZ BOUBA', (40, 40, 40), (255, 140, 40), 'fire'),
    ('TISSUS', 'WAX & BAZIN', (110, 30, 120), (255, 215, 90), 'cloth'),
    ('LIBRAIRIE', 'PAPETERIE', (240, 240, 230), (30, 60, 130), 'book'),
    ('CYBER CAFÉ', 'INTERNET · IMPRESSION', (20, 20, 60), (90, 220, 255), 'phone'),
    ('LAVAGE AUTO', 'MOTOS · VOITURES', (0, 150, 200), (255, 255, 255), 'drop'),
    ('VULCANISATEUR', 'PNEUS', (250, 210, 0), (20, 20, 20), 'wheel'),
    ('MÉCANIQUE', 'GÉNÉRALE', (90, 90, 95), (255, 255, 255), 'wheel'),
    ('SALON DE THÉ', 'ATAYA', (30, 100, 60), (255, 230, 150), 'cup'),
    ('ÉLECTRICITÉ', 'BÂTIMENT', (240, 200, 30), (20, 40, 110), 'bolt'),
    ('MENUISERIE', 'MÉTALLIQUE', (100, 100, 110), (250, 250, 250), 'tools'),
    ('ÉPICERIE', 'BAMBA', (230, 60, 40), (255, 255, 240), 'basket'),
    ('COIFFURE', 'HOMMES', (20, 30, 70), (255, 255, 255), 'comb'),
    ('TAILLEUR', 'MODERNE', (245, 235, 215), (40, 40, 40), 'scissors'),
    ('PRESSING', 'LAVERIE', (210, 235, 250), (20, 70, 150), 'drop'),
    ('CENTRE DE SANTÉ', 'SOINS · CONSULTATIONS', (245, 245, 245), (200, 30, 30), 'cross'),
    ('BAR CAFÉ', 'LE BON COIN', (110, 50, 25), (255, 220, 160), 'cup'),
    ('MULTI-SERVICES', 'PHOTOCOPIE · SAISIE', (255, 120, 0), (255, 255, 255), 'book'),
    ('ÉLEVAGE', 'MOUTONS DE TABASKI', (230, 220, 180), (90, 50, 20), 'sheep'),
]
def picto(d, kind, cx, cy, s, ink):
    w = max(2, s // 8)
    if kind == 'cross': d.rectangle([cx - s*0.15, cy - s*0.45, cx + s*0.15, cy + s*0.45], fill=ink); d.rectangle([cx - s*0.45, cy - s*0.15, cx + s*0.45, cy + s*0.15], fill=ink)
    elif kind == 'scissors':
        for dy in (-0.22, 0.22): d.ellipse([cx - s*0.45, cy + s*dy - s*0.14, cx - s*0.17, cy + s*dy + s*0.14], outline=ink, width=w)
        d.line([cx - s*0.2, cy - s*0.15, cx + s*0.45, cy + s*0.25], fill=ink, width=w); d.line([cx - s*0.2, cy + s*0.15, cx + s*0.45, cy - s*0.25], fill=ink, width=w)
    elif kind == 'phone': d.rounded_rectangle([cx - s*0.22, cy - s*0.42, cx + s*0.22, cy + s*0.42], radius=s*0.08, outline=ink, width=w); d.rectangle([cx - s*0.15, cy - s*0.3, cx + s*0.15, cy + s*0.22], fill=ink)
    elif kind == 'wheel':
        d.ellipse([cx - s*0.42, cy - s*0.42, cx + s*0.42, cy + s*0.42], outline=ink, width=w*2); d.ellipse([cx - s*0.12, cy - s*0.12, cx + s*0.12, cy + s*0.12], fill=ink)
        for a in range(0, 360, 60): r = math.radians(a); d.line([cx, cy, cx + math.cos(r)*s*0.38, cy + math.sin(r)*s*0.38], fill=ink, width=w)
    elif kind == 'fire':
        d.polygon([(cx, cy - s*0.45), (cx + s*0.3, cy + s*0.05), (cx + s*0.2, cy + s*0.4), (cx - s*0.2, cy + s*0.4), (cx - s*0.3, cy + s*0.05)], fill=ink)
    elif kind == 'bread': d.ellipse([cx - s*0.45, cy - s*0.2, cx + s*0.45, cy + s*0.2], fill=ink)
    elif kind == 'bowl': d.chord([cx - s*0.45, cy - s*0.4, cx + s*0.45, cy + s*0.4], 0, 180, fill=ink)
    elif kind == 'cup': d.rectangle([cx - s*0.25, cy - s*0.2, cx + s*0.2, cy + s*0.35], fill=ink); d.arc([cx + s*0.1, cy - s*0.1, cx + s*0.4, cy + s*0.2], -90, 90, fill=ink, width=w)
    elif kind == 'drop': d.polygon([(cx, cy - s*0.45), (cx + s*0.3, cy + s*0.1), (cx, cy + s*0.42), (cx - s*0.3, cy + s*0.1)], fill=ink)
    elif kind == 'bolt': d.polygon([(cx + s*0.1, cy - s*0.45), (cx - s*0.25, cy + s*0.05), (cx, cy + s*0.05), (cx - s*0.1, cy + s*0.45), (cx + s*0.25, cy - s*0.05), (cx, cy - s*0.05)], fill=ink)
    elif kind == 'money': d.rectangle([cx - s*0.45, cy - s*0.25, cx + s*0.45, cy + s*0.25], outline=ink, width=w); d.ellipse([cx - s*0.12, cy - s*0.12, cx + s*0.12, cy + s*0.12], outline=ink, width=w)
    elif kind == 'book': d.rectangle([cx - s*0.4, cy - s*0.3, cx - s*0.02, cy + s*0.3], outline=ink, width=w); d.rectangle([cx + s*0.02, cy - s*0.3, cx + s*0.4, cy + s*0.3], outline=ink, width=w)
    elif kind == 'comb': d.rectangle([cx - s*0.4, cy - s*0.3, cx + s*0.4, cy - s*0.12], fill=ink); [d.line([cx + s*k/10, cy - s*0.12, cx + s*k/10, cy + s*0.35], fill=ink, width=max(1, w//2)) for k in range(-4, 5)]
    elif kind == 'cloth': d.polygon([(cx - s*0.4, cy - s*0.35), (cx + s*0.4, cy - s*0.35), (cx + s*0.3, cy + s*0.4), (cx - s*0.3, cy + s*0.4)], outline=ink, width=w); d.ellipse([cx - s*0.1, cy - s*0.1, cx + s*0.1, cy + s*0.1], fill=ink)
    elif kind == 'sheep': d.ellipse([cx - s*0.4, cy - s*0.2, cx + s*0.25, cy + s*0.25], fill=ink); d.ellipse([cx + s*0.15, cy - s*0.3, cx + s*0.45, cy - s*0.02], fill=ink); [d.line([cx + s*k, cy + s*0.2, cx + s*k, cy + s*0.42], fill=ink, width=w) for k in (-0.28, -0.1, 0.05, 0.18)]
    else: d.rectangle([cx - s*0.4, cy - s*0.25, cx + s*0.4, cy + s*0.35], outline=ink, width=w); d.arc([cx - s*0.25, cy - s*0.5, cx + s*0.25, cy - s*0.05], 180, 360, fill=ink, width=w)
    if kind == 'tools': d.line([cx - s*0.4, cy + s*0.4, cx + s*0.3, cy - s*0.3], fill=ink, width=w*2); d.rectangle([cx + s*0.15, cy - s*0.45, cx + s*0.45, cy - s*0.25], fill=ink)

def fit(d, text, fname, maxw, size):
    while size > 10:
        f = font(fname, size); w = d.textlength(text, font=f)
        if w <= maxw: return f
        size -= 2
    return font(fname, 10)

W, H = 256, 128; atlas = Image.new('RGB', (W*4, H*8))
for k, (t1, t2, bg, ink, pic) in enumerate(SIGNS):
    im = Image.new('RGB', (W, H), bg); d = ImageDraw.Draw(im)
    d.rectangle([3, 3, W - 4, H - 4], outline=ink, width=4)                       # cadre peint
    picto(d, pic, 42, 64, 62, ink)
    f1 = fit(d, t1, random.choice(['impact.ttf', 'arialbd.ttf', 'trebucbd.ttf', 'verdanab.ttf']), W - 92, 40)
    d.text((W/2 + 34, 50), t1, font=f1, fill=ink, anchor='mm')
    f2 = fit(d, t2, 'arialbd.ttf', W - 96, 22)
    d.text((W/2 + 34, 92), t2, font=f2, fill=ink, anchor='mm')
    a = np.asarray(im).astype(np.float32)                                          # peinture usée : poussière, coulures, éclats
    noise = rng.normal(0, 1, (H, W)).astype(np.float32)
    dust = np.asarray(Image.fromarray(((noise*0.5 + 0.5).clip(0, 1)*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)/255
    a = a*(0.86 + 0.18*dust[..., None]) + np.array([150, 120, 80])*0.06
    streak = np.zeros((H, W), np.float32)
    for _ in range(14): x0 = rng.integers(0, W); streak[rng.integers(0, H//2):, x0:x0 + rng.integers(1, 3)] += rng.uniform(0.05, 0.15)
    a = a*(1 - streak[..., None]) + np.array([90, 70, 50])*streak[..., None]
    for _ in range(25): x0, y0 = rng.integers(0, W), rng.integers(0, H); r = rng.integers(1, 4); a[max(0, y0 - r):y0 + r, max(0, x0 - r):x0 + r] = a[max(0, y0 - r):y0 + r, max(0, x0 - r):x0 + r]*0.6 + np.array([200, 190, 170])*0.4
    atlas.paste(Image.fromarray(a.clip(0, 255).astype(np.uint8)), ((k % 4)*W, (k // 4)*H))
atlas.save(os.path.join(OUT, 'facade_signs.png'), optimize=True)

# --- matières (niveaux de gris, teintées par instance)
N = 256; y, x = np.mgrid[0:N, 0:N].astype(np.float32)/N
def blur_noise(sigma, seed):
    r = np.random.default_rng(seed); n = r.random((N, N)).astype(np.float32)
    im = Image.fromarray((n*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(sigma)); a = np.asarray(im).astype(np.float32)/255
    return (a - a.min())/(a.max() - a.min() + 1e-6)
tiles = []
# 0 tôle ondulée rouillée (ondes le long de x), taches de rouille
wave = 0.75 + 0.25*np.sin(x*2*math.pi*12)
rust = blur_noise(5, 1); spots = (blur_noise(3, 2) > 0.62).astype(np.float32)
t0 = np.stack([wave*(0.85 + 0.15*rust)]*3, -1) * (1 - 0.35*spots[..., None]) + spots[..., None]*np.array([0.55, 0.28, 0.12])*0.35
tiles.append(t0)
# 1 rideau métallique (lames horizontales)
sl = (y*24) % 1; slat = 0.6 + 0.4*np.clip(np.sin(sl*math.pi), 0, 1)
t1 = np.stack([slat*(0.9 + 0.1*blur_noise(4, 3))]*3, -1); t1[(y > 0.9)] *= 0.6
tiles.append(t1)
# 2 porte en fer à motifs (cadre + losanges + soleil), typique de Bamako
t2 = np.ones((N, N, 3), np.float32)*0.85
fr = (x < 0.05) | (x > 0.95) | (y < 0.04) | (y > 0.96) | (np.abs(x - 0.5) < 0.02)
dd = np.abs(((x*4) % 1) - 0.5) + np.abs(((y*6) % 1) - 0.5)
pat = (np.abs(dd - 0.3) < 0.04) & (y > 0.08) & (y < 0.55)
sun = (np.abs(np.hypot(x - 0.5, (y - 0.78)*1.4) - 0.16) < 0.02)
t2[fr | pat | sun] *= 0.45; t2 *= (0.92 + 0.08*blur_noise(4, 4))[..., None]
tiles.append(t2)
# 3 porte à barreaux (grille sur fond sombre)
t3 = np.ones((N, N, 3), np.float32)*0.25
bars = (((x*10) % 1) < 0.18) | (np.abs(y - 0.33) < 0.02) | (np.abs(y - 0.66) < 0.02) | (x < 0.05) | (x > 0.95) | (y < 0.04) | (y > 0.96)
t3[bars] = 0.85; t3 *= (0.9 + 0.1*blur_noise(4, 5))[..., None]
tiles.append(t3)
# 4 enduit peint de devanture : partie haute claire salie par la poussière et la pluie, soubassement plus foncé (30 % du bas)
plaster = 0.9 + 0.08*blur_noise(2, 6) - 0.1*blur_noise(10, 7)
drip = np.zeros((N, N), np.float32)
for _ in range(40):
    x0 = rng.integers(0, N); w = rng.integers(1, 4); drip[:rng.integers(N//4, N), x0:x0 + w] += rng.uniform(0.03, 0.09)
t4 = plaster - drip
base = y > 0.7; t4[base] = (0.6 + 0.06*blur_noise(3, 8))[base]
t4[np.abs(y - 0.7) < 0.012] *= 0.7                                              # trait de séparation
splash = (blur_noise(2, 9) > 0.6) & (y > 0.62); t4[splash] *= 0.88               # éclaboussures de latérite en bas
t4 = np.stack([t4]*3, -1) * (1 - 0.06*(np.stack([blur_noise(6, 10)]*3, -1)))
tiles.append(np.clip(t4, 0, 1))
img = np.concatenate(tiles, 0)
Image.fromarray((img.clip(0, 1)*255).astype(np.uint8)).save(os.path.join(OUT, 'facade_tex.png'), optimize=True)
print('ok', len(SIGNS), 'enseignes')
