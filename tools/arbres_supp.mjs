// Arbres SUPPLÉMENTAIRES de Bamako (sans toucher aux 428 dalles) : fichier séparé data/arbres_supp.bin.gz, chargé à l'exécution par js/world.js (World.init / _build),
// seulement pour les dalles proches du joueur, avec un palier de qualité (quality.js : suppTrees). Déterministe (graines fixes) et relançable.
//  Sources (voir LISEZMOI.txt, section ARBRES) :
//   - ESA WorldCover 10 m 2021 (CC BY 4.0) : classe « arbres » -> bosquets / couvert dense là où la canopée Meta/WRI (CC BY 4.0) et les dalles n'ont presque aucun arbre
//     (densité selon la part de pixels « arbres » alentour : cœur de bois dense, lisière plus claire) ;
//   - OpenStreetMap (ODbL) : zones boisées / parcs (via tools/osm_arbres_lib.mjs) pour garder une densité minimale ; routes du graphe du jeu (issues d'OSM) pour les alignements ;
//   - alignements d'avenue : le long des routes principales (rang >= 3 du graphe), côté bas-côté libre, seulement là où le voisinage est vert (WorldCover / canopée) ;
//   - bosquets de la Cité administrative : relevé À L'ŒIL sur la vue satellite fournie par l'utilisateur (aucune extraction automatique d'image, aucune image copiée) : polygones BOSQUETS ci-dessous.
//  Interdits (mêmes règles que tools/arbres_reels.mjs + murs, stations, monuments, feux et panneaux) : chaussée, voie, bordure, objets au sol, bâtiments, murs de clôture, stations-service,
//  monuments, fleuve, ponts / rampes, abords des carrefours et des panneaux. Hauteur du sol : surface réelle des dalles (terrainY).
//  Sortie : data/arbres_supp.bin.gz = [u32 longueur d'en-tête][JSON { v, n, tiles: [[ix, iz, début, nombre]...], sources }][n x 8 octets : MÊME format que la section « tn » des dalles
//  (x, z, y locaux en int16 de 5 cm / 5 cm / 1 cm, octet d'espèce = espèce | classe de taille << 4, octet de graine = rang de priorité : seuls les premiers % sont gardés selon la qualité)].
// Usage : node tools/arbres_supp.mjs [--dry]      (rapport : data/arbres_supp_stats.json)
import fs from 'fs'; import zlib from 'zlib'; import { fileURLToPath } from 'url';
import { man, TX0, TZ0, T, readTile, solid, surfaces, terrainY, ground, deck, loadMask, loadLanes, loadRiver, loadEdges, D } from './lib_tuiles_arbres.mjs';
import { loadChm, loadWc } from './lib_reel.mjs';
import { gameBuildings, isBat, inside, bbox, ringDist, segD } from './lib_batiments.mjs';
const { SPECIES, dims, sizeClass } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('../js/tree_species.js', import.meta.url), 'utf8')));
const DRY = process.argv.includes('--dry');
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith('--' + k + '=')); return a ? +a.split('=')[1] : d; };
const SP_FOREST = arg('forest', 8.0), P_VERGE = arg('verge', 1.7);   // pas de la grille du couvert dense (m) ; facteur de probabilité des alignements
const road = loadMask('roadmask.bin.gz', 1), kerb = loadMask('kerbmask.bin.gz', 0.5), objm = loadMask('objmask.bin.gz', 0.5), lanes = loadLanes(), inRiver = loadRiver(), WC = loadWc(), CH = loadChm();
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (x, z, k) => { const v = Math.sin(x*12.9898 + z*78.233 + k*37.719)*43758.5453; return v - Math.floor(v); };
const chmMax = (x, z, r) => { let m = 0; for (let a = -r; a <= r; a += 1) for (let b = -r; b <= r; b += 1) { const h = CH.at(x + a, z + b); if (h !== 255 && h > m) m = h; } return m; };
const grid = (K) => { const g = new Map(); return { add(x, z, o) { const k = Math.floor(x/K)*100000 + Math.floor(z/K); (g.get(k) || g.set(k, []).get(k)).push(o); }, near(x, z, r, f) { const a0 = Math.floor((x - r)/K), a1 = Math.floor((x + r)/K), b0 = Math.floor((z - r)/K), b1 = Math.floor((z + r)/K); for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) for (const o of g.get(a*100000 + b) || []) if (f(o)) return true; return false; } }; };

