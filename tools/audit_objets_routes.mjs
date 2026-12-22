// Audit (lecture seule) des objets des dalles : arbres (t.trees), poteaux/colonnes (t.cols) et gros objets du décor (murs, clôtures... triangles verticaux du maillage).
// Détecte : sur la chaussée / une voie carrossable (graphe de voies + roadmask), dans un bâtiment (grille solid 2 m), dans le fleuve, dans un mur (objmask),
// sous un tablier de pont, flottants ou enterrés (vraie surface du décor sous l'arbre, pas seulement la grille h0 : classes 0/2/8), doublons / empilés.
// NE MODIFIE AUCUNE donnée. Usage : node tools/audit_objets_routes.mjs [--tag=avant|apres]  → data/audit_objets_routes.json (clé = tag)
// (les lampadaires t.lamps sont des points de lumière en bout de bras, au-dessus de la chaussée : ils ne sont pas des obstacles et ne sont pas audités.)
import fs from 'fs'; import { fileURLToPath } from 'url';
import { man, readTile, tileAt, ground, deck, solid, surfaces, supportOf, loadMask, loadLanes, loadRiver, D } from './lib_tuiles_arbres.mjs';
const { SPECIES, dims } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('../js/tree_species.js', import.meta.url), 'utf8')));   // espèces des nouveaux arbres (section tn)
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const TAG = arg('tag', 'avant');
export const road = loadMask('roadmask.bin.gz', 1), objm = loadMask('objmask.bin.gz', 0.5), lanes = loadLanes(), inRiver = loadRiver();
export const LANE_HALF = 1.45, TRUNK = 0.28, TOL = 0.7;   // demi-largeur de passage d'une voiture, rayon de tronc (world.forColliders), tolérance de hauteur
/** diagnostic d'un objet vertical posé en (x,y,z) de rayon r, hauteur totale H (pour le test « sous tablier ») */
export function classify(x, y, z, r, H = 0) {
  const flags = [], dk = deck(x, z), g = ground(x, z); let sup = supportOf(x, z, y); if (sup && sup.d > 3) sup = null; if (!sup && g !== null) sup = { y: g, k: -1, d: Math.abs(g - y) };   // pas de triangle de sol sous l'objet : on se rabat sur la grille h0
  const bridgeAbove = dk !== null && g !== null && dk > g + 1.0, onDeck = bridgeAbove && y >= dk - 1.0, under = bridgeAbove && !onDeck;
  const ln = lanes.nearest(x, z, !!onDeck, 40); const dLane = ln ? ln.d : null;
  if (ln && ln.d < LANE_HALF + r) flags.push('sur_voie');
  if (!under && !onDeck && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => road.get(x + a, z + b))) flags.push('sur_chaussee');
  if (solid(x, z)) flags.push('dans_batiment'); if (inRiver(x, z)) flags.push('dans_fleuve'); if (objm.get(x, z)) flags.push('dans_mur_clotures');
  if (under && H > 0 && y + H > dk - 0.3) flags.push('sous_tablier');
  if (H > 0 && !onDeck && surfaces(x, z).some(s => s.k === 12 && s.y > y + 0.3 && s.y < y + H)) flags.push('dans_pont');   // une rampe / un tablier / un remblai de pont (classe 12) coupe l'arbre
  let dy = null; if (!onDeck) { if (!sup) flags.push('sans_sol'); else { dy = y - sup.y; if (dy > TOL) flags.push('flottant'); else if (dy < -TOL) flags.push('enterre'); } }
  return { flags, dLane, dy, g, supY: sup ? sup.y : null };
}
const S = { total: { arbres: 0, cols: 0 }, flags: {}, tiles: {}, worst: {}, doublons: { arbres_doublons_lt1m: 0, arbres_empiles_lt03m: 0, arbres_sur_poteau_lt05m: 0, arbres_collines_lt1_2m_entre_eux: 0 }, dist: { 'arbres_0_1.5m_de_la_voie': 0, '1.5_3': 0, '3_6': 0, '6_plus': 0 } };
const worst = (cat, o) => (S.worst[cat] || (S.worst[cat] = [])).push(o);
const man_t = man.tiles; const treeAll = [], colAll = [];
// objets du décor cuits dans le maillage (murs, clôtures, étals, poteaux... : triangles verticaux d'au moins 0,7 m, posés au sol) dont le pied tombe à moins de 1 m de l'axe d'une voie carrossable au sol
// (hors tablier) : la voiture les traverserait (le masque objmask est effacé sur la chaussée). Rapport seulement : ces objets font partie du maillage, ils ne sont pas déplacés par les outils arbres.
const SKIPC = new Set([2, 3, 4, 6, 7, 8, 9]), decorCells = new Set();
function scanDecor(t, tn, bump) {
  const n = t.head.n; if (!n || !t.secs.pos || !t.secs.col || !t.h0) return; const q = new Int16Array(t.secs.pos.buffer.slice(t.secs.pos.byteOffset, t.secs.pos.byteOffset + n*6)), C = t.secs.col, qs = t.head.qs;
  for (let i = 0; i + 2 < n; i += 3) { if (SKIPC.has(C[i*4 + 3])) continue; const P = [0, 1, 2].map(k => [t.ox + q[(i + k)*3]*qs, q[(i + k)*3 + 1]*qs, t.oz + q[(i + k)*3 + 2]*qs]);
    const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2], vx = P[2][0] - P[0][0], vy = P[2][1] - P[0][1], vz = P[2][2] - P[0][2]; const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx, nl = Math.hypot(nx, ny, nz); if (nl < 1e-6 || Math.abs(ny/nl) > 0.3) continue;
    const s = P.slice().sort((a, b) => a[1] - b[1]); if (s[2][1] - s[0][1] < 0.7) continue; const mx = (s[0][0] + s[1][0])/2, mz = (s[0][2] + s[1][2])/2, g = ground(mx, mz); if (g === null || s[0][1] > g + 0.8 || s[0][1] < g - 6) continue;
    const dk = deck(mx, mz); if (dk !== null && dk > g + 1.0) continue; const ln = lanes.nearest(mx, mz, false, 3); if (!ln || ln.d >= 1.0) continue;
    const ck = Math.floor(mx/2)*100000 + Math.floor(mz/2); if (decorCells.has(ck)) continue; decorCells.add(ck); bump('decor:mur_sur_voie'); worst('decor:mur_sur_voie', { tuile: tn, x: +mx.toFixed(1), z: +mz.toFixed(1), h: +(s[2][1] - s[0][1]).toFixed(1), dVoie: +ln.d.toFixed(2) }); }
}
function main() {
  for (const m of man_t) { const t = readTile(m.ix, m.iz); if (!t) continue; const ts = { arbres: 0, cols: 0, flags: {} }, tn = m.ix + '_' + m.iz; const bump = f => { S.flags[f] = (S.flags[f] || 0) + 1; ts.flags[f] = (ts.flags[f] || 0) + 1; };
    const doIt = (kind, x, y, z, r, H, extra) => { const c = classify(x, y, z, r, H); if (kind === 'arbre' && c.dLane !== null) S.dist[c.dLane < 1.5 ? 'arbres_0_1.5m_de_la_voie' : c.dLane < 3 ? '1.5_3' : c.dLane < 6 ? '3_6' : '6_plus']++;
      for (const f of c.flags) { bump(kind + ':' + f); worst(kind + ':' + f, { tuile: tn, x: +x.toFixed(1), z: +z.toFixed(1), y: +y.toFixed(2), sol: c.supY === null ? null : +c.supY.toFixed(2), h0: c.g === null ? null : +c.g.toFixed(2), dVoie: c.dLane === null ? null : +c.dLane.toFixed(2), dy: c.dy === null ? null : +c.dy.toFixed(2), ...extra }); } };
    if (t.trees) for (let k = 0; k < t.head.nt; k++) { const x = t.trees[k*6] + t.ox, y = t.trees[k*6 + 1], z = t.trees[k*6 + 2] + t.oz, H = t.trees[k*6 + 3] + t.trees[k*6 + 4]; ts.arbres++; S.total.arbres++; treeAll.push([x, z, tn]); doIt('arbre', x, y, z, TRUNK, H, { H: +H.toFixed(1), R: +t.trees[k*6 + 5].toFixed(1) }); }
    if (t.secs.tn && t.head.ntn) for (let k = 0; k < t.head.ntn; k++) { const b = t.secs.tn, x = b.readInt16LE(k*8)*0.05 + t.ox, z = b.readInt16LE(k*8 + 2)*0.05 + t.oz, y = b.readInt16LE(k*8 + 4)*0.01, sp = b[k*8 + 6] & 15, seed = b[k*8 + 7], d = dims(sp, seed, x, z, b[k*8 + 6] >> 4), r = Math.max(0.28, SPECIES[sp].tr); ts.arbres++; S.total.arbres++; S.total.arbres_nouveaux = (S.total.arbres_nouveaux || 0) + 1; treeAll.push([x, z, tn]); doIt('arbre', x, y, z, r, d.th + d.ch, { H: +(d.th + d.ch).toFixed(1), R: +d.R.toFixed(1), sp: SPECIES[sp].name }); }   // nouveaux arbres (tools/ajouter_arbres.mjs)
    if (t.cols) for (let k = 0; k < t.head.nc; k++) { const x = t.cols[k*5] + t.ox, z = t.cols[k*5 + 1] + t.oz, r = t.cols[k*5 + 2], y0 = t.cols[k*5 + 3]; ts.cols++; S.total.cols++; colAll.push([x, z]);
      const c = classify(x, y0, z, 0, 0); for (const f of c.flags) if (f === 'sur_voie') { bump('col:' + f); worst('col:' + f, { tuile: tn, x: +x.toFixed(1), z: +z.toFixed(1), y0: +y0.toFixed(2), y1: +t.cols[k*5 + 4].toFixed(1), r: +r.toFixed(2), dVoie: +c.dLane.toFixed(2) }); } }
    scanDecor(t, tn, bump);
    if (Object.keys(ts.flags).length) S.tiles[tn] = ts; }
  // doublons (grille de 3 m)
  const cell = new Map(), key = (x, z) => Math.floor(x/3)*100000 + Math.floor(z/3); treeAll.forEach((a, i) => { const k = key(a[0], a[1]); (cell.get(k) || cell.set(k, []).get(k)).push(i); });
  const ccell = new Map(); colAll.forEach(([x, z]) => { const k = key(x, z); (ccell.get(k) || ccell.set(k, []).get(k)).push([x, z]); });
  treeAll.forEach((a, i) => { let dup = 0, stk = 0, near = 0, pole = false;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const kk = (Math.floor(a[0]/3) + di)*100000 + Math.floor(a[1]/3) + dj; for (const n of cell.get(kk) || []) { if (n === i) continue; const d = Math.hypot(treeAll[n][0] - a[0], treeAll[n][1] - a[1]); if (n < i && d < 1.0) dup++; if (n < i && d < 0.3) stk++; if (d < 1.2) near++; }
      for (const [x, z] of ccell.get(kk) || []) if (Math.hypot(x - a[0], z - a[1]) < 0.5) pole = true; }
    if (dup) { S.doublons.arbres_doublons_lt1m++; worst('arbre_doublon_lt1m', { tuile: a[2], x: +a[0].toFixed(1), z: +a[1].toFixed(1) }); } if (stk) S.doublons.arbres_empiles_lt03m++; if (near) S.doublons.arbres_collines_lt1_2m_entre_eux++; if (pole) { S.doublons.arbres_sur_poteau_lt05m++; worst('arbre_sur_poteau', { tuile: a[2], x: +a[0].toFixed(1), z: +a[1].toFixed(1) }); } });
  const sortKey = (c, o) => c.endsWith('flottant') || c.endsWith('enterre') ? -Math.abs(o.dy || 0) : (o.dVoie ?? 99);
  for (const [c, a] of Object.entries(S.worst)) S.worst[c] = { n: a.length, pires: a.sort((p, q) => sortKey(c, p) - sortKey(c, q)).slice(0, 20) };
  const rep = { genere: new Date().toISOString().slice(0, 10), tag: TAG, parametres: { demi_voie_m: LANE_HALF, rayon_tronc_m: TRUNK, tolerance_hauteur_m: TOL, tuiles: man_t.length, segments_voies: lanes.nseg }, total: S.total, signalements: S.flags, doublons: S.doublons, arbres_distance_a_la_voie: S.dist, par_tuile: S.tiles, pires_cas: S.worst };
  const file = fileURLToPath(new URL('audit_objets_routes.json', D)); let all = {}; try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {} all[TAG] = rep; fs.writeFileSync(file, JSON.stringify(all));
  console.log('Audit', TAG, JSON.stringify({ total: S.total, signalements: S.flags, doublons: S.doublons, distVoie: S.dist }, null, 1)); console.log('→', file, (fs.statSync(file).size/1024).toFixed(0), 'Ko');
}
if (process.argv[1] && process.argv[1].endsWith('audit_objets_routes.mjs')) main();
