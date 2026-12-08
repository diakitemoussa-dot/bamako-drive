// Moto « Jakarta » (cyclomoteur à cadre ouvert, type cub) comme on en voit partout à Bamako, d'après des photos fournies par l'utilisateur :
// bouclier avant galbé avec damier, cadre ouvert, longue selle noire, porte-bagages chromé, jantes à bâtons dorées ou argentées,
// moteur et pot chromés, amortisseurs arrière, tête de guidon avec phare et clignotants orange, rétroviseurs ronds.
// Repère : x = avant de la moto, y = haut, z = côté (gauche > 0) ; roues de 0,30 m de rayon posées au sol (y = 0).
// Trois géométries à fusionner chacune dans une InstancedMesh :
//   body  : carrosserie en blanc, teintée par la couleur de l'instance (rouge, argent, noir…)
//   fixed : pièces aux couleurs fixes (pneus, chromes, selle, moteur, feux, autocollants)
//   rims  : jantes, teintées par l'instance (doré ou argent)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CHROME = [0.78, 0.78, 0.8], DARK = [0.08, 0.08, 0.09], ALU = [0.6, 0.6, 0.62], SEAT = [0.05, 0.05, 0.055], RUBBER = [0.045, 0.045, 0.05];

export function buildJakarta() {
  const sets = { body: [], fixed: [], rims: [] };
  const put = (set, g, col) => { if (g.index) g = g.toNonIndexed(); if (g.attributes.uv) g.deleteAttribute('uv'); if (g.attributes.uv2) g.deleteAttribute('uv2'); if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); sets[set].push(g); };
  // profil de côté (x, y) extrudé sur la largeur w, centré en z (+ décalage zc)
  const side = (set, col, pts, w, bevel = 0.015, zc = 0) => { const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth: w - 2*bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 }); g.translate(0, 0, -(w - 2*bevel)/2 + zc); put(set, g, col); };
  const box = (set, col, w, h, d, x, y, z, rz = 0, ry = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); g.translate(x, y, z); put(set, g, col); };
  // tube entre deux points
  const tube = (set, col, r, a, b, seg = 8) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B), g = new THREE.CylinderGeometry(r, r, L, seg, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.applyQuaternion(q); g.translate((A.x + B.x)/2, (A.y + B.y)/2, (A.z + B.z)/2); put(set, g, col); };
  const ball = (set, col, r, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 10, 7); g.scale(sx, sy, sz); g.translate(x, y, z); put(set, g, col); };

  // --- roues (arrière x = -0,61, avant x = +0,61)
  for (const wx of [-0.61, 0.61]) {
    const t = new THREE.TorusGeometry(0.262, 0.042, 6, 22); t.translate(wx, 0.3, 0); put('fixed', t, RUBBER);            // pneu
    const rim = new THREE.TorusGeometry(0.215, 0.016, 4, 22); rim.translate(wx, 0.3, 0); put('rims', rim, [1, 1, 1]);   // jante
    for (let k = 0; k < 5; k++) { const a = k*2*Math.PI/5 + 0.3; box('rims', [1, 1, 1], 0.17, 0.034, 0.03, wx + Math.cos(a)*0.12, 0.3 + Math.sin(a)*0.12, 0, a); }   // 5 bâtons
    const hub = new THREE.CylinderGeometry(0.05, 0.05, 0.13, 10); hub.rotateX(Math.PI/2); hub.translate(wx, 0.3, 0); put('fixed', hub, ALU);
  }
  { const d = new THREE.CylinderGeometry(0.105, 0.105, 0.008, 16); d.rotateX(Math.PI/2); d.translate(0.61, 0.3, 0.07); put('fixed', d, CHROME); box('fixed', DARK, 0.06, 0.07, 0.04, 0.55, 0.38, 0.08); }   // disque et étrier

  // --- fourche avant chromée et garde-boue avant galbé
  for (const z of [-0.075, 0.075]) { tube('fixed', CHROME, 0.022, [0.61, 0.3, z], [0.45, 0.9, z]); tube('fixed', ALU, 0.03, [0.6, 0.34, z], [0.54, 0.56, z]); }
  { const f = new THREE.TorusGeometry(0.32, 0.03, 4, 14, 1.85); f.scale(1, 1, 2.5); f.rotateZ(-0.15); f.translate(0.61, 0.3, 0); put('body', f, [1, 1, 1]); }

  // --- bouclier avant (carénage qui protège les jambes), en croissant vu de côté
  side('body', [1, 1, 1], [[0.44, 1.02], [0.5, 0.9], [0.515, 0.76], [0.475, 0.62], [0.39, 0.5], [0.27, 0.42], [0.12, 0.37], [0.04, 0.4], [0.06, 0.46], [0.2, 0.5], [0.3, 0.58], [0.36, 0.7], [0.375, 0.84], [0.35, 0.98]], 0.36, 0.02);
  // damier sur les flancs du bouclier (comme sur les photos)
  for (const z of [0.192, -0.192]) for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) box('fixed', (i + j) % 2 ? [0.92, 0.92, 0.9] : [0.7, 0.08, 0.08], 0.034, 0.034, 0.004, 0.3 + i*0.034 + j*0.02, 0.5 + j*0.034, z);
  // plancher bas (cadre ouvert) et carter sous le plancher
  box('body', [1, 1, 1], 0.26, 0.05, 0.22, -0.02, 0.41, 0);

  // --- carrosserie arrière sous la selle
  side('body', [1, 1, 1], [[0.06, 0.44], [0.1, 0.55], [0.05, 0.67], [-0.1, 0.77], [-0.4, 0.8], [-0.7, 0.8], [-0.86, 0.76], [-0.89, 0.7], [-0.73, 0.65], [-0.5, 0.58], [-0.3, 0.47], [-0.1, 0.41]], 0.3, 0.02);
  // bandes décoratives jaune / orange sur les flancs
  for (const z of [0.158, -0.158]) { box('fixed', [0.98, 0.78, 0.1], 0.5, 0.022, 0.004, -0.38, 0.66, z, 0.12); box('fixed', [0.95, 0.4, 0.08], 0.42, 0.014, 0.004, -0.36, 0.63, z, 0.15); box('fixed', [0.92, 0.92, 0.9], 0.2, 0.05, 0.004, -0.7, 0.72, z); }
  // selle noire, longue et bombée
  side('fixed', SEAT, [[0.02, 0.8], [-0.01, 0.87], [-0.15, 0.915], [-0.55, 0.925], [-0.74, 0.905], [-0.8, 0.86], [-0.76, 0.8]], 0.3, 0.03);
  // feu arrière et garde-boue arrière noir
  box('fixed', [0.8, 0.05, 0.05], 0.05, 0.06, 0.16, -0.9, 0.74, 0); box('fixed', DARK, 0.3, 0.015, 0.14, -0.86, 0.56, 0, 0.9);
  // porte-bagages chromé
  for (const z of [-0.13, 0.13]) { tube('fixed', CHROME, 0.011, [-0.6, 0.86, z], [-0.95, 0.86, z], 6); tube('fixed', CHROME, 0.011, [-0.62, 0.86, z], [-0.66, 0.76, z], 6); }
  for (const x of [-0.7, -0.8, -0.93]) tube('fixed', CHROME, 0.01, [x, 0.86, -0.13], [x, 0.86, 0.13], 6);

  // --- moteur, carters, pot d'échappement chromé, bras oscillant, amortisseurs
  box('fixed', ALU, 0.28, 0.2, 0.2, -0.04, 0.29, 0); ball('fixed', [0.72, 0.72, 0.74], 0.1, -0.03, 0.28, 0.1, 1, 1, 0.35);   // carter, couvercle d'embrayage
  { const c = new THREE.CylinderGeometry(0.075, 0.08, 0.17, 10); c.rotateZ(Math.PI/2 - 0.25); c.translate(0.15, 0.27, 0); put('fixed', c, [0.66, 0.66, 0.68]); }   // cylindre couché vers l'avant
  tube('fixed', CHROME, 0.022, [0.22, 0.24, 0.05], [0.05, 0.2, 0.12]); tube('fixed', CHROME, 0.042, [0.05, 0.2, 0.13], [-0.72, 0.3, 0.14], 10); tube('fixed', CHROME, 0.03, [-0.72, 0.3, 0.14], [-0.82, 0.32, 0.14], 8);
  box('fixed', CHROME, 0.3, 0.06, 0.012, -0.3, 0.27, 0.185, 0.12);   // pare-chaleur
  for (const z of [-0.1, 0.1]) { box('fixed', DARK, 0.6, 0.04, 0.025, -0.33, 0.31, z, 0.03); tube('fixed', CHROME, 0.018, [-0.62, 0.33, z*1.25], [-0.52, 0.72, z*1.25]); tube('fixed', [0.3, 0.3, 0.32], 0.03, [-0.6, 0.38, z*1.25], [-0.56, 0.58, z*1.25]); }
  box('fixed', DARK, 0.52, 0.07, 0.02, -0.33, 0.34, -0.12, 0.03);   // carter de chaîne
  // béquille centrale et repose-pieds
  for (const z of [-0.08, 0.08]) tube('fixed', DARK, 0.012, [-0.12, 0.24, z], [-0.08, 0.0, z*1.4], 6); tube('fixed', DARK, 0.012, [0.08, 0.26, -0.2], [0.08, 0.26, 0.2], 6);

  // --- tête de guidon : cache, phare, clignotants, guidon, poignées, rétroviseurs
  side('body', [1, 1, 1], [[0.33, 1.0], [0.38, 1.12], [0.5, 1.16], [0.575, 1.1], [0.56, 1.03], [0.5, 0.98]], 0.3, 0.02);
  box('fixed', [0.95, 0.95, 0.88], 0.03, 0.07, 0.16, 0.585, 1.07, 0); for (const z of [-0.12, 0.12]) box('fixed', [0.98, 0.55, 0.08], 0.04, 0.05, 0.05, 0.575, 1.08, z);
  tube('fixed', CHROME, 0.014, [0.44, 1.12, -0.33], [0.44, 1.12, 0.33], 6); for (const z of [-0.3, 0.3]) tube('fixed', DARK, 0.022, [0.44, 1.12, z*0.82], [0.44, 1.12, z*1.12], 8);
  for (const s of [-1, 1]) { tube('fixed', DARK, 0.008, [0.44, 1.14, s*0.2], [0.4, 1.36, s*0.27], 5); ball('fixed', DARK, 0.055, 0.4, 1.38, s*0.28, 0.35, 1, 1.25); }

  const out = {}; for (const k in sets) out[k] = mergeGeometries(sets[k]);
  return out;
}

