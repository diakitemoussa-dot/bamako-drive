// AUDIT des bâtiments (lecture seule) : compare les bâtiments des dalles (data/tiles ou TILES_DIR) aux emprises réelles d'OpenStreetMap et d'Overture Maps
// (et de Google Open Buildings en appui). Rapport : data/audit_batiments.json (ou argument 1). Usage : node tools/audit_batiments.mjs [sortie.json]
// Méthode : on rastérise à 1 m les bâtiments du jeu (identifiant dans une grille) ; pour chaque bâtiment de référence on mesure la part couverte par le jeu,
// le bâtiment du jeu dominant, l'IoU avec lui et le décalage des centres. Inversement, chaque bâtiment du jeu est confronté à la réunion des références.
import fs from 'fs';
import { readTile, tileMesh, allGameBuildings, loadOsmBuildings, loadOverture, loadGoogle, area, centroid, bbox, inside, obb, ground, man, TX0, TZ0, T, loadMask } from './lib_batiments.mjs';
import { fileURLToPath } from 'url'; const out = process.argv[2] || fileURLToPath(new URL('../data/audit_batiments.json', import.meta.url));
const X0 = TX0, Z0 = TZ0, W = man.nx*T, H = man.nz*T, idx = (x, z) => { const i = Math.floor(x - X0), j = Math.floor(z - Z0); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j*W + i; };
const rast = (items, id0 = 1) => { const g = new Int32Array(W*H); items.forEach((b, k) => { const bb = b.bb || (b.bb = bbox(b.ring)); for (let z = Math.floor(bb[1]); z <= bb[3]; z++) for (let x = Math.floor(bb[0]); x <= bb[2]; x++) { if (inside(x + .5, z + .5, b.ring)) { const q = idx(x, z); if (q >= 0) g[q] = k + id0; } } }); return g; };
console.log('lecture des dalles…'); const G = allGameBuildings().filter(b => b.closed && b.ring.length >= 4 && area(b.ring) >= 4); G.forEach(b => { b.A = area(b.ring); b.bb = bbox(b.ring); }); const gridG = rast(G);
const gCount = new Int32Array(G.length + 1); for (let q = 0; q < gridG.length; q++) if (gridG[q]) gCount[gridG[q]]++;
const road = loadMask('roadmask.bin.gz', 1);
// toits plats de tous les bâtiments (y compris ceux dont la boucle de murs n'est pas fermée et que gameBuildings() ne sait pas détourer)
const roofG = new Uint8Array(W*H); { const rt = (a, b, c) => { const d = (b[1] - c[1])*(a[0] - c[0]) + (c[0] - b[0])*(a[1] - c[1]); if (Math.abs(d) < 1e-9) return; for (let z = Math.floor(Math.min(a[1], b[1], c[1])); z <= Math.floor(Math.max(a[1], b[1], c[1])); z++) for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.floor(Math.max(a[0], b[0], c[0])); x++) { const px = x + .5, pz = z + .5, l1 = ((b[1] - c[1])*(px - c[0]) + (c[0] - b[0])*(pz - c[1]))/d, l2 = ((c[1] - a[1])*(px - c[0]) + (a[0] - c[0])*(pz - c[1]))/d; if (l1 >= 0 && l2 >= 0 && 1 - l1 - l2 >= 0) { const q = idx(x, z); if (q >= 0) roofG[q] = 1; } } };
  for (let ix = 0; ix < man.nx; ix++) for (let iz = 0; iz < man.nz; iz++) { const t = readTile(ix, iz); if (!t) continue; const M = tileMesh(t); if (!M) continue; const { P, C, n } = M; for (let i = 0; i < n/3; i++) { if (C[i*12 + 3] !== 0) continue; const o = i*9, y = P[o + 1]; if (Math.abs(P[o + 4] - y) > 0.02 || Math.abs(P[o + 7] - y) > 0.02) continue; const cx = t.ox + (P[o] + P[o + 3] + P[o + 6])/3, cz = t.oz + (P[o + 2] + P[o + 5] + P[o + 8])/3, g = ground(cx, cz); if (g === null || y - g < 2.2) continue; rt([t.ox + P[o], t.oz + P[o + 2]], [t.ox + P[o + 3], t.oz + P[o + 5]], [t.ox + P[o + 6], t.oz + P[o + 8]]); } } }
