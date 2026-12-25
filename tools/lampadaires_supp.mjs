// Lampadaires SUPPLÉMENTAIRES de Bamako (sans toucher aux dalles) : fichier séparé data/lampadaires_supp.json, lu à l'exécution par js/solar_lamps.js
// (même modèle que les lampadaires solaires, mêmes spots de nuit, collision de poteau). Déterministe et relançable.
//  Pourquoi : les dalles ne contiennent que 467 lampadaires pour toute la ville (surtout autour des ponts et de quelques avenues) ; la vraie ville en a beaucoup plus.
//  Sources : (1) les lampadaires d'OpenStreetMap (highway=street_lamp / man_made=street_lamp : data local blosm_data/osm + blosm_data/osm_lampadaires/, tools/osm_fetch_lampadaires.mjs),
//            posés tels quels (calés au bord de route libre le plus proche) ;
//            (2) les grandes routes du graphe du jeu (rang >= 3, au sol ; routes éclairées dans la réalité) : un lampadaire tous les ~38 m, en alternant les côtés, là où il n'y en a pas déjà.
//  Interdits : chaussée, voie, bordure, objets au sol, bâtiments, murs de clôture (data/murs_osm.json), troncs d'arbres (dalles + arbres supplémentaires), stations-service, monuments, fleuve,
//  ponts / rampes (les ponts du Niger ont déjà leurs mâts), abords immédiats des feux et panneaux.
//  Sortie : data/lampadaires_supp.json = { v, n, lamps: [[x, z, y, cap, source]...] } (cap = angle en degrés du bras, en travers de la route) ; rapport data/lampadaires_supp_stats.json.
// Usage : node tools/lampadaires_supp.mjs [--dry] [--pas=38]
import fs from 'fs'; import zlib from 'zlib';
import { man, TX0, TZ0, T, readTile, solid, surfaces, ground, deck, loadMask, loadLanes, loadRiver, loadEdges, D } from './lib_tuiles_arbres.mjs';
import { gameBuildings, isBat, inside, bbox, ringDist, segD } from './lib_batiments.mjs';
import { proj, loadOsm } from './sens_osm_lib.mjs';
import { readOsm } from './osm_parse.mjs';
const DRY = process.argv.includes('--dry');
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith('--' + k + '=')); return a ? +a.split('=')[1] : d; };
const S = arg('pas', 38), MINR = arg('rang', 2), S2 = arg('pas2', 62);   // rang 3+ (secondaire, primaire, trunk) tous les S m ; rang 2 (tertiaire) tous les S2 m
const road = loadMask('roadmask.bin.gz', 1), kerb = loadMask('kerbmask.bin.gz', 0.5), objm = loadMask('objmask.bin.gz', 0.5), lanes = loadLanes(), inRiver = loadRiver();
const hash = (x, z, k) => { const v = Math.sin(x*12.9898 + z*78.233 + k*37.719)*43758.5453; return v - Math.floor(v); };
const grid = (K) => { const g = new Map(); return { add(x, z, o) { const k = Math.floor(x/K)*100000 + Math.floor(z/K); (g.get(k) || g.set(k, []).get(k)).push(o); }, near(x, z, r, f) { const a0 = Math.floor((x - r)/K), a1 = Math.floor((x + r)/K), b0 = Math.floor((z - r)/K), b1 = Math.floor((z + r)/K); for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) for (const o of g.get(a*100000 + b) || []) if (f(o)) return true; return false; } }; };
const ring8 = (x, z, r, f) => { if (f(x, z)) return true; for (let k = 0; k < 8; k++) { const a = k*0.7854; if (f(x + Math.cos(a)*r, z + Math.sin(a)*r) || f(x + Math.cos(a)*r*0.5, z + Math.sin(a)*r*0.5)) return true; } return false; };

