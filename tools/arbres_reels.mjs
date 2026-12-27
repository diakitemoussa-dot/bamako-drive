// Arbres de Bamako d'après de VRAIES données géographiques (et non une génération inventée). Reproductible : repart d'entrées immuables.
//  Sources (voir LISEZMOI.txt pour les licences) :
//   - OpenStreetMap (ODbL) : natural=tree, natural=tree_row, zones boisées / parcs / vergers / cimetières / broussailles (blosm_data/osm + cache Overpass blosm_data/osm_arbres)
//   - Meta + WRI « High Resolution Canopy Height Maps » 2024 (CC BY 4.0) : hauteur de canopée à 1,2 m -> une cime = un arbre, avec sa vraie hauteur et son rayon de couronne
//   - ESA WorldCover 10 m 2021 (CC BY 4.0) : classes « arbres » / « buissons » (complément clairsemé là où la canopée ne montre rien)
//  Arbres hérités de l'export Blender (section « trees » : 20 152 après tools/corriger_arbres.mjs, lus dans data/tiles_avant_arbresreels/ = copie figée) : gardés seulement s'ils tombent dans une
//  zone arborée réelle (canopée, WorldCover « arbres », zone OSM boisée) et ne sont pas remplacés par une cime réelle voisine ; les autres sont supprimés.
//  Sortie : dans chaque dalle de data/tiles/, sections « trees » (hérités gardés) et « tn » (8 octets par arbre : x, z, y, octet d'espèce = espèce | classe de taille << 4, graine/rang).
//  Les sections de bâtiments, masques, etc. ne sont jamais touchées (la dalle est relue sur disque juste avant l'écriture). Relançable après un changement des bâtiments : seuls les arbres sont recalculés.
// Usage : node tools/arbres_reels.mjs [--dry]   puis   node tools/maj_manifest_tuiles.mjs
import fs from 'fs'; import { fileURLToPath } from 'url';
import { man, TX0, TZ0, T, readTile, writeTile, tileFile, ground, deck, solid, surfaces, terrainY, loadMask, loadLanes, loadRiver, D } from './lib_tuiles_arbres.mjs';
import { loadChm, loadWc, detectCrowns } from './lib_reel.mjs';
import { loadOsmArbres, inZone } from './osm_arbres_lib.mjs';
import { gameBuildings, isBat, inside, bbox, ringDist } from './lib_batiments.mjs';   // emprises exactes des bâtiments reconstruites depuis les murs des dalles (agent bâtiments), en plus du masque solid de 2 m
const { SPECIES, dims, sizeClass, speciesFromOsm } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('../js/tree_species.js', import.meta.url), 'utf8')));
const DRY = process.argv.includes('--dry'), SRC = fileURLToPath(new URL('tiles_avant_arbresreels/', D));
const road = loadMask('roadmask.bin.gz', 1), kerb = loadMask('kerbmask.bin.gz', 0.5), objm = loadMask('objmask.bin.gz', 0.5), lanes = loadLanes(), inRiver = loadRiver(), WC = loadWc(), CH = loadChm();
const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8'); const LM = []; for (const l of main.split('\n')) if (/name: '/.test(l) && /PLACES|LANDMARKS|\{ name/.test(l)) for (const m of l.matchAll(/x: (-?[\d.]+), z: (-?[\d.]+)/g)) LM.push([+m[1], +m[2]]);
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (x, z, k) => { const v = Math.sin(x*12.9898 + z*78.233 + k*37.719)*43758.5453; return v - Math.floor(v); };
const ring = (x, z, r, f) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => f(x + a, z + b));
const chmMax = (x, z, r) => { let m = 0; for (let a = -r; a <= r; a += 1) for (let b = -r; b <= r; b += 1) { const h = CH.at(x + a, z + b); if (h !== 255 && h > m) m = h; } return m; };