// ---------- 0) entrées ----------
const tiles = new Map(); for (const m of man.tiles) { const t = readTile(m.ix, m.iz); if (t) tiles.set(m.ix + ',' + m.iz, t); }
const treeIdx = grid(6);   // arbres existants (dalles) + ajoutés : [x, z, R]
let nExist = 0;
for (const t of tiles.values()) {
  for (let k = 0; k < (t.head.nt || 0); k++) { treeIdx.add(t.trees[k*6] + t.ox, t.trees[k*6 + 2] + t.oz, [t.trees[k*6] + t.ox, t.trees[k*6 + 2] + t.oz, t.trees[k*6 + 5]]); nExist++; }
  if (t.secs.tn) { const b = t.secs.tn; for (let k = 0; k < (t.head.ntn || 0); k++) { const x = b.readInt16LE(k*8)*0.05 + t.ox, z = b.readInt16LE(k*8 + 2)*0.05 + t.oz, sb = b.readUInt8(k*8 + 6), d = dims(sb & 15, b.readUInt8(k*8 + 7), x, z, sb >> 4); treeIdx.add(x, z, [x, z, d.R]); nExist++; } } }
const freeR = (x, z, R, f) => !treeIdx.near(x, z, 12, (o) => Math.hypot(o[0] - x, o[1] - z) < f*(Math.min(R, 6) + Math.min(o[2], 6)) + 0.8);
// bâtiments exacts (emprises reconstruites des murs des dalles) en plus du masque solid de 2 m
const BIDX = new Map(); for (const t of tiles.values()) for (const b of gameBuildings(t)) { if (!isBat(b)) continue; const bb = b.bb || (b.bb = bbox(b.ring)); for (let i = Math.floor(bb[0]/40); i <= Math.floor(bb[2]/40); i++) for (let j = Math.floor(bb[1]/40); j <= Math.floor(bb[3]/40); j++) { const k = i*100000 + j; (BIDX.get(k) || BIDX.set(k, []).get(k)).push(b); } }
const inMesh = (x, z, m) => (BIDX.get(Math.floor(x/40)*100000 + Math.floor(z/40)) || []).some(b => inside(x, z, b.ring) || ringDist(x, z, b.ring) < m);
// murs de clôture (js/murs.js : data/murs_osm.json, polylignes p = [x, z, x, z...])
const wallIdx = grid(12); { const m = JSON.parse(fs.readFileSync(new URL('murs_osm.json', D))); for (const w of m.murs) { const p = w.p; for (let i = 2; i < p.length; i += 2) { const sg = [p[i - 2], p[i - 1], p[i], p[i + 1]], L = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]), n = Math.max(1, Math.ceil(L/6)); for (let k = 0; k <= n; k++) wallIdx.add(sg[0] + (sg[2] - sg[0])*k/n, sg[1] + (sg[3] - sg[1])*k/n, sg); } } for (const g of m.portails || []) wallIdx.add(g.x, g.z, [g.x, g.z, g.x, g.z]); }
const nearWall = (x, z, d) => wallIdx.near(x, z, d + 12, (s) => segD(x, z, s[0], s[1], s[2], s[3]) < d);
// stations-service (emprise d'environ 28 x 24 m autour de placement.cx, cz) et monuments (boîtes du GLB data/landmarks.glb, marge 5 m)
const stations = []; { const d = JSON.parse(fs.readFileSync(new URL('stations_modeles.json', D))); for (const s of Object.values(d.stations)) if (s.placement) stations.push([s.placement.cx, s.placement.cz]); const sj = JSON.parse(fs.readFileSync(new URL('stations_service.json', D))); for (const s of sj.stations) stations.push([s.x, s.z]); }
const nearStation = (x, z, d) => stations.some(([a, b]) => Math.hypot(a - x, b - z) < d);
const LMB = []; { const b = fs.readFileSync(new URL('landmarks.glb', D)), jl = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + jl).toString());
  for (const n of g.nodes) { if (n.mesh === undefined) continue; let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const p of g.meshes[n.mesh].primitives) { const a = g.accessors[p.attributes.POSITION]; for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], a.min[i]); mx[i] = Math.max(mx[i], a.max[i]); } }
    const tr = n.translation || [0, 0, 0], sc = n.scale || [1, 1, 1]; LMB.push([tr[0] + mn[0]*sc[0], tr[2] + mn[2]*sc[2], tr[0] + mx[0]*sc[0], tr[2] + mx[2]*sc[2]]); } }
