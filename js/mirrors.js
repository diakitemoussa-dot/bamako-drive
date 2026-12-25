// Rétroviseurs de la vue cabine : de VRAIS miroirs (image de ce qui se passe derrière le véhicule, inversée gauche-droite), mais pour presque rien.
// Principe : chaque glace du cockpit (intérieur, latéraux, rétroviseurs de moto) est un petit maillage texturé par une minuscule cible de rendu
// (256 x 80 pour l'intérieur, 128 x 128 pour un latéral). Une caméra posée sur la glace regarde vers l'arrière (cap du véhicule + angle propre au
// miroir ; sur la moto les miroirs tournent avec le guidon) et photographie la scène en courte portée, sans ombres neuves, sans post-traitement,
// sans le cockpit ni la voiture du joueur, sans halos. Un seul rendu par image au plus, en alternant les miroirs, et seulement pour les miroirs
// visibles à l'écran en vue cabine. Dès que la vue change (ou qu'on descend) les cibles sont libérées ; la glace redevient l'image statique.
import * as THREE from 'three';

const BLANK = new THREE.DataTexture(new Uint8Array([200, 215, 230, 255]), 1, 1); BLANK.needsUpdate = true; BLANK.colorSpace = THREE.SRGBColorSpace;
const _f = new THREE.Frustum(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Vector3(), _s = new THREE.Sphere(), _t = new THREE.Vector3();
// réglages par palier de qualité : [cible x1, y1] taille des miroirs, `gap` = une image de rendu miroir toutes les `gap` images, `far` = portée (m), `side` = latéraux actifs
const TIER = { low: { gap: 6, far: 150, scale: 0.75, side: false }, med: { gap: 2, far: 220, scale: 1, side: true }, high: { gap: 2, far: 280, scale: 1.3, side: true } };

/** inverse les images horizontalement (effet miroir) */
export function flipU(g) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); uv.needsUpdate = true; return g; }

export class Mirrors {
  constructor(cockpit) {
    this.ck = cockpit; this.list = []; this.n = 0; this.cam = new THREE.PerspectiveCamera(30, 1, 0.3, 200); this.err = false; this.cost = { renders: 0 }; this.hid = [];
  }
  /** ajoute une glace : mesh (maillage de la glace, +z vers le conducteur), w x h (pixels de la cible), fov vertical, kind 'int' | 'left' | 'right', phi : angle de visée vers l'extérieur (rad), bar : suit le guidon */
  add({ mesh, w, h, fov, kind, phi = 0, bar = false }) {
    mesh.userData.mirror = true; mesh.material = new THREE.MeshBasicMaterial({ color: 0xeaf3fa, map: BLANK, side: THREE.FrontSide }); mesh.visible = false;
    this.list.push({ mesh, w, h, fov, kind, phi, bar, rt: null, last: -1 }); return mesh;
  }
  _rt(m, k) { const w = Math.max(32, Math.round(m.w*k)), h = Math.max(32, Math.round(m.h*k)); if (m.rt && m.rt.width === w) return m.rt;
    if (m.rt) m.rt.dispose(); m.rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); return m.rt; }
  /** libère les cibles : les glaces repassent à l'image statique */
  release() { for (const m of this.list) { if (m.rt) { m.rt.dispose(); m.rt = null; } m.mesh.visible = false; m.mesh.material.map = BLANK; m.last = -1; if (m.mesh.userData.stat) m.mesh.userData.stat.visible = true; } this.live = 0; }
  dispose() { this.release(); for (const m of this.list) m.mesh.material.dispose(); }
  /** à appeler juste avant le rendu principal. tier : 'low' | 'med' | 'high' */
  render(r, scene, camera, tier, reflections, dt) {
    const ck = this.ck; if (this.err) return;
    if (!ck.on) { if (this.live) this.release(); return; }
    const T = TIER[tier] || TIER.med; this.n++;
    ck.root.updateMatrixWorld(true); camera.updateMatrixWorld(); _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _f.setFromProjectionMatrix(_m);
    const vis = [];
    for (const m of this.list) {
      if (!T.side && m.kind !== 'int') { if (m.rt) { m.rt.dispose(); m.rt = null; m.mesh.visible = false; if (m.mesh.userData.stat) m.mesh.userData.stat.visible = true; } continue; }
      m.mesh.getWorldPosition(_p); _s.set(_p, 0.12); _n.set(0, 0, 1).transformDirection(m.mesh.matrixWorld);
      const on = _f.intersectsSphere(_s) && _n.dot(_c.copy(camera.position).sub(_p)) > 0;
      if (on) vis.push(m); else if (m.rt) { m.rt.dispose(); m.rt = null; m.mesh.visible = false; if (m.mesh.userData.stat) m.mesh.userData.stat.visible = true; }   // hors de l'écran : cible libérée
    }
    if (!vis.length || this.n % T.gap) return;
    // un seul miroir par image : le plus « en retard » parmi les visibles
    let m = vis[0]; for (const v of vis) if (v.last < m.last) m = v;
    const p = ck.p, rt = this._rt(m, T.scale), cam = this.cam, car = p.car && p.car.root;
    // direction de visée : vers l'arrière du véhicule, écartée de phi vers l'extérieur ; sur la moto le miroir suit le guidon (angle x 1,6)
    m.mesh.getWorldPosition(_p); const yaw = p.yaw, phi = m.phi + (m.bar ? ck.wheelAngle*1.6 : 0), cp = Math.cos(phi), sp = Math.sin(phi);
    const fx = Math.cos(yaw), fz = Math.sin(yaw), rx = -fz, rz = fx;      // avant et droite du véhicule dans le monde
    _t.set(-cp*fx + -sp*rx, -0.045, -cp*fz + -sp*rz).normalize();         // phi > 0 : vers la gauche du véhicule (x vers z négatif)
    cam.position.copy(_p).addScaledVector(_t, 0.04); cam.fov = m.fov; cam.aspect = rt.width/rt.height; cam.near = 0.3; cam.far = T.far; cam.up.set(0, 1, 0); cam.lookAt(_t.add(cam.position)); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    // éléments masqués pendant la photo : cockpit, voiture du joueur, halos (points / sprites) et petits objets
    const hid = this.hid; hid.length = 0; const add = (o) => { if (o && o.visible) { o.visible = false; hid.push(o); } };
    add(ck.root); add(car); if (reflections) { if (reflections.glows) for (const o of reflections.glows) add(o); if (reflections.skip) { try { for (const o of reflections.skip()) add(o); } catch (e) { /* pas grave */ } } }
    const prevT = r.getRenderTarget(), prevA = r.shadowMap.autoUpdate, prevXR = r.xr.enabled; r.shadowMap.autoUpdate = false; r.xr.enabled = false;
    try { r.setRenderTarget(rt); r.render(scene, cam); this.cost.renders++; } catch (e) { this.err = true; console.warn('rétroviseurs : erreur, retour à l\'image statique', e); }
    r.setRenderTarget(prevT); r.shadowMap.autoUpdate = prevA; r.xr.enabled = prevXR; for (const o of hid) o.visible = true; hid.length = 0;
    if (this.err) { this.release(); return; }
    m.last = this.n; m.mesh.material.map = rt.texture; m.mesh.visible = true; if (m.mesh.userData.stat) m.mesh.userData.stat.visible = false; this.live = 1;
  }
}
