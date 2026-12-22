// Bibliothèque commune aux outils « bâtiments » (audit_batiments.mjs, corriger_batiments.mjs) : extrait les bâtiments du jeu depuis les dalles
// (murs = triangles verticaux de classe 1, toits = triangles horizontaux de classe 0 posés sur les murs), lit les bâtiments de référence
// (OpenStreetMap, Overture Maps, Google Open Buildings : extraits déjà sur disque dans blosm_data) et fournit la géométrie plane utile.
// Tout est en LECTURE ; l'écriture d'une dalle passe par lib_tuiles_arbres.mjs (writeTile) ou par writeTileB() ci-dessous.
import fs from 'fs'; import zlib from 'zlib';
import { readOsm } from './osm_parse.mjs';
import { proj } from './sens_osm_lib.mjs';
export { readTile, man, T, TX0, TZ0, ground, tileAt, loadMask, loadEdges, loadRiver } from './lib_tuiles_arbres.mjs';
import { readTile, man, T, TX0, TZ0, ground, loadMask } from './lib_tuiles_arbres.mjs';
export const BLOSM = 'C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/';

// ---------- géométrie plane ----------
export const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0])*(r[j][1] - r[i][1]); return Math.abs(a/2); };
export const centroid = (r) => { let n = r.length; if (n > 1 && r[0][0] === r[n - 1][0] && r[0][1] === r[n - 1][1]) n--; let x = 0, z = 0; for (let i = 0; i < n; i++) { x += r[i][0]; z += r[i][1]; } return [x/n, z/n]; };   // sans le point de fermeture dupliqué
export function inside(x, z, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0])*(z - p[i][1])/(p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; }
export const bbox = (r) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of r) { if (p[0] < a) a = p[0]; if (p[0] > c) c = p[0]; if (p[1] < b) b = p[1]; if (p[1] > d) d = p[1]; } return [a, b, c, d]; };
export const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = dx*dx + dz*dz, u = L > 0 ? Math.max(0, Math.min(1, ((x - ax)*dx + (z - az)*dz)/L)) : 0; return Math.hypot(x - ax - u*dx, z - az - u*dz); };
/** distance d'un point à un anneau (bord) */
export const ringDist = (x, z, r) => { let m = 1e9; for (let i = 0, j = r.length - 1; i < r.length; j = i++) m = Math.min(m, segD(x, z, r[j][0], r[j][1], r[i][0], r[i][1])); return m; };
/** IoU de deux polygones par échantillonnage (pas s m) */
export function iou(a, b, s = 1) { const ba = bbox(a), bb = bbox(b), x0 = Math.max(ba[0], bb[0]), z0 = Math.max(ba[1], bb[1]), x1 = Math.min(ba[2], bb[2]), z1 = Math.min(ba[3], bb[3]); if (x1 <= x0 || z1 <= z0) return 0;
  let I = 0; for (let x = x0 + s/2; x < x1; x += s) for (let z = z0 + s/2; z < z1; z += s) if (inside(x, z, a) && inside(x, z, b)) I++; I *= s*s; const A = area(a), B = area(b); return I/(A + B - I || 1); }
/** enveloppe d'un rectangle orienté (angle principal par l'arête la plus longue) : { cx, cz, w, d, ang } */
export function obb(r) { let best = null; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(a), s = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const k of r) { const u = k[0]*c + k[1]*s, v = -k[0]*s + k[1]*c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); } const A = (u1 - u0)*(v1 - v0); if (!best || A < best.A) best = { A, a, c, s, u0, u1, v0, v1 }; }
  const { a, c, s, u0, u1, v0, v1 } = best, mu = (u0 + u1)/2, mv = (v0 + v1)/2; return { cx: mu*c - mv*s, cz: mu*s + mv*c, w: u1 - u0, d: v1 - v0, ang: a, fill: area(r)/(best.A || 1) }; }

