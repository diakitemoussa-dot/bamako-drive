// Extrait les STATIONS-SERVICE d'OpenStreetMap (amenity=fuel, nœuds / chemins / relations) dans l'emprise de la carte du jeu, avec leurs objets associés (bâtiments, auvents,
// voies de service, boutiques, lavages...), et écrit data/stations_service.json : position, emprise, dimensions, orientation, route la plus proche, bâtiments du jeu à remplacer.
// Données OSM : licence ODbL (c) les contributeurs d'OpenStreetMap, https://www.openstreetmap.org/copyright
//
//   node tools/extract_stations_osm.mjs [--cache <dossier>] [--refetch] [--out data/stations_service.json] [--sans-jeu]
//
// - Récupération : API Overpass (POST, 429/504 -> nouvel essai), 3 requêtes mises en cache dans --cache (réutilisées si présentes, sauf --refetch).
// - Calage OSM -> jeu : EXACTEMENT tools/sens_osm_lib.mjs `proj` (comme extract_sotrama_osm.mjs / extract_clotures_osm.mjs). Les bâtiments du jeu sont, eux, décalés d'environ (-1,0 ; -2,1) m
//   par rapport à cette projection (lib_batiments.shiftBat) : la comparaison avec les bâtiments du jeu applique ce décalage aux emprises OSM, les coordonnées écrites restent en `proj` pur.
// - Hauteur du sol : grille h0 des dalles (lib_tuiles_arbres.ground). Routes : data/roads.json (polylignes du jeu) et routes OSM (noms).
// - Complément manuel : tools/stations_complement.json (si présent) = stations connues hors OSM (non placées), fusionnées dans `manquantes_non_placees`.
// Ne modifie aucun fichier existant : écrit seulement le fichier de sortie (+ le cache).
import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
import { proj, LAT0, LON0, R0, OX, OY } from './sens_osm_lib.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const CACHE = arg('--cache', path.join(os.tmpdir(), 'stations_osm_cache')), OUT = arg('--out', path.join(ROOT, 'data/stations_service.json')), REFETCH = process.argv.includes('--refetch'), SANS_JEU = process.argv.includes('--sans-jeu');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const psi = (la) => Math.log(Math.tan(Math.PI/4 + la*Math.PI/360));
const inv = (x, z) => [(2*Math.atan(Math.exp(psi(LAT0) + (-z - OY)/R0)) - Math.PI/2)*180/Math.PI, (x - OX)/R0*180/Math.PI + LON0];
const GX0 = -2400, GX1 = 2600, GZ0 = -2800, GZ1 = 2700, M = 100;
const [N, W] = inv(GX0 - M, GZ0 - M), [S, E] = inv(GX1 + M, GZ1 + M);
const BB = [Math.min(S, N), Math.min(W, E), Math.max(S, N), Math.max(W, E)].map(v => +v.toFixed(5)).join(',');
const inGame = (p) => p[0] >= GX0 && p[0] <= GX1 && p[1] >= GZ0 && p[1] <= GZ1;

const MARQUES = 'Total|Shell|Oryx|Star ?Oil|Petrolex|Vivo|Mobil|Texaco|Sodigaz|Corlay|Gulf|Puma|Yaoutchi|Petro|Station|Essence|Carburant|Oil|Energies|Ola |Libya|Mali ?Oil|Kabo|Sonef|Delta|Afriquia|Kalou|Cheick'
const Q_FUEL = `[out:json][timeout:240][bbox:${BB}];(nwr["amenity"="fuel"];nwr["shop"="fuel"];nwr["fuel"];nwr["amenity"="charging_station"];nwr["brand"~"^(${MARQUES})",i]["building"!~"."];nwr["name"~"(${MARQUES})",i]["highway"!~"."]["building"!~"."]["amenity"!~"^(school|place_of_worship|restaurant|cafe|bank|marketplace|bus_station)$"]["public_transport"!~"."]["railway"!~"."];nwr["industrial"~"fuel|oil"];nwr["man_made"="storage_tank"];nwr["landuse"="depot"];);out geom tags;`;
const Q_NEAR = `[out:json][timeout:240][bbox:${BB}];(nwr["amenity"="fuel"];nwr["shop"="fuel"];)->.f;(way(around.f:110)["building"];way(around.f:110)["highway"="service"];way(around.f:110)["highway"~"^(primary|secondary|tertiary|trunk|residential|unclassified)(_link)?$"];nwr(around.f:110)["amenity"~"^(car_wash|car_repair|restaurant|cafe|parking|bank|atm|pharmacy|marketplace)$"];nwr(around.f:110)["shop"];nwr(around.f:110)["man_made"];nwr(around.f:110)["covered"];nwr(around.f:110)["roof:shape"];nwr(around.f:110)["canopy"];node(around.f:70)["barrier"~"^(gate|entrance|lift_gate|toll_booth)$"];node(around.f:70)["entrance"];way(around.f:110)["barrier"~"^(wall|fence|retaining_wall)$"];way(around.f:110)["landuse"];);out geom tags;`;
const Q_ROADS = `[out:json][timeout:240][bbox:${BB}];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service)(_link)?$"]["name"];);out tags geom;`;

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

