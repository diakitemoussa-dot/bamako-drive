// Sens de circulation réels de Bamako (OpenStreetMap) appliqués au graphe de circulation du jeu.
//  - voies à SENS UNIQUE (oneway=yes/-1) et RONDS-POINTS (junction=roundabout : sens du tracé = sens inverse des aiguilles d'une montre, conduite à droite) ;
//  - une CHAUSSÉE du graphe (route + sens + niveau) qui roule à contresens de la voie OSM à sens unique qui la longe est : INVERSÉE si c'est la seule du graphe sur cette route,
//    SUPPRIMÉE si la route est à double sens dans le graphe (la chaussée du bon sens reste) ; si les deux sens sont à contresens (données contradictoires) : ignorée et signalée.
// Calage OSM -> jeu et classement des chaussées : tools/sens_osm_lib.mjs (projection de Mercator ; l'ancien calage « terre plate » dérivait de 8 à 15 m aux extrémités nord et sud de la carte,
// ce qui avait fait manquer ~230 chaussées à contresens, voir tools/apply_osm_traffic_avant_sens.mjs). Sources OSM brutes : blosm_data/osm (voir osm_parse.mjs).
// Usage : node tools/apply_osm_traffic.mjs [--dry]
//   Part TOUJOURS de la sauvegarde data/graph_avant_osm.json / graph_pts_avant_osm.bin.gz (graphe d'origine, créée au premier passage) : le script est donc rejouable.
//   Écrit data/graph.json, data/graph_pts.bin.gz et data/trafic_osm_rapport.json. Vérification ensuite : node tools/verify_sens_osm.mjs
import fs from 'fs'; import zlib from 'zlib'; import { fileURLToPath } from 'url'; import { loadOsm, loadGraph, classifyGroups, findNoCar, nameOf, LAT0, LON0, OX, OY } from './sens_osm_lib.mjs';
const D = fileURLToPath(new URL('../data/', import.meta.url)), dry = process.argv.includes('--dry');
const J = D + 'graph.json', P = D + 'graph_pts.bin.gz', JB = D + 'graph_avant_osm.json', PB = D + 'graph_pts_avant_osm.bin.gz';
if (!dry && !fs.existsSync(JB)) { fs.copyFileSync(J, JB); fs.copyFileSync(P, PB); }
const osm = loadOsm(), G = loadGraph(fs.existsSync(JB) ? JB : J, fs.existsSync(PB) ? PB : P), { E, meta, pts, hh, n, px, pz } = G;
const { groups } = classifyGroups(G, osm);
// ronds-points du jeu (blosm_data/roundabouts.json) : tout tronçon de l'anneau tourné dans le sens des aiguilles d'une montre (circulation à droite = sens inverse) est à contresens
const ringBad = new Set(); { const RB = JSON.parse(fs.readFileSync('C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/roundabouts.json', 'utf8'));
  for (const r of RB) { const cx = r.cx, cz = -r.cy; for (const e of E) { if (e.level !== 0 || e.n < 3) continue; let on = 0, cr = 0; for (let i = 0; i < e.n; i++) { const x = px(e, i), z = pz(e, i), d = Math.hypot(x - cx, z - cz); if (Math.abs(d - r.r) < Math.max(3.5, r.hw*2)) { on++; if (i + 1 < e.n) cr += (x - cx)*(pz(e, i + 1) - z) - (z - cz)*(px(e, i + 1) - x); } }
    if (on >= Math.max(4, e.n*0.6) && cr > 0) ringBad.add(e.road + '|' + e.dir + '|' + e.up); } } }
// règle « bretelle » : chaussée DOUTEUSE (au moins la moitié des échantillons à contresens) dont la chaussée opposée est CONFORME à OSM -> un seul sens est possible, on garde le conforme
const flip = [], del = [], skip = [], doubtful = [];
for (const q of groups.values()) { const ring = ringBad.has(q.key), bad = q.verdict === 'contresens' || (ring && q.verdict !== 'conforme') || (q.verdict === 'douteuse' && q.opp && q.opp.verdict === 'conforme' && q.len >= 60); if (!bad) { if (q.verdict === 'douteuse') doubtful.push(q); continue; }
  q.ring = ring || !!(q.Wb && q.Wb.round); q.why = ring && q.verdict !== 'contresens' ? 'anneau horaire' : q.verdict === 'douteuse' ? 'OSM (majorité, sens opposé conforme)' : 'OSM';
  if (!q.opp) flip.push(q); else if (q.opp.verdict === 'contresens' || q.opp.verdict === 'douteuse' || ringBad.has(q.opp.key)) skip.push(q); else del.push(q); }
