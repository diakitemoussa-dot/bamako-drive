// Sens de circulation réels de Bamako (OpenStreetMap) appliqués au graphe de circulation du jeu.
//  - voies à SENS UNIQUE (oneway=yes/-1) et RONDS-POINTS (junction=roundabout, sens du tracé = sens inverse des aiguilles d'une montre, conduite à droite) ;
//  - une voie du graphe qui est à contresens de la voie OSM qui la longe est : inversée si elle est seule, supprimée si la route est à double sens dans le graphe.
// Usage : node tools/apply_osm_traffic.mjs [--dry]   (sauvegarde data/graph_avant_osm.json / graph_pts_avant_osm.bin.gz ; écrit data/trafic_osm_rapport.json)
import fs from 'fs'; import zlib from 'zlib'; import { readOsm } from './osm_parse.mjs';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', dry = process.argv.includes('--dry');
const J = D + 'graph.json', P = D + 'graph_pts.bin.gz', JB = D + 'graph_avant_osm.json', PB = D + 'graph_pts_avant_osm.bin.gz';
if (!dry && !fs.existsSync(JB)) { fs.copyFileSync(J, JB); fs.copyFileSync(P, PB); }
const O = readOsm(); const lat0 = 12.6392, lon0 = -8.0032, cl = Math.cos(lat0*Math.PI/180), OX = -20, OY = 20;   // calage OSM -> jeu (médiane d'écart 2-4 m au centre)
const G = ([la, lo]) => [(lo - lon0)*111320*cl + OX, -((la - lat0)*110574 + OY)];   // x est, z sud
const DRIVE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street', 'service']);
const segs = [], ways = [];
for (const w of O.ways.values()) { const t = w.tags; if (!DRIVE.has(t.highway) || t.service === 'parking_aisle' || t.access === 'no' || t.access === 'private') continue;
  let rule = 0; if (t.junction === 'roundabout' || t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true') rule = 1; else if (t.oneway === '-1' || t.oneway === 'reverse') rule = -1;
  const pts = w.nds.map(id => O.nodes.get(id)).filter(Boolean).map(G); if (pts.length < 2) continue; const W = { id: w.id, name: t.name || '', hw: t.highway, rule, round: t.junction === 'roundabout', up: (!!t.bridge && t.bridge !== 'no') || +(t.layer || 0) > 0, pts }; ways.push(W);
  for (let i = 1; i < pts.length; i++) segs.push({ ax: pts[i - 1][0], az: pts[i - 1][1], bx: pts[i][0], bz: pts[i][1], W }); }
const C = 30, grid = new Map(); segs.forEach((s, i) => { for (let a = Math.floor((Math.min(s.ax, s.bx) - 22)/C); a <= Math.floor((Math.max(s.ax, s.bx) + 22)/C); a++) for (let b = Math.floor((Math.min(s.az, s.bz) - 22)/C); b <= Math.floor((Math.max(s.az, s.bz) + 22)/C); b++) { const k = a + ',' + b; (grid.get(k) || grid.set(k, []).get(k)).push(i); } });
function match(x, z, hx, hz, up) { let ok = null, bad = null, badW = null; const g = grid.get(Math.floor(x/C) + ',' + Math.floor(z/C)); if (!g) return null;
  for (const i of g) { const s = segs[i]; if (s.W.up !== up) continue;   // les voies de pont/viaduc (OSM bridge, layer>0) ne s'appliquent qu'aux arêtes de pont, les autres qu'au sol : un échangeur ne doit pas imposer son sens à la route qui passe dessous
    const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx*dx + dz*dz; if (!L2) continue; let t = ((x - s.ax)*dx + (z - s.az)*dz)/L2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(s.ax + dx*t - x, s.az + dz*t - z), cs = (dx*hx + dz*hz)/Math.sqrt(L2); if (Math.abs(cs) < 0.75 || d > 20) continue;
    if (s.W.rule && cs*s.W.rule < 0) { if (bad === null || d < bad) { bad = d; badW = s.W; } } else if (ok === null || d < ok) ok = d; }
  return bad === null && ok === null ? null : { bad, ok, badW }; }
const g = JSON.parse(fs.readFileSync(fs.existsSync(JB) ? JB : J, 'utf8')); const raw = zlib.gunzipSync(fs.readFileSync(fs.existsSync(PB) ? PB : P)); const n = raw.readUInt32LE(0);
const pts = new Float32Array(raw.buffer.slice(raw.byteOffset + 4, raw.byteOffset + 4 + n*8)), hh = new Uint8Array(raw.buffer.slice(raw.byteOffset + 4 + n*8, raw.byteOffset + 4 + n*9));
const meta = g.edges, E = meta.map(m => ({ bridge: m[10], id: m[0], from: m[1], to: m[2], len: m[3], lane: m[5], nl: m[6], par: m[7], level: m[9], road: m[11], dir: m[12], off: m[13], n: m[14] }));
for (const e of E) { let bad = 0, good = 0, tot = 0, W = {}; for (let i = 0; i < e.n; i += 2) { tot++; const x = pts[(e.off + i)*2], z = pts[(e.off + i)*2 + 1], j = Math.min(e.n - 1, i + 1), k = Math.max(0, j - 1), hx = pts[(e.off + j)*2] - pts[(e.off + k)*2], hz = pts[(e.off + j)*2 + 1] - pts[(e.off + k)*2 + 1], hl = Math.hypot(hx, hz) || 1, m = match(x, z, hx/hl, hz/hl, !!(e.level || e.bridge));
    if (!m) continue; if (m.bad !== null && (m.ok === null || m.bad + 3 < m.ok)) { bad++; W[m.badW.id] = (W[m.badW.id] || 0) + 1; } else good++; }
  e.bad = bad >= 0.6*tot && bad > 1.5*good && bad >= 2; if (e.bad) { const id = Object.entries(W).sort((a, b) => b[1] - a[1])[0][0]; e.W = ways.find(w => w.id === id); } }
// ronds-points du jeu (blosm_data/roundabouts.json) : tout tronçon de l'anneau tourné dans le sens des aiguilles d'une montre est à contresens (circulation à droite = sens inverse)
const RB = JSON.parse(fs.readFileSync('C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/roundabouts.json', 'utf8')); let ringBad = 0;
for (const r of RB) { const cx = r.cx, cz = -r.cy; for (const e of E) { if (e.level !== 0 || e.n < 3 || e.bad) continue; let on = 0, cr = 0; for (let i = 0; i < e.n; i++) { const x = pts[(e.off + i)*2], z = pts[(e.off + i)*2 + 1], d = Math.hypot(x - cx, z - cz); if (Math.abs(d - r.r) < Math.max(3.5, r.hw*2)) { on++; if (i + 1 < e.n) cr += (x - cx)*(pts[(e.off + i + 1)*2 + 1] - z) - (z - cz)*(pts[(e.off + i + 1)*2] - x); } }
  if (on >= Math.max(4, e.n*0.6) && cr > 0) { e.bad = true; e.W = { round: true, name: 'Rond-point' }; ringBad++; } } }
console.log('tronçons d’anneau tournant dans le mauvais sens (ronds-points du jeu) :', ringBad);
const byRoad = new Map(); for (const e of E) { if (!byRoad.has(e.road)) byRoad.set(e.road, []); byRoad.get(e.road).push(e); }
const flip = [], del = [], skip = [];
for (const e of E) { if (!e.bad) continue; const opp = byRoad.get(e.road).filter(o => o !== e && o.dir === -e.dir && o.level === e.level);
  if (!opp.length) flip.push(e); else if (opp.some(o => o.bad)) skip.push(e); else del.push(e); }
const sum = (a) => Math.round(a.reduce((s, e) => s + e.len, 0));
console.log('arêtes à contresens :', E.filter(e => e.bad).length, '| à inverser (voie seule)', flip.length, sum(flip), 'm | à supprimer (sens interdit sur route à double sens)', del.length, sum(del), 'm | ignorées (les deux sens douteux)', skip.length);
const rb = E.filter(e => e.bad && e.W && e.W.round).length; console.log('dont ronds-points (sens horaire) :', rb);
const rep = { date: new Date().toISOString(), osm_voies_sens_unique: ways.filter(w => w.rule && !w.round).length, osm_ronds_points: ways.filter(w => w.round).length, inversees: flip.length, supprimees: del.length, ignorees: skip.length, ronds_points_corriges: rb,
  rues_sens_unique: [...new Set([...flip, ...del].filter(e => e.W && e.W.name).map(e => e.W.name))].sort(), conventions: 'conduite à droite ; ronds-points dans le sens inverse des aiguilles d’une montre' };
if (dry) { console.log(rep.rues_sens_unique.slice(0, 40).join(' | ')); process.exit(0); }
for (const e of flip) { const m = meta[e.id]; [m[1], m[2]] = [m[2], m[1]]; m[12] = -m[12];
  for (let i = 0; i < (e.n >> 1); i++) { const a = e.off + i, b = e.off + e.n - 1 - i; for (let c = 0; c < 2; c++) { const t = pts[a*2 + c]; pts[a*2 + c] = pts[b*2 + c]; pts[b*2 + c] = t; } const t = hh[a]; hh[a] = hh[b]; hh[b] = t; } }
const gone = new Set(del.map(e => e.id)), remap = new Map(); let k = 0; for (const m of meta) if (!gone.has(m[0])) remap.set(m[0], k++);
g.edges = meta.filter(m => !gone.has(m[0])).map(m => { const c = m.slice(); c[0] = remap.get(m[0]); c[7] = m[7] >= 0 && remap.has(m[7]) ? remap.get(m[7]) : -1; return c; });
const out = Buffer.alloc(4 + n*9); out.writeUInt32LE(n, 0); Buffer.from(pts.buffer).copy(out, 4); Buffer.from(hh.buffer).copy(out, 4 + n*8);
fs.writeFileSync(P, zlib.gzipSync(out, { level: 9 })); fs.writeFileSync(J, JSON.stringify(g)); fs.writeFileSync(D + 'trafic_osm_rapport.json', JSON.stringify(rep, null, 1)); console.log('graphe réécrit :', g.edges.length, 'arêtes');
