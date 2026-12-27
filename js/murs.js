// Murs de clôture de 1,8 m (et portails) : une seule géométrie fusionnée par dalle, chargée et libérée avec la dalle (World._load / _dispose).
// Données : data/murs_osm.json (clôtures OpenStreetMap, ODbL, découpées hors route par tools/make_murs_osm.mjs) et, avec ?murs=b, data/murs_b.json (PROTOTYPE : cours procédurales de quelques dalles).
// ?murs=0 désactive tout. Collision : masque de 0,5 m par dalle (même grille que kerbs.js) consulté par Kerbs.big() (voiture, joueur à pied) et World.solidM() (piétons) ; rien dans data/ existant n'est modifié.
import * as THREE from 'three';
const H = 1.8, TH = 0.25, CELL = 0.5, N = 500, R_COL = 0.4;   // hauteur, épaisseur (m), case de collision, cases par dalle, rayon d'emprise de collision autour de l'axe du mur
const WALL = [0.78, 0.74, 0.66], CAP = [0.64, 0.61, 0.56], PIL = [0.72, 0.68, 0.6], GATE = [0.2, 0.26, 0.31], GBAR = [0.32, 0.38, 0.43];
const masks = new Map(); let G = null;   // masques de collision par dalle (clé ix*4096 + iz) ; G = { tx0, tz0, T } fixé par Murs.init
/** vrai si (x, z) est dans l'emprise de collision d'un mur / portail (dalle chargée) */
export function murHit(x, z) {
  if (!G) return false; const ix = Math.floor((x - G.tx0)/G.T), iz = Math.floor((z - G.tz0)/G.T), m = masks.get(ix*4096 + iz); if (!m) return false;
  const i = Math.floor((x - G.tx0 - ix*G.T)/CELL), j = Math.floor((z - G.tz0 - iz*G.T)/CELL), k = j*N + i; return ((m[k >> 3] >> (7 - (k & 7))) & 1) === 1;
}
const hash = (a, b) => { const s = Math.sin(a*12.9898 + b*78.233)*43758.5453; return s - Math.floor(s); };

