// Katakatani : tricycle de charge chinois (XINGDA, APSONIC…) comme on en voit partout à Bamako, d'après des photos fournies par l'utilisateur :
// avant de moto (fourche et garde-boue chromés, gros phare rond chromé, clignotants orange, guidon large, réservoir peint),
// conducteur assis, grande benne en tôle peinte (bleu le plus souvent) à flancs nervurés, ridelles tubulaires, haut dossier tubulaire
// derrière le conducteur, bandes réfléchissantes rouges et blanches, feux arrière rectangulaires, bavettes noires, essieu arrière rigide.
// Repère du jeu : x = avant, y = haut, z = côté ; sol à y = 0.
//   body   : tôle peinte (sans couleur de sommet : teintée par la couleur de l'instance)
//   detail : pièces aux couleurs fixes (chromes, pneus, selle, moteur, conducteur, réfléchissants)
//   front  : verre du phare ; rear : feux arrière ; wheelGeo : roue (pneu + jante) à couleurs de sommet
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CHROME = [0.8, 0.8, 0.82], DARK = [0.07, 0.07, 0.08], GREY = [0.28, 0.28, 0.3], ALU = [0.58, 0.58, 0.6], RUBBER = [0.04, 0.04, 0.045];
const SKIN = [0.3, 0.18, 0.11], SHIRT = [0.52, 0.55, 0.6], PANTS = [0.17, 0.15, 0.13], CAP = [0.09, 0.09, 0.11];
export const WHEEL_R = 0.27;

