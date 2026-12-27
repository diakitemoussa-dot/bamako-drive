// Stations-service de Bamako (modèles low-poly) : placement, couleurs, noms et niveaux de fidélité lus dans data/stations_modeles.json
// (généré par tools/placer_stations.mjs à partir de data/stations_service.json, données OpenStreetMap ODbL ; table des livrées modifiable à la main).
//   niveau 1 = marque reconnue (Shell, Oryx) : couleurs et nom de la marque en TEXTE (aucun logo) ; niveau 2 = marque connue mais enseigne actuelle incertaine : modèle neutre + texte OSM ;
//   niveau 3 = non reconnue : modèle neutre (nom propre OSM seulement s'il existe). Rien n'est inventé : forme générique, dimensions et orientation d'après les données ou supposées (voir le JSON).
// Construction à la charge de la dalle qui contient la station (une géométrie fusionnée par station : béton / solide / éclairé / textes), libérée avec elle.
// Les bâtiments génériques des dalles qui occupent la station sont retirés du maillage chargé (triangles de classe 1 des boîtes `retirer_batiments`, sans rien écrire dans data/tiles/).
// Collision : boutique = cases de world.solid (2 m) + masque kerbs.o (0,5 m) ; poteaux, îlots, pompes, totem = cercles (world.stationCols lus par World.forColliders).
import * as THREE from 'three';
import { shared } from './world.js';

const RAD = Math.PI / 180, hexc = new Map();
const lin = (h) => { let c = hexc.get(h); if (!c) { const k = new THREE.Color(h); c = [k.r, k.g, k.b]; hexc.set(h, c); } return c; };

/** constructeur de géométrie fusionnée (sommets non indexés, normales plates, couleur par sommet) dans le repère local (u, v) de la station */
class GB {
  constructor(F) { this.F = F; this.p = []; this.n = []; this.c = []; this.uv = []; }
  W(u, v) { const F = this.F; return [F.cx + u*F.ux + v*F.vx, F.cz + u*F.uz + v*F.vz]; }
  _tri(a, b, c, col, cen, uvs) {   // a, b, c : [x, y, z] ; cen : centre de l'objet (pour orienter la normale vers l'extérieur)
    let nx = (b[1] - a[1])*(c[2] - a[2]) - (b[2] - a[2])*(c[1] - a[1]), ny = (b[2] - a[2])*(c[0] - a[0]) - (b[0] - a[0])*(c[2] - a[2]), nz = (b[0] - a[0])*(c[1] - a[1]) - (b[1] - a[1])*(c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return; nx /= l; ny /= l; nz /= l;
    const mx = (a[0] + b[0] + c[0])/3 - cen[0], my = (a[1] + b[1] + c[1])/3 - cen[1], mz = (a[2] + b[2] + c[2])/3 - cen[2];
    if (nx*mx + ny*my + nz*mz < 0) { const t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; if (uvs) { const q = uvs[1]; uvs[1] = uvs[2]; uvs[2] = q; } }
    for (const [k, q] of [a, b, c].entries()) { this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); if (uvs) this.uv.push(uvs[k][0], uvs[k][1]); }
  }
  /** pavé : centre (u, v), emprise L (le long de u') x W, tourné de rot degrés, de y0 à y1 ; bottom = dessous visible */
  box(u, v, y0, y1, L, W, rot, hex, bottom = false) {
    const r = rot*RAD, cu = Math.cos(r), su = Math.sin(r), col = lin(hex), co = [], cen = this.W(u, v);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const lu = u + a*L/2*cu - b*W/2*su, lv = v + a*L/2*su + b*W/2*cu; co.push(this.W(lu, lv)); }
    const C = [cen[0], (y0 + y1)/2, cen[1]], B = co.map(p => [p[0], y0, p[1]]), T = co.map(p => [p[0], y1, p[1]]);
    this._tri(T[0], T[1], T[2], col, C); this._tri(T[0], T[2], T[3], col, C);
    if (bottom) { this._tri(B[0], B[1], B[2], col, C); this._tri(B[0], B[2], B[3], col, C); }
    for (let i = 0; i < 4; i++) { const j = (i + 1)%4; this._tri(B[i], B[j], T[j], col, C); this._tri(B[i], T[j], T[i], col, C); }
  }
  /** quadrilatère vertical texturé, face tournée vers la normale locale (nu, nv), centre (u, v, y), largeur w, hauteur h ; r = [u0, v0, u1, v1] dans la texture */
  sign(u, v, y, w, h, nu, nv, r) {
    const nw = this.W(nu, nv), o = this.W(0, 0), nx = nw[0] - o[0], nz = nw[1] - o[1], rx = nz, rz = -nx, c = this.W(u, v), col = [1, 1, 1], hw = w/2, hh = h/2;
    const P = (s, t) => [c[0] + rx*hw*s, y + hh*t, c[1] + rz*hw*s];
    const C = [c[0] - nx, y, c[1] - nz];   // « centre » derrière le plan : la normale pointe vers l'avant
    this._tri(P(-1, -1), P(1, -1), P(1, 1), col, C, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]]]); this._tri(P(-1, -1), P(1, 1), P(-1, 1), col, C, [[r[0], r[1]], [r[2], r[3]], [r[0], r[3]]]);
  }
  geo(withUv) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.computeBoundingSphere(); return g;
  }
  get tris() { return this.p.length/9; }
}

