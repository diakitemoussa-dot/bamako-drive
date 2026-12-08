// Routes générées par le code (étape 1 : chaussées au sol) d'après les lignes centrales de data/roads.json (tools/make_roads_json.mjs).
// Chaque route devient un ruban de triangles posé sur le sol du jeu (world.ground : même hauteurs que le modèle, donc même gameplay),
// avec les mêmes couleurs de sommet que les tuiles (classe 2) : le shader du goudron et des traits blancs s'applique tel quel.
// Les routes surélevées (ponts, rampes) restent celles du modèle. Activation : ?roadgen=1 (le ruban est posé 3 cm au-dessus de l'ancienne chaussée).
import * as THREE from 'three';

const LINES = new Set([1, 2, 3, 4]);       // primary, trunk, secondary, tertiary : seules à porter des traits (comme dans le modèle)
const LIFT = [0, 0.110, 0.110, 0.106, 0.104, 0.100, 0.100, 0.100];   // l'asphalte du modèle est posé ~10 cm au-dessus de la grille de sol : même décalage, sinon le terrain perce   // les grandes routes un peu plus haut : pas de scintillement aux carrefours
const STEP = 3.0;                           // pas d'échantillonnage le long de la route (m)

export class RoadGen {
  constructor(scene, world) {
    this.scene = scene; this.world = world; this.group = new THREE.Group(); this.group.name = 'roadgen'; scene.add(this.group);
    this.cut = new URLSearchParams(location.search).get('roadgen') !== '1'; this.debug = new URLSearchParams(location.search).has('debug'); this.roads = null; this.index = new Map(); this.built = new Map(); this.t = 0; this.ready = false;
    this.rmask = null; fetch('data/roadmask.bin.gz').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(async b => { const ds = new DecompressionStream('gzip'), raw = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(ds)).arrayBuffer()), dv = new DataView(raw.buffer); this.rmask = { x0: dv.getInt32(0, true), z0: dv.getInt32(4, true), w: dv.getInt32(8, true), h: dv.getInt32(12, true), bits: raw.subarray(16) }; }).catch(() => { this.rmask = null; });   // masque d'asphalte du modèle : pas de ruban sur les pistes en terre
    fetch('data/roads.json').then(r => r.json()).then(j => { this.roads = j; this._index(); this.ready = true; }).catch(e => console.warn('roads.json', e));
  }
  _index() {   // routes par tuile (250 m) : une route est rattachée à chaque tuile qu'elle traverse
    const T = this.world.man ? this.world.man.tile : 250, X0 = this.world.man ? this.world.man.tx0 : -2400, Z0 = this.world.man ? this.world.man.tz0 : -2800;
    this.T = T; this.X0 = X0; this.Z0 = Z0;
    this.roads.forEach((r, id) => { const seen = new Set(); for (let i = 0; i < r.p.length; i += 2) { const k = Math.floor((r.p[i] - X0) / T) + '_' + Math.floor((r.p[i + 1] - Z0) / T); if (!seen.has(k)) { seen.add(k); let l = this.index.get(k); if (!l) this.index.set(k, l = []); l.push(id); } } });
  }
  _asph(x, z) { const m = this.rmask; if (!m) return true; const ix = Math.floor(x - m.x0), iz = Math.floor(z - m.z0); if (ix < 0 || iz < 0 || ix >= m.w || iz >= m.h) return false; const k = iz * m.w + ix; return ((m.bits[k >> 3] >> (7 - (k & 7))) & 1) === 1; }
  _ground(x, z, yRef) { const g = this.world.groundBase(x, z, yRef); return g; }
  _tileMesh(ix, iz) {
    const ids = this.index.get(ix + '_' + iz) || [], pos = [], col = [], W = this.world; let miss = 0;
    const tx0 = this.X0 + ix * this.T, tz0 = this.Z0 + iz * this.T, inTile = (x, z) => x >= tx0 && x < tx0 + this.T && z >= tz0 && z < tz0 + this.T;
    const NEG = -1e9, TT = this.T, dcov = [new Float32Array(TT * TT).fill(NEG), new Float32Array(TT * TT).fill(NEG)], cov = new Float32Array(TT * TT).fill(NEG);
    // couverture EXACTE : chaque triangle posé est rasterisé (centre de case dans le triangle) avec sa hauteur ; cov = sol (rubans + zones), dcov = tabliers (2 couches)
    const fill = (a, b, c, deckMode) => {
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-9) return;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - tx0)), x1 = Math.min(TT - 1, Math.floor(Math.max(a[0], b[0], c[0]) - tx0)), z0 = Math.max(0, Math.floor(Math.min(a[2], b[2], c[2]) - tz0)), z1 = Math.min(TT - 1, Math.floor(Math.max(a[2], b[2], c[2]) - tz0));
      for (let Z = z0; Z <= z1; Z++) for (let X = x0; X <= x1; X++) {
        const px = tx0 + X + 0.5, pz = tz0 + Z + 0.5, l1 = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / d, l2 = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / d, l3 = 1 - l1 - l2; if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const y = l1 * a[1] + l2 * b[1] + l3 * c[1], k = Z * TT + X;
        if (!deckMode) { if (y > cov[k]) cov[k] = y; } else for (const L of dcov) if (L[k] < -1e8 || Math.abs(L[k] - y) < 0.5) { if (y > L[k]) L[k] = y; break; }
      }
    };
    for (const id of ids) {
      const R = this.roads[id], hw = R.w, line = LINES.has(R.c), deck = !!R.r, mode = R.t ? 1 : 2, lift = LIFT[R.c] ?? 0.03, P = R.p;
      // 1) polyligne ré-échantillonnée tous les STEP mètres, avec l'abscisse curviligne s
      const pts = [[P[0], P[1], 0, deck ? R.h[0] : 0]]; let s = 0;
      for (let i = 2; i < P.length; i += 2) { const ax = P[i - 2], az = P[i - 1], bx = P[i], bz = P[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 1e-3) continue; const n = Math.max(1, Math.round(L / STEP)); for (let k = 1; k <= n; k++) { pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n, s + L * k / n, deck ? R.h[i / 2 - 1] + (R.h[i / 2] - R.h[i / 2 - 1]) * k / n : 0]); } s += L; }
      const Ltot = s, m = pts.length; if (m < 2) continue;
      // 2) normales lissées (moyenne des deux segments voisins, biseau limité)
      const nrm = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(m - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; return [-dz, dx]; });
      // 3) bords gauche / droit posés sur le sol ; on saute les morceaux hors tuile ou sans sol
      let yRef = null; const edges = [];
      for (let i = 0; i < m; i++) { const [x, z] = pts[i], [nx, nz] = nrm[i]; const lx = x + nx * hw, lz = z + nz * hw, rx = x - nx * hw, rz = z - nz * hw;
        let gl, gr; if (deck) { const lo = this._ground(x, z, null), hh = pts[i][3]; if (lo === null) { gl = gr = null; } else if (hh < 0.3) { gl = this._ground(lx, lz, null); gr = this._ground(rx, rz, null); } else { gl = this.world.deckAt(lx, lz, lo + hh, 3.5); gr = this.world.deckAt(rx, rz, lo + hh, 3.5); } } else { gl = this._ground(lx, lz, yRef); gr = this._ground(rx, rz, yRef); } if (gl === null || gr === null) { edges.push(null); if (!deck) miss++; continue; } yRef = (gl + gr) / 2; const L0 = deck ? 0.03 : lift; edges.push([lx, gl + L0, lz, rx, gr + L0, rz]); }
      for (let i = 0; i + 1 < m; i++) {
        const A = edges[i], B = edges[i + 1]; if (!A || !B) continue; const cx = (pts[i][0] + pts[i + 1][0]) / 2, cz = (pts[i][1] + pts[i + 1][1]) / 2; if (!inTile(cx, cz) || (!deck && !this._asph(cx, cz))) continue;
        const s0 = pts[i][2], s1 = pts[i + 1][2], on = line && s0 > 7 && s1 < Ltot - 7;   // pas de traits à l'approche des carrefours (extrémités)
        const base = 9 * Math.floor(Math.min(s0, s1) / 9), code = 1 + (mode - 1) * 40 + Math.max(0, Math.min(39, Math.round((hw - 2.8) / 0.1)));
        const c = (d, s) => on ? [Math.max(0, Math.min(1, (d + 8) / 16)), Math.max(0, Math.min(1, (s - base) / 54)), Math.min(1, code * 3 / 255)] : [0.5, 0, 0];
        // sommets : (gauche d = +hw ... droite d = -hw) ; deux triangles par quad, non indexés (comme les tuiles)
        const Q = [[A[0], A[1], A[2], c(hw, s0)], [A[3], A[4], A[5], c(-hw, s0)], [B[0], B[1], B[2], c(hw, s1)], [B[3], B[4], B[5], c(-hw, s1)]];
        fill(Q[0], Q[2], Q[1], deck); fill(Q[1], Q[2], Q[3], deck);
        for (const k of [0, 2, 1, 1, 2, 3]) { pos.push(Q[k][0], Q[k][1], Q[k][2]); const cc = Q[k][3]; col.push(Math.round(cc[0] * 255), Math.round(cc[1] * 255), Math.round(cc[2] * 255), 2); }
      }
    }
    // zones d'asphalte du modèle non couvertes par un ruban (carrefours, places, giratoires, parkings) : rectangles posés sur le sol
    const ZL = 0.095, SEG = 4; let yR = null;
    const zp = (x, z) => { const g = this._ground(x, z, yR); if (g !== null) yR = g; return g; };
    for (let Z = 0; Z < this.T; Z++) for (let X = 0; X < this.T; X++) {
      if (cov[Z * TT + X] > -1e8 || !this._asph(tx0 + X + 0.5, tz0 + Z + 0.5)) continue;
      let L = 1; while (L < SEG && X + L < this.T && cov[Z * TT + X + L] < -1e8 && this._asph(tx0 + X + L + 0.5, tz0 + Z + 0.5)) L++;
      const x0 = tx0 + X, x1 = x0 + L, z0 = tz0 + Z, z1 = z0 + 1, a = zp(x0, z0), b = zp(x1, z0), c = zp(x0, z1), d = zp(x1, z1); if (a === null || b === null || c === null || d === null) { miss++; X += L - 1; continue; }
      const zy = Math.min(a, b, c, d) + ZL; for (let k = 0; k < L; k++) cov[Z * TT + X + k] = zy;
      const V = [[x0, a, z0], [x1, b, z0], [x0, c, z1], [x1, d, z1]];
      for (const k of [0, 2, 1, 1, 2, 3]) { pos.push(V[k][0], V[k][1] + ZL, V[k][2]); col.push(128, 0, 0, 2); }
      X += L - 1;
    }
    if (!pos.length) return { mesh: null, miss, dcov, cov };
    const g = new THREE.BufferGeometry(), P = new Float32Array(pos), N = new Int8Array(P.length); for (let i = 0; i < P.length; i += 3) N[i + 1] = 127;
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(col), 4, true));
    const nA = new THREE.BufferAttribute(N, 3, true); g.setAttribute('aN', nA); g.setAttribute('normal', nA); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, W.mat); mesh.receiveShadow = W.q ? W.q.shadows : true; mesh.frustumCulled = true; return { mesh, miss, dcov, cov };
  }
  // retire de la tuile du modèle les triangles d'asphalte posés au sol sur du goudron : le code les a remplacés (rubans + zones). Les rampes/ponts (hauteur ≠ sol) restent.
  _cut(t, dcov, cov) {
    const m = t.meshes[0]; if (!m || t._rgCut || !m.geometry.attributes.color) return; t._rgCut = true;
    const g = m.geometry, P = g.attributes.position.array, C = g.attributes.color.array, n = P.length / 9, ox = m.position.x, oz = m.position.z, keep = [];
    for (let i = 0; i < n; i++) {
      let drop = false;
      if (C[i * 12 + 3] === 2 && C[i * 12 + 7] === 2 && C[i * 12 + 11] === 2) {
        const o = i * 9, cx = (P[o] + P[o + 3] + P[o + 6]) / 3 + ox, cy = (P[o + 1] + P[o + 4] + P[o + 7]) / 3, cz = (P[o + 2] + P[o + 5] + P[o + 8]) / 3 + oz, gy = this.world.groundBase(cx, cz, null), TT = this.T;
        const cell = (x, z) => { const X = Math.floor(x - t.ix * TT - this.X0), Z = Math.floor(z - t.iz * TT - this.Z0); return X >= 0 && Z >= 0 && X < TT && Z < TT ? Z * TT + X : -1; };
        const cv = (x, z, y) => { const k = cell(x, z); return k >= 0 && cov[k] >= y - 0.06; };           // le remplaçant existe et n'est pas plus bas que l'ancien asphalte
        const on = (x, z, y) => { const k = cell(x, z); return k >= 0 && dcov.some(L => L[k] > -1e8 && Math.abs(L[k] - y) < 0.2 && L[k] >= y - 0.1); };
        const V = [[P[o] + ox, P[o + 1], P[o + 2] + oz], [P[o + 3] + ox, P[o + 4], P[o + 5] + oz], [P[o + 6] + ox, P[o + 7], P[o + 8] + oz]];
        if (gy !== null && cy - gy > 0.6) drop = on(cx, cz, cy) && V.every(v => on(v[0], v[2], v[1]));   // tablier de pont / rampe : remplacé par le ruban à la même hauteur
        else drop = gy !== null && Math.abs(gy + 0.1 - cy) < 0.15 && cv(cx, cz, cy) && V.every(v => cv(v[0], v[2], v[1]));   // seulement si un ruban ou une zone couvre le triangle, à une hauteur au moins égale : jamais de trou
      }
      if (!drop) keep.push(i);
    }
    if (keep.length === n) return;
    const np = new Float32Array(keep.length * 9), nc = new Uint8Array(keep.length * 12);
    keep.forEach((i, j) => { np.set(P.subarray(i * 9, i * 9 + 9), j * 9); nc.set(C.subarray(i * 12, i * 12 + 12), j * 12); });
    if (this.debug) t._rgO = { pos: g.attributes.position, col: g.attributes.color, aN: g.attributes.aN, normal: g.attributes.normal };   // pour les tests (?debug) : retrouver l'état d'origine
    const N = new Int8Array(np.length); for (let i = 0; i < N.length; i += 3) N[i + 1] = 127;
    const nA = new THREE.BufferAttribute(N, 3, true); g.setAttribute('position', new THREE.BufferAttribute(np, 3)); g.setAttribute('color', new THREE.BufferAttribute(nc, 4, true)); g.setAttribute('aN', nA); g.setAttribute('normal', nA); g.computeBoundingSphere();
  }
  update(dt, px, pz) {
    if (!this.ready || !this.rmask) return; this.t -= dt; if (this.t > 0) return; this.t = 0.4;
    const W = this.world, live = new Set(), nT = W.tiles.size;
    for (const t of W.tiles.values()) { const k = t.ix + '_' + t.iz; live.add(k); const e = this.built.get(k);
      if (e && !(e.miss > 0 && e.n !== nT)) continue;   // déjà fait (ou refait quand de nouvelles tuiles voisines sont chargées : sol manquant au bord)
      if (e && e.mesh) { this.group.remove(e.mesh); e.mesh.geometry.dispose(); }
      const r = this._tileMesh(t.ix, t.iz); this.built.set(k, { mesh: r.mesh, miss: r.miss, n: nT }); if (r.mesh) this.group.add(r.mesh); if (this.cut && r.miss === 0) this._cut(t, r.dcov, r.cov); break; }   // une tuile par passage : pas de saccade
    for (const [k, e] of this.built) if (!live.has(k)) { if (e.mesh) { this.group.remove(e.mesh); e.mesh.geometry.dispose(); } this.built.delete(k); }
  }
}
