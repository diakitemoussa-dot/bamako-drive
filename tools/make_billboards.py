# Fabrique data/billboards.png : 16 affiches publicitaires de Bamako (marques et messages inventés), 2 colonnes x 8 lignes de 512 x 256,
# et data/banners.png : 8 bannières verticales (poteaux, totems) de 256 x 640, côte à côte.
# Relancer : python tools/make_billboards.py
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'billboards.png'); F = 'C:/Windows/Fonts/'
def font(n, s):
    try: return ImageFont.truetype(F + n, s)
    except OSError: return ImageFont.load_default()
W, H = 512, 256; rng = np.random.default_rng(3)

def grad(c0, c1):
    a = np.linspace(0, 1, H)[:, None, None]; return Image.fromarray((np.array(c0)*(1 - a) + np.array(c1)*a).repeat(W, 1).astype(np.uint8))
def text(d, xy, t, f, fill, stroke=None, anchor='mm'):
    maxw = 2*min(xy[0] - 225, W - 14 - xy[0]) if xy[0] > 250 else 9999        # le texte tient entre l'illustration et le bord droit
    while hasattr(f, 'font_variant') and d.textlength(t, font=f) > maxw and f.size > 12: f = f.font_variant(size=f.size - 2)
    d.text(xy, t, font=f, fill=fill, anchor=anchor, stroke_width=3 if stroke else 0, stroke_fill=stroke)