export function buildKatakatani() {
  const sets = { body: [], detail: [], front: [], rear: [], solo: [], driver: [], bars: [] };   // solo / driver / bars : version « joueur » (vue cabine, js/cockpit.js) : détail sans le haut du conducteur ni le guidon, qui deviennent des pièces à part
  const put = (set, g, col) => { if (g.index) g = g.toNonIndexed(); for (const a of ['uv', 'uv1', 'uv2']) if (g.attributes[a]) g.deleteAttribute(a); if (!g.attributes.normal) g.computeVertexNormals();
    if (set === 'detail' || set === 'driver' || set === 'bars') { const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    if (set === 'detail') { sets.detail.push(g); sets.solo.push(g); } else if (set === 'driver' || set === 'bars') { sets.detail.push(g); sets[set].push(g); } else sets[set].push(g); };   // le trafic garde tout dans detail
  const box = (set, col, sx, sy, sz, x, y, z, rz = 0) => { const g = new THREE.BoxGeometry(sx, sy, sz); if (rz) g.rotateZ(rz); g.translate(x, y, z); put(set, g, col); };
  const tube = (set, col, r, a, b, seg = 7) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), seg, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize())); g.translate((A.x + B.x)/2, (A.y + B.y)/2, (A.z + B.z)/2); put(set, g, col); };
  const ball = (set, col, r, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.SphereGeometry(r, 10, 7); g.scale(sx, sy, sz); g.translate(x, y, z); put(set, g, col); };
  const disc = (set, col, r, d, x, y, z, seg = 14) => { const g = new THREE.CylinderGeometry(r, r, d, seg); g.rotateZ(-Math.PI/2); g.translate(x, y, z); put(set, g, col); };   // axe le long de x

  // ================= avant de moto =================
  const FX = 1.17, R = WHEEL_R;   // roue avant
  { const f = new THREE.TorusGeometry(R + 0.05, 0.028, 4, 14, 2.0); f.scale(1, 1, 2.6); f.rotateZ(0.35); f.translate(FX, R, 0); put('detail', f, CHROME); }   // garde-boue avant chromé
  for (const z of [-0.09, 0.09]) { tube('detail', CHROME, 0.021, [FX, R, z], [0.97, 1.02, z]); tube('detail', ALU, 0.032, [FX - 0.01, R + 0.06, z], [1.08, 0.62, z]); }   // fourche + fourreaux
  box('detail', CHROME, 0.06, 0.03, 0.24, 0.98, 0.96, 0);   // té de fourche
  disc('detail', CHROME, 0.115, 0.16, 1.07, 1.02, 0, 16); disc('detail', DARK, 0.118, 0.03, 0.99, 1.02, 0, 16);   // gros phare rond chromé
  disc('front', [1, 1, 1], 0.095, 0.01, 1.153, 1.02, 0, 16);   // verre du phare
  for (const s of [-1, 1]) { tube('detail', CHROME, 0.008, [1.0, 1.0, 0.09*s], [1.02, 1.0, 0.19*s]); ball('detail', [1, 0.48, 0.05], 0.035, 1.03, 1.0, 0.2*s, 1.3, 1, 1); }   // clignotants orange
  box('detail', DARK, 0.1, 0.07, 0.2, 0.93, 1.11, 0);   // compteurs
  tube('bars', CHROME, 0.014, [0.9, 1.15, -0.2], [0.9, 1.15, 0.2]);
  for (const s of [-1, 1]) { tube('bars', CHROME, 0.014, [0.9, 1.15, 0.2*s], [0.82, 1.19, 0.33*s]); tube('bars', DARK, 0.022, [0.82, 1.19, 0.33*s], [0.8, 1.2, 0.42*s]);   // guidon large, poignées
    tube('bars', CHROME, 0.007, [0.86, 1.17, 0.26*s], [0.86, 1.42, 0.3*s]); disc('bars', DARK, 0.05, 0.015, 0.86, 1.45, 0.31*s, 10); }   // rétroviseurs
  // cadre, réservoir, moteur, selle
  tube('detail', DARK, 0.03, [0.96, 0.98, 0], [0.62, 0.62, 0]); tube('detail', DARK, 0.03, [0.62, 0.62, 0], [0.05, 0.62, 0]);
  ball('body', null, 0.2, 0.68, 0.93, 0, 1.45, 0.55, 0.72);   // réservoir peint
  box('detail', [0.85, 0.85, 0.86], 0.18, 0.012, 0.004, 0.68, 0.93, 0.146);  box('detail', [0.85, 0.85, 0.86], 0.18, 0.012, 0.004, 0.68, 0.93, -0.146);   // liseré du réservoir
  box('detail', GREY, 0.34, 0.26, 0.26, 0.52, 0.47, 0);   // moteur
  for (let k = 0; k < 4; k++) box('detail', ALU, 0.2, 0.012, 0.3, 0.66, 0.5 + k*0.04, 0, -0.5);   // ailettes du cylindre
  disc('detail', ALU, 0.1, 0.03, 0.47, 0.45, 0.14, 12);   // carter
  tube('detail', CHROME, 0.03, [0.66, 0.4, 0.1], [0.3, 0.3, 0.2]); tube('detail', CHROME, 0.04, [0.3, 0.3, 0.2], [-0.25, 0.32, 0.26]);   // pot d'échappement
  for (const s of [-1, 1]) box('body', null, 0.32, 0.2, 0.03, 0.26, 0.7, 0.13*s);   // caches latéraux peints
  box('detail', DARK, 0.58, 0.09, 0.3, 0.26, 0.85, 0); box('detail', DARK, 0.06, 0.14, 0.3, -0.01, 0.9, 0);   // selle
  for (const s of [-1, 1]) tube('detail', CHROME, 0.014, [0.5, 0.36, 0.08*s], [0.5, 0.36, 0.24*s]);   // repose-pieds

  // ================= conducteur =================
  { const g = new THREE.BoxGeometry(0.24, 0.5, 0.36); g.rotateZ(-0.18); g.translate(0.31, 1.18, 0); put('driver', g, SHIRT); }
  ball('driver', SKIN, 0.1, 0.42, 1.56, 0, 0.95, 1.1, 0.9); ball('driver', CAP, 0.105, 0.42, 1.62, 0, 1, 0.55, 0.95); box('driver', CAP, 0.1, 0.015, 0.16, 0.53, 1.6, 0);   // tête, casquette
  tube('driver', SKIN, 0.04, [0.41, 1.38, 0], [0.42, 1.48, 0]);
  for (const s of [-1, 1]) {
    tube('detail', PANTS, 0.068, [0.26, 0.95, 0.11*s], [0.58, 0.9, 0.15*s]); tube('detail', PANTS, 0.056, [0.58, 0.9, 0.15*s], [0.52, 0.42, 0.18*s]); box('detail', DARK, 0.2, 0.07, 0.09, 0.56, 0.38, 0.19*s);   // jambes, pieds
    tube('driver', SHIRT, 0.048, [0.38, 1.38, 0.19*s], [0.58, 1.2, 0.27*s]); tube('driver', SKIN, 0.038, [0.58, 1.2, 0.27*s], [0.8, 1.19, 0.31*s]);   // bras
  }

  // ================= benne =================
  const BX0 = -1.58, BX1 = -0.04, BW = 0.63, FL = 0.68, WH = 0.42, BL = BX1 - BX0, BC = (BX0 + BX1)/2;
  box('body', null, BL, 0.06, 2*BW, BC, FL - 0.03, 0);   // plancher
  for (const s of [-1, 1]) {
    box('body', null, BL, WH, 0.03, BC, FL + WH/2, BW*s);   // flancs
    for (const y of [0.1, 0.22, 0.33]) box('body', null, BL - 0.1, 0.035, 0.016, BC, FL + y, (BW + 0.02)*s);   // nervures embouties
    box('body', null, BL, 0.04, 0.06, BC, FL + WH, BW*s);   // rebord
    for (let k = 0; k <= 4; k++) { const x = BX0 + 0.03 + k*(BL - 0.06)/4; tube('body', null, 0.018, [x, FL + WH, BW*s], [x, 1.36, BW*s]); }   // ridelles
    tube('body', null, 0.022, [BX0 + 0.03, 1.36, BW*s], [BX1, 1.36, BW*s]);
    for (let k = 0; k < 8; k++) box('detail', k % 2 ? [0.92, 0.92, 0.9] : [0.75, 0.04, 0.03], 0.18, 0.045, 0.006, BX0 + 0.12 + k*0.18, FL - 0.03, (BW + 0.006)*s);   // bande réfléchissante sur le côté
    box('detail', DARK, 0.012, 0.3, 0.2, -1.12, 0.3, 0.5*s);   // bavettes
  }
  // ridelle arrière (hayon) et bande réfléchissante
  box('body', null, 0.03, WH, 2*BW, BX0, FL + WH/2, 0);
  for (const y of [0.1, 0.22, 0.33]) box('body', null, 0.016, 0.035, 2*BW - 0.1, BX0 - 0.02, FL + y, 0);
  for (const s of [-1, 1]) tube('detail', GREY, 0.008, [BX0 - 0.02, FL + WH - 0.03, (BW - 0.03)*s], [BX0 - 0.03, FL + 0.18, (BW + 0.02)*s]);   // chaînes du hayon
  for (let k = 0; k < 7; k++) box('detail', k % 2 ? [0.92, 0.92, 0.9] : [0.75, 0.04, 0.03], 0.006, 0.045, 0.17, BX0 - 0.02, FL - 0.03, -0.54 + k*0.18);
  // haut dossier derrière le conducteur : tôle en bas, cadre tubulaire au-dessus
  box('body', null, 0.03, 0.66, 2*BW, BX1, FL + 0.33, 0);
  for (const z of [-BW, -0.22, 0.22, BW]) tube('body', null, 0.02, [BX1, FL + 0.66, z], [BX1, 1.68, z]);
  tube('body', null, 0.024, [BX1, 1.68, -BW], [BX1, 1.68, BW]); tube('body', null, 0.018, [BX1, 1.52, -BW], [BX1, 1.52, BW]);
  // châssis, ressorts à lames, essieu arrière
  const AX = -0.8;
  for (const s of [-1, 1]) { box('detail', DARK, BL + 0.2, 0.08, 0.06, BC + 0.1, 0.58, 0.36*s); box('detail', DARK, 0.9, 0.05, 0.07, AX, 0.42, 0.36*s); box('detail', DARK, 0.06, 0.14, 0.07, AX, 0.5, 0.36*s); }
  tube('detail', DARK, 0.04, [AX, R, -0.42], [AX, R, 0.42]); ball('detail', DARK, 0.12, AX, R, 0, 0.8, 1, 1);   // pont et différentiel
  tube('detail', DARK, 0.025, [AX + 0.1, R, 0], [0.4, 0.4, 0]);   // arbre de transmission
  // feux arrière rectangulaires, plaque
  for (const s of [-1, 1]) { box('rear', null, 0.02, 0.08, 0.2, BX0 - 0.025, 0.54, 0.42*s); box('detail', [1, 0.5, 0.05], 0.021, 0.08, 0.05, BX0 - 0.026, 0.54, 0.555*s); box('detail', DARK, 0.03, 0.1, 0.28, BX0 - 0.01, 0.54, 0.45*s); }
  box('detail', [0.92, 0.92, 0.88], 0.012, 0.11, 0.24, BX0 - 0.03, 0.5, 0);

  const out = {}; for (const k in sets) { const m = mergeGeometries(sets[k]); if (!['detail', 'solo', 'driver', 'bars'].includes(k)) m.deleteAttribute('color'); out[k] = m; }
  out.detailSolo = out.solo; out.drvGeo = out.driver; { const BP = [0.9, 1.15, 0]; out.bars.translate(-BP[0], -BP[1], -BP[2]); out.steer = { geo: out.bars, pos: BP, axis: [-0.26, 0.97, 0], gain: 1 }; }   // guidon : tourne avec la direction
  // roue : pneu ballon noir + jante grise à moyeu
  const pc = (g, c) => { g = g.toNonIndexed(); g.deleteAttribute('uv'); const n = g.attributes.position.count, a = new Float32Array(n*3); for (let i = 0; i < n; i++) a.set(c, i*3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const w = mergeGeometries([pc(new THREE.CylinderGeometry(R, R, 0.17, 16), RUBBER), pc(new THREE.CylinderGeometry(R*0.6, R*0.6, 0.175, 12), [0.55, 0.56, 0.6]), pc(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8), CHROME)]);
  w.rotateX(Math.PI/2); out.wheelGeo = w;
  out.wheels = [{ x: FX, y: R, z: 0, r: R, w: 0.17, front: true }, { x: AX, y: R, z: 0.5, r: R, w: 0.17, front: false }, { x: AX, y: R, z: -0.5, r: R, w: 0.17, front: false }];
  out.len = 3.1; out.wb = FX - AX;
  return out;
}