const OSM = loadOsmBuildings(), OV = loadOverture(), GO = loadGoogle(); for (const L of [OSM, OV, GO]) L.forEach(b => { b.A = area(b.ring); b.bb = bbox(b.ring); });
const inMap = (b) => { const c = centroid(b.ring); return c[0] > X0 + 5 && c[0] < X0 + W - 5 && c[1] > Z0 + 5 && c[1] < Z0 + H - 5; };
const tileOf = (x, z) => Math.floor((x - X0)/T) + '_' + Math.floor((z - Z0)/T);
const per = {}; const P = (k) => per[k] || (per[k] = { tuile: k, jeu: 0, jeuSansRef: 0, osm: 0, osmAbsents: 0, ov: 0, ovAbsents: 0, decal: [], iou: [], hDiffs: [], surRoute: 0, haut: 0 });

/** compare une liste de référence au jeu */
function compare(L, name) {
  const res = { total: 0, absents: 0, partiels: 0, ok: 0, iouMed: 0, decalMed: 0, decalGt3: 0, iouLt05: 0, pires: [] }, ious = [], decs = [];
  for (const b of L) { if (!inMap(b) || b.A < 6) continue; res.total++; const bb = b.bb; let n = 0, cov = 0, rcov = 0; const cnt = new Map();
    for (let z = Math.floor(bb[1]); z <= bb[3]; z++) for (let x = Math.floor(bb[0]); x <= bb[2]; x++) if (inside(x + .5, z + .5, b.ring)) { n++; const q = idx(x, z); const id = q >= 0 ? gridG[q] : 0; if (id) { cov++; cnt.set(id, (cnt.get(id) || 0) + 1); } if (q >= 0 && roofG[q]) rcov++; }
    if (!n) continue; const cv = cov/n; let best = 0, bi = 0; for (const [id, c] of cnt) if (c > best) { best = c; bi = id; }
    const c = centroid(b.ring); const t = P(tileOf(c[0], c[1])); if (name === 'osm') t.osm++; if (name === 'overture') t.ov++;
    if (cv < 0.1 && rcov/n >= 0.3) { res.surToitNonDetoure = (res.surToitNonDetoure || 0) + 1; continue; }
    if (cv < 0.1) { res.absents++; if (name === 'osm') t.osmAbsents++; if (name === 'overture') t.ovAbsents++; res.pires.push({ x: +c[0].toFixed(1), z: +c[1].toFixed(1), aire: +b.A.toFixed(0), type: 'absent', id: b.id || null, nom: b.tags && b.tags.name || null }); continue; }
    if (cv < 0.5) res.partiels++; else res.ok++;
    const g = G[bi - 1], I = best/(b.A + gCount[bi] - best || 1), gc = centroid(g.ring), d = Math.hypot(c[0] - gc[0], c[1] - gc[1]); ious.push(I); decs.push(d); t.iou.push(I); t.decal.push(d); if (I < 0.5) res.iouLt05++; if (d > 3) res.decalGt3++;
    if (I < 0.35 && b.A > 150) res.pires.push({ x: +c[0].toFixed(1), z: +c[1].toFixed(1), aire: +b.A.toFixed(0), type: 'iou ' + I.toFixed(2), decal: +d.toFixed(1), id: b.id || null }); }
  const med = (a) => a.length ? a.slice().sort((p, q) => p - q)[a.length >> 1] : 0; res.iouMed = +med(ious).toFixed(3); res.decalMed = +med(decs).toFixed(2); res.pires.sort((p, q) => q.aire - p.aire); res.pires = res.pires.slice(0, 25); return res;
}
console.log('comparaison…'); const rOsm = compare(OSM, 'osm'), rOv = compare(OV, 'overture'), rGo = compare(GO, 'google');

