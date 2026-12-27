// Parkings : voitures garées dans les zones désignées dans Blender (contour = objet « parking »).
// Disposition comme un vrai parking vu du dessus : deux rangées de places perpendiculaires à une allée centrale, traits blancs entre les places,
// voitures dans une partie des places seulement. Les voitures sont créées quand le joueur approche (< 260 m) et masquées au-delà ;
// chaque voiture bloque le joueur (2 cercles) via world.parkCols.
import * as THREE from 'three';
import { CarMesh, BODY_COLORS } from './vehicles.js';

// zones en coordonnées du jeu (x = x Blender, z = -y Blender) ; ring = contour dans l'ordre
export const PARKINGS = [
  { name: 'Parking', fill: 0.55, ring: [[768.3, 172.9], [763.0, 160.2], [760.1, 153.1], [748.1, 124.5], [738.5, 101.2], [735.8, 95.5], [730.1, 81.1], [725.8, 81.4], [706.6, 89.2], [730.3, 133.4], [738.3, 147.6], [742.2, 154.2], [744.5, 158.4], [762.4, 190.5], [774.9, 212.8], [783.6, 228.4], [801.1, 259.5], [817.0, 288.6], [833.4, 318.4], [835.2, 320.5], [833.5, 321.0], [844.3, 315.4], [843.3, 313.5], [832.6, 292.8], [828.3, 284.5], [814.3, 260.3], [810.6, 253.9], [798.7, 231.8], [790.7, 217.2], [782.1, 201.0], [779.1, 195.1]] },
  { name: 'Parking Mémorial Modibo Keïta', fill: 0.55, ring: [[-711.5, 918.0], [-711.5, 934.0], [-704.5, 934.0], [-704.5, 918.0]] },   // maj 2712 : Parking_Memorial (Blender)
  { name: 'Parking Pyramide du Souvenir', fill: 0.55, ring: [[832.0, 403.5], [842.1, 424.7], [852.1, 420.0], [842.0, 398.7]] },   // maj 2712 : Parking_Pyramide_Bat
  { name: 'Parking Assemblée Nationale ouest', fill: 0.55, ring: [[986.5, -1008.0], [1002.5, -1008.0], [1002.5, -1024.0], [986.5, -1024.0]] },   // maj 2712 : Parking_Assemblee_Bat
  { name: 'Parking Assemblée Nationale est', fill: 0.55, ring: [[1009.5, -1008.0], [1025.5, -1008.0], [1025.5, -1024.0], [1009.5, -1024.0]] },   // maj 2712 : Parking_Assemblee_Bat
  { name: 'Parking Mairie du District', fill: 0.55, ring: [[167.9, -929.5], [175.6, -949.0], [160.7, -954.9], [153.0, -935.3]] },   // maj 2712 : Parking_Mairie_District_Bat
  { name: 'Parking Ecobank', fill: 0.55, traits: false, ring: [[-226.3, 352.8], [-226.8, 352.7], [-237.9, 330.5], [-241.7, 321.8], [-243.0, 320.2], [-247.5, 311.1], [-203.3, 266.7], [-182.0, 308.0], [-182.0, 316.6]] },   // maj 2712 : tools/maj/batiments/ecobank/eco_site_info.json
  { name: 'Parking BDM', fill: 0.55, traits: false, ring: [[570.2, 1.8], [556.8, -25.1], [561.4, -27.4], [574.8, -0.4]] },   // maj 2712 : tools/maj/batiments/bdm/bdm_site_info.json
  { name: 'Parking BIM', fill: 0.55, traits: false, ring: [[-281.4, 165.2], [-308.4, 115.0], [-291.2, 105.8], [-264.2, 156.0]] },   // maj 2712 : tools/maj/batiments/bim/bim_site_info.json
];
const KINDS = [['sedan', 0.45], ['suv', 0.22], ['pickup', 0.1], ['taxi', 0.18], ['sotrama', 0.05]];
const BAY_W = 2.6, BAY_D = 5.2, AISLE = 6.0;   // largeur d'une place, profondeur, largeur de l'allée
const rng = (seed) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

function inside(ring, x, z) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }

