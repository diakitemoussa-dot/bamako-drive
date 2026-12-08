// Façades de Bamako autour du joueur (idée reprise de Slop New York, building-details.js : détails ajoutés seulement près du joueur).
// Les murs des tuiles (triangles verticaux posés au sol, tournés vers une route) reçoivent des boutiques à la bamakoise :
// enseignes peintes à la main (data/facade_signs.png), portes en fer à motifs et rideaux métalliques, auvents en tôle ondulée
// sur poteaux ; sur les toits des réservoirs d'eau noirs et des paraboles ; certains immeubles reçoivent des pinacles
// soudano-sahéliens en haut de la façade. Rien n'est ajouté sur les lieux célèbres (monuments de landmarks.glb + liste LANDMARKS).
// Images : tools/make_facade_textures.py
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const hash = (x, z, k = 0) => { const s = Math.sin(x*12.9898 + z*78.233 + k*37.719)*43758.5453; return s - Math.floor(s); };
// d'après les vidéos de Bamako : portails et portes pliantes vert foncé (le plus courant), noirs, brun foncé, bleus, parfois rouges
const DOOR_COLS = [[0.18, 0.36, 0.23], [0.18, 0.36, 0.23], [0.1, 0.1, 0.11], [0.1, 0.1, 0.11], [0.3, 0.2, 0.14], [0.17, 0.31, 0.55], [0.55, 0.15, 0.12]];
// rideaux métalliques : tôle galvanisée grise (le plus courant), bleu passé, vert, rouge, turquoise
const SHUTTER_COLS = [[0.55, 0.55, 0.53], [0.55, 0.55, 0.53], [0.5, 0.49, 0.46], [0.25, 0.44, 0.66], [0.24, 0.48, 0.31], [0.69, 0.23, 0.18], [0.16, 0.62, 0.62]];
const TOLE_COLS = [[0.62, 0.4, 0.25], [0.7, 0.7, 0.68], [0.55, 0.32, 0.2], [0.2, 0.4, 0.55], [0.25, 0.45, 0.3], [0.75, 0.72, 0.66]];
const PARASOL = [[0.06, 0.06, 0.07], [0.35, 0.35, 0.37], [0.9, 0.45, 0.35], [0.95, 0.55, 0.2], [0.55, 0.3, 0.6], [0.2, 0.35, 0.7], [0.92, 0.9, 0.85], [0.6, 0.15, 0.15]].map(c => c.map(v => Math.pow(v, 2.2)));
const GOODS = [[0.85, 0.15, 0.1], [0.95, 0.55, 0.1], [0.35, 0.65, 0.15], [0.55, 0.35, 0.18], [0.95, 0.85, 0.35], [0.8, 0.8, 0.75]].map(c => c.map(v => Math.pow(v, 2.2)));
const PINNACLE_COLS = [[0.78, 0.55, 0.34], [0.68, 0.45, 0.28], [0.86, 0.68, 0.46]].map(c => c.map(v => Math.pow(v, 2.2)));   // terre, banco, ocre
// enduits des devantures : ocre, saumon, bleu ciel, vert, crème, jaune, rouge brique, lilas
const lin = (c) => c.map(v => Math.pow(v, 2.2));   // couleurs pensées en sRVB (comme à l'écran) -> linéaires pour le moteur
// enduits du rez-de-chaussée : mêmes teintes passées que les murs (ivoire, crème, sable, jaune pâle, saumon, bleu ciel, vert d'eau) + quelques boutiques vives
const PAINT = [[0.949, 0.929, 0.902], [0.937, 0.863, 0.761], [0.937, 0.863, 0.761], [0.847, 0.725, 0.541], [0.933, 0.851, 0.541], [0.949, 0.757, 0.639], [0.718, 0.843, 0.933], [0.78, 0.937, 0.847], [0.31, 0.7, 0.66], [0.94, 0.76, 0.28]].map(c => lin(c.map(v => v*0.9)));
// soubassement (0,3 à 0,6 m) : gris foncé / ciment, brun chocolat, ocre brun, terre cuite
const PLINTH = [[0.48, 0.48, 0.47], [0.6, 0.6, 0.6], [0.49, 0.42, 0.36], [0.65, 0.48, 0.31], [0.66, 0.33, 0.25]].map(lin);
const TRIM = [[0.92, 0.91, 0.88], [0.92, 0.91, 0.88], [0.8, 0.8, 0.78], [0.37, 0.66, 0.63], [0.45, 0.3, 0.2]].map(lin);   // bandeau du haut : blanc surtout
const RAIL = [[0.05, 0.05, 0.055], [0.05, 0.05, 0.055], [0.85, 0.85, 0.83], [0.25, 0.25, 0.27]].map(lin);              // garde-corps : noir, blanc, gris foncé
// garde-corps de balcon : barreaux verticaux tous les 12 cm entre deux lisses, largeur 1 (mise à l'échelle), hauteur 1 m
function railGeo() { const parts = []; const b = (w, h, d, x, y) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, 0); parts.push(g); };
  b(1, 0.04, 0.04, 0, 0.98); b(1, 0.03, 0.03, 0, 0.1); for (let i = 0; i <= 8; i++) b(0.018, 0.9, 0.018, -0.5 + i/8, 0.5); return mergeGeometries(parts); }

