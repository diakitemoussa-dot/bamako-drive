// CORRECTION des bâtiments d'après les emprises réelles (OpenStreetMap, Overture Maps, Google Open Buildings : extraits de blosm_data, voir tools/lib_batiments.mjs).
// N'écrit QUE ce qui concerne les bâtiments dans les dalles : triangles de murs (classe 1) et de toits plats (classe 0) de la section pos/col, nombre de sommets (n) et grille solid (collisions
// 2 m). Les sections arbres (trees, tn), sol (h0, h1), bordures (kpos, kcol, kv), lampadaires, colonnes restent identiques octet pour octet. Ne touche ni au sol, ni aux routes, ni aux monuments.
//   ACTIONS (dans cet ordre) :
//   1. REMPLACER : un bâtiment du jeu dont l'emprise s'écarte de la référence réelle (IoU < 0,72, ou centre décalé de plus de 1,3 m) est reconstruit d'après l'emprise réelle (forme L/U/annexes conservée,
//      sinon rectangle orienté), à la même hauteur (sauf hauteur réelle connue) ; il est rogné/rapproché pour ne jamais toucher le goudron (roadmask) ;
//   2. RÉHAUSSER : un bâtiment bien placé mais dont la hauteur diffère de plus de 2,5 m d'une hauteur réelle (OSM height / building:levels, Overture height / num_floors) est reconstruit à la bonne hauteur ;
//   3. AJOUTER : un bâtiment réel absent du jeu (aire >= 10 m² OSM, 12 Overture, 20 Google), hors goudron, hors fleuve, hors tablier, sans recouvrement notable avec un bâtiment existant.
//   Hauteur des bâtiments ajoutés sans donnée réelle : voir hauteurEstimee() (règle documentée, variation déterministe). Zones protégées : monuments (landmarks), lieux célèbres, murs de forme complexe.
// Usage : node tools/corriger_batiments.mjs [--dry] [--zone x0,z0,x1,z1] ; TILES_DIR=... pour un autre dossier (sinon data/tiles). Sauvegarde des dalles touchées : data/tiles_avant_batiments/.
// Après exécution : node tools/make_objmask.mjs (murs), node tools/maj_manifest_tuiles.mjs (manifest), incrémenter V dans sw.js.
import fs from 'fs'; import zlib from 'zlib'; import { fileURLToPath } from 'url';
import { readTile, tileMesh, gameBuildings, isBat, groundOf, loadOsmBuildings, loadOverture, loadGoogle, area, centroid, bbox, inside, obb, segD, makeIndex, man, TX0, TZ0, T, ground, loadMask, loadRiver } from './lib_batiments.mjs';
import { deck, tileFile } from './lib_tuiles_arbres.mjs';
const DRY = process.argv.includes('--dry'), ZI = process.argv.indexOf('--zone'), ZONE = ZI > 0 ? process.argv[ZI + 1].split(',').map(Number) : null;
const DD = fileURLToPath(new URL('../data/', import.meta.url)), BAK = process.env.TILES_DIR ? process.env.TILES_DIR.replace(/\\/g, '/').replace(/\/$/, '') + '_avant/' : DD + 'tiles_avant_batiments/';
const hash = (x, z, k = 0) => { const s = Math.sin(x*12.9898 + z*78.233 + k*37.719)*43758.5453; return s - Math.floor(s); };
const W = man.nx*T, H = man.nz*T, gi = (x, z) => { const i = Math.floor(x - TX0), j = Math.floor(z - TZ0); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j*W + i; };
const inZone = (c) => !ZONE || (c[0] >= ZONE[0] && c[0] <= ZONE[2] && c[1] >= ZONE[1] && c[1] <= ZONE[3]);
const road = loadMask('roadmask.bin.gz', 1), inRiver = loadRiver();
const log = (...a) => console.log(...a);

// ---------- zones protégées (monuments et lieux célèbres : modèles faits à la main) ----------
const main = fs.readFileSync(DD + '../js/main.js', 'utf8'), prot = []; { const re = /\{ name: '((?:[^'\\]|\\.)*)', x: (-?[\d.]+), z: (-?[\d.]+)/g; let m; const busy = /Grand March|Grande Mosqu|Cath|Gare de Bamako|CHU/;
  while ((m = re.exec(main))) prot.push([+m[2], +m[3], busy.test(m[1]) ? 70 : 170]); }
// maj 2712 : emprises des bâtiments refaits à la main dans Blender (hôtels, institutions, banques, mémoriaux, Place de la Liberté…, cercles [x, z, r] exportés du .blend) :
// aucun bâtiment générique ajouté / remplacé dedans (sinon des maisons OSM revenaient sous les monuments cuits par export_g, qui n'ont plus de toit dans les dalles)
{ const zf = fileURLToPath(new URL('maj/prep/zones_protegees_maj2712.json', import.meta.url)); if (fs.existsSync(zf)) for (const z of JSON.parse(fs.readFileSync(zf, 'utf8')).zones) prot.push(z); }
const protectedAt = (x, z) => prot.some(p => (x - p[0])**2 + (z - p[1])**2 < p[2]*p[2]);
log('zones protégées :', prot.length);

