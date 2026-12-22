// OBSOLETE : cette génération inventée (alignements, cours, berges) est remplacée par tools/arbres_reels.mjs (données réelles OSM / canopée / WorldCover). Ne pas relancer : elle réécrirait la section « tn ».
// Ajoute des arbres « comme à Bamako » (manguiers, arbres d'avenue, palmiers, baobabs rares, flamboyants, eucalyptus, arbustes, bougainvilliers) dans les dalles :
// alignements le long des avenues, cours des quartiers résidentiels (par groupes), berges du Niger, terrains libres. Densité modulée par quartier (centre dense = plus nu).
// Jamais sur la chaussée / une voie, jamais dans un bâtiment, un mur, le fleuve, sous un pont, ni près d'un poteau, d'une bordure ou d'un monument.
// Stockage : section « tn » de chaque dalle, 8 octets par arbre (x, z : int16 x 5 cm, y : int16 x 1 cm, espèce, graine/rang) ; js/world.js l'étend au chargement (dimensions : js/tree_species.js).
// Reproductible : générateur pseudo-aléatoire déterministe ; relançable (la section « tn » est recalculée). Sauvegarde des dalles d'origine dans data/tiles_avant_arbres/.
// Usage : node tools/ajouter_arbres.mjs [--dry] [--scale=1]    puis    node tools/maj_manifest_tuiles.mjs
import fs from 'fs'; import { fileURLToPath } from 'url';
import { man, TX0, TZ0, T, readTile, writeTile, tileFile, ground, deck, solid, surfaces, terrainY, loadMask, loadLanes, loadEdges, loadRiver, D } from './lib_tuiles_arbres.mjs';
const { SPECIES, dims } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('../js/tree_species.js', import.meta.url), 'utf8')));   // js/ est lu comme CommonJS par Node (pas de "type": "module") : import par data:
const DRY = process.argv.includes('--dry'), SCALE = +(process.argv.find(a => a.startsWith('--scale=')) || '--scale=1').slice(8), BK = fileURLToPath(new URL('tiles_avant_arbres/', D));
const road = loadMask('roadmask.bin.gz', 1), kerb = loadMask('kerbmask.bin.gz', 0.5), objm = loadMask('objmask.bin.gz', 0.5), lanes = loadLanes(), inRiver = loadRiver(), edges = loadEdges();
const riverRings = JSON.parse(fs.readFileSync(new URL('river.json', D)));
const main = fs.readFileSync(new URL('../js/main.js', import.meta.url), 'utf8'); const LM = []; for (const l of main.split('\n')) if (/name: '/.test(l) && /PLACES|LANDMARKS|\{ name/.test(l)) for (const m of l.matchAll(/x: (-?[\d.]+), z: (-?[\d.]+)/g)) LM.push([+m[1], +m[2]]);   // monuments : zone épargnée
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, table) => { let u = r(), a = 0; for (const [sp, w] of table) { a += w; if (u < a) return sp; } return table[table.length - 1][0]; };
// espèces par contexte (parts)
const AVENUE = [[4, 0.42], [3, 0.2], [7, 0.1], [5, 0.12], [1, 0.06], [2, 0.04], [8, 0.06]];
const YARD = [[3, 0.32], [0, 0.07], [1, 0.07], [2, 0.07], [4, 0.07], [7, 0.07], [5, 0.09], [8, 0.04], [9, 0.14], [6, 0.004], [10, 0.016]];
const OPEN = [[3, 0.30], [4, 0.14], [0, 0.07], [1, 0.07], [2, 0.07], [5, 0.12], [8, 0.08], [6, 0.015], [7, 0.07], [9, 0.05]];
const BANK = [[5, 0.34], [3, 0.26], [8, 0.12], [4, 0.1], [7, 0.06], [9, 0.12]];
const ring = (x, z, r, f) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => f(x + a, z + b));
// 1) arbres existants (index spatial global) + poteaux
const tiles = new Map(); for (const m of man.tiles) { const t = readTile(m.ix, m.iz); if (t) tiles.set(m.ix + ',' + m.iz, t); }
const cell = new Map(), key = (x, z) => Math.floor(x/4)*100000 + Math.floor(z/4), put = (x, z, r) => { const k = key(x, z); (cell.get(k) || cell.set(k, []).get(k)).push([x, z, r]); };
const cols = new Map(), ckey = key;
for (const t of tiles.values()) { for (let k = 0; k < (t.head.nt || 0); k++) put(t.trees[k*6] + t.ox, t.trees[k*6 + 2] + t.oz, t.trees[k*6 + 5]); for (let k = 0; k < (t.head.nc || 0); k++) { const x = t.cols[k*5] + t.ox, z = t.cols[k*5 + 1] + t.oz, kk = ckey(x, z); (cols.get(kk) || cols.set(kk, []).get(kk)).push([x, z]); } }
const free = (x, z, d) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const [a, b, r] of cell.get((Math.floor(x/4) + i)*100000 + Math.floor(z/4) + j) || []) { if (Math.hypot(a - x, b - z) < d + Math.min(r, 3)*0.28) return false; } return true; };
const noCol = (x, z, d) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of cols.get((Math.floor(x/4) + i)*100000 + Math.floor(z/4) + j) || []) if (Math.hypot(a - x, b - z) < d) return false; return true; };
const awayLM = (x, z) => !LM.some(([a, b]) => Math.hypot(a - x, b - z) < 30);
/** position valide pour une espèce ? renvoie y (sol) ou null */
function valid(x, z, sp, minGap) {
  const S = SPECIES[sp], tr = S.tr, tl = tiles.get(Math.floor((x - TX0)/T) + ',' + Math.floor((z - TZ0)/T)); if (!tl) return null; if (x - tl.ox < 3 || x - tl.ox > 247 || z - tl.oz < 3 || z - tl.oz > 247) return null;
  if (solid(x, z) || ring(x, z, 1.4 + tr, solid) || ring(x, z, 1.5 + tr, (p, q) => road.get(p, q)) || ring(x, z, 0.9 + tr, (p, q) => objm.get(p, q)) || ring(x, z, 0.5, (p, q) => kerb.get(p, q)) || inRiver(x, z)) return null;
  const g = ground(x, z), y = terrainY(x, z) ?? g; if (y === null || (g !== null && Math.abs(y - g) > 1.2)) return null;   // sans triangle de terrain : grille h0
  const dk = deck(x, z); if (dk !== null && g !== null && dk > g + 1) return null; const H = S.th[1] + S.ch[1]; if (surfaces(x, z).some(s => s.k === 12 && s.y > y + 0.3 && s.y < y + H)) return null;
  const ln = lanes.nearest(x, z, false, 14); if (ln && ln.d < 3.2 + tr + (sp === 6 ? 2.5 : 0)) return null;
  if (!noCol(x, z, 1.6 + tr) || !awayLM(x, z) || !free(x, z, minGap)) return null; return y;
}
const out = new Map();   // tuile -> [{ x, z, y, sp, seed }]
let total = 0; const bySp = new Array(SPECIES.length).fill(0), byCtx = { avenue: 0, cour: 0, libre: 0, berge: 0 };
function add(x, z, y, sp, seed, ctx) { const tl = tiles.get(Math.floor((x - TX0)/T) + ',' + Math.floor((z - TZ0)/T)); const k = tl.ix + ',' + tl.iz; (out.get(k) || out.set(k, []).get(k)).push({ x: x - tl.ox, z: z - tl.oz, y, sp, seed }); put(x, z, dims(sp, seed, x, z).R); total++; bySp[sp]++; byCtx[ctx]++; }
const lowd = (i, off) => Math.floor(((i*0.6180339887 + off) % 1)*256) & 255;   // graine bien répartie (les paliers de qualité en gardent les x premiers % sans trous visibles)
// 2) alignements le long des avenues (rangs >= 3, voies au sol) : de chaque côté, tous les ~16-26 m
{ const r = rng(1234); let idx = 0;
  for (const e of edges) { if (e.noCar || e.level === 1 || e.bridge || e.rank < 3 || e.len < 40) continue; const off0 = r(), sideE = r() < 0.5 ? 1 : -1; let acc = r()*10, n = 0;   // un seul côté par voie : le côté « droit » de son sens de marche
    const style = pick(rng(e.id*7 + 3), [['m', 0.5], ['a', 0.5]]);
    for (let i = 0; i + 1 < e.pts.length; i++) { const [ax, az] = e.pts[i], [bx, bz] = e.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue; const dx = (bx - ax)/L, dz = (bz - az)/L, nx = dz*sideE, nz = -dx*sideE;
      let s = acc; for (; s < L; s += (style[0] === 'a' ? 17 : 24) + r()*7) { const bx0 = ax + dx*s, bz0 = az + dz*s; let lat = 2; while (lat < 16 && ring(bx0 + nx*lat, bz0 + nz*lat, 1.6, (p, q) => road.get(p, q))) lat += 0.5; lat += 0.5 + r()*1.8; const x = bx0 + nx*lat, z = bz0 + nz*lat; const sp = pick(r, AVENUE), y = valid(x, z, sp, 5.0); if (y !== null && r() < 0.9) add(x, z, y, sp, lowd(idx++, off0), 'avenue'); } acc = s - L; } } }