export class Parking {
  constructor(scene, world, models) {
    this.scene = scene; this.world = world; this.models = models; this.zones = []; this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group); world.parkCols = [];
    for (const Z of PARKINGS) {
      const r = rng(Math.floor(Z.ring[0][0] * 7 + 13)), ring = Z.ring, cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
      let sxx = 0, szz = 0, sxz = 0; for (const p of ring) { const dx = p[0] - cx, dz = p[1] - cz; sxx += dx*dx; szz += dz*dz; sxz += dx*dz; }
      const ang = 0.5 * Math.atan2(2*sxz, sxx - szz), ux = Math.cos(ang), uz = Math.sin(ang), vx = -uz, vz = ux;   // u = axe long de la zone (le long de l'allée), v = travers
      let umin = 1e9, umax = -1e9; for (const p of ring) { const u = (p[0] - cx)*ux + (p[1] - cz)*uz; umin = Math.min(umin, u); umax = Math.max(umax, u); }
      const at = (u, v) => [cx + ux*u + vx*v, cz + uz*u + vz*v];
      const fits = (u, v, row) => {   // la place (rectangle BAY_W x BAY_D, réduit de 0,25 m) est entièrement dans le contour
        const m = 0.25, hw = BAY_W/2 - m, v0 = v - row*BAY_D/2 + row*m, v1 = v + row*BAY_D/2 - row*m;
        for (const [du, dv] of [[-hw, v0], [hw, v0], [-hw, v1], [hw, v1], [0, (v0 + v1)/2]]) { const p = at(u + du, dv); if (!inside(ring, p[0], p[1])) return false; } return true; };
      let best = null;   // meilleure position de l'allée (décalage v0) et phase des places le long de u
      for (let v0 = -9; v0 <= 9; v0 += 0.75) for (let ph = 0; ph < BAY_W; ph += 0.65) {
        const bays = []; for (let u = umin + ph + BAY_W/2; u < umax; u += BAY_W) for (const row of [1, -1]) { const vc = v0 + row*(AISLE/2 + BAY_D/2); if (fits(u, vc, row)) bays.push({ u, v: vc, row, v0 }); }
        if (!best || bays.length > best.length) best = bays;
      }
      const bays = best || [];
      for (const b of bays) { const p = at(b.u, b.v); b.x = p[0]; b.z = p[1]; }
      const cars = [];
      for (const b of bays) {
        if (r() > Z.fill) continue;
        const face = (r() < 0.75 ? -b.row : b.row), hxv = vx*face, hzv = vz*face;   // le plus souvent le nez vers l'allée
        const j = (r() - 0.5) * 0.12, ju = (r() - 0.5) * 0.2;
        cars.push({ x: b.x + vx*j + ux*ju, z: b.z + vz*j + uz*ju, yaw: Math.atan2(hzv, hxv) + (r() - 0.5) * 0.04, row: b.row, r2: r(), r3: r() });
      }
      this.zones.push({ Z, cx, cz, cars, bays, ux, uz, vx, vz, built: false, R: Math.max(...ring.map(p => Math.hypot(p[0] - cx, p[1] - cz))) });
    }
  }
  _kind(t) { let a = 0; for (const [k, w] of KINDS) { a += w; if (t < a) return k; } return 'sedan'; }
  _lines(Zn) {   // traits blancs des places : côtés de chaque place + traits côté allée et côté fond
    const geo = new THREE.BoxGeometry(1, 0.04, 1), mat = new THREE.MeshLambertMaterial({ color: 0xf4f0e2, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const segs = []; const { ux, uz, vx, vz } = Zn;
    for (const b of Zn.bays) {
      const dv = b.row * BAY_D / 2, aisleV = b.v - dv, backV = b.v + dv;
      for (const s of [-1, 1]) segs.push([b.x + ux*s*BAY_W/2, b.z + uz*s*BAY_W/2, BAY_D, 0.16, vx, vz]);                                   // côtés (le long de v)
      segs.push([b.x - vx*dv, b.z - vz*dv, BAY_W + 0.16, 0.16, ux, uz]); segs.push([b.x + vx*dv, b.z + vz*dv, BAY_W + 0.16, 0.16, ux, uz]);   // côté allée et fond
    }
    const im = new THREE.InstancedMesh(geo, mat, segs.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(); let n = 0;
    for (const [x, z, L, W, dx, dz] of segs) {
      const gy = this.world.ground(x, z, null); if (gy === null) continue;
      Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(dz, dx)); S.set(L, 1, W); P.set(x, gy + 0.16, z); M.compose(P, Q, S); im.setMatrixAt(n++, M);
    }
    im.count = n; im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; im.receiveShadow = true; this.group.add(im);
  }
  _build(Zn) {
    const cols = this.world.parkCols; let n = 0;
    if (Zn.Z.traits !== false) this._lines(Zn);   // maj 2712 : traits: false = places déjà peintes dans le modèle Blender (pas de double marquage)
    for (const s of Zn.cars) {
      const kind = this._kind(s.r2), K = this.models.kinds[kind]; if (!K) continue;
      // la voiture (rectangle longueur x largeur + 15 cm) doit tenir entièrement dans le contour du parking : sinon on la rapproche de l'allée, sinon on la retire
      const len = (K.len || 4.5) + 1.0, wid = 2.9, ring = Zn.Z.ring, hx = Math.cos(s.yaw), hz = Math.sin(s.yaw);
      const fitsAt = (x, z) => [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0]].every(([a, b]) => inside(ring, x + hx*a*len/2 - hz*b*wid/2, z + hz*a*len/2 + hx*b*wid/2));
      let ox = 0, oz = 0, ok = false; for (let k = 0; k <= 8 && !ok; k++) { ox = -s.row*Zn.vx*k*0.25; oz = -s.row*Zn.vz*k*0.25; ok = fitsAt(s.x + ox, s.z + oz); }
      if (!ok) continue; s.x += ox; s.z += oz;
      const gy = this.world.ground(s.x, s.z, null); if (gy === null) continue;
      const pal = BODY_COLORS[kind] || K.colors, col = pal[Math.floor(s.r3 * pal.length) % pal.length];
      const car = new CarMesh(this.models, kind, col, { apprenti: false }); car.setPose(s.x, gy, s.z, s.yaw, 0, 0); car.setBrake(false, 0); this.group.add(car.root); n++;
      for (const d of [-1.25, 1.25]) cols.push([s.x + hx*d, s.z + hz*d, 0.95, gy, gy + 1.5]);
    }
    Zn.built = true; Zn.count = n;
  }
  update(px, pz) {
    let near = false;
    for (const Zn of this.zones) {
      const d = Math.hypot(px - Zn.cx, pz - Zn.cz); if (d < Zn.R + 260) { near = true; if (!Zn.built && d < Zn.R + 200 && this.world.tileAt(Zn.cx, Zn.cz)) this._build(Zn); }
    }
    this.group.visible = near;
  }
}