// ---------- géométrie plane ----------
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r1 = (v) => Math.round(v*10)/10, r2 = (v) => Math.round(v*100)/100;
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0])*(r[j][1] - r[i][1]); return Math.abs(a/2); };
const centroid = (r) => { let n = r.length; if (n > 1 && dist(r[0], r[n - 1]) < 1e-6) n--; let x = 0, z = 0; for (let i = 0; i < n; i++) { x += r[i][0]; z += r[i][1]; } return [x/n, z/n]; };
const bbox = (r) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of r) { if (p[0] < a) a = p[0]; if (p[0] > c) c = p[0]; if (p[1] < b) b = p[1]; if (p[1] > d) d = p[1]; } return [a, b, c, d]; };
function inside(x, z, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0])*(z - p[i][1])/(p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; }
const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = dx*dx + dz*dz, u = L > 0 ? Math.max(0, Math.min(1, ((x - ax)*dx + (z - az)*dz)/L)) : 0; return Math.hypot(x - ax - u*dx, z - az - u*dz); };
/** rectangle orienté d'aire minimale : { cx, cz, w (long), d (court), ang (axe long, radians, atan2(z, x) du repère du jeu) } */
function obb(r) { let best = null; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; if (dist(p, q) < 1e-6) continue; const a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(a), s = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const k of r) { const u = k[0]*c + k[1]*s, v = -k[0]*s + k[1]*c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } const A = (u1 - u0)*(v1 - v0); if (!best || A < best.A) best = { A, a, c, s, u0, u1, v0, v1 }; }
  if (!best) return null; const { a, c, s, u0, u1, v0, v1 } = best, mu = (u0 + u1)/2, mv = (v0 + v1)/2; let w = u1 - u0, d = v1 - v0, ang = a; if (d > w) { [w, d] = [d, w]; ang = a + Math.PI/2; }
  return { cx: mu*c - mv*s, cz: mu*s + mv*c, w, d, ang }; }
const axisDeg = (a) => { let d = a*180/Math.PI; d = ((d % 180) + 180) % 180; return r1(d); };   // axe (0..180), 0 = est-ouest du jeu (+x), 90 = nord-sud ; z croît vers le sud
const hull = (pts) => { const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) return P; const cr = (o, a, b) => (a[0] - o[0])*(b[1] - o[1]) - (a[1] - o[1])*(b[0] - o[0]); const lo = []; for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } const up = []; for (const p of [...P].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } return lo.slice(0, -1).concat(up.slice(0, -1)); };
const polyD = (x, z, r) => { let m = 1e9; for (let i = 0, j = r.length - 1; i < r.length; j = i++) m = Math.min(m, segD(x, z, r[j][0], r[j][1], r[i][0], r[i][1])); return inside(x, z, r) ? 0 : m; };
const lineD = (x, z, L) => { let m = 1e9, bi = -1; for (let i = 1; i < L.length; i++) { const d = segD(x, z, L[i - 1][0], L[i - 1][1], L[i][0], L[i][1]); if (d < m) { m = d; bi = i; } } return { d: m, i: bi }; };
const shiftBat = ([x, z]) => [x - 0.999 - 0.014*x/1000 + 0.087*z/1000, z - 2.057 + 0.022*x/1000 + 0.002*z/1000];

const geomOf = (e) => (e.geometry || []).map(g => proj([g.lat, g.lon]));
/** forme d'un élément OSM : { kind: 'point'|'ligne'|'surface', pts, ring } (relations : anneaux extérieurs fusionnés par chemin, le plus grand d'abord) */
function shapeOf(e) {
  if (e.type === 'node') return { kind: 'point', pts: [proj([e.lat, e.lon])] };
  if (e.type === 'way') { const p = geomOf(e); if (p.length >= 4 && dist(p[0], p[p.length - 1]) < 0.01) return { kind: 'surface', pts: p, ring: p.slice(0, -1) }; return { kind: 'ligne', pts: p }; }
  const rings = []; for (const m of e.members || []) if (m.type === 'way' && m.role !== 'inner' && m.geometry) { const p = m.geometry.map(g => proj([g.lat, g.lon])); if (p.length >= 4 && dist(p[0], p[p.length - 1]) < 0.01) rings.push(p.slice(0, -1)); }
  rings.sort((a, b) => area(b) - area(a)); return rings.length ? { kind: 'surface', pts: rings[0], ring: rings[0], rings } : { kind: 'ligne', pts: [] };
}

