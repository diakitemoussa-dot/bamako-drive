// Végétation OpenStreetMap de Bamako, repère du jeu (x est, z sud, m). Sources : extraits locaux blosm_data/osm/*.osm (arbres, zones du centre) ET réponses Overpass mises en cache
// par tools/osm_fetch_arbres.mjs dans blosm_data/osm_arbres/ (toute la zone du jeu). Données © les contributeurs d'OpenStreetMap, licence ODbL.
import fs from 'fs'; import { proj } from './sens_osm_lib.mjs'; import { readOsm } from './osm_parse.mjs';
const CACHE = 'C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/osm_arbres/';
/** classe de zone OSM -> { kind, dens (arbres par 100 m2 en complément), sp (espèces) } ; null = zone sans intérêt arborescent */
export function zoneKind(t) {
  const n = t.natural, l = t.landuse, f = t.leisure, a = t.amenity;
  if (n === 'wood' || l === 'forest') return 'bois';
  if (l === 'orchard' || l === 'plant_nursery') return 'verger';
  if (f === 'park' || f === 'garden' || l === 'village_green' || l === 'recreation_ground' || f === 'common' || f === 'nature_reserve') return 'parc';
  if (l === 'cemetery' || a === 'grave_yard') return 'cimetiere';
  if (n === 'scrub' || n === 'heath' || n === 'grassland') return 'broussaille';
  if (n === 'wetland') return 'zone_humide';
  if (l === 'grass' || l === 'meadow' || l === 'greenfield' || l === 'brownfield' || l === 'flowerbed' || l === 'allotments' || l === 'farmland') return 'herbe';
  if (f === 'golf_course') return 'golf';
  if (f === 'pitch' || f === 'playground' || f === 'track' || f === 'stadium' || f === 'sports_centre' || f === 'dog_park') return 'sport';
  if (a === 'marketplace' || a === 'parking' || l === 'retail' || l === 'railway' || l === 'industrial' || l === 'construction' || l === 'garages') return 'nu';
  if (l === 'military' || l === 'religious' || a === 'school' || a === 'university' || a === 'college' || a === 'hospital' || a === 'place_of_worship') return 'institution';
  return null;
}
const closed = (p) => p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 0.01;
/** assemble des brins de multipolygone en anneaux */
function joinRings(strands) {
  const rings = []; const S = strands.filter(s => s.length > 1).map(s => s.slice());
  while (S.length) { let cur = S.pop(); let guard = 0;
    while (!closed(cur) && guard++ < 500) { const e = cur[cur.length - 1]; let k = S.findIndex(s => Math.hypot(s[0][0] - e[0], s[0][1] - e[1]) < 0.01); if (k >= 0) { cur = cur.concat(S.splice(k, 1)[0].slice(1)); continue; } k = S.findIndex(s => Math.hypot(s[s.length - 1][0] - e[0], s[s.length - 1][1] - e[1]) < 0.01); if (k >= 0) { cur = cur.concat(S.splice(k, 1)[0].slice().reverse().slice(1)); continue; } break; }
    if (closed(cur)) rings.push(cur); }
  return rings;
}
export function loadOsmArbres() {
  const trees = new Map(), rows = new Map(), zones = new Map(), hedges = new Map();
  const addTree = (id, la, lo, t) => { const [x, z] = proj([la, lo]); trees.set(id, { id, x, z, tags: t }); };
  const addWay = (id, pts, t) => { if (pts.length < 2) return; if (t.natural === 'tree_row') { rows.set(id, { id, pts, tags: t }); return; } if (t.barrier === 'hedge') { hedges.set(id, { id, pts, tags: t }); return; }
    const kind = zoneKind(t); if (!kind) return; if (!closed(pts)) return; zones.set('w' + id, { id: 'w' + id, kind, rings: [pts], tags: t }); };
  // 1) extraits locaux
  const O = readOsm();
  for (const [id, t] of O.tagged) if (t.natural === 'tree' && O.nodes.get(id)) { const [la, lo] = O.nodes.get(id); addTree('n' + id, la, lo, t); }
  for (const w of O.ways.values()) { const t = w.tags; if (!(t.natural || t.landuse || t.leisure || t.barrier || t.amenity)) continue; const pts = w.nds.map(i => O.nodes.get(i)).filter(Boolean).map(proj); addWay(w.id, pts, t); }
  // 2) cache Overpass
  let nf = 0; if (fs.existsSync(CACHE)) for (const f of fs.readdirSync(CACHE).sort()) { if (!f.endsWith('.json')) continue; nf++; const J = JSON.parse(fs.readFileSync(CACHE + f, 'utf8'));
    for (const e of J.elements || []) { const t = e.tags || {};
      if (e.type === 'node' && t.natural === 'tree') addTree('n' + e.id, e.lat, e.lon, t);
      else if (e.type === 'way' && e.geometry) addWay(e.id, e.geometry.map(g => proj([g.lat, g.lon])), t);
      else if (e.type === 'relation' && e.members) { const kind = zoneKind(t); if (!kind) continue; const outer = joinRings(e.members.filter(m => m.type === 'way' && m.geometry && m.role !== 'inner').map(m => m.geometry.map(g => proj([g.lat, g.lon])))), inner = joinRings(e.members.filter(m => m.type === 'way' && m.geometry && m.role === 'inner').map(m => m.geometry.map(g => proj([g.lat, g.lon]))));
        if (outer.length) zones.set('r' + e.id, { id: 'r' + e.id, kind, rings: outer.concat(inner), tags: t }); } } }
  // boîtes englobantes
  for (const z of zones.values()) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const r of z.rings) for (const [x, q] of r) { a = Math.min(a, x); b = Math.min(b, q); c = Math.max(c, x); d = Math.max(d, q); } z.bb = [a, b, c, d]; z.area = z.rings.reduce((s, r, i) => { let A = 0; for (let k = 0; k < r.length - 1; k++) A += r[k][0]*r[k + 1][1] - r[k + 1][0]*r[k][1]; return s + Math.abs(A)/2*(i === 0 ? 1 : 0); }, 0); }
  return { trees: [...trees.values()], rows: [...rows.values()], hedges: [...hedges.values()], zones: [...zones.values()], files: nf };
}
export const inRing = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi)*(z - zi)/(zj - zi) + xi) c = !c; } return c; };
/** point dans la zone (anneaux, règle pair-impair) */
export const inZone = (zn, x, z) => { if (x < zn.bb[0] || x > zn.bb[2] || z < zn.bb[1] || z > zn.bb[3]) return false; let c = false; for (const r of zn.rings) if (inRing(r, x, z)) c = !c; return c; };
