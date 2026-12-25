// Camion de marchandises ouest-africain (type Mercedes / Renault à capot, comme on en voit sur les routes de Bamako) : cabine haute à pare-brise
// et rétroviseurs sur bras, capot court avec calandre chromée et phares ronds, ailes sur les roues avant, pare-chocs, longerons, ponts arrière
// jumelés (tandem), réservoir, pot d'échappement vertical derrière la cabine, plateau à ridelles de bois peintes et montants, chargement très haut
// (sacs à l'arrière, grande bâche verte ficelée), bandes réfléchissantes, feux et plaque arrière, bavettes.
// Repère du jeu : x = avant, y = haut, z = côté ; sol à y = 0 ; roues de 0,50 m (essieux avant x = 2,6, tandem x = -2,4 et -1,05, voie ±1,0).
//   body   : tôle peinte (cabine, capot, ailes, ridelles) sans couleur de sommet : teintée par la couleur de l'instance (blanc, bleu, orange)
//   detail : pièces aux couleurs fixes (vitres, chromes, bois, châssis, bâche, sacs, réflecteurs)
//   front  : verres des phares ; rear : feux arrière ; wheelGeo : roue (pneu + jante) à couleurs de sommet
// Limites : le trafic et le joueur placent les phares à y 0,9 / z ±0,55 et les clignotants à y 1,0, aux coins de la boîte du « detail » (x max, x min, z max - 0,07) ;
// le détail ne dépasse donc pas 1,2 m de chaque côté et les pare-chocs ont leurs coins à cette hauteur.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CHROME = [0.78, 0.78, 0.8], DARK = [0.07, 0.07, 0.08], GREY = [0.26, 0.27, 0.3], STEEL = [0.4, 0.41, 0.44], RUBBER = [0.04, 0.04, 0.045], GLASS = [0.05, 0.08, 0.11], SEAT = [0.22, 0.18, 0.15];
const WOOD = [0.42, 0.28, 0.15], TARP = [0.17, 0.33, 0.21], ROPE = [0.78, 0.7, 0.5], SACK1 = [0.78, 0.67, 0.44], SACK2 = [0.86, 0.8, 0.64], AMBER = [1, 0.5, 0.05], RED = [0.7, 0.05, 0.04], WHITE = [0.93, 0.93, 0.9];
export const WHEEL_R = 0.5;

