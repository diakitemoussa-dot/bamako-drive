// Objets de rue de Bamako autour du joueur : grands panneaux publicitaires (au bord des grands axes, sur deux pieds, et sur
// certains toits avec un échafaudage), poteaux électriques avec leurs fils, zébus couchés sur les bas-côtés.
// Affiches : data/billboards.png (16) et bannières data/banners.png (8) (tools/make_billboards.py, marques et messages inventés), d'après les vidéos
// de Bamako : grands panneaux sur pieds, bannières sur les poteaux des grands axes, totems sur les trottoirs, panneaux sur les toits. Rien près des lieux célèbres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const hash = (x, z, k = 0) => { const s = Math.sin(x*12.9898 + z*78.233 + k*37.719)*43758.5453; return s - Math.floor(s); };
const lin = (c) => c.map(v => Math.pow(v, 2.2));
const COW_COLS = [[0.92, 0.88, 0.8], [0.8, 0.58, 0.36], [0.68, 0.38, 0.2], [0.75, 0.72, 0.68], [0.88, 0.75, 0.55]].map(lin);   // blanc crème, fauve, roux, gris, sable

// portiques au-dessus des grands axes (photos de Bamako) : poutre en treillis blanche, tronçon de 2 m (x de -1 à 1), haut 0,9 m, profondeur 0,7 m
function trussGeometry() {
  const parts = [], bar = (a, b, r) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B), g = new THREE.BoxGeometry(r, L, r);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize())); g.translate((A.x + B.x)/2, (A.y + B.y)/2, (A.z + B.z)/2); parts.push(g); };
  for (const z of [-0.35, 0.35]) { bar([-1, 0, z], [1, 0, z], 0.08); bar([-1, 0.9, z], [1, 0.9, z], 0.08); bar([-1, 0, z], [-1, 0.9, z], 0.05); bar([-1, 0, z], [1, 0.9, z], 0.04); }
  bar([-1, 0.9, -0.35], [-1, 0.9, 0.35], 0.05); bar([-1, 0, -0.35], [-1, 0, 0.35], 0.05); bar([-1, 0.9, -0.35], [1, 0.9, 0.35], 0.035);
  return mergeGeometries(parts);
}
// destinations des panneaux de direction (ordre de data/gantry_signs.png, tools/make_gantry_signs.py)
const G_CENTRE = 0, G_EAST = [1, 2], G_NORTH = [3, 7], G_WEST = [6, 3], G_SOUTH = [4, 5], CITY_CENTRE = [656, -586];

function cowGeometry() {   // zébu couché : corps, bosse, tête basse, cornes en lyre, pattes repliées (couleurs de sommet : blanc = couleur de la bête)
  const parts = [], add = (g, col) => { g = g.toNonIndexed(); const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); parts.push(g); };
  const ell = (rx, ry, rz, x, y, z, col) => { const g = new THREE.SphereGeometry(1, 10, 7); g.scale(rx, ry, rz); g.translate(x, y, z); add(g, col); };
  const W = [1, 1, 1], HORN = [0.85, 0.8, 0.7], DARK = [0.12, 0.1, 0.09];
  ell(0.92, 0.47, 0.42, 0, 0.47, 0, W);                    // corps
  ell(0.27, 0.3, 0.22, 0.48, 0.88, 0, W);                  // bosse du zébu
  ell(0.26, 0.23, 0.2, 0.98, 0.66, 0, W);                  // cou
  ell(0.13, 0.22, 0.07, 1.05, 0.42, 0, W);                 // fanon
  ell(0.33, 0.16, 0.15, 1.33, 0.66, 0, W);                 // tête allongée
  ell(0.12, 0.1, 0.12, 1.62, 0.6, 0, [0.85, 0.8, 0.74]);   // museau clair
  for (const s of [-1, 1]) {
    ell(0.12, 0.05, 0.08, 1.2, 0.74, s*0.19, W);           // oreilles
    const h = new THREE.ConeGeometry(0.055, 0.6, 6); h.translate(0, 0.3, 0); h.rotateX(-s*0.45); h.rotateZ(-0.25); h.translate(1.22, 0.78, s*0.09); add(h, HORN);   // cornes en lyre
    const fl = new THREE.BoxGeometry(0.55, 0.13, 0.13); fl.translate(0.72, 0.07, s*0.24); add(fl, W);   // pattes avant repliées
    const hl = new THREE.BoxGeometry(0.6, 0.15, 0.15); hl.translate(-0.35, 0.08, s*0.44); add(hl, W);   // pattes arrière
    const hoof = new THREE.BoxGeometry(0.1, 0.1, 0.13); hoof.translate(1.0, 0.06, s*0.24); add(hoof, DARK); }
  const tail = new THREE.CylinderGeometry(0.03, 0.03, 0.8, 4); tail.rotateZ(1.3); tail.translate(-1.0, 0.25, 0.3); add(tail, W);
  const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) { const n = parts.reduce((a, p) => a + p.attributes[k].array.length, 0), A = new Float32Array(n); let o = 0; for (const p of parts) { A.set(p.attributes[k].array, o); o += p.attributes[k].array.length; } g.setAttribute(k, new THREE.BufferAttribute(A, 3)); }
  return g;
}

