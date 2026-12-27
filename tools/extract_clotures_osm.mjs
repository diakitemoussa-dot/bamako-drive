// Extrait les CLÔTURES d'OpenStreetMap (barrier=wall|fence|gate|hedge|retaining_wall|city_wall|...) dans l'emprise de la carte du jeu et écrit data/clotures_osm.json
// (polylignes en coordonnées du jeu x, z ; portails en points). Données OSM : licence ODbL (c) les contributeurs d'OpenStreetMap, https://www.openstreetmap.org/copyright
//
//   node tools/extract_clotures_osm.mjs [--cache <dossier>] [--refetch] [--out data/clotures_osm.json] [--couverture]
//
// - Récupération : API Overpass (POST), 2 requêtes (clôtures ; parcelles/cours : landuse, amenity, ...), mises en cache dans --cache (réutilisées si présentes, sauf --refetch).
// - Calage OSM -> jeu : EXACTEMENT tools/sens_osm_lib.mjs `proj` (comme extract_sotrama_osm.mjs). Les bâtiments du jeu (--couverture) sont dans le repère du jeu ; les routes OSM
//   le sont via proj, donc aucun recalage supplémentaire n'est appliqué aux clôtures (le décalage « bâtiments » de lib_batiments.shiftBat ne concerne que les emprises de référence).
// - --couverture : part des bâtiments du jeu (boucles fermées de murs des dalles) ayant une clôture OSM à moins de 15 m (affichage seulement, n'écrit rien).
// Ne modifie aucun fichier existant : écrit seulement le fichier de sortie (+ le cache).
import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
import { proj, LAT0, LON0, R0, OX, OY } from './sens_osm_lib.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const CACHE = arg('--cache', path.join(os.tmpdir(), 'clotures_osm_cache')), OUT = arg('--out', path.join(ROOT, 'data/clotures_osm.json')), REFETCH = process.argv.includes('--refetch'), COUV = process.argv.includes('--couverture');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// emprise du jeu (m) -> latitude / longitude (inverse exact de proj), + 100 m de marge
const psi = (la) => Math.log(Math.tan(Math.PI/4 + la*Math.PI/360));
const inv = (x, z) => [(2*Math.atan(Math.exp(psi(LAT0) + (-z - OY)/R0)) - Math.PI/2)*180/Math.PI, (x - OX)/R0*180/Math.PI + LON0];
const GX0 = -2400, GX1 = 2600, GZ0 = -2800, GZ1 = 2700, M = 100;
const [N, W] = inv(GX0 - M, GZ0 - M), [S, E] = inv(GX1 + M, GZ1 + M);   // z sud = -lat : GZ0 (négatif) est au nord
const BB = [Math.min(S, N), Math.min(W, E), Math.max(S, N), Math.max(W, E)].map(v => +v.toFixed(5)).join(',');
const inGame = (p) => p[0] >= GX0 && p[0] <= GX1 && p[1] >= GZ0 && p[1] <= GZ1;

const Q_BARRIERS = `[out:json][timeout:240][bbox:${BB}];(way["barrier"];node["barrier"~"^(gate|entrance|lift_gate|swing_gate|sliding_gate|toll_booth)$"];);out geom tags;`;
const PARCEL_AMEN = 'school|kindergarten|college|university|hospital|clinic|doctors|place_of_worship|marketplace|police|fire_station|bus_station|townhall|courthouse|embassy|prison|community_centre|social_facility|library|theatre|cinema|bank|fuel|parking|research_institute';
const Q_PARCELS = `[out:json][timeout:240][bbox:${BB}];(way["landuse"~"^(residential|commercial|retail|industrial|institutional|education|religious|military|construction|garages|depot|farmyard|cemetery|brownfield|allotments)$"];rel["landuse"~"^(residential|commercial|retail|industrial|institutional|education|religious|military|cemetery)$"];way["amenity"~"^(${PARCEL_AMEN})$"];rel["amenity"~"^(school|college|university|hospital|place_of_worship|marketplace)$"];way["leisure"~"^(pitch|stadium|sports_centre|park|garden|playground)$"];way["office"="government"];);out geom tags;`;

