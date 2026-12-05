# Fabrique data/ped_textures.png : textures des piétons (16 carrés de 256 px empilés verticalement, 256 x 4096).
# Chaque pixel est un « masque » que le jeu colorie selon la tenue de chaque personne :
#   R = mélange couleur A -> couleur B (motif du tissu), G = ombrage/trame (204 = 1,0), B = encre sombre (contours, yeux…)
# Tous les tissus raccordent sur les bords (répétition sans couture), sauf le visage (12).
# Relancer : python tools/make_ped_textures.py
import numpy as np
from PIL import Image
import os, math

N = 256
rng = np.random.default_rng(7)
y, x = np.mgrid[0:N, 0:N].astype(np.float32) / N          # 0..1, ligne 0 = haut de l'image = t 0 dans le jeu
TAU = 2 * math.pi

def wrapd(a, b):          # distance périodique sur [0,1)
    d = np.abs(a - b); return np.minimum(d, 1 - d)

def noise(scale, oct=4, seed=0):   # bruit de valeur périodique
    r = np.random.default_rng(seed); out = np.zeros((N, N), np.float32); amp = 1; tot = 0
    for o in range(oct):
        n = scale * 2 ** o; g = r.random((n, n)).astype(np.float32)
        xi = x * n; yi = y * n; x0 = np.floor(xi).astype(int) % n; y0 = np.floor(yi).astype(int) % n; x1 = (x0 + 1) % n; y1 = (y0 + 1) % n
        fx = xi - np.floor(xi); fy = yi - np.floor(yi); fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
        v = (g[y0, x0] * (1 - fx) + g[y0, x1] * fx) * (1 - fy) + (g[y1, x0] * (1 - fx) + g[y1, x1] * fx) * fy
        out += v * amp; tot += amp; amp *= 0.5
    return out / tot

def weave(freq=48, depth=0.08):    # trame de tissu fine
    return 1 - depth * (0.5 + 0.5 * np.sin(x * TAU * freq) * np.sin(y * TAU * freq))

def tile(r, g, b):
    return np.stack([np.clip(r, 0, 1), np.clip(g, 0, 1.25) / 1.25, np.clip(b, 0, 1)], -1)

def lattice(fn, nx, ny, stagger=True):   # motif répété sur une grille (périodique)
    acc = np.zeros((N, N), np.float32)
    for j in range(ny):
        for i in range(nx):
            cx = (i + (0.5 if stagger and j % 2 else 0) + 0.5) / nx; cy = (j + 0.5) / ny
            dx = (x - cx + 0.5) % 1 - 0.5; dy = (y - cy + 0.5) % 1 - 0.5
            acc = np.maximum(acc, fn(dx * nx, dy * ny, i, j))
    return acc

tiles = []
sh = weave(); grain = 0.92 + 0.08 * noise(8, 3, 1)

# 0 wax : cercles concentriques
def f0(dx, dy, i, j):
    d = np.sqrt(dx * dx + dy * dy); ring = (np.sin(d * TAU * 3.2) > 0.2) & (d < 0.42); return ring.astype(np.float32)
m = lattice(f0, 3, 3); ink0 = lattice(lambda dx, dy, i, j: ((np.abs(np.sqrt(dx*dx+dy*dy) - 0.44) < 0.025)).astype(np.float32), 3, 3)
dots = lattice(lambda dx, dy, i, j: (dx*dx + dy*dy < 0.004).astype(np.float32), 6, 6)
tiles.append(tile(np.maximum(m, dots * 0.0), sh * grain * 1.2, np.maximum(ink0, dots)))
# 1 wax : losanges et zigzags
dd = np.abs(((x * 4) % 1) - 0.5) + np.abs(((y * 4) % 1) - 0.5)
zig = np.abs(((y * 8 + np.abs(((x * 8) % 1) - 0.5)) % 1) - 0.5) < 0.12
tiles.append(tile((dd < 0.32).astype(np.float32) + 0 * zig, sh * grain * 1.2, ((np.abs(dd - 0.36) < 0.035) | (zig & (dd > 0.4))).astype(np.float32)))
# 2 wax : feuilles / pétales
def f2(dx, dy, i, j):
    a = np.arctan2(dy, dx); r = np.sqrt(dx * dx + dy * dy); petal = r < 0.18 + 0.2 * np.abs(np.cos(a * 2.5 + (i + j))); return petal.astype(np.float32)