// jeu vs références (réunion OSM + Overture + Google) ; routes ; hauteurs
const rO = rast([...OSM, ...OV, ...GO]);
const roadHit = (b) => { let n = 0, r = 0; const bb = b.bb; for (let z = Math.floor(bb[1]); z <= bb[3]; z++) for (let x = Math.floor(bb[0]); x <= bb[2]; x++) if (inside(x + .5, z + .5, b.ring)) { n++; if (road.get(x + .5, z + .5)) r++; } return n ? r/n : 0; };
const jeu = { total: G.length, sansReference: 0, surRoute: 0, enterres: 0, flottants: 0, hauteurs: {}, pires: [] }; const hHist = {};
// référence de hauteur : OSM height / building:levels (3,2 m/niveau), Overture height / num_floors
const href = (g) => { const c = centroid(g.ring); let best = null; for (const L of [OSM, OV]) for (const b of L) { if (b.bb[0] > c[0] || b.bb[2] < c[0] || b.bb[1] > c[1] || b.bb[3] < c[1]) continue; if (!inside(c[0], c[1], b.ring)) continue; let h = null; if (b.tags) { if (b.tags.height) h = parseFloat(b.tags.height); else if (b.tags['building:levels']) h = parseFloat(b.tags['building:levels'])*3.2; } else { if (b.h) h = b.h; else if (b.f) h = b.f*3.2; } if (h && h > 1 && h < 400 && !best) best = { h, src: b.src }; } return best; };
// index léger OSM+OV pour href
const refH = [...OSM, ...OV].filter(b => b.tags ? (b.tags.height || b.tags['building:levels']) : (b.h || b.f)); const hd = [];
const HC = 50, hg = new Map(); refH.forEach(b => { for (let a = Math.floor(b.bb[0]/HC); a <= Math.floor(b.bb[2]/HC); a++) for (let c = Math.floor(b.bb[1]/HC); c <= Math.floor(b.bb[3]/HC); c++) { const k = a*100000 + c; (hg.get(k) || hg.set(k, []).get(k)).push(b); } });
const hOf = (g) => { const c = centroid(g.ring); for (const b of hg.get(Math.floor(c[0]/HC)*100000 + Math.floor(c[1]/HC)) || []) { if (!inside(c[0], c[1], b.ring)) continue; let h = null; if (b.tags) { if (b.tags.height) h = parseFloat(b.tags.height); else if (b.tags['building:levels']) h = parseFloat(b.tags['building:levels'])*3.2; } else { if (b.h) h = b.h; else if (b.f) h = b.f*3.2; } if (h && h > 1 && h < 400) return { h, src: b.src }; } return null; };
for (const g of G) { const bb = g.bb; let n = 0, cov = 0; for (let z = Math.floor(bb[1]); z <= bb[3]; z++) for (let x = Math.floor(bb[0]); x <= bb[2]; x++) if (inside(x + .5, z + .5, g.ring)) { n++; const q = idx(x, z); if (q >= 0 && rO[q]) cov++; }
  const c = centroid(g.ring), t = P(tileOf(c[0], c[1])); t.jeu++; const k = Math.round(g.h);
  hHist[k] = (hHist[k] || 0) + 1; if (n && cov/n < 0.2 && g.A > 12) { jeu.sansReference++; t.jeuSansRef++; if (g.A > 80 && jeu.pires.length < 400) jeu.pires.push({ x: +c[0].toFixed(1), z: +c[1].toFixed(1), aire: +g.A.toFixed(0), h: +g.h.toFixed(1), type: 'sans référence' }); }
  const rr = roadHit(g); if (rr > 0.25 && g.A > 10) { jeu.surRoute++; t.surRoute++; if (jeu.pires.length < 800) jeu.pires.push({ x: +c[0].toFixed(1), z: +c[1].toFixed(1), aire: +g.A.toFixed(0), h: +g.h.toFixed(1), type: 'sur route ' + (rr*100).toFixed(0) + ' %' }); }
  { let mn = 1e9; for (const p of g.ring) { const gg = ground(p[0], p[1]); if (gg !== null && gg > -50) mn = Math.min(mn, gg); } if (mn < 1e8) { if (g.ymin > mn + 0.6 && g.ymin - mn < 30) jeu.flottants++; if (g.ymin < mn - 2.0) jeu.enterres++; } }
  const hr = hOf(g); if (hr) { const d = g.h - hr.h; hd.push({ d, ref: hr.h, jeu: g.h, src: hr.src, x: c[0], z: c[1] }); t.hDiffs.push(d); } }
