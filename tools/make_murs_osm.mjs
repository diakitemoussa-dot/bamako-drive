// PHASE A : murs CONTINUS de 1,8 m sur les clôtures OpenStreetMap (data/clotures_osm.json) -> data/murs_osm.json
//   node tools/make_murs_osm.mjs
// Règle de l'utilisateur : murs continus (seules ouvertures = portails fermés, dans la ligne du mur) ET jamais sur la route. Conflit résolu en DÉPLAÇANT la ligne du mur (décalage latéral 0,5 à 8 m,
// raccord à 45 °, tools/lib_murs.mjs fitLine) au lieu de supprimer des morceaux. Garde-fou : >= 1,5 m de l'asphalte (roadmask), 0,75 m d'une bordure (kerbmask), 3 m d'une voie du graphe, 1 m d'un ruban de data/roads.json.
// Un anneau (cour) dont la ligne ne peut pas être déplacée hors route n'est PAS clôturé du tout ; une polyligne ouverte coupée par une route est gardée en tronçons (extrémités comptées comme « trous »).
// Les échantillons déjà occupés par un objet modélisé (objmask : mur, bâtiment) sur plus de 3 m ne reçoivent pas de mur (l'objet existant fait la continuité) ; on garde 1 m de recouvrement de chaque côté.
// Les extrémités libres distantes de moins de 4 m sont raccordées par un mur droit (si hors route).
// Données OSM : licence ODbL (c) les contributeurs d'OpenStreetMap, https://www.openstreetmap.org/copyright
import fs from 'fs';
import { makeGuard, fitLine, pieces, plen, segD, r1, H_MUR, STEP } from './lib_murs.mjs';
const OUT = new URL('../data/murs_osm.json', import.meta.url);
const src = JSON.parse(fs.readFileSync(new URL('../data/clotures_osm.json', import.meta.url)));
const RACC = process.argv.includes('--raccord') ? +process.argv[process.argv.indexOf('--raccord') + 1] : 8;   // distance max de raccord des extrémités libres (m)
const G = makeGuard(), GW = 3.6, HALF = GW/2 + 0.2;
const stats = { objets: src.clotures.length, anneaux: 0, anneauxClotures: 0, anneauxNonClotures: [], ouvertes: 0, ouvertesCoupeesParRoute: 0, echantillonsDeplaces: 0, decalageMaxM: 0, longueurOsmM: 0, objetsPontes: 0, extremitesRaccordees: 0 };
const murs = [], free = [];   // free : extrémités libres { x, z, m }
const out = [];
const rd = (v) => Math.round(v*10)/10;