// ---------- bâtiments du jeu ----------
log('lecture des dalles…'); const tiles = new Map(), G = [];
for (let ix = 0; ix < man.nx; ix++) for (let iz = 0; iz < man.nz; iz++) { const t = readTile(ix, iz); if (!t) continue; t.M = tileMesh(t); tiles.set(ix + '_' + iz, t); if (!t.M) continue;
  for (const b of gameBuildings(t)) { if (!isBat(b)) continue; b.ix = ix; b.iz = iz; b.g = groundOf(b); b.h = b.ytop - b.g; b.A = area(b.ring); b.bb = bbox(b.ring); b.c = centroid(b.ring); G.push(b); } }
// toits : triangles de classe 0, centre dans l'anneau, tout au-dessus du sommet des murs (posés sur les murs) ; toit non plat (triangle > 0,05 m au-dessus des murs) -> bâtiment protégé
for (const t of tiles.values()) { if (!t.M) continue; const { P, C, n } = t.M, nt = n/3, cell = 10, grid = new Map();
  for (let i = 0; i < nt; i++) { if (C[i*12 + 3] !== 0) continue; const o = i*9, cx = t.ox + (P[o] + P[o + 3] + P[o + 6])/3, cz = t.oz + (P[o + 2] + P[o + 5] + P[o + 8])/3, k = Math.floor(cx/cell)*100000 + Math.floor(cz/cell); (grid.get(k) || grid.set(k, []).get(k)).push([i, cx, cz]); }
  t.roofGrid = grid; t.roofCell = cell; }
const roofTris = (b) => { const t = b.t, out = [], g = t.roofGrid; if (!g) return out; const c = t.roofCell, { P } = t.M; for (let a = Math.floor(b.bb[0]/c); a <= Math.floor(b.bb[2]/c); a++) for (let d = Math.floor(b.bb[1]/c); d <= Math.floor(b.bb[3]/c); d++) for (const [i, cx, cz] of g.get(a*100000 + d) || []) { if (!inside(cx, cz, b.ring)) continue; const o = i*9, ymin = Math.min(P[o + 1], P[o + 4], P[o + 7]); if (ymin >= b.ytop - 0.05) out.push(i); } return out; };
const roofColor = new Map();
for (const b of G) { b.roof = roofTris(b); const { P, C } = b.t.M; let flat = b.roof.length > 0, rc = null; for (const i of b.roof) { const o = i*9; const ys = [P[o + 1], P[o + 4], P[o + 7]]; if (Math.max(...ys) - b.ytop > 0.06 || Math.max(...ys) - Math.min(...ys) > 0.01) flat = false; if (!rc) rc = [C[i*12], C[i*12 + 1], C[i*12 + 2]]; }
  b.flat = flat; b.roofCol = rc; const w = b.tris[0]; b.wallCol = [b.t.M.C[w*12], b.t.M.C[w*12 + 1], b.t.M.C[w*12 + 2]];
  b.prot = protectedAt(b.c[0], b.c[1]) || !flat || b.ring.length - 1 > 14 || b.A > 3500 || b.h > 70 || b.h < 1.5; }
log('bâtiments du jeu :', G.length, '| protégés :', G.filter(b => b.prot).length);
// occupation par TOUS les toits plats (y compris les bâtiments dont la boucle de murs n'est pas fermée : isBat() ne les voit pas) : on n'ajoute jamais un bâtiment par-dessus un toit existant
const roofOcc = new Uint8Array(W*H);
const rasterTri = (a, b, c, fn) => { const x0 = Math.floor(Math.min(a[0], b[0], c[0])), x1 = Math.floor(Math.max(a[0], b[0], c[0])), z0 = Math.floor(Math.min(a[1], b[1], c[1])), z1 = Math.floor(Math.max(a[1], b[1], c[1])), d = (b[1] - c[1])*(a[0] - c[0]) + (c[0] - b[0])*(a[1] - c[1]); if (Math.abs(d) < 1e-9) return;
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const px = x + .5, pz = z + .5, l1 = ((b[1] - c[1])*(px - c[0]) + (c[0] - b[0])*(pz - c[1]))/d, l2 = ((c[1] - a[1])*(px - c[0]) + (a[0] - c[0])*(pz - c[1]))/d; if (l1 >= 0 && l2 >= 0 && 1 - l1 - l2 >= 0) fn(x, z); } };
for (const t of tiles.values()) { if (!t.M) continue; const { P, C, n } = t.M; for (let i = 0; i < n/3; i++) { if (C[i*12 + 3] !== 0) continue; const o = i*9, y = P[o + 1]; if (Math.abs(P[o + 4] - y) > 0.02 || Math.abs(P[o + 7] - y) > 0.02) continue;
    const cx = t.ox + (P[o] + P[o + 3] + P[o + 6])/3, cz = t.oz + (P[o + 2] + P[o + 5] + P[o + 8])/3, g = ground(cx, cz); if (g === null || y - g < 2.2) continue;
    rasterTri([t.ox + P[o], t.oz + P[o + 2]], [t.ox + P[o + 3], t.oz + P[o + 5]], [t.ox + P[o + 6], t.oz + P[o + 8]], (x, z) => { const q = gi(x, z); if (q >= 0) roofOcc[q] = 1; }); } }