// ---------- 0) entrées ----------
const tiles = new Map(); for (const m of man.tiles) { const t = readTile(m.ix, m.iz); if (t) tiles.set(m.ix + ',' + m.iz, t); }
const tileOf = (x, z) => tiles.get(Math.floor((x - TX0)/T) + ',' + Math.floor((z - TZ0)/T));
// lampadaires déjà dans les dalles (mâts de 8-14 m, comme js/solar_lamps.js) : y compris les mâts de ponts gardés
const EXIST = grid(40), existList = [];
for (const t of tiles.values()) for (let k = 0; k < (t.head.nc || 0); k++) { const r = t.cols[k*5 + 2], hh = t.cols[k*5 + 4] - t.cols[k*5 + 3]; if (r < 0.1 || r > 0.4 || hh < 8 || hh > 14) continue; const x = t.cols[k*5] + t.ox, z = t.cols[k*5 + 1] + t.oz; EXIST.add(x, z, [x, z]); existList.push([x, z]); }
// arbres : dalles + « nouveaux arbres réels » (tn) + arbres supplémentaires (arbres_supp.bin.gz) : on évite les troncs
const trees = grid(6); let nTrees = 0;
for (const t of tiles.values()) {
  for (let k = 0; k < (t.head.nt || 0); k++) { trees.add(t.trees[k*6] + t.ox, t.trees[k*6 + 2] + t.oz, [t.trees[k*6] + t.ox, t.trees[k*6 + 2] + t.oz]); nTrees++; }
  if (t.secs.tn) { const b = t.secs.tn; for (let k = 0; k < (t.head.ntn || 0); k++) { const x = b.readInt16LE(k*8)*0.05 + t.ox, z = b.readInt16LE(k*8 + 2)*0.05 + t.oz; trees.add(x, z, [x, z]); nTrees++; } } }
{ const f = new URL('arbres_supp.bin.gz', D); if (fs.existsSync(f)) { const raw = zlib.gunzipSync(fs.readFileSync(f)), hl = raw.readUInt32LE(0), H = JSON.parse(raw.subarray(4, 4 + hl).toString()), base = 4 + hl;
  for (const [ix, iz, st, n] of H.tiles) { const t = tiles.get(ix + ',' + iz); if (!t) continue; for (let k = 0; k < n; k++) { const o = base + (st + k)*8, x = raw.readInt16LE(o)*0.05 + t.ox, z = raw.readInt16LE(o + 2)*0.05 + t.oz; trees.add(x, z, [x, z]); nTrees++; } } } }
const nearTree = (x, z, d) => trees.near(x, z, d, (o) => Math.hypot(o[0] - x, o[1] - z) < d);
// bâtiments exacts + masque solid ; murs de clôture ; stations-service ; monuments ; feux et panneaux
const BIDX = new Map(); for (const t of tiles.values()) for (const b of gameBuildings(t)) { if (!isBat(b)) continue; const bb = b.bb || (b.bb = bbox(b.ring)); for (let i = Math.floor(bb[0]/40); i <= Math.floor(bb[2]/40); i++) for (let j = Math.floor(bb[1]/40); j <= Math.floor(bb[3]/40); j++) { const k = i*100000 + j; (BIDX.get(k) || BIDX.set(k, []).get(k)).push(b); } }
const inMesh = (x, z, m) => (BIDX.get(Math.floor(x/40)*100000 + Math.floor(z/40)) || []).some(b => inside(x, z, b.ring) || ringDist(x, z, b.ring) < m);
const wallIdx = grid(12); { const m = JSON.parse(fs.readFileSync(new URL('murs_osm.json', D))); for (const w of m.murs) { const p = w.p; for (let i = 2; i < p.length; i += 2) { const sg = [p[i - 2], p[i - 1], p[i], p[i + 1]], L = Math.hypot(sg[2] - sg[0], sg[3] - sg[1]), n = Math.max(1, Math.ceil(L/6)); for (let k = 0; k <= n; k++) wallIdx.add(sg[0] + (sg[2] - sg[0])*k/n, sg[1] + (sg[3] - sg[1])*k/n, sg); } } for (const g of m.portails || []) wallIdx.add(g.x, g.z, [g.x, g.z, g.x, g.z]); }
const nearWall = (x, z, d) => wallIdx.near(x, z, d + 12, (s) => segD(x, z, s[0], s[1], s[2], s[3]) < d);
const stations = []; { const d = JSON.parse(fs.readFileSync(new URL('stations_modeles.json', D))); for (const s of Object.values(d.stations)) if (s.placement) stations.push([s.placement.cx, s.placement.cz]); const sj = JSON.parse(fs.readFileSync(new URL('stations_service.json', D))); for (const s of sj.stations) stations.push([s.x, s.z]); }
const nearStation = (x, z, d) => stations.some(([a, b]) => Math.hypot(a - x, b - z) < d);
const LMB = []; { const b = fs.readFileSync(new URL('landmarks.glb', D)), jl = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + jl).toString());
  for (const n of g.nodes) { if (n.mesh === undefined) continue; let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const p of g.meshes[n.mesh].primitives) { const a = g.accessors[p.attributes.POSITION]; for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], a.min[i]); mx[i] = Math.max(mx[i], a.max[i]); } }
    const tr = n.translation || [0, 0, 0], sc = n.scale || [1, 1, 1]; LMB.push([tr[0] + mn[0]*sc[0], tr[2] + mn[2]*sc[2], tr[0] + mx[0]*sc[0], tr[2] + mx[2]*sc[2]]); } }