// 3) berges du Niger : points de la rive tous les ~14 m, décalés de 6 à 35 m vers la terre
{ const r = rng(99), cur = []; let idx = 0;
  for (const ringPts of riverRings) for (let i = 0; i < ringPts.length; i++) { const [ax, az] = ringPts[i], [bx, bz] = ringPts[(i + 1) % ringPts.length], L = Math.hypot(bx - ax, bz - az); for (let s = r()*8; s < L; s += 10 + r()*9) { const x0 = ax + (bx - ax)*s/L, z0 = az + (bz - az)*s/L;
      for (let k = 0; k < 4; k++) { const ang = r()*6.283, d = 6 + r()*30, x = x0 + Math.cos(ang)*d, z = z0 + Math.sin(ang)*d; if (inRiver(x, z)) continue; const sp = pick(r, BANK), y = valid(x, z, sp, sp >= 9 ? 2.2 : 5.0); if (y !== null) { add(x, z, y, sp, lowd(idx++, 0.37), 'berge'); break; } } } } }
// 4) cours résidentielles et terrains libres, par groupes, densité selon la part de bâti de la dalle
for (const m of man.tiles) { const tl = tiles.get(m.ix + ',' + m.iz); if (!tl || !tl.solid) continue; let b = 0; for (let k = 0; k < tl.solid.length; k++) { let v = tl.solid[k]; while (v) { b += v & 1; v >>= 1; } } const c = b/(125*125);   // part bâtie de la dalle
  const r = rng(m.ix*7919 + m.iz*104729 + 17); let target = c > 0.42 ? 14 : c > 0.28 ? 42 : c > 0.07 ? 110 : c > 0.015 ? 55 : 22; target = Math.round(target*SCALE*(0.8 + 0.4*r())); let idx = 0, got = 0, last = null;
  for (let tries = 0; tries < target*7 && got < target; tries++) { let x, z; if (last && r() < 0.45) { const a = r()*6.283, d = 4.5 + r()*7; x = last[0] + Math.cos(a)*d; z = last[1] + Math.sin(a)*d; } else { x = tl.ox + 4 + r()*242; z = tl.oz + 4 + r()*242; }
    let ctx = c > 0.07 ? YARD : OPEN; let sp = pick(r, ctx); const nearWall = sp === 10; if (nearWall) { /* bougainvillier : contre un mur */ if (!(ring(x, z, 1.7, (p, q) => objm.get(p, q) || solid(p, q)))) { sp = 9; } }
    if (c > 0.07 === false && sp === 9 && r() < 0.5) sp = 3;
    if (c > 0.42 && (sp === 6 || sp === 4)) sp = 3;
    const y = valid(x, z, sp, sp >= 9 ? 2.4 : 5.2); if (y === null) continue; add(x, z, y, sp, lowd(idx++, (m.ix*31 + m.iz*17)/97), c > 0.07 ? 'cour' : 'libre'); got++; last = [x, z]; } }
