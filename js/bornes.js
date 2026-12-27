// Bornes rouge/blanc le long du goudron (maj bornes 2026-12-25) : remplacent l'ancien ruban continu Bordures_RB.
// Données : section « kl » des dalles (tools/export_d_write.py) = lignes 20 cm à l'extérieur du bord du goudron (objet Blender Bornes_RB_ligne).
// Une borne 0,40 x 0,20 x 0,20 m tous les 0,90 m (50 cm d'écart), comme le modificateur « Bornes » de Blender ; couleur = floor(distance / 0,9) mod 2
// (distance depuis le début de la ligne, continue d'une dalle à l'autre) ; orientation = direction de la ligne ; hauteur = world.ground(x, z, y de la ligne).
// Affichage : un seul InstancedMesh (boîte sans fond, 10 triangles), mis à jour ~toutes les 0,3 s avec les bornes à moins de R m du joueur (plafond MAX).
// Collision : franchissables avec une petite secousse (+16 cm) grâce à data/kerbmask.bin.gz (tools/make_kerbmask.mjs fait le même calcul).
import * as THREE from 'three';
const STEP = 0.9, LEN = 0.40, HGT = 0.20, WID = 0.20;
const RED = new THREE.Color().setRGB(0.56, 0.014, 0.01, THREE.LinearSRGBColorSpace), WHITE = new THREE.Color().setRGB(0.86, 0.85, 0.82, THREE.LinearSRGBColorSpace);   // = KERB_RED / KERB_WHITE du shader des bordures (js/world.js)
function boxGeo() {   // boîte sans fond : 5 faces = 10 triangles, base à y = 0, longueur le long de x
  const x = LEN/2, z = WID/2, h = HGT, P = [], N = [];
  const quad = (a, b, c, d, n) => { for (const v of [a, b, c, a, c, d]) { P.push(...v); N.push(...n); } };
  quad([-x, h, -z], [-x, h, z], [x, h, z], [x, h, -z], [0, 1, 0]);      // dessus
  quad([-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z], [0, 0, 1]);        // côté +z
  quad([x, 0, -z], [-x, 0, -z], [-x, h, -z], [x, h, -z], [0, 0, -1]);   // côté -z
  quad([x, 0, z], [x, 0, -z], [x, h, -z], [x, h, z], [1, 0, 0]);        // bout +x
  quad([-x, 0, -z], [-x, 0, z], [-x, h, z], [-x, h, -z], [-1, 0, 0]);   // bout -x
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return g;
}
/** bornes d'une dalle : Float32Array [x, yLigne, z, cos, sin, couleur] par borne (coordonnées du monde) */
export function tileBornes(t) {
  const K = t.kl; if (!K) return new Float32Array(0);
  const out = []; let p = 0;
  for (let l = 0; l < K.n; l++) {
    const n = K.c[l]; let s = K.d[l];
    for (let i = 0; i + 1 < n; i++) {
      const a = (p + i)*3, b = a + 3, ax = t.ox + K.p[a]*K.qs, ay = K.p[a + 1]*K.qs, az = t.oz + K.p[a + 2]*K.qs, bx = t.ox + K.p[b]*K.qs, by = K.p[b + 1]*K.qs, bz = t.oz + K.p[b + 2]*K.qs, L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-6) continue; const tx = (bx - ax)/L, tz = (bz - az)/L;
      for (let k = Math.ceil(s/STEP - 1e-9); k*STEP < s + L - 1e-9; k++) { const u = (k*STEP - s)/L; out.push(ax + (bx - ax)*u, ay + (by - ay)*u, az + (bz - az)*u, tx, tz, k & 1); }
      s += L;
    }
    p += n;
  }
  return new Float32Array(out);
}
export class Bornes {
  constructor(scene, world, prof = {}) {
    this.world = world; this.R = prof.bornesR || 80; this.MAX = prof.bornesMax || 4000; this.t = 0; this.pos = [1e9, 1e9]; this.ver = -1; this.count = 0;
    this.mesh = new THREE.InstancedMesh(boxGeo(), new THREE.MeshLambertMaterial({ color: 0xffffff }), this.MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.castShadow = false; this.mesh.receiveShadow = !!prof.shadows; this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.name = 'bornes';
    this.mesh.setColorAt(0, WHITE); scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._up = new THREE.Vector3(0, 1, 0);
  }
  rebind(scene) { scene.add(this.mesh); }
  update(dt, px, pz) {
    this.t -= dt; if (this.t > 0) return; this.t = 0.3;
    const W = this.world, moved = (px - this.pos[0])**2 + (pz - this.pos[1])**2 > 9; if (!moved && W.version === this.ver) return;   // rien à refaire si le joueur n'a pas bougé de 3 m et qu'aucune dalle n'a changé
    this.pos = [px, pz]; this.ver = W.version;
    const R = this.R, R2 = R*R, T = W.man ? W.man.tile : 250, M = this._m, q = this._q, v = this._v; let n = 0;
    for (const t of W.tiles.values()) {
      if (!t.kl) continue;
      const dx = Math.max(Math.abs(t.ox + T/2 - px) - T/2, 0), dz = Math.max(Math.abs(t.oz + T/2 - pz) - T/2, 0); if (dx*dx + dz*dz > R2) continue;
      const B = t.bornes || (t.bornes = tileBornes(t));
      for (let i = 0; i < B.length && n < this.MAX; i += 6) {
        const x = B[i], z = B[i + 2]; if ((x - px)**2 + (z - pz)**2 > R2) continue;
        const g = W.ground(x, z, B[i + 1]); const y = g === null || Math.abs(g - B[i + 1]) > 1.5 ? B[i + 1] : g;   // sol du jeu (même hauteur que la voiture) ; repli sur la hauteur de la ligne si le sol est introuvable ou très différent
        q.setFromAxisAngle(this._up, Math.atan2(-B[i + 4], B[i + 3])); M.compose(v.set(x, y, z), q, this._s); this.mesh.setMatrixAt(n, M); this.mesh.setColorAt(n, B[i + 5] ? WHITE : RED); n++;
      }
    }
    this.mesh.count = this.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