for (const c of src.clotures) {
  const closed = !!c.closed || Math.hypot(c.pts[0][0] - c.pts.at(-1)[0], c.pts[0][1] - c.pts.at(-1)[1]) < 0.5; stats.longueurOsmM += c.len;
  const f = fitLine(c.pts, closed, G); if (closed) stats.anneaux++; else stats.ouvertes++;
  stats.echantillonsDeplaces += f.shifted; stats.decalageMaxM = Math.max(stats.decalageMaxM, f.maxOff);
  const P = pieces(f);
  if (closed && f.bad.length) { stats.anneauxNonClotures.push({ id: c.id, type: c.type, longueurM: c.len, echantillonsSansSolution: f.bad.length }); continue; }
  if (closed) stats.anneauxClotures++; else if (f.bad.length) stats.ouvertesCoupeesParRoute++;
  out.push({ c, f, P, closed });
}
// ---- objets existants : retire le coeur des runs d'objet de plus de 3 m (garde 1 m de recouvrement)
function carve(part) {
  const n = part.length, hit = part.map(p => G.obj.get(p[0], p[1])), res = []; let cur = [], i = 0;
  while (i < n) { if (!hit[i]) { cur.push(part[i]); i++; continue; } let j = i; while (j < n && hit[j]) j++; const len = (j - i)*STEP;
    if (len >= 3) { stats.objetsPontes++; const keepA = Math.min(i + 2, j), keepB = Math.max(j - 2, keepA); for (let k = i; k < keepA; k++) cur.push(part[k]); if (cur.length > 1) res.push(cur); cur = []; for (let k = keepB; k < j; k++) cur.push(part[k]); }
    else for (let k = i; k < j; k++) cur.push(part[k]); i = j; }
  if (cur.length > 1) res.push(cur); return res;
}
// ---- portails : sur la ligne FINALE du mur (déplacée) la plus proche (<= 6 m) ; sinon isolés
const gates = [], skipped = [], gateOnWall = new Map();
for (const g of src.portails) {
  let best = null; for (const o of out) for (const part of o.P.parts) for (let i = 1; i < part.length; i++) { const d = segD(g.x, g.z, ...part[i - 1], ...part[i]); if (!best || d < best.d) { const [ax, az] = part[i - 1], [bx, bz] = part[i], dx = bx - ax, dz = bz - az, L = dx*dx + dz*dz, u = Math.max(0, Math.min(1, ((g.x - ax)*dx + (g.z - az)*dz)/L)); best = { d, x: ax + u*dx, z: az + u*dz, a: Math.atan2(dz, dx), o }; } }
  let x = g.x, z = g.z, a = 0, surMur = false;
  if (best && best.d <= 6) { x = best.x; z = best.z; a = best.a; surMur = true; }
  else { let bd = G.laneD(g.x, g.z), ba = null; if (bd < 60) for (let k = 0; k < 16; k++) { const t = k*Math.PI/8, d1 = G.laneD(g.x + Math.cos(t)*8, g.z + Math.sin(t)*8); if (d1 < bd) { bd = d1; ba = t; } } a = ba === null ? 0 : ba + Math.PI/2; }
  const ends = [[x + Math.cos(a)*GW/2, z + Math.sin(a)*GW/2], [x - Math.cos(a)*GW/2, z - Math.sin(a)*GW/2], [x, z]];
  let why = null; for (const [px, pz] of ends) { if (G.road.get(px, pz) || G.kerb.get(px, pz)) why = 'chaussée/bordure'; else if (G.laneD(px, pz) < 3.0) why = 'voie à moins de 3 m'; }
  if (!surMur && why === null && G.laneD(x, z) < 5) why = 'isolé près d\'une voie';
  if (!surMur && !why && ends.some(([px, pz]) => G.obj.get(px, pz))) why = 'sur un objet déjà modélisé';
  if (!surMur && !why && process.argv.includes('--sans-isoles')) why = 'aucun mur continu à proximité (option --sans-isoles)';
  if (why) { skipped.push({ id: g.id, x: g.x, z: g.z, raison: why }); continue; }
  const gt = { id: g.id, x: rd(x), z: rd(z), a: +a.toFixed(3), w: GW, surMur, ...(surMur ? {} : { isole: true }) }; gates.push(gt); if (surMur) { if (!gateOnWall.has(best.o)) gateOnWall.set(best.o, []); gateOnWall.get(best.o).push(gt); }
}
// ---- découpe de chaque ligne autour de ses portails (ouverture = portail intégré dans la ligne) puis écriture
const simp = (s) => { const o = [s[0]]; for (let i = 1; i < s.length - 1; i++) { const a = o.at(-1), b = s[i], c = s[i + 1]; if (segD(b[0], b[1], a[0], a[1], c[0], c[1]) > 0.04) o.push(b); } o.push(s.at(-1)); return o.flatMap(p => [rd(p[0]), rd(p[1])]); };
for (const o of out) {
  const gs = gateOnWall.get(o) || []; let lines = o.P.parts;
  if (gs.length) { const nearG = (p) => gs.some(g => Math.hypot(p[0] - g.x, p[1] - g.z) < HALF);
    lines = lines.flatMap((line) => { const res = []; let cur = []; for (const p of line) { if (nearG(p)) { if (cur.length > 1) res.push(cur); cur = []; } else cur.push(p); } if (cur.length > 1) res.push(cur);
      if (o.closed && res.length > 1 && !nearG(line[0])) { const a = res.shift(), b = res.pop(); res.push([...b, ...a]); } return res; }); }
  const ring = o.closed && !gs.length && !o.f.bad.length;
  for (const ln of lines) { const segs = carve(ln); const isRing = ring && segs.length === 1 && segs[0].length === ln.length;
    for (const s of segs) { if (plen(s) < 1.5) continue; murs.push({ t: o.c.type, c: isRing ? 1 : 0, p: simp(s), k: murs.length }); if (!isRing) { const k = Math.min(6, s.length - 1), tg = (p, q) => { const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [(p[0] - q[0])/l, (p[1] - q[1])/l]; }; free.push({ x: s[0][0], z: s[0][1], t: tg(s[0], s[k]) }); free.push({ x: s.at(-1)[0], z: s.at(-1)[1], t: tg(s.at(-1), s[s.length - 1 - k]) }); } } }
}
// ---- raccord des extrémités libres proches (<= RACC m). Chaque raccord est REFUSÉ (et listé) s'il traverse une route / bordure / voie / ruban, un bâtiment, ou une ruelle réelle :
//   - alignement : le raccord doit prolonger un des deux murs (écart <= 40 °), sinon c'est un passage entre deux murs parallèles (ruelle) ;
//   - pas d'objet modélisé (bâtiment) au milieu du raccord (hors 1,2 m de chaque bout) ;
//   - pas de couloir : objets des deux côtés du raccord (à 1,5-3 m perpendiculairement) = ruelle entre deux bâtiments.
// Un raccord de 4,4 m ou plus reçoit un portail fermé au milieu (l'ouverture naturelle d'une cour), plus court : mur plein.
const used = new Set(); let connectors = 0, rac4a8 = 0, rac0a4 = 0; const refSeen = new Set(); const refuses = [], raccGates = []; const COS = Math.cos(40*Math.PI/180);
function connectPass() {
const cand = []; for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) { if (used.has(i) || used.has(j)) continue; const d = Math.hypot(free[i].x - free[j].x, free[i].z - free[j].z); if (d < RACC && d > 0.05) cand.push([d, i, j]); } cand.sort((a, b) => a[0] - b[0]);
for (const [d, i, j] of cand) { if (used.has(i) || used.has(j)) continue; const A = free[i], B = free[j]; const ux = (B.x - A.x)/d, uz = (B.z - A.z)/d; let why = null;
  if (d > 4.05) { const alA = ux*A.t[0] + uz*A.t[1], alB = -ux*B.t[0] - uz*B.t[1]; if (alA < COS && alB < COS) why = 'ruelle probable (le raccord ne prolonge aucun des deux murs : passage entre murs parallèles)'; }
  const n = Math.ceil(d/0.5); if (!why) for (let k = 1; k < n; k++) { const x = A.x + ux*d*k/n, z = A.z + uz*d*k/n, r = G.bad(x, z, true); if (r) { why = 'traverse ' + r; break; } if (G.obj.get(x, z) && k*0.5 > 1.2 && (n - k)*0.5 > 1.2) { why = 'traverse un bâtiment (objet modélisé)'; break; } }
  if (!why && d > 4.05) { const mx = (A.x + B.x)/2, mz = (A.z + B.z)/2, px = -uz, pz = ux, side = (sg) => [1.5, 2.25, 3].some(o => G.obj.get(mx + px*sg*o, mz + pz*sg*o)); if (side(1) && side(-1)) why = 'couloir entre deux bâtiments (ruelle)'; }
  if (why) { if (!refSeen.has(rd(A.x) + ',' + rd(A.z) + ',' + rd(B.x) + ',' + rd(B.z))) { refSeen.add(rd(A.x) + ',' + rd(A.z) + ',' + rd(B.x) + ',' + rd(B.z)); refuses.push({ a: [rd(A.x), rd(A.z)], b: [rd(B.x), rd(B.z)], longueurM: +d.toFixed(1), raison: why }); } continue; }
  used.add(i); used.add(j); connectors++; if (d > 4.05) rac4a8++; else rac0a4++;
  if (d >= 4.4) { const cx = (A.x + B.x)/2, cz = (A.z + B.z)/2, ang = Math.atan2(uz, ux), pieces2 = [[A.x, A.z, cx - ux*HALF, cz - uz*HALF], [cx + ux*HALF, cz + uz*HALF, B.x, B.z]]; const gt = { id: 'raccord' + connectors, x: rd(cx), z: rd(cz), a: +ang.toFixed(3), w: GW, surMur: true, raccord: true }; gates.push(gt); raccGates.push(gt);
    for (const q of pieces2) if (Math.hypot(q[2] - q[0], q[3] - q[1]) >= 0.3 && (q[2] - q[0])*ux + (q[3] - q[1])*uz > 0) murs.push({ t: 'wall', c: 0, p: q.map(rd), k: murs.length, raccord: 1 }); }
  else murs.push({ t: 'wall', c: 0, p: [rd(A.x), rd(A.z), rd(B.x), rd(B.z)], k: murs.length, raccord: 1 }); }
}
connectPass();
// ---- portails isolés : mur de chaque côté dans l'axe du portail, jusqu'à un objet ou un mur existant (<= 12 m), sinon 4 m ; refusé si un côté est coupé par une route avant 2 m
const wallHash = new Map(); const hk = (x, z) => Math.floor(x/4)*100000 + Math.floor(z/4);
for (const m of murs) for (let i = 2; i < m.p.length; i += 2) { const L = Math.hypot(m.p[i] - m.p[i - 2], m.p[i + 1] - m.p[i - 1]), n = Math.max(1, Math.ceil(L/0.5)); for (let q = 0; q <= n; q++) { const x = m.p[i - 2] + (m.p[i] - m.p[i - 2])*q/n, z = m.p[i - 1] + (m.p[i + 1] - m.p[i - 1])*q/n, k = hk(x, z); (wallHash.get(k) || wallHash.set(k, []).get(k)).push([x, z]); } }
const nearWall = (x, z, r = 0.8) => { for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const q of wallHash.get(hk(x + a*4, z + c*4)) || []) if (Math.hypot(q[0] - x, q[1] - z) < r) return true; return false; };
const stubEndsAll = []; const stubStats = { portailsIsolesPoses: 0, boutsAttaches: 0, boutsLibres: 0 }; const stubFree = [];
for (const g of gates.filter(q => q.isole).slice()) { const dx = Math.cos(g.a), dz = Math.sin(g.a), sides = []; let why = null;
  for (const sg of [1, -1]) { let last = HALF, hit = null, stop = null; for (let d = HALF; d <= 12 + 1e-6; d += 0.5) { const x = g.x + sg*dx*d, z = g.z + sg*dz*d, r = G.bad(x, z, true); if (r && r !== 'ruban') { stop = r; break; } /* le ruban de roads.json (piste en terre non dessinée) que le portail barre ne compte pas */ if (G.obj.get(x, z)) { hit = 'objet'; last = d + 1.0; break; } if (d > HALF + 0.9 && nearWall(x, z)) { hit = 'mur'; last = d + 0.5; break; } last = d; }
    let len; if (hit) len = last; else if (stop) len = last; else len = HALF + 4;   // rien trouvé : 4 m de mur
    if (!hit && len < HALF + 2) { why = 'mur impossible de ce côté : ' + (stop || 'rien') + ' à moins de 2 m du portail'; break; }
    sides.push({ sg, len, hit }); }
  if (why) { gates.splice(gates.indexOf(g), 1); skipped.push({ id: g.id, x: g.x, z: g.z, raison: why }); continue; }
  for (const sd of sides) { const p0 = [g.x + sd.sg*dx*(HALF - 0.1), g.z + sd.sg*dz*(HALF - 0.1)], p1 = [g.x + sd.sg*dx*sd.len, g.z + sd.sg*dz*sd.len]; murs.push({ t: 'wall', c: 0, p: [rd(p0[0]), rd(p0[1]), rd(p1[0]), rd(p1[1])], k: murs.length, raccord: 1 }); if (sd.hit) stubStats.boutsAttaches++; else { stubStats.boutsLibres++; stubEndsAll.push({ x: p1[0], z: p1[1], t: [sd.sg*dx, sd.sg*dz] }); } }
  stubStats.portailsIsolesPoses++; g.surMur = true; g.stub = true; }