ads = []
# 1 riz
im = grad((250, 200, 40), (230, 120, 20)); d = ImageDraw.Draw(im)
d.rounded_rectangle([40, 40, 180, 230], 20, fill=(245, 240, 225), outline=(120, 60, 20), width=5); text(d, (110, 110), 'RIZ', font('impact.ttf', 44), (30, 110, 40)); text(d, (110, 165), '25 kg', font('arialbd.ttf', 26), (120, 60, 20))
text(d, (350, 85), 'RIZ DU NIGER', font('impact.ttf', 56), (255, 255, 255), (120, 40, 10)); text(d, (350, 150), 'Le riz de chez nous', font('arialbd.ttf', 28), (60, 20, 0)); text(d, (350, 200), 'Cultivé à l\'Office du Niger', font('arialbd.ttf', 20), (60, 20, 0)); ads.append(im)
# 2 ciment
im = grad((70, 80, 90), (30, 35, 45)); d = ImageDraw.Draw(im)
d.polygon([(60, 230), (90, 60), (200, 60), (230, 230)], fill=(200, 200, 195)); text(d, (145, 150), 'CPA 42.5', font('arialbd.ttf', 22), (30, 30, 30))
text(d, (370, 80), 'CIMENT KAARTA', font('impact.ttf', 50), (255, 200, 0)); text(d, (370, 145), 'Bâtir solide,', font('arialbd.ttf', 30), (255, 255, 255)); text(d, (370, 185), 'bâtir pour longtemps', font('arialbd.ttf', 26), (255, 255, 255)); ads.append(im)
# 3 thé
im = grad((20, 110, 60), (10, 60, 30)); d = ImageDraw.Draw(im)
d.polygon([(70, 120), (170, 120), (160, 210), (80, 210)], fill=(230, 230, 220)); d.ellipse([60, 100, 180, 135], fill=(230, 230, 220)); d.line([(170, 140), (215, 110)], fill=(230, 230, 220), width=10)
text(d, (360, 85), 'THÉ SAHEL', font('impact.ttf', 60), (255, 230, 120)); text(d, (360, 150), 'Le vrai goût de l\'ataya', font('arialbd.ttf', 28), (255, 255, 255)); text(d, (360, 200), 'Premier, deuxième, troisième thé !', font('arialbd.ttf', 18), (255, 230, 120)); ads.append(im)
# 4 télécom
im = grad((120, 30, 150), (60, 10, 90)); d = ImageDraw.Draw(im)
d.rounded_rectangle([70, 40, 160, 220], 18, fill=(30, 30, 40), outline=(255, 255, 255), width=4); d.rectangle([82, 60, 148, 190], fill=(90, 200, 255))
text(d, (360, 80), 'SAMA TÉLÉCOM', font('impact.ttf', 50), (255, 255, 255)); text(d, (360, 145), 'Appelle tout le Mali', font('arialbd.ttf', 30), (255, 220, 80)); text(d, (360, 195), 'Recharge dès 100 FCFA', font('arialbd.ttf', 24), (255, 255, 255)); ads.append(im)
# 5 bouillon
im = grad((210, 30, 30), (140, 10, 10)); d = ImageDraw.Draw(im)
d.ellipse([50, 60, 200, 210], fill=(250, 210, 60), outline=(255, 255, 255), width=6); text(d, (125, 135), 'DJIBA', font('impact.ttf', 34), (180, 20, 20))
text(d, (360, 85), 'BOUILLON DJIBA', font('impact.ttf', 48), (255, 230, 80)); text(d, (360, 150), 'Le goût qui rassemble', font('arialbd.ttf', 28), (255, 255, 255)); text(d, (360, 198), 'Tô, riz gras, sauce feuilles', font('arialbd.ttf', 22), (255, 230, 80)); ads.append(im)
# 6 motos
im = grad((20, 40, 120), (10, 20, 60)); d = ImageDraw.Draw(im)
for cx in (80, 190): d.ellipse([cx - 40, 150, cx + 40, 230], outline=(255, 255, 255), width=10)
d.polygon([(80, 190), (130, 120), (200, 120), (190, 190)], fill=(230, 40, 40)); d.line([(190, 120), (210, 95)], fill=(255, 255, 255), width=6)
text(d, (370, 80), 'MOTOS JAKARTA', font('impact.ttf', 50), (255, 255, 255)); text(d, (370, 145), 'Pièces d\'origine', font('arialbd.ttf', 30), (255, 200, 0)); text(d, (370, 195), 'Grand Marché · Boutique 14', font('arialbd.ttf', 22), (255, 255, 255)); ads.append(im)
# 7 message public : propreté
im = grad((0, 140, 180), (0, 90, 130)); d = ImageDraw.Draw(im)
d.rectangle([80, 100, 170, 220], fill=(40, 160, 60)); d.rectangle([70, 85, 180, 105], fill=(30, 120, 45)); text(d, (125, 160), '♻', font('seguisym.ttf', 50), (255, 255, 255))
text(d, (360, 80), 'BAMAKO PROPRE', font('impact.ttf', 54), (255, 255, 255)); text(d, (360, 145), 'Ma ville, ma fierté', font('arialbd.ttf', 30), (255, 240, 120)); text(d, (360, 195), 'Ne jette rien dans la rue', font('arialbd.ttf', 24), (255, 255, 255)); ads.append(im)
# 8 message public : école
im = grad((250, 245, 230), (230, 220, 190)); d = ImageDraw.Draw(im)
d.polygon([(60, 210), (130, 70), (200, 210)], fill=(30, 90, 170)); d.rectangle([105, 150, 155, 210], fill=(250, 200, 40))
text(d, (360, 80), 'TOUS À L\'ÉCOLE', font('impact.ttf', 52), (30, 90, 170)); text(d, (360, 145), 'L\'école, c\'est l\'avenir', font('arialbd.ttf', 30), (200, 40, 40)); text(d, (360, 195), 'Inscris ton enfant', font('arialbd.ttf', 24), (40, 40, 40)); ads.append(im)

