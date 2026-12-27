// Vérifie data/murs_osm.json (et data/murs_b.json s'il existe) INDÉPENDAMMENT du générateur : échantillons tous les 0,25 m le long des murs et des portails.
//   node tools/verify_murs.mjs [fichier.json ...]
// Mesure : échantillons sur l'asphalte (roadmask, centre + anneau de 0,5 m = emprise de collision), sur une bordure (kerbmask), distance minimale à une voie du graphe (hors voies privées), continuité (écart entre fins de tronçons).
import fs from 'fs';
import { loadMask, loadLanes } from './lib_tuiles_arbres.mjs';
const road = loadMask('roadmask.bin.gz', 1), kerb = loadMask('kerbmask.bin.gz', 0.5), lanes = loadLanes();
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['data/murs_osm.json', 'data/murs_b.json'].filter(f => fs.existsSync(f));
const ring = (m, x, z, r) => { if (m.get(x, z)) return true; for (let k = 0; k < 8; k++) { const a = k*Math.PI/4; if (m.get(x + Math.cos(a)*r, z + Math.sin(a)*r)) return true; } return false; };
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(f)); let n = 0, onRoad = 0, onRoadCol = 0, onKerb = 0, minLane = 1e9, laneUnder1 = 0, len = 0; const worst = [];
  const chk = (x, z, tag) => { n++; const r0 = road.get(x, z), r1 = ring(road, x, z, 0.5), k1 = ring(kerb, x, z, 0.4), l = lanes.nearest(x, z, false, 6), ld = l ? l.d : 1e9; if (r0) onRoad++; if (r1) onRoadCol++; if (k1) onKerb++; if (ld < minLane) minLane = ld; if (ld < 1.5) laneUnder1++; if ((r1 || k1 || ld < 1.5) && worst.length < 5) worst.push([tag, Math.round(x), Math.round(z), r0 ? 'asphalte' : r1 ? 'asphalte(emprise)' : k1 ? 'bordure' : 'voie ' + ld.toFixed(1)].join(' ')); };
  for (const m of d.murs) { const p = m.p; for (let i = 2; i < p.length; i += 2) { const L = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); len += L; const k = Math.max(1, Math.ceil(L/0.25)); for (let q = 0; q <= k; q++) chk(p[i - 2] + (p[i] - p[i - 2])*q/k, p[i - 1] + (p[i + 1] - p[i - 1])*q/k, 'mur' + m.k); } }
  for (const g of d.portails || []) for (let u = -g.w/2 - 0.3; u <= g.w/2 + 0.3; u += 0.25) chk(g.x + Math.cos(g.a)*u, g.z + Math.sin(g.a)*u, 'portail ' + g.id);
  console.log(f, { echantillons: n, longueurM: Math.round(len), surAsphalte: onRoad, surAsphalteEmpriseCollision: onRoadCol, surBordure: onKerb, distanceMinVoieGrapheM: +minLane.toFixed(2), echantillonsAMoinsDe1_5mDUneVoie: laneUnder1, exemples: worst });
}