const gIdx = makeIndex(G.map(b => ({ ring: b.ring, bb: b.bb, b })), 40), gridG = new Int32Array(W*H);
G.forEach((b, k) => { b.id = k + 1; for (let z = Math.floor(b.bb[1]); z <= b.bb[3]; z++) for (let x = Math.floor(b.bb[0]); x <= b.bb[2]; x++) if (inside(x + .5, z + .5, b.ring)) { const q = gi(x, z); if (q >= 0) gridG[q] = b.id; } });

// doublons : un bâtiment recouvert à plus de 60 % par un autre bâtiment plus grand (ou égal et d'identifiant plus petit) est un doublon (toits coplanaires qui scintillent, triangles inutiles) : supprimé
const dups = new Set(); for (const g of G) { if (g.prot || g.A > 1200) continue; const st = g.A < 150 ? 0.5 : 1; let n = 0; const cnt = new Map();
  const near = gIdx.near(g.bb[0], g.bb[1], g.bb[2], g.bb[3]).map(it => it.b).filter(o => o !== g && !(o.bb[2] < g.bb[0] || o.bb[0] > g.bb[2] || o.bb[3] < g.bb[1] || o.bb[1] > g.bb[3]) && (o.A > g.A || (o.A === g.A && o.id > g.id)) && inZone(g.c)); if (!near.length) continue;
  for (let z = g.bb[1] + st/2; z <= g.bb[3]; z += st) for (let x = g.bb[0] + st/2; x <= g.bb[2]; x += st) if (inside(x, z, g.ring)) { n++; for (const o of near) if (inside(x, z, o.ring)) { cnt.set(o, (cnt.get(o) || 0) + 1); break; } }
  const tot = [...cnt.values()].reduce((a, b) => a + b, 0); if (n && tot/n > 0.6) dups.add(g); }
log('doublons (bâtiment recouvert à plus de 60 % par un plus grand) :', dups.size);
// ---------- références réelles, dédoublonnées (OSM > Overture > Google) ----------
log('références…'); const refGrid = new Int32Array(W*H); const R = [];
const addRefs = (L, minA) => { L = L.filter(b => { const c = centroid(b.ring); b.A = area(b.ring); b.bb = bbox(b.ring); return b.A >= 6 && c[0] > TX0 + 5 && c[0] < TX0 + W - 5 && c[1] > TZ0 + 5 && c[1] < TZ0 + H - 5; }).sort((a, b) => b.A - a.A);
  for (const b of L) { let n = 0, dup = 0, owner = null; const cells = []; for (let z = Math.floor(b.bb[1]); z <= b.bb[3]; z++) for (let x = Math.floor(b.bb[0]); x <= b.bb[2]; x++) if (inside(x + .5, z + .5, b.ring)) { n++; const q = gi(x, z); if (q < 0) continue; if (refGrid[q]) { dup++; owner = refGrid[q]; } else cells.push(q); }
    if (!n) continue; if (dup/n > 0.35) { const o = R[owner - 1]; if (o && b.src !== o.src && !o.hSrc && (b.h || b.f)) { o.h = b.h; o.f = b.f; o.hSrc = b.src; } continue; }
    b.id2 = R.length + 1; R.push(b); for (const q of cells) refGrid[q] = b.id2; b.minA = minA; if (b.tags) { const t = b.tags; if (t.height) { const h = parseFloat(t.height); if (h > 1) b.hReal = h; } else if (t['building:levels']) { const l = parseFloat(t['building:levels']); if (l >= 1) b.hReal = l*3.2 + 0.3; } if (b.hReal) b.hSrc = 'osm'; if (t.building && ['hangar', 'industrial', 'roof'].includes(t.building)) b.kind = t.building; }
    else { if (b.h && b.h >= 2.5) { b.hReal = b.h; b.hSrc = 'overture'; } else if (b.f) { b.hReal = b.f*3.2 + 0.3; b.hSrc = 'overture'; } } } };
const osm = loadOsmBuildings(), ov = loadOverture(), go = loadGoogle(); addRefs(osm, 10); addRefs(ov, 12); addRefs(go, 20);
// Overture : hauteur 3 / 1 étage = valeur par défaut d'Overture (pas une mesure) : on ne la tient pas pour réelle (écart de hauteur non corrigé)
R.forEach(r => { if (r.hSrc === 'overture' && r.hReal <= 3.6) { r.hWeak = true; } });
log('références retenues :', R.length, '(OSM', osm.length, ', Overture', ov.length, ', Google', go.length, 'avant dédoublonnage)');

