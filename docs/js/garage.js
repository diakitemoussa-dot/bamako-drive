// Garage : vitrine 3D du véhicule (second petit rendu, actif seulement pendant l'étape « Véhicule »)
import * as THREE from 'three';
import { CarMesh, BODY_COLORS } from './vehicles.js';

export class Garage {
  constructor(canvas, models) { this.cv = canvas; this.models = models; this.on = false; this.yaw = Math.PI + 0.65; this.idle = 0; this.car = null; this.kind = null; this.drag = null; this.r = null; this._n = 0; }
  init() {
    const r = this.r = new THREE.WebGLRenderer({ canvas: this.cv, antialias: true, alpha: true }); r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.setClearColor(0x000000, 0);
    const s = this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
    s.add(new THREE.HemisphereLight(0xf8f3ea, 0x55415d, 1.25)); const d = new THREE.DirectionalLight(0xfff0cf, 2.4); d.position.set(5, 8, 4); s.add(d); const d2 = new THREE.DirectionalLight(0xc3a5c7, 0.9); d2.position.set(-6, 3, -5); s.add(d2);
    this.stage = new THREE.Group(); s.add(this.stage);
    this.disc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.04, 0.14, 56), new THREE.MeshLambertMaterial({ color: 0x6a5174 })); this.disc.position.y = -0.07; this.stage.add(this.disc);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.018, 8, 80), new THREE.MeshBasicMaterial({ color: 0xf9d58b })); this.ring.rotation.x = Math.PI/2; this.ring.position.y = 0.004; this.stage.add(this.ring);
    const cv = this.cv; cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', e => { this.drag = { x: e.clientX, y: e.clientY }; this.idle = 3; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (!this.drag) return; this.yaw += (e.clientX - this.drag.x)*0.012; this.drag.x = e.clientX; this.idle = 3; });
    const up = () => { this.drag = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  /** affiche le véhicule `kind` dans la couleur d'indice `ci` ; la moto et le camion montrent leur conducteur (le personnage du jeu) */
  show(kind, ci = 0) {
    if (!this.r) this.init();
    if (this.car) { this.stage.remove(this.car.root); this.car.dispose(); this.car.bodyMat.dispose(); if (this.car.K.makeDetail && this.car.detail) this.car.detail.material.dispose(); }
    const cols = BODY_COLORS[kind], car = this.car = new CarMesh(this.models, kind, cols[ci % cols.length], kind === 'moto' || kind === 'truck' ? { driver: true } : undefined);
    car.root.rotation.set(0, 0, 0); this.stage.add(car.root); this.kind = kind; car.onDriver = () => { if (this.car === car) { this._measure(); this.fit(); } };   // le personnage charge après : on recadre
    this._measure(); this.fit();
  }
  /** mesure réelle du véhicule (conducteur compris) : boîte englobante à l'arrêt, de face, et rayon du disque */
  _measure() {
    const car = this.car; if (!car) return; const y0 = car.root.rotation.y; car.root.rotation.y = 0; car.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(car.root, true), sz = box.getSize(new THREE.Vector3()); car.root.rotation.y = y0;
    const w = Math.max(sz.x, sz.z, 1.5); this.dim = { w, h: Math.max(sz.y, 1) }; this.box = box;
    const sc = w*0.62; this.disc.scale.set(sc, 1, sc); this.ring.scale.set(sc, sc, 1);
  }
  /** zone libre de l'écran (en pixels du canvas) : entre le titre / la description en haut, les pastilles de couleur, VALIDER et la fiche en bas, et les flèches */
  _free() {
    const cr = this.cv.getBoundingClientRect(), W = cr.width, H = cr.height, d = this.cv.parentElement, vis = e => e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' ? e.getBoundingClientRect() : null;
    let l = 0, r = W, t = 0, b = H; const head = vis(d.querySelector('.gHead')), al = vis(d.querySelector('.gArrow.l')), ar = vis(d.querySelector('.gArrow.r'));
    if (head) t = Math.max(t, head.bottom - cr.top + 8); if (al) l = Math.max(l, al.right - cr.left + 6); if (ar) r = Math.min(r, ar.left - cr.left - 6);
    for (const sel of ['#gSwatch', '.gBottom', '.gStats']) { const q = vis(d.querySelector(sel)); if (q && q.top - cr.top > H*0.4 && q.right - cr.left > l && q.left - cr.left < r) b = Math.min(b, q.top - cr.top - 8); }   // éléments du bas qui recouvrent la scène
    const pw = (r - l)*0.03, ph = (b - t)*0.03; return { l: l + pw, r: r - pw, t: t + ph, b: b - ph, W, H, key: [l, r, t, b, W, H].map(Math.round).join() };
  }
  /** cadrage : le véhicule entier (à tous les angles de rotation) tient dans la zone libre, centré dedans */
  fit() {
    if (!this.r || !this.box) return; const F = this._free(), W = Math.max(1, F.W), H = Math.max(1, F.H); this.r.setSize(W, H, false); const cam = this.cam; cam.aspect = W/H; cam.clearViewOffset(); cam.updateProjectionMatrix();
    const bx = this.box, pts = [], v = new THREE.Vector3(); for (let k = 0; k < 16; k++) { const a = k/16*Math.PI*2, c = Math.cos(a), s = Math.sin(a); for (const X of [bx.min.x, bx.max.x]) for (const Z of [bx.min.z, bx.max.z]) for (const Y of [bx.min.y, bx.max.y]) pts.push([X*c + Z*s, Y, -X*s + Z*c]); }
    const ty = (bx.min.y + bx.max.y)/2, e = 0.2, dir = new THREE.Vector3(0, Math.sin(e), Math.cos(e)), fw = F.r - F.l, fh = F.b - F.t;
    const ext = dist => { cam.position.copy(dir).multiplyScalar(dist); cam.position.y += ty; cam.lookAt(0, ty, 0); cam.updateMatrixWorld(true); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of pts) { v.set(p[0], p[1], p[2]).project(cam); const px = (v.x*0.5 + 0.5)*W, py = (0.5 - v.y*0.5)*H; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } return { x0, x1, y0, y1 }; };
    let lo = 1, hi = 80; for (let i = 0; i < 24; i++) { const m = (lo + hi)/2, q = ext(m); if (q.x1 - q.x0 <= fw && q.y1 - q.y0 <= fh) hi = m; else lo = m; }
    const q = ext(hi), dx = (F.l + F.r)/2 - (q.x0 + q.x1)/2, dy = (F.t + F.b)/2 - (q.y0 + q.y1)/2;   // décalage d'image pour centrer l'ensemble dans la zone libre
    cam.setViewOffset(W, H, -dx, -dy, W, H); cam.updateProjectionMatrix(); this._w = this.cv.clientWidth; this._h = this.cv.clientHeight; this._key = F.key;
  }
  /** image PNG transparente du véhicule affiché, de profil (pour la transition de départ) ; null si rien à montrer */
  snap(yaw = 0) {
    if (!this.r || !this.car) return null; const D = this.dim, cam = new THREE.PerspectiveCamera(20, 2, 0.1, 100), vis = [this.disc.visible, this.ring.visible], y0 = this.car.root.rotation.y;
    this.disc.visible = this.ring.visible = false; this.car.root.rotation.y = yaw; for (const w of this.car.wheels) w.g.rotation.y = 0;
    const d = D.w*1.22/(2*Math.tan(10*Math.PI/180)*2); cam.position.set(0, D.h*0.5, d); cam.lookAt(0, D.h*0.5, 0);
    this.r.setSize(640, 320, false); this.r.render(this.scene, cam); let url = null; try { url = this.cv.toDataURL('image/png'); } catch (e) { /* canvas verrouillé */ }
    this.disc.visible = vis[0]; this.ring.visible = vis[1]; this.car.root.rotation.y = y0; this.fit(); return url;
  }
  start() { this.on = true; this.idle = 0; requestAnimationFrame(() => this.fit()); }
  stop() { this.on = false; }
  frame(dt) {
    if (!this.on || !this.car) return; if (this.cv.clientWidth !== this._w || this.cv.clientHeight !== this._h || (++this._n % 20 === 0 && this._free().key !== this._key)) this.fit();   // taille du canvas ou mise en page (titre, description) changée
    if (this.idle > 0) this.idle -= dt; else this.yaw += dt*0.5;
    this.car.root.rotation.y = this.yaw; for (const w of this.car.wheels) w.g.rotation.y = 0; this.car.tickDriver(Math.min(dt, 0.05)); this.r.render(this.scene, this.cam);
  }
}