async function overpass(name, q) {
  fs.mkdirSync(CACHE, { recursive: true }); const f = path.join(CACHE, name + '.json');
  if (!REFETCH && fs.existsSync(f)) { console.error('cache', f); return JSON.parse(fs.readFileSync(f, 'utf8')); }
  for (let k = 0; k < 6; k++) {
    let r; try { r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'osm-research-script/1.0', 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) }); } catch (e) { console.error(name, 'réseau', e.message); await sleep(15000*(k + 1)); continue; }
    if (r.ok) { const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { console.error(name, 'réponse non JSON, nouvel essai'); await sleep(15000*(k + 1)); continue; } if (j.remark) console.error(name, 'remarque Overpass :', j.remark); fs.writeFileSync(f, t); return j; }
    if (r.status === 400) throw new Error('Requête Overpass invalide : ' + (await r.text()).replace(/<[^>]+>/g, ' ').slice(0, 400));
    console.error(name, 'Overpass', r.status, '- nouvel essai dans', 20*(k + 1), 's'); await sleep(20000*(k + 1));
  }
  throw new Error('Overpass indisponible');
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const plen = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]); return s; };
const r1 = (v) => Math.round(v*10)/10;
const hNum = (v) => { if (v == null) return null; const m = /^\s*(\d+(?:[.,]\d+)?)/.exec(String(v)); return m ? +m[1].replace(',', '.') : null; };