// ---------- appariement ----------
const refCells = (r) => { const out = new Map(); let n = 0; const st = r.A < 200 ? 0.5 : 1; for (let z = r.bb[1] + st/2; z <= r.bb[3]; z += st) for (let x = r.bb[0] + st/2; x <= r.bb[2]; x += st) if (inside(x, z, r.ring)) { n++; const q = gi(x, z); const id = q >= 0 ? gridG[q] : 0; if (id) out.set(id, (out.get(id) || 0) + 1); } return { n, st, map: out }; };
const gCount = new Int32Array(G.length + 2); for (let q = 0; q < gridG.length; q++) if (gridG[q]) gCount[gridG[q]]++;
for (const r of R) { const rc = refCells(r); r.n = rc.n; r.st = rc.st; r.ov = rc.map; r.cov = [...rc.map.values()].reduce((s, v) => s + v, 0)/(rc.n || 1); let nr = 0; for (let z = r.bb[1] + 0.5; z <= r.bb[3]; z += 1) for (let x = r.bb[0] + 0.5; x <= r.bb[2]; x += 1) if (inside(x, z, r.ring)) { const q = gi(x, z); if (q >= 0 && roofOcc[q]) nr++; } r.covRoof = nr/(Math.max(1, r.A)); }
const gRefs = new Map(); for (const r of R) for (const [id, c] of r.ov) { const g = G[id - 1]; const cells = c*r.st*r.st; (gRefs.get(id) || gRefs.set(id, []).get(id)).push({ r, cells }); }
const dec = { garde: 0, remplace: 0, rehausse: 0, protege: 0, expliqueMal: 0 }, replace = new Map(), rehausse = new Map(), consumed = new Set();
const iouRG = (r, g, cells) => cells/(r.A + g.A - cells);
for (const g of G) { if (dups.has(g)) continue; const L = gRefs.get(g.id); if (!L) { continue; } if (g.prot) { dec.protege++; for (const e of L) consumed.add(e.r.id2); continue; } if (!inZone(g.c)) continue;
  L.sort((a, b) => b.cells - a.cells); const top = L[0], I = iouRG(top.r, g, top.cells), dc = Math.hypot(centroid(top.r.ring)[0] - g.c[0], centroid(top.r.ring)[1] - g.c[1]);
  const covered = L.reduce((s, e) => s + e.cells, 0)/g.A; const relevant = L.filter(e => e.cells >= 0.3*e.r.A || e.cells >= 0.3*g.A);
  if (I >= 0.72 && dc < 1.3 && relevant.length === 1) { // bien placé : seulement la hauteur
    const r = top.r; if (r.hReal && !r.hWeak && Math.abs(g.h - r.hReal) > 2.5 && r.hReal < 80) rehausse.set(g.id, r.hReal); else dec.garde++; consumed.add(r.id2); continue; }
  if (covered >= 0.6 && relevant.length >= 1) { replace.set(g.id, relevant.map(e => e.r)); for (const e of L) consumed.add(e.r.id2); dec.remplace++; } else { dec.expliqueMal++; for (const e of L) consumed.add(e.r.id2); } }
log('décisions sur les bâtiments existants :', JSON.stringify(dec), '| à réhausser', rehausse.size);

// ---------- préparation d'une emprise : simplification, rectangle si presque rectangulaire, dégagement du goudron ----------
function dp(p, tol) { if (p.length < 4) return p; const rec = (a, b) => { let m = -1, k = -1; for (let i = a + 1; i < b; i++) { const d = segD(p[i][0], p[i][1], p[a][0], p[a][1], p[b][0], p[b][1]); if (d > m) { m = d; k = i; } } return m > tol ? [...rec(a, k).slice(0, -1), ...rec(k, b)] : [p[a], p[b]]; }; return rec(0, p.length - 1); }
function simplify(ring) { let p = ring.slice(); if (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop(); // simplification en conservant le premier sommet
  let tol = 0.4; let q; do { q = dp([...p, p[0]], tol).slice(0, -1); tol += 0.2; } while (q.length > 14 && tol < 1.6); if (q.length < 3) return null; const o = obb(q), A = area(q);
  if (q.length > 4 && o.fill > 0.9) { const c = Math.cos(o.ang), s = Math.sin(o.ang), hw = o.w/2, hd = o.d/2; q = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [o.cx + u*c - v*s, o.cz + u*s + v*c]); } return q; }
const offRoad = (ring) => { const n = ring.length; for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L/0.6)); for (let s = 0; s < k; s++) { const x = a[0] + (b[0] - a[0])*s/k, z = a[1] + (b[1] - a[1])*s/k; if (road.get(x, z) || road.get(x + 0.45, z) || road.get(x - 0.45, z) || road.get(x, z + 0.45) || road.get(x, z - 0.45)) return false; } } return true; };
function clearRoad(ring) { if (offRoad(ring)) return ring; const c = centroid(ring); let q = ring.map(p => p.slice()); // sommets rapprochés du centre jusqu'à sortir du goudron (au plus 3 m)
  for (let it = 0; it < 12; it++) { let moved = false; q = q.map(p => { const bad = road.get(p[0], p[1]) || road.get(p[0] + 0.5, p[1]) || road.get(p[0] - 0.5, p[1]) || road.get(p[0], p[1] + 0.5) || road.get(p[0], p[1] - 0.5); if (!bad) return p; const d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < 1.5) return p; moved = true; return [p[0] + (c[0] - p[0])*0.3/d, p[1] + (c[1] - p[1])*0.3/d]; }); if (offRoad(q)) return q; if (!moved) break; }
  return null; }
