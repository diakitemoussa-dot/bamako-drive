// Bibliothèque commune aux outils arbres/objets (audit_objets_routes.mjs, corriger_arbres.mjs, ajouter_arbres.mjs) :
// lit les dalles data/tiles/*.bin.gz (même format que js/world.js _build), le roadmask, le graphe de voies, le fleuve.
// Tout est en LECTURE ; l'écriture d'une dalle passe par writeTile() (même en-tête JSON + sections que l'export Blender d).
import fs from 'fs'; import zlib from 'zlib';
export const D = new URL('../data/', import.meta.url);
export const man = JSON.parse(fs.readFileSync(new URL('manifest.json', D)));
export const T = man.tile, TX0 = man.tx0, TZ0 = man.tz0;
export const tileFile = (ix, iz, dir) => dir ? new URL(`t_${ix}_${iz}.bin.gz`, 'file:///' + dir.replace(/\\/g, '/').replace(/\/$/, '') + '/') : process.env.TILES_DIR ? new URL(`t_${ix}_${iz}.bin.gz`, 'file:///' + process.env.TILES_DIR.replace(/\\/g, '/').replace(/\/$/, '') + '/') : new URL(`tiles/t_${ix}_${iz}.bin.gz`, D);

/** lit une dalle : { head, ox, oz, trees (Float32Array nt*6, coords locales), cols (nc*5), lamps (nl*3), h0, h1, solid, secs (octets bruts par section), tail } */
export function readTile(ix, iz, dir) {
  const f = tileFile(ix, iz, dir); if (!fs.existsSync(f)) return null;
  const b = zlib.gunzipSync(fs.readFileSync(f)), hl = b.readUInt32LE(4), head = JSON.parse(b.subarray(8, 8 + hl).toString().replace(/\0+$/, '')), base = 8 + hl;
  const offs = Object.entries(head.off).sort((a, c) => a[1] - c[1]), secs = {};
  offs.forEach(([k, o], i) => { secs[k] = Buffer.from(b.subarray(base + o, base + (i + 1 < offs.length ? offs[i + 1][1] : b.length - base))); });
  const F = (k, n) => secs[k] && n ? new Float32Array(secs[k].buffer.slice(secs[k].byteOffset, secs[k].byteOffset + n)) : null;
  const I = (k) => secs[k] ? new Int16Array(secs[k].buffer.slice(secs[k].byteOffset, secs[k].byteOffset + 101*101*2)) : null;
  return { ix, iz, head, ox: head.ox, oz: head.oz, raw: b, hl, base, secs, order: offs.map(o => o[0]),
    trees: F('trees', (head.nt||0)*24) && F('trees', (head.nt||0)*24).subarray(0, (head.nt||0)*6), cols: F('cols', (head.nc||0)*20), lamps: F('lamps', (head.nl||0)*12),
    h0: I('h0'), h1: head.h1 ? I('h1') : null, solid: secs.solid ? new Uint8Array(secs.solid.buffer.slice(secs.solid.byteOffset, secs.solid.byteOffset + 125*16)) : null };
}
/** réécrit une dalle : trees (Float32Array n*6 locaux ou null = inchangé) et tn (Buffer de nouveaux arbres 8 octets, ou null = inchangé, ou 'aucun' = section retirée) ; les autres sections restent identiques octet pour octet */
export function writeTile(t, trees, tn = null) {
  const head = JSON.parse(JSON.stringify(t.head)); const order = t.order.slice(), secs = { ...t.secs };
  if (trees) { head.nt = trees.length/6; if (!order.includes('trees')) order.splice(order.indexOf('h0'), 0, 'trees'); secs.trees = Buffer.from(trees.buffer, trees.byteOffset, trees.byteLength); }
  if (tn !== null) { if (tn === 'aucun' || !tn.length) { delete head.ntn; const k = order.indexOf('tn'); if (k >= 0) order.splice(k, 1); delete secs.tn; } else { head.ntn = tn.length/8; if (!order.includes('tn')) order.splice(order.indexOf('h0'), 0, 'tn'); secs.tn = tn; } }
  let o = 0; const off = {}; for (const k of order) { off[k] = o; o += secs[k].length; } head.off = off;
  const js = Buffer.from(JSON.stringify(head)); const hl = Math.ceil((js.length + 1)/4)*4; const hb = Buffer.alloc(hl); js.copy(hb);
  const hdr = Buffer.alloc(8); t.raw.copy(hdr, 0, 0, 8); hdr.writeUInt32LE(hl, 4);
  return zlib.gzipSync(Buffer.concat([hdr, hb, ...order.map(k => secs[k])]), { level: 9 });
}
/** arêtes du graphe de voies : { id, pts: [[x, z]...], rank, level, bridge, noCar, len, nl, lane } */
export function loadEdges() {
  const g = JSON.parse(fs.readFileSync(new URL('graph.json', D))), raw = zlib.gunzipSync(fs.readFileSync(new URL('graph_pts.bin.gz', D)));
  const np = raw.readUInt32LE(0), pts = new Float32Array(raw.buffer.slice(raw.byteOffset + 4, raw.byteOffset + 4 + np*8));
  return g.edges.map(e => { const [id, , , len, limit, lane, nl, , rank, level, bridge, , dir, off, n, noCar] = e; const p = []; for (let i = 0; i < n; i++) p.push([pts[(off + i)*2], pts[(off + i)*2 + 1]]); return { id, pts: p, rank, level, bridge, noCar: noCar === 1, len, nl, lane, dir }; });
}
// ---------- sol (h0 : 101x101, 2,5 m, valeur/50 ; -32768 = pas de donnée) ----------
export function samp(a, gx, gz, need) {
  let i = Math.floor(gx), j = Math.floor(gz); i = Math.min(Math.max(i, 0), 99); j = Math.min(Math.max(j, 0), 99); const fx = Math.min(Math.max(gx - i, 0), 1), fz = Math.min(Math.max(gz - j, 0), 1), W = 101;
  const v = [a[j*W + i], a[j*W + i + 1], a[(j+1)*W + i], a[(j+1)*W + i + 1]], w = [(1-fx)*(1-fz), fx*(1-fz), (1-fx)*fz, fx*fz]; let sw = 0, sv = 0;
  for (let k = 0; k < 4; k++) if (v[k] !== -32768) { sw += w[k]; sv += w[k]*v[k]; } return sw >= need ? sv/sw/50 : null;
}
const cache = new Map();
export function tileAt(x, z) { const ix = Math.floor((x - TX0)/T), iz = Math.floor((z - TZ0)/T), k = ix + ',' + iz; if (!cache.has(k)) cache.set(k, readTile(ix, iz)); return cache.get(k); }
export const ground = (x, z) => { const t = tileAt(x, z); return t && t.h0 ? samp(t.h0, (x - t.ox)/2.5, (z - t.oz)/2.5, 0.99) : null; };
export const deck = (x, z) => { const t = tileAt(x, z); return t && t.h1 ? samp(t.h1, (x - t.ox)/2.5, (z - t.oz)/2.5, 0.3) : null; };
export function solid(x, z) { const t = tileAt(x, z); if (!t || !t.solid) return 0; const i = Math.floor((x - t.ox)/2), j = Math.floor((z - t.oz)/2); if (i < 0 || j < 0 || i > 124 || j > 124) return 0; return (t.solid[j*16 + (i >> 3)] >> (7 - (i & 7))) & 1; }
// ---------- masques binaires (roadmask 1 m, kerbmask / objmask 0,5 m) ----------
export function loadMask(name, cs) {
  const r = zlib.gunzipSync(fs.readFileSync(new URL(name, D))); const m = { x0: r.readInt32LE(0), z0: r.readInt32LE(4), w: r.readInt32LE(8), h: r.readInt32LE(12), bits: r.subarray(16), cs };
  m.get = (x, z) => { const ix = Math.floor((x - m.x0)/cs), iz = Math.floor((z - m.z0)/cs); if (ix < 0 || iz < 0 || ix >= m.w || iz >= m.h) return false; const k = iz*m.w + ix; return ((m.bits[k >> 3] >> (7 - (k & 7))) & 1) === 1; };
  return m;
}
// ---------- graphe de voies : segments carrossables au niveau du sol, grille de 16 m ----------
export function loadLanes() {
  const g = JSON.parse(fs.readFileSync(new URL('graph.json', D))), raw = zlib.gunzipSync(fs.readFileSync(new URL('graph_pts.bin.gz', D)));
  const np = raw.readUInt32LE(0), pts = new Float32Array(raw.buffer.slice(raw.byteOffset + 4, raw.byteOffset + 4 + np*8)); const C = 16, cells = new Map(); let nseg = 0;
  for (const e of g.edges) { const [id, , , len, limit, lane, nl, , rank, level, bridge, , , off, n, noCar] = e; if (noCar === 1) continue; const elev = level === 1 || bridge === 1;
    for (let i = 0; i + 1 < n; i++) { const ax = pts[(off + i)*2], az = pts[(off + i)*2 + 1], bx = pts[(off + i + 1)*2], bz = pts[(off + i + 1)*2 + 1]; const s = { ax, az, bx, bz, elev, rank, id, nl };
      const x0 = Math.floor(Math.min(ax, bx)/C), x1 = Math.floor(Math.max(ax, bx)/C), z0 = Math.floor(Math.min(az, bz)/C), z1 = Math.floor(Math.max(az, bz)/C);
      for (let i2 = x0; i2 <= x1; i2++) for (let j2 = z0; j2 <= z1; j2++) { const k = i2*100000 + j2; let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(s); } nseg++; } }
  const segD = (s, x, z) => { const dx = s.bx - s.ax, dz = s.bz - s.az, L = dx*dx + dz*dz, u = L > 0 ? Math.max(0, Math.min(1, ((x - s.ax)*dx + (z - s.az)*dz)/L)) : 0; return Math.hypot(x - s.ax - u*dx, z - s.az - u*dz); };
  /** distance à la voie la plus proche (au sol si onDeck = false, sur tablier si true) ; { d, id, rank } ou null si > maxD */
  const nearest = (x, z, onDeck, maxD = 30) => { let best = null; const r = Math.ceil(maxD/C), cx = Math.floor(x/C), cz = Math.floor(z/C);
    for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) { const a = cells.get(i*100000 + j); if (!a) continue; for (const s of a) { if (s.elev !== onDeck) continue; const d = segD(s, x, z); if (d < maxD && (!best || d < best.d)) best = { d, id: s.id, rank: s.rank, nl: s.nl }; } }
    return best; };
  return { nearest, nseg, edges: g.edges.length };
}
export function loadRiver() { const rings = JSON.parse(fs.readFileSync(new URL('river.json', D)));
  return (x, z) => { let inside = false; for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi)*(z - zi)/(zj - zi) + xi) inside = !inside; } return inside; }; }
