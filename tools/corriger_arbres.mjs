// Corrige les arbres mal placés des dalles data/tiles (section « trees », 6 float par arbre : x, y, z locaux, tronc, couronne, rayon) :
//  1. paires « empilées » (grand arbre flottant + arbre-tronc enterré au même point, artefact d'export) → un seul arbre posé sur le sol, même hauteur totale ;
//  2. doublons (< 1 m) → on garde le plus gros ;
//  3. hauteur y recalée sur la vraie surface du sol (arbres flottants / enterrés) ;
//  4. arbres sur la chaussée / une voie carrossable, dans un bâtiment, un mur, le fleuve, un pont : décalés au plus près (≤ 8 m, même dalle) sur un point valide, sinon supprimés.
// Les dalles modifiées sont sauvegardées d'abord dans data/tiles_avant_arbres/ (jamais écrasées si elles y sont déjà). Rien d'autre n'est modifié.
// Usage : node tools/corriger_arbres.mjs [--dry]   puis   node tools/audit_objets_routes.mjs --tag=apres
import fs from 'fs'; import { fileURLToPath } from 'url';
import { man, readTile, writeTile, tileFile, tileAt, ground, deck, solid, surfaces, terrainY, D } from './lib_tuiles_arbres.mjs';
import { classify, road, objm, lanes, inRiver, TOL } from './audit_objets_routes.mjs';
const DRY = process.argv.includes('--dry'), BK = fileURLToPath(new URL('tiles_avant_arbres/', D));
const N = { paires_fusionnees: 0, doublons_supprimes: 0, y_recales: 0, decales: 0, supprimes: 0, tuiles_modifiees: 0 };
// 1) lecture de tous les arbres (coordonnées monde)
const tiles = []; const trees = [];   // trees : { t, x, z, y, th, ch, R, dead, moved, ychg }
for (const m of man.tiles) { const t = readTile(m.ix, m.iz); if (!t || !t.trees || !t.head.nt) continue; t.list = []; for (let k = 0; k < t.head.nt; k++) { const a = { t, x: t.trees[k*6] + t.ox, y: t.trees[k*6 + 1], z: t.trees[k*6 + 2] + t.oz, th: t.trees[k*6 + 3], ch: t.trees[k*6 + 4], R: t.trees[k*6 + 5], dead: false }; t.list.push(a); trees.push(a); } tiles.push(t); }
const cell = new Map(), key = (x, z) => Math.floor(x/3)*100000 + Math.floor(z/3);
const addC = a => { const k = key(a.x, a.z); (cell.get(k) || cell.set(k, []).get(k)).push(a); }, delC = a => { const k = key(a.x, a.z), l = cell.get(k); if (l) { const i = l.indexOf(a); if (i >= 0) l.splice(i, 1); } };
const nearTrees = (x, z, d, except) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of cell.get((Math.floor(x/3) + i)*100000 + Math.floor(z/3) + j) || []) if (b !== except && !b.dead && Math.hypot(b.x - x, b.z - z) < d) return b; return null; };
trees.forEach(addC);
// 2) paires empilées / doublons
for (const a of trees) { if (a.dead) continue; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of [...(cell.get((Math.floor(a.x/3) + i)*100000 + Math.floor(a.z/3) + j) || [])]) {
  if (b === a || b.dead || a.dead || Math.hypot(b.x - a.x, b.z - a.z) >= 1.0) continue; const big = a.R >= b.R ? a : b, small = big === a ? b : a;
  if (Math.abs(big.y - small.y) > 1.0) { const top = Math.max(big.y + big.th + big.ch, small.y + small.th + small.ch); const gy = terrainY(big.x, big.z); if (gy !== null) { big.y = gy; big.ch = Math.max(big.ch, top - gy - big.th); big.ychg = true; } N.paires_fusionnees++; } else N.doublons_supprimes++;
  small.dead = true; delC(small); } }