const inLM = (x, z, m) => LMB.some(([a, b, c, d]) => x > a - m && x < c + m && z > b - m && z < d + m);
// feux et panneaux, carrefours
const sigs = grid(30), signs = grid(30); { for (const s of JSON.parse(fs.readFileSync(new URL('signals.json', D)))) sigs.add(s.x, s.z, [s.x, s.z]); for (const s of JSON.parse(fs.readFileSync(new URL('signs.json', D)))) signs.add(s[0], s[1], [s[0], s[1]]); }
const junc = grid(30); { const g = JSON.parse(fs.readFileSync(new URL('graph.json', D))); const deg = new Map(); for (const e of g.edges) for (const n of [e[1], e[2]]) deg.set(n, (deg.get(n) || 0) + 1); g.nodes.forEach((n, i) => { if ((deg.get(i) || 0) >= 5) junc.add(n[0], n[1], [n[0], n[1]]); }); }   // degré >= 5 : au moins 3 routes (chaque tronçon compte 2 fois)
const nearPt = (G, x, z, d) => G.near(x, z, d, (o) => Math.hypot(o[0] - x, o[1] - z) < d);
const ring8 = (x, z, r, f) => { if (f(x, z)) return true; for (let k = 0; k < 8; k++) { const a = k*0.7854; if (f(x + Math.cos(a)*r, z + Math.sin(a)*r) || f(x + Math.cos(a)*r*0.5, z + Math.sin(a)*r*0.5)) return true; } return false; };
const tileOf = (x, z) => tiles.get(Math.floor((x - TX0)/T) + ',' + Math.floor((z - TZ0)/T));
/** position valide pour un tronc de rayon tr ? renvoie y (sol) ou null. verge = alignement le long d'une route : marges plus grandes (route, panneaux, feux, carrefours). */
function base(x, z, tr, H, verge) {
  const tl = tileOf(x, z); if (!tl) return null; if (x - tl.ox < 3 || x - tl.ox > 247 || z - tl.oz < 3 || z - tl.oz > 247) return null;
  const sd = verge ? 2.4 : 1.8;
  if (solid(x, z) || inMesh(x, z, 1.2 + tr) || ring8(x, z, sd + tr, solid) || ring8(x, z, 1.5 + tr, (p, q) => road.get(p, q)) || ring8(x, z, 0.9 + tr, (p, q) => objm.get(p, q)) || ring8(x, z, 0.6, (p, q) => kerb.get(p, q)) || inRiver(x, z)) return null;
  if (verge && ring8(x, z, 3.0, (p, q) => road.get(p, q))) return null;
  const g = ground(x, z), y = terrainY(x, z) ?? g; if (y === null || (g !== null && Math.abs(y - g) > 1.2)) return null;
  const dk = deck(x, z); if (dk !== null && g !== null && dk > g + 1) return null; if (surfaces(x, z).some(s => s.k === 12 && s.y > y + 0.3 && s.y < y + H)) return null;
  const ln = lanes.nearest(x, z, false, 14); if (ln && ln.d < 3.4 + tr + (verge ? 0.8 : 0)) return null;
  if (lanes.nearest(x, z, true, 9)) { const lu = lanes.nearest(x, z, true, 9); if (lu && lu.d < 7) return null; }   // sous un pont / une rampe : pas d'arbre
  if (nearWall(x, z, 1.8 + tr) || nearStation(x, z, 26) || inLM(x, z, 6)) return null;
  if (nearPt(sigs, x, z, verge ? 18 : 7) || nearPt(signs, x, z, verge ? 9 : 3.5)) return null; if (verge && nearPt(junc, x, z, 24)) return null;
  return y;
}
// ---------- 1) bosquets relevés à l'œil sur la vue satellite (Cité administrative) : [nom, polygone [x, z]..., densité relative, espèces] ----------
const BOSQUETS = JSON.parse(fs.readFileSync(new URL('arbres_supp_bosquets.json', import.meta.url))).bosquets;
const pip = (x, z, poly) => inside(x, z, poly);