const mergeTwo = (a, b) => { a = a.toNonIndexed(); b = b.toNonIndexed(); const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal']) { const A = a.attributes[k].array, B = b.attributes[k].array, C = new Float32Array(A.length + B.length); C.set(A); C.set(B, A.length); g.setAttribute(k, new THREE.BufferAttribute(C, 3)); } return g; };

export class Facades {
  constructor(scene, world, traffic, prof, landmarks) {
    this.world = world; this.traffic = traffic; this.prof = prof; this.places = landmarks || []; this.R = prof.peds <= 150 ? 95 : prof.peds <= 340 ? 125 : 160;
    this.pos = [1e9, 1e9]; this.t = 0; this.boxes = null; this.waitT = 0;
    const load = (url) => { const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    this.signTex = load('data/facade_signs.png'); this.matTex = load('data/facade_tex.png'); this.matTex.wrapS = THREE.RepeatWrapping;
    this._build(scene);
  }
  rebind(scene, world, prof) { this.world = world; this.prof = prof; for (const m of Object.values(this.m)) { m.removeFromParent(); } this._build(scene); this.pos = [1e9, 1e9]; }
  _build(scene) {
    const sh = !!this.prof.shadows, cap = this.prof.peds <= 150 ? 500 : 1400;
    const mk = (g, mat, n, cast) => { const o = new THREE.InstancedMesh(g, mat, n); o.frustumCulled = false; o.count = 0; o.castShadow = cast && sh; o.receiveShadow = sh; o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n*3), 3); scene.add(o); return o; };
    // enseignes : un plan par instance, tuile de l'atlas 4 x 8 choisie par aSign
    const plane = new THREE.PlaneGeometry(1, 1); plane.translate(0, 0, 0);
    const signG = plane.clone(); signG.setAttribute('aSign', new THREE.InstancedBufferAttribute(new Float32Array(cap*2), 2));
    const signM = new THREE.MeshLambertMaterial({ map: this.signTex });
    signM.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSign;').replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = (uv*vec2(0.96, 0.94) + vec2(0.02, 0.03) + aSign)*vec2(0.25, 0.125);'); };
    signM.customProgramCacheKey = () => 'facadeSign';
    // matières teintées (tôle, rideau, portes) : atlas vertical 4 tuiles, aMat = (tuile, répétitions en largeur)
    const matMat = () => { const m = new THREE.MeshLambertMaterial({ map: this.matTex });
      m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aMat;').replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = vec2(uv.x*aMat.y, (clamp(uv.y, 0.004, 0.996) + 4.0 - aMat.x)*0.2);'); };
      m.customProgramCacheKey = () => 'facadeMat'; return m; };
    const doorG = plane.clone(); doorG.setAttribute('aMat', new THREE.InstancedBufferAttribute(new Float32Array(cap*2), 2));
    const awnG = new THREE.BoxGeometry(1, 0.03, 1); awnG.setAttribute('aMat', new THREE.InstancedBufferAttribute(new Float32Array(cap*2), 2));
    const plain = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    const tank = new THREE.CylinderGeometry(0.55, 0.6, 1.15, 12); tank.translate(0, 0.575, 0);
    const dish = new THREE.CylinderGeometry(0.42, 0.05, 0.14, 12); dish.rotateX(-1.0); dish.translate(0, 0.55, 0);
    const paraG = new THREE.ConeGeometry(1.25, 0.42, 10, 1, true); paraG.translate(0, 0.21, 0); paraG.setAttribute('normal', paraG.attributes.normal);
    const sackG = new THREE.SphereGeometry(0.32, 8, 6); sackG.scale(1, 1.25, 0.85); sackG.translate(0, 0.38, 0);
    const pin = new THREE.CylinderGeometry(0.07, 0.2, 0.75, 8); pin.translate(0, 0.375, 0);                 // pinacle arrondi au sommet d'un pilier
    const pinTop = new THREE.SphereGeometry(0.08, 8, 6); pinTop.translate(0, 0.76, 0); const pinG = mergeTwo(pin, pinTop);
    const merG = new THREE.ConeGeometry(0.42, 0.7, 4); merG.rotateY(Math.PI/4); merG.scale(1, 1, 0.45); merG.translate(0, 0.35, 0);   // merlon triangulaire (créneau des rangées de boutiques)
    this.m = { sign: mk(signG, signM, cap, false), door: mk(doorG, matMat(), cap, false), awn: mk(awnG, matMat(), cap, true), pole: mk(box, plain, cap*2, false),
      tank: mk(tank, plain, cap, true), stand: mk(box, plain, cap, false), dish: mk(dish, plain, cap, false), pin: mk(pinG, plain, cap*2, true), pil: mk(box, plain, cap*2, true), par: mk(box, plain, cap, true),
      band: mk(doorG.clone(), matMat(), cap, false),
      // étals de marché devant les boutiques : parasols (toile colorée ou bâche noire), tables en bois, marchandises, sacs, bidons jaunes ; climatiseurs
      merlon: mk(merG, plain, cap*2, true), rebar: mk(box, plain, cap*4, false), slab: mk(box, plain, cap, true), rail: mk(railGeo(), plain, cap, false),
      para: mk(paraG, plain, cap, true), table: mk(box, plain, cap, true), goods: mk(box, plain, cap, false), sack: mk(sackG, plain, cap*2, false), bidon: mk(box, plain, cap, false), ac: mk(box, plain, cap, false) };
    this.m.band.geometry.setAttribute('aMat', new THREE.InstancedBufferAttribute(new Float32Array(cap*2), 2));
    this.cap = cap;
  }

  /** boîtes des monuments (landmarks.glb) agrandies de 15 m : rien n'est ajouté dedans */
  _landmarkBoxes(scene) {
    if (this.boxes) return this.boxes; const root = scene && scene.getObjectByName('landmarks'); if (!root) return null;
    const out = []; root.updateMatrixWorld(true); root.traverse(o => { if (o.isMesh) { const b = new THREE.Box3().setFromObject(o); if (b.isEmpty()) return; out.push([b.min.x - 15, b.min.z - 15, b.max.x + 15, b.max.z + 15]); } });
    return (this.boxes = out);
  }
  _famous(x, z) {
    for (const p of this.places) if ((p.x - x)**2 + (p.z - z)**2 < 40*40) return true;
    if (this.boxes) for (const b of this.boxes) if (x > b[0] && x < b[2] && z > b[1] && z < b[3]) return true;
    return false;
  }

  /** murs sur rue et toits d'une tuile (une fois par tuile chargée) */
  _extract(t) {
    const W = this.world, T = this.traffic, out = { walls: [], roofs: [] }; const mesh = t.meshes[0]; if (!mesh) return out;
    const P = mesh.geometry.attributes.position.array, ox = t.ox, oz = t.oz, n = P.length/9;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const o = i*9; A.set(P[o] + ox, P[o + 1], P[o + 2] + oz); B.set(P[o + 3] + ox, P[o + 4], P[o + 5] + oz); C.set(P[o + 6] + ox, P[o + 7], P[o + 8] + oz);
      N.crossVectors(E1.subVectors(B, A), E2.subVectors(C, A)); const area = N.length()*0.5; if (area < 0.5) continue; N.normalize();
      if (N.y > 0.95) {                                                         // toit plat
        if (area < 12) continue; const cx = (A.x + B.x + C.x)/3, cz = (A.z + B.z + C.z)/3, cy = (A.y + B.y + C.y)/3, g = W.ground(cx, cz, null);
        if (g === null || cy - g < 3 || this._famous(cx, cz)) continue;
        const deck = W.ground(cx, cz, cy, 1.2); if (T.onAsphalt(cx, cz) || (W.hasDeck(cx, cz) && deck !== null && Math.abs(deck - cy) < 1.0)) continue;   // tablier de pont ou d'échangeur : pas un toit
        out.roofs.push([cx, cz, cy, area]); continue; }
      if (Math.abs(N.y) > 0.12) continue;                                        // mur vertical
      const v = [A, B, C].sort((p, q) => p.y - q.y); if (v[1].y - v[0].y > 0.08) continue;   // bas du mur = arête horizontale
      const h = v[2].y - v[0].y, len = Math.hypot(v[1].x - v[0].x, v[1].z - v[0].z); if (h < 2.6 || len < 2.2) continue;
      let nx = N.x, nz = N.z; const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
      const mx = (v[0].x + v[1].x)/2, mz = (v[0].z + v[1].z)/2;
      const outS = W.solid(mx + nx*1.2, mz + nz*1.2), inS = W.solid(mx - nx*1.2, mz - nz*1.2);
      if (outS && !inS) { nx = -nx; nz = -nz; } else if (outS) continue;        // normale tournée vers l'extérieur
      const g = W.ground(mx + nx*1.0, mz + nz*1.0, null); if (g === null || Math.abs(v[0].y - g) > 0.8) continue;   // posé au sol
      let sd = 0; for (let d = 1.5; d <= 15; d += 1.5) if (T.onAsphalt(mx + nx*d, mz + nz*d)) { sd = d; break; } if (!sd) continue;   // donne sur une route
      if (this._famous(mx, mz)) continue;
      // pont / échangeur : mur contre ou sous un tablier (culée, parapet, mur de soutènement) -> pas une façade de bâtiment
      { const ym = (v[0].y + v[2].y)/2, ty = h/2 + 1.5; let deck = false; for (const d of [-3, -1, 0, 1, 3, 6]) if (W.deckAt(mx + nx*d, mz + nz*d, ym, ty) !== null) { deck = true; break; } if (deck) continue; }
      out.walls.push({ x0: v[0].x, z0: v[0].z, x1: v[1].x, z1: v[1].z, nx, nz, y: v[0].y, h, len, sd });
    }
    return out;
  }

  update(dt, px, pz, scene) {
    this.t -= dt; const W = this.world, T = this.traffic; if (!T || !W) return;
    if (!T.rmask) return;                                                        // il faut le masque de la chaussée
    this.waitT += dt; if (!this._landmarkBoxes(scene) && this.waitT < 12) return;   // on attend les monuments (12 s au plus)
    // extraction : une tuile par image au plus
    for (const t of W.tiles.values()) { if (t._fac) continue; const cx = t.ox + 125, cz = t.oz + 125; if ((cx - px)**2 + (cz - pz)**2 > (this.R + 260)**2) continue; t._fac = this._extract(t); this.dirty = true; break; }
    const moved = (px - this.pos[0])**2 + (pz - this.pos[1])**2 > 20*20;
    if ((moved || this.dirty) && this.t <= 0) { this.t = 0.5; this.dirty = false; this.pos = [px, pz]; this._fill(px, pz); }
  }

  _fill(px, pz) {
    const M = this.m, R2 = this.R*this.R, T = this.traffic, W = this.world, cap = this.cap, mat = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    const c = { sign: 0, door: 0, awn: 0, pole: 0, tank: 0, stand: 0, dish: 0, pin: 0, pil: 0, par: 0, band: 0, para: 0, table: 0, goods: 0, sack: 0, bidon: 0, ac: 0, merlon: 0, rebar: 0, slab: 0, rail: 0 };
    const put = (k, x, y, z, ry, sx, sy, sz, col, rx = 0) => { const m = M[k]; if (c[k] >= m.instanceMatrix.count) return -1; e.set(rx, ry, 0, 'YXZ'); q.setFromEuler(e); V.set(x, y, z); S.set(sx, sy, sz); mat.compose(V, q, S); m.setMatrixAt(c[k], mat); m.setColorAt(c[k], C.setRGB(col[0], col[1], col[2])); return c[k]++; };
    const free = (x, z) => !W.solid(x, z) && !T.onAsphalt(x, z);
    for (const t of W.tiles.values()) { const F = t._fac; if (!F) continue;
      for (const w of F.walls) { const mx = (w.x0 + w.x1)/2, mz = (w.z0 + w.z1)/2; if ((mx - px)**2 + (mz - pz)**2 > R2) continue;
        const dx = (w.x1 - w.x0)/w.len, dz = (w.z1 - w.z0)/w.len, ry = Math.atan2(w.nx, w.nz);   // plan tourné face à la rue
        const units = Math.max(1, Math.floor(w.len/3.6)), uw = w.len/units;
        const mkt = T._hot ? T._hot(mx, mz) > 1.5 : false, fascia = mkt || hash(Math.round(w.x0), Math.round(w.z0), 50) < 0.45;   // marché : bandeau d'enseignes continu
        // rez-de-chaussée de boutique : bandeau d'enduit peint (cache les fenêtres dessinées du mur), soubassement plus foncé
        { const bh = Math.min(3.25, w.h - 0.15), pc = PAINT[(hash(Math.round(w.x0), Math.round(w.z0), 12)*PAINT.length) | 0];
          const bi = put('band', mx + w.nx*0.03, w.y + bh/2, mz + w.nz*0.03, ry, w.len, bh, 1, pc); if (bi >= 0) M.band.geometry.attributes.aMat.setXY(bi, 4, Math.max(1, Math.round(w.len/3)));
          // soubassement foncé au pied du mur (presque partout à Bamako)
          const ph = 0.3 + hash(w.x0, w.z0, 40)*0.3, plc = PLINTH[(hash(w.x0, w.z0, 41)*PLINTH.length) | 0];
          const pi = put('band', mx + w.nx*0.045, w.y + ph/2, mz + w.nz*0.045, ry, w.len, ph, 1, plc); if (pi >= 0) M.band.geometry.attributes.aMat.setXY(pi, 4, Math.max(1, Math.round(w.len/3))); }
        // acrotère : bandeau clair en haut du mur ; créneaux triangulaires sur les rangées de boutiques (surtout au marché)
        { const tc = TRIM[(hash(w.x0, w.z0, 42)*TRIM.length) | 0]; put('par', mx + w.nx*0.07, w.y + w.h - 0.18, mz + w.nz*0.07, ry, w.len + 0.12, 0.2, 0.16, tc);
          const market = T._hot ? T._hot(mx, mz) > 1.8 : false;
          if (w.h <= 8 && w.len >= 5 && hash(Math.round(w.x0), Math.round(w.z0), 43) < (market ? 0.35 : 0.1)) { const nM = Math.floor(w.len/0.95); const mc = lin([0.85, 0.72, 0.54]);
            for (let k = 0; k < nM; k++) { const f = (k + 0.5)/nM; put('merlon', w.x0 + (w.x1 - w.x0)*f + w.nx*0.05, w.y + w.h - 0.02, w.z0 + (w.z1 - w.z0)*f + w.nz*0.05, ry, 1, 1, 1, mc); } } }
        // balcons (dalle + garde-corps) devant les fenêtres dessinées par le shader : ~40 % des immeubles de 2 niveaux et plus
        if (w.h > 5.5 && hash(Math.round(w.x0), Math.round(w.z0), 44) < 0.4) {
          let tx = -w.nz, tz = w.nx; if (tx < 0 || (Math.abs(tx) < 1e-3 && tz < 0)) { tx = -tx; tz = -tz; }   // même repère que le shader des murs (fenêtres tous les 3,3 m)
          const s0 = w.x0*tx + w.z0*tz, s1 = w.x1*tx + w.z1*tz, sa = Math.min(s0, s1) + 1.2, sb = Math.max(s0, s1) - 1.2, rc = RAIL[(hash(w.x0, w.z0, 45)*RAIL.length) | 0];
          for (let k = Math.ceil(sa/3.3 - 0.5); (k + 0.5)*3.3 <= sb; k++) { const sc = (k + 0.5)*3.3, f = (sc - s0)/(s1 - s0); if (f < 0 || f > 1 || hash(w.x0 + k, w.z0, 46) > 0.6) continue;
            const bx = w.x0 + (w.x1 - w.x0)*f, bz = w.z0 + (w.z1 - w.z0)*f;
            for (let fl = 1; fl < 6; fl++) { const y = fl*3.1 + 0.62; if (y < w.y + 2.8 || y > w.y + w.h - 1.6) continue; if (hash(bx, bz, 47 + fl) > 0.75) continue;
              put('slab', bx + w.nx*0.4, y - 0.12, bz + w.nz*0.4, ry, 2.0, 0.12, 0.8, lin([0.8, 0.79, 0.75]));
              put('rail', bx + w.nx*0.78, y, bz + w.nz*0.78, ry, 2.0, 1, 1, rc); } } }
        for (let u = 0; u < units; u++) { const r0 = hash(w.x0 + u*7.1, w.z0, 1); if (r0 > 0.72) continue;
          const ux = w.x0 + dx*(u + 0.5)*uw, uz = w.z0 + dz*(u + 0.5)*uw, by = w.y;
          // porte : rideau métallique (boutique), porte en fer à motifs, ou grille
          const r1 = hash(ux, uz, 2), pOpen = mkt ? 0.4 : 0.2, open = r1 < pOpen, rr = open ? 0 : (r1 - pOpen)/(1 - pOpen), kind = open ? 1 : rr < 0.5 ? 1 : rr < 0.85 ? 2 : 3, dw = kind === 1 ? Math.min(uw*0.75, 2.6) : Math.min(uw*0.6, rr < 0.7 ? 1.3 : 2.0), dh = kind === 1 ? 2.45 : 2.2;
          const dcol = kind === 1 ? SHUTTER_COLS[(hash(ux, uz, 3)*SHUTTER_COLS.length) | 0] : DOOR_COLS[(hash(ux, uz, 3)*DOOR_COLS.length) | 0];
          if (open) {   // boutique ouverte : ouverture sombre, cartons et sacs empilés sur le pas de porte (vidéo du Grand Marché)
            const oi = put('door', ux + w.nx*0.05, by + dh/2, uz + w.nz*0.05, ry, dw, dh, 1, [0.05, 0.045, 0.04]); if (oi >= 0) M.door.geometry.attributes.aMat.setXY(oi, 4, 1);
            const nb = 2 + ((hash(ux, uz, 51)*4) | 0);
            for (let b = 0; b < nb; b++) { const f = (b + 0.5)/nb - 0.5, bx = ux + dx*f*dw*0.9 + w.nx*0.45, bz = uz + dz*f*dw*0.9 + w.nz*0.45, hgt = 0.35 + hash(bx, bz, 52)*0.6;
              put('goods', bx, by, bz, ry + (hash(bx, bz, 53) - 0.5)*0.3, 0.5, hgt, 0.45, lin(hash(bx, bz, 54) < 0.7 ? [0.72, 0.58, 0.4] : [0.9, 0.9, 0.86])); }
            if (hash(ux, uz, 55) < 0.6) put('sack', ux - dx*dw*0.55 + w.nx*0.4, by, uz - dz*dw*0.55 + w.nz*0.4, hash(ux, uz, 56)*6.28, 1, 1, 1, [0.88, 0.86, 0.8]); }
          else { const di = put('door', ux + w.nx*0.05, by + dh/2, uz + w.nz*0.05, ry, dw, dh, 1, dcol); if (di >= 0) M.door.geometry.attributes.aMat.setXY(di, kind, kind === 1 ? Math.max(1, Math.round(dw/1.2)) : 1); }
          // enseigne peinte au-dessus
          if (w.h >= 3.3 && fascia) { const sw = uw/2, shh = sw*0.5, sy = by + 2.5 + shh/2; if (sy + shh/2 < by + w.h - 0.1) for (const hf of [-0.25, 0.25]) {
              const sx = ux + dx*hf*uw, sz = uz + dz*hf*uw, si = put('sign', sx + w.nx*0.07, sy, sz + w.nz*0.07, ry, sw*0.995, shh, 1, [1, 1, 1]); if (si >= 0) { const k = (hash(sx, sz, 5)*32) | 0; M.sign.geometry.attributes.aSign.setXY(si, k % 4, 7 - (k >> 2)); } } }
          else if (w.h >= 3.3 && hash(ux, uz, 4) < 0.75) { const sw = Math.min(uw*0.9, 3.0), shh = sw*0.5, sy = by + 2.55 + shh/2; if (sy + shh/2 < by + w.h - 0.15) {
            const si = put('sign', ux + w.nx*0.07, sy, uz + w.nz*0.07, ry, sw, shh, 1, [1, 1, 1]); if (si >= 0) { const k = (hash(ux, uz, 5)*32) | 0; M.sign.geometry.attributes.aSign.setXY(si, k % 4, 7 - (k >> 2)); } } }
          // auvent en tôle ondulée sur deux poteaux (seulement s'il reste du trottoir devant)
          if (hash(ux, uz, 6) < (mkt ? 0.6 : 0.38) && w.sd >= 3) { const dep = 1.8, ox2 = ux + w.nx*(dep + 0.1), oz2 = uz + w.nz*(dep + 0.1); if (free(ox2, oz2) && free(ux + w.nx*1.0, uz + w.nz*1.0)) {
            const aw = uw*0.96, tcol = TOLE_COLS[(hash(ux, uz, 7)*TOLE_COLS.length) | 0], ycen = by + 2.62;
            const ai = put('awn', ux + w.nx*dep/2, ycen, uz + w.nz*dep/2, ry, aw, 1, dep, tcol, 0.16); if (ai >= 0) M.awn.geometry.attributes.aMat.setXY(ai, 0, aw/0.8);
            for (const sgn of [-1, 1]) put('pole', ux + w.nx*(dep - 0.08) + dx*sgn*(aw/2 - 0.1), by, uz + w.nz*(dep - 0.08) + dz*sgn*(aw/2 - 0.1), ry, 0.06, 2.5, 0.06, [0.25, 0.22, 0.2]); } }
          // étal de marché : un ou deux parasols au-dessus d'une table chargée, sacs et bidon jaune à côté (là où le trottoir est large)
          else if (w.sd >= 4.5 && hash(ux, uz, 13) < 0.3) { const nP = hash(ux, uz, 14) < 0.5 ? 1 : 2;
            for (let k = 0; k < nP; k++) { const al = nP === 2 ? (k - 0.5)*1.5 : 0, d = 2.2 + hash(ux, uz, 15 + k)*0.6, x = ux + w.nx*d + dx*al, z = uz + w.nz*d + dz*al;
              if (!free(x, z) || !free(x + w.nx*1.0, z + w.nz*1.0)) continue; const gy = W.ground(x, z, null); if (gy === null) continue;
              const pc = PARASOL[(hash(x, z, 16)*PARASOL.length) | 0], tilt = (hash(x, z, 17) - 0.5)*0.25;
              put('pole', x, gy, z, 0, 0.05, 2.3, 0.05, [0.3, 0.3, 0.3]); put('para', x, gy + 2.05, z, hash(x, z, 18)*6.28, 1, 1, 1, pc, tilt);
              put('table', x, gy, z, ry, 1.2, 0.75, 0.65, [0.45, 0.32, 0.2]); put('goods', x, gy + 0.75, z, ry, 1.05, 0.13, 0.5, GOODS[(hash(x, z, 19)*GOODS.length) | 0]);
              if (hash(x, z, 20) < 0.7) put('sack', x + dx*0.95 + w.nx*0.3, gy, z + dz*0.95 + w.nz*0.3, hash(x, z, 21)*6.28, 1, 1, 1, [0.88, 0.86, 0.8]);
              if (hash(x, z, 22) < 0.5) put('sack', x - dx*0.9 + w.nx*0.4, gy, z - dz*0.9 + w.nz*0.4, hash(x, z, 23)*6.28, 0.9, 0.9, 0.9, [0.72, 0.62, 0.45]);
              if (hash(x, z, 24) < 0.6) put('bidon', x - dx*0.8 - w.nx*0.3, gy, z - dz*0.8 - w.nz*0.3, ry + 0.4, 0.28, 0.42, 0.2, [0.95, 0.75, 0.05]); } } }
        // climatiseurs accrochés aux étages
        if (w.h > 5.5) { const nA = (hash(w.x0, w.z0, 25)*3) | 0; for (let k = 0; k < nA; k++) { const f = 0.15 + hash(w.x0, w.z0, 26 + k)*0.7, fl = 1 + ((hash(w.x0, w.z0, 30 + k)*Math.max(1, Math.floor((w.h - 3)/3))) | 0), y = w.y + fl*3 + 0.6; if (y > w.y + w.h - 1) continue;
          put('ac', w.x0 + (w.x1 - w.x0)*f + w.nx*0.18, y, w.z0 + (w.z1 - w.z0)*f + w.nz*0.18, ry, 0.85, 0.55, 0.32, [0.82, 0.82, 0.8]); } }
        // style soudano-sahélien sur certaines façades basses (1 à 3 niveaux) : piliers verticaux entre les boutiques, terminés par
        // un pinacle arrondi au-dessus du toit, et bandeau en haut du mur (couleur terre / banco)
        if (w.h <= 11 && w.len >= 6 && hash(Math.round(w.x0), Math.round(w.z0), 8) < 0.3) { const col = PINNACLE_COLS[(hash(w.x0, w.z0, 9)*3) | 0], dark = col.map(v => v*0.85);
          for (let u = 0; u <= units; u++) { const f = u/units, x = w.x0 + (w.x1 - w.x0)*f + w.nx*0.13, z = w.z0 + (w.z1 - w.z0)*f + w.nz*0.13;
            if ((x - w.x0)**2 + (z - w.z0)**2 < 0.2 && u > 0) continue;
            put('pil', x, w.y, z, ry, 0.42, w.h + 0.55, 0.26, col); put('pin', x, w.y + w.h + 0.55, z, ry, 1, 1, 1, col); }
          put('par', mx + w.nx*0.1, w.y + w.h - 0.05, mz + w.nz*0.1, ry, w.len, 0.6, 0.2, dark); } }
      // toits : réservoirs d'eau noirs sur pied, paraboles
      for (const r of F.roofs) { if ((r[0] - px)**2 + (r[1] - pz)**2 > R2) continue; const h1 = hash(r[0], r[1], 10);
        if (h1 < 0.4) { put('stand', r[0], r[2], r[1], 0, 1.0, 0.45, 1.0, [0.35, 0.33, 0.3]); put('tank', r[0], r[2] + 0.45, r[1], 0, 1, 1, 1, hash(r[0], r[1], 12) < 0.75 ? [0.06, 0.06, 0.07] : [0.1, 0.3, 0.65]); }
        else if (h1 < 0.7) put('dish', r[0], r[2], r[1], hash(r[0], r[1], 11)*6.28, 1, 1, 1, [0.88, 0.88, 0.86]);
        // fers à béton en attente d'un étage (poteaux d'angle d'une trame de ~3,5 m), rouillés
        if (hash(r[0], r[1], 13) < 0.45) { const a = hash(r[0], r[1], 14)*6.28, ca = Math.cos(a), sa = Math.sin(a), half = Math.min(1.75, Math.sqrt(r[3])*0.3);
          for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const cx = r[0] + (u*ca - v*sa)*half, cz = r[1] + (u*sa + v*ca)*half;
            for (const [ox, oz] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) put('rebar', cx + ox, r[2], cz + oz, 0, 0.022, 0.45 + hash(cx, cz, 15)*0.5, 0.022, [0.32, 0.18, 0.1]); } } }
    }
    for (const k in M) { const m = M[k]; m.count = c[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; for (const a of ['aSign', 'aMat']) if (m.geometry.attributes[a]) m.geometry.attributes[a].needsUpdate = true; }
    this.count = c;
  }
}