// ---------- 0) entrées ----------
const tiles = new Map(); for (const m of man.tiles) { const t = readTile(m.ix, m.iz); if (t) tiles.set(m.ix + ',' + m.iz, t); }
const legacy = []; for (const m of man.tiles) { const t = readTile(m.ix, m.iz, SRC); if (!t || !t.trees) continue; for (let k = 0; k < (t.head.nt || 0); k++) legacy.push({ x: t.trees[k*6] + t.ox, y: t.trees[k*6 + 1], z: t.trees[k*6 + 2] + t.oz, th: t.trees[k*6 + 3], ch: t.trees[k*6 + 4], R: t.trees[k*6 + 5], ix: m.ix, iz: m.iz }); }
// maj 2512b (relief) : la copie figée garde les hauteurs d'avant le relief -> chaque arbre hérité reprend la hauteur de l'arbre du NOUVEL export Blender au même endroit (section trees des dalles), sinon le sol
{ const cur = new Map(), kq = (x, z) => Math.round(x*10) + ',' + Math.round(z*10); for (const t of tiles.values()) for (let k = 0; k < (t.head.nt || 0); k++) cur.set(kq(t.trees[k*6] + t.ox, t.trees[k*6 + 2] + t.oz), t.trees[k*6 + 1]);
  let same = 0, sol = 0; for (const L of legacy) { const y = cur.get(kq(L.x, L.z)); if (y !== undefined) { L.y = y; same++; } else { const g = ground(L.x, L.z), yy = terrainY(L.x, L.z) ?? g; if (yy !== null) { L.y = yy; sol++; } } }
  console.log('hauteurs des arbres hérités : reprises du nouvel export', same, '| posées au sol', sol); }
const cols = new Map(); for (const t of tiles.values()) for (let k = 0; k < (t.head.nc || 0); k++) { const x = t.cols[k*5] + t.ox, z = t.cols[k*5 + 1] + t.oz, kk = Math.floor(x/4)*100000 + Math.floor(z/4); (cols.get(kk) || cols.set(kk, []).get(kk)).push([x, z]); }
const noCol = (x, z, d) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of cols.get((Math.floor(x/4) + i)*100000 + Math.floor(z/4) + j) || []) if (Math.hypot(a - x, b - z) < d) return false; return true; };
const O = loadOsmArbres(); const crowns = detectCrowns({ hmin: 2.5 });
console.log('entrées : arbres hérités', legacy.length, '| OSM arbres', O.trees.length, 'rangées', O.rows.length, 'haies', O.hedges.length, 'zones', O.zones.length, '| cimes canopée', crowns.length);
const grid = (list, K, f) => { const g = new Map(); for (const p of list) { const [x, z] = f(p); const k = Math.floor(x/K)*100000 + Math.floor(z/K); (g.get(k) || g.set(k, []).get(k)).push(p); } return (x, z, r) => { const out = []; const a0 = Math.floor((x - r)/K), a1 = Math.floor((x + r)/K), b0 = Math.floor((z - r)/K), b1 = Math.floor((z + r)/K); for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) for (const p of g.get(a*100000 + b) || []) out.push(p); return out; }; };
const crownNear = grid(crowns, 12, c => [c.x, c.z]), osmNear = grid(O.trees, 12, c => [c.x, c.z]);
const rowPts = []; for (const r of O.rows) for (let i = 0; i + 1 < r.pts.length; i++) { const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az); for (let s = 0; s <= L; s += 4) rowPts.push({ x: ax + (bx - ax)*s/L, z: az + (bz - az)*s/L }); }
const rowNear = grid(rowPts, 12, c => [c.x, c.z]);
const ZK = new Set(['bois', 'verger', 'parc', 'cimetiere', 'broussaille', 'zone_humide', 'golf']);
const zoneAt = (x, z, kinds) => { for (const zn of O.zones) if ((!kinds || kinds.has(zn.kind)) && inZone(zn, x, z)) return zn; return null; };

