// Vue cabine (touche C, caméra 1) : un vrai poste de conduite devant les yeux du conducteur, propre à chaque véhicule.
//   voiture / taxi / 4x4 / pick-up / sotrama : montants de pare-brise, pavillon, planche de bord (compteur analogique piloté par la vitesse, témoins,
//   clignotants, frein à main, autoradio), volant AVEC LES MAINS qui tournent comme les roues, rétroviseur intérieur, chapelet (tasbih), drapeau du Mali,
//   tapis sur la planche (taxi), sièges, portières ; camion : grand volant presque horizontal, planche peinte ; moto Jakarta et katakatani : guidon,
//   mains sur les poignées qui pivotent avec la direction, compteur rond, rétroviseurs.
// Le cockpit n'existe que pour la voiture du joueur (une seule instance), en géométrie légère (vertex colors, 3 matériaux, une petite texture canvas).
// Il vit dans le repère du véhicule (x avant, y haut, z droite) ; le groupe racine est posé sur la caméra (les yeux du conducteur) et tourne avec le cap
// de la voiture ; la caméra du jeu (js/main.js) tourne librement autour (regard autour de soi), le cockpit reste donc solidaire de la voiture.
// Peau et manches : le personnage du jeu (data/personnage.glb) a la peau brun moyen et une veste orange ; pour la vue cabine on assombrit la peau
// (brun foncé) et on garde les manches orange de la veste.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Mirrors, flipU } from './mirrors.js';   // vrais miroirs (rétroviseurs) en tout petit rendu

const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const SKIN = hex('#4a2a1c'), SLEEVE = hex('#b45e2c'), CUFF = hex('#6a3318'), SKIN2 = hex('#5c3624'), NAIL = hex('#8a5a44');
const BLK = hex('#18181b'), DGR = hex('#2b2b30'), GRY = hex('#5b5b61'), CHR = hex('#b8bbc2'), CREAM = hex('#e8dcc0'), RED = hex('#c8281c'), YEL = hex('#f1c21b'), GRN = hex('#18a34a');
const mul = (c, k) => [c[0]*k, c[1]*k, c[2]*k];
const Y = new THREE.Vector3(0, 1, 0);

/** accumulateur de géométries à couleurs de sommet (repère du véhicule) */
class Kit {
  constructor() { this.l = []; }
  add(g, c) { if (g.index) g = g.toNonIndexed(); for (const a of ['uv', 'uv1', 'uv2']) if (g.attributes[a]) g.deleteAttribute(a); if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count, a = new Float32Array(n*3); for (let i = 0; i < n; i++) a.set(c, i*3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); this.l.push(g); return g; }
  box(c, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) { const g = new THREE.BoxGeometry(sx, sy, sz); if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz))); g.translate(x, y, z); return this.add(g, c); }
  ball(c, r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 8) { const g = new THREE.SphereGeometry(r, seg, Math.max(3, seg - 2)); g.scale(sx, sy, sz); g.translate(x, y, z); return this.add(g, c); }
  /** tube conique de a (rayon r0) à b (rayon r1) */
  tube(c, r0, r1, a, b, seg = 6) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length() || 1e-3, g = new THREE.CylinderGeometry(r1, r0, L, seg, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())); g.translate((A.x + B.x)/2, (A.y + B.y)/2, (A.z + B.z)/2); return this.add(g, c); }
  /** barre rectangulaire de a à b (largeur w selon `side`, épaisseur d) */
  bar(c, a, b, w, d, side = [0, 0, 1]) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), yv = B.clone().sub(A), L = yv.length() || 1e-3; yv.normalize();
    const sv = new THREE.Vector3(...side), xv = sv.sub(yv.clone().multiplyScalar(sv.dot(yv))).normalize(), zv = new THREE.Vector3().crossVectors(xv, yv), g = new THREE.BoxGeometry(w, L, d);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(xv, yv, zv)); g.translate((A.x + B.x)/2, (A.y + B.y)/2, (A.z + B.z)/2); return this.add(g, c); }
  merge() { return this.l.length ? mergeGeometries(this.l) : null; }
}