m2 = lattice(f2, 3, 3); edge2 = lattice(lambda dx, dy, i, j: (np.abs(np.sqrt(dx*dx+dy*dy) - (0.18 + 0.2*np.abs(np.cos(np.arctan2(dy, dx)*2.5 + (i+j))))) < 0.03).astype(np.float32), 3, 3)
cen = lattice(lambda dx, dy, i, j: (dx*dx + dy*dy < 0.01).astype(np.float32), 3, 3)
tiles.append(tile(m2 * (1 - cen), sh * grain * 1.2, np.maximum(edge2, cen)))
# 3 wax : spirales
def f3(dx, dy, i, j):
    a = np.arctan2(dy, dx); r = np.sqrt(dx * dx + dy * dy); s = np.sin(a + r * TAU * 3.0); return ((s > 0.3) & (r < 0.46)).astype(np.float32)
m3 = lattice(f3, 2, 2)
tiles.append(tile(m3, sh * grain * 1.2, (lattice(lambda dx, dy, i, j: (np.abs(np.sqrt(dx*dx+dy*dy) - 0.47) < 0.02).astype(np.float32), 2, 2))))
# 4 bazin : damas brillant (motif ton sur ton)
dam = lattice(lambda dx, dy, i, j: np.clip(1 - np.abs(np.sqrt(dx*dx+dy*dy) - 0.3 - 0.08*np.cos(np.arctan2(dy, dx)*6)) * 9, 0, 1), 3, 4)
tiles.append(tile(np.zeros((N, N)), (1.08 + 0.12 * dam + 0.06 * noise(4, 2, 3)) * weave(64, 0.04), np.zeros((N, N))))
# 5 bogolan : traits et points (A = fond, B = motif clair)
band = ((y * 4) % 1)
bog = ((band < 0.12) | ((band > 0.45) & (band < 0.55) & (np.abs(((x * 12) % 1) - 0.5) < 0.18)) |
       ((band > 0.2) & (band < 0.38) & (((x * 6 + band * 3) % 1) < 0.15)) | ((band > 0.65) & (band < 0.9) & (wrapd((x * 8) % 1, 0.5) < 0.08) & (wrapd((band * 4) % 1, 0.5) < 0.2)))
tiles.append(tile(bog.astype(np.float32) * (0.8 + 0.2 * noise(16, 2, 4)), (1.15 + 0.1 * noise(8, 3, 5)), np.zeros((N, N))))
# 6 jean : sergé diagonal
tw = 0.5 + 0.5 * np.sin((x + y) * TAU * 64)
tiles.append(tile(0.25 * (noise(32, 2, 6) > 0.62) + 0.15 * tw, (1.0 + 0.12 * tw) * (0.9 + 0.15 * noise(4, 3, 7)), np.zeros((N, N))))
# 7 coton uni
tiles.append(tile(np.zeros((N, N)), (1.18 * weave(80, 0.06)) * (0.96 + 0.06 * noise(8, 2, 8)), np.zeros((N, N))))
# 8 carreaux (chemise)
cx_ = (np.abs(((x * 4) % 1) - 0.5) < 0.12).astype(np.float32); cy_ = (np.abs(((y * 4) % 1) - 0.5) < 0.12).astype(np.float32)
thin = ((np.abs(((x * 8) % 1) - 0.5) < 0.03) | (np.abs(((y * 8) % 1) - 0.5) < 0.03)).astype(np.float32)
tiles.append(tile(np.clip(0.5 * cx_ + 0.5 * cy_, 0, 1), 1.18 * weave(80, 0.06) * (1 - 0.15 * thin), thin * 0.25))
# 9 kaki (sergé fin)
tiles.append(tile(np.zeros((N, N)), (1.12 + 0.08 * np.sin((x - y) * TAU * 90)) * (0.95 + 0.08 * noise(8, 2, 9)), np.zeros((N, N))))
# 10 rayures
tiles.append(tile((((y * 10) % 1) < 0.35).astype(np.float32), 1.18 * weave(80, 0.05), np.zeros((N, N))))
# 11 peau
tiles.append(tile(np.zeros((N, N)), 1.2 * (0.95 + 0.05 * noise(16, 3, 10)), np.zeros((N, N))))
# 12 visage (u = tour de tête, face au centre u = 0,25 ; t = 0 menton -> 1 sommet), non répété
U, T = x, 1 - y                                   # T monte vers le haut de la tête
face_r = np.zeros((N, N)); face_g = 1.2 * (0.95 + 0.05 * noise(16, 3, 11)); face_b = np.zeros((N, N))
for s in (-1, 1):
    ex = 0.25 + s * 0.058; ey = 0.54
    eye = ((U - ex) / 0.03) ** 2 + ((T - ey) / 0.022) ** 2 < 1
    face_r = np.where(eye, 1, face_r)                                         # blanc de l'œil (couleur B)
    iris = ((U - ex) / 0.014) ** 2 + ((T - ey) / 0.019) ** 2 < 1
    face_b = np.where(iris, 0.95, face_b)
    brow = (np.abs(T - (0.63 + 0.012 * (1 - ((U - ex) / 0.04) ** 2))) < 0.012) & (np.abs(U - ex) < 0.04)
    face_b = np.where(brow, 0.85, face_b)
    lid = (np.abs(((U - ex) / 0.032) ** 2 + ((T - ey - 0.004) / 0.024) ** 2 - 1) < 0.25) & (T > ey)
    face_b = np.where(lid, np.maximum(face_b, 0.6), face_b)
