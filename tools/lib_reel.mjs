// Données réelles de végétation de Bamako, mises dans le repère du jeu (x est, z sud, mètres) :
//  - canopée Meta/WRI 1,2 m (CC BY 4.0) : chm(x, z) hauteur en m ; - ESA WorldCover 10 m (CC BY 4.0) : wc(x, z) classe ;
//  - OSM (ODbL) : voir tools/osm_arbres_lib.mjs.
import fs from 'fs'; import zlib from 'zlib';
import { LAT0, LON0, OX, OY } from './sens_osm_lib.mjs';
const B = 'C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/';
const R = 6378137, CL = Math.cos(LAT0*Math.PI/180), psi = (la) => Math.log(Math.tan(Math.PI/4 + la*Math.PI/360));
const Xl = LON0*Math.PI/180*R, Y0 = R*psi(LAT0);
/** calage supplémentaire (m) CANOPÉE -> jeu, mesuré : décalage (1 m est, 3 m nord) qui minimise le nombre de cimes tombant dans un bâtiment ou sur la chaussée (-12 % par rapport à 0,0) ; la précision du calage image/OSM reste de l'ordre de 2 à 3 m */
export const SHIFT = JSON.parse(process.env.CHM_SHIFT || '[1,-3]');
let _chm = null;
export function loadChm() {
  if (_chm) return _chm; const b = zlib.gunzipSync(fs.readFileSync(B + 'canopee/chm_bamako.bin.gz')), hl = b.readUInt32LE(0), H = JSON.parse(b.subarray(4, 4 + hl).toString()), d = new Uint8Array(b.buffer.slice(b.byteOffset + 4 + hl, b.byteOffset + b.length));
  const f = (x, z) => { x -= SHIFT[0]; z -= SHIFT[1]; const X = (x - OX)/CL + Xl, Y = Y0 + (-z - OY)/CL; return [(X - H.ox)/H.px - H.x0, (H.oy - Y)/H.px - H.y0]; };
  const inv = (i, j) => { const X = H.ox + (i + H.x0)*H.px, Y = H.oy - (j + H.y0)*H.px; return [(X - Xl)*CL + OX + SHIFT[0], -((Y - Y0)*CL + OY) + SHIFT[1]]; };
  const pxm = H.px*CL;   // mètres de jeu par pixel
  const at = (x, z) => { const [u, v] = f(x, z), i = Math.floor(u), j = Math.floor(v); return i < 0 || j < 0 || i >= H.W || j >= H.H ? 255 : d[j*H.W + i]; };
  return _chm = { H, d, W: H.W, Hh: H.H, f, inv, at, pxm };
}
let _wc = null;
export function loadWc() {
  if (_wc) return _wc; const H = JSON.parse(fs.readFileSync(B + 'worldcover/bamako_wc.json')), d = new Uint8Array(Buffer.from(H.cls, 'base64'));
  const X = (lon) => lon*Math.PI/180*R, Y = (la) => R*psi(la);
  const at = (x, z) => { x -= SHIFT[0]; z -= SHIFT[1]; const Xm = (x - OX)/CL + Xl, Ym = Y0 + (-z - OY)/CL; const lon = Xm/R*180/Math.PI, la = (2*Math.atan(Math.exp(Ym/R)) - Math.PI/2)*180/Math.PI;
    const i = Math.floor((lon - H.lon0)/H.px), j = Math.floor((H.lat0 - la)/H.px); return i < 0 || j < 0 || i >= H.w || j >= H.h ? 0 : d[j*H.w + i]; };
  return _wc = { H, d, at };
}

/** Détecte les couronnes d'arbres dans la canopée (maxima locaux du modèle de hauteur lissé) : renvoie [{ x, z, h (m), R (rayon de couronne, m) }] en repère jeu.
 *  Paramètres : hmin = hauteur minimale d'un arbre (m) ; ce sont des arbres isolés ou des cimes dans un houppier continu (séparation >= 0,55 x somme des rayons, 2,6 m au minimum). */
export function detectCrowns({ hmin = 2.5, x0 = -2500, x1 = 2800, z0 = -2900, z1 = 2800 } = {}) {
  const C = loadChm(), W = C.W, H = C.Hh, d = C.d, g = new Float32Array(W*H);
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { let s = 0, ok = true; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const v = d[(j + b)*W + i + a]; if (v === 255) { ok = false; } s += v; } g[j*W + i] = ok ? s/9 : 0; }
  const r = 2, peaks = [];
  for (let j = r; j < H - r; j++) for (let i = r; i < W - r; i++) { const v = g[j*W + i]; if (v < hmin || v > 45) continue; let mx = true;
    for (let b = -r; b <= r && mx; b++) for (let a = -r; a <= r; a++) { if ((a || b) && g[(j + b)*W + i + a] > v || ((a || b) && g[(j + b)*W + i + a] === v && (b < 0 || (b === 0 && a < 0)))) { mx = false; break; } }
    if (!mx) continue;
    const [x, z] = C.inv(i + 0.5, j + 0.5); if (x < x0 || x > x1 || z < z0 || z > z1) continue; peaks.push({ x, z, i, j, h: v, R: 1, n: 0 }); }
  peaks.sort((a, b) => b.h - a.h);
  const grid = new Map(), K = 8, kept = [];
  for (const p of peaks) { let ok = true; const gx = Math.floor(p.x/K), gz = Math.floor(p.z/K);
    for (let a = -2; a <= 2 && ok; a++) for (let b = -2; b <= 2 && ok; b++) for (const q of grid.get((gx + a)*100000 + gz + b) || []) if (Math.hypot(q.x - p.x, q.z - p.z) < Math.max(2.6, 0.55*(q.R + p.R))) { ok = false; break; }
    if (!ok) continue; kept.push(p); const k = gx*100000 + gz; (grid.get(k) || grid.set(k, []).get(k)).push(p); }
  // rayon de couronne : chaque pixel de canopée >= hmin x 0,7 est attribué à la cime la plus proche (dans 9 px) ; R = racine(surface / pi)
  const idx = new Map(); for (const p of kept) { const k = Math.floor(p.i/6)*100000 + Math.floor(p.j/6); (idx.get(k) || idx.set(k, []).get(k)).push(p); }
  for (const p of kept) { const gi = Math.floor(p.i/6), gj = Math.floor(p.j/6); for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) for (const q of idx.get((gi + a)*100000 + gj + b) || []) { /* rien : l'attribution se fait pixel par pixel ci-dessous */ } }
  for (const p of kept) { for (let b = -9; b <= 9; b++) for (let a = -9; a <= 9; a++) { const u = p.i + a, w = p.j + b; if (u < 0 || w < 0 || u >= W || w >= H || g[w*W + u] < hmin*0.7) continue; const dp = a*a + b*b; let best = true;
      const gi = Math.floor(u/6), gj = Math.floor(w/6); for (let b2 = -2; b2 <= 2 && best; b2++) for (let a2 = -2; a2 <= 2 && best; a2++) for (const q of idx.get((gi + a2)*100000 + gj + b2) || []) { if (q === p) continue; const dq = (q.i - u)**2 + (q.j - w)**2; if (dq < dp || (dq === dp && q.h > p.h)) { best = false; break; } }
      if (best) p.n++; } }
  for (const p of kept) { p.R = Math.min(9, Math.max(0.9, Math.sqrt(p.n*C.pxm*C.pxm/Math.PI))); delete p.n; delete p.i; delete p.j; }
  return kept;
}
