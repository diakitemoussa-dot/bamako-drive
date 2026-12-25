// Vendeuses ambulantes : quand le sotrama du joueur ralentit pour s'arrêter, elles accourent, l'entourent et crient leur marchandise
// (« Namasa bé » = bananes, « Lenourou bé » = oranges, sinon le nom du produit + « bé »). Elles repartent quand il redémarre.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bubbleTexture } from './apprenti.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), rnd = (a, b) => a + Math.random()*(b - a), pick = (a) => a[(Math.random()*a.length) | 0];
function colored(g, c) { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n*3); for (let i = 0; i < n; i++) { a[i*3] = c[0]; a[i*3 + 1] = c[1]; a[i*3 + 2] = c[2]; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; }
function limb(a, b, r0, r1, c) { const d = b.clone().sub(a), L = d.length(), g = new THREE.CylinderGeometry(r1, r0, L, 7, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); g.translate((a.x + b.x)/2, (a.y + b.y)/2, (a.z + b.z)/2); return colored(g, c); }
function ball(p, r, c, sy = 1) { const g = new THREE.SphereGeometry(r, 8, 6); g.scale(1, sy, 1); g.translate(p.x, p.y, p.z); return colored(g, c); }
function box(p, s, c) { const g = new THREE.BoxGeometry(s[0], s[1], s[2]); g.translate(p.x, p.y, p.z); return colored(g, c); }