// ---------- 2) génération ----------
const NEW = [], cnt = {}, bySp = new Array(SPECIES.length).fill(0), pickMix = (u, mix) => { let a = 0; for (const [sp, w] of mix) { a += w; if (u < a) return sp; } return mix[mix.length - 1][0]; };
const MIX_FOREST = [[3, .45], [4, .15], [7, .06], [5, .05], [8, .07], [0, .07], [1, .06], [2, .05], [3, .04]];
const MIX_BERGE = [[3, .36], [5, .26], [8, .12], [4, .1], [7, .06], [1, .05], [0, .05]];
const MIX_VERGE = [[4, .5], [3, .18], [7, .08], [8, .08], [0, .06], [1, .05], [2, .05]];
const sizeCls = (u, v) => u < 0.15 ? 2 + ((v*2) | 0) : u > 0.92 ? 7 : 4 + ((v*3) | 0);   // quelques petits, beaucoup de moyens, quelques grands
function put(x, z, sp, cls, src, prio, opt = {}) {
  const S = SPECIES[sp], tr = S.tr, seed0 = 100 + (NEW.length % 150), d = dims(sp, seed0, x, z, cls), R = d.R, H = d.th + d.ch; let got = null;
  for (let rr = 0; rr <= (opt.shift ?? 1.5) && !got; rr += 1.5) for (let a = 0; a < (rr ? 6 : 1) && !got; a++) { const ang = a*1.0472 + rr*2.1, px = x + Math.cos(ang)*rr, pz = z + Math.sin(ang)*rr; const y = base(px, pz, tr, Math.max(H*0.5, 3), !!opt.verge); if (y !== null && freeR(px, pz, R, opt.f ?? 0.5)) got = { x: px, z: pz, y }; }
  if (!got) return false; const qx = Math.round(got.x/0.05)*0.05, qz = Math.round(got.z/0.05)*0.05; if (solid(qx, qz) || ring8(qx, qz, 1.0, (p, q) => road.get(p, q))) return false;
  NEW.push({ x: got.x, z: got.z, y: got.y, sp, cls, src, prio }); treeIdx.add(got.x, got.z, [got.x, got.z, R]); bySp[sp]++; cnt[src] = (cnt[src] || 0) + 1; return true;
}
const X0 = -2480, X1 = 2780, Z0 = -2880, Z1 = 2780;
const nearRiver = (x, z, r) => [[r, 0], [-r, 0], [0, r], [0, -r], [r*.7, r*.7], [-r*.7, r*.7], [r*.7, -r*.7], [-r*.7, -r*.7]].some(([a, b]) => inRiver(x + a, z + b));
const wcFrac = (x, z) => { let n = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (WC.at(x + a*10, z + b*10) === 10) n++; return n/25; };