for (const sd of stubEndsAll) { free.push(sd); }
connectPass();   // 2e passe : les bouts de mur des portails isolés se raccordent entre eux / aux extrémités voisines
stats.extremitesRaccordees = connectors*2;
let libres = 0, contreObjet = 0, contreRoute = 0; const libresListe = [];
const nearObj = (q) => G.obj.get(q.x, q.z) || [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].some(([dx, dz]) => G.obj.get(q.x + dx, q.z + dz));
const nearRoad = (q) => [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]].some(([dx, dz]) => G.bad(q.x + dx, q.z + dz, true));
free.forEach((q, i) => { if (used.has(i)) return; libres++; if (nearObj(q)) contreObjet++; else if (nearRoad(q)) contreRoute++; else libresListe.push([Math.round(q.x), Math.round(q.z)]); });
const longueur = murs.reduce((s, m) => { let l = 0; for (let i = 2; i < m.p.length; i += 2) l += Math.hypot(m.p[i] - m.p[i - 2], m.p[i + 1] - m.p[i - 1]); return s + l; }, 0);
Object.assign(stats, { longueurOsmM: Math.round(stats.longueurOsmM), longueurMursM: Math.round(longueur), tronconsMurs: murs.length, anneauxContinusSansTrou: murs.filter(m => m.c).length, anneauxAvecPortail: [...gateOnWall.keys()].filter(o => o.closed).length,
  raccordsFaits: connectors, raccordsJusqua4m: rac0a4, raccordsDe4a8m: rac4a8, raccordsRefuses: refuses.length, portailsDeRaccord: raccGates.length, ...stubStats, extremitesLibres: libres, extremitesContreObjet: contreObjet, extremitesAuBordDeRoute: contreRoute, extremitesLibresAilleurs: libresListe.length, portails: gates.length, portailsIgnores: skipped.length });
const res = { licence: src.licence, source: 'data/clotures_osm.json ajusté par tools/make_murs_osm.mjs (murs continus, déplacés hors route ; portails dans la ligne)', genere: new Date().toISOString().slice(0, 10), hauteur: H_MUR, epaisseur: 0.25, marges: G.M, stats, murs, portails: gates, portailsIgnores: skipped, raccordsRefuses: refuses, boutsLibresDePortailsIsoles: stubEndsAll.filter(q => !used.has(free.indexOf(q))).map(q => [Math.round(q.x), Math.round(q.z)]), extremitesLibresAilleurs: libresListe };
fs.writeFileSync(OUT, JSON.stringify(res));
console.log(JSON.stringify(stats, null, 1)); console.log('portails', gates.map(g => g.id.slice(-6) + (g.surMur ? '(mur)' : '(isolé)')).join(' ')); console.log('ignorés', JSON.stringify(skipped)); console.log('taille', fs.statSync(OUT).size);