export class StreetProps {
  constructor(scene, world, traffic, facades, prof, landmarks) {
    this.world = world; this.traffic = traffic; this.facades = facades; this.prof = prof; this.places = landmarks || [];
    this.R = prof.peds <= 150 ? 110 : prof.peds <= 340 ? 150 : 190; this.pos = [1e9, 1e9]; this.t = 0;
    this.adTex = new THREE.TextureLoader().load('data/billboards.png'); this.adTex.colorSpace = THREE.SRGBColorSpace; this.adTex.anisotropy = 4;
    this.gsTex = new THREE.TextureLoader().load('data/gantry_signs.png'); this.gsTex.colorSpace = THREE.SRGBColorSpace; this.gsTex.anisotropy = 4;   // panneaux de direction des portiques
    this.bnTex = new THREE.TextureLoader().load('data/banners.png'); this.bnTex.colorSpace = THREE.SRGBColorSpace; this.bnTex.anisotropy = 4;   // bannières verticales (poteaux, totems)
    this._build(scene);
  }
  rebind(scene, world, prof) { this.world = world; this.prof = prof; for (const m of Object.values(this.m)) m.removeFromParent(); this._build(scene); this.pos = [1e9, 1e9]; }
  _build(scene) {
    const sh = !!this.prof.shadows, cap = 600;
    const mk = (g, mat, n, cast) => { const o = new THREE.InstancedMesh(g, mat, n); o.frustumCulled = false; o.count = 0; o.castShadow = cast && sh; o.receiveShadow = sh; o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n*3), 3); scene.add(o); return o; };
    const plain = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    const adG = new THREE.PlaneGeometry(1, 1); adG.setAttribute('aAd', new THREE.InstancedBufferAttribute(new Float32Array(400*2), 2));
    const gsG = new THREE.PlaneGeometry(1, 1); gsG.setAttribute('aGs', new THREE.InstancedBufferAttribute(new Float32Array(120*2), 2));
    const gsM = new THREE.MeshLambertMaterial({ map: this.gsTex });
    gsM.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aGs;').replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = (uv + aGs)*vec2(0.5, 0.25);'); };
    gsM.customProgramCacheKey = () => 'gantrySign';
    const bnG = new THREE.PlaneGeometry(1, 1); bnG.translate(0, 0.5, 0); bnG.setAttribute('aBn', new THREE.InstancedBufferAttribute(new Float32Array(cap*2), 1));
    const bnM = new THREE.MeshLambertMaterial({ map: this.bnTex });
    bnM.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBn;').replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = vec2((uv.x + aBn)*0.125, uv.y);'); };
    bnM.customProgramCacheKey = () => 'bannerAd';
    const adM = new THREE.MeshLambertMaterial({ map: this.adTex });
    adM.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aAd;').replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = (uv + aAd)*vec2(0.5, 0.125);'); };
    adM.customProgramCacheKey = () => 'billboardAd';
    const pole = new THREE.CylinderGeometry(0.09, 0.15, 1, 6); pole.translate(0, 0.5, 0);
    this.m = { ad: mk(adG, adM, 400, false), adBack: mk(box, plain, 400, true), adLeg: mk(box, plain, 2400, true), bn: mk(bnG, bnM, cap*2, false), truss: mk(trussGeometry(), plain, 400, true), gPost: mk(box, plain, 80, true), gs: mk(gsG, gsM, 120, false), bnArm: mk(box, plain, cap*2, false), totem: mk(box, plain, cap, true), pole: mk(pole, plain, cap, true), arm: mk(box, plain, cap, false),
      cow: mk(cowGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), 60, true) };
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap*2*8*2*3), 3)); wg.setDrawRange(0, 0);
    this.wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1a1a })); this.wires.frustumCulled = false; scene.add(this.wires); this.m.wires = this.wires;
  }
  _famous(x, z) { if (this.facades && this.facades._famous(x, z)) return true; for (const p of this.places) if ((p.x - x)**2 + (p.z - z)**2 < 45*45) return true; return false; }

  update(dt, px, pz) {
    const T = this.traffic; if (!T || !T.rmask) return; this.t -= dt;
    if ((px - this.pos[0])**2 + (pz - this.pos[1])**2 > 20*20 && this.t <= 0) { this.t = 0.5; this.pos = [px, pz]; this._fill(px, pz); }
  }
  _fill(px, pz) {
    const T = this.traffic, W = this.world, g = T.g, M = this.m, R = this.R, R2 = R*R;
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    const c = { ad: 0, adBack: 0, adLeg: 0, pole: 0, arm: 0, cow: 0, bn: 0, bnArm: 0, totem: 0, truss: 0, gPost: 0, gs: 0 };
    const put = (k, x, y, z, ry, sx, sy, sz, col, rx = 0, rz = 0) => { const m = M[k]; if (c[k] >= m.instanceMatrix.count) return -1; e.set(rx, ry, rz, 'YXZ'); q.setFromEuler(e); V.set(x, y, z); S.set(sx, sy, sz); mat.compose(V, q, S); m.setMatrixAt(c[k], mat); m.setColorAt(c[k], C.setRGB(col[0], col[1], col[2])); return c[k]++; };
    const free = (x, z) => !W.solid(x, z) && !W.elevated(x, z) && !T.onAsphalt(x, z) && !this._famous(x, z);
    const ground = (x, z) => W.ground(x, z, null);
    // rues proches (une seule fois par route : on garde l'arête dont l'identifiant est le plus petit pour un même tracé)
    const cell = 24, r = Math.ceil(R/cell), ci = Math.floor(px/cell), cj = Math.floor(pz/cell), ids = new Set();
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) { const a = g.grid.get(i*100000 + j); if (a) for (const id of a) ids.add(id); }
    const wire = this.wires.geometry.attributes.position.array; let nw = 0; const seg = (a, b, h0, sag) => { for (let k = 0; k < 4; k++) { if (nw + 6 > wire.length) return; const t0 = k/4, t1 = (k + 1)/4;
      for (const t of [t0, t1]) { wire[nw++] = a[0] + (b[0] - a[0])*t; wire[nw++] = a[1] + (b[1] - a[1])*t + h0 - sag*4*t*(1 - t); wire[nw++] = a[2] + (b[2] - a[2])*t; } } };
    const seen = new Set();
    for (const id of ids) { const ed = g.edges[id]; if (ed.level === 1 || ed.bridge || ed.len < 30) continue;
      const key = ed.road !== undefined ? ed.road : id; if (seen.has(key)) continue; seen.add(key);
      const Pc = T.edgePiece(id), side = T._pedSide(Pc, (Pc.a + Pc.b)/2) || 1;
      // poteaux électriques tous les 32 m, côté trottoir, reliés par deux fils
      let prev = null;
      for (let s = Pc.a + 6 + hash(id, 1)*10; s < Pc.b - 4; s += 32) { const qd = Pc.at(s); if ((qd.x - px)**2 + (qd.z - pz)**2 > R2) { prev = null; continue; }
        const o = T._curbOff(qd, side); const off = o !== null ? o + side*0.7 : side*6, x = qd.x + Math.sin(qd.ang)*off, z = qd.z - Math.cos(qd.ang)*off;
        if (!free(x, z)) { prev = null; continue; } const gy = ground(x, z); if (gy === null) { prev = null; continue; }
        put('pole', x, gy, z, 0, 1, 9, 1, [0.5, 0.48, 0.44]); put('arm', x, gy + 8.4, z, qd.ang, 0.12, 0.12, 1.6, [0.3, 0.28, 0.26]);
        const top = [x, gy, z]; if (prev) { seg(prev, top, 8.45, 0.6); seg([prev[0] + Math.cos(prev[3])*0.6, prev[1], prev[2] + Math.sin(prev[3])*0.6], [x + Math.cos(qd.ang)*0.6, gy, z + Math.sin(qd.ang)*0.6], 8.45, 0.7); }
        prev = [x, gy, z, qd.ang + Math.PI/2]; }
      // grands panneaux publicitaires au bord des grands axes
      const rk = ed.rank || 0; if (rk >= 2) for (let k = 0, s = Pc.a + 30; s < Pc.b - 20; s += rk >= 3 ? 110 : 160, k++) { if (hash(id, k, 2) > (rk >= 3 ? 0.6 : 0.35)) continue; const qd = Pc.at(s); if ((qd.x - px)**2 + (qd.z - pz)**2 > R2) continue;
        const o = T._curbOff(qd, side); const off = (o !== null ? o : side*7) + side*3.2, x = qd.x + Math.sin(qd.ang)*off, z = qd.z - Math.cos(qd.ang)*off;
        if (!free(x, z) || !free(x + Math.cos(qd.ang)*3, z + Math.sin(qd.ang)*3) || !free(x - Math.cos(qd.ang)*3, z - Math.sin(qd.ang)*3)) continue; const gy = ground(x, z); if (gy === null) continue;
        const face = Math.atan2(-Math.cos(qd.ang), -Math.sin(qd.ang)) + side*0.35;   // face aux conducteurs qui arrivent, un peu tourné vers la route
        this._billboard(put, x, gy + 4.6, z, face, 6, 3, (hash(id, k, 3)*16) | 0, 4.6, gy); }
      // portiques au-dessus de la chaussée (grands axes) : publicitaires ou de direction, comme sur les photos de Bamako
      if (rk >= 3) for (let k = 0, s = Pc.a + 50 + hash(id, 70)*60; s < Pc.b - 30; s += 260, k++) { const h0 = hash(id, k, 71); if (h0 > 0.5) continue; const qd = Pc.at(s); if ((qd.x - px)**2 + (qd.z - pz)**2 > R2) continue;
        if (h0 >= 0.25) continue; this._gantry(put, qd, 'ad', id*7 + k); }   // maj 2712b : plus de portiques de direction inventés (vrais panneaux Dir_* du modèle, data/panneaux.glb) ; portiques publicitaires gardés
      // petits panneaux (3 x 1,5 m) dans les rues ordinaires
      if (rk < 2) for (let k = 0, s = Pc.a + 20; s < Pc.b - 15; s += 150, k++) { if (hash(id, k, 60) > 0.25) continue; const qd = Pc.at(s); if ((qd.x - px)**2 + (qd.z - pz)**2 > R2) continue;
        const o = T._curbOff(qd, side); const off = (o !== null ? o : side*5) + side*1.6, x = qd.x + Math.sin(qd.ang)*off, z = qd.z - Math.cos(qd.ang)*off;
        if (!free(x, z) || !free(x + Math.cos(qd.ang)*1.6, z + Math.sin(qd.ang)*1.6) || !free(x - Math.cos(qd.ang)*1.6, z - Math.sin(qd.ang)*1.6)) continue; const gy = ground(x, z); if (gy === null) continue;
        this._billboard(put, x, gy + 2.3, z, Math.atan2(-Math.cos(qd.ang), -Math.sin(qd.ang)) + side*0.35, 3, 1.5, (hash(id, k, 61)*16) | 0, 2.3, gy); }
      // totems sur le trottoir (panneau vertical sur socle, deux faces)
      if (rk >= 2) for (let k = 0, s = Pc.a + 60; s < Pc.b - 20; s += 140, k++) { if (hash(id, k, 40) > 0.35) continue; const qd = Pc.at(s); if ((qd.x - px)**2 + (qd.z - pz)**2 > R2) continue;
        const o = T._curbOff(qd, side); const off = (o !== null ? o : side*6) + side*1.3, x = qd.x + Math.sin(qd.ang)*off, z = qd.z - Math.cos(qd.ang)*off;
        if (!free(x, z)) continue; const gy = ground(x, z); if (gy === null) continue; const ry2 = Math.atan2(Math.sin(qd.ang), -Math.cos(qd.ang)) + Math.PI/2, kk = (hash(x, z, 41)*8) | 0;
        put('totem', x, gy, z, ry2, 1.35, 0.5, 0.32, [0.25, 0.25, 0.27]); put('totem', x, gy + 0.5, z, ry2, 1.3, 3.3, 0.18, [0.85, 0.85, 0.83]);
        for (const sg of [-1, 1]) { const bi = put('bn', x + Math.sin(ry2)*sg*0.1, gy + 0.62, z + Math.cos(ry2)*sg*0.1, ry2 + (sg < 0 ? Math.PI : 0), 1.15, 3.05, 1, [1, 1, 1]); if (bi >= 0) M.bn.geometry.attributes.aBn.setX(bi, kk); } }
      // zébus couchés sur le bas-côté (petits groupes)
      for (let k = 0, s = Pc.a + 25; s < Pc.b - 10; s += 230, k++) { if (hash(id, k, 4) > 0.35) continue; const qd = Pc.at(s); if ((qd.x - px)**2 + (qd.z - pz)**2 > R2) continue;
        const o = T._curbOff(qd, side), n = 1 + ((hash(id, k, 5)*3) | 0);
        for (let i = 0; i < n; i++) { const off = (o !== null ? o : side*6) + side*(1.6 + i*0.7 + hash(id, k*7 + i, 6)*1.2), along = (i - n/2)*2.6;
          const x = qd.x + Math.sin(qd.ang)*off + Math.cos(qd.ang)*along, z = qd.z - Math.cos(qd.ang)*off + Math.sin(qd.ang)*along; if (!free(x, z) || !free(x + Math.cos(qd.ang)*1.2, z + Math.sin(qd.ang)*1.2)) continue;
          const gy = ground(x, z); if (gy === null) continue; const col = COW_COLS[(hash(x, z, 7)*COW_COLS.length) | 0], sc = 0.9 + hash(x, z, 8)*0.2;
          put('cow', x, gy, z, -(qd.ang + (hash(x, z, 9) - 0.5)*2.4), sc, sc, sc, col); } } }
    // bannières sur les lampadaires du terre-plein central (comme sur les avenues de Bamako) : une de chaque côté du mât, tournées vers les
    // conducteurs, deux faces dos à dos (texte lisible dans les deux sens). Mâts = obstacles fins des tuiles (rayon ~0,26 m, ~11 m de haut)
    if (window.__bannersOn) for (const t of W.tiles.values()) { if (!t.cols) continue;   // (remplacé par les affiches des lampadaires solaires : js/solar_lamps.js)
      for (let k = 0; k < t.nc; k++) { const r = t.cols[k*5 + 2], hh = t.cols[k*5 + 4] - t.cols[k*5 + 3]; if (r < 0.18 || r > 0.34 || hh < 8 || hh > 14) continue;
        const x = t.cols[k*5] + t.ox, z = t.cols[k*5 + 1] + t.oz; if ((x - px)**2 + (z - pz)**2 > R2 || hash(x, z, 80) > 0.6 || this._famous(x, z)) continue;
        // direction en travers de la chaussée : celle où l'on trouve du goudron des deux côtés au plus près (terre-plein)
        let best = null; for (let i = 0; i < 8; i++) { const an = i*Math.PI/8, dx = Math.cos(an), dz = Math.sin(an); let a2 = 0, b2 = 0;
          for (let d = 0.75; d < 14; d += 0.75) { if (!a2 && T.onAsphalt(x + dx*d, z + dz*d)) a2 = d; if (!b2 && T.onAsphalt(x - dx*d, z - dz*d)) b2 = d; if (a2 && b2) break; }
          if (a2 && b2 && (!best || a2 + b2 < best[2])) best = [dx, dz, a2 + b2]; }
        if (!best) continue; const [cx, cz] = best, y0 = t.cols[k*5 + 3], kk = (hash(x, z, 81)*8) | 0;
        for (const sg of [-1, 1]) { const bx = x + cx*sg*0.5, bz = z + cz*sg*0.5, ban = sg < 0 ? kk : (kk + 3) % 8;
          for (const f of [0, Math.PI]) { const ry = Math.atan2(cz, -cx) + f, bi = put('bn', bx + Math.sin(ry)*0.01, y0 + 3.6, bz + Math.cos(ry)*0.01, ry, 0.8, 2.1, 1, [1, 1, 1]); if (bi >= 0) M.bn.geometry.attributes.aBn.setX(bi, ban); }
          put('bnArm', bx, y0 + 5.68, bz, Math.atan2(cx, cz), 0.04, 0.04, 1.0, [0.3, 0.3, 0.32]); } } }
    // panneaux sur les toits (échafaudage), quelques-uns
    for (const t of W.tiles.values()) { const F = t._fac; if (!F) continue; for (const rf of F.roofs) { if ((rf[0] - px)**2 + (rf[1] - pz)**2 > R2 || rf[3] < 40 || hash(rf[0], rf[1], 20) > 0.1) continue;
      this._billboard(put, rf[0], rf[2] + 3.2, rf[1], hash(rf[0], rf[1], 21)*6.28, 7, 3.5, (hash(rf[0], rf[1], 22)*16) | 0, 3.2, rf[2]); } }
    for (const k in c) { const m = M[k]; m.count = c[k]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } M.ad.geometry.attributes.aAd.needsUpdate = true; M.bn.geometry.attributes.aBn.needsUpdate = true; M.gs.geometry.attributes.aGs.needsUpdate = true;
    this.wires.geometry.setDrawRange(0, nw/3); this.wires.geometry.attributes.position.needsUpdate = true; this.count = { ...c, wires: nw/6 };
  }
  /** portique au-dessus de toute la chaussée en (qd) : deux poteaux hors du goudron, poutre en treillis à 6,5 m, panneaux sur les deux faces
   *  (une face par sens de circulation) : grandes affiches ('ad') ou panneaux de direction ('dir') selon le sens */
  _gantry(put, qd, kind, seed) {
    const T = this.traffic, W = this.world, nx = Math.sin(qd.ang), nz = -Math.cos(qd.ang), tx = Math.cos(qd.ang), tz = Math.sin(qd.ang);
    const a = T._asphaltExit(qd.x, qd.z, nx, nz), b = T._asphaltExit(qd.x, qd.z, -nx, -nz); if (!(a > 2 && a < 22 && b > 2 && b < 22)) return;
    const ra = a + 0.9, rb = b + 0.9, L = ra + rb, cOff = (ra - rb)/2, cx = qd.x + nx*cOff, cz = qd.z + nz*cOff;
    const pA = [qd.x + nx*ra, qd.z + nz*ra], pB = [qd.x - nx*rb, qd.z - nz*rb]; if (W.solid(pA[0], pA[1]) || W.solid(pB[0], pB[1]) || this._famous(cx, cz)) return;
    const gy = W.ground(qd.x, qd.z, null); if (gy === null) return; const yb = gy + 6.4, ryT = Math.atan2(-nz, nx);   // poutre : axe x le long de n
    const WHITE = [0.86, 0.87, 0.88], POST = kind === 'ad' ? [0.2, 0.45, 0.75] : [0.75, 0.76, 0.78];
    for (const p of [pA, pB]) { const g2 = W.ground(p[0], p[1], null) ?? gy; put('gPost', p[0], g2, p[1], ryT, 0.4, yb + 0.95 - g2, 0.4, POST); }
    const n = Math.max(1, Math.ceil(L/2)), sx = L/(2*n);
    for (let i = 0; i < n; i++) { const o = -L/2 + (i + 0.5)*2*sx; put('truss', cx + nx*o, yb, cz + nz*o, ryT, sx, 1, 1, WHITE); }
    // les deux faces : sens +t (conducteurs qui roulent vers +t voient la face tournée vers -t) et sens -t
    for (const sg of [1, -1]) { const dtx = tx*sg, dtz = tz*sg, ry = Math.atan2(-dtx, -dtz), fx = -dtx*0.42, fz = -dtz*0.42;
      if (kind === 'ad') { const pw = Math.min(L*0.44, 8.5), k = (hash(seed, sg, 72)*16) | 0;
        for (const side of [-1, 1]) { const o = side*L/4, x = cx + nx*o + fx, z = cz + nz*o + fz, kk = side < 0 ? k : (k + 5) % 16;
          const ai = put('ad', x, yb + 0.45, z, ry, pw, 2.4, 1, [1, 1, 1]); if (ai >= 0) this.m.ad.geometry.attributes.aAd.setXY(ai, kk % 2, 7 - (kk >> 1));
          put('adBack', x + dtx*0.06, yb - 0.85, z + dtz*0.06, ry, pw + 0.2, 2.6, 0.08, [0.9, 0.9, 0.9]); } }
      else { const ang = Math.atan2(-dtz, dtx), deg = ang*180/Math.PI, dir = deg > -45 && deg <= 45 ? G_EAST : deg > 45 && deg <= 135 ? G_NORTH : deg > -135 && deg <= -45 ? G_SOUTH : G_WEST;
        const vcx = CITY_CENTRE[0] - cx, vcz = CITY_CENTRE[1] - cz, vl = Math.hypot(vcx, vcz), toCentre = vl > 150 && (vcx*dtx + vcz*dtz)/vl > 0.6;
        const ks = toCentre ? [G_CENTRE, dir[0]] : dir, sw = Math.min(L*0.42, 4.6), sh = sw*0.375;
        ks.forEach((kk, i) => { const o = (i === 0 ? -1 : 1)*L/4*(sg > 0 ? 1 : -1), x = cx + nx*o + fx, z = cz + nz*o + fz;
          const gi = put('gs', x, yb - sh/2 + 0.75, z, ry, sw, sh, 1, [1, 1, 1]); if (gi >= 0) this.m.gs.geometry.attributes.aGs.setXY(gi, kk % 2, 3 - (kk >> 1));
          put('adBack', x + dtx*0.05, yb - sh + 0.72, z + dtz*0.05, ry, sw + 0.1, sh + 0.08, 0.06, [0.55, 0.56, 0.58]); }); } }
  }
  /** affiche (6 x 3 m) : face imprimée, dos gris, cadre ; pieds métalliques jusqu'au sol */
  _billboard(put, x, y, z, ry, w, h, k, legH, gy) {
    const nx = Math.sin(ry), nz = Math.cos(ry), tx = Math.cos(ry), tz = -Math.sin(ry), STEEL = [0.32, 0.33, 0.35];
    const ai = put('ad', x + nx*0.09, y + h/2, z + nz*0.09, ry, w, h, 1, [1, 1, 1]); if (ai >= 0) this.m.ad.geometry.attributes.aAd.setXY(ai, k % 2, 7 - (k >> 1));
    put('adBack', x, y - 0.1, z, ry, w + 0.25, h + 0.25, 0.15, [0.45, 0.45, 0.47]);
    for (const s of [-1, 1]) { const lx = x + tx*s*w*0.3, lz = z + tz*s*w*0.3; put('adLeg', lx - nx*0.12, gy, lz - nz*0.12, ry, 0.22, legH + h*0.5, 0.22, STEEL);
      put('adLeg', lx - nx*0.12, y - 0.15, lz - nz*0.12, ry, 0.12, 0.12, 0.12, STEEL); }
  }
}