/** version simplifiée pour les motos lointaines (même silhouette : bouclier, selle, roues), carrosserie en blanc teintée par l'instance */
export function buildJakartaFar() {
  const parts = [], put = (g, col) => { if (g.index) g = g.toNonIndexed(); if (g.attributes.uv) g.deleteAttribute('uv'); const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g); };
  const box = (w, h, d, x, y, z, col, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rz) g.rotateZ(rz); g.translate(x, y, z); put(g, col); };
  for (const x of [-0.61, 0.61]) { const w = new THREE.CylinderGeometry(0.3, 0.3, 0.09, 8); w.rotateX(Math.PI/2); w.translate(x, 0.3, 0); put(w, [0.06, 0.06, 0.065]); }
  box(0.16, 0.62, 0.34, 0.42, 0.7, 0, [1, 1, 1], -0.35); box(0.9, 0.3, 0.28, -0.42, 0.64, 0, [1, 1, 1]); box(0.8, 0.07, 0.28, -0.38, 0.86, 0, [0.06, 0.06, 0.06]);
  box(0.26, 0.16, 0.28, 0.47, 1.08, 0, [1, 1, 1]); box(0.04, 0.03, 0.62, 0.44, 1.12, 0, [0.15, 0.15, 0.15]); box(0.4, 0.2, 0.2, -0.02, 0.3, 0, [0.6, 0.6, 0.62]);
  return mergeGeometries(parts);
}