const BIDX = new Map(); { for (const t of tiles.values()) for (const b of gameBuildings(t)) { if (!isBat(b)) continue; const bb = b.bb || (b.bb = bbox(b.ring)); for (let i = Math.floor(bb[0]/40); i <= Math.floor(bb[2]/40); i++) for (let j = Math.floor(bb[1]/40); j <= Math.floor(bb[3]/40); j++) { const k = i*100000 + j; (BIDX.get(k) || BIDX.set(k, []).get(k)).push(b); } } }
const inMesh = (x, z, m) => (BIDX.get(Math.floor(x/40)*100000 + Math.floor(z/40)) || []).some(b => inside(x, z, b.ring) || ringDist(x, z, b.ring) < m);
// ---------- 1) contrôle de position ----------
const idx = new Map(), ikey = (x, z) => Math.floor(x/6)*100000 + Math.floor(z/6), put = (x, z, r) => { const k = ikey(x, z); (idx.get(k) || idx.set(k, []).get(k)).push([x, z, r]); };
const freeR = (x, z, R, f = 0.42) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const [a, b, r] of idx.get((Math.floor(x/6) + i)*100000 + Math.floor(z/6) + j) || []) if (Math.hypot(a - x, b - z) < f*(Math.min(R, 6) + Math.min(r, 6)) + 0.8) return false; return true; };
const awayLM = (x, z, d) => !LM.some(([a, b]) => Math.hypot(a - x, b - z) < d);
/** position valide pour un tronc de rayon tr et une hauteur H ? renvoie y (sol) ou null (même règles que le premier audit : ni chaussée, ni voie, ni bâtiment, ni mur, ni fleuve, ni pont, ni poteau) */
function base(x, z, tr, H, lmD) {
  const tl = tiles.get(Math.floor((x - TX0)/T) + ',' + Math.floor((z - TZ0)/T)); if (!tl) return null; if (x - tl.ox < 3 || x - tl.ox > 247 || z - tl.oz < 3 || z - tl.oz > 247) return null;
  if (solid(x, z) || inMesh(x, z, 0.8 + tr) || ring(x, z, 1.4 + tr, solid) || ring(x, z, 1.5 + tr, (p, q) => road.get(p, q)) || ring(x, z, 0.9 + tr, (p, q) => objm.get(p, q)) || ring(x, z, 0.5, (p, q) => kerb.get(p, q)) || inRiver(x, z)) return null;
  const g = ground(x, z), y = terrainY(x, z) ?? g; if (y === null || (g !== null && Math.abs(y - g) > 1.2)) return null;
  const dk = deck(x, z); if (dk !== null && g !== null && dk > g + 1) return null; if (surfaces(x, z).some(s => s.k === 12 && s.y > y + 0.3 && s.y < y + H)) return null;
  const ln = lanes.nearest(x, z, false, 14); if (ln && ln.d < 3.2 + tr + (tr > 1 ? 2.5 : 0)) return null;
  if (!noCol(x, z, 1.6 + tr) || !awayLM(x, z, lmD)) return null; return y;
}
const okQ = (x, z, tr) => !(solid(x, z) || inMesh(x, z, 0.8 + tr) || ring(x, z, 1.4 + tr, solid) || ring(x, z, 1.5 + tr, (p, q) => road.get(p, q)) || ring(x, z, 0.8 + tr, (p, q) => objm.get(p, q)) || inRiver(x, z));

// ---------- 2) arbres hérités : garder ou supprimer ----------
const stat = { heritage: { total: legacy.length, gardes_zone_osm: 0, gardes_worldcover: 0, gardes_canopee: 0, remplaces_par_cime: 0, supprimes_sans_arbre_reel: 0, supprimes_position_invalide: 0 } };
const keptLegacy = new Map();   // tuile -> [{...}]
for (const L of legacy) {
  const cr = crownNear(L.x, L.z, 10).some(c => Math.hypot(c.x - L.x, c.z - L.z) < c.R + 1.5 + L.R*0.3);
  let why = null; if (cr) { stat.heritage.remplaces_par_cime++; continue; }
  if (zoneAt(L.x, L.z, ZK) || osmNear(L.x, L.z, 8).some(c => Math.hypot(c.x - L.x, c.z - L.z) < 8) || rowNear(L.x, L.z, 8).some(c => Math.hypot(c.x - L.x, c.z - L.z) < 8)) why = 'gardes_zone_osm';
  else { const w = WC.at(L.x, L.z); if (w === 10 || w === 20) why = 'gardes_worldcover'; else if (chmMax(L.x, L.z, 3) >= 2) why = 'gardes_canopee'; }
  if (!why) { stat.heritage.supprimes_sans_arbre_reel++; continue; }
  if (!okQ(L.x, L.z, 0.28)) { stat.heritage.supprimes_position_invalide++; continue; }
  stat.heritage[why]++; const k = L.ix + ',' + L.iz; (keptLegacy.get(k) || keptLegacy.set(k, []).get(k)).push(L); put(L.x, L.z, L.R);
}
console.log('hérités :', JSON.stringify(stat.heritage));

