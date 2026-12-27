// Collider du personnage à pied (OnFoot) : cercle de rayon RAD en plan XZ, glissement le long des obstacles, résolution de pénétration, sous-pas.
// Obstacles statiques : masques du monde (world.solid = bâtiments / murs en grille de 2 m, kerbs.big = objets posés au sol en grille de 0,5 m),
// poteaux / arbres / voitures garées (world.forColliders, cercles). Pentes, trottoirs, rampes et ponts praticables ne bloquent pas (test de hauteur du sol).
// Obstacles dynamiques (boîtes orientées / cercles, reconstruits à chaque image dans un tableau fixe, aucune allocation) : voiture du joueur,
// véhicules du trafic, motos garées (grille de la circulation), piétons, vendeuses ambulantes. Les véhicules ne sont jamais poussés ni modifiés.
// Échappatoire : si le personnage est déjà dans un mur, il est glissé vers la case libre la plus proche.
// Débogage : ?collider=1 dessine les obstacles proches en filaire (indépendant du style du jeu) et expose window.__heroCol (stats ms / image).
import * as THREE from 'three';

const RAD = 0.3, STEP = 0.55, FALL_MAX = 1.8, WALL_R = 0.22, EPS = 0.01, MAXO = 96, S = 9, QR = 3.2, MAXPUSH = 0.6;
const KIND_W = { moto: 0.8, truck: 2.3, tricycle: 1.3 };   // largeur par type (comme Player), 1,9 m sinon