# 9 argent mobile
im = grad((255, 130, 20), (220, 80, 0)); d = ImageDraw.Draw(im)
d.rounded_rectangle([60, 45, 150, 220], 16, fill=(20, 20, 25), outline=(255, 255, 255), width=4); d.rectangle([72, 65, 138, 185], fill=(255, 255, 255)); text(d, (105, 125), 'F', font('impact.ttf', 60), (255, 120, 0))
text(d, (360, 80), 'SAMA MONEY', font('impact.ttf', 56), (255, 255, 255), (60, 20, 0)); text(d, (360, 145), 'Envoie, paie, retire', font('arialbd.ttf', 30), (20, 20, 25)); text(d, (360, 195), 'Partout au Mali · *144#', font('arialbd.ttf', 24), (255, 255, 255)); ads.append(im)
# 10 eau minérale
im = grad((90, 180, 240), (20, 90, 180)); d = ImageDraw.Draw(im)
d.rounded_rectangle([95, 50, 150, 225], 14, fill=(220, 240, 255), outline=(255, 255, 255), width=3); d.rectangle([95, 110, 150, 160], fill=(20, 90, 180)); d.rectangle([108, 35, 137, 52], fill=(20, 60, 140))
text(d, (360, 80), 'EAU KOULIKORO', font('impact.ttf', 48), (255, 255, 255), (10, 50, 110)); text(d, (360, 145), 'Pure comme le fleuve', font('arialbd.ttf', 30), (255, 255, 255)); text(d, (360, 195), 'Bouteille 1,5 L · 300 FCFA', font('arialbd.ttf', 22), (230, 245, 255)); ads.append(im)
# 11 banque
im = grad((15, 100, 70), (5, 60, 40)); d = ImageDraw.Draw(im)
d.ellipse([55, 55, 195, 195], fill=(240, 200, 60)); text(d, (125, 125), 'BDJ', font('impact.ttf', 46), (10, 70, 45))
text(d, (360, 80), 'BANQUE DU DJOLIBA', font('impact.ttf', 44), (255, 255, 255)); text(d, (360, 145), 'Votre épargne, notre fleuve', font('arialbd.ttf', 26), (240, 200, 60)); text(d, (360, 195), 'Agences à Bamako, Ségou, Kayes', font('arialbd.ttf', 20), (255, 255, 255)); ads.append(im)
# 12 santé publique : paludisme
im = grad((250, 250, 245), (220, 230, 225)); d = ImageDraw.Draw(im)
d.polygon([(60, 210), (125, 60), (190, 210)], outline=(30, 130, 80), width=8); d.line([(70, 200), (180, 200)], fill=(30, 130, 80), width=6); text(d, (125, 170), 'zZ', font('impact.ttf', 30), (30, 130, 80))
text(d, (360, 75), 'PALUDISME', font('impact.ttf', 56), (200, 30, 30)); text(d, (360, 140), 'Dors sous moustiquaire', font('arialbd.ttf', 30), (30, 130, 80)); text(d, (360, 195), 'Chaque nuit, toute la famille', font('arialbd.ttf', 22), (40, 40, 40)); ads.append(im)
# 13 huile
im = grad((255, 215, 60), (235, 160, 0)); d = ImageDraw.Draw(im)
d.rounded_rectangle([80, 70, 170, 225], 12, fill=(250, 230, 120), outline=(160, 90, 0), width=5); d.rectangle([105, 40, 145, 72], fill=(200, 40, 30)); text(d, (125, 150), 'DIAMA', font('impact.ttf', 26), (160, 60, 0))
text(d, (360, 80), 'HUILE DIAMA', font('impact.ttf', 56), (180, 30, 20)); text(d, (360, 145), 'La cuisine de maman', font('arialbd.ttf', 30), (90, 40, 0)); text(d, (360, 195), '100 % arachide du Mali', font('arialbd.ttf', 24), (90, 40, 0)); ads.append(im)
# 14 radio
im = grad((40, 30, 60), (15, 10, 25)); d = ImageDraw.Draw(im)
d.rounded_rectangle([50, 90, 200, 210], 14, fill=(230, 60, 120)); d.ellipse([70, 115, 130, 175], fill=(30, 20, 40)); d.line([(150, 90), (185, 40)], fill=(230, 230, 230), width=5)
text(d, (360, 80), 'RADIO DJOLIBA', font('impact.ttf', 50), (255, 255, 255)); text(d, (360, 145), 'FM 98.5', font('impact.ttf', 44), (230, 60, 120)); text(d, (360, 200), 'La voix de Bamako', font('arialbd.ttf', 24), (255, 255, 255)); ads.append(im)
# 15 sécurité routière
im = grad((240, 240, 235), (215, 215, 205)); d = ImageDraw.Draw(im)
d.ellipse([55, 70, 195, 190], fill=(30, 30, 35)); d.rectangle([55, 125, 195, 190], fill=(240, 240, 235)); d.rectangle([60, 125, 190, 140], fill=(250, 200, 0))
text(d, (360, 75), 'LE CASQUE SAUVE', font('impact.ttf', 48), (200, 30, 30)); text(d, (360, 140), 'Sur la moto, toujours', font('arialbd.ttf', 30), (30, 30, 35)); text(d, (360, 195), 'Sécurité routière · Mali', font('arialbd.ttf', 22), (60, 60, 60)); ads.append(im)
# 16 jus de bissap
im = grad((150, 10, 60), (80, 0, 30)); d = ImageDraw.Draw(im)
d.polygon([(90, 60), (160, 60), (150, 225), (100, 225)], fill=(200, 30, 80), outline=(255, 255, 255)); d.ellipse([150, 50, 210, 110], fill=(30, 140, 60))
text(d, (360, 80), 'BISSAP NIÉLÉ', font('impact.ttf', 54), (255, 255, 255)); text(d, (360, 145), 'Bien frais, bien de chez nous', font('arialbd.ttf', 26), (255, 200, 220)); text(d, (360, 195), 'Gingembre · Bissap · Tamarin', font('arialbd.ttf', 22), (255, 255, 255)); ads.append(im)