// ---------- 3) arbres réels ----------
const NEW = []; const cnt = { rejet_cime: 0 };
const bySp = new Array(SPECIES.length).fill(0);
function chooseSp(H, R, x, z, u, ctx = {}) {
  const lane = lanes.nearest(x, z, false, 26), avenue = !!(lane && lane.rank >= 3 && lane.d < 22), berge = [[25, 0], [-25, 0], [0, 25], [0, -25], [18, 18], [-18, 18], [18, -18], [-18, -18]].some(([a, b]) => inRiver(x + a, z + b));
  const wall = ring(x, z, 1.9, (p, q) => objm.get(p, q) || solid(p, q));
  if (H < 4.6 && R < 2.8) return 9;
  if (R <= 2.4 && H >= 7) return H >= 11 ? (u < 0.7 ? 8 : 5) : (u < 0.55 ? 5 : 8);
  if (berge && R <= 3.4) return u < 0.55 ? 5 : u < 0.8 ? 3 : 8;
  if (R >= 5.5 && H >= 10) return u < 0.03 ? 6 : u < 0.5 ? 3 : u < 0.85 ? 4 : 1;
  if (avenue && H >= 8) return u < 0.55 ? 4 : u < 0.78 ? 3 : u < 0.88 ? 7 : u < 0.94 ? 1 : 2;
  if (ctx.fruit) return 3;
  return u < 0.5 ? 3 : u < 0.62 ? 4 : u < 0.72 ? 7 : u < 0.8 ? 5 : u < 0.86 ? 8 : u < 0.9 ? 0 : u < 0.94 ? 1 : u < 0.97 ? 2 : 3;
}
/** essaie de poser un arbre en (x, z), sinon un peu à côté (<= 4,5 m : un houppier au-dessus de la chaussée vient d'un arbre planté sur le bord) ; renvoie true si posé */
function place(x, z, sp, H, R, src, opt = {}) {
  const S = SPECIES[sp], tr = S.tr, lmD = opt.lm ?? 14, maxShift = opt.shift ?? 4.5; let got = null, shifted = false;
  for (let rr = 0; rr <= maxShift && !got; rr += 1.5) for (let a = 0; a < (rr ? 8 : 1) && !got; a++) { const ang = a*0.7854 + rr, px = x + Math.cos(ang)*rr, pz = z + Math.sin(ang)*rr; const y = base(px, pz, tr, Math.max(H, 3), lmD); if (y !== null && freeR(px, pz, R, opt.f ?? 0.42)) { got = { x: px, z: pz, y }; shifted = rr > 0; } }
  if (!got) return false; const cls = opt.cls ?? sizeClass(sp, H, R);
  const qx = Math.round((got.x - 0)/0.05)*0.05, qz = Math.round(got.z/0.05)*0.05; if (!okQ(qx, qz, tr)) return false;   // contrôle sur la position quantifiée (5 cm)
  NEW.push({ x: got.x, z: got.z, y: got.y, sp, cls, src, H, shifted, split: !!opt.split, prio: (src === 'osm' ? 200 : src === 'rangee' ? 100 : src.startsWith('cime') ? 20 : 0) + H }); put(got.x, got.z, R); bySp[sp]++; return true;
}
// 3a) arbres OSM isolés (position exacte), rangées OSM (espacement de l'étiquette, sinon 9 m)
for (const t of O.trees) { const Ht = parseFloat(t.tags.height), Hc = chmMax(t.x, t.z, 3), H = Number.isFinite(Ht) ? Ht : Hc >= 3 ? Hc : 7, R = Math.max(1.5, Math.min(7, H*0.4)); let sp = speciesFromOsm(t.tags) ?? chooseSp(H, R, t.x, t.z, hash(t.x, t.z, 1)); if (sp === 9) sp = hash(t.x, t.z, 4) < 0.6 ? 3 : hash(t.x, t.z, 6) < 0.5 ? 7 : 0;   // un natural=tree n'est jamais un arbuste, même petit (jeune arbre)
  place(t.x, t.z, sp, H, R, 'osm', { shift: 4, f: 0.2 }); }