const inLM = (x, z, m) => LMB.some(([a, b, c, d]) => x > a - m && x < c + m && z > b - m && z < d + m);
const sigs = grid(30), signs = grid(30); { for (const s of JSON.parse(fs.readFileSync(new URL('signals.json', D)))) sigs.add(s.x, s.z, [s.x, s.z]); for (const s of JSON.parse(fs.readFileSync(new URL('signs.json', D)))) signs.add(s[0], s[1], [s[0], s[1]]); }
const nearPt = (G, x, z, d) => G.near(x, z, d, (o) => Math.hypot(o[0] - x, o[1] - z) < d);
// sol : surface de sol (classes 0, 2, 8) la plus proche de la grille h0 (porte aussi les trottoirs et terre-pleins)
function surfY(x, z) { const g = ground(x, z); const c = surfaces(x, z).filter(s => s.k === 0 || s.k === 2 || s.k === 8); if (!c.length) return g; if (g === null) return c[0].y; let b = null; for (const s of c) { const d = Math.abs(s.y - g); if (!b || d < b.d) b = { y: s.y, d }; } return b.d < 1.2 ? b.y : null; }
/** position valide d'un mât (rayon 0,27 m) ? renvoie y (sol) ou null */
function ok(x, z) {
  const tl = tileOf(x, z); if (!tl) return null; if (x - tl.ox < 3 || x - tl.ox > 247 || z - tl.oz < 3 || z - tl.oz > 247) return null;
  if (solid(x, z) || inMesh(x, z, 1.4) || ring8(x, z, 1.6, solid) || ring8(x, z, 1.2, (p, q) => road.get(p, q)) || ring8(x, z, 0.7, (p, q) => objm.get(p, q)) || ring8(x, z, 0.5, (p, q) => kerb.get(p, q)) || inRiver(x, z)) return null;
  const g = ground(x, z), y = surfY(x, z); if (y === null || g === null || Math.abs(y - g) > 1.2) return null;
  const dk = deck(x, z); if (dk !== null && dk > g + 1) return null; if (surfaces(x, z).some(s => s.k === 12 && s.y > y + 0.3 && s.y < y + 11)) return null;
  const ln = lanes.nearest(x, z, false, 14); if (ln && ln.d < 3.2) return null; const lu = lanes.nearest(x, z, true, 9); if (lu && lu.d < 8) return null;   // sous un pont / une rampe : pas de lampadaire
  if (nearWall(x, z, 1.2) || nearStation(x, z, 24) || inLM(x, z, 5) || nearTree(x, z, 1.5)) return null;
  if (nearPt(sigs, x, z, 6) || nearPt(signs, x, z, 3)) return null;
  return y;
}
// ---------- 1) lampadaires ajoutés ----------
const ADD = [], addIdx = grid(40), cnt = { osm: 0, route: 0, glisses: 0, refuses: 0, trop_pres: 0, sans_bord: 0, echecs: 0, deja_eclaire: 0, carrefour: 0 };
const tooClose = (x, z, d) => EXIST.near(x, z, d, (o) => Math.hypot(o[0] - x, o[1] - z) < d) || addIdx.near(x, z, d, (o) => Math.hypot(o[0] - x, o[1] - z) < d);
function across(x, z, hx, hz) {   // direction en travers de la route (bras) : perpendiculaire au cap de la route ; angle du bras du modèle = atan2(dx, dz)
  const nx = -hz, nz = hx; return Math.round(Math.atan2(nx, nz)*180/Math.PI*10)/10; }