export class HeroCollider {
  /** ctx : le même objet que celui d'OnFoot ({ world, getPlayer, getTraffic, getHawkers?, getScene? }) */
  constructor(ctx) {
    this.c = ctx; this.o = new Float32Array(MAXO*S); this.n = 0; this.ms = 0; this.maxMs = 0; this.frames = 0;
    this.px = 0; this.pz = 0; this.nx = 0; this.nz = 0; this.trapT = 0; this.esc = null; this.escT = 0; this.hit = 0;
    this.debug = /[?&]collider=1\b/.test(location.search); if (this.debug) { window.__heroCol = this; this._dbgInit(); }
  }
  // ------------------------------------------------------------ obstacles dynamiques
  _add(kind, cx, cz, a, b, ang, y0, y1) {   // kind 0 : cercle (a = rayon) ; kind 1 : boîte (a = demi-longueur, b = demi-largeur, ang = cap)
    if (this.n >= MAXO) return; const o = this.o, i = this.n++*S; o[i] = kind; o[i + 1] = cx; o[i + 2] = cz; o[i + 3] = a; o[i + 4] = b; o[i + 5] = Math.cos(ang); o[i + 6] = Math.sin(ang); o[i + 7] = y0; o[i + 8] = y1;
  }
  _gather(h) {
    const c = this.c, w = c.world, x = h.x, z = h.z, y = h.y; this.n = 0; const R2 = QR*QR;
    const P = c.getPlayer && c.getPlayer(); if (P && P.car && Math.abs(P.y - y) < 2.5) { const R = (P.len || 4.4)*0.5 + QR; if ((P.x - x)**2 + (P.z - z)**2 < R*R) this._add(1, P.x, P.z, (P.len || 4.4)*0.5, (P.wid || 1.9)*0.5, P.yaw, P.y, P.y + 2.2); }
    const T = c.getTraffic && c.getTraffic();
    if (T) {
      const A = T.agents; if (A) for (let i = 0, n = A.length; i < n; i++) { const a = A[i]; if (!a.piece) continue; const hl = a.len*0.5, r = hl + QR, dx = a.x - x, dz = a.z - z; if (dx*dx + dz*dz > r*r) continue; if (a.y != null && Math.abs(a.y - y) > 2.5) continue;
        this._add(1, a.x, a.z, hl, (a.kind in KIND_W ? KIND_W[a.kind] : 1.9)*0.5, a.ang, a.y != null ? a.y : y - 0.3, (a.y != null ? a.y : y - 0.3) + 2.2); }
      const MG = T._motoGrid; if (MG) { const kx = Math.floor(x/3), kz = Math.floor(z/3); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = MG.get((kx + i)*65536 + kz + j); if (l) for (let k = 0; k < l.length; k++) { const m = l[k]; if ((m.x - x)**2 + (m.z - z)**2 < 9) this._add(1, m.x, m.z, 0.95, 0.3, m.yaw, y - 0.3, y + 1.1); } } }
      const pd = T.peds; if (pd) for (let i = 0, n = pd.length; i < n; i++) { const p = pd[i]; if (p.mode === 'off' || p.mode === 'hero' || p === h.pd) continue; const dx = p.x - x, dz = p.z - z; if (dx*dx + dz*dz < R2 && (p.y === undefined || Math.abs(p.y - y) < 1.5)) this._add(0, p.x, p.z, 0.28, 0, 0, y - 0.3, y + 1.8); }
    }
    const HK = c.getHawkers && c.getHawkers(); if (HK && HK.list) for (let i = 0; i < HK.list.length; i++) { const q = HK.list[i]; const dx = q.x - x, dz = q.z - z; if (dx*dx + dz*dz < R2 && Math.abs(q.y - y) < 1.5) this._add(0, q.x, q.z, 0.32, 0, 0, y - 0.3, y + 2.0); }
    // poteaux, arbres, voitures garées (cercles du monde) : même liste que le calcul des voitures
    w.forColliders(x, z, QR, (cx, cz, cr, y0, y1) => { if (y1 < y + 0.25 || y0 > y + 1.7) return; this._add(0, cx, cz, cr, 0, 0, y0, y1); });
  }
  // pousse (px, pz) hors de tous les obstacles dynamiques ; renvoie vrai s'il a bougé ; la normale du dernier contact est dans (nx, nz)
  _push(x, z) {
    const o = this.o; let moved = false, nx = 0, nz = 0;
    for (let pass = 0; pass < 2; pass++) { let any = false;
      for (let k = 0; k < this.n; k++) { const i = k*S, cx = o[i + 1], cz = o[i + 2]; let dx = x - cx, dz = z - cz, ux, uz, pen;
        if (o[i] === 0) { const r = o[i + 3] + RAD, d2 = dx*dx + dz*dz; if (d2 >= r*r) continue; const d = Math.sqrt(d2); if (d < 1e-4) { ux = 1; uz = 0; pen = r; } else { ux = dx/d; uz = dz/d; pen = r - d; } }
        else { const c = o[i + 5], s = o[i + 6], hl = o[i + 3], hw = o[i + 4], lx = dx*c + dz*s, lz = -dx*s + dz*c;
          const qx = lx < -hl ? -hl : lx > hl ? hl : lx, qz = lz < -hw ? -hw : lz > hw ? hw : lz, ex = lx - qx, ez = lz - qz, d2 = ex*ex + ez*ez;
          if (d2 >= RAD*RAD) continue; let ax, az;
          if (d2 > 1e-8) { const d = Math.sqrt(d2); ax = ex/d; az = ez/d; pen = RAD - d; }
          else { const m0 = hl - Math.abs(lx), m1 = hw - Math.abs(lz); if (m0 < m1) { ax = lx < 0 ? -1 : 1; az = 0; pen = m0 + RAD; } else { ax = 0; az = lz < 0 ? -1 : 1; pen = m1 + RAD; } }
          ux = ax*c - az*s; uz = ax*s + az*c; }
        pen += EPS; x += ux*pen; z += uz*pen; nx = ux; nz = uz; moved = any = true; }
      if (!any) break; }
    this.px = x; this.pz = z; this.nx = nx; this.nz = nz; return moved;
  }
  // ------------------------------------------------------------ obstacles statiques (masques)
  /** mur : bâtiment (2 m) ou gros objet posé au sol (0,5 m), test au centre + 4 points sur le cercle ; ignoré sur un pont */
  _wall(x, z, y, onDeck) {
    if (onDeck) return false; const w = this.c.world, kb = w.kerbs, r = WALL_R;
    if (w.solid(x, z) && w.deckAt(x, z, y, 1.6) === null) return true;
    if (kb && y - (w.groundBase(x, z) ?? 0) < 2.6 && (kb.big(x, z) || kb.big(x + r, z) || kb.big(x - r, z) || kb.big(x, z + r) || kb.big(x, z - r))) return true;
    return false;
  }
  /** case praticable : sol présent, marche d'au plus STEP, pas de chute > FALL_MAX, pas de mur */
  _ok(x, z, h, onDeck) {
    const w = this.c.world, g = w.ground(x, z, h.y); if (g === null) return false; if (g > h.y + STEP + 0.05) return false; if (!h.air && g < h.y - FALL_MAX && w.tileAt(x, z)) return false;
    return !this._wall(x, z, h.y, onDeck);
  }
  /** échappatoire : cherche la case libre la plus proche (anneaux de 0,3 m) */
  _findExit(h) {
    const w = this.c.world, onDeck = w.deckAt(h.x, h.z, h.y, 1.6) !== null;
    for (let r = 0.3; r <= 8; r += 0.3) for (let a = 0; a < 16; a++) { const x = h.x + Math.cos(a*0.3927)*r, z = h.z + Math.sin(a*0.3927)*r; const g = w.ground(x, z, h.y); if (g === null || Math.abs(g - h.y) > 0.9) continue; if (!this._wall(x, z, h.y, onDeck)) return { x, z }; }
    return null;
  }

  /** déplace h (OnFoot : x, z, y, v, air) vers (nx, nz) en glissant ; met à jour h.x, h.z, h.v */
  move(h, nx, nz, dt = 0.016) {
    const t0 = performance.now(), w = this.c.world; this._gather(h);
    const onDeck = w.deckAt(h.x, h.z, h.y, 1.6) !== null; let x = h.x, z = h.z;
    // piégé dans un mur (état de départ invalide) : on glisse vers la sortie la plus proche
    if (this._wall(x, z, h.y, onDeck) && w.ground(x, z, h.y) !== null) {
      this.trapT += dt; if (this.trapT > 0.12) { if (!this.esc || this.escT <= 0) { this.esc = this._findExit(h); this.escT = 0.6; } this.escT -= dt;
        if (this.esc) { const dx = this.esc.x - x, dz = this.esc.z - z, d = Math.hypot(dx, dz), s = Math.min(d, 4*dt); if (d > 0.02) { x += dx/d*s; z += dz/d*s; } h.x = x; h.z = z; h.v.x = h.v.z = 0; this._stat(t0); return; } }
    } else { this.trapT = 0; this.esc = null; }
    const dx = nx - x, dz = nz - z, n = Math.max(1, Math.ceil(Math.hypot(dx, dz)/0.15)), sx = dx/n, sz = dz/n; let hit = 0;
    for (let s = 0; s < n; s++) {
      let tx = x + sx, tz = z + sz;
      if (!this._ok(tx, tz, h, onDeck)) { if (this._ok(tx, z, h, onDeck)) { tz = z; h.v.z = 0; } else if (this._ok(x, tz, h, onDeck)) { tx = x; h.v.x = 0; } else { tx = x; tz = z; h.v.x = h.v.z = 0; } }
      if (this._push(tx, tz)) {   // dans / contre un véhicule, un piéton, un poteau... : repoussé sur le bord, vitesse dans l'obstacle retirée
        hit = 1; const vn = h.v.x*this.nx + h.v.z*this.nz; if (vn < 0) { h.v.x -= vn*this.nx; h.v.z -= vn*this.nz; }
        const mx = this.px - tx, mz = this.pz - tz;
        if (mx*mx + mz*mz < MAXPUSH*MAXPUSH && this._ok(this.px, this.pz, h, onDeck)) { tx = this.px; tz = this.pz; } else { tx = x; tz = z; }   // poussé dans un mur : on reste où on était
      }
      x = tx; z = tz;
    }
    // déjà à l'intérieur d'un obstacle sans bouger (une voiture arrive sur le personnage) : simple dégagement
    if (n === 1 && dx === 0 && dz === 0 && this._push(x, z) && this._ok(this.px, this.pz, h, onDeck)) { x = this.px; z = this.pz; hit = 1; }
    h.x = x; h.z = z; this.hit = hit; this._stat(t0); if (this.debug) this._dbgDraw(h);
  }
  _stat(t0) { const d = performance.now() - t0; this.ms += (d - this.ms)*0.05; if (d > this.maxMs) this.maxMs = d; this.frames++; }

  // ------------------------------------------------------------ débogage filaire (?collider=1)
  _dbgInit() {
    const SEG = 16, MAXV = (MAXO*(SEG + 4) + 700*8 + SEG)*2*3; this._pos = new Float32Array(MAXV); const g = this._geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this._pos, 3)); g.setDrawRange(0, 0);
    this._line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xff2a2a, depthTest: false, transparent: true })); this._line.renderOrder = 999; this._line.frustumCulled = false; this._line.name = 'heroColliderDebug';
    this._cells = new Float32Array(900*8*3); const g2 = this._geo2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(this._cells, 3)); g2.setDrawRange(0, 0);
    this._line2 = new THREE.LineSegments(g2, new THREE.LineBasicMaterial({ color: 0xffa000, depthTest: false, transparent: true })); this._line2.renderOrder = 998; this._line2.frustumCulled = false;
  }
  _dbgDraw(h) {
    const sc = this.c.getScene && this.c.getScene(); if (!sc) return; if (this._line.parent !== sc) { sc.add(this._line); sc.add(this._line2); }
    const p = this._pos; let v = 0; const seg = (ax, az, bx, bz, y) => { p[v++] = ax; p[v++] = y; p[v++] = az; p[v++] = bx; p[v++] = y; p[v++] = bz; }, y = h.y + 0.15, o = this.o;
    const circ = (cx, cz, r, yy) => { for (let k = 0; k < 16; k++) { const a = k*0.3927, b = a + 0.3927; seg(cx + Math.cos(a)*r, cz + Math.sin(a)*r, cx + Math.cos(b)*r, cz + Math.sin(b)*r, yy); } };
    circ(h.x, h.z, RAD, y);
    for (let k = 0; k < this.n; k++) { const i = k*S, yy = o[i + 7] + 0.15 > y ? o[i + 7] + 0.15 : y;
      if (o[i] === 0) circ(o[i + 1], o[i + 2], o[i + 3], yy);
      else { const c = o[i + 5], s = o[i + 6], hl = o[i + 3], hw = o[i + 4], cx = o[i + 1], cz = o[i + 2], X = (a, b) => cx + a*c - b*s, Z = (a, b) => cz + a*s + b*c;
        seg(X(hl, hw), Z(hl, hw), X(hl, -hw), Z(hl, -hw), yy); seg(X(hl, -hw), Z(hl, -hw), X(-hl, -hw), Z(-hl, -hw), yy); seg(X(-hl, -hw), Z(-hl, -hw), X(-hl, hw), Z(-hl, hw), yy); seg(X(-hl, hw), Z(-hl, hw), X(hl, hw), Z(hl, hw), yy); } }
    this._geo.setDrawRange(0, v/3); this._geo.attributes.position.needsUpdate = true;
    // cases de masque proches (bâtiments 2 m en orange foncé via la même ligne, objets 0,5 m)
    const q = this._cells; let u = 0; const w = this.c.world, kb = w.kerbs, sqr = (x0, z0, s) => { const yy = y; const A = [[x0, z0], [x0 + s, z0], [x0 + s, z0 + s], [x0, z0 + s]]; for (let k = 0; k < 4; k++) { if (u + 6 > q.length) return; const a = A[k], b = A[(k + 1) & 3]; q[u++] = a[0]; q[u++] = yy; q[u++] = a[1]; q[u++] = b[0]; q[u++] = yy; q[u++] = b[1]; } };
    for (let ix = -8; ix <= 8; ix++) for (let iz = -8; iz <= 8; iz++) { const cx = Math.floor(h.x/2)*2 + ix*2 + 1, cz = Math.floor(h.z/2)*2 + iz*2 + 1; if (w.solid(cx, cz)) sqr(cx - 1, cz - 1, 2); }
    if (kb) for (let ix = -12; ix <= 12; ix++) for (let iz = -12; iz <= 12; iz++) { const cx = Math.floor(h.x*2)/2 + ix*0.5 + 0.25, cz = Math.floor(h.z*2)/2 + iz*0.5 + 0.25; if (kb.big(cx, cz)) sqr(cx - 0.25, cz - 0.25, 0.5); }
    this._geo2.setDrawRange(0, u/3); this._geo2.attributes.position.needsUpdate = true;
  }
  /** retire le filaire quand on remonte en voiture */
  clearDebug() { if (!this.debug) return; this._geo.setDrawRange(0, 0); this._geo2.setDrawRange(0, 0); }
}