for (const r of O.rows) { const sp0 = speciesFromOsm(r.tags), step = parseFloat(r.tags.spacing) || 9; let carry = 0; for (let i = 0; i + 1 < r.pts.length; i++) { const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az); for (let s = carry; s < L; s += step) { const x = ax + (bx - ax)*s/L, z = az + (bz - az)*s/L, H = Math.max(6, chmMax(x, z, 3) || 8); place(x, z, sp0 ?? (hash(x, z, 2) < 0.7 ? 4 : 3), H, 3.4, 'rangee', { shift: 2.5 }); carry = s + step - L; } } }
// 3b) cimes de la canopée réelle (de la plus haute à la plus basse) ; houppier très large = plusieurs arbres
for (const c of crowns) {
  const nSp = c.R < 6.2 ? 1 : c.R < 8 ? 2 : 3, R1 = nSp === 1 ? c.R : Math.max(2.4, c.R*(nSp === 2 ? 0.72 : 0.62)); let ok = 0;
  for (let k = 0; k < nSp; k++) { const ang = hash(c.x, c.z, 5)*6.283 + k*6.283/nSp, off = k ? c.R*0.5 : 0, x = c.x + Math.cos(ang)*off, z = c.z + Math.sin(ang)*off; if (k && chmMax(x, z, 1) < 2) continue;
    if (solid(x, z)) continue;   // une cime au milieu d'un bâtiment est un artefact de la canopée (toit), pas un arbre
    const H = k ? c.h*0.9 : c.h, u = hash(x, z, 3), sp = chooseSp(H, R1, x, z, u); if (place(x, z, sp, H, R1, 'cime', { shift: 3.5, split: k > 0 })) ok++; }
  if (!ok) cnt.rejet_cime++;
}
// 3c) haies OSM : arbustes tous les 2 m
for (const h of O.hedges) for (let i = 0; i + 1 < h.pts.length; i++) { const [ax, az] = h.pts[i], [bx, bz] = h.pts[i + 1], L = Math.hypot(bx - ax, bz - az); for (let s = 0; s < L; s += 2.2) place(ax + (bx - ax)*s/L, az + (bz - az)*s/L, 9, 1.4, 0.9, 'haie', { shift: 0.1, f: 0.1, lm: 0 }); }
// 3d) zones OSM réelles : complément de densité là où la canopée ne montre pas d'arbre (bois, vergers, parcs, cimetières, broussailles, zones humides, golf)
const ZD = { bois: { d: 60, mix: [[3, .3], [4, .2], [8, .14], [0, .1], [1, .06], [5, .05], [7, .05], [9, .1]] }, verger: { d: 90, grid: 10, mix: [[3, 1]] }, parc: { d: 14, mix: [[3, .3], [4, .15], [7, .12], [5, .13], [0, .1], [1, .08], [8, .06], [9, .06]] },
  cimetiere: { d: 10, mix: [[3, .4], [4, .2], [9, .25], [5, .15]] }, broussaille: { d: 70, mix: [[9, .85], [3, .15]] }, zone_humide: { d: 30, mix: [[5, .4], [9, .4], [3, .2]] }, golf: { d: 7, mix: [[3, .3], [4, .2], [5, .2], [7, .1], [9, .2]] } };
const pickMix = (u, mix) => { let a = 0; for (const [sp, w] of mix) { a += w; if (u < a) return sp; } return mix[mix.length - 1][0]; };
const zoneStat = {};
for (const zn of O.zones) { const P = ZD[zn.kind]; if (!P || zn.area < 150) continue; const sp0 = P.grid || Math.sqrt(10000/P.d), r = rng(parseInt(zn.id.slice(1)) || 1); let n = 0;
  for (let x = zn.bb[0]; x < zn.bb[2]; x += sp0) for (let z = zn.bb[1]; z < zn.bb[3]; z += sp0) { const px = x + (P.grid ? 0 : (r() - 0.5)*sp0*0.8), pz = z + (P.grid ? 0 : (r() - 0.5)*sp0*0.8); if (!inZone(zn, px, pz)) continue; if (chmMax(px, pz, 2) >= 2.5) continue;   // la canopée réelle y montre déjà un arbre
    const sp = pickMix(r(), P.mix), H = sp === 9 ? 1.3 : 5 + r()*4; if (place(px, pz, sp, H, sp === 9 ? 1 : 2.8 + r()*1.6, 'zone_osm', { cls: sp === 9 ? 0 : 4 + ((r()*3) | 0), shift: 1.5, lm: 25, f: 0.55 })) n++; }
  zoneStat[zn.kind] = (zoneStat[zn.kind] || 0) + n; }