// ---------------------------------------------------------------- petite texture canvas (compteurs, autocollants, rétroviseur, perles) : 512 x 512
const CELL = { spA: [0, 0, 256, 256], spB: [256, 0, 256, 256], sticker: [0, 256, 256, 96], radio: [256, 256, 192, 64], mirror: [256, 320, 192, 64], beads: [0, 352, 128, 128], band: [256, 384, 256, 48], plate: [128, 352, 128, 64] };
let _atlas = null;
function drawSpeedo(g, [x0, y0, S], max, step, label) {
  const cx = x0 + S/2, cy = y0 + S/2, R = S/2 - 3, A = (v) => (135 + v/max*270)*Math.PI/180;
  g.fillStyle = '#101014'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill(); g.strokeStyle = '#8c8f96'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, R - 2, 0, 7); g.stroke();
  g.fillStyle = '#f1e8d0'; g.beginPath(); g.arc(cx, cy, R - 11, 0, 7); g.fill();
  g.strokeStyle = '#c8281c'; g.lineWidth = 9; g.beginPath(); g.arc(cx, cy, R - 19, A(max*0.84), A(max)); g.stroke();   // zone rouge
  g.fillStyle = '#1a1a1a'; g.strokeStyle = '#1a1a1a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 19px Arial, sans-serif';
  for (let v = 0; v <= max + 0.01; v += step/2) { const a = A(v), major = Math.abs(v/step - Math.round(v/step)) < 0.01, r1 = R - 14, r2 = R - (major ? 29 : 22); g.lineWidth = major ? 3.2 : 1.8; g.beginPath(); g.moveTo(cx + Math.cos(a)*r1, cy + Math.sin(a)*r1); g.lineTo(cx + Math.cos(a)*r2, cy + Math.sin(a)*r2); g.stroke();
    if (major) g.fillText(String(Math.round(v)), cx + Math.cos(a)*(R - 47), cy + Math.sin(a)*(R - 47)); }
  g.font = 'bold 17px Arial, sans-serif'; g.fillText(label, cx, cy + R*0.42);
  g.strokeStyle = '#1a1a1a'; g.lineWidth = 2; g.beginPath(); g.arc(cx - R*0.36, cy + R*0.1, 17, 0, 7); g.stroke(); g.beginPath(); g.arc(cx + R*0.36, cy + R*0.1, 17, 0, 7); g.stroke();   // petits cadrans (essence, température)
  g.font = 'bold 11px Arial, sans-serif'; g.fillText('E  F', cx - R*0.36, cy + R*0.1 + 1); g.fillText('C  H', cx + R*0.36, cy + R*0.1 + 1);
}
function atlas() {
  if (_atlas) return _atlas;
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const g = cv.getContext('2d'); g.scale(2, 2); g.clearRect(0, 0, 512, 512);
  drawSpeedo(g, [0, 0, 256], 180, 20, 'km/h'); drawSpeedo(g, [256, 0, 256], 120, 20, 'km/h');
  { const [x, y, w, h] = CELL.sticker; g.fillStyle = '#f5edd2'; g.fillRect(x, y, w, h); g.fillStyle = '#18a34a'; g.fillRect(x, y, w, 8); g.fillStyle = '#f1c21b'; g.fillRect(x, y + 8, w, 8); g.fillStyle = '#c8281c'; g.fillRect(x, y + 16, w, 8);
    g.fillStyle = '#10301a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 40px "Noto Naskh Arabic","Amiri","Traditional Arabic",Arial,sans-serif'; g.fillText('ما شاء الله', x + w/2, y + 58); }   // « Mashallah »
  { const [x, y, w, h] = CELL.radio; g.fillStyle = '#0c0c0e'; g.fillRect(x, y, w, h); g.fillStyle = '#9ae8f0'; g.fillRect(x + 12, y + 10, 100, 26); g.fillStyle = '#0c3a40'; g.font = 'bold 20px monospace'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('FM 98.4', x + 18, y + 24);
    g.fillStyle = '#6b6e75'; for (const k of [0, 1]) { g.beginPath(); g.arc(x + 138 + k*34, y + 32, 13, 0, 7); g.fill(); } g.fillStyle = '#2a2a30'; for (let i = 0; i < 6; i++) g.fillRect(x + 12 + i*17, y + 44, 13, 10); }
  { const [x, y, w, h] = CELL.mirror; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#9fc6e6'); gr.addColorStop(0.5, '#d7e6ee'); gr.addColorStop(0.52, '#6a5a4c'); gr.addColorStop(1, '#3a322c'); g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = '#1b1b1f'; g.fillRect(x + 18, y + 6, w - 36, 4); g.fillRect(x + 18, y + 6, 6, h - 12); g.fillRect(x + w - 24, y + 6, 6, h - 12);   // cadre de la lunette arrière
    g.fillStyle = '#e8dcc0'; g.beginPath(); g.moveTo(x + w*0.5 - 4, y + h*0.52); g.lineTo(x + w*0.5 + 4, y + h*0.52); g.lineTo(x + w*0.5 + 30, y + h); g.lineTo(x + w*0.5 - 30, y + h); g.fill(); }   // route qui fuit
  { const [x, y, w, h] = CELL.beads; g.fillStyle = '#2a1a10'; g.fillRect(x, y, w, h); const pal = ['#8a5a2b', '#d9a441', '#5a3a1e', '#c9893a']; for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) { g.fillStyle = pal[(i + j*2) % 4]; g.beginPath(); g.arc(x + 5.4 + i*10.6, y + 5.4 + j*10.6, 4.6, 0, 7); g.fill(); } }
  { const [x, y, w, h] = CELL.band; g.fillStyle = '#0d1a2a'; g.fillRect(x, y, w, h); g.fillStyle = '#f5edd2'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 28px Arial, sans-serif'; g.fillText('INCHALLAH', x + w*0.30, y + h/2 + 1); g.font = 'bold 32px "Noto Naskh Arabic","Amiri",Arial,sans-serif'; g.fillText('إن شاء الله', x + w*0.74, y + h/2 + 2);
    g.fillStyle = '#18a34a'; g.fillRect(x, y + h - 5, w/3, 5); g.fillStyle = '#f1c21b'; g.fillRect(x + w/3, y + h - 5, w/3, 5); g.fillStyle = '#c8281c'; g.fillRect(x + 2*w/3, y + h - 5, w/3, 5); }
  { const [x, y, w, h] = CELL.plate; g.fillStyle = '#f1c21b'; g.fillRect(x, y, w, h); g.strokeStyle = '#18181b'; g.lineWidth = 4; g.strokeRect(x + 3, y + 3, w - 6, h - 6); g.fillStyle = '#18181b'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 34px Arial Black, Arial, sans-serif'; g.fillText('TAXI', x + w/2, y + h/2 + 2); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 4; _atlas = tex; return tex;
}
const uvOf = (cell) => { const [x, y, w, h] = cell; return [x/512, 1 - (y + h)/512, (x + w)/512, 1 - y/512]; };   // u0, v0 (bas), u1, v1 (haut)

/** quadrilatères texturés (p0 bas-gauche, p1 bas-droite, p2 haut-droite, p3 haut-gauche) */
class TexKit {
  constructor() { this.p = []; this.u = []; this.c = []; }
  quad(cell, p0, p1, p2, p3, k = 1) { const [u0, v0, u1, v1] = uvOf(cell); for (const [p, u, v] of [[p0, u0, v0], [p1, u1, v0], [p2, u1, v1], [p0, u0, v0], [p2, u1, v1], [p3, u0, v1]]) { this.p.push(...p); this.u.push(u, v); this.c.push(k, k, k); } }
  geo() { if (!this.p.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); return g; }
}
/** quad centré en `pos`, tourné vers `eye`, de taille w x h */
function facing(tk, cell, pos, eye, w, h, k = 1) { const o = new THREE.Object3D(); o.position.set(...pos); o.lookAt(new THREE.Vector3(...eye)); o.updateMatrix();
  const P = (x, y) => new THREE.Vector3(x*w/2, y*h/2, 0.0005).applyMatrix4(o.matrix).toArray(); tk.quad(cell, P(-1, -1), P(1, -1), P(1, 1), P(-1, 1), k); return o; }