const signedA = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0])*(r[j][1] - r[i][1]); return a/2; };
function prep(ring, strictRoad = true) { let q = simplify(ring); if (!q) return null; if (area(q) < 6) return null; q = clearRoad(q); if (!q) return null; if (area(q) < 6) return null; const o = obb(q); if (Math.min(o.w, o.d) < 2.2) return null; return q; }   // jamais de bâtiment de moins de 2,2 m de large (arcades, murets, bandes)

// ---------- hauteur estimée (bâtiments sans donnée réelle) ----------
// Règle documentée : la hauteur d'un bâtiment sans height / building:levels / Overture est tirée au sort (hash déterministe de sa position) parmi les hauteurs des bâtiments existants de même gabarit
// (aire entre 0,5 et 2 fois la sienne) à moins de 150 m ; à défaut, par gabarit : < 120 m² -> 1 niveau (3,5 m) 60 % / 2 niveaux (6,7 m) 40 % ; 120-400 m² -> 2 niveaux 55 % / 3 niveaux 45 % ; > 400 m² -> 2, 3 ou 4 niveaux. Plafond 20 m.
const LV = (l) => 0.3 + 3.2*l;
function hauteurEstimee(ring) { const c = centroid(ring), A = area(ring), hs = [];
  for (const it of gIdx.near(c[0] - 150, c[1] - 150, c[0] + 150, c[1] + 150)) { const b = it.b; if (b.prot || Math.hypot(b.c[0] - c[0], b.c[1] - c[1]) > 150 || b.A < 0.5*A || b.A > 2*A) continue; hs.push(b.h); }
  const u = hash(c[0], c[1], 3); if (hs.length >= 6) { hs.sort((a, b) => a - b); return Math.min(20, Math.max(3, hs[Math.floor(u*hs.length)])); }
  return Math.min(20, A < 120 ? (u < 0.6 ? LV(1) : LV(2)) : A < 400 ? (u < 0.55 ? LV(2) : LV(3)) : (u < 0.4 ? LV(2) : u < 0.8 ? LV(3) : LV(4))); }

// ---------- construction de la géométrie ----------
function earClip(p) { const n = p.length, idx = [...Array(n).keys()]; if (signedA(p) > 0) idx.reverse(); const out = []; // sens horaire -> triangles dont la normale est vers le haut
  const cross = (a, b, c) => (b[0] - a[0])*(c[1] - a[1]) - (b[1] - a[1])*(c[0] - a[0]); let guard = 0;
  while (idx.length > 3 && guard++ < 500) { let cut = false; for (let k = 0; k < idx.length; k++) { const a = p[idx[(k + idx.length - 1) % idx.length]], b = p[idx[k]], c = p[idx[(k + 1) % idx.length]]; if (cross(a, b, c) >= -1e-9) continue; // sommet convexe (orientation horaire)
      let ok = true; for (const j of idx) { const q = p[j]; if (q === a || q === b || q === c) continue; const d1 = cross(a, b, q), d2 = cross(b, c, q), d3 = cross(c, a, q); if (d1 <= 0 && d2 <= 0 && d3 <= 0) { ok = false; break; } } if (!ok) continue;
      out.push([idx[(k + idx.length - 1) % idx.length], idx[k], idx[(k + 1) % idx.length]]); idx.splice(k, 1); cut = true; break; }
    if (!cut) break; }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]); else if (idx.length > 3) for (let k = 1; k + 1 < idx.length; k++) out.push([idx[0], idx[k], idx[k + 1]]); return out; }
/** triangles d'un bâtiment (coordonnées MONDE) : murs [A_bas, B_bas, B_haut] + [A_bas, B_haut, A_haut] (normale vers l'extérieur), toit plat */
function buildTris(ring, y1, wallCol, roofCol, yFallback) { const tris = [], p = ring, ccw = signedA(p) < 0; const W1 = [wallCol[0], wallCol[1], wallCol[2], 1], R0 = [roofCol[0], roofCol[1], roofCol[2], 0];
  const gmin = (a, b) => { let mn = 1e9, mx = -1e9; const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L/4)); for (let s = 0; s <= k; s++) { const g = ground(a[0] + (b[0] - a[0])*s/k, a[1] + (b[1] - a[1])*s/k); if (g !== null && g > -50) { mn = Math.min(mn, g); mx = Math.max(mx, g); } } return mn < 1e8 ? [mn, mx] : null; };
  for (let i = 0; i < p.length; i++) { let a = p[i], b = p[(i + 1) % p.length]; if (!ccw) { const t = a; a = b; b = t; } const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
    const gr = gmin(a, b), np = gr && L > 10 && gr[1] - gr[0] > 0.5 ? Math.ceil(L/8) : 1;   // mur long sur pente : tronçons de 8 m posés chacun au sol (la base d'un mur doit rester horizontale)
    for (let s = 0; s < np; s++) { const pa = [a[0] + (b[0] - a[0])*s/np, a[1] + (b[1] - a[1])*s/np], pb = [a[0] + (b[0] - a[0])*(s + 1)/np, a[1] + (b[1] - a[1])*(s + 1)/np], g2 = np > 1 ? gmin(pa, pb) : gr, y0 = (g2 ? g2[0] : yFallback) - 0.2;
      tris.push([[pa[0], y0, pa[1]], [pb[0], y0, pb[1]], [pb[0], y1, pb[1]], W1], [[pa[0], y0, pa[1]], [pb[0], y1, pb[1]], [pa[0], y1, pa[1]], W1]); } }
  for (const [i, j, k] of earClip(p)) tris.push([[p[i][0], y1, p[i][1]], [p[j][0], y1, p[j][1]], [p[k][0], y1, p[k][1]], R0]); return tris; }