/** index spatial (cases de C m) de polygones { ring, bb } */
export function makeIndex(items, C = 40) { const g = new Map(); items.forEach((it, i) => { const b = it.bb || (it.bb = bbox(it.ring)); for (let a = Math.floor(b[0]/C); a <= Math.floor(b[2]/C); a++) for (let c = Math.floor(b[1]/C); c <= Math.floor(b[3]/C); c++) { const k = a*100000 + c; (g.get(k) || g.set(k, []).get(k)).push(i); } });
  return { near(x0, z0, x1, z1) { const out = new Set(); for (let a = Math.floor(x0/C); a <= Math.floor(x1/C); a++) for (let c = Math.floor(z0/C); c <= Math.floor(z1/C); c++) for (const i of g.get(a*100000 + c) || []) out.add(i); return [...out].map(i => items[i]); }, items }; }

// ---------- bâtiments du jeu (extraits des dalles) ----------
/** décode pos/col d'une dalle : { P (Float32Array n*3 locaux), C (octets RGBA), n } */
export function tileMesh(t) { const n = t.head.n; if (!n || !t.secs.pos) return null; const q = new Int16Array(t.secs.pos.buffer.slice(t.secs.pos.byteOffset, t.secs.pos.byteOffset + n*6)), qs = t.head.qs, P = new Float32Array(n*3); for (let i = 0; i < n*3; i++) P[i] = q[i]*qs; return { P, C: t.secs.col, n, qs, q }; }
/** bâtiments d'une dalle : composantes connexes des murs de classe 1. { ring (monde), ymin, ytop, h (hauteur au-dessus du sol), nseg, tris (indices de triangles de mur), roofs (indices de toits), col (couleur de toit) } */
export function gameBuildings(t) {
  const M = tileMesh(t); if (!M) return []; const { P, C, n } = M, nt = n/3, segs = new Map(); const key = (x, z) => Math.round(x*50) + ',' + Math.round(z*50);
  for (let i = 0; i < nt; i++) { if (C[i*12 + 3] !== 1) continue; const o = i*9; const ys = [P[o + 1], P[o + 4], P[o + 7]], xs = [P[o], P[o + 3], P[o + 6]], zs = [P[o + 2], P[o + 5], P[o + 8]];
    const ux = xs[1] - xs[0], uz = zs[1] - zs[0], vx = xs[2] - xs[0], vz = zs[2] - zs[0]; // mur vertical : 2 sommets distincts en xz
    const pk = [0, 1, 2].map(v => key(xs[v], zs[v])); const uniq = [...new Set(pk)]; if (uniq.length !== 2) continue;
    const A = pk[0], iB = pk.findIndex(k => k !== A); const ia = 0, ib = iB; const k2 = A < pk[ib] ? A + '|' + pk[ib] : pk[ib] + '|' + A; let s = segs.get(k2);
    if (!s) segs.set(k2, s = { a: [xs[ia], zs[ia]], b: [xs[ib], zs[ib]], ka: A, kb: pk[ib], y0: 1e9, y1: -1e9, tris: [] }); s.y0 = Math.min(s.y0, ...ys); s.y1 = Math.max(s.y1, ...ys); s.tris.push(i); }
  const par = new Map(), find = (k) => { let r = k; while (par.get(r) !== r) r = par.get(r); while (par.get(k) !== r) { const nx = par.get(k); par.set(k, r); k = nx; } return r; };
  for (const s of segs.values()) { for (const k of [s.ka, s.kb]) if (!par.has(k)) par.set(k, k); par.set(find(s.ka), find(s.kb)); }
  const comps = new Map(); for (const s of segs.values()) { const r = find(s.ka); (comps.get(r) || comps.set(r, []).get(r)).push(s); }
  const out = [];
  for (const ss of comps.values()) { // chaque boucle fermée de murs = un bâtiment (deux bâtiments qui se touchent par un coin forment une seule composante : on les sépare)
    const adj = new Map(); for (const s of ss) { for (const [k, p] of [[s.ka, s.a], [s.kb, s.b]]) { const a = adj.get(k) || adj.set(k, { p, l: [] }).get(k); a.l.push(s); } }
    const used = new Set();
    for (const s0 of ss) { if (used.has(s0)) continue; const ring = [s0.a, s0.b], mem = [s0]; used.add(s0); let cur = s0.kb, guard = 0;
      while (guard++ < 5000) { const nx = adj.get(cur).l.find(s => !used.has(s)); if (!nx) break; used.add(nx); mem.push(nx); const other = nx.ka === cur ? [nx.kb, nx.b] : [nx.ka, nx.a]; cur = other[0]; ring.push(other[1]); }
      const closed = cur === s0.ka; let y0 = 1e9, y1 = -1e9, tris = []; for (const s of mem) { y0 = Math.min(y0, s.y0); y1 = Math.max(y1, s.y1); for (const i of s.tris) tris.push(i); }
      out.push({ ring: ring.map(p => [p[0] + t.ox, p[1] + t.oz]), closed, holes: [], ymin: y0, ytop: y1, nseg: mem.length, tris, t }); } }
  return out;
}
/** hauteur du sol sous un bâtiment (moyenne de h0 aux sommets du bas ; à défaut ymin + 0,2) */
export function groundOf(b) { let s = 0, n = 0; for (const p of b.ring) { const g = ground(p[0], p[1]); if (g !== null && g > -50) { s += g; n++; } } return n ? s/n : b.ymin + 0.2; }

