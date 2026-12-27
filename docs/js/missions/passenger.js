// Personnage à pied (client) : même corps (Slop New York) et mêmes tenues texturées que les piétons de la ville (js/pedestrians.js),
// animation de marche et de « taxi ! » (bras levé), + portière du taxi.
import * as THREE from 'three';
import { pedLook, pedAccessoryGeometries, writePose, writeColors, skinnedMaterial, accMaterial, loadPedTextures, POSE_W, buildPersonGeometry } from '../pedestrians.js';

let BODY = null, BODY_LO = null, ACC = null;   // BODY_LO : corps simplifié (~950 triangles au lieu de ~3 400) pour les passagers assis au-delà des trois premiers
const G0 = { leg: [0, 0], knee: [0, 0], fwd: [0, 0], out: [0, 0], elbow: [0, 0] }, Q0 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI/2), V0 = new THREE.Vector3();
const _m = new THREE.Matrix4(), _l = new THREE.Matrix4(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _qi = new THREE.Quaternion();

export class Figure {
  constructor(female) {
    loadPedTextures(); if (!BODY) { BODY = buildPersonGeometry(1); ACC = pedAccessoryGeometries(); }
    const pd = this.pd = {}; pedLook(pd, female ? 'woman' : (Math.random() < 0.35 ? 'boubou' : 'man')); pd.load = false;
    this.root = new THREE.Group(); this.root.rotation.order = 'YXZ'; this.heading = 0; this.accs = []; this.sit = 0; this.walkT = Math.random()*6; this.wave = 0;
    // corps animé par 15 os (texture de pose d'une seule ligne) ; repère du personnage : +x devant
    this.tex = new THREE.DataTexture(new Float32Array(POSE_W*4), POSE_W, 1, THREE.RGBAFormat, THREE.FloatType); this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter;
    this.mats = [skinnedMaterial(this.tex, false), skinnedMaterial(this.tex, true)];
    const body = this.body = new THREE.InstancedMesh(BODY, this.mats[0], 1); body.customDepthMaterial = this.mats[1]; body.frustumCulled = false; body.castShadow = body.receiveShadow = true; this.root.add(body);
    writeColors(this.tex.image.data, 0, pd.parts, pd.kind === 'woman' ? 1 : 0.15);
    // vêtements posés (pagne, boubou, mousor, bonnet), texturés comme ceux des piétons
    const s = pd.h, acc = (geo, F, py, sx, sy, sz, ru, rv) => { const g = geo.clone(); g.setAttribute('aTex', new THREE.InstancedBufferAttribute(new Float32Array([F.t, ru, rv, 0]), 4)); g.setAttribute('aColB', new THREE.InstancedBufferAttribute(new Float32Array(F.b), 3));
      const m = new THREE.InstancedMesh(g, accMaterial(), 1); this.mats.push(m.material); this.accs.push([m, geo === ACC.robe || geo === ACC.boubou]); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(F.a), 3); m.frustumCulled = false; m.castShadow = true;
      _m.compose(V0, Q0, _s.set(s, s, s)); _l.compose(_v.set(0, py, 0), _qi, _s.set(sx, sy, sz)); m.setMatrixAt(0, _m.multiply(_l)); this.root.add(m); };
    if (pd.fRobe) { if (pd.kind === 'boubou') acc(ACC.boubou, pd.fRobe, 0, 1, 1, 0.74, 3, 4.6); else acc(ACC.robe, pd.fRobe, 0, 1, 1, 0.82, 3, 2.9); }
    if (pd.fWrap) acc(ACC.mousor, pd.fWrap, 1.67, 1, 1, 1, 3, 1.2);
    if (pd.kufi && pd.fCap) acc(ACC.kufi, pd.fCap, 1.71, 1, 1, 1, 3, 0.5);
    this.animate(0, false, false);
  }
  face(h) { this.heading = h; this.root.rotation.y = -h; }
  place(x, y, z) { this.root.position.set(x, y, z); }
  /** pose de marche (moving) ou d'attente ; waving = bras droit levé qui salue (« taxi ! ») */
  animate(dt, moving, waving, sit = this.sit) {
    const pd = this.pd, G = G0, robed = !!pd.robe; this.walkT += dt*(moving ? 7 : 0); const A = moving ? (robed ? 0.3 : 0.42) : 0;
    for (let k = 0; k < 2; k++) { const ph = this.walkT + k*Math.PI; G.leg[k] = A*Math.sin(ph); G.knee[k] = moving ? 0.06 + 0.8*(A/0.42)*Math.max(0, Math.cos(ph))*0.8 : 0.04; G.fwd[k] = -0.75*G.leg[k]; G.out[k] = 0; G.elbow[k] = 0.22; }
    if (waving) { this.wave += dt*7; G.out[1] = 2.55 + Math.sin(this.wave)*0.25; G.fwd[1] = 0.2; G.elbow[1] = 0.25 + 0.2*Math.sin(this.wave*1.3); }
    const st = Math.abs(G.knee[0]) < Math.abs(G.knee[1]) ? 0 : 1; V0.set(0, -0.92*(1 - Math.cos(G.leg[st])), 0);
    if (sit) { const h = pd.h, e = Math.asin(Math.max(-1, Math.min(1, (0.451 - sit/h)/0.46))) - 0.12;   // assis : hanche à sit m du sol ; siège bas = cuisses qui montent, pieds posés sur le plancher
      for (let k = 0; k < 2; k++) { G.leg[k] = 1.45 + e; G.knee[k] = 1.25 + e; G.fwd[k] = 0.55; G.out[k] = 0; G.elbow[k] = 1.2; } V0.set(0, sit - 0.92*h, 0); }
    writePose(this.tex.image.data, 0, Q0, V0, pd.h, pd.kind === 'woman' || pd.fem ? 1 : 0, G); V0.set(0, 0, 0); this.tex.needsUpdate = true;
  }
  /** assis dans un véhicule (hanche à P m au-dessus du plancher) : pose figée, robes cachées (elles pendent droit), pas d'ombre ; standUp() remet la pose debout */
  sitDown(P, lo) { this.sit = P; if (lo) this.body.geometry = BODY_LO || (BODY_LO = buildPersonGeometry(0)); for (const [m, robe] of this.accs) if (robe) m.visible = false; this.root.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } }); this.animate(0, false, false, P); }
  standUp() { this.sit = 0; this.body.geometry = BODY; for (const [m] of this.accs) m.visible = true; this.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); this.animate(0, false, false, 0); }
  dispose() { this.root.removeFromParent(); this.tex.dispose(); for (const m of this.mats) m.dispose(); this.root.traverse(o => { if (o.isInstancedMesh && o.geometry !== BODY && o.geometry !== BODY_LO) o.geometry.dispose(); }); }
}

