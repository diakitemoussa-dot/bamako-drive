// Bibliothèque commune à tools/apply_osm_traffic.mjs (correction) et tools/verify_sens_osm.mjs (contrôle) : voies OSM de Bamako, calage OSM -> jeu, graphe de circulation,
// et classement de chaque CHAUSSÉE du graphe (route + sens + niveau) par rapport aux sens uniques / ronds-points d'OpenStreetMap.
import fs from 'fs'; import zlib from 'zlib'; import { readOsm } from './osm_parse.mjs';

// calage OSM -> jeu : projection de Mercator avec l'échelle de Blosm (R·cos(lat0) pour x ET z) ; décalage mesuré sur toute la carte (médiane d'écart route OSM / route du jeu 1,8 m,
// 25 % des points à moins de 0,5 m, aucune dérive). L'ancien calage « terre plate » (111320 / 110574 m par degré, OX -20) dérivait de 8 à 15 m aux extrémités nord et sud de la carte
// (échelle en z trop faible de 0,7 %), ce qui faussait l'appariement des routes parallèles loin du centre.
export const LAT0 = 12.6392, LON0 = -8.0032, R0 = 6378137*Math.cos(LAT0*Math.PI/180), OX = -21.5, OY = 20;
const psi = (la) => Math.log(Math.tan(Math.PI/4 + la*Math.PI/360));
export const proj = ([la, lo]) => [(lo - LON0)*Math.PI/180*R0 + OX, -((psi(la) - psi(LAT0))*R0 + OY)];   // x est, z sud
export const DRIVE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street', 'service']);
export const nameOf = (W) => W.name || (W.ref ? W.ref : '(sans nom : ' + W.hw + ')');