export class Murs {
  constructor(world) { this.world = world; this.idx = new Map(); this.stats = { tuiles: 0, ms: 0, msMax: 0, tris: 0, octets: 0, segments: 0, portails: 0, masques: 0 }; this.on = false; this.mode = 'a';
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); }
  /** charge les données et les range par dalle (les segments sont coupés aux limites de dalle : chaque morceau appartient à une seule dalle) */
  async init() {
    const q = new URLSearchParams(location.search).get('murs'); masks.clear(); this.idx.clear(); this.on = false; this.mode = q || 'a'; G = null;
    if (q === '0') return this;   // désactivé
    const man = this.world.man, T = man.tile; const files = q === 'osm' ? ['data/murs_osm.json'] : []; if (q === 'b') files.push('data/murs_b.json');   // maj 2712 : murs OSM refaits dans Blender (collection Clotures, dans les dalles ; collision = objmask) -> plus chargés ici sauf ?murs=osm
    let ok = false; for (const f of files) { try { const r = await fetch(f); if (!r.ok) continue; this._index(await r.json(), man, f.includes('_b')); ok = true; } catch (e) { console.warn('murs :', f, e); } }
    if (ok) { G = { tx0: man.tx0, tz0: man.tz0, T }; this.on = true; } return this;
  }
  _cell(ix, iz) { const k = ix + ',' + iz; return this.idx.get(k) || (this.idx.set(k, { seg: [], gates: [] }), this.idx.get(k)); }
  _index(d, man, proto) {
    const T = man.tile, tx0 = man.tx0, tz0 = man.tz0;
    for (const m of d.murs) { const p = m.p, n = p.length/2; let s = 0;
      for (let i = 1; i < n; i++) { const ax = p[i*2 - 2], az = p[i*2 - 1], bx = p[i*2], bz = p[i*2 + 1], L = Math.hypot(bx - ax, bz - az); if (L < 1e-3) continue;
        const ts = [0, 1], gx = (v) => (v - tx0)/T, gz = (v) => (v - tz0)/T;   // coupe aux lignes de dalle
        for (let a = Math.floor(Math.min(gx(ax), gx(bx))) + 1; a <= Math.floor(Math.max(gx(ax), gx(bx))); a++) { const t = (tx0 + a*T - ax)/(bx - ax); if (t > 1e-6 && t < 1 - 1e-6) ts.push(t); }
        for (let a = Math.floor(Math.min(gz(az), gz(bz))) + 1; a <= Math.floor(Math.max(gz(az), gz(bz))); a++) { const t = (tz0 + a*T - az)/(bz - az); if (t > 1e-6 && t < 1 - 1e-6) ts.push(t); }
        ts.sort((u, v) => u - v);
        for (let k = 0; k + 1 < ts.length; k++) { const x0 = ax + (bx - ax)*ts[k], z0 = az + (bz - az)*ts[k], x1 = ax + (bx - ax)*ts[k + 1], z1 = az + (bz - az)*ts[k + 1], mx = (x0 + x1)/2, mz = (z0 + z1)/2;
          const c = this._cell(Math.floor((mx - tx0)/T), Math.floor((mz - tz0)/T)); c.seg.push({ x0, z0, x1, z1, s0: s + L*ts[k], c0: !m.c && i === 1 && k === 0, c1: !m.c && i === n - 1 && k + 2 === ts.length, k: (proto ? 100000 : 0) + (m.k || 0) }); this.stats.segments++; } s += L; } }
    for (const g of d.portails || []) { this._cell(Math.floor((g.x - tx0)/T), Math.floor((g.z - tz0)/T)).gates.push(g); this.stats.portails++; }
  }
  /** appelé par World._load juste après tiles.set : collision + géométrie de la dalle */
  addTile(t) {
    if (!this.on) return; const T = this.world.man.tile, t0 = performance.now();
    try {
      // collision : segments de la dalle et des 8 voisines (leur emprise de 0,4 m peut déborder), cases de CETTE dalle seulement
      let mask = null; const stamp = (x0, z0, x1, z1) => {
        const ox = t.ox, oz = t.oz, lo = Math.floor((Math.min(x0, x1) - R_COL - ox)/CELL), hi = Math.floor((Math.max(x0, x1) + R_COL - ox)/CELL), lo2 = Math.floor((Math.min(z0, z1) - R_COL - oz)/CELL), hi2 = Math.floor((Math.max(z0, z1) + R_COL - oz)/CELL);
        if (hi < 0 || lo > N - 1 || hi2 < 0 || lo2 > N - 1) return; const dx = x1 - x0, dz = z1 - z0, L2 = dx*dx + dz*dz;
        for (let j = Math.max(lo2, 0); j <= Math.min(hi2, N - 1); j++) for (let i = Math.max(lo, 0); i <= Math.min(hi, N - 1); i++) {
          const cx = ox + (i + 0.5)*CELL, cz = oz + (j + 0.5)*CELL, u = L2 > 0 ? Math.max(0, Math.min(1, ((cx - x0)*dx + (cz - z0)*dz)/L2)) : 0;
          if (Math.hypot(cx - x0 - u*dx, cz - z0 - u*dz) <= R_COL) { if (!mask) mask = new Uint8Array(N*N/8); const k = j*N + i; mask[k >> 3] |= 128 >> (k & 7); } } };
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const c = this.idx.get((t.ix + a) + ',' + (t.iz + b)); if (!c) continue;
        for (const s of c.seg) stamp(s.x0, s.z0, s.x1, s.z1);
        for (const g of c.gates) { const cx = Math.cos(g.a), cz = Math.sin(g.a), h = g.w/2 + 0.3; stamp(g.x - cx*h, g.z - cz*h, g.x + cx*h, g.z + cz*h); } }
      if (mask) { masks.set(t.ix*4096 + t.iz, mask); this.stats.masques++; }
      // géométrie : un seul maillage par dalle
      const c = this.idx.get(t.ix + ',' + t.iz); if (c && (c.seg.length || c.gates.length)) { const mesh = this._mesh(t, c); if (mesh) { t.murs = mesh; t.meshes.push(mesh); this.world.group.add(mesh); } }
    } catch (e) { console.warn('murs : dalle', t.ix, t.iz, e); }
    const dt = performance.now() - t0; this.stats.tuiles++; this.stats.ms += dt; this.stats.msMax = Math.max(this.stats.msMax, dt); this.stats.last = +dt.toFixed(2);
  }
  removeTile(t) { masks.delete(t.ix*4096 + t.iz); if (t.murs) { this.stats.tris -= t.murs.userData.tris; this.stats.octets -= t.murs.userData.bytes; } }
  _mesh(t, c) {
    const W = this.world, P = [], C = [], ox = t.ox, oz = t.oz; let last = 0;
    const gy = (x, z) => { const g = W.ground(x, z, null); if (g !== null && g !== undefined) last = g; return last; };
    const tri = (a, b, d, col) => { P.push(a[0] - ox, a[1], a[2] - oz, b[0] - ox, b[1], b[2] - oz, d[0] - ox, d[1], d[2] - oz); C.push(...col, ...col, ...col); };
    const quad = (a, b, d, e, col) => { tri(a, b, d, col); tri(a, d, e, col); };   // (b-a) x (e-a) = normale extérieure
    const box = (x, z, dx, dz, hl, ht, y0, y1, col, colTop) => {   // pavé orienté (axe unitaire d) : 4 faces + dessus
      const nx = -dz, nz = dx, c = (u, v, y) => [x + dx*u + nx*v, y, z + dz*u + nz*v];
      quad(c(-hl, ht, y0), c(hl, ht, y0), c(hl, ht, y1), c(-hl, ht, y1), col); quad(c(hl, -ht, y0), c(-hl, -ht, y0), c(-hl, -ht, y1), c(hl, -ht, y1), col);
      quad(c(hl, ht, y0), c(hl, -ht, y0), c(hl, -ht, y1), c(hl, ht, y1), col); quad(c(-hl, -ht, y0), c(-hl, ht, y0), c(-hl, ht, y1), c(-hl, -ht, y1), col);
      quad(c(-hl, ht, y1), c(hl, ht, y1), c(hl, -ht, y1), c(-hl, -ht, y1), colTop || col); };
    for (const s of c.seg) {
      const dx0 = s.x1 - s.x0, dz0 = s.z1 - s.z0, L = Math.hypot(dx0, dz0); if (L < 1e-3) continue; const dx = dx0/L, dz = dz0/L, nx = -dz, nz = dx, ht = TH/2, n = Math.max(1, Math.ceil(L/1.5));
      const v = 0.94 + 0.12*hash(s.k, 7.7), col = WALL.map(q => q*v), cap = CAP.map(q => q*v);
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const f = i/n, x = s.x0 + dx0*f, z = s.z0 + dz0*f, g = gy(x, z), ext = i === 0 ? -ht : i === n ? ht : 0, ux = x + dx*ext, uz = z + dz*ext;   // les extrémités débordent de ht pour boucher les angles
        const cur = { L: [ux + nx*ht, uz + nz*ht], R: [ux - nx*ht, uz - nz*ht], y0: g - 0.2, y1: g + H };
        if (prev) { const A = prev, B = cur;
          quad([A.L[0], A.y0, A.L[1]], [B.L[0], B.y0, B.L[1]], [B.L[0], B.y1, B.L[1]], [A.L[0], A.y1, A.L[1]], col);
          quad([B.R[0], B.y0, B.R[1]], [A.R[0], A.y0, A.R[1]], [A.R[0], A.y1, A.R[1]], [B.R[0], B.y1, B.R[1]], col);
          quad([A.L[0], A.y1, A.L[1]], [B.L[0], B.y1, B.L[1]], [B.R[0], B.y1, B.R[1]], [A.R[0], A.y1, A.R[1]], cap); }
        prev = cur;
        if (i === 0 && s.c0) { quad([cur.R[0], cur.y0, cur.R[1]], [cur.L[0], cur.y0, cur.L[1]], [cur.L[0], cur.y1, cur.L[1]], [cur.R[0], cur.y1, cur.R[1]], col); }
        if (i === n && s.c1) { quad([cur.L[0], cur.y0, cur.L[1]], [cur.R[0], cur.y0, cur.R[1]], [cur.R[0], cur.y1, cur.R[1]], [cur.L[0], cur.y1, cur.L[1]], col); }
      }
      // pilastres : tous les 5 m le long de la clôture (arc cumulé s0) et aux extrémités libres
      const ps = [], k0 = Math.ceil(s.s0/5 - 1e-6), k1 = Math.floor((s.s0 + L)/5 + 1e-6); for (let k = k0; k <= k1; k++) ps.push((k*5 - s.s0)/L); if (s.c0) ps.push(0); if (s.c1) ps.push(1);
      for (const f of ps) { const x = s.x0 + dx0*f, z = s.z0 + dz0*f, g = gy(x, z); box(x, z, dx, dz, 0.25, 0.25, g - 0.2, g + H + 0.2, PIL.map(q => q*v), cap); }
    }
    for (const g of c.gates) {   // portail métallique fermé : 2 piliers + 2 vantaux avec traverses
      const dx = Math.cos(g.a), dz = Math.sin(g.a), hw = g.w/2, gr = gy(g.x, g.z), bx = (u) => g.x + dx*u, bz = (u) => g.z + dz*u, v = 0.97 + 0.06*hash(Math.round(g.x), Math.round(g.z)), pil = PIL.map(q => q*v);
      for (const sg of [-1, 1]) { const px = bx(sg*(hw + 0.12)), pz = bz(sg*(hw + 0.12)), gp = gy(px, pz); box(px, pz, dx, dz, 0.28, 0.28, gp - 0.2, gp + 2.4, pil, CAP); }
      const y0 = gr + 0.12;
      for (const sg of [-1, 1]) { const cu = sg*(hw/2 + 0.02), hl = hw/2 - 0.04, cx = bx(cu), cz = bz(cu);   // vantail
        box(cx, cz, dx, dz, hl, 0.03, y0, y0 + 1.95, GATE);
        for (const yy of [0.12, 0.95, 1.8]) box(cx, cz, dx, dz, hl, 0.07, y0 + yy - 0.06, y0 + yy + 0.06, GBAR);
        box(cx, cz, dx, dz, 0.05, 0.07, y0, y0 + 1.95, GBAR); }
    }
    if (!P.length) return null;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(C), 3)); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, this.mat); m.position.set(ox, 0, oz); m.matrixAutoUpdate = false; m.updateMatrix(); m.castShadow = !!this.world.q.shadows; m.receiveShadow = !!this.world.q.shadows; m.name = 'murs';
    m.userData.tris = P.length/9; m.userData.bytes = P.length*4 + C.length*4*2; this.stats.tris += m.userData.tris; this.stats.octets += m.userData.bytes; return m;
  }
}