async function main() {
  console.error('emprise Overpass (S,W,N,E) :', BB);
  const F = await overpass('fuel', Q_FUEL), NEAR = await overpass('autour', Q_NEAR), RD = await overpass('routes_nommees', Q_ROADS);
  // --- éléments de carburant ---
  const items = [];
  for (const e of F.elements) { const sh = shapeOf(e); if (!sh.pts.length) continue; const c = sh.ring ? centroid(sh.ring) : sh.pts[Math.floor(sh.pts.length/2)]; if (!inGame(c)) continue; items.push({ id: e.type[0] + e.id, e, t: e.tags || {}, sh, c }); }
  const isFuel = (it) => it.t.amenity === 'fuel' || it.t.shop === 'fuel' || !!it.t.fuel;
  const fuels = items.filter(isFuel), autres = items.filter(it => !isFuel(it));
  console.error('éléments fuel :', fuels.length, '| autres éléments liés (marque / nom) :', autres.length);
  // --- regroupement : un nœud et une emprise de la même station (même marque ou à moins de 45 m) ---
  const groups = []; const used = new Set();
  const surf = fuels.filter(f => f.sh.kind === 'surface').sort((a, b) => area(b.sh.ring) - area(a.sh.ring)), pts = fuels.filter(f => f.sh.kind !== 'surface');
  for (const s of surf) { if (used.has(s.id)) continue; used.add(s.id); groups.push({ main: s, parts: [s] }); }
  for (const p of pts) { // rattache le point à une emprise qui le contient / le frôle (<= 25 m), sinon nouveau groupe ; chemins en ligne : rattachés de même
    let best = null; for (const g of groups) { const ring = g.main.sh.ring; if (!ring) continue; const d = polyD(p.c[0], p.c[1], ring); if (d <= 25 && (!best || d < best.d)) best = { g, d }; }
    if (!best) for (const g of groups) { if (g.main.sh.ring) continue; const d = Math.min(...g.parts.map(q => dist(q.c, p.c))); if (d <= 15 && (!best || d < best.d)) best = { g, d }; }   // nœuds à moins de 15 m : même station
    if (best) { best.g.parts.push(p); } else groups.push({ main: p, parts: [p] }); }
  // les surfaces proches (<= 40 m) d'une autre surface de même marque/nom sont fusionnées : doublons (auvent + terrain)
  // (on garde le groupe tel quel mais on signale les chevauchements)
  const OT = [], toEl = (e) => ({ id: e.type[0] + e.id, tags: e.tags || {}, sh: shapeOf(e) });
  for (const e of NEAR.elements) { const o = toEl(e); if (o.sh.pts.length) OT.push(o); }
  // --- routes (jeu : data/roads.json ; OSM : routes nommées) ---
  const roadsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roads.json'), 'utf8'));
  const gameRoads = roadsJson.map((r, i) => { const L = []; for (let k = 0; k + 1 < r.p.length; k += 2) L.push([r.p[k], r.p[k + 1]]); return { i, w: r.w, c: r.c, t: r.t, L }; });
  const osmRoads = RD.elements.filter(e => e.type === 'way' && e.geometry).map(e => ({ id: 'w' + e.id, name: e.tags.name || e.tags.ref || '', hw: e.tags.highway, rule: e.tags.oneway, L: geomOf(e) })).filter(r => r.name);
  const maskOf = (x, z) => { let best = null; for (const r of osmRoads) { if (r.hw === 'service' ) continue; const q = lineD(x, z, r.L); if (!best || q.d < best.d) best = { r, ...q }; } return best; };
  const nearestGameRoad = (x, z, maxD = 80) => { let best = null; for (const r of gameRoads) { if (r.t) continue; const q = lineD(x, z, r.L); if (!best || q.d < best.d) best = { r, ...q }; } return best && best.d <= maxD ? best : null; };

  // --- jeu : sol et bâtiments ---
  let deckAt = () => null, ground = () => null, bats = [], hasGame = false, obbG = obb;
  if (!SANS_JEU) { try { const lb = await import('./lib_batiments.mjs'); ground = lb.ground; deckAt = (await import('./lib_tuiles_arbres.mjs')).deck; console.error('lecture des bâtiments du jeu (toutes les dalles)...'); bats = lb.allGameBuildings().filter(lb.isBat).map(b => ({ ring: b.ring, bb: bbox(b.ring), A: area(b.ring), h: b.h, g: b.g, ytop: b.ytop, ix: b.ix, iz: b.iz })); hasGame = true; console.error('bâtiments du jeu :', bats.length); } catch (e) { console.error('lecture du jeu impossible :', e.message); } }
  const gYs = (x, z) => { const g = ground(x, z); return g === null || g === undefined || !(g > -50) ? null : r2(g); };
  // couverture de l'emprise par du jeu : surface commune (échantillonnage 1 m)
  const overlapArea = (ringA, ringB) => { const b = bbox(ringA); let n = 0; for (let x = b[0] + 0.5; x < b[2]; x += 1) for (let z = b[1] + 0.5; z < b[3]; z += 1) if (inside(x, z, ringA) && inside(x, z, ringB)) n++; return n; };

  // --- POI « nom de station » sans amenity=fuel (bureaux, boutiques...) : candidats, rattachés à une station proche (<= 60 m) ou ajoutés comme stations « poi » ---
  const NOMRE = /station|essence|shell|total|oryx|oil|ola [eé]nergie|yara|corridor|bally|petro|libya|\bstar\b|sds/i, EXCL = /direction|bijouterie|dibiterie|police|petroglyph|xtigi|togola|bozola|msan|site mobile|onapuma/i;
  const poiCand = autres.filter(o => o.e.type === 'node' && NOMRE.test((o.t.name || '') + ' ' + (o.t.brand || '')) && !EXCL.test(o.t.name || '') && !o.t.route && !o.t.public_transport && o.t.amenity !== 'police' && o.t.man_made !== 'storage_tank');
  const gDist = (g, p) => { let m = 1e9; for (const q of g.parts) { const d = q.sh.ring ? polyD(p[0], p[1], q.sh.ring) : dist(q.c, p); if (d < m) m = d; } return m; };
  const poiLies = new Map(); for (const g of groups) poiLies.set(g, []);
  const fuelGroups = [...groups]; for (const o of poiCand) { let best = null; for (const g of fuelGroups) { const d = gDist(g, o.c); if (!best || d < best.d) best = { g, d }; } if (best && best.d <= 60) poiLies.get(best.g).push(o); else { const g = { main: o, parts: [o], poi: true }; groups.push(g); poiLies.set(g, []); } }
  // --- association EXCLUSIVE des objets proches (auvents, bâtiments, boutiques, accès) à la station la plus proche ---
  const ASSOC = new Map(); for (const g of groups) ASSOC.set(g, { roofs: [], bldgs: [], covered: [], shops: [], gates: [], serv: [] });
  const isRoof = (o) => o.tags.building === 'roof' || o.tags.building === 'canopy' || !!o.tags.canopy || !!o.tags['roof:shape'] || /canopy|roof/.test(o.tags.man_made || '');
  const surfG = (g) => g.parts.find(q => q.sh.ring);
  const fuelIds = new Set(fuels.map(f => f.id));
  for (const o of OT) { if (fuelIds.has(o.id)) continue; const isR = o.sh.ring && isRoof(o), isB = o.sh.ring && o.tags.building && !isR, isC = o.sh.kind === 'ligne' && o.tags.covered === 'yes', isS = o.tags.shop && o.tags.shop !== 'fuel' && o.sh.kind === 'point', isG = o.sh.kind === 'point' && (o.tags.barrier || o.tags.entrance), isV = o.sh.kind === 'ligne' && o.tags.highway === 'service';
    if (!(isR || isB || isC || isS || isG || isV)) continue; const c = o.sh.ring ? centroid(o.sh.ring) : o.sh.kind === 'ligne' ? o.sh.pts[Math.floor(o.sh.pts.length/2)] : o.sh.pts[0];
    let best = null; for (const g of groups) { const sg = surfG(g); const d = sg ? Math.min(polyD(c[0], c[1], sg.sh.ring), isV ? Math.min(...o.sh.pts.map(p => polyD(p[0], p[1], sg.sh.ring))) : 1e9) : gDist(g, c); if (!best || d < best.d) best = { g, d }; }
    if (!best) continue; const sg = surfG(best.g), A = ASSOC.get(best.g), lim = (k) => sg ? ({ roof: 10, bld: 0.5, cov: 10, shop: 8, gate: 15, srv: 6 })[k] : ({ roof: 40, bld: 8, cov: 40, shop: 25, gate: 45, srv: 30 })[k];
    if (isR && best.d <= lim('roof')) A.roofs.push(o); else if (isB && best.d <= lim('bld')) A.bldgs.push(o); else if (isC && best.d <= lim('cov')) A.covered.push(o); else if (isS && best.d <= lim('shop')) A.shops.push(o); else if (isG && best.d <= lim('gate')) A.gates.push(o); else if (isV && best.d <= lim('srv')) A.serv.push(o); }
  // les chemins amenity=fuel qui sont eux-mêmes un bâtiment (building=yes) : leur « terrain » est en réalité un bâtiment

  // --- emprises de référence Overture Maps (bâtiments) et Google Open Buildings, ramenées au repère « proj » (inverse approché de shiftBat) : 2e source pour les stations sans emprise OSM ---
  const unshift = ([x, z]) => [x + 0.999 + 0.014*x/1000 - 0.087*z/1000, z + 2.057 - 0.022*x/1000 - 0.002*z/1000];
  let REFS = []; try { const lb = await import('./lib_batiments.mjs'); REFS = [...lb.loadOverture().map(b => ({ ring: b.ring.map(unshift), src: 'overture', h: b.h || null, f: b.f || null })), ...lb.loadGoogle().map(b => ({ ring: b.ring.map(unshift), src: 'google_open_buildings' }))].map(b => ({ ...b, bb: bbox(b.ring), A: area(b.ring) })); console.error('emprises Overture + Google :', REFS.length); } catch (e) { console.error('Overture/Google indisponibles :', e.message); }
  const refsNear = (p, R) => REFS.filter(b => b.bb[0] - R <= p[0] && p[0] <= b.bb[2] + R && b.bb[1] - R <= p[1] && p[1] <= b.bb[3] + R).map(b => ({ ...b, d: polyD(p[0], p[1], b.ring) })).filter(b => b.d <= R && b.A >= 12 && b.A <= 1200).sort((a, b) => a.d - b.d || b.A - a.A);
  const stations = []; let seq = 0;
  for (const g of groups) {
    const m = g.main, A = ASSOC.get(g), t = { ...g.parts.reduce((a, p) => ({ ...p.t, ...a }), {}) };   // tags fusionnés, la forme principale prime
    const terrain = m.sh.kind === 'surface' ? m.sh.ring : null, terrainBat = !!(terrain && g.parts.find(q => q.sh.ring === terrain).t.building);
    const bldgs = A.bldgs, canops = A.roofs, canSet = new Set(canops.map(o => o.id)), shops = A.shops, autoSurfaces = [];
    const near = [...A.gates, ...A.serv].map(o => { o.d = gDist(g, o.sh.pts[0]); return o; });
    // ----- emprise de référence : terrain OSM s'il existe ; sinon enveloppe convexe des bâtiments/auvents associés ; sinon point
    let ref = terrain, refSrc = terrain ? 'terrain_osm' : null;
    if (!ref) { const rr = [...canops, ...bldgs, ...autoSurfaces]; if (rr.length) { ref = hull(rr.flatMap(o => o.sh.ring)); refSrc = 'enveloppe_batiments_auvents_osm'; } }
    let refExt = []; if (!terrain) { refExt = refsNear(m.c, 14); if (!ref && refExt.length) { ref = refExt[0].ring; refSrc = 'emprise_' + refExt[0].src + '_a_confirmer (batiment/auvent le plus proche du noeud OSM, a <= 14 m)'; } }
    const dims = ref ? (() => { const o = obb(ref); return o ? { longueur: r1(o.w), largeur: r1(o.d), surface: r1(area(ref)), _o: o } : null; })() : null;
    const centre = ref ? [centroid(ref)[0], centroid(ref)[1]] : m.c;
    // auvent : le plus grand building=roof/canopy ; sinon le plus grand couvert
    let auvent = null; const bigC = [...canops].sort((a, b) => area(b.sh.ring) - area(a.sh.ring))[0];
    if (bigC) { const o = obb(bigC.sh.ring); auvent = { id: bigC.id, tags: bigC.tags, emprise: bigC.sh.ring.map(p => [r1(p[0]), r1(p[1])]), longueur: r1(o.w), largeur: r1(o.d), surface: r1(area(bigC.sh.ring)), orientation_deg: axisDeg(o.ang), centre: [r1(o.cx), r1(o.cz)], hauteur_m: (/^\d/.test(bigC.tags.height || '') ? parseFloat(bigC.tags.height) : null), nb_auvents_osm: canops.length }; }
    // orientation : auvent, sinon bâtiment principal, sinon emprise
    const mainB = [...bldgs].filter(o => !canSet.has(o.id)).sort((a, b) => area(b.sh.ring) - area(a.sh.ring))[0];
    let ori = null, oriSrc = null; if (auvent) { ori = auvent.orientation_deg; oriSrc = 'axe_long_auvent_osm'; } else if (mainB) { ori = axisDeg(obb(mainB.sh.ring).ang); oriSrc = 'axe_long_batiment_osm'; } else if (dims) { ori = axisDeg(dims._o.ang); oriSrc = 'axe_long_emprise_osm'; }
    // route la plus proche (OSM nommée + route du jeu) et angle relatif
    const nr = maskOf(centre[0], centre[1]), ng = nearestGameRoad(centre[0], centre[1]);
    let cote = null;
    if (ng) { const L = ng.r.L, i = ng.i, a = Math.atan2(L[i][1] - L[i - 1][1], L[i][0] - L[i - 1][0]); const road = axisDeg(a); let rel = ori == null ? null : Math.abs(((ori - road + 90) % 180 + 180) % 180 - 90);   // 0 = auvent parallèle à la route
      // côté de la route : signe du produit vectoriel (route -> station) dans le repère du jeu (x est, z sud)
      const sx = centre[0] - L[i - 1][0], sz = centre[1] - L[i - 1][1], cr = (L[i][0] - L[i - 1][0])*sz - (L[i][1] - L[i - 1][1])*sx;
      // direction « vers la route » depuis la station : normale au segment pointant vers la route
      const nx = L[i][1] - L[i - 1][1], nz = -(L[i][0] - L[i - 1][0]), nl = Math.hypot(nx, nz) || 1; let fx = nx/nl, fz = nz/nl; if (fx*sx + fz*sz > 0) { fx = -fx; fz = -fz; }   // (fx, fz) pointe de la station vers la route
      const cap = ((Math.atan2(fz, fx)*180/Math.PI) % 360 + 360) % 360;   // 0 = +x (est), 90 = +z (sud), 180 = ouest, 270 = nord
      const pts8 = ['est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest', 'nord', 'nord-est'], face = pts8[Math.round(cap/45) % 8];
      cote = { route: nr && nr.d < 60 ? nr.r.name : '(sans nom OSM)', route_osm_id: nr && nr.d < 60 ? nr.r.id : null, route_osm_distance_m: nr ? r1(nr.d) : null, route_jeu_index: ng.r.i, route_jeu_largeur_m: ng.r.w, distance_m: r1(ng.d), angle_deg: rel == null ? null : r1(rel), axe_route_deg: road, cote_station_par_rapport_a_la_route: cr > 0 ? 'droite_du_trace' : 'gauche_du_trace', direction_vers_la_route_deg: r1(cap), la_station_fait_face_a: face, remarque_angle: 'angle_deg = écart entre l\'axe de l\'auvent/emprise et l\'axe de la route (0 = parallèle, 90 = perpendiculaire) ; la_station_fait_face_a = direction (repère jeu : x est, z sud) de la route depuis la station, la façade de service est supposée tournée vers elle' }; }
    else if (nr) cote = { route: nr.r.name, route_osm_id: nr.r.id, distance_m: r1(nr.d), angle_deg: null, remarque: 'aucune route du jeu à moins de 80 m' };
    // entrées / sorties visibles (barrières gate/entrance, nœuds entrance, voies service qui touchent l'emprise)
    const entrees = near.filter(o => o.sh.kind === 'point' && (o.tags.barrier || o.tags.entrance) && o.d <= (terrain ? 45 : 60)).map(o => ({ id: o.id, type: o.tags.entrance ? 'entrance=' + o.tags.entrance : 'barrier=' + o.tags.barrier, x: r1(o.sh.pts[0][0]), z: r1(o.sh.pts[0][1]) }));
    const acces = near.filter(o => o.sh.kind === 'ligne' && o.tags.highway === 'service' && (terrain ? o.sh.pts.some(p => polyD(p[0], p[1], terrain) < 6) : o.d < 25)).map(o => ({ id: o.id, service: o.tags.service || null, nom: o.tags.name || null, x: r1(o.sh.pts[0][0]), z: r1(o.sh.pts[0][1]), x2: r1(o.sh.pts[o.sh.pts.length - 1][0]), z2: r1(o.sh.pts[o.sh.pts.length - 1][1]) }));
    // îlots de pompes estimés : 1 îlot par ~ 6 m de longueur d'auvent (2 voies de 3 m), au moins 1 ; si aucune info : à partir de la surface du terrain (hypothèse)
    let ilots = null, ilotsSrc = null; if (auvent) { const Lg = Math.max(auvent.longueur, auvent.largeur), Sh = Math.min(auvent.longueur, auvent.largeur); ilots = Math.max(1, Math.round(Sh/4.5)); ilotsSrc = 'auvent_osm : ' + ilots + ' îlot(s) estimé(s) (largeur de l\'auvent / 4,5 m) sur une file de ~' + Math.max(1, Math.round(Lg/4)) + ' positions de pompes'; } else if (dims) { ilots = Math.max(1, Math.min(4, Math.round(dims.surface/350))); ilotsSrc = 'hypothèse : ' + ilots + ' îlot(s) d\'après la surface du terrain (~1 par 350 m²) ; pas d\'auvent dans OSM'; }
    const tags = {}; for (const p of g.parts) for (const [k, v] of Object.entries(p.t)) tags[k] = v;
    // jeu : bâtiments recouverts par l'emprise de la station (avec le décalage « bâtiments » du jeu)
    const probl = []; let jeuB = []; let sol = null;
    if (hasGame) {
      const refS = ref ? ref.map(shiftBat) : null, cx = centre[0], cz = centre[1]; const R = ref ? Math.max(...ref.map(p => dist(p, [cx, cz]))) + 5 : 25;
      for (const b of bats) { if (b.bb[2] < cx - R || b.bb[0] > cx + R || b.bb[3] < cz - R || b.bb[1] > cz + R) continue;
        const ov = refS ? overlapArea(b.ring, refS) : (inside(cx, cz, b.ring) ? 1 : 0); const cb = centroid(b.ring), dC = dist(cb, centre); if (!ov && dC > 12) continue;
        jeuB.push({ centre: [r1(cb[0]), r1(cb[1])], surface_m2: r1(b.A), hauteur_m: r1(b.h), sol_y: r2(b.g), recouvrement_m2: ov, part_du_batiment: r2(ov/Math.max(1, b.A)), part_de_la_station: refS ? r2(ov/Math.max(1, area(ref))) : null, dalle: b.ix + ',' + b.iz, emprise: b.ring.map(p => [r1(p[0]), r1(p[1])]) }); }
      jeuB.sort((a, b) => b.recouvrement_m2 - a.recouvrement_m2);
      sol = gYs(centre[0], centre[1]); const dk = deckAt(centre[0], centre[1]); if (dk !== null && dk !== undefined && sol !== null && dk > sol + 1.5) probl.push('station sous / sur un tablier de pont ou une rampe (h1 = ' + r2(dk) + ' m, sol ' + sol + ' m)');
    }
    // pente du terrain sous la station : écart de h0 entre 5 points
    let pente = null; if (hasGame && ref) { const ys = [centre, ...bbox(ref).length ? [[bbox(ref)[0], bbox(ref)[1]], [bbox(ref)[2], bbox(ref)[1]], [bbox(ref)[0], bbox(ref)[3]], [bbox(ref)[2], bbox(ref)[3]]] : []].map(p => gYs(p[0], p[1])).filter(v => v !== null); if (ys.length > 2) pente = r2(Math.max(...ys) - Math.min(...ys)); }
    const nomOsm = t.name || null, marque = t.brand || t.operator || null;
    if (hasGame) { if (!jeuB.length) probl.push('aucun bâtiment du jeu sur la station (zone vide dans le jeu)'); else if (jeuB.some(b => b.part_du_batiment > 0.5)) probl.push('bâtiment(s) du jeu déjà présent(s) sur la station : à remplacer'); if (jeuB.some(b => b.hauteur_m > 8)) probl.push('bâtiment du jeu de plus de 8 m sur l\'emprise (immeuble voisin ou mauvais calage)'); if (pente != null && pente > 1.5) probl.push('terrain en pente : ' + pente + ' m sur l\'emprise'); }
    if (cote && cote.distance_m < 4) probl.push('route du jeu à moins de 4 m du centre : emprise possiblement sur la chaussée');
    if (ref && hasGame && ng) { const w = ng.r.w || 6; const dEmp = polyD(ng.r.L[ng.i][0], ng.r.L[ng.i][1], ref); }
    if (!ref) probl.push('OSM : point seulement (pas d\'emprise), dimensions à saisir ou à déduire d\'une image satellite');
    if (!auvent) probl.push('OSM : pas d\'auvent cartographié'); if (terrainBat) probl.push('le tracé amenity=fuel est un bâtiment : l\'emprise du terrain est inconnue'); if (g.poi) probl.push('pas de amenity=fuel dans OSM : simple POI (office/shop) portant un nom de station ; position approximative du bureau/de la boutique');
    if (!nomOsm && !marque) probl.push('station sans nom ni marque dans OSM');
    stations.push({ id: 'st' + String(++seq).padStart(2, '0'), osm_ids: g.parts.map(p => p.id), nom: nomOsm, marque, operateur: t.operator || null,
      x: r1(centre[0]), z: r1(centre[1]), ...(sol !== null ? { y_sol: sol } : {}), ...(pente != null ? { pente_sol_m: pente } : {}), lat_lon: inv(centre[0], centre[1]).map(v => +v.toFixed(6)),
      emprise: ref ? ref.map(p => [r1(p[0]), r1(p[1])]) : [], ...(refExt.length ? { emprises_overture_google_proches: refExt.slice(0, 4).map(b => { const q = obb(b.ring); return { source: b.src, distance_m: r1(b.d), longueur: r1(q.w), largeur: r1(q.d), surface: r1(b.A), orientation_deg: axisDeg(q.ang), hauteur_m: b.h || null, emprise: b.ring.map(p => [r1(p[0]), r1(p[1])]) }; }) } : {}), emprise_source: (terrainBat ? 'batiment_osm_amenity_fuel (le tracé est un bâtiment, pas le terrain)' : refSrc) || 'aucune', ...(canops.length ? { auvents_osm: canops.map(o => { const q = obb(o.sh.ring); return { id: o.id, longueur: r1(q.w), largeur: r1(q.d), orientation_deg: axisDeg(q.ang), centre: [r1(q.cx), r1(q.cz)], emprise: o.sh.ring.map(p => [r1(p[0]), r1(p[1])]) }; }) } : {}), ...(A.covered.length ? { voies_couvertes_osm: A.covered.map(o => ({ id: o.id, x: r1(o.sh.pts[0][0]), z: r1(o.sh.pts[0][1]), x2: r1(o.sh.pts[o.sh.pts.length - 1][0]), z2: r1(o.sh.pts[o.sh.pts.length - 1][1]) })) } : {}), ...(auvent ? { auvent } : {}),
      dimensions: dims ? { longueur: dims.longueur, largeur: dims.largeur, surface: dims.surface } : null, orientation_deg: ori, orientation_source: oriSrc, cote_route: cote, ilots_estimes: ilots, ilots_estimes_source: ilotsSrc,
      entrees_sorties: { portails_et_entrees_osm: entrees, voies_de_service_osm: acces }, boutique_ou_services: shops.map(o => ({ id: o.id, shop: o.tags.shop, nom: o.tags.name || null })),
      batiments_osm_associes: bldgs.filter(o => !canSet.has(o.id)).map(o => ({ id: o.id, building: o.tags.building, nom: o.tags.name || null, levels: o.tags['building:levels'] || null, emprise: o.sh.ring.map(p => [r1(p[0]), r1(p[1])]), surface: r1(area(o.sh.ring)) })),
      batiments_jeu_a_remplacer: jeuB, tags_osm: tags, certitude: g.poi ? 'osm_poi_sans_amenity_fuel' : 'osm', pois_osm_nom_de_station_voisins: (poiLies.get(g) || []).map(o => ({ id: o.id, nom: o.t.name || null, type: o.t.office ? 'office=' + o.t.office : o.t.shop ? 'shop=' + o.t.shop : '?', x: r1(o.c[0]), z: r1(o.c[1]), distance_m: r1(gDist(g, o.c)) })), problemes: probl, remarques: [] });
  }
  stations.sort((a, b) => a.x - b.x);
  stations.forEach((s, i) => s.id = 'st' + String(i + 1).padStart(2, '0'));

  // --- doublons : stations dont les centres sont à moins de 35 m ---
  const dup = []; for (let i = 0; i < stations.length; i++) for (let j = i + 1; j < stations.length; j++) { const d = dist([stations[i].x, stations[i].z], [stations[j].x, stations[j].z]); if (d < 35) dup.push([stations[i].id, stations[j].id, r1(d)]); }
  for (const [a, b, d] of dup) { for (const id of [a, b]) stations.find(s => s.id === id).remarques.push('doublon probable avec ' + (id === a ? b : a) + ' (' + d + ' m) : même station cartographiée deux fois ? à vérifier'); }

  // --- éléments « autres » (marque/nom sans amenity=fuel) : listés pour repérer des stations mal étiquetées ---
  const autresOut = autres.map(o => ({ id: o.id, x: r1(o.c[0]), z: r1(o.c[1]), tags: o.t })).filter(o => !/^(highway|power)$/.test(Object.keys(o.tags)[0])).slice(0, 80);

  let complement = []; const cf = path.join(ROOT, 'tools/stations_complement.json'); if (fs.existsSync(cf)) complement = JSON.parse(fs.readFileSync(cf, 'utf8'));
  const byBrand = {}; for (const s of stations) { const k = s.marque || '(sans marque)'; byBrand[k] = (byBrand[k] || 0) + 1; }
  const stats = { stations_osm: stations.length, avec_nom: stations.filter(s => s.nom).length, sans_nom: stations.filter(s => !s.nom).length, avec_emprise: stations.filter(s => s.emprise.length).length, avec_auvent_osm: stations.filter(s => s.auvent).length, par_marque: byBrand, elements_osm_bruts: fuels.length, par_type_osm: fuels.reduce((a, f) => (a[f.e.type] = (a[f.e.type] || 0) + 1, a), {}), doublons_probables: dup.length, jeu_lu: hasGame, manquantes_non_placees: complement.length };
  const out = { licence: 'Données OpenStreetMap (c) les contributeurs d\'OpenStreetMap, licence ODbL, https://www.openstreetmap.org/copyright', source: 'API Overpass (amenity=fuel) + complément web (voir manquantes_non_placees)', date: new Date().toISOString().slice(0, 10),
    repere: 'x est, z sud, en mètres (tools/sens_osm_lib.mjs proj, comme data/roads.json) ; les bâtiments du jeu sont décalés d\'environ (-1,0 ; -2,1) m par rapport à cette projection (lib_batiments.shiftBat) : appliqué pour comparer, pas pour écrire les coordonnées. orientation_deg : axe long de l\'auvent/emprise, 0..180, 0 = axe est-ouest (+x), 90 = nord-sud (+z).',
    etat_dans_le_jeu: 'Aucune station-service modélisée : pas de modèle, texture ni bâtiment dédié (js/, data/ar/index.json, facades.js, landmarks.js sans station). Les stations n\'existent que comme bâtiments génériques des dalles et comme noms d\'arrêts Sotrama (data/sotrama_lignes.json : Station Total, Station Shell, Station Oryx...).', emprise_jeu: { x: [GX0, GX1], z: [GZ0, GZ1] }, stats, stations, manquantes_non_placees: complement, autres_elements_osm_a_verifier: autresOut };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1)); console.log('écrit', OUT, '|', stations.length, 'stations OSM |', JSON.stringify(byBrand));
  for (const s of stations) console.log(s.id, (s.nom || '(sans nom)').padEnd(28), (s.marque || '-').padEnd(14), 'x', s.x, 'z', s.z, 'dim', s.dimensions ? s.dimensions.longueur + '×' + s.dimensions.largeur : '-', 'ori', s.orientation_deg, 'route', s.cote_route && s.cote_route.route, s.cote_route && s.cote_route.distance_m, 'jeuB', s.batiments_jeu_a_remplacer.length, s.problemes.join(' | '));
}
main().catch(e => { console.error(e); process.exit(1); });