// ---------- vraie surface roulable (port de World._gidx / _surf / ground sans grille fine : triangles de classe 0, 2, 8 pas trop raides, cases de 4 m) ----------
function buildSurf(t) {
  if (t.gi !== undefined) return t.gi; const n = t.head.n; if (!n || !t.secs.pos || !t.secs.col) return (t.gi = null);
  const q = new Int16Array(t.secs.pos.buffer.slice(t.secs.pos.byteOffset, t.secs.pos.byteOffset + n*6)), C = t.secs.col, qs = t.head.qs, CS = 4, NC = 63, NN = NC*NC; const P = new Float32Array(n*3); for (let i = 0; i < n*3; i++) P[i] = q[i]*qs;
  const use = new Uint8Array(n/3), box = new Int16Array(n/3*4), cnt = new Uint32Array(NN + 1); let any = 0;
  for (let i = 0; i < n/3; i++) { const c = i*12, k = C[c + 3]; if ((k !== 0 && k !== 2 && k !== 8) || C[c + 7] !== k || C[c + 11] !== k) continue;
    const o = i*9, ux = P[o+3]-P[o], uy = P[o+4]-P[o+1], uz = P[o+5]-P[o+2], vx = P[o+6]-P[o], vy = P[o+7]-P[o+1], vz = P[o+8]-P[o+2]; const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx, len = Math.hypot(nx, ny, nz); if (len < 1e-9 || Math.abs(ny)/len < 0.35) continue;
    const x0 = Math.max(0, Math.floor(Math.min(P[o], P[o+3], P[o+6])/CS)), x1 = Math.min(NC-1, Math.floor(Math.max(P[o], P[o+3], P[o+6])/CS)), z0 = Math.max(0, Math.floor(Math.min(P[o+2], P[o+5], P[o+8])/CS)), z1 = Math.min(NC-1, Math.floor(Math.max(P[o+2], P[o+5], P[o+8])/CS));
    use[i] = 1; box[i*4] = x0; box[i*4+1] = x1; box[i*4+2] = z0; box[i*4+3] = z1; any++; for (let Z = z0; Z <= z1; Z++) for (let X = x0; X <= x1; X++) cnt[Z*NC + X + 1]++; }
  if (!any) return (t.gi = null); for (let k = 0; k < NN; k++) cnt[k+1] += cnt[k]; const refs = new Uint32Array(cnt[NN]), fill = cnt.slice(0, NN);
  for (let i = 0; i < n/3; i++) { if (!use[i]) continue; for (let Z = box[i*4+2]; Z <= box[i*4+3]; Z++) for (let X = box[i*4]; X <= box[i*4+1]; X++) refs[fill[Z*NC + X]++] = i; }
  return (t.gi = { P, start: cnt, refs, CS, NC });
}
export function surf(t, x, z, ceil) {
  const gi = buildSurf(t); if (!gi) return null; const P = gi.P, lx = x - t.ox, lz = z - t.oz, NC = gi.NC; let X = Math.floor(lx/gi.CS), Z = Math.floor(lz/gi.CS); X = Math.max(0, Math.min(NC-1, X)); Z = Math.max(0, Math.min(NC-1, Z)); const c = Z*NC + X; let best = -1e9;
  for (let k = gi.start[c], e = gi.start[c+1]; k < e; k++) { const o = gi.refs[k]*9, ax = P[o], az = P[o+2], bx = P[o+3], bz = P[o+5], cx = P[o+6], cz = P[o+8], d = (bz-cz)*(ax-cx) + (cx-bx)*(az-cz); if (d > -1e-9 && d < 1e-9) continue;
    const l1 = ((bz-cz)*(lx-cx) + (cx-bx)*(lz-cz))/d, l2 = ((cz-az)*(lx-cx) + (ax-cx)*(lz-cz))/d, l3 = 1 - l1 - l2; if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue; const y = l1*P[o+1] + l2*P[o+4] + l3*P[o+7]; if (y <= ceil && y > best) best = y; }
  return best > -1e8 ? best : null;
}
/** hauteur du sol au sol (comme World.ground sans yRef ni grille fine) : vraie surface si elle existe près de la grille h0, sinon h0 ; null si rien */
export function groundReal(x, z, ceilAbove = 0.6) { const t = tileAt(x, z); if (!t || !t.h0) return null; const lo = samp(t.h0, (x - t.ox)/2.5, (z - t.oz)/2.5, 0.99); if (lo === null) return null; const sf = surf(t, x, z, lo + ceilAbove); return sf !== null && sf >= lo - 0.15 ? sf : lo; }
/** vraie surface la plus proche de yRef (au plus yRef + tol) : sert à juger si un objet flotte vraiment, sans se faire piéger par h0 */
export function surfNear(x, z, yRef, tol = 0.6) { const t = tileAt(x, z); return t ? surf(t, x, z, yRef + tol) : null; }
// ---------- toutes les surfaces « vers le haut » visibles sous (x,z), toutes classes (équivalent d'un raycast vertical sur le décor) : [{ y, k }] triées ----------
function buildUp(t) {
  if (t.up !== undefined) return t.up; const n = t.head.n; if (!n || !t.secs.pos || !t.secs.col) return (t.up = null);
  const q = new Int16Array(t.secs.pos.buffer.slice(t.secs.pos.byteOffset, t.secs.pos.byteOffset + n*6)), C = t.secs.col, qs = t.head.qs, CS = 4, NC = 63, NN = NC*NC; const P = new Float32Array(n*3); for (let i = 0; i < n*3; i++) P[i] = q[i]*qs;
  const ids = [], box = []; const cnt = new Uint32Array(NN + 1);
  for (let i = 0; i < n/3; i++) { const o = i*9, ux = P[o+3]-P[o], uy = P[o+4]-P[o+1], uz = P[o+5]-P[o+2], vx = P[o+6]-P[o], vy = P[o+7]-P[o+1], vz = P[o+8]-P[o+2]; const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx, len = Math.hypot(nx, ny, nz); if (len < 1e-9 || Math.abs(ny)/len < 0.3) continue;
    const x0 = Math.max(0, Math.floor(Math.min(P[o], P[o+3], P[o+6])/CS)), x1 = Math.min(NC-1, Math.floor(Math.max(P[o], P[o+3], P[o+6])/CS)), z0 = Math.max(0, Math.floor(Math.min(P[o+2], P[o+5], P[o+8])/CS)), z1 = Math.min(NC-1, Math.floor(Math.max(P[o+2], P[o+5], P[o+8])/CS));
    ids.push(i); box.push(x0, x1, z0, z1); for (let Z = z0; Z <= z1; Z++) for (let X = x0; X <= x1; X++) cnt[Z*NC + X + 1]++; }
  for (let k = 0; k < NN; k++) cnt[k+1] += cnt[k]; const refs = new Uint32Array(cnt[NN]), fill = cnt.slice(0, NN);
  ids.forEach((i, j) => { for (let Z = box[j*4+2]; Z <= box[j*4+3]; Z++) for (let X = box[j*4]; X <= box[j*4+1]; X++) refs[fill[Z*NC + X]++] = i; });
  return (t.up = { P, C, start: cnt, refs, CS, NC });
}
export function surfaces(x, z) {
  const t = tileAt(x, z); if (!t) return []; const gi = buildUp(t); if (!gi) return []; const P = gi.P, lx = x - t.ox, lz = z - t.oz, NC = gi.NC; const X = Math.max(0, Math.min(NC-1, Math.floor(lx/gi.CS))), Z = Math.max(0, Math.min(NC-1, Math.floor(lz/gi.CS))), c = Z*NC + X, out = [];
  for (let k = gi.start[c], e = gi.start[c+1]; k < e; k++) { const i = gi.refs[k], o = i*9, ax = P[o], az = P[o+2], bx = P[o+3], bz = P[o+5], cx = P[o+6], cz = P[o+8], d = (bz-cz)*(ax-cx) + (cx-bx)*(az-cz); if (d > -1e-9 && d < 1e-9) continue;
    const l1 = ((bz-cz)*(lx-cx) + (cx-bx)*(lz-cz))/d, l2 = ((cz-az)*(lx-cx) + (ax-cx)*(lz-cz))/d, l3 = 1 - l1 - l2; if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue; out.push({ y: l1*P[o+1] + l2*P[o+4] + l3*P[o+7], k: gi.C[i*12 + 3] }); }
  return out.sort((a, b) => a.y - b.y);
}
/** surfaces de sol (classes 0 terrain/toits, 2 asphalte/marquage, 8) sous (x,z), triées ; k = classe */
export const groundSurfaces = (x, z) => surfaces(x, z).filter(s => s.k === 0 || s.k === 2 || s.k === 8);
/** la surface de sol (hors tablier) qui porte l'objet à la hauteur y : { y, k, d } la plus proche de y, ou null */
export function supportOf(x, z, y) { let best = null; for (const s of groundSurfaces(x, z)) { const d = Math.abs(s.y - y); if (!best || d < best.d) best = { y: s.y, k: s.k, d }; } return best; }
/** hauteur du sol « normal » pour replacer un arbre : surface de classe 0 (terrain) la plus proche de h0 (grille), sinon la plus basse ; null si aucune */
export function terrainY(x, z) { const g0 = ground(x, z); const c = surfaces(x, z).filter(s => s.k === 0); if (!c.length) return null; if (g0 === null) return c[0].y; let b = null; for (const s of c) { const d = Math.abs(s.y - g0); if (!b || d < b.d) b = { y: s.y, d }; } return b.d < 1.5 ? b.y : c[0].y; }