const ROOFS = [[225, 217, 201], [225, 217, 201], [200, 151, 125], [191, 137, 120], [130, 171, 211], [170, 170, 165], [150, 150, 148], [180, 120, 95]], WALLS = [[234, 216, 201], [236, 218, 203], [239, 221, 206], [240, 221, 206]];
const vary = (c, u) => c.map(v => Math.max(0, Math.min(255, Math.round(v + (u - 0.5)*14))));
function groundStats(ring) { const pts = [...ring, centroid(ring)]; let mn = 1e9, mx = -1e9, s = 0, n = 0; for (const p of pts) { const g = ground(p[0], p[1]); if (g === null || g < -50) continue; mn = Math.min(mn, g); mx = Math.max(mx, g); s += g; n++; } return n >= Math.max(3, pts.length/2) ? { mn, mx, mean: s/n } : null; }
const deckHere = (ring) => { for (const p of [...ring, centroid(ring)]) if (deck(p[0], p[1]) !== null) return true; return false; };
const tileKey = (c) => { const ix = Math.floor((c[0] - TX0)/T), iz = Math.floor((c[1] - TZ0)/T); return ix < 0 || iz < 0 || ix >= man.nx || iz >= man.nz ? null : ix + '_' + iz; };

// ---------- plan d'exécution : suppressions, ajouts ----------
const rm = new Map(), add = new Map(), solidOld = [], solidNew = []; const tl = (k, m) => m.get(k) || m.set(k, []).get(k);
const stat = { remplace: 0, remplaceEchec: 0, ajoutes: 0, ajoutsRefuses: {}, rehausse: 0, trisAvant: 0, trisApres: 0, hReels: 0, hEstimees: 0, formesComplexes: 0 }; const refuse = (k) => { stat.ajoutsRefuses[k] = (stat.ajoutsRefuses[k] || 0) + 1; };
const removed = new Set(); const grid2 = new Int32Array(W*H); // grille d'occupation après modifications (1 m) : id positifs = bâtiments conservés, négatifs = nouveaux
for (let q = 0; q < gridG.length; q++) grid2[q] = gridG[q];
const clearRoof = (g) => { const { P } = g.t.M; for (const i of g.roof) { const o = i*9; rasterTri([g.t.ox + P[o], g.t.oz + P[o + 2]], [g.t.ox + P[o + 3], g.t.oz + P[o + 5]], [g.t.ox + P[o + 6], g.t.oz + P[o + 8]], (x, z) => { const q = gi(x, z); if (q >= 0) roofOcc[q] = 0; }); } };
const setRoof = (g) => { const { P } = g.t.M; for (const i of g.roof) { const o = i*9; rasterTri([g.t.ox + P[o], g.t.oz + P[o + 2]], [g.t.ox + P[o + 3], g.t.oz + P[o + 5]], [g.t.ox + P[o + 6], g.t.oz + P[o + 8]], (x, z) => { const q = gi(x, z); if (q >= 0) roofOcc[q] = 1; }); } };
const clearCells = (g) => { clearRoof(g); for (let z = Math.floor(g.bb[1]); z <= g.bb[3]; z++) for (let x = Math.floor(g.bb[0]); x <= g.bb[2]; x++) { const q = gi(x, z); if (q >= 0 && grid2[q] === g.id) grid2[q] = 0; } };
const occupancy = (ring) => { const bb = bbox(ring); let n = 0, occ = 0; for (let z = Math.floor(bb[1]); z <= bb[3]; z++) for (let x = Math.floor(bb[0]); x <= bb[2]; x++) if (inside(x + .5, z + .5, ring)) { n++; const q = gi(x, z); if (q >= 0 && (grid2[q] || roofOcc[q])) occ++; } return n ? occ/n : 1; };
let newId = -1; const paint = (ring, id) => { const bb = bbox(ring); for (let z = Math.floor(bb[1]); z <= bb[3]; z++) for (let x = Math.floor(bb[0]); x <= bb[2]; x++) if (inside(x + .5, z + .5, ring)) { const q = gi(x, z); if (q >= 0 && !grid2[q]) grid2[q] = id; } };
const record = (g) => { // supprime les triangles d'un bâtiment du jeu
  const s = tl(g.ix + '_' + g.iz, rm); for (const i of g.tris) s.push(i); for (const i of g.roof) s.push(i); solidOld.push(g.ring); removed.add(g.id); stat.trisAvant += g.tris.length + g.roof.length; };