// ---------------------------------------------------------------- mains, avant-bras, volant, guidon
/** main fermée sur la jante / la poignée. Repère de la main : X = le long de la jante, Y = vers l'extérieur (côté du poignet), Z = vers le conducteur ; la jante passe en (X, 0, 0). tsx : côté du pouce */
function handGeo(tsx) {
  const k = new Kit();
  k.ball(SKIN, 1, 0, 0.068, 0.014, 0.046, 0.042, 0.026, 7);                                      // dos de la main (arrondi)
  for (const x of [-0.033, -0.011, 0.011, 0.033]) { const y = Math.abs(x) > 0.02 ? 0.02 : 0.012; k.tube(SKIN, 0.0118, 0.0108, [x, 0.058, 0.022], [x, y, 0.021], 5); k.ball(SKIN2, 0.0116, x, y, 0.02, 1, 1, 1, 5); }   // quatre doigts arrondis par-dessus la jante
  k.tube(SKIN2, 0.0135, 0.011, [tsx*0.042, 0.062, 0.017], [tsx*0.035, -0.03, 0.023], 5); k.ball(SKIN2, 0.0118, tsx*0.035, -0.032, 0.023, 1, 1, 1, 5);   // pouce
  return k.merge();
}
/** avant-bras unitaire le long de +Y (longueur 1, à mettre à l'échelle) : manche orange, poignet sombre, peau */
function armGeo() {
  const k = new Kit(), seg = (c, r0, r1, y0, y1) => k.tube(c, r0, r1, [0, y0, 0], [0, y1, 0], 8);
  seg(SLEEVE, 0.038, 0.032, 0, 0.84); seg(CUFF, 0.034, 0.034, 0.84, 0.895); seg(SKIN, 0.024, 0.021, 0.895, 1.0); return k.merge();
}
/** jante + moyeu + branches d'un volant, dans le repère du volant (plan XY, Z vers le conducteur, R = rayon de la jante) */
function wheelGeo(W) {
  const k = new Kit(), R = W.r, rc = W.rim;
  { const g = new THREE.TorusGeometry(R, W.tube, 6, 24); k.add(g, rc); }
  for (const a of W.spokes) { const dx = Math.sin(a), dy = Math.cos(a); k.bar(W.spokeCol || BLK, [dx*0.03, dy*0.03, 0], [dx*(R - 0.005), dy*(R - 0.005), 0], W.spokeW || 0.02, 0.012, [0, 0, 1]); }
  { const g = new THREE.CylinderGeometry(W.hub, W.hub*1.08, 0.04, 10); g.rotateX(Math.PI/2); g.translate(0, 0, 0.012); k.add(g, W.hubCol || BLK); }
  if (W.cap) { const g = new THREE.CylinderGeometry(W.hub*0.55, W.hub*0.55, 0.01, 10); g.rotateX(Math.PI/2); g.translate(0, 0, 0.034); k.add(g, W.cap); }
  return k.merge();
}

// ---------------------------------------------------------------- configuration par véhicule
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
/** profils : style du cockpit selon le véhicule (le nom de la fonction de construction et les teintes) ; eye = yeux du conducteur dans le repère du véhicule */
const STYLE = {
  taxi:    { cab: 'car', eye: [-0.44, 1.20, -0.34], wx: 0.62, wdy: -0.02, wr: 0.185, tilt: 0.42, lock: 3.0, rim: hex('#8f6b35'), trim: hex('#4a4338'), dash: hex('#6e5c47'), roof: hex('#b3a47e'), floor: hex('#5a3a2c'), seat: 'beads', cloth: hex('#6b2a1c'), rug: true, flag: true, tasbih: true, band: true, radio: true, gauge: 'spA', pitch: 0.035 },
  sedan:   { cab: 'car', eye: [-0.44, 1.25, -0.35], wx: 0.62, wdy: -0.02, wr: 0.18, tilt: 0.40, lock: 3.0, rim: hex('#1b1b1e'), trim: hex('#464a52'), dash: hex('#6c7078'), roof: hex('#c4bdaa'), floor: hex('#44464c'), seat: 'cloth', cloth: hex('#3b4a63'), flag: true, tasbih: true, radio: true, gauge: 'spA', pitch: 0.035 },
  suv:     { cab: 'car', eye: [-0.46, 1.41, -0.36], wx: 0.6, wdy: -0.03, wr: 0.19, tilt: 0.5, lock: 3.2, rim: hex('#1b1b1e'), trim: hex('#4d4a45'), dash: hex('#7a7468'), roof: hex('#cbc5b4'), floor: hex('#46464a'), seat: 'cloth', cloth: hex('#6a6152'), flag: true, tasbih: true, radio: true, gauge: 'spA', pitch: 0.03 },
  pickup:  { cab: 'car', eye: [0.04, 1.60, -0.38], wx: 0.62, wdy: -0.03, wr: 0.19, tilt: 0.5, lock: 3.2, rim: hex('#202023'), trim: hex('#55575c'), dash: hex('#70727a'), roof: hex('#cfc9ba'), floor: hex('#3c3c40'), seat: 'vinyl', cloth: hex('#4a4b50'), gsize: 0.14, flag: false, tasbih: false, radio: false, gauge: 'spB', pitch: 0.03 },
  sotrama: { cab: 'car', eye: [0.70, 1.52, -0.36], wx: 0.5, wdy: 0.03, wr: 0.21, tilt: 0.68, lock: 3.4, rim: hex('#1b1b1e'), trim: hex('#70747c'), dash: hex('#6a6f78'), roof: hex('#a9adb3'), floor: hex('#4a4b50'), seat: 'bare', cloth: hex('#6b4a2a'), gsize: 0.15, flag: true, tasbih: true, radio: false, gauge: 'spB', paint: true, pitch: 0.03 },
  truck:   { cab: 'truck', eye: [1.74, 2.26, -0.5], wc: [2.17, 1.98, -0.5], wr: 0.27, n: [-0.62, 0.78, 0], lock: 3.5, rim: hex('#17171a'), gauge: 'spB', pitch: 0.03, flag: true, tasbih: true },
  moto:    { cab: 'bike', eye: [0.1, 1.37, 0], gp: [0.47, 1.2, 0], grip: 0.29, pitch: 0.15, fov: 78, gauge: 'spA', lock: 1 },
  tricycle:{ cab: 'bike', eye: [0.5, 1.52, 0], gp: [0.93, 1.17, 0], grip: 0.375, pitch: 0.3, fov: 76, gauge: 'spB', lock: 1 },
};
export const hasCockpit = (kind) => !!STYLE[kind];
/** position des yeux du conducteur dans le repère du véhicule (x avant, y haut, z droite) */
export const cockpitEye = (kind) => STYLE[kind] ? STYLE[kind].eye : null;

