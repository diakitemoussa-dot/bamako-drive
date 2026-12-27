// PHASE B (PROTOTYPE) : murs procéduraux continus de 1,8 m autour des « cours simples » de quelques dalles -> data/murs_b.json (activé seulement avec ?murs=b)
//   node tools/make_murs_cours.mjs [--tuiles 4_11,18_10,6_7] [--marge 2] [--out data/murs_b.json]
// 1. bâtiments du jeu (tools/lib_batiments.mjs : boucles fermées de murs des dalles) de la dalle choisie et des 8 voisines ; regroupement des bâtiments distants de moins de 4 m ;
// 2. « cour simple » = moins de 10 bâtiments et moins de 80 m d'étendue ; enveloppe convexe + marge (arrondie), centroïde dans une dalle choisie ;
// 3. ligne ajustée hors route par tools/lib_murs.mjs fitLine (déplacement vers l'intérieur d'au plus marge - 0,5 m : le mur reste à plus de 0,5 m des maisons) ; sinon la cour N'EST PAS clôturée (comptée) ;
// 4. rejets : mur qui entre dans un bâtiment (> 3 % des échantillons), cour qui chevauche une cour déjà clôturée ;
// 5. un portail fermé du côté de la voie la plus proche, dans la ligne (le mur est ouvert sur 4 m, le portail comble).
import fs from 'fs';
import { gameBuildings, isBat, readTile, man, T, inside, ringDist, bbox } from './lib_batiments.mjs';
import { loadEdges } from './lib_tuiles_arbres.mjs';
import { makeGuard, fitLine, pieces, plen, segD, STEP, H_MUR } from './lib_murs.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const TILES = arg('--tuiles', '4_11,18_10,6_7').split(',').map(s => s.split('_').map(Number)), MARGE = +arg('--marge', '2'), OUT = new URL('../' + arg('--out', 'data/murs_b.json'), import.meta.url);
const G = makeGuard(), GW = 3.6, HALF = GW/2 + 0.2, rd = (v) => Math.round(v*10)/10;
const lanes = loadEdges().filter(e => !e.noCar && e.level !== 1 && !e.bridge);

const hull = (P) => { P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0])*(b[1] - o[1]) - (a[1] - o[1])*(b[0] - o[0]), L = [], U = [];
  for (const p of P) { while (L.length >= 2 && cr(L.at(-2), L.at(-1), p) <= 0) L.pop(); L.push(p); } for (const p of P.slice().reverse()) { while (U.length >= 2 && cr(U.at(-2), U.at(-1), p) <= 0) U.pop(); U.push(p); } return L.slice(0, -1).concat(U.slice(0, -1)); };
const expand = (H, m) => { const R = m/Math.cos(Math.PI/8), pts = []; for (const [x, z] of H) for (let k = 0; k < 8; k++) { const a = (k + 0.5)*Math.PI/4; pts.push([x + Math.cos(a)*R, z + Math.sin(a)*R]); } return hull(pts); };