const place = (ring, h, y0ref, wallCol, roofCol, tag) => { const gs = groundStats(ring); if (!gs) return false; const tk = tileKey(centroid(ring)); if (!tk || !tiles.has(tk) || !tiles.get(tk).M) return false; const y1 = Math.max(gs.mean + h, gs.mx + 2.4);
  const tris = buildTris(ring, y1, wallCol, roofCol, gs.mn); tl(tk, add).push(...tris); solidNew.push(ring); stat.trisApres += tris.length; return true; };
// 0. doublons supprimés
for (const g of dups) { clearCells(g); record(g); stat.doublons = (stat.doublons || 0) + 1; }
// 1. remplacements et réhaussements
const plan1 = [];
for (const [gid, refs] of replace) { const g = G[gid - 1]; const rings = []; let ok = true; for (const r of refs) { const q = prep(r.ring); if (!q) { ok = false; break; } rings.push({ q, r }); }
  if (!ok) { stat.remplaceEchec++; continue; } plan1.push({ g, rings }); }
for (const { g, rings } of plan1) clearCells(g);
for (const { g, rings } of plan1) { let good = true; for (const { q } of rings) if (occupancy(q) > 0.12) { good = false; break; } for (let i = 0; i < rings.length && good; i++) for (let j = i + 1; j < rings.length; j++) { const a = centroid(rings[i].q), b = centroid(rings[j].q); if (inside(a[0], a[1], rings[j].q) || inside(b[0], b[1], rings[i].q)) good = false; }
  if (!good) { // repli : on garde le bâtiment d'origine
    paint(g.ring, g.id); setRoof(g); stat.remplaceEchec++; continue; }
  record(g); let ok = true; const made = [];
  for (const { q, r } of rings) { let h = g.h, src = 'jeu'; if (r.hReal && !r.hWeak) { h = r.hReal; src = 'reel'; } if (r.kind === 'hangar' || r.kind === 'industrial') h = Math.min(h, 9); h = Math.min(Math.max(h, 2.6), 70);
    if (!place(q, h, g.ytop, g.wallCol, g.roofCol || ROOFS[0], 'remplace')) { ok = false; break; } paint(q, newId--); if (src === 'reel') stat.hReels++; made.push(q); if (q.length > 5) stat.formesComplexes++; }
  stat.remplace++; if (!ok) stat.remplaceEchec++; }
for (const [gid, h] of rehausse) { const g = G[gid - 1]; if (removed.has(gid)) continue; const q = g.ring.slice(0, -1); record(g); if (place(q, Math.min(Math.max(h, 2.6), 70), g.ytop, g.wallCol, g.roofCol || ROOFS[0], 'rehausse')) { stat.rehausse++; stat.hReels++; } else { stat.remplaceEchec++; } }
// 2. ajouts
const adds = R.filter(r => r.cov < 0.1 && r.covRoof < 0.2 && !consumed.has(r.id2) && inZone(centroid(r.ring)) && r.A >= (r.src === 'osm' ? 10 : r.src === 'overture' ? 12 : 20)).sort((a, b) => b.A - a.A);
for (const r of adds) { const c = centroid(r.ring); if (protectedAt(c[0], c[1])) { refuse('zone protégée'); continue; } if (inRiver(c[0], c[1])) { refuse('fleuve'); continue; }
  const q = prep(r.ring); if (!q) { refuse('goudron / forme'); continue; } if (deckHere(q)) { refuse('tablier'); continue; } if (occupancy(q) > 0.12) { refuse('recouvre un bâtiment'); continue; }
  let h, src = 'estimee'; if (r.hReal && !r.hWeak) { h = r.hReal; src = 'reel'; } else h = hauteurEstimee(q); if (r.kind === 'hangar' || r.kind === 'industrial') h = Math.min(h, 9); h = Math.min(Math.max(h, 2.6), 70);
  const u = hash(c[0], c[1], 11), wc = vary(WALLS[Math.floor(u*WALLS.length)], u), rc = vary(ROOFS[Math.floor(hash(c[0], c[1], 5)*ROOFS.length)], hash(c[0], c[1], 6));
  if (!place(q, h, 0, wc, rc, 'ajout')) { refuse('sol / dalle absente'); continue; } paint(q, newId--); stat.ajoutes++; if (src === 'reel') stat.hReels++; else stat.hEstimees++; }
log('résultat du plan :', JSON.stringify(stat)); log('dalles touchées :', new Set([...rm.keys(), ...add.keys()]).size);
if (DRY) { log('(--dry : rien n\'est écrit)'); process.exit(0); }

// ---------- écriture des dalles ----------
const order = (t) => t.order; const solidCells = (ox, oz, rings, setv, sol) => { for (const ring of rings) { const bb = bbox(ring); if (bb[2] < ox || bb[0] > ox + T || bb[3] < oz || bb[1] > oz + T) continue;
  for (let j = Math.max(0, Math.floor((bb[1] - oz)/2)); j <= Math.min(124, Math.floor((bb[3] - oz)/2)); j++) for (let i = Math.max(0, Math.floor((bb[0] - ox)/2)); i <= Math.min(124, Math.floor((bb[2] - ox)/2)); i++) {
    // marquer : cellule dont le centre est dans l'emprise (comme l'export d'origine : une cellule voisine du mur ne doit pas être pleine, sinon js/facades.js ne pose plus de devanture) ; effacer : cellule recouverte à au moins 2 échantillons sur 5
    let hit = 0; if (setv) hit = inside(ox + (i + .5)*2, oz + (j + .5)*2, ring) ? 2 : 0; else for (const [a, b] of [[.25, .25], [.75, .25], [.25, .75], [.75, .75], [.5, .5]]) if (inside(ox + (i + a)*2, oz + (j + b)*2, ring)) hit++;
    if (hit >= 2) { const k = j*16 + (i >> 3), m = 1 << (7 - (i & 7)); if (setv) sol[k] |= m; else sol[k] &= ~m; } } } };