// produits : nom du cri (avant « bé ») et décor posé dans la bassine
const GOODS = {
  namasa: { w: 30, make() { const L = [], Y = [0.96, 0.8, 0.14]; for (let i = 0; i < 7; i++) { const a = i*0.9, c = Math.cos(a), s = Math.sin(a), r = i < 6 ? 0.13 : 0; L.push(limb(V(c*r, 2.0, s*r), V(c*(r + 0.1), 2.13, s*(r + 0.1)), 0.026, 0.024, Y), limb(V(c*(r + 0.1), 2.13, s*(r + 0.1)), V(c*(r + 0.13), 2.27, s*(r + 0.13)), 0.024, 0.014, Y), ball(V(c*(r + 0.13), 2.28, s*(r + 0.13)), 0.016, [0.25, 0.18, 0.05])); } return L; } },
  lenourou: { w: 30, make() { const L = [], O = [0.98, 0.56, 0.08]; for (let i = 0; i < 7; i++) L.push(ball(V(Math.cos(i*0.9)*0.17, 2.03, Math.sin(i*0.9)*0.17), 0.065, O)); for (let i = 0; i < 4; i++) L.push(ball(V(Math.cos(i*1.57)*0.08, 2.11, Math.sin(i*1.57)*0.08), 0.065, O)); L.push(ball(V(0, 2.19, 0), 0.065, O)); return L; } },
  mangoro: { w: 14, make() { const L = []; for (let i = 0; i < 6; i++) L.push(ball(V(Math.cos(i*1.05)*0.16, 2.04, Math.sin(i*1.05)*0.16), 0.08, i % 2 ? [0.9, 0.5, 0.14] : [0.5, 0.68, 0.18], 1.2)); for (let i = 0; i < 3; i++) L.push(ball(V(Math.cos(i*2.1)*0.07, 2.14, Math.sin(i*2.1)*0.07), 0.08, [0.85, 0.42, 0.12], 1.2)); return L; } },
  ji: { w: 14, make() { const L = []; for (let y = 0; y < 3; y++) for (let i = 0; i < 6; i++) L.push(box(V(Math.cos(i*1.05)*0.15, 2.0 + y*0.06, Math.sin(i*1.05)*0.15), [0.1, 0.05, 0.15], [0.72, 0.87, 1.0])); L.push(box(V(0, 2.04, 0), [0.14, 0.12, 0.1], [0.72, 0.87, 1.0])); return L; } },
  tiga: { w: 12, make() { const L = []; for (let i = 0; i < 9; i++) L.push(ball(V(Math.cos(i*0.7)*(0.06 + 0.12*(i % 3)/2), 2.02 + (i % 3)*0.03, Math.sin(i*0.7)*(0.06 + 0.12*(i % 3)/2)), 0.07, [0.72, 0.52, 0.3], 0.7)); return L; } },
};
const NAMES = Object.keys(GOODS), WRAP = [[0.8, 0.12, 0.15], [0.12, 0.45, 0.75], [0.95, 0.75, 0.1], [0.15, 0.6, 0.3], [0.55, 0.2, 0.65], [0.95, 0.4, 0.15]], TOP = [[0.95, 0.95, 0.9], [0.2, 0.2, 0.25], [0.9, 0.55, 0.65], [0.3, 0.55, 0.45]];
const cache = {};
function figure(goods, wi, ti) {
  const key = goods + wi + ti; if (cache[key]) return cache[key];
  const SKIN = [0.38, 0.23, 0.15], W = WRAP[wi], T = TOP[ti], L = [];
  L.push(limb(V(0, 0.95, 0), V(0, 1.42, 0), 0.15, 0.17, T), box(V(0, 1.4, 0), [0.2, 0.08, 0.4], T));
  L.push(limb(V(0, 1.43, 0), V(0, 1.5, 0), 0.05, 0.05, SKIN), ball(V(0.01, 1.6, 0), 0.105, SKIN, 1.1), ball(V(-0.01, 1.64, 0), 0.115, W, 0.85));   // tête + foulard
  L.push(new THREE.CylinderGeometry(0.17, 0.32, 0.64, 10)); L[L.length - 1].translate(0, 0.72, 0); L[L.length - 1] = colored(L[L.length - 1], W);   // pagne
  for (const sd of [-1, 1]) L.push(limb(V(0, 1.38, sd*0.18), V(0.04, 1.62, sd*0.26), 0.05, 0.042, T), limb(V(0.04, 1.62, sd*0.26), V(0, 1.9, sd*0.24), 0.042, 0.038, SKIN), ball(V(0, 1.92, sd*0.24), 0.045, SKIN));   // bras levés tenant la bassine
  const bw = new THREE.CylinderGeometry(0.34, 0.24, 0.12, 12, 1, true); bw.translate(0, 1.96, 0); L.push(colored(bw, [0.74, 0.76, 0.8]));
  const bb = new THREE.CylinderGeometry(0.24, 0.24, 0.02, 12); bb.translate(0, 1.91, 0); L.push(colored(bb, [0.6, 0.62, 0.66])); L.push(ball(V(0, 1.78, 0), 0.1, [0.85, 0.8, 0.7], 0.4));   // fond + coussinet
  L.push(...GOODS[goods].make());
  const body = mergeGeometries(L);
  const leg = mergeGeometries([limb(V(0, 0, 0), V(0, -0.4, 0), 0.062, 0.05, SKIN), box(V(0.07, -0.44, 0), [0.2, 0.06, 0.09], [0.12, 0.1, 0.1])]);
  return (cache[key] = { body, leg });
}
let _mat = null;
const mat = () => _mat || (_mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
function pickGoods() { let t = 0; for (const k of NAMES) t += GOODS[k].w; let r = Math.random()*t; for (const k of NAMES) { r -= GOODS[k].w; if (r <= 0) return k; } return NAMES[0]; }
const cry = (k) => k[0].toUpperCase() + k.slice(1) + ' bé !';

const SLOTS = [[-0.3, 2.05, 0, -1], [1.35, 2.05, 0, -1], [-1.9, 2.05, 0, -1], [0.1, -2.05, 0, 1], [3.0, 0.5, -1, 0], [-3.4, -0.4, 1, 0]];   // x, z (repère du véhicule), sens du regard (fx, fz)

// boîte de collision du sotrama (repère du véhicule), marge du rayon d'une vendeuse comprise
const BX0 = -2.95, BX1 = 2.6, BZ = 1.2;
const segHitsBox = (ax, az, bx, bz) => { let t0 = 0, t1 = 1; for (const [a, d, lo, hi] of [[ax, bx - ax, BX0, BX1], [az, bz - az, -BZ, BZ]]) { if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) return false; } else { let u = (lo - a)/d, v = (hi - a)/d; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 > t1) return false; } } return true; };