// 2a) couvert dense : classe « arbres » de WorldCover là où les dalles et la canopée n'ont pas d'arbre
{ const r = rng(20261224);
  const un = (px, pz, dMul, pass) => { const w = WC.at(px, pz), u = r(), v = r(), s = r(); if (w !== 10) return;
    const f = wcFrac(px, pz), dens = Math.min(1, 0.18 + 0.95*f*f + (f > 0.6 ? 0.15 : 0))*dMul; if (u > dens) return;
    if (chmMax(px, pz, 2) >= 2.5) return;   // la canopée réelle y a déjà un arbre (dalle)
    const berge = nearRiver(px, pz, 45); let sp = pickMix(v, berge ? MIX_BERGE : MIX_FOREST); if (s < 0.1) sp = 9;
    put(px, pz, sp, sp === 9 ? 0 : sizeCls(r(), r()), (berge ? 'couvert_berge' : 'couvert_dense') + pass, r()*0.5, { shift: 2, f: f > 0.7 ? 0.42 : 0.5 }); };
  for (let x = X0; x < X1; x += SP_FOREST) for (let z = Z0; z < Z1; z += SP_FOREST) un(x + (r() - 0.5)*SP_FOREST*0.9, z + (r() - 0.5)*SP_FOREST*0.9, 1, '');
  // cœur de bois (au moins 70 % de pixels « arbres » alentour) : seconde grille décalée = couvert continu comme sur la vue satellite
  for (let x = X0 + SP_FOREST/2; x < X1; x += SP_FOREST) for (let z = Z0 + SP_FOREST/2; z < Z1; z += SP_FOREST) { const px = x + (r() - 0.5)*SP_FOREST*0.9, pz = z + (r() - 0.5)*SP_FOREST*0.9; if (wcFrac(px, pz) >= 0.6) un(px, pz, 0.9, '_coeur'); else { r(); r(); r(); } } }

// 2b) alignements d'avenue : bas-côtés des routes principales (rang >= 3 ; rang 2 seulement en quartier vert)
{ const E = loadEdges(), r = rng(31415); const seen = grid(8); globalThis.DBGV = { cand: 0, noverge: 0, dedup: 0, proba: 0, put: 0 };
  for (const e of E) { if (e.noCar || e.level || e.bridge || e.rank < 2 || e.pts.length < 2) continue;
    let carry = 5 + r()*8;
    for (let i = 0; i + 1 < e.pts.length; i++) { const [ax, az] = e.pts[i], [bx, bz] = e.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue; const tx = (bx - ax)/L, tz = (bz - az)/L;
      if (carry >= L) { carry -= L; continue; } let s = carry; for (;;) { const cx = ax + tx*s, cz = az + tz*s;
        for (const sd of [-1, 1]) { const nx = -tz*sd, nz = tx*sd; let d = 1.0; while (d < 18 && ring8(cx + nx*d, cz + nz*d, 0.6, (p, q) => road.get(p, q))) d += 0.5; if (d >= 18) { DBGV.noverge++; continue; } DBGV.cand++;
          const off = d + 3.4 + r()*0.8, x = cx + nx*off, z = cz + nz*off; if (seen.near(x, z, 7, (o) => Math.hypot(o[0] - x, o[1] - z) < 7)) { DBGV.dedup++; continue; }
          const g = wcFrac(x, z) + (chmMax(x, z, 12) >= 3 ? 0.3 : 0) + (WC.at(x, z) === 10 ? 0.3 : 0) + (WC.at(x, z) === 30 || WC.at(x, z) === 20 ? 0.12 : 0);
          const p = (e.rank >= 4 ? 0.55 : e.rank === 3 ? 0.42 : 0.18) * Math.min(1.6, 0.35 + g*1.3) * P_VERGE; if (r() > p) { DBGV.proba++; continue; }
          const sp = pickMix(r(), MIX_VERGE); if (put(x, z, sp, sizeCls(r(), r()), 'avenue', 1 + r()*0.5, { shift: 1.5, verge: true, f: 0.6 })) { seen.add(x, z, [x, z]); DBGV.put++; } } s += 12 + r()*5; if (s >= L) { carry = s - L; break; } } } } }

