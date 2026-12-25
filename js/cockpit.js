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
const mul = (c, k) => [c[0]*k, c[1]*k, c[2]*k], br = (c, k) => [Math.min(1, c[0]*k), Math.min(1, c[1]*k), Math.min(1, c[2]*k)];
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
  /** prisme : polygone (x, y) du profil vu de côté, extrudé selon z de z0 à z1 */
  prism(c, pts, z0, z1) { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), { depth: z1 - z0, bevelEnabled: false, steps: 1 }); g.translate(0, 0, z0); return this.add(g, c); }
  /** quadrilatère plein, face visible du côté du point `to` */
  quad(c, a, b, d, e, to) { const P = [a, b, d, e], A = new THREE.Vector3(...a), n = new THREE.Vector3(...b).sub(A).cross(new THREE.Vector3(...e).sub(A)); if (to && n.dot(new THREE.Vector3(...to).sub(A)) < 0) P.reverse();
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...P[0], ...P[1], ...P[2], ...P[0], ...P[2], ...P[3]], 3)); return this.add(g, c); }
  /** nappe : rows[i][j] = [x, y, z] (grille de points), faces tournées vers `to` */
  surf(c, rows, to) { for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < rows[i].length - 1; j++) this.quad(typeof c === 'function' ? c(i, j) : c, rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j], to); }
  /** disque plat (épaisseur th) centré en p, de normale n */
  disc(c, r, p, n, seg = 10, th = 0.004) { const g = new THREE.CylinderGeometry(r, r, th, seg); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, new THREE.Vector3(...n).normalize())); g.translate(...p); return this.add(g, c); }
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
  const k = new Kit(), R = W.r, rc = W.rim, sw = W.spokeW || 0.02, sc = W.spokeCol || BLK, hc = W.hubCol || BLK;
  k.add(new THREE.TorusGeometry(R, W.tube, 8, 28), rc);                                                                                              // jante
  for (const a of W.spokes) { const dx = Math.sin(a), dy = Math.cos(a); k.bar(sc, [dx*0.03, dy*0.03, 0], [dx*(R - 0.005), dy*(R - 0.005), 0], sw, 0.012, [0, 0, 1]);   // branches
    if (sw > 0.03) k.bar(mul(sc, 1.5), [dx*(R*0.62), dy*(R*0.62), 0.008], [dx*(R*0.82), dy*(R*0.82), 0.008], sw*0.6, 0.008, [0, 0, 1]); }                    // plaquette de commande sur les branches larges
  { const g = new THREE.CylinderGeometry(W.hub, W.hub*1.08, 0.04, 12); g.rotateX(Math.PI/2); g.translate(0, 0, 0.012); k.add(g, hc); }                    // moyeu
  if (W.dome) { const g = new THREE.SphereGeometry(W.hub*1.25, 12, 6, 0, Math.PI*2, 0, Math.PI/2); g.rotateX(Math.PI/2); g.scale(1, 1, 0.55); g.translate(0, 0, 0.03); k.add(g, hc); }   // coussin gonflable arrondi
  if (W.ring) { const g = new THREE.TorusGeometry(W.hub*1.7, 0.0045, 4, 20); g.translate(0, 0, 0.034); k.add(g, CHR); }                                        // anneau de klaxon
  if (W.cap) { const g = new THREE.CylinderGeometry(W.hub*0.55, W.hub*0.55, 0.01, 12); g.rotateX(Math.PI/2); g.translate(0, 0, W.dome ? 0.052 : 0.034); k.add(g, W.cap); }   // écusson
  return k.merge();
}