const keptNear = []; { const ri = makeIndex(solidOld.map(r => ({ ring: r, bb: bbox(r).map((v, k) => v + (k < 2 ? -4 : 4)) })), 40); for (const g of G) { if (removed.has(g.id)) continue; if (ri.near(g.bb[0], g.bb[1], g.bb[2], g.bb[3]).some(it => !(it.bb[2] < g.bb[0] || it.bb[0] > g.bb[2] || it.bb[3] < g.bb[1] || it.bb[1] > g.bb[3]))) keptNear.push(g.ring); } }
fs.mkdirSync(BAK, { recursive: true }); let written = 0, bytesBefore = 0, bytesAfter = 0;
for (const [key, t] of tiles) { const R_ = rm.get(key), A_ = add.get(key); const bb = [t.ox, t.oz, t.ox + T, t.oz + T]; const touchSolid = [...solidOld, ...solidNew].some(r => { const b = bbox(r); return !(b[2] < bb[0] || b[0] > bb[2] || b[3] < bb[1] || b[1] > bb[3]); });
  if (!R_ && !A_ && !touchSolid) continue; const f = tileFile(t.ix, t.iz); const fresh = readTile(t.ix, t.iz); // relecture juste avant l'écriture (d'autres agents écrivent leurs sections)
  if (!t.M) continue; const bak = BAK + `t_${t.ix}_${t.iz}.bin.gz`; if (!fs.existsSync(bak)) fs.copyFileSync(f, bak);
  const n0 = fresh.head.n, M = tileMesh(fresh); const drop = new Set(R_ || []); const keepTri = []; for (let i = 0; i < n0/3; i++) if (!drop.has(i)) keepTri.push(i);
  const adds_ = A_ || []; const nn = keepTri.length*3 + adds_.length*3, pos = new Int16Array(nn*3), col = new Uint8Array(nn*4); let k = 0;
  for (const i of keepTri) { for (let v = 0; v < 3; v++) { const s = i*9 + v*3; pos[k*3] = M.q[s]; pos[k*3 + 1] = M.q[s + 1]; pos[k*3 + 2] = M.q[s + 2]; for (let c = 0; c < 4; c++) col[k*4 + c] = fresh.secs.col[(i*3 + v)*4 + c]; k++; } }
  for (const tri of adds_) { for (let v = 0; v < 3; v++) { const p = tri[v]; pos[k*3] = Math.round((p[0] - fresh.ox)/fresh.head.qs); pos[k*3 + 1] = Math.round(p[1]/fresh.head.qs); pos[k*3 + 2] = Math.round((p[2] - fresh.oz)/fresh.head.qs); for (let c = 0; c < 4; c++) col[k*4 + c] = tri[3][c]; k++; } }
  const head = JSON.parse(JSON.stringify(fresh.head)); head.n = nn; const secs = { ...fresh.secs }; secs.pos = Buffer.from(pos.buffer); secs.col = Buffer.from(col.buffer);
  const sol = new Uint8Array(fresh.secs.solid); solidCells(fresh.ox, fresh.oz, solidOld, false, sol); solidCells(fresh.ox, fresh.oz, keptNear, true, sol); solidCells(fresh.ox, fresh.oz, solidNew, true, sol); secs.solid = Buffer.from(sol);
  const ord = fresh.order.slice(); let o = 0; const off = {}; for (const kk of ord) { off[kk] = o; o += secs[kk].length; } head.off = off;
  const js = Buffer.from(JSON.stringify(head)), hl = Math.ceil((js.length + 1)/4)*4, hb = Buffer.alloc(hl); js.copy(hb); const hdr = Buffer.alloc(8); fresh.raw.copy(hdr, 0, 0, 8); hdr.writeUInt32LE(hl, 4);
  const gz = zlib.gzipSync(Buffer.concat([hdr, hb, ...ord.map(kk => secs[kk])]), { level: 9 }); bytesBefore += fs.statSync(f).size; bytesAfter += gz.length; fs.writeFileSync(f, gz); written++; }
log('dalles écrites :', written, '| octets avant', bytesBefore, 'après', bytesAfter, '(', ((bytesAfter - bytesBefore)/1024).toFixed(0), 'Ko )');
if (!process.env.TILES_DIR) fs.writeFileSync(DD + 'corriger_batiments_rapport.json', JSON.stringify({ date: new Date().toISOString(), stat, decisions: dec, aRehausser: rehausse.size, dallesEcrites: written, octetsAvant: bytesBefore, octetsApres: bytesAfter }, null, 1));