const med = (a) => a.length ? a.slice().sort((p, q) => p - q)[a.length >> 1] : 0;
const adiff = hd.map(e => Math.abs(e.d)); jeu.hauteurs = { comparables: hd.length, ecartAbsMedian: +med(adiff).toFixed(2), ecartMoyenSigne: +(hd.reduce((s, e) => s + e.d, 0)/(hd.length || 1)).toFixed(2), ecartGt3m: adiff.filter(d => d > 3).length, ecartGt6m: adiff.filter(d => d > 6).length, histogrammeHauteurs: hHist,
  pires: hd.sort((p, q) => Math.abs(q.d) - Math.abs(p.d)).slice(0, 20).map(e => ({ x: +e.x.toFixed(0), z: +e.z.toFixed(0), jeu: +e.jeu.toFixed(1), ref: +e.ref.toFixed(1), src: e.src })) };
// toits : aucune donnée de forme de toit dans les sources (OSM : roof:shape absent) -> tous les toits du jeu sont plats
const nosm = OSM.filter(b => b.tags && (b.tags['roof:shape'] || b.tags['roof:material'])).length;
const tuiles = Object.values(per).map(t => ({ tuile: t.tuile, jeu: t.jeu, jeuSansRef: t.jeuSansRef, osm: t.osm, osmAbsents: t.osmAbsents, ov: t.ov, ovAbsents: t.ovAbsents, surRoute: t.surRoute, iouMed: +med(t.iou).toFixed(2), decalMed: +med(t.decal).toFixed(2), hEcartMed: +med(t.hDiffs).toFixed(2) })).sort((a, b) => a.tuile.localeCompare(b.tuile, 'fr', { numeric: true }));
const rapport = { date: new Date().toISOString().slice(0, 10), sources: { osm: OSM.length, overture: OV.length, google: GO.length, osmAvecRoofTags: nosm, osmAvecHauteurOuNiveaux: OSM.filter(b => b.tags.height || b.tags['building:levels']).length, overtureAvecHauteurOuEtages: OV.filter(b => b.h || b.f).length }, jeu, osm: rOsm, overture: rOv, google: rGo, tuiles };
fs.writeFileSync(out, JSON.stringify(rapport, null, 1)); const s = (r) => `${r.total} réf., sous un toit existant non détourable ${r.surToitNonDetoure || 0}, absents ${r.absents} (${(100*r.absents/r.total).toFixed(1)} %), partiels ${r.partiels}, IoU médian ${r.iouMed}, décalage médian ${r.decalMed} m, décalage > 3 m : ${r.decalGt3}, IoU < 0,5 : ${r.iouLt05}`;
console.log('OSM      :', s(rOsm)); console.log('Overture :', s(rOv)); console.log('Google   :', s(rGo)); console.log('Jeu      :', JSON.stringify({ total: jeu.total, sansReference: jeu.sansReference, surRoute: jeu.surRoute, flottants: jeu.flottants, enterres: jeu.enterres })); console.log('Hauteurs :', JSON.stringify({ ...jeu.hauteurs, histogrammeHauteurs: undefined, pires: undefined })); console.log('écrit', out);