// ---------------------------------------------------------------- configuration par véhicule
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
/** profils : style du cockpit selon le véhicule (le nom de la fonction de construction et les teintes) ; eye = yeux du conducteur dans le repère du véhicule */
const STYLE = {
  taxi:    { cab: 'car', dirt: 1, eye: [-0.44, 1.20, -0.34], wx: 0.58, wdy: -0.14, wr: 0.19, tilt: 0.45, lock: 3.0, rim: hex('#8f6b35'), trim: hex('#4a4338'), dash: hex('#7a6650'), roof: hex('#b3a47e'), floor: hex('#5a3a2c'), seat: 'beads', cloth: hex('#6b2a1c'), rug: true, flag: true, tasbih: true, band: true, radio: true, gauge: 'spA', gsize: 0.16, pitch: 0.08, fov: 66,
            dd: 0.46, fl: 0.31, sh: 0.21, wk: 'classic', tube: 0.0125, hub: 0.032, ring: true, spw: 0.014, wood: true, bare: true, crank: true, toy: true, wires: true, crack: true, knob: YEL, upk: 0.72 },
  sedan:   { cab: 'car', dirt: 0.3, eye: [-0.44, 1.25, -0.35], wx: 0.62, wdy: -0.14, wr: 0.185, tilt: 0.45, lock: 3.0, rim: hex('#1b1b1e'), trim: hex('#464a52'), dash: hex('#6c7078'), roof: hex('#c4bdaa'), floor: hex('#44464c'), seat: 'cloth', cloth: hex('#3b4a63'), flag: true, tasbih: true, radio: true, gauge: 'spA', gsize: 0.16, pitch: 0.08, fov: 66,
            dd: 0.5, fl: 0.33, sh: 0.2, wk: 'modern', tube: 0.019, hub: 0.042, dome: true, spw: 0.05, cap: CHR, knob: CHR },
  suv:     { cab: 'car', dirt: 0.45, eye: [-0.46, 1.41, -0.36], wx: 0.66, wdy: -0.15, wr: 0.19, tilt: 0.5, lock: 3.2, rim: hex('#1b1b1e'), trim: hex('#4d4a45'), dash: hex('#7a7468'), roof: hex('#cbc5b4'), floor: hex('#46464a'), seat: 'cloth', cloth: hex('#6a6152'), flag: true, tasbih: true, radio: true, gauge: 'spA', gsize: 0.16, pitch: 0.07, fov: 66,
            dd: 0.54, fl: 0.4, sh: 0.24, wk: 'modern', tube: 0.021, hub: 0.045, dome: true, spw: 0.05, cap: CHR, acc: mul(CHR, 0.6), knob: CHR },
  pickup:  { cab: 'car', dirt: 0.7, eye: [0.04, 1.60, -0.38], wx: 0.62, wdy: -0.15, wr: 0.2, tilt: 0.5, lock: 3.2, rim: hex('#202023'), trim: hex('#55575c'), dash: hex('#70727a'), roof: hex('#cfc9ba'), floor: hex('#3c3c40'), seat: 'vinyl', cloth: hex('#4a4b50'), gsize: 0.15, flag: false, tasbih: false, radio: false, gauge: 'spB', pitch: 0.07, fov: 68,
            dd: 0.5, fl: 0.52, sh: 0.3, wk: 'basic', tube: 0.02, hub: 0.05, spw: 0.035, acc: GRY, spk: [-Math.PI/2, Math.PI/2, Math.PI], knob: GRY },
  sotrama: { cab: 'car', dirt: 0.8, eye: [0.56, 1.52, -0.36], wx: 0.48, wdy: -0.05, wr: 0.21, tilt: 0.68, lock: 3.4, rim: hex('#1b1b1e'), trim: hex('#70747c'), dash: hex('#6a6f78'), roof: hex('#a9adb3'), floor: hex('#4a4b50'), seat: 'bare', cloth: hex('#6b4a2a'), gsize: 0.15, flag: true, tasbih: true, radio: false, gauge: 'spB', paint: true, pitch: 0.07, fov: 68,
            dd: 0.36, fl: 0.46, sh: 0.3, wk: 'bus', tube: 0.0145, hub: 0.045, spw: 0.025, acc: GRY, bare: true, crank: true, knob: GRY },
  truck:   { cab: 'truck', eye: [1.74, 2.26, -0.5], wc: [2.1, 1.9, -0.5], wr: 0.25, n: [-0.5, 0.866, 0], lock: 3.5, rim: hex('#17171a'), gauge: 'spB', pitch: 0.08, fov: 72, dirt: 0.6, flag: true, tasbih: true },
  moto:    { cab: 'bike', eye: [0.1, 1.37, 0], gp: [0.47, 1.2, 0], grip: 0.29, pitch: 0.15, fov: 78, gauge: 'spA', lock: 1, key: [0.415, 1.139, 0.088], cz: 0.15 },
  tricycle:{ cab: 'bike', eye: [0.5, 1.52, 0], gp: [0.93, 1.2, 0], grip: 0.375, pitch: 0.3, fov: 76, gauge: 'spB', lock: 1, key: [0.9, 1.15, -0.088], cz: 0.1 },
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
    this.mCeil = new THREE.MeshBasicMaterial({ vertexColors: true }); this.mTex = new THREE.MeshBasicMaterial({ map: atlas(), vertexColors: true, side: THREE.DoubleSide, transparent: false, alphaTest: 0.5 });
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
  // Habitacle complet, vu du siège conducteur. Principe des cockpits de jeux : l'intérieur est une coque à part (montants, ciel de toit, portières, plancher) posée dans la
  // carrosserie, puis des « couches » (planche de bord haute / face / bas, combiné sous visière, console, sièges), le tout fusionné en un seul maillage à couleurs de sommet.
  // Toutes les cotes viennent de la carrosserie (K.spec : ceinture, montants, toit) pour que l'intérieur épouse la caisse. X = contexte partagé entre les morceaux.
  _buildCar() {
    const S = this.S, sp = this.car.K.spec, L = sp._layout, cab = sp.cabin, c = cab.cowl, bc = L.belt.cowl, eye = S.eye, k = new Kit(), tk = new TexKit(); this.kb = new Kit();
    const fd = sp.doors ? sp.doors[sp.doors.length - 1] : cab.roofRear, fz = Math.max(fd, cab.roofRear), mid = (c + fz)/2;
    const X = { S, sp, L, cab, k, tk, c, b: bc.y, bx: bc.x, eye, zd: eye[2], zp: -eye[2], rf: cab.roofFront, rr: cab.roofRear, rail: cab.rail[0], tint: this.tint, paint: !!S.paint, kind: this.kind, dd: S.dd || 0.46, fz, fl: S.fl, cb: (x) => L.cabin(x),
      pil: cab.pillars && cab.pillars.length ? cab.pillars[0] : (cab.roofFront + cab.roofRear)/2, van: !!sp.cargo };
    X.bd = Math.max(X.b, X.cb(mid).beltY); X.bxm = Math.max(X.bx, X.cb(mid).beltX); X.B = Math.max(X.b, L.body(c).yT - 0.012); X.rtop = X.cb(X.rf).railY + 0.012; X.W = X.bx - 0.03; X.sy = X.fl + S.sh;
    X.acc = S.acc || CHR; X.ceil = (x, z) => X.van ? Math.min(2.4, X.cb(Math.min(Math.max(x, X.rr), X.rf)).railY + X.cb(Math.min(Math.max(x, X.rr), X.rf)).h + 0.52) - 0.07 : L.cabinTop(X.cb(x), Math.abs(z)) - 0.04;   // hauteur du ciel de toit (sotrama : toit haut)
    this._cabShell(X); this._cabDash(X); this._cabDoors(X); this._cabSeats(X); this._cabFloor(X); this._cabLocal(X); this._cabGlass(X);
    this._finish(k, tk);
  }
  /** coque : montants A / B / C, longerons, ciel de toit, pare-soleil, essuie-glaces */
  _cabShell(X) {
    const { S, k, c, b, bx, rf, rr, rail, rtop, cb, L, cab, zd, zp, B } = X, pc = X.paint ? mul(X.tint, 0.95) : mul(S.trim, 1.35), roof = br(S.roof, 1.0), hl = mul(roof, 0.9), cen = [(rf + rr)/2, 1.0, 0];
    const ceilY = X.ceil;
    for (const s of [-1, 1]) {
      k.bar(pc, [c - 0.015, b - 0.01, s*(bx - 0.05)], [rf + 0.01, rtop - 0.012, s*(rail - 0.04)], 0.05, 0.03, [0, 0, 1]);                                    // montant A : suit le bord du pare-brise
      k.bar(mul(pc, 0.8), [c - 0.012, b - 0.01, s*(bx - 0.016)], [rf + 0.012, rtop - 0.012, s*(rail - 0.0)], 0.014, 0.05, [0, 0, 1]);                          // joint noir du pare-brise
      const pb = cb(X.pil); k.bar(pc, [X.pil, pb.beltY - 0.02, s*(pb.beltX - 0.045)], [X.pil, pb.railY + 0.005, s*(pb.railX - 0.03)], 0.085, 0.04, [1, 0, 0]);       // montant B
      for (const [x0, x1] of [[rf, X.pil], [X.pil, rr]]) { const a = cb(x0), e = cb(x1); k.bar(pc, [x0, a.railY - 0.0, s*(a.railX - 0.03)], [x1, e.railY - 0.0, s*(e.railX - 0.03)], 0.055, 0.04, [0, 0, 1]); }   // longeron de toit
      { const e = cb(rr), d = cab.deck; k.bar(pc, [rr, e.railY, s*(e.railX - 0.03)], [d + 0.04, cb(d + 0.04).beltY, s*(cb(d + 0.04).beltX - 0.06)], 0.08, 0.04, [0, 0, 1]); }   // montant C
    }
    { const h = cb(rf); k.bar(pc, [rf + 0.015, rtop - 0.005, -rail + 0.03], [rf + 0.015, rtop - 0.005, rail - 0.03], 0.05, 0.03, [1, 0, 0]); }   // traverse haute du pare-brise
    { const e = cb(rr); k.bar(pc, [rr - 0.02, e.railY, -e.railX + 0.03], [rr - 0.02, e.railY, e.railX - 0.03], 0.07, 0.035, [1, 0, 0]); }               // traverse de la lunette arrière
    // ciel de toit : nappe qui suit la courbure du pavillon, du pare-brise à la lunette (sotrama : toit haut, marche au-dessus du pare-brise) ; se raccorde à la traverse
    {
      const kb = this.kb, x1 = X.van ? -2.55 : rr + 0.01, nx = X.van ? 7 : 5, rows = [], cm = br(S.roof, 1.0);
      for (let i = 0; i <= nx; i++) { const x = rf + 0.012 + (x1 - rf - 0.012)*i/nx, w = X.van ? 0.9 : cb(x).railX - 0.03, row = []; for (let j = 0; j <= 8; j++) { const z = -w + 2*w*j/8; row.push([x, i === 0 && !X.van ? Math.min(ceilY(x, z), rtop + 0.012) : ceilY(x, z), z]); } rows.push(row); }
      kb.surf((i, j) => mul(cm, 1.02 - 0.2*Math.abs(j - 4)/4 - 0.12*i/nx), rows, cen);
      if (X.van) { const row0 = [], row1 = [], w = rail - 0.03; for (let j = 0; j <= 4; j++) { const z = -w + 2*w*j/4; row0.push([rf + 0.012, rtop - 0.01, z]); row1.push([rf + 0.012, ceilY(rf + 0.012, z), z]); } kb.surf(mul(cm, 0.8), [row0, row1], cen); }
    }
    // pare-soleil rabattus contre le toit + plafonnier + poignées de maintien
    for (const z of [zd*1.05, zp*1.05]) { const y0 = ceilY(rf - 0.05, z) - 0.03; this.kb.bar(hl, [rf - 0.02, y0, z], [rf - 0.15, y0 + 0.004, z], 0.26, 0.016, [0, 0, 1]); this.kb.box(mul(hl, 0.6), 0.15, 0.004, 0.015, rf - 0.11, y0 - 0.011, z); }
    this.kb.box(CREAM, 0.07, 0.012, 0.12, (rf + rr)/2 + 0.1, ceilY((rf + rr)/2 + 0.1, 0) - 0.006, 0); this.kb.box(mul(CREAM, 0.6), 0.075, 0.006, 0.125, (rf + rr)/2 + 0.1, ceilY((rf + rr)/2 + 0.1, 0) - 0.003, 0);
    if (!X.van) for (const s of [-1, 1]) { const x = X.pil + 0.06, a = cb(x); k.tube(DGR, 0.011, 0.011, [x + 0.08, a.railY - 0.045, s*(a.railX - 0.05)], [x - 0.08, a.railY - 0.045, s*(a.railX - 0.05)], 5); for (const dx of [-0.08, 0.08]) k.box(DGR, 0.03, 0.025, 0.03, x + dx, a.railY - 0.035, s*(a.railX - 0.05)); }
  }
  /** vitres : légère teinte, bord sombre et voile de poussière (selon l'usure), reflet doux qui bouge avec le regard ; essuie-glaces qui balaient sous la pluie ; gouttes sur le pare-brise effacées par le balai */
  _cabGlass(X) {
    const { S, c, b, rf, rtop, bx, rail, cb, pil, rr, van } = X, dirt = S.dirt ?? 0.3, E = 0.012;
    const pos = [], uv = [], idx = [], quad = (a0, a1, a2, a3) => { const n = pos.length/3; pos.push(...a0, ...a1, ...a2, ...a3); uv.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(n, n + 1, n + 2, n, n + 2, n + 3); };
    quad([c - 0.015, b, -(bx - 0.05)], [c - 0.015, b, bx - 0.05], [rf + 0.01, rtop - 0.012, rail - 0.04], [rf + 0.01, rtop - 0.012, -(rail - 0.04)]);   // pare-brise
    for (const s of [-1, 1]) {
      const e = cb(pil - 0.05); quad([c - 0.02, b + 0.03, s*(bx - 0.045)], [pil - 0.05, e.beltY + 0.02, s*(e.beltX - 0.05)], [pil - 0.05, e.railY - 0.03, s*(e.railX - 0.035)], [rf + 0.02, rtop - 0.02, s*(rail - 0.04)]);   // vitre de portière avant
      if (!van) { const x0 = pil - 0.07, x1 = rr + 0.1, a = cb(x0), d = cb(x1); quad([x0, a.beltY + 0.02, s*(a.beltX - 0.05)], [x1, d.beltY + 0.02, s*(d.beltX - 0.05)], [x1, d.railY - 0.03, s*(d.railX - 0.035)], [x0, a.railY - 0.03, s*(a.railX - 0.035)]); }   // vitre arrière
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); this.geos.push(geo);
    // texture teinte + bord + poussière (une seule petite image, dessinée une fois)
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; { const g = cv.getContext('2d'), W = 256, H = 128; let sd = 7; const rnd = () => (sd = (sd*16807) % 2147483647)/2147483647;
      g.fillStyle = 'rgba(120,190,175,0.09)'; g.fillRect(0, 0, W, H);
      const gr = g.createLinearGradient(0, H, 0, H*0.55); gr.addColorStop(0, `rgba(170,145,105,${0.26*dirt})`); gr.addColorStop(1, 'rgba(170,145,105,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);   // poussière en bas
      for (const x of [0, W]) { const gx = g.createLinearGradient(x, 0, x ? W*0.82 : W*0.18, 0); gx.addColorStop(0, `rgba(150,125,90,${0.2*dirt})`); gx.addColorStop(1, 'rgba(150,125,90,0)'); g.fillStyle = gx; g.fillRect(0, 0, W, H); }
      for (let i = 0; i < 220*dirt; i++) { g.fillStyle = `rgba(110,92,70,${0.04 + rnd()*0.1*dirt})`; g.beginPath(); g.arc(rnd()*W, H*(0.25 + 0.75*rnd()*rnd()), 0.6 + rnd()*1.8, 0, 6.3); g.fill(); }
      for (let i = 0; i < 7*dirt; i++) { const x = rnd()*W; g.fillStyle = `rgba(110,92,70,${0.05 + 0.05*dirt})`; g.fillRect(x, H*(0.4 + rnd()*0.3), 1.2, H*0.5); }   // traînées
      g.strokeStyle = 'rgba(15,30,28,0.42)'; g.lineWidth = 7; g.strokeRect(0, 0, W, H); g.strokeStyle = 'rgba(210,235,230,0.22)'; g.lineWidth = 2; g.strokeRect(5, 5, W - 10, H - 10); }   // bord de vitre visible
    const tint = new THREE.CanvasTexture(cv); tint.colorSpace = THREE.SRGBColorSpace;
    const rv = document.createElement('canvas'); rv.width = 128; rv.height = 64; { const g = rv.getContext('2d'), gr = g.createLinearGradient(0, 0, 128, 64);   // reflet : deux bandes diagonales très douces
      for (const [p, a] of [[0.34, 0], [0.42, 0.24], [0.5, 0], [0.62, 0], [0.66, 0.12], [0.7, 0]]) gr.addColorStop(p, `rgba(255,255,255,${a})`); g.fillStyle = gr; g.fillRect(0, 0, 128, 64); }
    const refl = new THREE.CanvasTexture(rv); refl.colorSpace = THREE.SRGBColorSpace; refl.wrapS = refl.wrapT = THREE.RepeatWrapping; this.glassTex = [tint, refl];
    this.mGlass = new THREE.MeshBasicMaterial({ map: tint, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }); this.mRefl = new THREE.MeshBasicMaterial({ map: refl, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    for (const [m, ro] of [[this.mGlass, 10], [this.mRefl, 11]]) { const me = this._mesh(geo, m); me.renderOrder = ro; }
    // essuie-glaces : base du pare-brise, repère local (lx = vers la droite, ly = en haut du verre, lz = vers l'habitacle)
    const eu = new THREE.Vector3(rf - c, rtop - b, 0), gLen = eu.length(); eu.normalize(); const ez = new THREE.Vector3(0, 0, 1), nz = new THREE.Vector3().crossVectors(ez, eu), basis = new THREE.Matrix4().makeBasis(ez, eu, nz), qb = new THREE.Quaternion().setFromRotationMatrix(basis);
    const pz = X.pz || [-0.3, 0.18], len = pz.map(z => Math.min(X.wl || 0.5, bx - 0.12 - z)), tmax = Math.min(1.25, Math.asin(Math.min(1, 0.85*gLen/len[0]))); this.wipers = []; this.wTmax = tmax;
    for (let i = 0; i < 2; i++) { const L = len[i], wk = new Kit(); wk.bar(DGR, [0, 0, 0], [L*0.97, 0, 0], 0.012, 0.007, [0, 0, 1]); wk.bar(BLK, [L*0.2, 0.004, 0.006], [L, 0.004, 0.006], 0.012, 0.012, [0, 0, 1]); wk.ball(DGR, 0.014, 0, 0, 0, 1, 1, 0.6, 6);
      const piv = new THREE.Group(), rot = new THREE.Group(); piv.quaternion.copy(qb); piv.position.set(c - 0.015 + eu.x*0.05 - nz.x*0.014, b + eu.y*0.05 - nz.y*0.014, pz[i]); piv.add(rot); this.g.add(piv); this._mesh(wk.merge(), this.mLit, rot); this.wipers.push(rot); }
    // gouttes : un seul plan sur le pare-brise, coordonnées en mètres (x = travers, y = le long du verre), effacé par secteur autour de chaque pivot
    const dp = [], du = [], di = [0, 1, 2, 0, 2, 3], zb = bx - 0.05, zt = rail - 0.04; dp.push(c - 0.017, b, -zb, c - 0.017, b, zb, rf + 0.012, rtop - 0.012, zt, rf + 0.012, rtop - 0.012, -zt); du.push(-zb, 0, zb, 0, zt, gLen, -zt, gLen);
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3)); dg.setAttribute('uv', new THREE.Float32BufferAttribute(du, 2)); dg.setIndex(di); this.geos.push(dg);
    const dv = document.createElement('canvas'); dv.width = dv.height = 128; { const g = dv.getContext('2d'); let sd = 11; const rnd = () => (sd = (sd*16807) % 2147483647)/2147483647; g.fillStyle = 'rgb(0,0,255)'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 90; i++) { const r = 1.3 + rnd()*rnd()*3.4; g.fillStyle = `rgb(0,255,${Math.round(rnd()*235)})`; g.beginPath(); g.arc(rnd()*128, rnd()*128, r, 0, 6.3); g.fill(); } }
    const dt = new THREE.CanvasTexture(dv); dt.wrapS = dt.wrapT = THREE.RepeatWrapping; dt.colorSpace = THREE.NoColorSpace; this.bw = new Float32Array(64); this.bwU = new Uint8Array(64); const bt = new THREE.DataTexture(this.bwU, 32, 2, THREE.RedFormat, THREE.UnsignedByteType); bt.minFilter = bt.magFilter = THREE.LinearFilter; bt.needsUpdate = true; this.glassTex.push(dt, bt);
    this.dropU = { tDrop: { value: dt }, tBin: { value: bt }, uP: { value: new THREE.Vector4(pz[0], 0.05, pz[1], 0.05) }, uL: { value: new THREE.Vector2(len[0], len[1]) }, uW: { value: new THREE.Vector3(1, tmax, 0) }, uSplit: { value: (pz[0] + pz[1])/2 } };
    this.mDrop = new THREE.ShaderMaterial({ uniforms: this.dropU, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform sampler2D tDrop, tBin; uniform vec4 uP; uniform vec2 uL; uniform vec3 uW; uniform float uSplit; void main() { float row = vUv.x < uSplit ? 0.25 : 0.75; vec2 pv = row < 0.5 ? uP.xy : uP.zw; float L = row < 0.5 ? uL.x : uL.y; vec2 d = vUv - pv; float r = length(d), f = atan(d.y, d.x)/uW.y; float w = uW.z; if (r < L + 0.03 && r > 0.02 && f > -0.03 && f < 1.03) w = texture2D(tBin, vec2(clamp(f, 0.0, 1.0)*0.97 + 0.015, row)).r; vec4 t = texture2D(tDrop, vUv*2.0); float m = smoothstep(0.4, 0.62, t.g)*smoothstep(t.b, t.b + 0.04, w); if (m < 0.01) discard; gl_FragColor = vec4(mix(vec3(0.5, 0.62, 0.74), vec3(0.95, 0.98, 1.0), pow(t.g, 5.0)), m*0.5); }' });
    this.dropMesh = this._mesh(dg, this.mDrop); this.dropMesh.renderOrder = 12; this.dropMesh.visible = false; this.wst = { s: 0, active: false, hold: 0, th: 0 }; this.gw = 0;
  }
  /** planche de bord en couches + combiné + aérations + autoradio + volant + rétroviseurs */
  _cabDash(X) {
    const { S, k, tk, c, B, W, dd, zd, zp, eye, bx, rf, rtop, b } = X, dash = S.dash, up = mul(dash, S.upk || 0.72), fc = dash, lo = mul(dash, 0.42), acc = X.acc, x0 = c - dd, kind = X.kind, fl = X.fl, wood = !!S.wood;
    // couche haute (plaquette) et face, profil vu de côté extrudé sur la largeur ; devant le conducteur : poche du combiné creusée dans la face, sous un auvent (comme sur une vraie planche de bord)
    const gs = S.gsize || 0.15, hw = gs*0.62, U0 = [[c + 0.02, B - 0.12], [c + 0.02, B], [c - 0.12, B + 0.012], [c - dd*0.7, B + 0.022]];
    const UP = [...U0, [x0 + 0.025, B + 0.014], [x0, B - 0.03], [x0 + 0.003, B - 0.115], [x0 + 0.1, B - 0.12]], FC = [[x0 + 0.1, B - 0.12], [x0 + 0.003, B - 0.115], [x0 + 0.006, B - 0.2], [x0 + 0.04, B - 0.27], [x0 + 0.14, B - 0.34], [x0 + 0.34, fl + 0.03], [c + 0.02, fl + 0.03], [c + 0.02, B - 0.12]];
    const ca = Math.atan2(eye[1] - (B - 0.12), (x0 + 0.05) - eye[0]), wd = gs*1.02, wTop = [x0 + 0.02 + wd*Math.sin(ca), B - 0.05], wBot = [x0 + 0.02, B - 0.05 - wd*Math.cos(ca)];
    for (const [z0, z1] of [[-W, zd - hw], [zd + hw, W]]) { k.prism(up, UP, z0, z1); k.prism(fc, FC, z0, z1); }
    k.prism(mul(dash, 0.36), [...U0, [x0 + 0.025, B + 0.014], [x0 - 0.015, B + 0.01], [x0 - 0.015, B - 0.01], [wTop[0], wTop[1]], [wBot[0], wBot[1]], [x0 + 0.006, B - 0.2], [x0 + 0.04, B - 0.27], [x0 + 0.14, B - 0.34], [x0 + 0.34, fl + 0.03], [c + 0.02, fl + 0.03]], zd - hw, zd + hw);
    const gcx = (wTop[0] + wBot[0])/2, gcy = (wTop[1] + wBot[1])/2;
    k.box(wood ? hex('#5a3a22') : acc, 0.012, 0.016, 2*(W - 0.03), x0 - 0.004, B - 0.118, 0);                                            // liseré (bois / chrome) sur toute la face
    for (const z of [-0.45, 0, 0.45]) k.box(BLK, 0.1, 0.003, 0.05, c - 0.1, B + 0.0135, z);                                           // fentes de dégivrage
    k.box(mul(dash, 0.3), 0.07, 0.004, 0.17, c - dd*0.55, B + 0.023, -0.03*Math.sign(zd));
    { const zc = zp*1.05, hx = c - dd*0.45, sc = mul(up, 0.7); for (const [dx, dz, sx, sz] of [[0.14, 0, 0.003, 0.4], [-0.14, 0, 0.003, 0.4], [0, 0.2, 0.28, 0.003], [0, -0.2, 0.28, 0.003]]) k.box(sc, sx, 0.0015, sz, hx + dx, B + 0.0235, zc + dz); }   // trappe du coussin gonflable passager (joint)
    k.box(mul(up, 1.5), 0.004, 0.004, 2*(W - 0.05), c - 0.06, B + 0.0125, 0);   // piqûre / bord de la planche côté pare-brise                                               // haut-parleur central
    // combiné d'instruments : glace du compteur au fond de la poche, sous la visière
    this._lampsAndNeedle([gcx - 0.004, gcy + 0.0, zd], gs, S.gauge, 'in');
    // volant et colonne
    const wx = c - S.wx, wy = B + S.wdy;
    k.tube(BLK, 0.046, 0.06, [wx + 0.04, wy - 0.03, zd], [x0 + 0.06, B - 0.17, zd], 8); k.box(mul(dash, 0.34), 0.05, 0.11, 0.3, x0 + 0.045, B - 0.255, zd - 0.01);       // colonne + cache de colonne + trappe à fusibles
    for (const s of [-1, 1]) { const y = B - 0.145 + s*0.0, e = [x0 + 0.1 - 0.03, y + 0.004, zd + s*0.17]; k.tube(BLK, 0.008, 0.007, [x0 + 0.12, B - 0.145, zd + s*0.03], e, 5); k.ball(BLK, 0.011, e[0], e[1], e[2], 1.5, 1, 1, 5); }   // manettes de clignotants / essuie-glaces
    this._wheel({ c: [wx, wy, zd], r: S.wr, n: [-Math.cos(S.tilt), Math.sin(S.tilt), 0], rim: S.rim, spokes: S.spk || [-Math.PI/2, Math.PI/2, Math.PI], hub: S.hub || 0.04, cap: S.cap || CHR, tube: S.tube || 0.014, kind: S.wk, spokeW: S.spw, dome: S.dome, ring: S.ring, spokeCol: S.spc });
    // console centrale de planche de bord : aérations, autoradio, commandes de clim
    const vent = (z, y, w, h, nz = 3) => { k.box(BLK, 0.03, h + 0.014, w + 0.014, x0 - 0.002, y, z); k.box(acc, 0.006, h + 0.022, w + 0.022, x0 - 0.0, y, z); for (let i = 0; i < nz; i++) k.box(mul(fc, 1.5), 0.034, 0.004, w, x0 - 0.016, y - h/2 + (i + 0.5)*h/nz, z); k.ball(CHR, 0.006, x0 - 0.021, y, z + w*0.3, 1, 1, 1, 4); };
    vent(-0.17*Math.sign(zd) - 0.0, B - 0.07, 0.1, 0.045); vent(0.17*Math.sign(zd), B - 0.07, 0.1, 0.045); vent(-zd*1.55, B - 0.075, 0.09, 0.04); vent(zd*1.85, B - 0.08, 0.09, 0.04);
    k.box(mul(dash, 1.18), 0.035, 0.27, 0.4, x0 - 0.0, B - 0.225, 0);                                                                   // bloc central en saillie
    if (S.radio) { k.box(BLK, 0.04, 0.062, 0.2, x0 - 0.026, B - 0.15, 0); tk.quad(CELL.radio, [x0 - 0.0465, B - 0.18, -0.095], [x0 - 0.0465, B - 0.18, 0.095], [x0 - 0.0465, B - 0.121, 0.095], [x0 - 0.0465, B - 0.121, -0.095]); }
    else { k.box(mul(dash, 0.5), 0.03, 0.05, 0.2, x0 - 0.024, B - 0.15, 0); for (const z of [-0.07, 0.07]) k.box(GRY, 0.032, 0.016, 0.06, x0 - 0.028, B - 0.15, z); }
    for (const z of [-0.12, 0, 0.12]) k.disc(mul(CHR, 0.85), 0.02, [x0 - 0.045, B - 0.235, z], [-1, 0, 0], 10, 0.012);                    // boutons de chauffage / clim
    k.box(BLK, 0.032, 0.012, 0.3, x0 - 0.04, B - 0.285, 0); for (const z of [-0.1, 0.0, 0.1]) k.box(S.knob || RED, 0.036, 0.016, 0.022, x0 - 0.045, B - 0.285, z);
    // boîte à gants (côté passager) + poignée + autocollant
    { const gz = zp*1.05, gw = 0.4; k.box(mul(fc, 1.08), 0.03, 0.2, gw, x0 - 0.0, B - 0.225, gz); k.box(mul(fc, 0.55), 0.034, 0.006, gw + 0.012, x0 - 0.002, B - 0.125, gz); k.box(BLK, 0.016, 0.03, 0.09, x0 - 0.02, B - 0.135, gz); k.box(acc, 0.01, 0.01, 0.07, x0 - 0.028, B - 0.135, gz);
      tk.quad(CELL.sticker, [x0 - 0.0155, B - 0.31, gz - 0.09], [x0 - 0.0155, B - 0.31, gz + 0.09], [x0 - 0.0155, B - 0.24, gz + 0.09], [x0 - 0.0155, B - 0.24, gz - 0.09], 0.95); }
    // drapeau du Mali (planche de bord, côté passager)
    if (S.flag) { const fx = c - 0.12, fz = zp*1.05, top = B + 0.012; k.tube(CHR, 0.003, 0.003, [fx, top, fz], [fx, top + 0.1, fz], 4); for (let i = 0; i < 3; i++) k.box([GRN, YEL, RED][i], 0.003, 0.042, 0.022, fx, top + 0.08, fz + 0.011 + i*0.022); }
    // pare-brise : bandeau pare-soleil avec invocation
    { const A = (t, z) => [rf + (c - rf)*t - 0.012, rtop + (B - rtop)*t, z], w = Math.min(0.13, X.rail*0.22); if (S.band === true) tk.quad(CELL.band, A(0.06, -w), A(0.06, w), A(0.02, w), A(0.02, -w), 0.9); }
    // rétroviseur intérieur + chapelet + désodorisant
    const tm = 0.05, mw = 0.125, mh = 0.04, wsx = rf + (c - rf)*tm, wsy = rtop + (B - rtop)*tm, mp = [wsx + 0.03, wsy - 0.035, this.kind === 'sotrama' ? -0.16 : -0.12];
    { const o = facing(tk, CELL.mirror, mp, eye, mw, mh, 1); k.bar(DGR, [wsx, wsy, mp[2]], [mp[0], mp[1] + 0.025, mp[2]], 0.012, 0.012); const g = new THREE.BoxGeometry(mw + 0.01, mh + 0.008, 0.016); g.translate(0, 0, -0.011); g.applyMatrix4(o.matrix); k.add(g, DGR);
      this._glass(new THREE.Vector3(0, 0, 0.0016).applyMatrix4(o.matrix).toArray(), new THREE.Vector3(0, 0, 1).transformDirection(o.matrix).toArray(), mw, mh, { w: 256, h: 80, fov: 26, kind: 'int' }); }
    // rétroviseurs latéraux : une glace sur la face arrière de chaque coque de la carrosserie (mêmes cotes que ny_cars.js : buildMirrors)
    { const sp = X.sp, L = X.L, cab = X.cab, mz = cab.cowl - 0.17, cc = L.cabin(mz), ms = sp.mirrorScale || [1, 1, 1], gw = 0.2*ms[0]*0.84, gh = Math.min(0.26, 0.12*ms[1]*0.72);
      for (const sd of [-1, 1]) this._glass([mz - 0.02 - 0.085*ms[2] - 0.004, cc.beltY + 0.085, sd*(cc.beltX + 0.15)], [-Math.cos(0.2), 0.12, -sd*Math.sin(0.2)], gw, gh, { w: 128, h: Math.round(128*gh/gw), fov: 36, kind: sd < 0 ? 'left' : 'right', phi: -sd*0.26 }); }
    if (S.tasbih) this.tasbihAt = [mp[0] + 0.01, mp[1] - 0.025, mp[2] - 0.06];
    { const fk = new Kit(); fk.box(hex('#2fa84f'), 0.004, 0.06, 0.036, 0, -0.06, 0, 0, 0, 0); fk.tube(CREAM, 0.0012, 0.0012, [0, 0, 0], [0, -0.03, 0], 3); this.fresh = fk.merge(); this.freshAt = [mp[0] + 0.01, mp[1] - 0.025, mp[2] + 0.065]; }
  }
  /** garnitures de portières (conducteur, passager, arrière), accoudoirs, poignées, commandes de vitres, haut-parleurs ; montant B et seuils */
  _cabDoors(X) {
    const { S, k, c, bd, bxm, fl, fz, pil, cb, tint, zd } = X, bare = !!S.bare, paint = X.paint, trim = S.trim, ins = S.cloth, acc = X.acc, sill = fl + 0.01;
    const low = bare ? mul(tint, paint ? 0.7 : 0.62) : mul(trim, 1.1), shoulder = bare ? mul(trim, 0.7) : mul(trim, 0.85), pad = mul(trim, 1.5);
    const panel = (s, xl, xr, front, drv) => {
      const z = s*(bxm - 0.05), len = xl - xr, cx = (xl + xr)/2, zi = (o) => z - s*o, top = bd, ys = bare ? 0.2 : 0.3;
      k.box(low, len, top - ys - sill, 0.04, cx, (top - ys + sill)/2, z);                                                                    // carte du bas
      if (!bare) k.box(ins, len - 0.05, 0.14, 0.014, cx, top - 0.23, zi(0.027));                                                              // bande de tissu
      k.box(shoulder, len, 0.15, 0.06, cx, top - 0.075, zi(-0.005));                                                                           // épaulement rembourré
      k.box(mul(shoulder, 0.55), len + 0.02, 0.02, 0.07, cx, top - 0.005, zi(0.0));                                                           // cache du bas de vitre
      k.box(CHR, len, 0.006, 0.012, cx, top + 0.003, zi(0.032));                                                                               // fine baguette chromée
      if (bare) { k.box(mul(tint, 0.85), len, ys - 0.0, 0.03, cx, top - ys/2 - 0.02, z + 0.0); k.box(BLK, len*0.9, 0.04, 0.05, cx, sill + 0.035, zi(0.01)); }   // tôle peinte nue et plinthe en caoutchouc
      // accoudoir + poignée de tirage
      k.box(pad, front ? 0.36 : 0.3, 0.05, 0.1, cx - (front ? 0.02 : 0.0), top - 0.19, zi(0.07)); k.box(mul(pad, 0.7), front ? 0.3 : 0.24, 0.012, 0.075, cx - (front ? 0.02 : 0.0), top - 0.162, zi(0.075));
      k.tube(acc, 0.009, 0.009, [cx - 0.05, top - 0.12, zi(0.05)], [cx + 0.11, top - 0.12, zi(0.05)], 5); for (const dx of [-0.05, 0.11]) k.ball(acc, 0.011, cx + dx, top - 0.12, zi(0.043), 1, 1, 1, 5);
      // poche de portière
      k.box(mul(low, 0.45), len*0.62, 0.12, 0.06, cx - 0.02, top - 0.44, zi(0.03)); k.box(mul(low, 0.7), len*0.62 + 0.02, 0.012, 0.075, cx - 0.02, top - 0.38, zi(0.03));
      // haut-parleur
      if (front) { k.disc(BLK, 0.078, [xl - 0.17, top - 0.56, zi(0.022)], [0, 0, -s], 14, 0.012); k.disc(mul(GRY, 0.7), 0.05, [xl - 0.17, top - 0.56, zi(0.03)], [0, 0, -s], 12, 0.008); k.disc(BLK, 0.018, [xl - 0.17, top - 0.56, zi(0.036)], [0, 0, -s], 8, 0.006); }
      // bouton de verrouillage, commande de vitre (manivelle ou boutons), réglage de rétroviseur
      k.tube(mul(RED, 0.8), 0.006, 0.006, [xr + 0.14, top + 0.0, zi(0.02)], [xr + 0.14, top + 0.045, zi(0.02)], 5);
      if (S.crank) { k.tube(CHR, 0.008, 0.008, [xl - 0.3, top - 0.27, zi(0.03)], [xl - 0.3, top - 0.27, zi(0.11)], 5); k.tube(CHR, 0.006, 0.006, [xl - 0.3, top - 0.27, zi(0.11)], [xl - 0.3, top - 0.35, zi(0.11)], 5); k.ball(BLK, 0.014, xl - 0.3, top - 0.35, zi(0.11), 1, 1, 1, 6); }
      else if (drv || !front) { k.box(mul(pad, 0.7), 0.13, 0.02, 0.07, xl - 0.2, top - 0.17, zi(0.075)); for (let i = 0; i < (drv ? 4 : 2); i++) k.box(i ? GRY : mul(GRY, 1.2), 0.02, 0.01, 0.028, xl - 0.17 + i*0.026 - (drv ? 0.1 : 0.0), top - 0.158, zi(0.075)); }
      if (front && drv) k.ball(BLK, 0.018, xl - 0.08, top - 0.12, zi(0.05), 1, 0.7, 1, 6);
    };
    for (const s of [-1, 1]) {
      const drv = Math.sign(zd) === s;
      panel(s, c - 0.06, pil + 0.04, true, drv);
      if (X.fz < pil - 0.2) panel(s, pil - 0.04, X.fz + 0.02, false, false);
      { const a = cb(c - 0.2); k.quad(mul(S.trim, 0.5), [c - 0.02, bd + 0.0, s*(bxm - 0.07)], [c + 0.0, bd + 0.0, s*(bxm - 0.02)], [c - 0.17, bd + 0.2, s*(bxm - 0.02)], [c - 0.17, bd + 0.2, s*(bxm - 0.07)], [c - 0.1, 1.2, 0]); }   // petit triangle de custode au pied du montant A (pied de rétroviseur)
      k.box(CHR, (c - 0.05) - (X.fz - 0.02), 0.012, 0.045, (c + X.fz)/2 - 0.04, sill + 0.025, s*(bxm - 0.13));                          // seuil de portière
    }
  }
  /** sièges, banquette arrière (ou bancs du sotrama), tapis de sol, console, levier, frein à main, pédales */
  _cabSeats(X) {
    const { S, k, tk, sp, sy, fl, zd, zp, c, dd } = X, sx = sp.interior.seats, sd = sx[0], cov = S.cloth, rug = S.rugc || mul(S.floor, 1.35), x0 = c - dd;
    const seat = (x, z, w, hr, back = true) => {
      k.prism(cov, [[x + 0.05, sy - 0.12], [x + 0.55, sy - 0.12], [x + 0.585, sy - 0.07], [x + 0.57, sy - 0.01], [x + 0.5, sy + 0.01], [x + 0.2, sy - 0.005], [x + 0.05, sy + 0.01]], z - w/2, z + w/2);             // assise
      for (const s of [-1, 1]) k.box(mul(cov, 0.8), 0.46, 0.04, 0.06, x + 0.32, sy + 0.012, z + s*(w/2 - 0.035));                                                                                      // joues d'assise
      if (back) { k.prism(cov, [[x + 0.1, sy + 0.01], [x - 0.04, sy - 0.01], [x - 0.19, sy + 0.52], [x - 0.07, sy + 0.54]], z - w/2, z + w/2);                                                                // dossier incliné
        for (const s of [-1, 1]) k.bar(mul(cov, 0.8), [x + 0.05, sy + 0.08, z + s*(w/2 - 0.04)], [x - 0.09, sy + 0.5, z + s*(w/2 - 0.04)], 0.07, 0.15, [0, 0, 1]); }                                                  // joues de dossier
      if (hr) { const hw = Math.min(0.24, w*0.55); k.box(mul(cov, 0.92), 0.09, 0.2, hw, x - 0.2, sy + 0.66, z, 0, 0, 0.18); for (const s of [-1, 1]) k.tube(CHR, 0.007, 0.007, [x - 0.15, sy + 0.5, z + s*0.06], [x - 0.18, sy + 0.6, z + s*0.06], 5); }
      k.box(DGR, 0.42, 0.045, Math.min(w*0.8, 0.45), x + 0.32, sy - 0.15, z);                                                                                                                              // glissières
    };
    seat(sd, zd, 0.5, true); seat(sd, zp, 0.5, true);
    if (S.seat === 'beads') for (const z of [zd, zp]) { tk.quad(CELL.beads, [sd + 0.1 - 0.0, sy + 0.025, z - 0.21], [sd + 0.1, sy + 0.025, z + 0.21], [sd - 0.065, sy + 0.55, z + 0.21], [sd - 0.065, sy + 0.55, z - 0.21], 0.95); tk.quad(CELL.beads, [sd + 0.2, sy + 0.02, z - 0.21], [sd + 0.2, sy + 0.02, z + 0.21], [sd + 0.52, sy + 0.017, z + 0.21], [sd + 0.52, sy + 0.017, z - 0.21], 0.95); }
    // places des passagers (voir missions/passenger.js Cabin) : repère de la caisse ; x, z = hanche, h = cap du regard (0 = vers l'avant), P = hauteur de la hanche au-dessus du plancher
    { const hp = (y) => y + 0.085 - fl, sl = this.car.paxSlots = [{ k: 'front', x: sd + 0.2, z: zp, h: 0, P: hp(sy), fl }];
      if (X.van) { const P = hp(fl + 0.3825); for (const x of [-0.05, -0.6, -1.15, -1.7]) for (const q of [-1, 1]) sl.push({ k: 'bench', x, z: q*0.8, h: -q*Math.PI/2, P, fl }); }
      else { const r0 = sx.length > 1 ? sx[1] : sx[0] - 0.95; for (const z of [0.38, -0.38, 0]) sl.push({ k: 'rear', x: r0 + 0.2, z, h: 0, P: hp(sy), fl }); } }
    if (X.van) return this._cabVan(X);
    const sr = sx.length > 1 ? sx[1] : sx[0] - 0.95, wb = 2*(X.bxm - 0.12);
    seat(sr, 0, wb*0.96, false); for (const z of [-0.4, 0, 0.4]) { k.box(mul(cov, 0.9), 0.09, 0.2, 0.24, sr - 0.2, sy + 0.66, z, 0, 0, 0.18); }
    k.prism(mul(cov, 0.95), [[sr + 0.1, sy + 0.01], [sr - 0.04, sy - 0.01], [sr - 0.19, sy + 0.52], [sr - 0.07, sy + 0.54]], -wb*0.48, wb*0.48);
    if (S.seat === 'beads') tk.quad(CELL.beads, [sr + 0.1, sy + 0.025, -0.5], [sr + 0.1, sy + 0.025, 0.5], [sr - 0.065, sy + 0.55, 0.5], [sr - 0.065, sy + 0.55, -0.5], 0.95);
    // tablette arrière
    { const a = X.cb(X.rr - 0.25); k.box(mul(S.trim, 0.9), 0.5, 0.03, 2*(a.beltX - 0.12), X.rr - 0.18 - 0.2, a.beltY - 0.04, 0); }
  }
  /** bancs de bois, barres de maintien, tôle nue du minibus (intérieur « à nu » des sotramas de Bamako) */
  _cabVan(X) {
    const { S, k, fl, bd, bxm, tint, sy } = X, wood = hex('#9a6b3a'), wood2 = hex('#7a4f27'), x1 = -2.45, y = fl + 0.36, ceil = X.ceil(0, 0);
    for (const s of [-1, 1]) {
      k.box(wood, 2.5, 0.045, 0.38, -0.95, y, s*0.74); k.box(wood2, 2.5, 0.03, 0.04, -0.95, y - 0.05, s*0.93);                           // banc long le long de la tôle
      for (const x of [0.15, -0.5, -1.2, -1.9]) k.box(DGR, 0.04, y - fl - 0.02, 0.36, x, (y + fl)/2, s*0.74);                            // pieds
      k.box(mul(tint, 0.75), 3.0, bd + 0.2 - fl, 0.03, -1.0, (fl + bd + 0.2)/2, s*(bxm - 0.04));                                          // paroi nue peinte
    }
    for (const z of [-0.55, 0, 0.55]) k.tube(CHR, 0.014, 0.014, [0.3, ceil - 0.1, z], [x1, ceil - 0.1, z], 6);                           // barres de maintien au plafond
    for (const x of [0.2, -0.6, -1.4, -2.2]) for (const z of [-0.55, 0.55]) k.tube(CHR, 0.011, 0.011, [x, ceil - 0.1, z], [x, y + 0.1, z*1.0], 5);
    k.box(mul(S.floor, 1.1), 3.0, 0.03, 2*(bxm - 0.08), -1.0, fl + 0.02, 0);                                                              // plancher
    { const xb = x1 - 0.08, w = 2*(bxm - 0.04), th = 0.05, wy = fl + 0.85;   // portes arrière : panneau bas, montants, linteau, et une vitre ouverte entre les deux (pour voir la rue derrière les passagers)
      k.box(mul(tint, 0.75), th, wy - fl, w, xb, (wy + fl)/2, 0); k.box(mul(tint, 0.9), th, 0.06, w, xb, wy, 0, 0, 0, 0); k.box(mul(tint, 0.75), th, ceil - wy - 0.55, w, xb, (ceil + wy + 0.55)/2, 0);
      for (const z of [-w/2 + 0.05, 0, w/2 - 0.05]) k.box(mul(tint, 0.85), th*1.4, 0.58, 0.06, xb, wy + 0.29, z); }
  }
  /** plancher, tunnel / console centrale avec levier de vitesses, frein à main, porte-gobelets, pédales, tapis */
  _cabFloor(X) {
    const { S, k, c, dd, fl, sy, zd, zp, bxm, B, sp } = X, sx = sp.interior.seats, sd = sx[0], x0 = c - dd, ct = sy + 0.12, cc = mul(S.trim, 1.25), rug = S.rugc || mul(S.floor, 1.5), xr = X.van ? -0.3 : X.fz - 0.05;
    k.box(S.floor, x0 + 0.34 - xr, 0.03, 2*(bxm - 0.1), (x0 + 0.34 + xr)/2, fl + 0.01, 0);                                           // plancher
    for (const z of [zd, zp]) k.box(rug, 0.7, 0.012, 0.42, x0 + 0.65 - (X.van ? 0.1 : 0.0), fl + 0.03, z);                              // tapis de sol
    k.box(mul(rug, 0.7), 0.16, 0.012, 0.16, x0 + 0.56, fl + 0.036, zd + 0.02);                                                          // patin sous le talon du conducteur
    // tunnel + console (profil de côté, 0,30 m de large)
    k.prism(cc, [[x0 + 0.2, fl + 0.02], [x0 + 0.3, ct - 0.02], [x0 + 0.34, ct], [sd + 0.45, ct], [sd + 0.45, fl + 0.02]], -0.15, 0.15);
    k.box(mul(cc, 0.6), 0.32, 0.01, 0.3, x0 + 0.62, ct + 0.003, 0);                                                                       // plaque de finition
    const gx = x0 + 0.55, gz = 0;
    k.tube(DGR, 0.018, 0.026, [gx, ct, gz], [gx, ct + 0.03, gz], 8); k.tube(mul(GRY, 1.1), 0.013, 0.01, [gx, ct + 0.02, gz], [gx - 0.04, ct + 0.2, gz], 6); k.ball(BLK, 0.027, gx - 0.043, ct + 0.22, gz, 1, 1.25, 1, 7);   // soufflet, tige, pommeau
    for (const z of [-0.07, 0.07]) { k.disc(BLK, 0.035, [x0 + 0.9, ct + 0.004, z], [0, 1, 0], 10, 0.006); k.disc(DGR, 0.04, [x0 + 0.9, ct + 0.001, z], [0, 1, 0], 10, 0.004); }     // porte-gobelets
    { const hb = Math.sign(zd)*-0.09 + 0.0; k.tube(GRY, 0.012, 0.012, [x0 + 0.86, ct - 0.01, 0.1], [x0 + 0.99, ct + 0.14, 0.1], 5); k.box(BLK, 0.04, 0.03, 0.035, x0 + 1.0, ct + 0.15, 0.1); }   // frein à main
    k.box(mul(cc, 0.7), 0.3, 0.05, 0.28, sd + 0.3, ct + 0.025, 0);                                                                         // accoudoir central
    // pédales
    for (const [z, w, col] of [[zd - 0.2, 0.07, DGR], [zd + 0.01, 0.07, DGR], [zd + 0.2, 0.05, GRY]]) { k.bar(col, [x0 + 0.38, fl + 0.34, z], [x0 + 0.46, fl + 0.12, z], w, 0.016, [0, 0, 1]); k.box(BLK, 0.01, 0.003, w*0.9, x0 + 0.37, fl + 0.34, z); }
  }
  /** détails locaux : tapis de planche de bord du taxi, peluche, chapelet (placé par _finish), fils sous la planche, fissure du pare-brise */
  _cabLocal(X) {
    const { S, k, tk, c, B, W, dd, zd, zp, fl } = X, x0 = c - dd, top = B + 0.022;
    if (S.rug) { const cols = [hex('#7a1f16'), hex('#c8922c'), hex('#1d6b3a'), hex('#141414'), hex('#a8361f'), hex('#1b3b6b')], nz = 14, w = 2*(W - 0.1)/nz, gs = S.gsize || 0.15;
      for (let i = 0; i < nz; i++) { const z = -(W - 0.1) + w*(i + 0.5), inPod = Math.abs(z - zd) < gs*1.2 + 0.01, xa = inPod ? x0 + 0.29 : x0 + 0.05, xb = c - 0.05; k.box(cols[i % cols.length], xb - xa, 0.012, w, (xa + xb)/2, top + 0.005, z); }
      k.box(hex('#d8c9a0'), 0.012, 0.016, 2*(W - 0.1), c - 0.04, top + 0.007, 0); }                                                    // tapis (taxi)
    if (S.toy) { const t = [c - 0.3, top + 0.012, zp*0.7], bw = hex('#a46a3c'), bl = hex('#d9a441'); k.ball(bw, 0.04, t[0], t[1] + 0.03, t[2], 1, 1.1, 1, 7); k.ball(bw, 0.03, t[0], t[1] + 0.085, t[2], 1, 1, 1, 7); k.ball(bw, 0.012, t[0], t[1] + 0.11, t[2] - 0.022, 1, 1, 1, 5); k.ball(bw, 0.012, t[0], t[1] + 0.11, t[2] + 0.022, 1, 1, 1, 5);
      k.ball(bl, 0.012, t[0] - 0.026, t[1] + 0.082, t[2], 1, 1, 1, 5); k.ball(BLK, 0.004, t[0] - 0.03, t[1] + 0.09, t[2] - 0.01, 1, 1, 1, 4); k.ball(BLK, 0.004, t[0] - 0.03, t[1] + 0.09, t[2] + 0.01, 1, 1, 1, 4); for (const s of [-1, 1]) k.ball(bw, 0.014, t[0], t[1] + 0.035, t[2] + s*0.048, 1, 1, 1, 5); }   // petite peluche sur la planche (taxi)
    if (S.wires) for (const [z, col] of [[zd + 0.18, RED], [zd + 0.21, YEL], [zd + 0.24, BLK]]) k.tube(col, 0.004, 0.004, [x0 + 0.1, B - 0.3, z], [x0 + 0.2, B - 0.46, z + 0.01], 3);   // fils qui pendent sous la planche
    if (S.crack) { const gy = (x) => X.b + (c - x)/(c - X.rf)*(X.rtop - X.b), x = c - 0.34, o = 0.012, p = [[0.55, 0], [0.4, 0.07], [0.31, 0.13], [0.2, 0.15], [0.12, 0.2]]; let a = [x, gy(x) + o, 0.55]; for (const [dz, dy] of [[-0.12, 0.06], [-0.1, -0.03], [-0.13, 0.05], [-0.09, 0.02]]) { const x2 = a[0] - dy*0.7, z2 = a[2] + dz; k.bar(mul(CREAM, 0.95), a, [x2, gy(x2) + o, z2], 0.004, 0.004, [1, 0, 0]); a = [x2, gy(x2) + o, z2]; } }   // fissure du pare-brise (taxi)
  }

  // ======================= camion =======================
  _buildTruck() {
    const S = this.S, k = new Kit(), tk = new TexKit(), tint = this.tint, eye = S.eye, zd = eye[2], zp = -zd, kb = this.kb = new Kit(), E = new THREE.Vector3(...eye);
    // Habitacle d'un camion à capot (type Mercedes / Renault ancien) : planche de tôle peinte de la couleur du camion, bloc d'instruments au-dessus du volant, volant incliné, siège large, tunnel, levier long.
    // Repère du camion : cabine de x = 1,32 (paroi arrière) à 2,5 (bas du pare-brise), z = ±0,965, plancher y = 1,10, ceinture 1,78, pavillon 2,41 (le pavillon de la caisse est coupé en vue cabine : le ciel de toit est ici).
    const DCOL = mul(tint, 0.82), DD = mul(DCOL, 0.6), TR = hex('#3b2f27'), TR2 = hex('#54432f'), FLR = hex('#232120'), CLO = hex('#55402e'), CLO2 = hex('#c9a55f'), PAD = hex('#161617'), pc = hex('#2f2822'), cm = hex('#b9b090');
    const X0 = 1.318, X1 = 2.5, ZW = 0.965, FL = 1.1, BELT = 1.78, ZT = [2.4, 2.41];
    const P = (t, z, o = 0.018) => [2.5 - 0.12*t - o, 1.78 + 0.6*t, z];   // point du pare-brise (t : 0 bas, 1 haut), côté habitacle
    // plancher, tunnel de boîte, tablier, paroi arrière avec couchette (matelas replié rayé)
    k.box(FLR, X1 - X0, 0.02, 2*ZW, (X0 + X1)/2, FL + 0.006, 0); k.box(mul(FLR, 1.35), 0.6, 0.15, 0.36, 2.12, FL + 0.08, 0); k.box(DD, 0.04, 0.55, 2*ZW, 2.44, FL + 0.29, 0);
    k.box(TR, 0.03, 1.3, 2*ZW, X0 + 0.012, 1.75, 0); k.box(hex('#2b4a74'), 0.07, 0.42, 1.5, X0 + 0.06, 2.17, 0); for (const z of [-0.55, -0.18, 0.18, 0.55]) k.box(hex('#d6cdb4'), 0.072, 0.42, 0.1, X0 + 0.061, 2.17, z); k.box(CLO2, 0.075, 0.03, 1.52, X0 + 0.062, 2.17, 0);
    // montants, traverses, longerons et vitre : trim sombre qui recouvre l'intérieur de la tôle
    for (const s of [-1, 1]) {
      k.box(pc, 0.17, 0.68, 0.12, 2.41, 2.08, s*0.98, 0, 0, 0.19); k.box(pc, 0.14, 0.67, 0.16, 1.4, 2.115, s*0.98);   // habillage des montants de la caisse (avant incliné, arrière)
      k.bar(pc, [2.488, BELT, s*0.925], [2.4, 2.385, s*0.955], 0.1, 0.07, [0, 0, 1]); k.bar(mul(pc, 0.6), [2.486, BELT, s*0.872], [2.397, 2.385, s*0.905], 0.014, 0.06, [0, 0, 1]);   // montant A + joint du pare-brise
      k.bar(pc, [1.4, BELT, s*0.95], [1.4, 2.4, s*0.955], 0.1, 0.05, [0, 0, 1]); k.bar(pc, [2.42, 2.392, s*0.955], [1.34, 2.405, s*0.955], 0.08, 0.05, [0, 0, 1]); k.bar(mul(TR2, 1.3), [1.36, 1.793, s*0.945], [2.46, 1.793, s*0.945], 0.08, 0.035, [0, 0, 1]);   // montant arrière de vitre, longeron, bas de vitre
      k.box(TR2, 1.03, 0.62, 0.03, 1.98, 1.4, s*ZW); k.box(mul(TR2, 1.25), 1.03, 0.07, 0.05, 1.98, 1.745, s*(ZW - 0.01));   // garniture de portière + liseré haut
      k.box(mul(TR2, 1.15), 0.42, 0.06, 0.1, 1.95, 1.56, s*(ZW - 0.06)); k.box(TR, 0.5, 0.13, 0.05, 1.95, 1.27, s*(ZW - 0.035));   // accoudoir, vide-poche
      k.box(CHR, 0.12, 0.012, 0.012, 1.62, 1.668, s*(ZW - 0.045)); k.box(mul(TR, 0.6), 0.18, 0.05, 0.02, 1.66, 1.668, s*(ZW - 0.03));   // poignée de portière + platine
      k.tube(DGR, 0.006, 0.006, [2.12, 1.52, s*(ZW - 0.03)], [2.12, 1.52, s*(ZW - 0.1)], 5); k.tube(DGR, 0.008, 0.008, [2.12, 1.52, s*(ZW - 0.1)], [2.07, 1.5, s*(ZW - 0.1)], 5); k.ball(BLK, 0.014, 2.07, 1.5, s*(ZW - 0.1), 1, 1, 1, 5);   // lève-vitre à manivelle
      k.tube(CHR, 0.005, 0.005, [1.56, 1.78, s*(ZW - 0.045)], [1.56, 1.85, s*(ZW - 0.045)], 4); k.ball(RED, 0.011, 1.56, 1.855, s*(ZW - 0.045), 1, 1, 1, 5);   // bouton de verrouillage
    }
    k.bar(pc, [2.4, 2.388, -0.955], [2.4, 2.388, 0.955], 0.1, 0.05, [1, 0, 0]); k.bar(pc, [1.34, 2.405, -0.955], [1.34, 2.405, 0.955], 0.09, 0.04, [1, 0, 0]);   // traverses haute et arrière
    // ciel de toit (non éclairé), pare-soleil rabattus, plafonnier
    { const rows = []; for (let i = 0; i <= 5; i++) { const x = 2.39 - 1.05*i/5, row = []; for (let j = 0; j <= 6; j++) row.push([x, 2.398 + (2.39 - x)*0.012, -0.95 + 1.9*j/6]); rows.push(row); } kb.surf((i, j) => mul(cm, 1.02 - 0.16*Math.abs(j - 3)/3 - 0.1*i/5), rows, [1.9, 1.5, 0]); }
    for (const z of [zd, zp]) { kb.bar(mul(cm, 0.8), [2.34, 2.372, z], [2.2, 2.376, z], 0.3, 0.016, [0, 0, 1]); kb.box(mul(cm, 0.5), 0.15, 0.004, 0.02, 2.27, 2.362, z); }
    kb.box(CREAM, 0.1, 0.012, 0.16, 1.85, 2.402, 0);
    // bande de pare-brise (vert-jaune-rouge du drapeau du Mali, comme sur les camions peints) + franges qui pendent
    for (const [t0, t1, c] of [[0.925, 0.95, GRN], [0.95, 0.975, YEL], [0.975, 1.0, RED]]) k.quad(c, P(t0, -0.86, 0.02), P(t0, 0.86, 0.02), P(t1, 0.86, 0.02), P(t1, -0.86, 0.02), [1.9, 2.1, 0]);
    for (let i = 0; i < 15; i++) { const z = -0.8 + i*0.114, p = P(0.925, z, 0.03); k.tube([GRN, YEL, RED][i % 3], 0.003, 0.003, p, [p[0], p[1] - 0.04, p[2]], 3); k.ball([GRN, YEL, RED][i % 3], 0.009, p[0], p[1] - 0.045, p[2], 1, 1, 1, 5); }
    // planche de bord en couches : dessus (tôle peinte) + sous-main noir, lèvre, tablier, boîte à gants, façade centrale
    k.box(DCOL, 0.32, 0.075, 1.9, 2.34, 1.8125, 0); k.box(PAD, 0.24, 0.01, 1.84, 2.38, 1.857, 0); k.box(mul(DCOL, 0.78), 0.03, 0.17, 1.9, 2.185, 1.69, 0);
    for (const z of [-0.45, 0.45]) { k.box(BLK, 0.1, 0.006, 0.34, 2.42, 1.86, z); for (let i = 0; i < 4; i++) k.box(mul(PAD, 2), 0.005, 0.004, 0.32, 2.44 - i*0.022, 1.863, z); }   // grilles de dégivrage
    k.box(mul(DCOL, 0.9), 0.3, 0.32, 0.72, 2.25, 1.62, 0.5); k.box(mul(DCOL, 0.7), 0.012, 0.012, 0.7, 2.098, 1.6, 0.5); k.box(CHR, 0.02, 0.025, 0.1, 2.095, 1.665, 0.5); k.box(mul(DCOL, 0.55), 0.012, 0.3, 0.012, 2.098, 1.62, 0.14);   // boîte à gants (porte, joint, poignée)
    for (const s of [-1, 1]) k.tube(CHR, 0.011, 0.011, [2.25, 1.86, 0.62 + s*0.2], [2.25, 1.93, 0.62 + s*0.2], 5); k.tube(CHR, 0.011, 0.011, [2.25, 1.93, 0.42], [2.25, 1.93, 0.82], 5);   // poignée de maintien du passager
    k.box(DD, 0.03, 0.1, 0.3, 2.175, 1.66, 0.0); k.box(hex('#9bb86a'), 0.004, 0.025, 0.11, 2.158, 1.675, -0.05); for (const z of [-0.1, 0.1]) k.disc(CHR, 0.016, [2.155, 1.64, z], [-1, 0, 0], 8, 0.014);   // autoradio : cadran vert, deux boutons
    for (const z of [-0.12, 0.14]) { k.disc(BLK, 0.042, [2.178, 1.745, z], [-1, 0, 0], 10, 0.012); for (const dy of [-0.016, 0, 0.016]) k.box(mul(PAD, 2.5), 0.006, 0.004, 0.06, 2.172, 1.745 + dy, z); }   // bouches d'aération rondes
    k.box(DD, 0.05, 0.05, 0.1, 2.17, 1.585, 0.0); k.disc(DGR, 0.012, [2.145, 1.585, 0.04], [-1, 0, 0], 8, 0.01);   // cendrier, prise 12 V
    for (let i = 0; i < 5; i++) { k.box([RED, BLK, YEL, BLK, GRN][i], 0.02, 0.032, 0.026, 2.17, 1.655, -0.93 + i*0.045); }   // interrupteurs à bascule sous la lèvre (côté chauffeur)
    k.box(CHR, 0.012, 0.03, 0.02, 2.172, 1.655, -0.2); k.tube(DGR, 0.012, 0.012, [2.18, 1.66, -0.2], [2.155, 1.66, -0.2], 5); k.box(RED, 0.01, 0.025, 0.012, 2.15, 1.655, -0.2);   // contact à clé
    // bloc d'instruments devant le conducteur : carter peint, visière, grand compteur piloté par la vitesse + 4 manomètres
    k.box(DCOL, 0.14, 0.19, 0.86, 2.4, 1.945, zd); k.box(PAD, 0.18, 0.02, 0.9, 2.385, 2.05, zd); k.box(mul(DCOL, 0.7), 0.03, 0.03, 0.86, 2.325, 1.842, zd); k.box(hex('#18181a'), 0.012, 0.15, 0.82, 2.327, 1.935, zd);
    this._lampsAndNeedle([2.314, 1.935, zd], 0.14, S.gauge, true);
    { const gg = (z, y, a, c) => { const p = new THREE.Vector3(2.314, y, z), n = E.clone().sub(p).normalize(), r = new THREE.Vector3().crossVectors(Y, n).normalize(), u = new THREE.Vector3().crossVectors(n, r);
        k.disc(BLK, 0.04, [p.x, p.y, p.z], [n.x, n.y, n.z], 12, 0.012); const f = p.clone().addScaledVector(n, 0.007); k.disc(CREAM, 0.033, [f.x, f.y, f.z], [n.x, n.y, n.z], 12, 0.004);
        const e = f.clone().addScaledVector(n, 0.004).addScaledVector(r, Math.sin(a)*0.027).addScaledVector(u, Math.cos(a)*0.027), o = f.clone().addScaledVector(n, 0.004); k.tube(c, 0.0022, 0.0015, [o.x, o.y, o.z], [e.x, e.y, e.z], 3); k.ball(DGR, 0.005, o.x, o.y, o.z, 1, 1, 1, 5); };
      gg(zd - 0.17, 1.935, -0.7, RED); gg(zd - 0.3, 1.935, 0.4, RED); gg(zd + 0.17, 1.935, 0.9, RED); gg(zd + 0.3, 1.935, -0.3, RED); }   // pression d'huile, température, carburant, pression d'air
    // colonne de direction (gaine noire), manettes de clignotants et d'essuie-glaces
    k.tube(BLK, 0.034, 0.05, [2.12, 1.865, zd], [2.26, 1.62, zd], 8); k.ball(mul(DD, 0.8), 0.07, 2.19, 1.725, zd, 0.4, 1, 1.4, 7); k.tube(BLK, 0.006, 0.006, [2.15, 1.8, zd], [2.07, 1.8, zd - 0.17], 4); k.ball(BLK, 0.012, 2.07, 1.8, zd - 0.17, 1, 1, 1, 5); k.tube(BLK, 0.006, 0.006, [2.15, 1.8, zd], [2.07, 1.8, zd + 0.15], 4);
    // pédales (embrayage, frein, accélérateur) et repose-pied
    for (const [dz, w, a] of [[-0.14, 0.09, 0.5], [0.0, 0.09, 0.5], [0.15, 0.05, 0.75]]) { k.box(BLK, 0.02, 0.13, w, 2.34, FL + 0.17, zd + dz, 0, 0, -a); k.tube(DGR, 0.008, 0.008, [2.38, FL + 0.3, zd + dz], [2.42, 1.5, zd + dz], 4); }
    k.box(GRY, 0.2, 0.012, 0.2, 2.28, FL + 0.014, zd - 0.34, 0, 0, 0);
    // levier de vitesses long (soufflet de caoutchouc, tige coudée, boule noire), levier de frein à main côté portière, levier d'accessoire
    k.tube(BLK, 0.07, 0.03, [2.04, FL + 0.1, -0.13], [2.01, 1.46, -0.13], 8); k.tube(DGR, 0.014, 0.012, [2.01, 1.46, -0.13], [1.97, 1.72, -0.13], 6); k.tube(DGR, 0.012, 0.012, [1.97, 1.72, -0.13], [1.89, 1.93, -0.13], 6); k.ball(BLK, 0.034, 1.88, 1.96, -0.13, 1, 1.15, 1, 7); k.box(mul(CREAM, 0.9), 0.025, 0.002, 0.025, 1.88, 1.985, -0.13);
    k.tube(DGR, 0.013, 0.012, [1.96, FL + 0.05, -0.84], [1.8, 1.55, -0.84], 6); k.tube(BLK, 0.022, 0.02, [1.82, 1.5, -0.84], [1.78, 1.62, -0.84], 6); k.tube(GRY, 0.01, 0.01, [2.0, 1.4, 0.15], [2.04, 1.66, 0.15], 5); k.ball(RED, 0.022, 2.045, 1.68, 0.15, 1, 1, 1, 6);
    // sièges larges conducteur et passager : assise, dossier incliné, appuie-tête, bourrelets, tapis tissé sur l'assise
    for (const z of [zd, zp]) {
      const x = 1.42, ys = 1.42, w = 0.52;
      k.prism(CLO, [[x + 0.05, ys - 0.3], [x + 0.55, ys - 0.3], [x + 0.58, ys - 0.12], [x + 0.53, ys - 0.01], [x + 0.2, ys - 0.01], [x + 0.05, ys + 0.01]], z - w/2, z + w/2);
      for (const s of [-1, 1]) k.box(mul(CLO, 0.8), 0.46, 0.04, 0.06, x + 0.33, ys + 0.012, z + s*(w/2 - 0.035));
      k.box(CLO2, 0.38, 0.008, 0.3, x + 0.3, ys + 0.006, z); for (const dz of [-0.1, 0, 0.1]) k.box(RED, 0.38, 0.009, 0.02, x + 0.3, ys + 0.007, z + dz);
      k.prism(CLO, [[x + 0.1, ys], [x - 0.04, ys - 0.02], [x - 0.19, ys + 0.64], [x - 0.05, ys + 0.67]], z - w/2, z + w/2);
      for (const s of [-1, 1]) k.bar(mul(CLO, 0.8), [x + 0.05, ys + 0.08, z + s*(w/2 - 0.04)], [x - 0.09, ys + 0.6, z + s*(w/2 - 0.04)], 0.07, 0.15, [0, 0, 1]);
      k.box(mul(CLO, 0.92), 0.09, 0.2, 0.24, x - 0.2, ys + 0.82, z, 0, 0, 0.18); for (const s of [-1, 1]) k.tube(CHR, 0.007, 0.007, [x - 0.15, ys + 0.62, z + s*0.06], [x - 0.18, ys + 0.72, z + s*0.06], 5);
      k.box(BLK, 0.46, 0.14, 0.4, x + 0.3, ys - 0.37, z);   // coulisse / soufflet de suspension du siège
    }
    // rétroviseurs sur bras : glaces vivantes (js/mirrors.js) dans un boîtier fixé aux bras de la cabine, orientées vers le chauffeur
    for (const sd of [-1, 1]) { const mp = [2.34, 2.06, 1.21*sd], th = -sd*Math.atan(0.35); k.box(hex('#26262a'), 0.03, 0.36, 0.23, mp[0] + 0.022, mp[1], mp[2], 0, th, 0); k.box(BLK, 0.04, 0.04, 0.04, 2.39, mp[1], 1.12*sd);
      this._glass(mp, [-1, 0.12, -sd*0.35], 0.19, 0.3, { w: 128, h: 192, fov: 40, kind: sd < 0 ? 'left' : 'right', phi: -sd*0.2 }); }
    // drapeau du Mali sur la planche, chapelet suspendu en haut du pare-brise
    { const fx = 2.3, fz = 0.28; k.tube(CHR, 0.005, 0.005, [fx, 1.86, fz], [fx, 2.08, fz], 4); for (let i = 0; i < 3; i++) k.box([GRN, YEL, RED][i], 0.003, 0.09, 0.04, fx, 2.035, fz + 0.02 + i*0.04); }
    this.tasbihAt = [2.34, 2.33, zd + 0.3];
    this._wheel({ c: S.wc, r: S.wr, n: S.n, rim: S.rim, spokes: [-Math.PI/2, Math.PI/2, Math.PI], hub: 0.06, cap: hex('#40404a'), tube: 0.021 });
    this._cabGlass({ S, c: 2.5, b: 1.78, rf: 2.38, rtop: 2.38, bx: 1.03, rail: 1.03, cb: () => ({ beltY: 1.78, beltX: 1.04, railY: 2.38, railX: 1.04 }), pil: 1.45, rr: 1.3, van: true, wl: 0.62, pz: [-0.55, 0.22] });
    { const hp = 1.42 + 0.085 - 1.1; this.car.paxSlots = [{ k: 'front', x: 1.62, z: zp, h: 0, P: hp, fl: 1.1 }]; }   // place du passager (pas de client dans les missions du camion, mais la place existe)
    this._finish(k, tk);
  }

  // ======================= moto Jakarta / katakatani =======================
  _buildBike() {
    const S = this.S, K = this.car.K, st = K.steer, k = new Kit(), tk = new TexKit(), eye = S.eye, bar = new Kit(), tint = this.tint;
    this.gp = S.gp; this._lampsAndNeedle(S.gp, 0.105, S.gauge, 'in');   // témoins (clignotants, feux, frein) dans le cadran
    { const g = new THREE.CylinderGeometry(0.062, 0.066, 0.05, 14); g.rotateX(Math.PI/2); g.translate(0, 0, -0.03); const o = new THREE.Object3D(); o.position.set(...S.gp); o.lookAt(new THREE.Vector3(...eye)); o.updateMatrix(); g.applyMatrix4(o.matrix); k.add(g, BLK);   // boîtier du compteur (noir, bague chromée)
      const r = new THREE.TorusGeometry(0.064, 0.005, 5, 18); r.translate(0, 0, -0.004); r.applyMatrix4(o.matrix); k.add(r, CHR); }
    // guidon (dans le repère du pivot de direction, pour tourner avec la direction)
    const P = st.pos, gz = S.grip, bk = bar;
    bk.tube(CHR, 0.0125, 0.0125, [0, 0, -gz - 0.02], [0, 0, gz + 0.02], 8);
    for (const s of [-1, 1]) {
      bk.tube(BLK, 0.021, 0.02, [-0.01, 0.002, s*(gz - 0.075)], [-0.02, 0.006, s*(gz + 0.055)], 8);                     // poignée caoutchouc
      bk.tube(CHR, 0.0085, 0.006, [0.035, -0.01, s*(gz - 0.06)], [0.14, -0.02, s*(gz - 0.12)], 5); bk.ball(BLK, 0.0125, 0.145, -0.021, s*(gz - 0.123), 1, 1, 1, 5);   // levier de frein (frein avant à droite, arrière à gauche) et sa boule
      bk.box(BLK, 0.045, 0.032, 0.05, 0.015, -0.004, s*(gz - 0.1)); bk.ball(CHR, 0.013, -0.02, 0.006, s*(gz + 0.064), 1, 1, 1, 6);   // support de levier, embout chromé
      bk.box(BLK, 0.056, 0.034, 0.062, -0.005, 0.026, s*(gz - 0.175)); for (let i = 0; i < 2; i++) bk.box(s < 0 ? [[1, 0.55, 0.1], [0.9, 0.9, 0.9]][i] : [[0.9, 0.12, 0.1], BLK][i], 0.014, 0.01, 0.02, -0.008, 0.047, s*(gz - 0.162 - i*0.026));   // commodo : clignotants et klaxon à gauche, démarreur et coupe-circuit à droite
      { const cz = S.cz || 0.15; bk.tube(BLK, 0.0035, 0.0035, [0.03, 0.002, s*(gz - 0.125)], [0.055, 0.025, s*(gz - 0.215)], 4); bk.tube(BLK, 0.0035, 0.0035, [0.055, 0.025, s*(gz - 0.215)], [0.07, -0.03, s*cz], 4); bk.tube(BLK, 0.0035, 0.0035, [0.04, -0.002, s*(gz - 0.12)], [0.075, -0.015, s*(gz - 0.25)], 4); bk.tube(BLK, 0.0035, 0.0035, [0.075, -0.015, s*(gz - 0.25)], [0.085, -0.04, s*(cz - 0.02)], 4); }   // câbles de frein
      bk.tube(DGR, 0.006, 0.006, [0.02, 0.01, s*(gz - 0.12)], [-0.02, 0.15, s*(gz - 0.07)], 4);                             // tige de rétroviseur
      bk.ball(DGR, 0.042, -0.01, 0.17, s*(gz - 0.06), 0.34, 1, 1.25, 8);    // rétroviseur rond (coque sombre, glace claire)
    }
    if (S.key) { const [kx, ky, kz] = S.key; k.disc(CHR, 0.02, [kx, ky, kz], [0, 1, 0], 10, 0.008); k.disc(BLK, 0.012, [kx, ky + 0.005, kz], [0, 1, 0], 8, 0.006); k.box(CHR, 0.04, 0.004, 0.011, kx - 0.016, ky + 0.01, kz); k.box(RED, 0.017, 0.009, 0.022, kx - 0.04, ky + 0.01, kz); k.box(CHR, 0.008, 0.006, 0.01, kx - 0.05, ky + 0.01, kz); }   // contact : clé à tête de caoutchouc rouge
    if (S.cz && S.cz > 0.12) { k.box(CHR, 0.012, 0.012, 0.27, 0.385, 1.122, 0, 0, 0, 0.3); k.box(BLK, 0.008, 0.01, 0.27, 0.378, 1.106, 0, 0, 0, 0.3); }   // jonc chromé du cache de tête (moto)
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
    this.main = this._mesh(k.merge(), this.mLit); this.tex = this._mesh(tk.geo(), this.mTex); if (this.kb && this.kb.l.length) this.ceilMesh = this._mesh(this.kb.merge(), this.mCeil);   // kb : surfaces tournées vers le bas (ciel de toit, pare-soleil), non éclairées (sinon la lumière du sol les rend brunes)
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
    if (this.car.cabin) this.car.cabin.sync(on);   // passagers assis (missions) : visibles seulement en vue cabine, calés sur la caisse
    if (!on) return;
    const p = this.p, cam = o.camera; this.root.position.copy(cam.position); if (this.car.cabClip) this.car.cabClip.constant = p.y + this.eye[1] + 0.05;   // camion : plan de coupe du pavillon (y monde)
    if (this.car.parts) this.car.parts.getWorldQuaternion(this.root.quaternion);   // l'habitacle prend exactement l'orientation de la caisse (cap + tangage + roulis + suspension, y compris l'inclinaison de la moto) : il ne peut plus se décaler du capot
    else this.root.rotation.set(0, -p.yaw, 0);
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
    if (Math.abs(night - this.night) > 0.02 || this._k < 0) { this.night = night; this._k = 1; this.mLit.emissive.setRGB(1, 0.95, 0.88).multiplyScalar(0.035*(1 - night)).add(_w.setRGB(1, 0.62, 0.3).multiplyScalar(0.07*night)); this.mTex.color.setScalar(0.86 + 0.4*night); this.mCeil.color.setScalar(1 - 0.82*night); }
    if (this.wipers) this._glassUpdate(dt, o, cam);
    // chapelet et désodorisant : pendule (accélération latérale et longitudinale)
    if (this.tasbih) { const S = this.sw, lat = cl(p.vf*p.vf*Math.tan(p.steer)/Math.max(p.K.wb, 1.2), -9, 9), lon = cl(p.vf - (this._pvf ?? p.vf), -1, 1)/Math.max(dt, 1e-3); this._pvf = p.vf;
      const tgt = cl(lat*0.035, -0.7, 0.7), tgb = cl(-lon*0.012, -0.5, 0.5), h = Math.min(dt, 0.033); S.v += ((tgt - S.a)*70 - S.v*5)*h; S.a += S.v*h; S.w += ((tgb - S.b)*70 - S.w*5)*h; S.b += S.w*h;
      this.tasbih.rotation.set(S.a + Math.sin(performance.now()/900)*0.01, 0, S.b); if (this.freshG) this.freshG.rotation.set(-S.a*0.8, 0.4*Math.sin(performance.now()/1300), -S.b); }
  }
  /** vitres et essuie-glaces à chaque image : reflet selon le regard, balayage selon la pluie (o.rain 0..1), gouttes accumulées puis effacées par le balai */
  _glassUpdate(dt, o, cam) {
    const R = o.rain || 0, w = this.wst, night = this.night, T = this.wTmax, wet = R > 0.04;
    _q.copy(this.root.quaternion).invert().multiply(cam.quaternion); _e.setFromQuaternion(_q, 'YXZ'); const rf = this.glassTex[1]; rf.offset.set(-_e.y*0.5 + 0.12, _e.x*0.35); this.mRefl.opacity = (1 - 0.6*night)*(1 - 0.45*R);   // reflet : glisse quand on tourne la tête
    const pause = R >= 0.6 ? 0 : 4.5 - 4.2*cl((R - 0.05)/0.55, 0, 1), per = 2.0 - 1.3*cl((R - 0.2)/0.8, 0, 1);   // pluie faible : lent avec pause ; orage : rapide, sans pause
    if (w.hold > 0) { w.hold -= dt; if (w.hold <= 0 && wet) { w.active = true; w.s = 0; } } else if (!w.active && wet) { w.active = true; w.s = 0; }
    let up = true; if (w.active) { w.s += dt/per; up = w.s < 0.5; if (w.s >= 1) { w.s = 0; w.active = false; if (wet) { if (pause > 0) w.hold = pause; else w.active = true; } } }
    const th = w.active ? T*(0.5 - 0.5*Math.cos(w.s*6.2832)) : 0; w.th = th; for (const r of this.wipers) r.rotation.z = th;
    const gr = wet ? dt*0.2 : 0, cap = Math.min(1, R*1.15), dry = wet ? 0 : dt*0.08; let any = 0;
    for (let i = 0; i < 64; i++) { let v = this.bw[i]; v = wet ? Math.min(cap, v + gr) : Math.max(0, v - dry); if (w.active) { const f = (i & 31)/31*T; if (up ? f <= th : f >= th) v = 0; } this.bw[i] = v; this.bwU[i] = Math.round(v*255); any += v; }
    this.gw = wet ? Math.min(cap, this.gw + gr) : Math.max(0, this.gw - dry); this.dropU.uW.value.z = this.gw; this.glassTex[3].needsUpdate = true; this.dropMesh.visible = this.gw > 0.004 || any > 0.05;
  }
  dispose() { this.on = false; if (this.mirrors) this.mirrors.dispose(); this.car.setCockpit(false); this.root.removeFromParent(); for (const g of this.geos) g.dispose(); for (const m of [this.mLit, this.mBas, this.mTex, this.mCeil, this.mGlass, this.mRefl, this.mDrop]) if (m) m.dispose(); if (this.glassTex) for (const t of this.glassTex) t.dispose(); }
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _w = new THREE.Color();