/** portière arrière droite ajoutée par le code, même couleur que la carrosserie ; pivote sur sa charnière avant */
export class Door {
  /** o : { hx, hz, len, py, ph, gy, gh } charnière avant en (hx,hz), panneau de longueur len vers l'arrière */
  constructor(car, o = {}) {
    const { hx = -0.12, hz = 0.9, len = 1.02, py = 0.8, ph = 0.6, gy = 1.2, gh = 0.36 } = o;
    this.t = 0; this.target = 0; this.group = new THREE.Group(); this.group.position.set(hx, 0, hz);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(len, ph, 0.05), car.bodyMat); panel.position.set(-len/2 - 0.04, py, 0); panel.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(len - 0.07, gh, 0.045), new THREE.MeshLambertMaterial({ color: 0x1b2a33, flatShading: true })); glass.position.set(-len/2 - 0.01, gy, 0);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.03), new THREE.MeshLambertMaterial({ color: 0x222222 })); handle.position.set(-len + 0.07, py + 0.18, 0.04);
    this.group.add(panel, glass, handle); this.group.visible = false; car.parts.add(this.group); this.car = car;
  }
  update(dt) { const d = this.target - this.t; this.t += Math.sign(d)*Math.min(Math.abs(d), dt*2.2); this.group.rotation.y = this.t*1.15; this.group.visible = this.t > 0.02; }   // invisible tant qu'elle est fermée : elle n'apparaît qu'à l'ouverture
  get open() { return this.t > 0.95; } get closed() { return this.t < 0.02; }
  remove() { this.group.removeFromParent(); }
}

/** caisse posée au sol (chargement à prendre) ou sur le véhicule */
export class Crate {
  constructor(size = [0.7, 0.6, 0.7], color = 0xb07a43) {
    this.root = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshLambertMaterial({ color, flatShading: true })); b.castShadow = true; b.position.y = size[1]/2;
    const band = new THREE.Mesh(new THREE.BoxGeometry(size[0] + 0.02, size[1]*0.18, size[2] + 0.02), new THREE.MeshLambertMaterial({ color: 0x6b4a28, flatShading: true })); band.position.y = size[1]*0.55; this.root.add(b, band);
  }
  dispose() { this.root.removeFromParent(); this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
}

/** passagers assis dans l'habitacle, visibles en vue cabine (touche C) : groupe à part dans la scène (pas enfant de la voiture : les rétroviseurs cachent la voiture mais doivent voir les passagers),
 *  recalé sur la caisse (tangage, roulis, suspension) à chaque image par Cockpit.update → sync(). Les places viennent du cockpit (car.paxSlots : { k, x, z, h, P, fl }, repère de la caisse). */
export class Cabin {
  constructor(car, scene) { this.car = car; this.list = []; this.g = new THREE.Group(); this.g.name = 'Passagers'; this.g.matrixAutoUpdate = false; this.g.visible = false; scene.add(this.g); car.cabin = this; }
  get slots() { return this.car.paxSlots || []; }
  /** installe la figure fig sur une place libre du type voulu (pref : ['front'], ['bench', 'front']…) ; renvoie l'entrée ou null s'il n'y a plus de place (la figure n'est pas touchée) */
  board(fig, pref, d) {
    let s = null; for (const k of pref) { const free = this.slots.filter(q => q.k === k && !q.taken); if (free.length) { s = k === 'bench' ? free[(Math.random()*free.length) | 0] : free[0]; break; } }
    if (!s) return null; const e = { fig, slot: s, d }; s.taken = e; this.list.push(e); this.g.add(fig.root); fig.root.position.set(s.x, s.fl + 0.02, s.z); fig.face(s.h); fig.root.visible = true; fig.sitDown(s.P, this.list.length > 3); return e;
  }
  /** libère la place ; la figure est retirée du groupe (à l'appelant de la replacer dans la scène ou de la détruire) */
  remove(e) { const i = this.list.indexOf(e); if (i < 0) return; this.list.splice(i, 1); e.slot.taken = null; e.fig.standUp(); e.fig.root.removeFromParent(); }
  clear(dispose = true) { for (const e of [...this.list]) { this.remove(e); if (dispose) e.fig.dispose(); } }
  /** appelé par Cockpit.update : visible seulement en vue cabine et s'il y a quelqu'un ; matrice = celle de la caisse */
  sync(on) {
    const v = on && this.list.length > 0; this.g.visible = v; if (!v) return;
    const P = this.car.parts; P.updateWorldMatrix(true, false); this.g.matrix.copy(P.matrixWorld); this.g.matrixWorldNeedsUpdate = true;
  }
  dispose() { this.clear(true); this.g.removeFromParent(); if (this.car.cabin === this) this.car.cabin = null; }
}