// ---------------------------------------------------------------- le cockpit
export class Cockpit {
  constructor(scene, player, color) {
    this.scene = scene; this.p = player; this.car = player.car; this.kind = player.kind; this.S = STYLE[this.kind]; this.ok = false; this.wheelAngle = 0; this.on = false; this.night = 0; this._k = -1; this.needleV = 0; this.sw = { a: 0, v: 0, b: 0, w: 0 };
    this.root = new THREE.Group(); this.root.name = 'Cockpit'; this.root.rotation.order = 'YXZ'; this.root.visible = false; this.g = new THREE.Group(); this.root.add(this.g);
    if (!this.S) return;
    const S = this.S, eye = S.eye; this.eye = eye; this.g.position.set(-eye[0], -eye[1], -eye[2]); this.tint = color || [0.9, 0.8, 0.1];
    this.mLit = new THREE.MeshLambertMaterial({ vertexColors: true }); this.mBas = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.mTex = new THREE.MeshBasicMaterial({ map: atlas(), vertexColors: true, side: THREE.DoubleSide, transparent: false, alphaTest: 0.5 });
    this.geos = []; this.mirrors = new Mirrors(this); this.lamps = null; this.needle = null; this.hands = []; this.arms = []; this.tasbih = null; this.spin = null; this.pivot = null;
    try { if (S.cab === 'car') this._buildCar(); else if (S.cab === 'truck') this._buildTruck(); else this._buildBike(); this.ok = true; } catch (e) { console.warn('cockpit indisponible pour', this.kind, e); }
    this.root.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; } });
    scene.add(this.root);
  }
  get pitch() { return this.S ? this.S.pitch : 0.08; }
  get fov() { return this.S && this.S.fov ? this.S.fov : 74; }
  get triangles() { let n = 0; this.root.traverse(o => { if (o.isMesh) { const g = o.geometry; n += (g.index ? g.index.count : g.attributes.position.count)/3; } }); return Math.round(n); }
  _mesh(geo, mat, parent = this.g) { if (!geo) return null; this.geos.push(geo); const m = new THREE.Mesh(geo, mat); parent.add(m); return m; }
  _lampsAndNeedle(pos, size, face, top = false) {   // compteur rond + témoins, tournés vers les yeux ; pos : centre du compteur (repère véhicule)
    const eye = this.eye, o = new THREE.Group(); o.position.set(...pos); o.lookAt(new THREE.Vector3(...eye)); this.g.add(o);
    const tk = new TexKit(); const P = (x, y) => [x*size/2, y*size/2, 0.001]; tk.quad(CELL[face], P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)); this.gaugeMesh = this._mesh(tk.geo(), this.mTex, o);
    const nk = new Kit(); nk.box([0.95, 0.35, 0.1], 0.0055, size*0.44, 0.002, 0, size*0.2, 0.004); nk.ball([0.1, 0.1, 0.1], size*0.04, 0, 0, 0.005, 1, 1, 0.5, 6); this.needle = this._mesh(nk.merge(), this.mBas, o); this.needle.rotation.z = 2.356; this.faceMax = face === 'spA' ? 180 : 120;
    // témoins : clignotant gauche, droit, feux, frein à main / frein (un seul maillage, couleurs mises à jour)
    const lk = new Kit(), ly = top === 'in' ? -size*0.34 : (top ? 1 : -1)*size*0.5, lx = size*0.21, tri = (dir, x) => { const g = new THREE.BufferGeometry(); const s = size*0.05; g.setAttribute('position', new THREE.Float32BufferAttribute([x + dir*s, ly, 0.003, x - dir*s*0.2, ly + s*0.8, 0.003, x - dir*s*0.2, ly - s*0.8, 0.003], 3)); return g; };
    lk.add(tri(-1, -lx*1.5), [1, 1, 1]); lk.add(tri(1, lx*1.5), [1, 1, 1]); lk.box([1, 1, 1], size*0.07, size*0.045, 0.002, -lx*0.4, ly, 0.003); lk.box([1, 1, 1], size*0.07, size*0.045, 0.002, lx*0.4, ly, 0.003);
    { let n0 = 0; this.lampRange = lk.l.map(g => { const r = [n0, g.attributes.position.count]; n0 += r[1]; return r; }); }
    this.lampMesh = this._mesh(lk.merge(), this.mBas, o); this.lampCol = this.lampMesh.geometry.attributes.color; this.lampState = [-1, -1, -1, -1];
    this.gaugeGroup = o;
  }
  /** glace de rétroviseur vivante (voir js/mirrors.js) : base orthonormée (z vers le conducteur), taille w x h en m ; round : disque */
  _glass(pos, n, w, h, o, parent = this.g, round = false) {
    const zv = new THREE.Vector3(...n).normalize(), xv = new THREE.Vector3().crossVectors(Y, zv).normalize(), yv = new THREE.Vector3().crossVectors(zv, xv);
    const g = round ? new THREE.CircleGeometry(1, 14).scale(w/2, h/2, 1) : new THREE.PlaneGeometry(w, h); flipU(g); this.geos.push(g);
    const m = new THREE.Mesh(g); m.position.set(...pos); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xv, yv, zv)); parent.add(m);
    return this.mirrors.add({ mesh: m, ...o });
  }
  _setLamp(i, c) { const a = this.lampCol, [v0, n] = this.lampRange[i]; for (let v = v0; v < v0 + n; v++) a.setXYZ(v, c[0], c[1], c[2]); a.needsUpdate = true; }

  // ======================= voitures (taxi, berline, 4x4, pick-up, sotrama) =======================
  _buildCar() {
    const S = this.S, K = this.car.K, sp = K.spec, L = sp._layout, cab = sp.cabin, c = cab.cowl, bc = L.belt.cowl, b = bc.y, bx = bc.x, eye = S.eye, zd = eye[2];
    const rf = cab.roofFront, rr = cab.roofRear, ry = cab.roofY[0][1], H = cab.roofEdge + cab.roofCrown, rtop = L.cabin(rf).railY + 0.012, rail = cab.rail[0], tint = this.tint, sx = sp.interior.seats, sill = 0.3;
    const k = new Kit(), tk = new TexKit(), dd = S.paint ? 0.4 : 0.46, trim = S.trim, dash = S.dash;
    const fd = sp.doors ? sp.doors[sp.doors.length - 1] : rr, fz = Math.max(fd, rr), bd = Math.max(b, L.cabin((c + Math.max(fd, rr))/2).beltY), bxm = Math.max(bx, L.cabin((c + Math.max(fd, rr))/2).beltX);   // ceinture et largeur moyennes le long de la portière (la ceinture monte vers l'arrière)
    // ---- coque : montants de pare-brise, pavillon, traverse, rails, montants B
    for (const s of [-1, 1]) {
      k.bar(S.paint ? mul(tint, 0.8) : trim, [c, b, s*(bx - 0.01)], [rf, rtop, s*(rail + 0.01)], 0.022, 0.018, [0, 0, 1]);
      if (cab.pillars && cab.pillars.length) { const px = cab.pillars[0]; k.bar(S.paint ? mul(tint, 0.8) : trim, [px, b + 0.02, s*(bx - 0.01)], [px, rtop, s*(rail + 0.01)], 0.07, 0.04, [1, 0, 0]); }
      { const xa = c - 0.04, xb = fz + 0.05, zz = s*(bxm - 0.03); k.bar(trim, [xa, L.cabin(xa).beltY - 0.027, zz], [xb, L.cabin(xb).beltY - 0.027, zz], 0.04, 0.05, [0, 0, 1]); }   // dessus de portière : suit la ceinture de la coque
    }
    k.box(trim, 0.016, 0.01, 2*rail, rf + 0.03, rtop - 0.002, 0);                           // traverse haute du pare-brise
           // ciel de toit : seulement une bande derrière la traverse (le pavillon ne doit pas manger l'image)
    // ---- portières (garnitures intérieures), plancher, tablier, sièges
    for (const s of [-1, 1]) {
      const z = s*(bxm - 0.05), xl = c - 0.1, xr = fd + 0.05, cx = (xl + xr)/2;
      k.box(mul(trim, 1.1), xl - xr, bd - sill - 0.04, 0.045, cx, (bd + sill)/2 - 0.02, z);
      k.box(mul(trim, 1.5), 0.34, 0.045, 0.07, cx + 0.2, bd - 0.17, z - s*0.02);          // accoudoir
      k.box(CHR, 0.1, 0.012, 0.018, cx + 0.38, bd - 0.1, z - s*0.025);                    // poignée
      k.box(S.paint ? mul(tint, 0.7) : mul(tint, 0.55), xl - xr - 0.02, 0.022, 0.05, cx, bd - 0.07, z - s*0.008);   // bandeau de portière à la teinte de la carrosserie
    }
    k.box(S.floor, c - fd, 0.04, 2*(bx - 0.08), (c + fd)/2 - 0.1, sill + 0.03, 0);
    k.box(mul(dash, 0.8), 0.04, b - sill - 0.1, 2*(bx - 0.06), c - dd - 0.02, (b + sill)/2 - 0.06, 0);   // tablier sous la planche de bord
    const sd = sx[0], sr = sx.length > 1 ? sx[1] : sx[0] - 0.95, seatCol = S.cloth, seatY = 0.48;
    const seat = (x, z, w, hr) => { k.box(seatCol, 0.5, 0.14, w, x + 0.27, seatY, z); k.bar(seatCol, [x + 0.02, seatY + 0.06, z], [x - 0.1, 0.98, z], w, 0.13, [0, 0, 1]); if (hr) k.box(mul(seatCol, 0.9), 0.09, 0.2, Math.min(0.24, w*0.55), x - 0.12, 1.12, z); };
    seat(sd, zd, 0.5, true); seat(sd, -zd, 0.5, true); seat(sr, 0, 1.32, false); for (const z of [-0.38, 0, 0.38]) k.box(mul(seatCol, 0.9), 0.09, 0.2, 0.22, sr - 0.12, 1.05, z);
    if (S.seat === 'beads') for (const z of [zd, -zd]) { tk.quad(CELL.beads, [sd - 0.115, 0.58, z - 0.2], [sd - 0.115, 0.58, z + 0.2], [sd - 0.065, 0.95, z + 0.2], [sd - 0.065, 0.95, z - 0.2], 0.95); tk.quad(CELL.beads, [sd + 0.04, seatY + 0.075, z - 0.22], [sd + 0.04, seatY + 0.075, z + 0.22], [sd + 0.5, seatY + 0.075, z + 0.22], [sd + 0.5, seatY + 0.075, z - 0.22], 0.95); }   // couvre-siège en perles
    // ---- planche de bord (alignée sur le dessus du capot / de la base du pare-brise : B)
    const B = Math.max(b, L.body(c).yT - 0.012);
    const top = B + 0.004, wx = c - S.wx, wy = B + S.wdy;
    k.box(dash, dd, 0.09, 2*(bx - 0.03), c - dd/2, B - 0.04, 0);                                  // dessus
    k.box(dash, dd*0.72, 0.045, 2*(bx - 0.05), c - dd*0.62, B - 0.105, 0, 0, 0, 0);                // face (retrait)
    k.box(S.paint ? tint : mul(tint, 0.6), 0.018, 0.05, 2*(bx - 0.045), c - dd + 0.006, B - 0.052, 0);   // bandeau à la teinte du véhicule
    if (S.rug) { const cols = [hex('#7a1f16'), hex('#c8922c'), hex('#1d6b3a'), hex('#141414'), hex('#a8361f'), hex('#1b3b6b')]; const nz = 14, w = 2*(bx - 0.14)/nz; for (let i = 0; i < nz; i++) k.box(cols[i % cols.length], dd*0.74, 0.012, w, c - dd*0.42, top + 0.006, -(bx - 0.14) + w*(i + 0.5)); k.box(hex('#d8c9a0'), 0.01, 0.016, 2*(bx - 0.14), c - dd*0.8, top + 0.007, 0); }   // tapis de dessus de planche de bord (taxi)
    // bloc d'instruments devant le conducteur + visière
    const gs = S.gsize || 0.15, px = c - dd*0.72;
    k.box(dash, 0.17, 0.05, gs*1.35, px, B + 0.025, zd); k.box(mul(dash, 0.7), 0.012, 0.03, gs*1.35, px - 0.088, B + 0.02, zd);                // petit boîtier de compteur, bas, posé sur la planche
    const gp = [px - 0.092, B + 0.045 + gs*0.47, zd]; this._lampsAndNeedle(gp, gs, S.gauge, 'in');
    // colonne de direction
    k.tube(BLK, 0.05, 0.065, [wx + 0.02, wy - 0.02, zd], [c - dd + 0.08, B - 0.16, zd], 8);
    // console centrale : autoradio / cassette, aérateurs, boutons
    if (S.radio) { k.box(BLK, 0.1, 0.06, 0.2, c - dd - 0.002, B - 0.095, 0); tk.quad(CELL.radio, [c - dd - 0.056, B - 0.122, -0.095], [c - dd - 0.056, B - 0.122, 0.095], [c - dd - 0.056, B - 0.07, 0.095], [c - dd - 0.056, B - 0.07, -0.095]); }
    for (const z of [-0.12, 0.2]) k.box(GRY, 0.06, 0.012, 0.09, c - 0.1, top + 0.004, z);
    k.box(trim, 0.04, 0.16, 0.38, c - dd - 0.001, B - 0.12, -zd*0.95); k.box(CHR, 0.012, 0.02, 0.06, c - dd - 0.025, B - 0.1, -zd*0.95);   // boîte à gants
    tk.quad(CELL.sticker, [c - dd - 0.027, B - 0.165, -zd*0.95 - 0.1], [c - dd - 0.027, B - 0.165, -zd*0.95 + 0.1], [c - dd - 0.027, B - 0.09, -zd*0.95 + 0.1], [c - dd - 0.027, B - 0.09, -zd*0.95 - 0.1], 0.95);   // autocollant « Mashallah » sur la boîte à gants
    // levier de vitesses et frein à main entre les sièges
    k.tube(DGR, 0.016, 0.012, [c - 0.62, 0.32, 0.02], [c - 0.62, 0.62, 0.02], 5); k.ball(BLK, 0.027, c - 0.62, 0.64, 0.02, 1, 1.2, 1, 6); k.tube(GRY, 0.012, 0.012, [c - 0.8, 0.4, 0.14], [c - 0.9, 0.55, 0.14], 5);
    // drapeau du Mali sur la planche de bord, à droite
    if (S.flag) { const fx = c - 0.1, fz = -zd*0.95; k.tube(CHR, 0.003, 0.003, [fx, top, fz], [fx, top + 0.1, fz], 4); for (let i = 0; i < 3; i++) k.box([GRN, YEL, RED][i], 0.003, 0.042, 0.022, fx, top + 0.08, fz + 0.011 + i*0.022); }
    // pare-brise : bandeau pare-soleil avec invocation, sur la vitre
    { const A = (t, z) => [rf + (c - rf)*t - 0.012, rtop + (B - rtop)*t, z], w = Math.min(0.13, rail*0.22); if (S.band === true) tk.quad(CELL.band, A(0.06, -w), A(0.06, w), A(0.02, w), A(0.02, -w), 0.9); }
    // rétroviseur intérieur + chapelet + désodorisant
    const tm = 0.05, mw = 0.125, mh = 0.04, wsx = rf + (c - rf)*tm, wsy = rtop + (B - rtop)*tm, mp = [wsx + 0.03, wsy - 0.035, this.kind === 'sotrama' ? -0.16 : -0.12]; { const o = facing(tk, CELL.mirror, mp, eye, mw, mh, 1); k.bar(DGR, [wsx, wsy, mp[2]], [mp[0], mp[1] + 0.025, mp[2]], 0.012, 0.012); const g = new THREE.BoxGeometry(mw + 0.01, mh + 0.008, 0.016); g.translate(0, 0, -0.011); g.applyMatrix4(o.matrix); k.add(g, DGR);
      this._glass(new THREE.Vector3(0, 0, 0.0016).applyMatrix4(o.matrix).toArray(), new THREE.Vector3(0, 0, 1).transformDirection(o.matrix).toArray(), mw, mh, { w: 256, h: 80, fov: 26, kind: 'int' }); }
    // rétroviseurs latéraux : une glace sur la face arrière de chaque coque de la carrosserie (mêmes cotes que ny_cars.js : buildMirrors)
    { const mz = cab.cowl - 0.17, cc = L.cabin(mz), ms = sp.mirrorScale || [1, 1, 1], gw = 0.2*ms[0]*0.84, gh = Math.min(0.26, 0.12*ms[1]*0.72);   // roundedBox : les arguments sont des demi-cotes
      for (const sd of [-1, 1]) this._glass([mz - 0.02 - 0.085*ms[2] - 0.004, cc.beltY + 0.085, sd*(cc.beltX + 0.15)], [-Math.cos(0.2), 0.12, -sd*Math.sin(0.2)], gw, gh, { w: 128, h: Math.round(128*gh/gw), fov: 36, kind: sd < 0 ? 'left' : 'right', phi: -sd*0.26 }); }
    if (S.tasbih) this.tasbihAt = [mp[0] + 0.01, mp[1] - 0.025, mp[2] - 0.06];
    { const fk = new Kit(); fk.box(hex('#2fa84f'), 0.004, 0.06, 0.036, 0, -0.06, 0, 0, 0, 0); fk.tube(CREAM, 0.0012, 0.0012, [0, 0, 0], [0, -0.03, 0], 3); this.fresh = fk.merge(); this.freshAt = [mp[0] + 0.01, mp[1] - 0.025, mp[2] + 0.065]; }
    this._wheel({ c: [wx, wy, zd], r: S.wr, n: [-Math.cos(S.tilt), Math.sin(S.tilt), 0], rim: S.rim, spokes: [-Math.PI/2, Math.PI/2, Math.PI], hub: 0.04, cap: this.kind === 'taxi' || this.kind === 'sedan' ? CHR : hex('#40404a'), tube: this.kind === 'taxi' ? 0.016 : 0.014 });
    this._finish(k, tk);
  }

  // ======================= camion =======================
  _buildTruck() {
    const S = this.S, k = new Kit(), tk = new TexKit(), tint = this.tint, eye = S.eye, DCOL = mul(tint, 0.78), zd = eye[2];
    // planche de bord massive peinte : dessus, face, visière, bloc d'instruments ; tapis de sol en caoutchouc ; capot visible au-delà
    k.box(DCOL, 0.46, 0.08, 1.98, 2.24, 1.805, 0); k.box(mul(DCOL, 0.7), 0.04, 0.3, 1.98, 2.03, 1.7, 0); k.box(BLK, 0.44, 0.012, 1.8, 2.25, 1.851, 0);
    k.box(DCOL, 0.22, 0.2, 0.56, 2.3, 1.95, zd); 
    this._lampsAndNeedle([2.188, 2.055, zd], 0.16, S.gauge, true);
    k.box(BLK, 0.62, 0.012, 0.4, 1.62, 1.095, 0.0); k.box(hex('#2a2a2d'), 1.0, 0.02, 1.9, 1.85, 1.09, 0);
    k.tube(BLK, 0.055, 0.07, [2.2, 1.9, zd], [2.34, 1.72, zd], 8); k.tube(DGR, 0.018, 0.014, [1.95, 1.22, 0.1], [1.98, 1.62, 0.1], 6); k.ball(BLK, 0.04, 1.98, 1.65, 0.1, 1, 1.2, 1, 6);   // colonne et levier de vitesses
    k.tube(GRY, 0.012, 0.012, [2.0, 1.5, 0.32], [2.05, 1.7, 0.32], 5);
    { const fx = 2.3, fz = 0.42; k.tube(CHR, 0.005, 0.005, [fx, 1.89, fz], [fx, 2.1, fz], 4); for (let i = 0; i < 3; i++) k.box([GRN, YEL, RED][i], 0.003, 0.09, 0.04, fx, 2.06, fz + 0.02 + i*0.04); }
    
    for (const sd of [-1, 1]) { k.box(DGR, 0.05, 0.4, 0.27, 2.34, 2.05, 1.19*sd); this._glass([2.309, 2.05, 1.19*sd], [-1, 0.12, -sd*0.35], 0.24, 0.36, { w: 128, h: 192, fov: 40, kind: sd < 0 ? 'left' : 'right', phi: -sd*0.2 }); }   // rétroviseurs de cabine sur bras
    this.tasbihAt = [2.32, 2.3, zd + 0.3];
    this._wheel({ c: S.wc, r: S.wr, n: S.n, rim: S.rim, spokes: [-Math.PI/2, Math.PI/2, Math.PI], hub: 0.06, cap: hex('#40404a'), tube: 0.021 });
    this._finish(k, tk);
  }

  // ======================= moto Jakarta / katakatani =======================
  _buildBike() {
    const S = this.S, K = this.car.K, st = K.steer, k = new Kit(), tk = new TexKit(), eye = S.eye, bar = new Kit(), tint = this.tint;
    this.gp = S.gp; this._lampsAndNeedle(S.gp, 0.105, S.gauge);
    { const g = new THREE.CylinderGeometry(0.062, 0.066, 0.05, 14); g.rotateX(Math.PI/2); g.translate(0, 0, -0.03); const o = new THREE.Object3D(); o.position.set(...S.gp); o.lookAt(new THREE.Vector3(...eye)); o.updateMatrix(); g.applyMatrix4(o.matrix); k.add(g, BLK);   // boîtier du compteur (noir, bague chromée)
      const r = new THREE.TorusGeometry(0.064, 0.005, 5, 18); r.translate(0, 0, -0.004); r.applyMatrix4(o.matrix); k.add(r, CHR); }
    // guidon (dans le repère du pivot de direction, pour tourner avec la direction)
    const P = st.pos, gz = S.grip, bk = bar;
    bk.tube(CHR, 0.0125, 0.0125, [0, 0, -gz - 0.02], [0, 0, gz + 0.02], 8);
    for (const s of [-1, 1]) {
      bk.tube(BLK, 0.021, 0.02, [-0.01, 0.002, s*(gz - 0.075)], [-0.02, 0.006, s*(gz + 0.055)], 8);                     // poignée caoutchouc
      bk.tube(CHR, 0.006, 0.004, [0.035, -0.01, s*(gz - 0.06)], [0.14, -0.02, s*(gz - 0.12)], 4);                          // levier de frein / d'embrayage
      bk.tube(DGR, 0.006, 0.006, [0.02, 0.01, s*(gz - 0.12)], [-0.02, 0.15, s*(gz - 0.07)], 4);                             // tige de rétroviseur
      bk.ball(DGR, 0.042, -0.01, 0.17, s*(gz - 0.06), 0.34, 1, 1.25, 8);    // rétroviseur rond (coque sombre, glace claire)
    }
    this.pivot = new THREE.Group(); this.pivot.position.set(P[0], P[1], P[2]); this.g.add(this.pivot);
    for (const s of [-1, 1]) { const lp = [-0.0275, 0.17, s*(gz - 0.06)]; this._glass(lp, [eye[0] - P[0] - lp[0], eye[1] - P[1] - lp[1], eye[2] - P[2] - lp[2]], 0.074, 0.062, { w: 128, h: 128, fov: 38, kind: s < 0 ? 'left' : 'right', phi: -s*0.2, bar: true }, this.pivot, true); }   // glaces vivantes des rétroviseurs de la moto (tournent avec le guidon)
    this.pAxis = new THREE.Vector3(...st.axis).normalize(); this.pGain = st.gain;
    this._mesh(bar.merge(), this.mLit, this.pivot);
    this._bikeHands(P, gz); this._finish(k, tk);
  }
  _bikeHands(P, gz) {
    const eye = new THREE.Vector3(...this.S.eye), root = new THREE.Vector3(...P);
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(handGeo(-s), this.mLit); this.geos.push(h.geometry); const gpos = new THREE.Vector3(-0.012, 0.004, s*gz).add(root);
      const Zv = eye.clone().sub(gpos).normalize(), Xv = new THREE.Vector3(0, 0, -1), Yv = new THREE.Vector3().crossVectors(Zv, Xv).normalize(), Zo = new THREE.Vector3().crossVectors(Xv, Yv);
      h.matrixAutoUpdate = true; h.position.set(-0.012, 0.004, s*gz); h.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(Xv, Yv, Zo)); this.pivot.add(h); this.hands.push(h);
      const a = new THREE.Mesh(this._armG || (this._armG = armGeo()), this.mLit); this.geos.push(a.geometry); this.g.add(a); a.userData.S = new THREE.Vector3(this.S.eye[0] - 0.16, this.S.eye[1] - 0.36, this.S.eye[2] + s*0.2); this.arms.push(a);
    }
  }

  // ======================= volant + mains (voitures, camion) =======================
  _wheel(W) {
    const n = new THREE.Vector3(...W.n).normalize(), xl = new THREE.Vector3(0, 0, 1), yl = new THREE.Vector3().crossVectors(n, xl).normalize(), zl = new THREE.Vector3().crossVectors(xl, yl);
    this.pivot = new THREE.Group(); this.pivot.position.set(...W.c); this.pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xl, yl, zl)); this.g.add(this.pivot);
    this.spin = new THREE.Group(); this.pivot.add(this.spin); this.wheelMesh = this._mesh(wheelGeo(W), this.mLit, this.spin);
    for (const s of [-1, 1]) {   // main gauche à ~9 h 15 (-80°), droite à ~3 h (+80°)
      const al = s*1.4, h = new THREE.Mesh(handGeo(-s), this.mLit); this.geos.push(h.geometry); h.position.set(W.r*Math.sin(al), W.r*Math.cos(al), 0); h.rotation.z = -al; this.spin.add(h); this.hands.push(h);
      const a = new THREE.Mesh(this._armG || (this._armG = armGeo()), this.mLit); this.geos.push(a.geometry); this.g.add(a); a.userData.S = new THREE.Vector3(this.S.eye[0] - 0.12, this.S.eye[1] - 0.4, W.c[2] + s*0.2); this.arms.push(a);
    }
    this.wheelK = this.S.lock/(this.p.P.steer || 0.6);
  }

  _finish(k, tk) {
    this.main = this._mesh(k.merge(), this.mLit); this.tex = this._mesh(tk.geo(), this.mTex);
    if (this.tasbihAt) { const t = new Kit(), beads = [hex('#1d6b3a'), hex('#d9a441'), hex('#111111'), hex('#f2ead8')], N = 11;
      for (let i = 0; i < N; i++) { const a = i/N*Math.PI*2, x = 0.026*Math.sin(a), y = -0.015 - 0.038*(1 - Math.cos(a)); t.ball(beads[i % 4], 0.0078, 0, y, x, 1, 1, 1, 5); }
      for (let i = 0; i < 3; i++) t.ball(beads[(i + 1) % 4], 0.0085, 0, -0.09 - i*0.02, 0, 1, 1, 1, 5); t.tube(RED, 0.009, 0.003, [0, -0.15, 0], [0, -0.2, 0], 5); t.ball(RED, 0.01, 0, -0.148, 0, 1, 1, 1, 5);   // glands rouges
      this.tasbih = new THREE.Group(); this.tasbih.position.set(...this.tasbihAt); this._mesh(t.merge(), this.mLit, this.tasbih); this.tasbih.scale.setScalar(0.42); this.g.add(this.tasbih); }
    if (this.fresh && this.S.tasbih) { this.freshG = new THREE.Group(); this.freshG.position.set(...this.freshAt); this.freshG.scale.setScalar(0.45); this._mesh(this.fresh, this.mLit, this.freshG); this.g.add(this.freshG); }
  }

  // ======================= mise à jour à chaque image =======================
  /** o : { on (vue cabine active), camera, night 0..1, inp (entrées), signal } */
  update(dt, o) {
    if (this.root.parent !== this.scene) this.scene.add(this.root);
    const on = !!(o.on && this.ok); if (on !== this.on) { this.on = on; this.root.visible = on; this.car.setCockpit(on); }
    if (!on) return;
    const p = this.p, cam = o.camera; this.root.position.copy(cam.position); if (this.car.cabClip) this.car.cabClip.constant = p.y + this.eye[1] + 0.05;   // camion : plan de coupe du pavillon (y monde)
    const roll = this.kind === 'moto' ? p.lean*0.6 : 0; this.root.rotation.set(roll, -p.yaw, 0);
    // direction : angle du volant = braquage des roues (lissé) x rapport de démultiplication
    const target = p.steer*(this.wheelK || (this.pGain || 1)), k = 1 - Math.exp(-dt*22); this.wheelAngle += (target - this.wheelAngle)*k; this.steerRef = p.steer;
    if (this.spin) this.spin.rotation.z = -this.wheelAngle; else if (this.pivot && this.pAxis) this.pivot.quaternion.setFromAxisAngle(this.pAxis, -this.wheelAngle);
    this.pivot.updateMatrix(); if (this.spin) this.spin.updateMatrix();
    for (let i = 0; i < 2; i++) {   // avant-bras : de l'épaule (hors champ) au poignet, qui suit la main
      const h = this.hands[i], a = this.arms[i]; h.updateMatrix(); const w = _v.set(0, 0.1, 0.008).applyMatrix4(h.matrix); if (this.spin) w.applyMatrix4(this.spin.matrix); w.applyMatrix4(this.pivot.matrix);
      const S = a.userData.S; _d.copy(w).sub(S); const len = _d.length(); a.position.copy(S); a.quaternion.setFromUnitVectors(Y, _d.multiplyScalar(1/(len || 1))); a.scale.set(1, len, 1); }
    // compteur : aiguille pilotée par la vitesse réelle ; témoins
    const kmh = Math.abs(p.speed)*3.6; this.needleV += (kmh - this.needleV)*(1 - Math.exp(-dt*9)); this.needle.rotation.z = 2.356 - Math.min(1.04, this.needleV/this.faceMax)*4.712;
    const sg = o.signal, blink = !!(sg && sg.dir && sg.on), inp = o.inp || {}, night = o.night || 0, lamp = [blink && sg.dir === -1, blink && sg.dir === 1, !!o.lights, !!(inp.hand || p.braking)];
    const ON = [[0.3, 1, 0.3], [0.3, 1, 0.3], [0.3, 0.7, 1], [1, 0.2, 0.15]], OFF = [[0.12, 0.22, 0.12], [0.12, 0.22, 0.12], [0.1, 0.16, 0.24], [0.28, 0.08, 0.07]];
    for (let i = 0; i < 4; i++) { const v = lamp[i] ? 1 : 0; if (v !== this.lampState[i]) { this.lampState[i] = v; this._setLamp(i, v ? ON[i] : OFF[i]); } }
    // lumière : le compteur est rétro-éclairé la nuit, la planche de bord reçoit un léger éclairage chaud
    if (Math.abs(night - this.night) > 0.02 || this._k < 0) { this.night = night; this._k = 1; this.mLit.emissive.setRGB(1, 0.95, 0.88).multiplyScalar(0.035*(1 - night)).add(_w.setRGB(1, 0.62, 0.3).multiplyScalar(0.07*night)); this.mTex.color.setScalar(0.86 + 0.4*night); }
    // chapelet et désodorisant : pendule (accélération latérale et longitudinale)
    if (this.tasbih) { const S = this.sw, lat = cl(p.vf*p.vf*Math.tan(p.steer)/Math.max(p.K.wb, 1.2), -9, 9), lon = cl(p.vf - (this._pvf ?? p.vf), -1, 1)/Math.max(dt, 1e-3); this._pvf = p.vf;
      const tgt = cl(lat*0.035, -0.7, 0.7), tgb = cl(-lon*0.012, -0.5, 0.5), h = Math.min(dt, 0.033); S.v += ((tgt - S.a)*70 - S.v*5)*h; S.a += S.v*h; S.w += ((tgb - S.b)*70 - S.w*5)*h; S.b += S.w*h;
      this.tasbih.rotation.set(S.a + Math.sin(performance.now()/900)*0.01, 0, S.b); if (this.freshG) this.freshG.rotation.set(-S.a*0.8, 0.4*Math.sin(performance.now()/1300), -S.b); }
  }
  dispose() { this.on = false; if (this.mirrors) this.mirrors.dispose(); this.car.setCockpit(false); this.root.removeFromParent(); for (const g of this.geos) g.dispose(); for (const m of [this.mLit, this.mBas, this.mTex]) if (m) m.dispose(); }
}
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _w = new THREE.Color();