export function buildCamion() {
  const sets = { body: [], detail: [], trf: [], solo: [], steer: [], roofl: [], wip: [], glass: [], front: [], rear: [] };
  const put = (set, g, col) => { if (g.index) g = g.toNonIndexed(); for (const a of ['uv', 'uv1', 'uv2']) if (g.attributes[a]) g.deleteAttribute(a); if (!g.attributes.normal) g.computeVertexNormals();
    if (set === 'detail' || set === 'trf' || set === 'solo' || set === 'steer' || set === 'roofl' || set === 'wip') { const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    sets[set].push(g); };
  const quad = (set, col, a, b, c, d) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.computeVertexNormals(); put(set, g, col); };   // face simple (sens des sommets : normale vers l'extérieur)
  const box = (set, col, sx, sy, sz, x, y, z, rz = 0, ry = 0) => { const g = new THREE.BoxGeometry(sx, sy, sz); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); g.translate(x, y, z); put(set, g, col); };
  const tube = (set, col, r, a, b, seg = 6) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), seg, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize())); g.translate((A.x + B.x)/2, (A.y + B.y)/2, (A.z + B.z)/2); put(set, g, col); };
  const disc = (set, col, r, d, x, y, z, seg = 12) => { const g = new THREE.CylinderGeometry(r, r, d, seg); g.rotateZ(-Math.PI/2); g.translate(x, y, z); put(set, g, col); };   // axe le long de x
  // profil de côté (x, y) extrudé sur la largeur w (centré en z + zc)
  const side = (set, col, pts, w, bevel = 0.03, zc = 0) => { const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: w - 2*bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 6 }); g.translate(0, 0, -(w - 2*bevel)/2 + zc); put(set, g, col); };

  // ================= châssis, essieux, réservoir =================
  for (const s of [-1, 1]) {
    box('detail', DARK, 6.5, 0.2, 0.12, -0.35, 0.92, 0.45*s);                                   // longerons
    for (const x of [-2.4, -1.05, 2.6]) { box('detail', STEEL, x === 2.6 ? 0.2 : 1.0, 0.06, 0.14, x, x === 2.6 ? 0.66 : 0.64, 0.75*s); }   // ressorts à lames
  }
  for (const x of [2.6, -2.4, -1.05]) tube('detail', DARK, 0.07, [x, WHEEL_R, -0.85], [x, WHEEL_R, 0.85]);   // essieux
  { const g = new THREE.SphereGeometry(0.16, 7, 5); g.scale(0.9, 0.9, 1); g.translate(-1.7, 0.5, 0); put('detail', g, GREY); }   // pont arrière
  tube('detail', DARK, 0.04, [1.6, 0.8, 0], [-1.7, 0.55, 0]);                                     // arbre de transmission
  for (const x of [1.5, -0.2, -2.0]) box('detail', DARK, 0.1, 0.1, 0.95, x, 0.9, 0);             // traverses
  { const g = new THREE.CylinderGeometry(0.27, 0.27, 1.0, 9); g.rotateZ(Math.PI/2); g.translate(0.75, 0.78, 0.8); put('detail', g, [0.55, 0.56, 0.6]); }   // réservoir
  box('detail', [0.12, 0.12, 0.13], 0.7, 0.28, 0.3, 0.75, 0.82, -0.8);                           // coffre à outils / batteries
  for (const s of [-1, 1]) box('detail', RUBBER, 0.03, 0.42, 0.3, -2.98, 0.47, 1.0*s);             // bavettes derrière le tandem
  for (const s of [-1, 1]) box('detail', DARK, 2.5, 0.03, 0.32, -1.72, 1.03, 1.0*s);               // garde-boue du tandem

  // ================= pare-chocs, calandre, phares =================
  box('detail', STEEL, 0.2, 0.38, 2.3, 3.6, 0.79, 0);                                              // pare-chocs avant (haut à y = 0,98)
  box('detail', CHROME, 0.04, 0.06, 2.3, 3.71, 0.9, 0);                                            // liseré chromé
  for (const s of [-1, 1]) { box('detail', AMBER, 0.05, 0.1, 0.16, 3.42, 1.05, 0.99*s); box('detail', DARK, 0.1, 0.12, 0.18, 3.62, 1.0, 1.1*s); }   // clignotants d'ailes, supports des clignotants
  box('detail', CHROME, 0.05, 0.82, 0.9, 3.48, 1.14, 0);                                           // cadre de calandre chromé
  for (let k = 0; k < 6; k++) box('detail', DARK, 0.06, 0.055, 0.78, 3.49, 0.86 + k*0.12, 0);       // lamelles
  disc('detail', CHROME, 0.065, 0.04, 3.5, 1.58, 0);                                               // étoile
  for (const s of [-1, 1]) { disc('detail', CHROME, 0.17, 0.06, 3.47, 0.95, 0.66*s, 12); disc('front', null, 0.125, 0.02, 3.5, 0.95, 0.66*s, 12); }   // phares ronds : couronne chromée + verre
  box('detail', [0.92, 0.9, 0.84], 0.03, 0.14, 0.42, 3.71, 0.62, 0);                              // plaque avant (sur le bas du pare-chocs)

  // ================= capot, ailes avant, cabine =================
  side('body', null, [[2.5, 0.9], [3.43, 0.84], [3.47, 1.0], [3.47, 1.48], [3.36, 1.6], [2.5, 1.72]], 1.7, 0.03);   // capot
  for (const s of [-1, 1]) {   // ailes : tôle avec passage de roue autour de l'essieu avant (x = 2,6)
    const sh = new THREE.Shape(); sh.moveTo(1.95, 0.9); sh.lineTo(1.95, 1.3); sh.lineTo(3.3, 1.3); sh.lineTo(3.44, 1.2); sh.lineTo(3.44, 0.9); sh.lineTo(3.074, 0.9); sh.absarc(2.6, 0.5, 0.62, 0.7, Math.PI - 0.7, false); sh.lineTo(1.95, 0.9);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.24, bevelEnabled: false, curveSegments: 6 }); g.translate(0, 0, s > 0 ? 0.88 : -1.12); put('body', g, null); }
  // cabine ouverte : coque (parois, portières, plancher), montants, pavillon, vitrage franc (pare-brise incliné + 2 vitres de portière) ; on voit le conducteur (personnage du jeu) à travers
  const CX0 = 1.28, CX1 = 2.52, BELT = 1.78, ROOF = 2.45, GL = [0.06, 0.1, 0.15];
  for (const s of [-1, 1]) {
    box('body', null, CX1 - CX0, BELT - 1.05, 0.07, (CX0 + CX1)/2, (1.05 + BELT)/2, 1.015*s);        // portière / bas de caisse
    box('body', null, 0.12, ROOF - BELT, 0.14, CX0 + 0.12, (BELT + ROOF)/2, 0.98*s);                  // montant arrière
    box('body', null, 0.15, 0.66, 0.1, 2.41, 2.08, 0.98*s, 0.19);                                     // montant avant incliné (A-pillar)
  }
  box('body', null, 0.07, ROOF - 1.05, 2.1, CX0 + 0.035, (1.05 + ROOF)/2, 0);                          // paroi arrière de la cabine
  box('body', null, 0.07, BELT - 1.05, 2.1, CX1 - 0.035, (1.05 + BELT)/2, 0);                          // paroi avant (tablier)
  box('body', null, 0.1, 0.07, 2.1, 2.5, BELT + 0.01, 0);                                              // bas du pare-brise
  box('body', null, 1.2, 0.08, 2.1, 1.87, ROOF - 0.04, 0);                                             // pavillon
  box('body', null, 0.16, 0.1, 2.1, 2.44, 2.39, 0, 0.19);                                              // traverse haute du pare-brise
  box('body', null, 0.22, 0.04, 1.96, 2.56, 2.46, 0, -0.22);                                           // visière courte, au-dessus de la vitre
  // vitres : sombres opaques pour le trafic (detail), une seule peau bleutée translucide pour la voiture du joueur (glass)
  const WS = 0.91, ZG = 1.035;
  for (const set of ['trf', 'glass']) {
    quad(set, GL, [2.5, BELT, WS], [2.5, BELT, -WS], [2.38, 2.38, -WS], [2.38, 2.38, WS]);              // pare-brise
    quad(set, GL, [1.4, BELT, ZG], [2.3, BELT, ZG], [2.3, 2.38, ZG], [1.4, 2.38, ZG]);                   // vitre côté +z
    quad(set, GL, [1.4, BELT, -ZG], [1.4, 2.38, -ZG], [2.3, 2.38, -ZG], [2.3, BELT, -ZG]);               // vitre côté -z (conducteur)
  }
  const wp = (t, z) => [2.5 - 0.12*t + 0.03, BELT + 0.6*t + 0.006, z];
  tube('wip', DARK, 0.012, wp(0.05, -0.3), wp(0.66, -0.8), 4); tube('wip', DARK, 0.012, wp(0.05, 0.5), wp(0.66, 0.0), 4);   // essuie-glaces (maillage à part : masqués en vue cabine, js/cockpit.js a les siens qui balaient)
  for (const s of [-1, 1]) {
    box('detail', DARK, 0.012, 0.7, 0.03, 1.5, 1.42, 1.06*s); box('detail', DARK, 0.1, 0.03, 0.03, 1.64, 1.68, 1.07*s);   // joint et poignée de portière
    box('detail', STEEL, 0.5, 0.05, 0.16, 1.85, 0.97, 1.12*s);                                    // marchepied
    tube('detail', CHROME, 0.012, [2.42, 1.92, 1.04*s], [2.37, 1.98, 1.17*s]); tube('detail', CHROME, 0.012, [2.42, 2.25, 1.04*s], [2.37, 2.12, 1.17*s]);   // bras de rétroviseur
    box('detail', DARK, 0.06, 0.4, 0.04, 2.37, 2.05, 1.18*s);                                      // rétroviseur
  }
  for (const z of [-0.5, 0, 0.5]) box('roofl', AMBER, 0.08, 0.06, 0.12, 2.3, 2.5, z);             // feux de gabarit sur le toit
  // intérieur (voiture du joueur seulement) : plancher, planche de bord, volant, deux sièges
  box('solo', DARK, 1.1, 0.04, 1.9, 1.85, 1.08, 0); box('solo', [0.14, 0.14, 0.15], 0.3, 0.16, 1.9, 2.33, 1.77, 0);
  // volant : pièce à part (steer), qui tourne avec la direction (vue extérieure à travers la vitre) ; la vue cabine (js/cockpit.js) le remplace par son propre volant, avec les mains
  const SW = [2.1, 1.9, -0.5]; tube('steer', DARK, 0.028, [2.3, 1.72, -0.5], SW, 6);
  { const g = new THREE.TorusGeometry(0.19, 0.022, 5, 14); g.rotateY(-Math.PI/2); g.rotateZ(-0.9); g.translate(...SW); put('steer', g, [0.1, 0.1, 0.11]); }
  box('steer', DARK, 0.04, 0.04, 0.34, SW[0], SW[1], SW[2], -0.9);
  for (const z of [-0.5, 0.5]) { box('solo', SEAT, 0.55, 0.3, 0.52, 1.68, 1.27, z); box('solo', SEAT, 0.1, 0.66, 0.52, 1.47, 1.78, z, 0.1); box('solo', SEAT, 0.08, 0.22, 0.3, 1.45, 2.2, z, 0.1); }
  tube('detail', CHROME, 0.065, [1.215, 1.1, 0.98], [1.215, 2.72, 0.98], 8); disc('detail', DARK, 0.075, 0.06, 1.215, 2.74, 0.98, 8);   // pot d'échappement vertical

  // ================= plateau, ridelles, montants =================
  const BX0 = -3.5, BX1 = 1.14, BL = BX1 - BX0, BC = (BX0 + BX1)/2;
  box('detail', WOOD, BL, 0.1, 2.3, BC, 1.09, 0);                                                    // plancher
  for (const s of [-1, 1]) {
    box('body', null, BL, 0.62, 0.06, BC, 1.45, 1.12*s);                                             // ridelle basse peinte
    for (const y of [1.78, 2.12, 2.46]) box('detail', WOOD, BL, 0.07, 0.07, BC, y, 1.15*s);           // lisses
    for (let k = 0; k < 6; k++) { const x = BX0 + 0.05 + k*(BL - 0.1)/5; box('detail', WOOD, 0.08, 1.4, 0.08, x, 1.76, 1.15*s); }   // montants
    box('detail', RED, BL - 0.1, 0.1, 0.012, BC, 1.28, 1.15*s); box('detail', [0.95, 0.78, 0.1], BL - 0.1, 0.05, 0.012, BC, 1.52, 1.15*s);   // bandes peintes
  }
  box('body', null, 0.06, 0.62, 2.24, BX0 + 0.03, 1.45, 0);                                          // ridelle arrière
  box('body', null, 0.1, 1.1, 2.26, BX1 - 0.04, 1.7, 0);                                           // dosseret derrière la cabine
  for (const y of [1.78, 2.12]) box('detail', WOOD, 0.07, 0.07, 2.3, BX0 + 0.02, y, 0);              // lisses arrière
  for (const z of [-1.15, 0, 1.15]) box('detail', WOOD, 0.08, 1.4, 0.08, BX0 + 0.02, 1.76, z);
  // pare-chocs / poutre arrière, feux, plaque, réflecteurs
  box('detail', STEEL, 0.14, 0.22, 2.3, -3.53, 0.72, 0);
  for (const s of [-1, 1]) { box('detail', DARK, 0.1, 0.2, 0.34, -3.56, 0.95, 0.68*s); box('rear', null, 0.03, 0.14, 0.26, -3.62, 0.95, 0.68*s); box('detail', AMBER, 0.032, 0.05, 0.1, -3.6, 1.01, 0.98*s); }
  box('detail', [0.92, 0.9, 0.84], 0.03, 0.15, 0.5, -3.62, 0.72, 0);
  for (let k = 0; k < 8; k++) box('detail', k % 2 ? WHITE : RED, 0.012, 0.07, 0.27, -3.545, 1.2, -0.95 + k*0.27);

  // ================= chargement =================
  { const sh = new THREE.Shape(); sh.moveTo(-1.12, 1.9); sh.lineTo(-1.12, 2.6); sh.lineTo(-0.95, 3.0); sh.lineTo(-0.55, 3.27); sh.lineTo(0, 3.35); sh.lineTo(0.55, 3.27); sh.lineTo(0.95, 3.0); sh.lineTo(1.12, 2.6); sh.lineTo(1.12, 1.9);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 4.0, bevelEnabled: false }); g.rotateY(Math.PI/2); g.translate(-2.95, 0, 0); put('detail', g, TARP); }   // bâche tendue sur le chargement
  for (const x of [-2.6, -1.6, -0.6, 0.4]) { const sh = new THREE.Shape(); sh.moveTo(-1.14, 1.9); sh.lineTo(-1.14, 2.6); sh.lineTo(-0.96, 3.02); sh.lineTo(-0.56, 3.29); sh.lineTo(0, 3.37); sh.lineTo(0.56, 3.29); sh.lineTo(0.96, 3.02); sh.lineTo(1.14, 2.6); sh.lineTo(1.14, 1.9);
    sh.lineTo(1.1, 1.9); sh.lineTo(1.1, 2.6); sh.lineTo(0.93, 2.99); sh.lineTo(0.54, 3.25); sh.lineTo(0, 3.33); sh.lineTo(-0.54, 3.25); sh.lineTo(-0.93, 2.99); sh.lineTo(-1.1, 2.6); sh.lineTo(-1.1, 1.9);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false }); g.rotateY(Math.PI/2); g.translate(x, 0, 0); put('detail', g, ROPE); }   // sangles qui ceinturent la bâche
  // sacs empilés à l'arrière (au-dessus de la ridelle, jusqu'à la bâche)
  { let seed = 7; const rnd = () => (seed = (seed*16807) % 2147483647)/2147483647;
    for (let j = 0; j < 4; j++) for (let i = 0; i < (j < 3 ? 3 : 2); i++) { const w = j < 3 ? 0.74 : 0.8, z = (i - (j < 3 ? 1 : 0.5))*0.78 + (rnd() - 0.5)*0.05;
      box('detail', (i + j) % 2 ? SACK1 : SACK2, 0.42, 0.34, w, -3.2, 1.32 + j*0.35, z, (rnd() - 0.5)*0.12, (rnd() - 0.5)*0.12); }
    for (let i = 0; i < 2; i++) box('detail', i ? SACK1 : SACK2, 0.5, 0.34, 0.76, -3.12, 2.72 + 0.0, (i - 0.5)*0.8, 0, (rnd() - 0.5)*0.1); }
  for (let i = 0; i < 2; i++) box('detail', i ? SACK2 : SACK1, 0.78, 0.34, 0.5, -1.2 + i*1.6, 3.5, (i - 0.5)*0.3, 0, 0.25*(i ? 1 : -1));   // deux sacs attachés sur le dessus

  const mg = (a) => mergeGeometries(a), out = { body: mg(sets.body), front: mg(sets.front), rear: mg(sets.rear), glass: mg(sets.glass) };
  out.detail = mg([...sets.detail, ...sets.trf, ...sets.roofl, ...sets.wip]);       // trafic / camions garés : vitres sombres opaques, pas d'intérieur
  out.detailSolo = mg(sets.detail); out.drvGeo = mg([...sets.roofl, ...sets.solo, ...sets.wip]);   // en vue cabine l'intérieur de la caisse (plancher, planche, sièges), les feux de toit et les essuie-glaces sont masqués : js/cockpit.js reconstruit l'habitacle   // feux de gabarit du toit : maillage à part, masqué en vue cabine (le pavillon est coupé)
  { const sg = mg(sets.steer); sg.translate(-SW[0], -SW[1], -SW[2]); out.steer = { geo: sg, pos: SW, axis: [-0.62, 0.78, 0], gain: 7 }; }   // gain : rotation du volant (rad) pour 1 rad de braquage des roues   // voiture du joueur : intérieur visible à travers la vitre translucide (glass)
  for (const k of ['body', 'front', 'rear', 'glass']) out[k].deleteAttribute('color');
  // roue : pneu, jante, moyeu et croisillon sombre (pour voir tourner la roue)
  const pc = (g, c) => { if (g.index) g = g.toNonIndexed(); if (g.attributes.uv) g.deleteAttribute('uv'); const n = g.attributes.position.count, a = new Float32Array(n*3); for (let i = 0; i < n; i++) a.set(c, i*3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const cyl = (r, w, seg, c) => { const g = new THREE.CylinderGeometry(r, r, w, seg); g.rotateX(Math.PI/2); return pc(g, c); };
  const cross = (a, c) => { const g = mergeGeometries([new THREE.BoxGeometry(0.5, 0.07, 0.02).translate(0, 0, 0.16), new THREE.BoxGeometry(0.5, 0.07, 0.02).translate(0, 0, -0.16)].map(b => b.toNonIndexed())); g.rotateZ(a); return pc(g, c); };
  out.wheelGeo = mergeGeometries([cyl(WHEEL_R, 0.3, 12, RUBBER), cyl(0.3, 0.32, 10, [0.6, 0.61, 0.64]), cyl(0.09, 0.36, 6, [0.3, 0.3, 0.33]), cross(0, [0.12, 0.12, 0.13]), cross(Math.PI/2, [0.12, 0.12, 0.13])]);
  out.wheels = [[-2.4, 1], [-2.4, -1], [-1.05, 1], [-1.05, -1], [2.6, 1], [2.6, -1]].map(([x, z]) => ({ x, y: WHEEL_R, z, r: WHEEL_R, w: 0.3, front: x > 0 }));
  out.len = 7.2; out.wb = 5;
  return out;
}