function add(x, z, y, cap, src, road_, hx = 1, hz = 0) { ADD.push({ x, z, y, cap, src, road: road_, hx, hz }); addIdx.add(x, z, [x, z]); cnt[src]++; }

// 1a) OpenStreetMap : lampadaires cartographiés (posés au plus près, jamais en double d'un lampadaire des dalles à moins de 10 m)
const osmPts = []; {
  const O = readOsm(); for (const [id, tags] of O.tagged) { if (tags.highway === 'street_lamp' || tags.man_made === 'street_lamp') { const ll = O.nodes.get(id); if (ll) osmPts.push(proj(ll)); } }
  const dir = 'C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/osm_lampadaires/'; if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) { if (!f.startsWith('lampes_')) continue; for (const e of JSON.parse(fs.readFileSync(dir + f, 'utf8')).elements || []) if (e.type === 'node') osmPts.push(proj([e.lat, e.lon])); }
  const seen = grid(3), uniq = []; for (const p of osmPts) { if (seen.near(p[0], p[1], 3, (o) => Math.hypot(o[0] - p[0], o[1] - p[1]) < 3)) continue; seen.add(p[0], p[1], p); uniq.push(p); } osmPts.length = 0; osmPts.push(...uniq); }
const edges = loadEdges().filter(e => !e.noCar && !e.level && !e.bridge && e.rank >= MINR && e.pts.length >= 2);
const eg = grid(24); edges.forEach((e, i) => { for (let k = 0; k + 1 < e.pts.length; k++) { const [ax, az] = e.pts[k], [bx, bz] = e.pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)/12)); for (let j = 0; j <= n; j++) eg.add(ax + (bx - ax)*j/n, az + (bz - az)*j/n, [i, k]); } });
function nearEdge(x, z, R) { let best = null; eg.near(x, z, R, (o) => { const e = edges[o[0]], k = o[1], d = segD(x, z, e.pts[k][0], e.pts[k][1], e.pts[k + 1][0], e.pts[k + 1][1]); if (d < R && (!best || d < best.d)) best = { d, e, k }; return false; }); return best; }
for (const [px, pz] of osmPts) {
  if (px < -2480 || px > 2780 || pz < -2880 || pz > 2780) continue; if (EXIST.near(px, pz, 10, (o) => Math.hypot(o[0] - px, o[1] - pz) < 10) || addIdx.near(px, pz, 8, (o) => Math.hypot(o[0] - px, o[1] - pz) < 8)) { cnt.trop_pres++; continue; }
  let got = null; for (let rr = 0; rr <= 6 && !got; rr += 1.5) for (let a = 0; a < (rr ? 8 : 1) && !got; a++) { const ang = a*0.7854, x = px + Math.cos(ang)*rr, z = pz + Math.sin(ang)*rr, y = ok(x, z); if (y !== null) got = { x, z, y }; }
  if (!got) { cnt.refuses++; continue; }
  const ne = nearEdge(got.x, got.z, 25); let cap = 0, rd = '', hxo = 1, hzo = 0; if (ne) { const [ax, az] = ne.e.pts[ne.k], [bx, bz] = ne.e.pts[ne.k + 1], L = Math.hypot(bx - ax, bz - az) || 1; hxo = (bx - ax)/L; hzo = (bz - az)/L; cap = across(got.x, got.z, hxo, hzo); }
  add(got.x, got.z, got.y, cap, 'osm', rd, hxo, hzo);
}
// 1b) grandes routes : un lampadaire tous les ~S m, côtés alternés, glissement de +-4/8 m si la place est prise
const E = edges.slice().sort((a, b) => b.rank - a.rank || a.id - b.id); let side = 1;
const SPA = (e) => e.rank >= 3 ? S : S2;
for (const e of E) {
  const SS = SPA(e); let carry = hash(e.pts[0][0], e.pts[0][1], 3)*SS*0.8 + 4;
  for (let i = 0; i + 1 < e.pts.length; i++) { const [ax, az] = e.pts[i], [bx, bz] = e.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue; const tx = (bx - ax)/L, tz = (bz - az)/L;
    if (carry >= L) { carry -= L; continue; } let s = carry;
    for (;;) { let done = false;
      for (const slide of [0, 4, -4, 8, -8]) { if (done) break; const ss = s + slide; if (ss < 0 || ss > L) continue; const cx = ax + tx*ss, cz = az + tz*ss;
        for (const sd of [side, -side]) { const nx = -tz*sd, nz = tx*sd; let d = 1.0; while (d < 16 && ring8(cx + nx*d, cz + nz*d, 0.8, (p, q) => road.get(p, q))) d += 0.5; if (d >= 16) { cnt.sans_bord++; continue; }
          for (let off = d + 0.6; off <= d + 7.5; off += 0.6) { const x = cx + nx*off, z = cz + nz*off; if (tooClose(x, z, SS*0.62)) { cnt.deja_eclaire++; done = true; break; } const y = ok(x, z); if (y === null) continue; add(x, z, y, across(x, z, tx, tz), 'route', e.id, tx, tz); if (slide) cnt.glisses++; side = -side; done = true; break; }
          if (done) break; } }
      if (!done) cnt.echecs++; s += SS; if (s >= L) { carry = s - L; break; } } } }