nose = np.exp(-(((U - 0.25) / 0.02) ** 2 + ((T - 0.40) / 0.03) ** 2))
face_g = face_g * (1 - 0.18 * nose)
nost = sum((((U - 0.25 - s * 0.016) / 0.008) ** 2 + ((T - 0.385) / 0.006) ** 2 < 1).astype(np.float32) for s in (-1, 1))
face_b = np.maximum(face_b, 0.6 * nost)
mouth = ((U - 0.25) / 0.042) ** 2 + ((T - 0.235) / 0.016) ** 2 < 1
face_g = np.where(mouth, face_g * 0.72, face_g)
mline = (np.abs(T - 0.235) < 0.004) & (np.abs(U - 0.25) < 0.04)
face_b = np.where(mline, 0.8, face_b)
tiles.append(tile(face_r, face_g, face_b))
# 13 cheveux crépus
curl = noise(48, 3, 12); curl2 = np.sin(curl * 40)
tiles.append(tile(0.3 * (curl2 > 0.6), 0.75 + 0.35 * np.abs(curl2), 0.3 * (curl2 < -0.7)))
# 14 cuir (sandales)
tiles.append(tile(0.2 * noise(8, 3, 13), 1.1 * (0.85 + 0.2 * noise(32, 3, 14)), np.zeros((N, N))))
# 15 dentelle / broderie (bonnets, cols)
lace = lattice(lambda dx, dy, i, j: ((np.abs(np.sqrt(dx*dx+dy*dy) - 0.3) < 0.06) | (dx*dx + dy*dy < 0.01)).astype(np.float32), 6, 6)
tiles.append(tile(lace, 1.18 * weave(80, 0.05), np.zeros((N, N))))

img = np.concatenate(tiles, 0)                       # 256 x 4096
out = os.path.join(os.path.dirname(__file__), '..', 'data', 'ped_textures.png')
Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGB').save(out, optimize=True)
# aperçu lisible (couleurs d'exemple) pour vérifier à l'œil
A = np.array([0.12, 0.2, 0.55]); B = np.array([0.95, 0.62, 0.1]); prev = []
for k, t in enumerate(tiles):
    a, b = (np.array([0.38, 0.24, 0.16]), np.array([0.92, 0.9, 0.85])) if k in (11, 12) else (A, B)
    col = (a * (1 - t[..., :1]) + b * t[..., :1]) * (t[..., 1:2] * 1.25); col = col * (1 - t[..., 2:3]) + 0.04 * t[..., 2:3]
    prev.append(np.clip(col, 0, 1))
grid = np.concatenate([np.concatenate(prev[r * 4:(r + 1) * 4], 1) for r in range(4)], 0)
Image.fromarray((grid * 255).astype(np.uint8)).save(os.path.join(os.path.dirname(__file__), 'ped_textures_apercu.png'))
print('ok', out, os.path.getsize(out), 'octets')