atlas = Image.new('RGB', (W*2, H*8))
for k, im in enumerate(ads):
    a = np.asarray(im).astype(np.float32)                                   # soleil et poussière : couleurs passées, salissures
    a = a*0.88 + 30; dust = np.asarray(Image.fromarray((rng.random((H, W))*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(8))).astype(np.float32)/255
    a = a*(0.9 + 0.12*dust[..., None]); a[:, :, :] = a*(1 - 0.08*(np.linspace(0, 1, H)[:, None, None]))
    d = ImageDraw.Draw(im2 := Image.fromarray(a.clip(0, 255).astype(np.uint8))); d.rectangle([0, 0, W - 1, H - 1], outline=(235, 235, 230), width=8)
    atlas.paste(im2, ((k % 2)*W, (k // 2)*H))
atlas.save(OUT, optimize=True); print('ok', len(ads), 'affiches')

# bannières verticales (poteaux, totems) : grand titre en haut, pictogramme, texte, bande de couleur en bas
BW, BH = 256, 640
BAN = [('SAMA', 'MONEY', (255, 120, 10), (20, 20, 25), 'Envoie ton argent'), ('EAU', 'KOULIKORO', (30, 110, 200), (255, 255, 255), 'Pure comme le fleuve'),
       ('PALU', 'DISME', (250, 250, 245), (200, 30, 30), 'Dors sous moustiquaire'), ('BISSAP', 'NIÉLÉ', (150, 10, 60), (255, 255, 255), 'Bien frais'),
       ('SAMA', 'TÉLÉCOM', (120, 30, 150), (255, 255, 255), 'Recharge 100 F'), ('LE CASQUE', 'SAUVE', (240, 240, 235), (200, 30, 30), 'Sécurité routière'),
       ('BOUILLON', 'DJIBA', (200, 25, 25), (255, 225, 70), 'Le goût qui rassemble'), ('BAMAKO', 'PROPRE', (0, 130, 170), (255, 255, 255), 'Ma ville, ma fierté')]
def vtext(d, y, t, f, fill):
    while d.textlength(t, font=f) > BW - 24 and f.size > 12: f = f.font_variant(size=f.size - 2)
    d.text((BW//2, y), t, font=f, fill=fill, anchor='mm')
ban = Image.new('RGB', (BW*len(BAN), BH))
for k, (t1, t2, bg, fg, sub) in enumerate(BAN):
    im = Image.new('RGB', (BW, BH), bg); d = ImageDraw.Draw(im)
    vtext(d, 90, t1, font('impact.ttf', 64), fg); vtext(d, 165, t2, font('impact.ttf', 64), fg)
    d.ellipse([58, 230, 198, 370], fill=fg); d.ellipse([78, 250, 178, 350], fill=bg)
    vtext(d, 450, sub, font('arialbd.ttf', 30), fg); d.rectangle([0, BH - 70, BW, BH], fill=fg); vtext(d, BH - 35, 'BAMAKO', font('arialbd.ttf', 28), bg)
    a = np.asarray(im).astype(np.float32)*0.9 + 22; im = Image.fromarray(a.clip(0, 255).astype(np.uint8)); ImageDraw.Draw(im).rectangle([0, 0, BW - 1, BH - 1], outline=(230, 230, 225), width=6)
    ban.paste(im, (k*BW, 0))
ban.save(os.path.join(os.path.dirname(__file__), '..', 'data', 'banners.png'), optimize=True); print('ok', len(BAN), 'bannières')