// 3e) ESA WorldCover : « arbres » (1 pour ~900 m2) et « buissons » (1 pour ~300 m2) là où ni la canopée, ni OSM, ni un arbre hérité n'en montre déjà (complément de densité, positions jittérées)
{ const r = rng(777); const X0 = -2480, X1 = 2780, Z0 = -2880, Z1 = 2780;
  for (let x = X0; x < X1; x += 30) for (let z = Z0; z < Z1; z += 30) { const px = x + r()*30, pz = z + r()*30, w = WC.at(px, pz); if (w !== 10 && w !== 20) continue; if (w === 10 && r() > 0.55) continue; if (chmMax(px, pz, 3) >= 2.5) continue;
    if (w === 10) { const sp = pickMix(r(), [[3, .34], [4, .16], [7, .08], [5, .12], [8, .1], [0, .08], [1, .06], [2, .06]]); place(px, pz, sp, 5 + r()*3.5, 2.6 + r()*1.6, 'worldcover_arbres', { cls: 4 + ((r()*3) | 0), shift: 3, lm: 25, f: 0.55 }); }
    else if (r() < 0.5) place(px, pz, 9, 1.4, 1, 'worldcover_buissons', { cls: 0, shift: 2, lm: 25, f: 0.4 }); } }

// ---------- 4) graines (rang de priorité : les paliers de qualité n'en gardent que les premiers %) et écriture ----------
const perTile = new Map(); for (const a of NEW) { const tl = tiles.get(Math.floor((a.x - TX0)/T) + ',' + Math.floor((a.z - TZ0)/T)), k = tl.ix + ',' + tl.iz; (perTile.get(k) || perTile.set(k, []).get(k)).push(a); }
let tnTot = 0, legTot = 0, sizeBefore = 0, sizeAfter = 0;
for (const [k, tl0] of tiles) {
  const list = (perTile.get(k) || []).sort((a, b) => b.prio - a.prio); list.forEach((a, i) => { a.seed = Math.min(255, Math.floor(256*(i + 0.5)/list.length)); });
  const buf = Buffer.alloc(list.length*8); list.forEach((a, i) => { buf.writeInt16LE(Math.round((a.x - tl0.ox)/0.05), i*8); buf.writeInt16LE(Math.round((a.z - tl0.oz)/0.05), i*8 + 2); buf.writeInt16LE(Math.round(a.y/0.01), i*8 + 4); buf.writeUInt8(a.sp | (a.cls << 4), i*8 + 6); buf.writeUInt8(a.seed, i*8 + 7); });
  const kl = keptLegacy.get(k) || [], tr = new Float32Array(kl.length*6); kl.forEach((L, i) => { tr.set([L.x - tl0.ox, L.y, L.z - tl0.oz, L.th, L.ch, L.R], i*6); });
  tnTot += list.length; legTot += kl.length; const had = !!tl0.head.nt || !!tl0.head.ntn; if (!list.length && !kl.length && !had) continue;
  if (DRY) continue; const t = readTile(tl0.ix, tl0.iz);   // relecture juste avant l'écriture : les autres sections sont conservées telles quelles
  sizeBefore += fs.statSync(tileFile(t.ix, t.iz)).size; const bytes = writeTile(t, (t.head.nt || kl.length) ? tr : null, list.length ? buf : 'aucun'); sizeAfter += bytes.length; fs.writeFileSync(tileFile(t.ix, t.iz), bytes);
}
for (const a of NEW) { cnt[a.src] = (cnt[a.src] || 0) + 1; if (a.src === 'cime') { if (a.shifted) cnt.cime_decalee = (cnt.cime_decalee || 0) + 1; if (a.split) cnt.cime_divisee = (cnt.cime_divisee || 0) + 1; } }   // cime_decalee et cime_divisee sont des sous-ensembles de « cime »
const total = NEW.length, reels = cnt.osm + (cnt.rangee || 0) + cnt.cime + (cnt.haie || 0), zonesReelles = (cnt.zone_osm || 0) + (cnt.worldcover_arbres || 0) + (cnt.worldcover_buissons || 0);
const rep = { date: new Date().toISOString(), arbres_hérités_gardés: legTot, nouveaux_arbres: total, par_source: cnt, zones_osm_par_type: zoneStat, par_espèce: Object.fromEntries(SPECIES.map((s, i) => [s.name, bySp[i]])), heritage: stat.heritage,
  ratio: { individuels_reels: reels, complement_densite_reelle: zonesReelles, part_individuels_reels: +(reels/total).toFixed(3), part_complement: +(zonesReelles/total).toFixed(3), inventes: 0 }, taille_dalles_ko: { avant: Math.round(sizeBefore/1024), apres: Math.round(sizeAfter/1024) } };
console.log(DRY ? 'SIMULATION' : 'ÉCRIT', JSON.stringify(rep, null, 1));
if (!DRY) fs.writeFileSync(new URL('trees_reels_stats.json', D), JSON.stringify(rep, null, 1));