async function main() {
  console.error('emprise Overpass (S,W,N,E) :', BB);
  const B = await overpass('barrieres', Q_BARRIERS);
  const lines = [], gates = [], ign = {};
  for (const e of B.elements) {
    const t = e.tags || {}, ty = t.barrier;
    if (e.type === 'node') { const p = proj([e.lat, e.lon]); if (inGame(p)) gates.push({ id: 'n' + e.id, type: ty, x: r1(p[0]), z: r1(p[1]), ...(t.access ? { access: t.access } : {}) }); continue; }
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
    if (/^(bollard|kerb|block|cycle_barrier|chain|log|jersey_barrier|height_restrictor|bump_gate|container|stile|turnstile|cattle_grid|sump_buster|rope|spikes|yes)$/.test(ty)) { ign[ty] = (ign[ty] || 0) + 1; continue; }   // obstacles ponctuels / bordures : pas des clôtures
    const pts = e.geometry.map(g => proj([g.lat, g.lon])); if (!pts.some(inGame)) continue;
    const closed = e.nodes && e.nodes.length > 3 && e.nodes[0] === e.nodes[e.nodes.length - 1];
    const o = { id: 'w' + e.id, type: ty, closed: !!closed, len: r1(plen(pts)), pts: pts.map(p => [r1(p[0]), r1(p[1])]) };
    const h = hNum(t.height); if (h != null) o.h = h; const mat = t.material || t.wall || t.fence_type; if (mat) o.mat = mat; if (t.access) o.access = t.access; if (t.layer) o.layer = +t.layer || t.layer; if (t.name) o.name = t.name;
    lines.push(o);
  }
  const byType = {}; for (const l of lines) { const k = byType[l.type] || (byType[l.type] = { n: 0, m: 0, avecHauteur: 0, avecMateriau: 0 }); k.n++; k.m += l.len; if (l.h != null) k.avecHauteur++; if (l.mat) k.avecMateriau++; }
  for (const k of Object.values(byType)) k.m = Math.round(k.m);
  const gType = {}; for (const g of gates) gType[g.type] = (gType[g.type] || 0) + 1;
  const total = Math.round(lines.reduce((s, l) => s + l.len, 0));

  const P = await overpass('parcelles', Q_PARCELS);
  const parcStats = {}; const parcRings = [];
  for (const e of P.elements) { const t = e.tags || {}, k = t.landuse ? 'landuse=' + t.landuse : t.amenity ? 'amenity=' + t.amenity : t.leisure ? 'leisure=' + t.leisure : t.office ? 'office=' + t.office : '?'; parcStats[k] = (parcStats[k] || 0) + 1;
    const geoms = e.type === 'way' ? [e.geometry] : (e.members || []).filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry).map(m => m.geometry);
    for (const g of geoms) { if (!g || g.length < 4) continue; parcRings.push({ k, ring: g.map(q => proj([q.lat, q.lon])) }); } }

  const stats = { objetsClotures: lines.length, longueurTotaleM: total, parType: byType, portailsEtEntrees: gates.length, portailsParType: gType, ignoresObstaclesPonctuels: ign, parcellesEtCoursOSM: parcStats };

  if (COUV) {   // couverture : bâtiments du jeu avec une clôture OSM (polyligne ou portail) à moins de 15 m
    const { allGameBuildings, isBat, centroid, segD, area, inside } = await import('./lib_batiments.mjs');
    const bats = allGameBuildings().filter(isBat); const C = 40, g = new Map();
    const add = (x, z, o) => { const k = Math.floor(x/C) + ',' + Math.floor(z/C); (g.get(k) || g.set(k, []).get(k)).push(o); };
    for (const l of lines) for (let i = 1; i < l.pts.length; i++) { const a = l.pts[i - 1], b = l.pts[i], n = Math.max(1, Math.ceil(dist(a, b)/C)); for (let s = 0; s <= n; s++) add(a[0] + (b[0] - a[0])*s/n, a[1] + (b[1] - a[1])*s/n, [a, b]); }
    for (const q of gates) add(q.x, q.z, [[q.x, q.z], [q.x, q.z]]);
    let near = 0, nearAll = 0; const R = 15;
    for (const b of bats) { const [cx, cz] = centroid(b.ring); let ok = false; for (let a = -1; a <= 1 && !ok; a++) for (let c = -1; c <= 1 && !ok; c++) for (const [p, q] of g.get((Math.floor(cx/C) + a) + ',' + (Math.floor(cz/C) + c)) || []) { if (b.ring.some(r => segD(r[0], r[1], p[0], p[1], q[0], q[1]) < R)) { ok = true; break; } } if (ok) near++; }
    // cours « institutionnelles » connues d'OSM (école, hôpital, lieu de culte, ministère, marché, stade... < 6 ha, hors résidentiel/parc/parking/terrain de sport) : bâtiments dont le centre est dedans
    const cours = parcRings.filter(p => !/^(landuse=(residential|cemetery|allotments)|leisure=(park|garden|pitch|playground)|amenity=parking)$/.test(p.k) && area(p.ring) < 60000); let inCour = 0, inCourEtClot = 0;
    for (const b of bats) { const [cx, cz] = centroid(b.ring); if (cours.some(p => inside(cx, cz, p.ring))) inCour++; }
    stats.coursOSM = { polygonesRetenus: cours.length, batimentsDedans: inCour, part: +(inCour/bats.length*100).toFixed(2) + ' %' };
    stats.couverture = { batimentsDuJeu: bats.length, avecClotureOSMa15m: near, part: +(near/bats.length*100).toFixed(2) + ' %' }; console.error('couverture', stats.couverture);
  }

  const out = { licence: 'Données OpenStreetMap (c) les contributeurs d\'OpenStreetMap, licence ODbL 1.0 : https://www.openstreetmap.org/copyright', source: 'API Overpass, requête barrier=* (voies) + barrier=gate|entrance|... (nœuds)', genere: new Date().toISOString().slice(0, 10),
    repere: 'coordonnées du jeu en mètres (x est, z sud), projection tools/sens_osm_lib.mjs proj(), sans le décalage shiftBat des emprises de bâtiments', emprise: { x: [GX0, GX1], z: [GZ0, GZ1] }, stats, clotures: lines, portails: gates };
  fs.writeFileSync(OUT, JSON.stringify(out)); console.error('écrit', OUT, (fs.statSync(OUT).size/1024).toFixed(0), 'Ko'); console.log(JSON.stringify(stats, null, 1));
}
main().catch(e => { console.error(e); process.exit(1); });