export class Hawkers {
  constructor(scene, world) { this.scene = scene; this.world = world; this.list = []; this.active = false; this.slowT = 0; this.fastT = 0; this.cool = 0; }
  _spawn(i, pl, F, R) {
    for (let t = 0; t < 30; t++) {   // surtout le long de la rue (les rues étroites n'ont pas de place sur les côtés)
      const a = (Math.random() < 0.5 ? -1 : 1)*rnd(7, 20), l = t < 12 ? rnd(-6, 6) : rnd(-3, 3), x = pl.x + F[0]*a + R[0]*l, z = pl.z + F[1]*a + R[1]*l;
      if (this.world.solid && this.world.solid(x, z)) continue; const y = this.world.ground(x, z, pl.y); if (y === null || y === undefined || Math.abs(y - pl.y) > 1.5) continue;
      const goods = pickGoods(), fg = figure(goods, (Math.random()*WRAP.length) | 0, (Math.random()*TOP.length) | 0), g = new THREE.Group(), body = new THREE.Mesh(fg.body, mat()); body.castShadow = true; g.add(body);
      const legs = [-1, 1].map(sd2 => { const m = new THREE.Mesh(fg.leg, mat()); m.position.set(0, 0.47, sd2*0.09); g.add(m); return m; });
      const sm = new THREE.SpriteMaterial({ map: bubbleTexture(cry(goods)), transparent: true, alphaTest: 0.5, depthWrite: true, fog: false }), sp = new THREE.Sprite(sm); sp.renderOrder = 20;   // bulle opaque (on ne voit plus à travers)
       sp.center.set(0.2, 0); sp.position.set(0.1, 2.4, 0.3); sp.visible = false; g.add(sp);
      g.position.set(x, y, z); this.scene.add(g);
      return { g, legs, sm, sp, x, z, y, ox: x, oz: z, yaw: 0, slot: i, state: 'in', ph: Math.random()*6, spd: rnd(1.5, 2.1), nextAt: rnd(0.4, 2.2), showT: -1, t: 0 };
    } return null;
  }
  _remove(h) { this.scene.remove(h.g); h.sm.dispose(); }
  update(dt, pl) {
    if (!(dt > 0) || !pl) return; dt = Math.min(dt, 0.1); this.cool -= dt;
    const sot = pl.kind === 'sotrama', v = Math.abs(pl.speed);
    if (sot && v < 2.2) { this.slowT += dt; this.fastT = 0; } else if (v > 4 || !sot) { this.fastT += dt; this.slowT = 0; }
    const F = [Math.cos(pl.yaw), Math.sin(pl.yaw)], R = [-Math.sin(pl.yaw), Math.cos(pl.yaw)];
    if (!this.active && sot && this.slowT > 0.6 && this.cool <= 0) {
      this.active = true; const n = Math.round((4 + ((Math.random()*2) | 0))*(this.crowdK === undefined ? 1 : this.crowdK)); for (let i = 0; i < n; i++) { const h = this._spawn(i, pl, F, R); if (h) this.list.push(h); }
    } else if (this.active && this.fastT > 0.5) { this.active = false; this.cool = 6; for (const h of this.list) { h.state = 'out'; h.t = 0; h.spd = rnd(1.8, 2.4); } }
    for (let k = this.list.length - 1; k >= 0; k--) {
      const h = this.list[k]; h.t += dt; let tx, tz, fx, fz;
      if (h.state === 'out') { tx = h.ox; tz = h.oz; if (h.t > 9 || Math.hypot(tx - h.x, tz - h.z) < 0.6) { this._remove(h); this.list.splice(k, 1); continue; } }
      else { const S = SLOTS[h.slot % SLOTS.length]; tx = pl.x + F[0]*S[0] + R[0]*S[1]; tz = pl.z + F[1]*S[0] + R[1]*S[1]; fx = F[0]*S[2]*0 + R[0]*S[3]*0; const sx = S[2], sz = S[3]; fx = F[0]*sx + R[0]*sz; fz = F[1]*sx + R[1]*sz; }
      // contournement du sotrama : si la ligne droite traverse la caisse, on passe par le coin avant ou arrière
      { const ax = h.x - pl.x, az = h.z - pl.z, bx = tx - pl.x, bz = tz - pl.z, lx = ax*F[0] + az*F[1], lz = ax*R[0] + az*R[1], tlx = bx*F[0] + bz*F[1], tlz = bx*R[0] + bz*R[1];
        if (segHitsBox(lx, lz, tlx, tlz)) { const ex = Math.abs(lx - BX1) + Math.abs(BX1 - tlx) < Math.abs(lx - BX0) + Math.abs(BX0 - tlx) ? BX1 + 0.35 : BX0 - 0.35, ez = (Math.abs(lx - ex) < 0.6 && lz*tlz < 0 ? tlz : lz) >= 0 ? BZ + 0.45 : -(BZ + 0.45); tx = pl.x + F[0]*ex + R[0]*ez; tz = pl.z + F[1]*ex + R[1]*ez; fx = undefined; } }
      const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz), walking = d > 0.18;
      if (walking) { const sp = h.spd*(d > 6 ? 1.35 : 1), st = Math.min(d, sp*dt); h.x += dx/d*st; h.z += dz/d*st; const want = Math.atan2(dz, dx); let da = want - h.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); h.yaw += da*Math.min(1, dt*8); h.ph += st*5.5; }
      else if (fx !== undefined) { const want = Math.atan2(fz, fx); let da = want - h.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); h.yaw += da*Math.min(1, dt*6); if (h.state === 'in') h.state = 'wait'; }
      { const ax = h.x - pl.x, az = h.z - pl.z; let lx = ax*F[0] + az*F[1], lz = ax*R[0] + az*R[1];   // collider : jamais à l'intérieur de la caisse (poussée vers la face la plus proche)
        if (lx > BX0 && lx < BX1 && Math.abs(lz) < BZ) { const dl = [lx - BX0, BX1 - lx, BZ - lz, BZ + lz], m = Math.min(...dl), i = dl.indexOf(m); if (i === 0) lx = BX0; else if (i === 1) lx = BX1; else if (i === 2) lz = BZ; else lz = -BZ; h.x = pl.x + F[0]*lx + R[0]*lz; h.z = pl.z + F[1]*lx + R[1]*lz; } }
      const gy = this.world.ground(h.x, h.z, h.y); if (gy !== null && gy !== undefined) h.y += (gy - h.y)*Math.min(1, dt*12);
      const sw = walking ? Math.sin(h.ph)*0.7 : 0; h.legs[0].rotation.z = sw; h.legs[1].rotation.z = -sw;
      h.g.position.set(h.x, h.y + (walking ? Math.abs(Math.sin(h.ph))*0.03 : 0), h.z); h.g.rotation.y = -h.yaw;
      // cris : seulement une fois arrivée près du sotrama ; chacune à son tour
      const talk = h.showT >= 0 ? h.t - h.showT : -1;
      if (h.state === 'wait' && talk < 0 && h.t > h.nextAt) h.showT = h.t;
      if (talk >= 0) { const D = 2.0, kk = Math.min(1, talk/0.18), pop = kk < 1 ? 1 + Math.sin(kk*Math.PI)*0.18 : 1, fade = talk > D - 0.3 ? Math.max(0, (D - talk)/0.3) : 1;
        h.sp.visible = true; h.sp.scale.set(1.5*kk*pop*fade, 0.675*kk*pop*fade, 1); if (talk > D) { h.sp.visible = false; h.showT = -1; h.nextAt = h.t + rnd(2.2, 4.5); } }
      if (h.state === 'out' && h.sp.visible) { h.sp.visible = false; h.showT = -1; }
    }
  }
}