/** texte : plus grande taille de police qui tient dans la boîte (une ou deux lignes) */
function fitText(g, txt, x, y, w, h, color, lines2) {
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  let L = [txt]; if (lines2 && g.measureText) { const words = txt.split(/\s+/); if (words.length > 1) { let best = null; for (let i = 1; i < words.length; i++) { const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '); const m = Math.max(a.length, b.length); if (!best || m < best[0]) best = [m, [a, b]]; } if (txt.length > 9) L = best[1]; } }
  let size = h/L.length*0.8; const font = (s) => `bold ${s}px Arial, Helvetica, sans-serif`;
  for (let it = 0; it < 40; it++) { g.font = font(size); let mw = 0; for (const l of L) mw = Math.max(mw, g.measureText(l).width); if (mw <= w*0.94 && size*L.length*1.12 <= h) break; size *= 0.93; }
  g.font = font(size); L.forEach((l, i) => g.fillText(l, x + w/2, y + h/2 + (i - (L.length - 1)/2)*size*1.1));
}

export class Stations {
  constructor(world, scene, prof) {
    this.world = world; this.scene = scene; this.prof = prof || {}; this.group = new THREE.Group(); this.group.name = 'stations'; scene.add(this.group);
    this.list = []; this.built = new Map(); this.livrees = {}; this.tex = new Map(); this.cols = []; this._t = 0; this.stats = { built: 0, tris: 0, ms: 0, draws: 0, cut: 0 };
    this.lit = { value: 0.1 }; this.sh = !!this.prof.shadows; this.vis = (this.prof.fogFar || 600)*1.15;
    const mk = (extra) => { const m = new THREE.MeshLambertMaterial({ vertexColors: true }); if (extra) extra(m); return m; };
    this.mSolid = mk(); this.mSlab = mk(m => { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; });
    this.mLit = mk(m => { m.onBeforeCompile = (s) => { s.uniforms.uLit = this.lit; s.fragmentShader = 'uniform float uLit;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * uLit;'); }; m.customProgramCacheKey = () => 'stationLit'; });
    world.stationCols = this.cols;
    world.onTileLoaded = ((prev) => (k) => { if (prev) prev(k); try { this.onTile(k); } catch (e) { console.warn('stations : dalle', k, e); } })(world.onTileLoaded);
    this.ready = fetch('data/stations_modeles.json?v=1').then(r => r.ok ? r.json() : null).catch(() => null).then(async d => { if (!d || !d.stations) return; while (!this.world.man) await new Promise(r => setTimeout(r, 60)); this._init(d); });   // la carte (manifest) peut arriver après ce fichier : on l'attend, sinon tileKey() plante et aucune station n'apparaît   // absent : le jeu reste identique
  }
  _init(d) {
    this.livrees = d.livrees || {}; const man = this.world.man;
    for (const [id, st] of Object.entries(d.stations)) { if (!st.modelise || !st.placement) continue; st.id = id; st.home = this.world.tileKey(st.placement.cx, st.placement.cz); this.list.push(st); }
    this.boxes = []; for (const st of this.list) for (const b of st.retirer_batiments || []) this.boxes.push({ b, done: false }); this.data = d; for (const k of [...this.world.tiles.keys()]) this.onTile(k);
  }
  livree(st) { const L = this.livrees[st.livree] || this.livrees.neutre; return L || { auvent: {}, totem: {}, boutique: {}, pompes: {}, sol: '#B9B6AE', ilot: '#C9C6BE' }; }
  /** une dalle vient d'être (re)chargée : retrait des bâtiments, construction des stations de cette dalle, cases solides */
  onTile(k) {
    const w = this.world, t = w.tiles.get(k); if (!t || !this.list.length) return; const T = w.man.tile;
    for (const st of this.list) {
      for (const b of st.retirer_batiments || []) if (b[2] >= t.ox - 1 && b[0] <= t.ox + T + 1 && b[3] >= t.oz - 1 && b[1] <= t.oz + T + 1) this._cut(t, b);
      if (st.home === k && !this.built.has(st.id)) this.build(st);
      if (this.built.has(st.id)) this._stamp(t, st);
    }
  }
  /** retire du maillage de la dalle les triangles de bâtiment (classe 1) dont le centre est dans la boîte [x0, z0, x1, z1] et libère leurs cases solides */
  _cut(t, b) {
    t._stc = t._stc || new Set(); const key = b.join(','); if (t._stc.has(key)) return; t._stc.add(key); const m = t.main; if (!m) return;
    const g = m.geometry, A = g.attributes, P = A.position.array, C = A.color.array, N = A.aN ? A.aN.array : null, n = P.length/9, x0 = b[0] - 0.3 - t.ox, z0 = b[1] - 0.3 - t.oz, x1 = b[2] + 0.3 - t.ox, z1 = b[3] + 0.3 - t.oz, keep = new Uint8Array(n); let kept = 0;
    for (let i = 0; i < n; i++) { const o = i*9, cx = (P[o] + P[o + 3] + P[o + 6])/3, cz = (P[o + 2] + P[o + 5] + P[o + 8])/3; const k0 = C[i*12 + 3], bat = k0 === C[i*12 + 7] && k0 === C[i*12 + 11] && (k0 === 1 || (k0 === 0 && cx >= x0 && cx <= x1 && cz >= z0 && cz <= z1 && (P[o + 1] + P[o + 4] + P[o + 7])/3 - (this.world.ground(cx + t.ox, cz + t.oz) ?? 0) > 1.0)); if (bat && cx >= x0 && cx <= x1 && cz >= z0 && cz <= z1) continue; keep[i] = 1; kept++; }
    if (kept < n) {
      const nP = new Float32Array(kept*9), nC = new Uint8Array(kept*12), nN = N ? new N.constructor(kept*9) : null; let j = 0;
      for (let i = 0; i < n; i++) if (keep[i]) { nP.set(P.subarray(i*9, i*9 + 9), j*9); nC.set(C.subarray(i*12, i*12 + 12), j*12); if (N) nN.set(N.subarray(i*9, i*9 + 9), j*9); j++; }
      g.setAttribute('position', new THREE.BufferAttribute(nP, 3)); g.setAttribute('color', new THREE.BufferAttribute(nC, 4, true)); if (N) { const na = new THREE.BufferAttribute(nN, 3, true); g.setAttribute('aN', na); g.setAttribute('normal', na); } g.computeBoundingSphere(); this.stats.cut += n - kept;
    }
    if (t.solid) for (let j = 0; j < 125; j++) for (let i = 0; i < 125; i++) { const cx = t.ox + i*2 + 1, cz = t.oz + j*2 + 1; if (cx >= b[0] - 0.3 && cx <= b[2] + 0.3 && cz >= b[1] - 0.3 && cz <= b[3] + 0.3) t.solid[j*16 + (i >> 3)] &= ~(128 >> (i & 7)); }
  }
  _shopRect(st) { const P = st.placement, s = P.boutique; if (!s) return null; const a = P.axe_deg*RAD, f = P.front_deg*RAD, ux = Math.cos(a), uz = Math.sin(a), vx = Math.cos(f), vz = Math.sin(f); return { cx: P.cx + s.u*ux + s.v*vx, cz: P.cz + s.u*uz + s.v*vz, ux, uz, vx, vz, hl: s.L/2, hw: s.W/2 }; }
  _inShop(R, x, z, m) { const dx = x - R.cx, dz = z - R.cz; return Math.abs(dx*R.ux + dz*R.uz) <= R.hl + m && Math.abs(dx*R.vx + dz*R.vz) <= R.hw + m; }
  /** cases solides de la boutique dans la dalle t (grille 2 m de world.solid) */
  _stamp(t, st) {
    const R = this._shopRect(st); if (!R || !t.solid) return; const e = Math.hypot(R.hl, R.hw) + 1;
    if (R.cx + e < t.ox || R.cx - e > t.ox + this.world.man.tile || R.cz + e < t.oz || R.cz - e > t.oz + this.world.man.tile) return;
    const i0 = Math.max(0, Math.floor((R.cx - e - t.ox)/2)), i1 = Math.min(124, Math.floor((R.cx + e - t.ox)/2)), j0 = Math.max(0, Math.floor((R.cz - e - t.oz)/2)), j1 = Math.min(124, Math.floor((R.cz + e - t.oz)/2));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this._inShop(R, t.ox + i*2 + 1, t.oz + j*2 + 1, 0.5)) t.solid[j*16 + (i >> 3)] |= 128 >> (i & 7);
  }
  /** masque 0,5 m des gros objets (js/kerbs.js : kerbs.o) : voitures et piéton bloqués par les murs de la boutique, au pas près */
  _stampBig(st) {
    const kb = this.world.kerbs, m = kb && kb.o, R = this._shopRect(st); if (!m || !R || st._big) return; this._applyClears(); const idx = []; const e = Math.hypot(R.hl, R.hw) + 1;
    for (let x = R.cx - e; x <= R.cx + e; x += 0.25) for (let z = R.cz - e; z <= R.cz + e; z += 0.25) { if (!this._inShop(R, x, z, 0.1)) continue; const ix = Math.floor((x - m.x0)*2), iz = Math.floor((z - m.z0)*2); if (ix < 0 || iz < 0 || ix >= m.w || iz >= m.h) continue; const k = iz*m.w + ix; if (!((m.bits[k >> 3] >> (7 - (k & 7))) & 1)) { m.bits[k >> 3] |= 1 << (7 - (k & 7)); idx.push(k); } }
    st._big = idx;
  }
  /** libère, une seule fois par boîte, les cases du masque 0,5 m (kerbs.o) des murs / poteaux des bâtiments et auvents génériques retirés (sinon : murs invisibles) ; à faire AVANT _stampBig */
  _applyClears() {
    const m = this.world.kerbs && this.world.kerbs.o; if (!m || !this.boxes) return;
    for (const B of this.boxes) { if (B.done) continue; B.done = true; const b = B.b;
      for (let x = b[0] - 0.3; x <= b[2] + 0.3; x += 0.25) for (let z = b[1] - 0.3; z <= b[3] + 0.3; z += 0.25) { const ix = Math.floor((x - m.x0)*2), iz = Math.floor((z - m.z0)*2); if (ix < 0 || iz < 0 || ix >= m.w || iz >= m.h) continue; const k = iz*m.w + ix; m.bits[k >> 3] &= ~(1 << (7 - (k & 7))); } }
  }
  _unstampBig(st) { const m = this.world.kerbs && this.world.kerbs.o; if (m && st._big) for (const k of st._big) m.bits[k >> 3] &= ~(1 << (7 - (k & 7))); st._big = null; }

  /** texture des noms : bandeau d'auvent (haut, 1024 x 128, fond transparent) et panneau de totem (bas, 512 x 512, fond plein) */
  _sign(txt, Lv) {
    const key = txt + '|' + JSON.stringify([Lv.auvent && Lv.auvent.texte, Lv.totem && Lv.totem.fond, Lv.totem && Lv.totem.texte]); let e = this.tex.get(key);
    if (!e) { const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 640; const g = cv.getContext('2d');
      fitText(g, txt, 0, 0, 1024, 128, (Lv.auvent && Lv.auvent.texte) || '#34322F', false);
      g.fillStyle = (Lv.totem && Lv.totem.fond) || '#E4E1D8'; g.fillRect(0, 128, 512, 512); fitText(g, txt, 16, 152, 480, 464, (Lv.totem && Lv.totem.texte) || '#34322F', true);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; e = { tx, n: 0 }; this.tex.set(key, e); }
    e.n++; return { key, tx: e.tx };
  }

  build(st) {
    const t0 = performance.now(), w = this.world, P = st.placement, Lv = this.livree(st), A = Lv.auvent || {}, TT = Lv.totem || {}, BQ = Lv.boutique || {}, PM = Lv.pompes || {};
    const a = P.axe_deg*RAD, f = P.front_deg*RAD, F = { cx: P.cx, cz: P.cz, ux: Math.cos(a), uz: Math.sin(a), vx: Math.cos(f), vz: Math.sin(f) };
    const y0 = (() => { const g = w.ground(P.cx, P.cz); return g === null ? (P.y_sol_moyen || 0) : g; })();
    const gnd = (x, z) => { const g = w.ground(x, z); return g === null || Math.abs(g - y0) > 3 ? y0 : g; };
    const S = new GB(F), Li = new GB(F), Sl = new GB(F), Sg = new GB(F), cols = [];
    const gW = (u, v) => { const p = S.W(u, v); return gnd(p[0], p[1]); };
    const rectG = (u, v, L, W) => { let lo = 1e9, hi = -1e9; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const g = gW(u + (i/4 - 0.5)*L, v + (j/4 - 0.5)*W); lo = Math.min(lo, g); hi = Math.max(hi, g); } return [lo, hi]; };
    // --- dalle béton posée sur le sol (maillage de cases 2 m, chaque sommet à la hauteur de world.ground + 3 cm)
    const D = P.dalle, nu = Math.max(1, Math.round((D.u1 - D.u0)/2)), nv = Math.max(1, Math.round((D.v1 - D.v0)/2)), col = lin(Lv.sol || '#B9B6AE');
    const vtx = (i, j) => { const u = D.u0 + (D.u1 - D.u0)*i/nu, v = D.v0 + (D.v1 - D.v0)*j/nv, p = S.W(u, v); return [p[0], gnd(p[0], p[1]) + 0.04, p[1]]; };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const q = [vtx(i, j), vtx(i + 1, j), vtx(i + 1, j + 1), vtx(i, j + 1)]; for (const tri of [[0, 1, 2], [0, 2, 3]]) { let [a, b, c] = tri.map(k => q[k]); if ((b[2] - a[2])*(c[0] - a[0]) - (b[0] - a[0])*(c[2] - a[2]) < 0) [b, c] = [c, b]; for (const p of [a, b, c]) { Sl.p.push(...p); Sl.n.push(0, 1, 0); Sl.c.push(col[0], col[1], col[2]); } } }
    // --- auvents
    const main = P.auvents[0]; let gmax = -1e9; for (const c of P.auvents) gmax = Math.max(gmax, rectG(c.u, c.v, c.L, c.W)[1]); const H = gmax + 4.9, islands = [];
    P.auvents.forEach((c, ci) => {
      S.box(c.u, c.v, H + 0.1, H + 0.38, c.L + 0.2, c.W + 0.2, c.rot, A.fascia || '#C9C6BE');           // dessus du toit
      Li.box(c.u, c.v, H, H + 0.1, c.L, c.W, c.rot, A.dessous || '#EFECE4', true);                          // dessous éclairé la nuit
      for (const dv of [1, -1]) { const cr = Math.cos(c.rot*RAD), sr = Math.sin(c.rot*RAD), ov = dv*(c.W/2 + 0.04), uu = c.u - ov*sr, vv = c.v + ov*cr;
        S.box(uu, vv, H - 0.05, H + 1.0, c.L + 0.34, 0.2, c.rot, A.fascia || '#C9C6BE'); S.box(uu, vv, H - 0.05, H + 0.22, c.L + 0.36, 0.23, c.rot, A.bande || '#9B978D'); }
      for (const dsgn of [1, -1]) { const cr = Math.cos(c.rot*RAD), sr = Math.sin(c.rot*RAD), uu = c.u + dsgn*(c.L/2 + 0.04)*cr, vv = c.v + dsgn*(c.L/2 + 0.04)*sr;
        S.box(uu, vv, H - 0.05, H + 1.0, 0.2, c.W + 0.34, c.rot, A.fascia || '#C9C6BE'); S.box(uu, vv, H - 0.05, H + 0.22, 0.23, c.W + 0.37, c.rot, A.bande || '#9B978D'); }
      // îlots, pompes, poteaux
      const nI = c.W >= 8 ? 2 : c.W >= 4.6 ? 1 : 0, Lis = Math.max(3, Math.min(6.5, c.L - 3)), cr = Math.cos(c.rot*RAD), sr = Math.sin(c.rot*RAD), at = (du, dv) => [c.u + du*cr - dv*sr, c.v + du*sr + dv*cr];
      const vs = nI === 2 ? [-c.W*0.22, c.W*0.22] : nI === 1 ? [0] : [];
      for (const dv of vs) { const [iu, iv] = at(0, dv), [lo, hi] = rectG(iu, iv, Lis, 1.1); S.box(iu, iv, lo - 0.05, lo + 0.2, Lis, 1.1, c.rot, Lv.ilot || '#C9C6BE'); const top = lo + 0.2; islands.push([iu, iv]);
        for (const sgn of [-1, 1]) { const [pu, pv] = at(sgn*Lis*0.22, dv), g = gW(pu, pv) + 0.2; S.box(pu, pv, g, g + 1.5, 0.78, 0.5, c.rot, PM.corps || '#D8D5CD'); S.box(pu, pv, g + 1.5, g + 1.78, 0.84, 0.56, c.rot, PM.accent || '#6F6B63');
          for (const q of [-1, 1]) { const [su, sv] = at(sgn*Lis*0.22, dv + q*0.27); S.box(su, sv, g + 0.95, g + 1.3, 0.38, 0.04, c.rot, PM.ecran || '#2B2A28'); }
          const wp = S.W(pu, pv); cols.push([wp[0], wp[1], 0.55, g - 0.3, g + 1.8]); }
        for (let k = -Math.floor(Lis/2.2); k <= Math.floor(Lis/2.2); k++) { const [ku, kv] = at(k*1.1, dv), wp = S.W(ku, kv), g = gW(ku, kv); cols.push([wp[0], wp[1], 0.55, g - 0.3, g + 1.3]); } }
      const np = Math.max(2, Math.ceil(c.L/11) + 1), pv = vs.length ? vs : [0];
      for (const dv of nI === 2 ? vs : [0]) for (let i = 0; i < np; i++) { const du = -c.L/2 + Math.min(2.2, c.L*0.15) + i*(c.L - 2*Math.min(2.2, c.L*0.15))/(np - 1), [pu, pvv] = at(du, dv), g = gW(pu, pvv), wp = S.W(pu, pvv);
        S.box(pu, pvv, g, H, 0.46, 0.46, c.rot, A.poteaux || '#A9A59C'); S.box(pu, pvv, g, g + 0.3, 0.62, 0.62, c.rot, Lv.ilot || '#C9C6BE'); cols.push([wp[0], wp[1], 0.33, g - 0.3, H]); }
    });
    // --- boutique
    const sh = P.boutique;
    if (sh) { const [lo, hi] = rectG(sh.u, sh.v, sh.L, sh.W), top = hi + 3.3;
      S.box(sh.u, sh.v, lo - 0.15, top, sh.L, sh.W, 0, BQ.murs || '#E8DCC4'); S.box(sh.u, sh.v, top - 0.05, top + 0.28, sh.L + 0.4, sh.W + 0.4, 0, BQ.toit || '#B8B2A6');
      S.box(sh.u, sh.v, hi + 2.45, top - 0.1, sh.L + 0.06, sh.W + 0.06, 0, BQ.bandeau || '#C9C6BE'); S.box(sh.u, sh.v, hi + 2.33, hi + 2.47, sh.L + 0.08, sh.W + 0.08, 0, BQ.liseret || '#9B978D');
      Li.box(sh.u, sh.v + sh.W/2 + 0.03, hi + 0.85, hi + 2.2, sh.L*0.72, 0.06, 0, BQ.vitre || '#7F8F94'); S.box(sh.u, sh.v + sh.W/2 + 0.65, hi + 2.55, hi + 2.68, sh.L*0.8, 1.3, 0, BQ.bandeau || '#C9C6BE'); }
    // --- totem (pylône + panneau)
    const to = P.totem, tg = gW(to.u, to.v), tp = S.W(to.u, to.v); S.box(to.u, to.v, tg, tg + 4.6, 0.4, 0.4, 0, TT.mat || '#8F8B82'); cols.push([tp[0], tp[1], 0.45, tg - 0.3, tg + 4.6]);
    Li.box(to.u, to.v, tg + 4.6, tg + 6.3, 1.7, 0.34, 0, TT.fond || '#E4E1D8', true); S.box(to.u, to.v, tg + 6.3, tg + 6.42, 1.78, 0.4, 0, A.bande || TT.mat || '#8F8B82'); S.box(to.u, to.v, tg + 4.5, tg + 4.62, 1.78, 0.4, 0, A.bande || TT.mat || '#8F8B82');
    // --- noms (texte simple, aucun logo)
    let sg = null; const txt = st.nom_affiche; if (txt) { sg = this._sign(txt, Lv); const ww = Math.min(main.L*0.62, 6.4);
      for (const q of [-1, 1]) Sg.sign(main.u, main.v + q*(main.W/2 + 0.16), H + 0.5, ww, ww/8, 0, q, [0, 0.8, 1, 1]);
      for (const q of [-1, 1]) Sg.sign(to.u, to.v + q*0.18, tg + 5.45, 1.5, 1.5, 0, q, [0, 0, 0.5, 0.8]); }
    // --- maillages
    const mk = (b, mat, cast, uv) => { if (!b.tris) return null; const m = new THREE.Mesh(b.geo(uv), mat); m.castShadow = cast && this.sh; m.receiveShadow = this.sh; m.matrixAutoUpdate = false; m.frustumCulled = true; return m; };
    const meshes = [mk(Sl, this.mSlab, false), mk(S, this.mSolid, true), mk(Li, this.mLit, true)]; if (sg) { const m = mk(Sg, new THREE.MeshBasicMaterial({ map: sg.tx, transparent: true, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false, true); m._own = true; meshes.push(m); }
    const grp = new THREE.Group(); grp.name = 'station_' + st.id; for (const m of meshes) if (m) grp.add(m); this.group.add(grp);
    const rec = { grp, sg, cols, tris: S.tris + Li.tris + Sl.tris + Sg.tris, draws: meshes.filter(Boolean).length, wx: P.cx, wz: P.cz }; this.built.set(st.id, rec);
    this._rebuildCols(); for (const t of this.world.tiles.values()) this._stamp(t, st); this._stampBig(st);
    this.stats.built++; this.stats.tris += rec.tris; this.stats.draws += rec.draws; rec.ms = performance.now() - t0; this.stats.ms += rec.ms; this.stats.last = { id: st.id, ms: rec.ms, tris: rec.tris };
  }
  _rebuildCols() { this.cols.length = 0; for (const r of this.built.values()) for (const c of r.cols) this.cols.push(c); }
  dispose(id) {
    const r = this.built.get(id); if (!r) return; for (const m of r.grp.children) { m.geometry.dispose(); if (m._own) m.material.dispose(); } this.group.remove(r.grp); this.built.delete(id);
    if (r.sg) { const e = this.tex.get(r.sg.key); if (e && --e.n <= 0) { e.tx.dispose(); this.tex.delete(r.sg.key); } }
    const st = this.list.find(s => s.id === id); if (st) this._unstampBig(st); this.stats.built--; this.stats.tris -= r.tris; this.stats.draws -= r.draws; this._rebuildCols();
  }
  /** appelé à chaque image par World.update : nuit (éclairage), libération avec la dalle, masquage au loin, masque des gros objets */
  update(px, pz) {
    this.lit.value = 0.08 + 0.92*Math.min(1, shared.uNight.value);
    const now = performance.now(); if (now - this._t < 600) return; this._t = now;
    for (const [id, r] of [...this.built]) { const st = this.list.find(s => s.id === id); if (!st || !this.world.tiles.has(st.home)) { this.dispose(id); continue; } r.grp.visible = Math.hypot(r.wx - px, r.wz - pz) < this.vis; if (!st._big) this._stampBig(st); }
    if (this.world.kerbs && this.world.kerbs.o) this._applyClears();
  }
  /** pour les tests (?debug) : { nom, niveau, ... } des stations construites */
  info() { return this.list.filter(s => this.built.has(s.id)).map(s => ({ id: s.id, niveau: s.niveau, nom: s.nom_affiche, livree: s.livree, x: s.placement.cx, z: s.placement.cz, tris: this.built.get(s.id).tris })); }
}