const ne = (a) => a.reduce((s, q) => s + q.es.length, 0), sum = (a) => Math.round(a.reduce((s, q) => s + q.len, 0));
console.log('chaussées à contresens :', flip.length + del.length + skip.length, '| à inverser (voie seule)', flip.length, '(' + ne(flip) + ' arêtes,', sum(flip), 'm) | à supprimer (sens interdit sur route à double sens)', del.length, '(' + ne(del) + ' arêtes,', sum(del), 'm) | ignorées (les deux sens douteux)', skip.length, '| douteuses non modifiées', doubtful.length);
const rb = [...flip, ...del].filter(q => q.ring).length; console.log('dont ronds-points (sens horaire) :', rb);
const noCar = findNoCar(G, osm), noCarKept = [...noCar.keys()].filter(id => true);   // arêtes interdites aux voitures (voir sens_osm_lib.mjs) : drapeau dans graph.json, pas de suppression
const nocarWhy = {}; for (const [id, w] of noCar) nocarWhy[w] = (nocarWhy[w] || 0) + 1;
console.log('arêtes interdites aux voitures (privé / zone militaire / piéton / marché / terrain de sport) :', noCar.size, '(' + Math.round([...noCar.keys()].reduce((a, id) => a + E[id].len, 0)) + ' m)', JSON.stringify(nocarWhy));
const streetsOf = (a) => a.map(q => q.Wb ? nameOf(q.Wb) : q.ring ? 'Rond-point' : null).filter(Boolean);
const rep = { date: new Date().toISOString(), osm_voies_sens_unique: osm.ways.filter(w => w.rule && !w.round).length, osm_ronds_points: osm.ways.filter(w => w.round).length, inversees: ne(flip), supprimees: ne(del), ignorees: ne(skip), ronds_points_corriges: rb,
  rues_sens_unique: [...new Set(streetsOf([...flip, ...del]))].sort(), conventions: 'conduite à droite ; ronds-points dans le sens inverse des aiguilles d’une montre',
  chaussees_inversees: flip.length, chaussees_supprimees: del.length, chaussees_douteuses_non_modifiees: doubtful.length, calage: 'Mercator R·cos(lat0), lat0 ' + LAT0 + ' lon0 ' + LON0 + ' décalage ' + OX + ' / ' + OY + ' m', source_osm: 'blosm_data/osm (Overpass, 28/10/2026)', aretes_interdites_voitures: noCar.size, aretes_interdites_voitures_m: Math.round([...noCar.keys()].reduce((a, id) => a + E[id].len, 0)), aretes_interdites_raisons: nocarWhy };
if (dry) { console.log(rep.rues_sens_unique.join(' | ')); for (const q of [...flip, ...del, ...skip]) console.log(' ', (flip.includes(q) ? 'INVERSER ' : del.includes(q) ? 'SUPPRIMER' : 'IGNORER  '), q.es.map(e => e.id).join('/').padEnd(10), (q.Wb ? nameOf(q.Wb) : 'Rond-point').padEnd(34), q.bad + '/' + q.dec, 'L', Math.round(q.len), q.why); process.exit(0); }
for (const q of flip) for (const e of q.es) { const m = meta[e.id]; [m[1], m[2]] = [m[2], m[1]]; m[12] = -m[12]; if (m[6] === 2) m[5] = 1 - m[5];   // from <-> to, sens, et voie droite <-> gauche pour une chaussée à 2 voies (les points retournés d'une voie deviennent ceux de l'autre côté)
  for (let i = 0; i < (e.n >> 1); i++) { const a = e.off + i, b = e.off + e.n - 1 - i; for (let c = 0; c < 2; c++) { const t = pts[a*2 + c]; pts[a*2 + c] = pts[b*2 + c]; pts[b*2 + c] = t; } const t = hh[a]; hh[a] = hh[b]; hh[b] = t; } }
for (const id of noCar.keys()) meta[id][15] = 1;   // 16e valeur : arête interdite aux voitures (trafic IA et missions l'évitent)
const gone = new Set(del.flatMap(q => q.es.map(e => e.id))), remap = new Map(); let k = 0; for (const m of meta) if (!gone.has(m[0])) remap.set(m[0], k++);
G.g.edges = meta.filter(m => !gone.has(m[0])).map(m => { const c = m.slice(); c[0] = remap.get(m[0]); c[7] = m[7] >= 0 && remap.has(m[7]) ? remap.get(m[7]) : -1; return c; });
const out = Buffer.alloc(4 + n*9); out.writeUInt32LE(n, 0); Buffer.from(pts.buffer).copy(out, 4); Buffer.from(hh.buffer).copy(out, 4 + n*8);
fs.writeFileSync(P, zlib.gzipSync(out, { level: 9 })); fs.writeFileSync(J, JSON.stringify(G.g)); fs.writeFileSync(D + 'trafic_osm_rapport.json', JSON.stringify(rep, null, 1)); console.log('graphe réécrit :', G.g.edges.length, 'arêtes');