// 1c) carrefours importants (3 routes ou plus dont une de rang >= 3) : 1 a 3 lampadaires sur les angles, bras tournés vers le centre
{ const g = JSON.parse(fs.readFileSync(new URL('graph.json', D))), deg = new Map(), mr = new Map(); for (const m of g.edges) { if (m[15] === 1) continue; for (const n of [m[1], m[2]]) { deg.set(n, (deg.get(n) || 0) + 1); mr.set(n, Math.max(mr.get(n) || 0, m[8])); } }
  g.nodes.forEach((nd, i) => { if ((deg.get(i) || 0) < 5 || (mr.get(i) || 0) < 3 || nd[2]) return; const [cx, cz] = nd; let n = 0, a0 = hash(cx, cz, 9)*Math.PI*2;
    for (let k = 0; k < 8 && n < 3; k++) for (const r of [9, 12, 16]) { const an = a0 + k*0.7854, x = cx + Math.cos(an)*r, z = cz + Math.sin(an)*r; if (tooClose(x, z, 20)) continue; const y = ok(x, z); if (y === null) continue; add(x, z, y, Math.round(Math.atan2(cx - x, cz - z)*180/Math.PI*10)/10, 'carrefour', '', 1, 0); n++; break; } }); }
console.log('lampadaires des dalles :', existList.length, '| arbres évités :', nTrees, '| points OSM :', osmPts.length, '| ajoutés :', ADD.length, JSON.stringify(cnt));