// ---------- bâtiments de référence ----------
/** recalage « bâtiments » : les emprises du jeu (export Blosm/Overture) sont décalées d'environ (-1,0 ; -2,1) m par rapport à la projection OSM -> jeu des routes (ajustement mesuré sur 15 000 paires
 *  bâtiment OSM/Overture <-> bâtiment du jeu de même aire : décalage quasi constant, écart-type 0,9 m ; pente en z de 0,09 m/km sur x, négligeable). Les emprises de référence sont donc exprimées dans le repère du jeu. */
export const shiftBat = ([x, z]) => [x - 0.999 - 0.014*x/1000 + 0.087*z/1000, z - 2.057 + 0.022*x/1000 + 0.002*z/1000];
const toGame = ([lo, la]) => shiftBat(proj([la, lo]));
/** OpenStreetMap : ways `building=*` + relations multipolygones, anneaux en coordonnées du jeu ; { ring, tags, src:'osm', id } */
export function loadOsmBuildings() {
  const O = readOsm(), out = [], used = new Set();
  const ringOf = (w) => { const p = w.nds.map(id => O.nodes.get(id)).filter(Boolean).map(q => shiftBat(proj(q))); return p.length >= 4 ? p.slice(0, -1) : null; };
  for (const r of O.rels.values()) { if (!r.tags.building) continue; for (const m of r.mem) if (m.type === 'way' && m.role === 'outer') { const w = O.ways.get(m.ref); if (!w) continue; used.add(m.ref); const ring = ringOf(w); if (ring) out.push({ ring, tags: { ...r.tags }, src: 'osm', id: 'r' + r.id }); } }
  for (const w of O.ways.values()) { if (!w.tags.building || used.has(w.id)) continue; const ring = ringOf(w); if (ring) out.push({ ring, tags: w.tags, src: 'osm', id: 'w' + w.id }); }
  return out;
}
/** Overture Maps (release 2026-10-21, buildings) : { ring, h, f (étages), src:'overture' } */
export function loadOverture() { return JSON.parse(fs.readFileSync(BLOSM + 'overture_buildings.json')).map(b => ({ ring: b.r.map(toGame), h: b.h, f: b.f, c: b.c, src: 'overture' })).filter(b => b.ring.length >= 3); }
/** Google Open Buildings : { ring, a (aire m²), src:'google' } */
export function loadGoogle() { return JSON.parse(fs.readFileSync(BLOSM + 'open_buildings.json')).map(b => ({ ring: b.r.map(toGame), a: b.a, src: 'google' })).filter(b => b.ring.length >= 3); }

/** tous les bâtiments du jeu (toutes les dalles) ; callback optionnel par dalle */
/** vrai bâtiment (boucle fermée de murs, au moins 4 sommets, au moins 4 m²) ; les murs isolés (clôtures) sont ignorés */
export const isBat = (b) => b.closed && b.ring.length >= 4 && area(b.ring) >= 4;
export function allGameBuildings(each) { const out = []; for (let ix = 0; ix < man.nx; ix++) for (let iz = 0; iz < man.nz; iz++) { const t = readTile(ix, iz); if (!t) continue; const bs = gameBuildings(t); for (const b of bs) { b.ix = ix; b.iz = iz; b.g = groundOf(b); b.h = b.ytop - b.g; } if (each) each(t, bs); out.push(...bs); } return out; }