/** voies OSM pour voitures : règle de sens (1 = sens du tracé, -1 = sens inverse, 0 = double sens), rond-point, niveau (pont / sol) ; grille spatiale de segments */
export function loadOsm() {
  const O = readOsm(), segs = [], ways = [];
  for (const w of O.ways.values()) { const t = w.tags; if (!DRIVE.has(t.highway) || t.service === 'parking_aisle' || t.access === 'no' || t.access === 'private' || t.motor_vehicle === 'no') continue;
    let rule = 0; if (t.junction === 'roundabout' || t.junction === 'circular' || t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true') rule = 1; else if (t.oneway === '-1' || t.oneway === 'reverse') rule = -1;
    const pts = w.nds.map(id => O.nodes.get(id)).filter(Boolean).map(proj); if (pts.length < 2) continue;
    const W = { id: w.id, name: t.name || '', ref: t.ref || '', hw: t.highway, rule, round: t.junction === 'roundabout', up: (!!t.bridge && t.bridge !== 'no') || +(t.layer || 0) > 0, pts, len: 0 }; ways.push(W);
    for (let i = 1; i < pts.length; i++) { W.len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push({ ax: pts[i - 1][0], az: pts[i - 1][1], bx: pts[i][0], bz: pts[i][1], W }); } }
  const C = 30, grid = new Map(); segs.forEach((s, i) => { for (let a = Math.floor((Math.min(s.ax, s.bx) - 22)/C); a <= Math.floor((Math.max(s.ax, s.bx) + 22)/C); a++) for (let b = Math.floor((Math.min(s.az, s.bz) - 22)/C); b <= Math.floor((Math.max(s.az, s.bz) + 22)/C); b++) { const k = a + ',' + b; (grid.get(k) || grid.set(k, []).get(k)).push(i); } });
  /** voies OSM parallèles (|cos| >= 0.75) à moins de R m du point (x, z) de cap (hx, hz) : la plus proche tous sens confondus, la plus proche à contresens, la plus proche dans le bon sens / à double sens */
  function match(x, z, hx, hz, up, R = 12, anyLevel = false) { let near = null, bad = null, ok = null; const g = grid.get(Math.floor(x/C) + ',' + Math.floor(z/C)); if (!g) return null;
    for (const i of g) { const s = segs[i]; if (!anyLevel && s.W.up !== up) continue; const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx*dx + dz*dz; if (!L2) continue; let t = ((x - s.ax)*dx + (z - s.az)*dz)/L2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(s.ax + dx*t - x, s.az + dz*t - z), cs = (dx*hx + dz*hz)/Math.sqrt(L2); if (Math.abs(cs) < 0.75 || d > R) continue;
      const isBad = s.W.rule && cs*s.W.rule < 0; if (!near || d < near.d) near = { d, W: s.W, bad: !!isBad }; if (isBad) { if (!bad || d < bad.d) bad = { d, W: s.W }; } else if (!ok || d < ok.d) ok = { d, W: s.W }; }
    return near ? { near, bad, ok } : null; }
  return { O, ways, segs, match };
}

/** graphe de circulation : métadonnées (tableaux du JSON), points (x, z), hauteurs, arêtes objets */
export function loadGraph(jsonPath, ptsPath) {
  const g = JSON.parse(fs.readFileSync(jsonPath, 'utf8')), raw = zlib.gunzipSync(fs.readFileSync(ptsPath)), n = raw.readUInt32LE(0);
  const pts = new Float32Array(raw.buffer.slice(raw.byteOffset + 4, raw.byteOffset + 4 + n*8)), hh = new Uint8Array(raw.buffer.slice(raw.byteOffset + 4 + n*8, raw.byteOffset + 4 + n*9));
  const meta = g.edges, E = meta.map(m => ({ id: m[0], from: m[1], to: m[2], len: m[3], limit: m[4], lane: m[5], nl: m[6], par: m[7], rank: m[8], level: m[9], bridge: m[10], road: m[11], dir: m[12], off: m[13], n: m[14], up: !!(m[9] || m[10]) }));
  const px = (e, i) => pts[(e.off + i)*2], pz = (e, i) => pts[(e.off + i)*2 + 1];
  const head = (e, i) => { const j = Math.min(e.n - 1, i + 2), k = Math.max(0, i - 2), hx = px(e, j) - px(e, k), hz = pz(e, j) - pz(e, k), l = Math.hypot(hx, hz) || 1; return [hx/l, hz/l]; };
  return { g, meta, E, pts, hh, n, px, pz, head };
}

/** une CHAUSSÉE = route du graphe + sens + niveau. Ses voies parallèles (nl = 2) roulent dans le même sens ; la voie intérieure d'une chaussée double peut être plus proche de la voie OSM
 *  d'en face sans être à contresens : on cumule donc les échantillons de toutes les voies. Un échantillon est « mauvais » si la voie OSM parallèle la plus proche est à sens unique et opposée
 *  (avec 1 m de marge sur la meilleure voie compatible), « bon » si elle est à sens unique et alignée, non décidé si c'est une voie à double sens. */
export function classifyGroups(G, osm, R = 12, fallbackLevel = true) {
  const { E, px, pz, head } = G, groups = new Map(); let ambigus = 0;
  for (const e of E) { let ok = 0, bad = 0, xlev = 0; const Wok = {}, Wbad = {}, step = 2;
    for (let i = 0; i < e.n; i += step) { const [hx, hz] = head(e, i); let m = osm.match(px(e, i), pz(e, i), hx, hz, e.up, R), xl = false; if (!m && fallbackLevel) { m = osm.match(px(e, i), pz(e, i), hx, hz, e.up, R, true); xl = !!m; } if (!m || !m.near.W.rule) continue; if (xl) xlev++;
      if (m.near.bad) { if (m.ok && m.ok.d < m.near.d + 1) { ambigus++; continue; } bad++; Wbad[m.near.W.id] = (Wbad[m.near.W.id] || 0) + 1; }
      else { if (m.bad && m.bad.d < m.near.d + 1) { ambigus++; continue; } ok++; Wok[m.near.W.id] = (Wok[m.near.W.id] || 0) + 1; } }
    const k = e.road + '|' + e.dir + '|' + e.up; let q = groups.get(k); if (!q) groups.set(k, q = { key: k, road: e.road, dir: e.dir, up: e.up, es: [], ok: 0, bad: 0, tot: 0, Wok: {}, Wbad: {} });
    q.es.push(e); q.ok += ok; q.bad += bad; q.xl = (q.xl || 0) + xlev; q.tot += Math.ceil(e.n/step); for (const w in Wok) q.Wok[w] = (q.Wok[w] || 0) + Wok[w]; for (const w in Wbad) q.Wbad[w] = (q.Wbad[w] || 0) + Wbad[w]; }
  const top = (o) => { const ent = Object.entries(o).sort((a, b) => b[1] - a[1]); return ent.length ? osm.ways.find(w => w.id === ent[0][0]) : null; };
  for (const q of groups.values()) { q.dec = q.ok + q.bad; q.len = q.es.reduce((s, e) => s + e.len, 0); q.Wb = top(q.Wbad); q.Wo = top(q.Wok); q.verdict = !q.dec ? 'non_verifiee' : !q.bad ? 'conforme' : q.bad >= 0.6*q.dec && q.bad >= 2 ? 'contresens' : q.bad >= 0.5*q.dec ? 'douteuse' : 'partielle'; }
  // chaussée opposée (même route, sens contraire, même niveau)
  for (const q of groups.values()) q.opp = groups.get(q.road + '|' + (-q.dir) + '|' + q.up) || null;
  return { groups, ambigus };
}

/** ARÊTES INTERDITES AUX VOITURES : arêtes du graphe qui suivent une voie OSM où les voitures ne passent pas (access=no/private/customers, motor_vehicle=no, voie piétonne / sentier / piste /
 *  allée de parking / accès privé) sans voie carrossable à côté, ou qui traversent une zone militaire, un marché ou un terrain de sport. Retourne Map(id d'arête -> raison).
 *  Ces arêtes restent dans le graphe (rendu, piétons, accessoires) mais portent le drapeau « noCar » (16e valeur de data/graph.json) : le trafic IA et les missions les évitent. */
const NOCAR_HW = new Set(['pedestrian', 'footway', 'path', 'track', 'steps', 'cycleway', 'bridleway', 'corridor', 'platform']);
export function findNoCar(G, osm, R = 5) {
  const { O } = osm, { E, px, pz } = G, forb = [], allow = [], zones = [];
  for (const w of O.ways.values()) { const t = w.tags, pts = w.nds.map(id => O.nodes.get(id)).filter(Boolean).map(proj); if (pts.length < 2) continue;
    if (!t.highway || t.area === 'yes') { const k = t.landuse === 'military' ? 'zone militaire' : t.amenity === 'marketplace' ? 'marché' : (t.leisure === 'pitch' || t.leisure === 'stadium') ? 'terrain de sport' : null; if (k && pts.length >= 4) zones.push({ k, pts }); continue; }
    const noAcc = (t.access && !['yes', 'permissive', 'destination', 'delivery'].includes(t.access)) || ['no', 'private', 'customers'].includes(t.motor_vehicle) || ['no', 'private'].includes(t.vehicle) || ['no', 'private'].includes(t.motorcar);
    const bad = NOCAR_HW.has(t.highway) || t.service === 'parking_aisle' || t.service === 'driveway' || noAcc;
    const W = { pts, why: NOCAR_HW.has(t.highway) ? 'voie ' + t.highway : t.service === 'parking_aisle' || t.service === 'driveway' ? 'service ' + t.service : 'accès ' + (t.access || t.motor_vehicle || t.vehicle || t.motorcar) };
    if (DRIVE.has(t.highway) && !bad) allow.push(W); else if (bad) forb.push(W); }
  const C = 20, index = (arr) => { const g = new Map(), S = []; for (const W of arr) for (let i = 1; i < W.pts.length; i++) { const s = { ax: W.pts[i - 1][0], az: W.pts[i - 1][1], bx: W.pts[i][0], bz: W.pts[i][1], W }; S.push(s);
      for (let a = Math.floor((Math.min(s.ax, s.bx) - R)/C); a <= Math.floor((Math.max(s.ax, s.bx) + R)/C); a++) for (let b = Math.floor((Math.min(s.az, s.bz) - R)/C); b <= Math.floor((Math.max(s.az, s.bz) + R)/C); b++) { const k = a + ',' + b; (g.get(k) || g.set(k, []).get(k)).push(s); } }
    return (x, z) => { let best = null; for (const s of g.get(Math.floor(x/C) + ',' + Math.floor(z/C)) || []) { const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx*dx + dz*dz || 1; let t = ((x - s.ax)*dx + (z - s.az)*dz)/L2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(s.ax + dx*t - x, s.az + dz*t - z); if (d <= R && (!best || d < best.d)) best = { d, W: s.W }; } return best; }; };
  const nf = index(forb), na = index(allow), inside = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0])*(z - p[i][1])/(p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
  const res = new Map();
  for (const e of E) { let tot = 0, f = 0, a = 0; const why = {}, zk = {};
    for (let i = 0; i < e.n; i += 2) { tot++; const x = px(e, i), z = pz(e, i), bf = nf(x, z), ba = na(x, z); if (ba) a++; if (bf && (!ba || bf.d < ba.d - 1)) { f++; why[bf.W.why] = (why[bf.W.why] || 0) + 1; }
      for (const Z of zones) { if (inside(x, z, Z.pts)) { zk[Z.k] = (zk[Z.k] || 0) + 1; break; } } }
    const top = (o) => Object.entries(o).sort((p, q) => q[1] - p[1])[0];
    if (f >= Math.max(2, 0.4*tot) && a <= 0.5*tot) res.set(e.id, top(why)[0]); else { const z = top(zk); if (z && z[1] >= 0.8*tot) res.set(e.id, z[0]); } }
  return res;
}