// 2c) bosquets relevés à l'œil (Cité administrative et abords) : grille jittérée dans chaque polygone
{ const r = rng(777001); for (const B of BOSQUETS) { const poly = B.poly, bb = bbox(poly), sp0 = B.pas || 8.5;
  for (let x = bb[0]; x < bb[2]; x += sp0) for (let z = bb[1]; z < bb[3]; z += sp0) { const px = x + (r() - 0.5)*sp0*0.9, pz = z + (r() - 0.5)*sp0*0.9; if (!pip(px, pz, poly)) continue; const u = r(), v = r(), s = r(); if (u > (B.dens ?? 0.8)) continue;
    let sp = pickMix(v, B.mix.map(([a, w]) => [a, w])); if (s < (B.arbustes ?? 0.06)) sp = 9; put(px, pz, sp, sp === 9 ? 0 : sizeCls(r(), r()), 'bosquet_releve', 0.4 + r()*0.4, { shift: 2, f: B.f ?? 0.5 }); } } }

// ---------- 3) écriture ----------
const perTile = new Map(); for (const a of NEW) { const tl = tileOf(a.x, a.z), k = tl.ix + ',' + tl.iz; (perTile.get(k) || perTile.set(k, []).get(k)).push(a); }
const recs = [], idx = []; let start = 0;
for (const [k, list] of [...perTile].sort((a, b) => a[0].localeCompare(b[0]))) { const tl = tiles.get(k); list.sort((a, b) => b.prio - a.prio || a.x - b.x); list.forEach((a, i) => { a.seed = Math.min(255, Math.floor(256*(i + 0.5)/list.length)); });
  // les alignements (prio 1 à 1,5) passent en premier ; le reste est dans l'ordre aléatoire de la priorité (répartition régulière à chaque palier de qualité)
  const buf = Buffer.alloc(list.length*8); list.forEach((a, i) => { buf.writeInt16LE(Math.round((a.x - tl.ox)/0.05), i*8); buf.writeInt16LE(Math.round((a.z - tl.oz)/0.05), i*8 + 2); buf.writeInt16LE(Math.round(a.y/0.01), i*8 + 4); buf.writeUInt8(a.sp | (a.cls << 4), i*8 + 6); buf.writeUInt8(a.seed, i*8 + 7); });
  recs.push(buf); idx.push([tl.ix, tl.iz, start, list.length]); start += list.length; }
const head = Buffer.from(JSON.stringify({ v: 1, n: NEW.length, tiles: idx, sources: ['ESA WorldCover 10 m 2021 (CC BY 4.0)', 'Meta/WRI canopy height 2024 (CC BY 4.0)', 'OpenStreetMap (ODbL)', 'releve visuel sur la vue satellite fournie par l\'utilisateur'] })), hb = Buffer.alloc(4); hb.writeUInt32LE(head.length);
const out = zlib.gzipSync(Buffer.concat([hb, head, ...recs]), { level: 9 });
const rep = { date: new Date().toISOString(), existants: nExist, ajoutes: NEW.length, par_source: cnt, par_espece: Object.fromEntries(SPECIES.map((s, i) => [s.name, bySp[i]])), dalles: idx.length, octets_gz: out.length, parametres: { SP_FOREST, P_VERGE }, alignements: globalThis.DBGV };
console.log(DRY ? 'SIMULATION' : 'ÉCRIT', JSON.stringify(rep, null, 1));
if (!DRY) { fs.writeFileSync(new URL('arbres_supp.bin.gz', D), out); fs.writeFileSync(new URL('arbres_supp_stats.json', D), JSON.stringify(rep, null, 1)); }