// 5) écriture
let sizeBefore = 0, sizeAfter = 0, nt = 0;
if (!DRY) fs.mkdirSync(BK, { recursive: true });
const okQ = (tl, a) => { const x = tl.ox + Math.round(a.x/0.05)*0.05, z = tl.oz + Math.round(a.z/0.05)*0.05, tr = SPECIES[a.sp].tr; return !(solid(x, z) || ring(x, z, 1.4 + tr, solid) || ring(x, z, 1.5 + tr, (p, q) => road.get(p, q)) || ring(x, z, 0.8 + tr, (p, q) => objm.get(p, q)) || inRiver(x, z)); };   // contrôle final sur la position arrondie à 5 cm
let drop = 0; for (const [k, l] of out) { const tl = tiles.get(k), keep = l.filter(a => okQ(tl, a)); drop += l.length - keep.length; out.set(k, keep); } total -= drop;
for (const [k, tl] of tiles) { const list = out.get(k) || []; const buf = Buffer.alloc(list.length*8);
  list.forEach((a, i) => { buf.writeInt16LE(Math.round(a.x/0.05), i*8); buf.writeInt16LE(Math.round(a.z/0.05), i*8 + 2); buf.writeInt16LE(Math.round(a.y/0.01), i*8 + 4); buf.writeUInt8(a.sp, i*8 + 6); buf.writeUInt8(a.seed, i*8 + 7); });
  const had = !!tl.head.ntn; if (!list.length && !had) continue; nt += list.length; sizeBefore += fs.statSync(tileFile(tl.ix, tl.iz)).size; const bytes = writeTile(tl, null, list.length ? buf : 'aucun'); sizeAfter += bytes.length;
  if (DRY) continue; const bf = BK + `t_${tl.ix}_${tl.iz}.bin.gz`; if (!fs.existsSync(bf)) fs.copyFileSync(tileFile(tl.ix, tl.iz), bf); fs.writeFileSync(tileFile(tl.ix, tl.iz), bytes); }
console.log(DRY ? 'SIMULATION' : 'ÉCRIT', 'nouveaux arbres :', total, '| par contexte', JSON.stringify(byCtx), '| par espèce', bySp.map((n, i) => SPECIES[i].name + ':' + n).join(' '), '| dalles touchées', [...out.keys()].length, '| taille dalles touchées', (sizeBefore/1024).toFixed(0), '→', (sizeAfter/1024).toFixed(0), 'Ko (+' + ((sizeAfter - sizeBefore)/1024).toFixed(0) + ' Ko)', '| monuments épargnés', LM.length);