// 3) hauteur y sur le sol (vraie surface de classe 0 la plus proche de y ; sinon grille h0)
const supportY = (x, z, y) => { let b = null; for (const s of surfaces(x, z)) if (s.k === 0) { const d = Math.abs(s.y - y); if (!b || d < b.d) b = { y: s.y, d }; } if (b && b.d <= 3) return b.y; const g = ground(x, z); return g; };
for (const a of trees) { if (a.dead) continue; const g0 = ground(a.x, a.z), sy = supportY(a.x, a.z, a.y);
  if (sy !== null && sy - a.y > 2.0 && g0 !== null && Math.abs(g0 - a.y) < TOL) { a.dead = true; delC(a); N.supprimes++; continue; }   // seule surface = un toit au-dessus de l'arbre (arbre sous un bâtiment) : supprimé
  if (sy !== null && Math.abs(a.y - sy) > TOL) { a.y = sy; a.ychg = true; N.y_recales++; } }
// 4) position valide ?
const ring = (x, z, r, f) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => f(x + a, z + b));
function valid(a, x, z) {
  const t = a.t; if (x - t.ox < 3 || x - t.ox > 247 || z - t.oz < 3 || z - t.oz > 247) return null;
  const y = terrainY(x, z); const g = ground(x, z); if (y === null || (g !== null && Math.abs(y - g) > 1.5)) return null;
  const H = a.th + a.ch; if (solid(x, z) || ring(x, z, 1.2, solid) || ring(x, z, 1.4, (p, q) => road.get(p, q)) || ring(x, z, 0.8, (p, q) => objm.get(p, q)) || inRiver(x, z)) return null;
  const dk = deck(x, z); if (dk !== null && g !== null && dk > g + 1) return null; if (surfaces(x, z).some(s => s.k === 12 && s.y > y + 0.3 && s.y < y + H)) return null;
  const ln = lanes.nearest(x, z, false, 12); if (ln && ln.d < 3.2) return null; if (nearTrees(x, z, 1.6, a)) return null; return y;
}
const BAD = new Set(['sur_voie', 'sur_chaussee', 'dans_batiment', 'dans_mur_clotures', 'dans_fleuve', 'dans_pont', 'sous_tablier']);
for (const a of trees) { if (a.dead) continue; const c = classify(a.x, a.y, a.z, 0.28, a.th + a.ch); if (!c.flags.some(f => BAD.has(f))) continue;
  let done = false; for (let r = 1.5; r <= 8.01 && !done; r += 1) for (let k = 0; k < 16 && !done; k++) { const ang = k*Math.PI/8 + r*0.7, x = a.x + Math.cos(ang)*r, z = a.z + Math.sin(ang)*r, y = valid(a, x, z); if (y !== null) { delC(a); a.x = x; a.z = z; a.y = y; a.moved = true; addC(a); done = true; N.decales++; } }
  if (!done) { a.dead = true; delC(a); N.supprimes++; } }
// 5) écriture
if (!DRY) fs.mkdirSync(BK, { recursive: true });
for (const t of tiles) { const keep = t.list.filter(a => !a.dead); if (!t.list.some(a => a.dead || a.moved || a.ychg)) continue; N.tuiles_modifiees++; if (DRY) continue;
  const bf = BK + `t_${t.ix}_${t.iz}.bin.gz`; if (!fs.existsSync(bf)) fs.copyFileSync(tileFile(t.ix, t.iz), bf);
  const out = new Float32Array(keep.length*6); keep.forEach((a, i) => { out[i*6] = a.x - t.ox; out[i*6 + 1] = a.y; out[i*6 + 2] = a.z - t.oz; out[i*6 + 3] = a.th; out[i*6 + 4] = a.ch; out[i*6 + 5] = a.R; });
  fs.writeFileSync(tileFile(t.ix, t.iz), writeTile(t, out)); }
console.log(DRY ? 'SIMULATION' : 'ÉCRIT', JSON.stringify(N), '| arbres avant', trees.length, 'après', trees.filter(a => !a.dead).length);