const stats = { tuiles: {} }, murs = [], portails = [], ignores = [], rings = [];
for (const [tix, tiz] of TILES) {
  const st = stats.tuiles[tix + '_' + tiz] = { batiments: 0, groupes: 0, coursSimples: 0, cloturees: 0, nonCloturees: {}, perimetreM: 0, portails: 0, ruellesSerrees: 0 };
  const bs = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const t = readTile(tix + a, tiz + b); if (!t) continue; for (const x of gameBuildings(t).filter(isBat)) { x.bb = bbox(x.ring); bs.push(x); } }
  const inT = (x, z) => Math.floor((x - man.tx0)/T) === tix && Math.floor((z - man.tz0)/T) === tiz;
  // regroupement (< 4 m)
  const par = bs.map((_, i) => i), find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const cell = new Map(); bs.forEach((b, i) => { for (let a = Math.floor((b.bb[0] - 4)/20); a <= Math.floor((b.bb[2] + 4)/20); a++) for (let c = Math.floor((b.bb[1] - 4)/20); c <= Math.floor((b.bb[3] + 4)/20); c++) { const k = a*100000 + c; (cell.get(k) || cell.set(k, []).get(k)).push(i); } });
  const near = (a, b) => { if (a.bb[0] > b.bb[2] + 4 || b.bb[0] > a.bb[2] + 4 || a.bb[1] > b.bb[3] + 4 || b.bb[1] > a.bb[3] + 4) return false; for (const p of a.ring) if (ringDist(p[0], p[1], b.ring) <= 4) return true; for (const p of b.ring) if (ringDist(p[0], p[1], a.ring) <= 4) return true; return false; };
  for (const list of cell.values()) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) { const i = list[x], j = list[y]; if (find(i) !== find(j) && near(bs[i], bs[j])) par[find(i)] = find(j); }
  const groups = new Map(); bs.forEach((b, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(b); });
  const byCell = (x, z) => cell.get(Math.floor(x/20)*100000 + Math.floor(z/20)) || [];
  for (const g of groups.values()) {
    const pts = g.flatMap(b => b.ring), bb = bbox(pts), cx = pts.reduce((s, p) => s + p[0], 0)/pts.length, cz = pts.reduce((s, p) => s + p[1], 0)/pts.length; if (!inT(cx, cz)) continue;
    st.batiments += g.length; st.groupes++; const ext = Math.hypot(bb[2] - bb[0], bb[3] - bb[1]); if (g.length >= 10 || ext >= 80) continue; st.coursSimples++;
    const no = (why) => { st.nonCloturees[why] = (st.nonCloturees[why] || 0) + 1; };
    const area = g.reduce((s, b) => s + Math.abs(b.ring.reduce((a, p, i, r) => a + (r[(i + 1) % r.length][0] - p[0])*(r[(i + 1) % r.length][1] + p[1]), 0)/2), 0); if (area < 25) { no('bâtiments trop petits (< 25 m²)'); continue; }
    const H = expand(hull(pts), MARGE); const poly = H.concat([H[0]]);
    const f = fitLine(poly, true, G, Math.max(0, MARGE - 0.5)); if (f.bad.length) { no('route trop proche (pas assez de place)'); continue; }
    // le mur ne doit pas entrer dans un bâtiment (les siens ni ceux des voisins)
    let inb = 0; const gi = new Set(g); for (let i = 0; i < f.n; i++) { const x = f.X[i], z = f.Z[i]; const near2 = new Set(); for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const j of byCell(x + a*20, z + c*20)) near2.add(j); let hit = false; for (const j of near2) { const b = bs[j]; if (x >= b.bb[0] - 0.3 && x <= b.bb[2] + 0.3 && z >= b.bb[1] - 0.3 && z <= b.bb[3] + 0.3 && (inside(x, z, b.ring) || ringDist(x, z, b.ring) < 0.3)) { hit = true; break; } } if (hit) inb++; }
    if (inb/f.n > 0.03) { no('le mur couperait des maisons (cour voisine trop proche)'); continue; }
    // chevauchement avec une cour déjà clôturée
    let over = 0; for (let i = 0; i < f.n; i++) for (const r of rings) if (Math.abs(f.X[i] - r.cx) < r.rad && Math.abs(f.Z[i] - r.cz) < r.rad && r.samples.some(q => Math.hypot(q[0] - f.X[i], q[1] - f.Z[i]) < 0.6)) { over++; break; }
    if (over/f.n > 0.03) { no('chevauche une cour déjà clôturée'); continue; }
    const ring = f.X.map((x, i) => [x, f.Z[i]]); rings.push({ cx, cz, rad: ext + 12, samples: ring });
    // portail : échantillon de l'anneau le plus proche d'une voie, loin des coins
    let best = null; for (let i = 0; i < f.n; i++) { const a = ring[(i - 6 + f.n) % f.n], b = ring[(i + 6) % f.n], c = ring[i]; const t1 = Math.atan2(c[1] - a[1], c[0] - a[0]), t2 = Math.atan2(b[1] - c[1], b[0] - c[0]); let d = Math.abs(t2 - t1); if (d > Math.PI) d = 2*Math.PI - d; if (d > 0.25) continue;
      const ln = G.lanes.nearest(c[0], c[1], false, 60); const dl = ln ? ln.d : 1e9; if (!best || dl < best.dl) best = { i, dl, a: t2 }; }
    const per = plen(ring.concat([ring[0]])); st.perimetreM += per; st.cloturees++;
    const id = 'cour' + tix + '_' + tiz + '_' + st.cloturees, k = 1000 + murs.length;
    if (best && per > 14) { const c = ring[best.i], gt = { id, x: rd(c[0]), z: rd(c[1]), a: +best.a.toFixed(3), w: GW, surMur: true }; portails.push(gt); st.portails++;
      // ligne ouverte : de la fin du portail jusqu'à son début (l'ouverture est comblée par le portail)
      const seq = []; for (let q = 0; q < f.n; q++) seq.push(ring[(best.i + q) % f.n]); let a0 = 0; while (a0 < seq.length && Math.hypot(seq[a0][0] - c[0], seq[a0][1] - c[1]) < HALF) a0++; let line = []; for (let q = a0; q < a0 + f.n; q++) { const p = seq[q % f.n]; if (Math.hypot(p[0] - c[0], p[1] - c[1]) < HALF && line.length) break; line.push(p); }
      murs.push({ t: 'cour', c: 0, p: simp(line), k }); }
    else murs.push({ t: 'cour', c: 1, p: simp(ring.concat([ring[0]])), k });
  }
}
function simp(s) { const o = [s[0]]; for (let i = 1; i < s.length - 1; i++) { const a = o.at(-1), b = s[i], c = s[i + 1]; if (segD(b[0], b[1], a[0], a[1], c[0], c[1]) > 0.04) o.push(b); } o.push(s.at(-1)); return o.flatMap(p => [rd(p[0]), rd(p[1])]); }
// ruelles serrées : distance minimale entre murs de cours différentes (< 1,5 m)
let serrees = 0; for (let i = 0; i < rings.length; i++) for (let j = i + 1; j < rings.length; j++) { const A = rings[i], B = rings[j]; if (Math.hypot(A.cx - B.cx, A.cz - B.cz) > A.rad + B.rad) continue; let m = 1e9; for (let a = 0; a < A.samples.length; a += 2) for (let b = 0; b < B.samples.length; b += 2) m = Math.min(m, Math.hypot(A.samples[a][0] - B.samples[b][0], A.samples[a][1] - B.samples[b][1])); if (m < 1.5) serrees++; }
const longueur = murs.reduce((s, m) => { let l = 0; for (let i = 2; i < m.p.length; i += 2) l += Math.hypot(m.p[i] - m.p[i - 2], m.p[i + 1] - m.p[i - 1]); return s + l; }, 0);
stats.longueurMursM = Math.round(longueur); stats.cours = rings.length; stats.portails = portails.length; stats.paires_de_cours_a_moins_de_1_5_m = serrees; stats.marge = MARGE;
fs.writeFileSync(OUT, JSON.stringify({ licence: 'Prototype : bâtiments du jeu (OSM/Overture/Google, voir LISEZMOI) ; aucun mur réel', genere: new Date().toISOString().slice(0, 10), hauteur: H_MUR, epaisseur: 0.25, tuiles: TILES.map(t => t.join('_')), stats, murs, portails }));
console.log(JSON.stringify(stats, null, 1));