// ---------- 2) rapport : noms des rues (OpenStreetMap, calage du jeu) ----------
// repères connus (js/main.js PLACES + LANDMARKS) pour nommer les zones sans route OSM dans l'extrait local (périphérie)
const REP = [['Monument de la Paix', -844, 854], ['Grand Marché', 656, -586], ['Monument de l\'Indépendance', -183, 212], ['Tour BCEAO', 510, 705], ['Cathédrale', 377, -520], ['Grande Mosquée', 1058, -880], ['Stade Modibo Keïta', 1059, -2342], ['Palais de la Culture', 1315, 1636], ['Azalaï Hôtel', -523, 1091], ['Radisson Collection', -1263, 1077], ['Cité Administrative', -768, 1170], ['Hôtel de l\'Amitié', 1034, 86], ['Hôtel Libya', 1060, 511], ['Gare de Bamako', 437, -1040], ['CHU Gabriel Touré', 660, -1353], ['Musée National', 378, -2172], ['Assemblée Nationale', 1016, -1046], ['CICB', -300, 984]];
const secteur = (x, z) => { let b = null; for (const [n, a, c] of REP) { const d = Math.hypot(a - x, c - z); if (!b || d < b.d) b = { d, n, a, c }; } const dx = x - b.a, dz = z - b.c, dir = (Math.abs(dz) > 0.4*Math.abs(dx) ? (dz < 0 ? 'nord' : 'sud') : '') + (Math.abs(dx) > 0.4*Math.abs(dz) ? (dx > 0 ? '-est' : '-ouest') : ''); return '(zone sans nom OSM : ' + (b.d < 350 ? 'près de ' : dir.replace(/^-/, '') + ' de ') + b.n + (b.d < 350 ? '' : ', ' + (Math.round(b.d/250)/4) + ' km') + ')'; };
const OSM = loadOsm(), byName = {}, nameAt = (x, z) => { let best = null; for (const sg of OSM.segs) { if (Math.abs(sg.ax - x) > 45 && Math.abs(sg.bx - x) > 45 || Math.abs(sg.az - z) > 45 && Math.abs(sg.bz - z) > 45) continue; const d = segD(x, z, sg.ax, sg.az, sg.bx, sg.bz); if (d > 40) continue; const nm = sg.W.name || sg.W.ref; const sc = d + (nm ? 0 : 14); if (!best || sc < best.sc) best = { sc, W: sg.W }; } return best ? (best.W.name || best.W.ref || '(sans nom : ' + best.W.hw + ')') : secteur(x, z); };
for (const a of ADD) { const n = nameAt(a.x, a.z); const r = byName[n] || (byName[n] = { ajoutes: 0, osm: 0 }); r.ajoutes++; if (a.src === 'osm') r.osm++; }
const names = Object.entries(byName).sort((a, b) => b[1].ajoutes - a[1].ajoutes).slice(0, 40);
// tronçons de grandes routes (rang >= 4 et ponts) à plus de 60 m de tout lampadaire : avant / après
function gaps(withAdd) { const idx = grid(40); for (const p of existList) idx.add(p[0], p[1], p); if (withAdd) for (const a of ADD) idx.add(a.x, a.z, [a.x, a.z]);
  const out = {}; const all = loadEdges().filter(e => !e.noCar && e.rank >= 4 && e.pts.length >= 2);
  for (const e of all) { let run = 0; for (let i = 0; i + 1 < e.pts.length; i++) { const [ax, az] = e.pts[i], [bx, bz] = e.pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L/10)); for (let j = 0; j < n; j++) { const x = ax + (bx - ax)*(j + .5)/n, z = az + (bz - az)*(j + .5)/n; const lit = idx.near(x, z, 45, (o) => Math.hypot(o[0] - x, o[1] - z) < 45); if (!lit) { run += L/n; } else { if (run >= 150) { const k = nameAt(x, z); out[k] = (out[k] || 0) + run; } run = 0; } } } if (run >= 150) { const k = nameAt(e.pts[e.pts.length - 1][0], e.pts[e.pts.length - 1][1]); out[k] = (out[k] || 0) + run; } }
  return Object.entries(out).map(([k, v]) => [k, Math.round(v)]).sort((a, b) => b[1] - a[1]); }
const gAvant = gaps(false), gApres = gaps(true), sum = (g) => g.reduce((a, b) => a + b[1], 0);
console.log('grandes routes (rang >= 4) sans lampadaire à moins de 45 m, tronçons >= 150 m : avant', Math.round(sum(gAvant)), 'm (par sens) | après', Math.round(sum(gApres)), 'm');
console.log('par rue (avant) :', JSON.stringify(gAvant.slice(0, 15))); console.log('par rue (après) :', JSON.stringify(gApres.slice(0, 15)));
console.log('lampadaires ajoutés par rue :', JSON.stringify(names.slice(0, 25)));

// ---------- 3) écriture ----------
const q1 = (v) => Math.round(v*10)/10, q2 = (v) => Math.round(v*100)/100;
const out = { v: 1, n: ADD.length, pas: S, rang_min: MINR, sources: ['OpenStreetMap (ODbL) : lampadaires cartographiés', 'grandes routes du graphe du jeu (OSM), un lampadaire tous les ~' + S + ' m'], lamps: ADD.map(a => [q1(a.x), q1(a.z), q2(a.y), a.cap, a.src === 'osm' ? 1 : a.src === 'carrefour' ? 2 : 0]) };
const rep = { date: new Date().toISOString(), dalles: existList.length, points_osm: osmPts.length, ajoutes: ADD.length, details: cnt, parametres: { S, MINR }, rues_ajoutes: names, grandes_routes_sans_lampadaire_avant: gAvant, grandes_routes_sans_lampadaire_apres: gApres };
console.log(DRY ? 'SIMULATION' : 'ÉCRIT', ADD.length, 'lampadaires');
if (!DRY) { fs.writeFileSync(new URL('lampadaires_supp.json', D), JSON.stringify(out)); fs.writeFileSync(new URL('lampadaires_supp_stats.json', D), JSON.stringify(rep, null, 1)); }
