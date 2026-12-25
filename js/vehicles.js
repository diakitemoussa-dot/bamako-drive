// Vehicle models (exported from the Blender library): body (tintable), details, lights, separate wheels. Used by the player car and by the instanced AI fleet.
import * as THREE from 'three';
import { makeApprenti } from './apprenti.js';
import { buildKatakatani } from './katakatani.js';
import { buildCamion } from './camion.js';
import { buildJakarta } from './moto_jakarta.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODY_SPECS, buildCarGeometry, buildCarProxyGeometry } from './ny_cars.js';
import { withReflection } from './reflections.js';
import { loadHeroModel, HeroModel } from './hero_model.js';   // conducteur 3D du joueur (personnage du jeu)
export const KINDS = ['taxi', 'sedan', 'suv', 'pickup', 'sotrama', 'truck', 'moto', 'tricycle'];
export const NAMES = { taxi: 'Taxi', sedan: 'Berline', suv: '4x4', pickup: 'Pick-up', sotrama: 'Sotrama', truck: 'Beni Ba', moto: 'Moto Jakarta', tricycle: 'Katakatani' };
export const PHYS = {   // vmax m/s, a0 m/s2 (0-30 km/h), grip, steer max (rad), brake m/s2
  taxi: { vmax: 44, a0: 5.6, grip: 1.05, steer: 0.62, brake: 9.5, mass: 1300 }, sedan: { vmax: 50, a0: 6.2, grip: 1.1, steer: 0.62, brake: 10, mass: 1250 },
  suv: { vmax: 47, a0: 5.4, grip: 1.0, steer: 0.58, brake: 9.5, mass: 1900 }, pickup: { vmax: 42, a0: 4.8, grip: 0.95, steer: 0.58, brake: 9, mass: 1900 },
  sotrama: { vmax: 31, a0: 3.2, grip: 0.85, steer: 0.55, brake: 8, mass: 2400 }, truck: { vmax: 27, a0: 2.4, grip: 0.8, steer: 0.5, brake: 7.5, mass: 7500 },
  moto: { vmax: 52, a0: 8.0, grip: 1.15, steer: 0.5, brake: 10, mass: 190 }, tricycle: { vmax: 19, a0: 2.2, grip: 0.8, steer: 0.62, brake: 6, mass: 600 } };
export const BODY_COLORS = { taxi: [[0.96, 0.8, 0.08], [0.98, 0.72, 0.06]], sedan: [[0.92, 0.92, 0.9], [0.72, 0.74, 0.77], [0.08, 0.08, 0.09], [0.7, 0.1, 0.1], [0.12, 0.26, 0.55], [0.34, 0.36, 0.4]],
  suv: [[0.08, 0.08, 0.09], [0.92, 0.92, 0.9], [0.34, 0.36, 0.4], [0.55, 0.1, 0.1]], pickup: [[0.92, 0.92, 0.9], [0.72, 0.64, 0.5], [0.12, 0.26, 0.55]], sotrama: [[0.1, 0.48, 0.17], [0.08, 0.42, 0.14], [0.17, 0.52, 0.38], [0.12, 0.5, 0.3]],
  truck: [[0.92, 0.92, 0.9], [0.12, 0.26, 0.55], [0.85, 0.4, 0.1]], moto: [[0.75, 0.12, 0.1], [0.12, 0.25, 0.6], [0.08, 0.08, 0.09], [0.1, 0.45, 0.2], [0.95, 0.78, 0.1]], tricycle: [[0.09, 0.2, 0.7], [0.07, 0.16, 0.58], [0.11, 0.25, 0.78], [0.6, 0.07, 0.05]] };   // katakatani : bleu surtout (photos), parfois rouge

const geo = (g, withColor) => { if (!g) return null; const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3)); if (withColor) b.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3)); return b; };

// ---------- carrosseries de Slop New York (js/ny_cars.js) pour taxi, berline, 4x4, pick-up et sotrama ----------
// repère New York : +z avant, x côté, y haut ; repère Bamako Drive : +x avant (rotation de 90° autour de y)
const NY_OF = { taxi: 'bamakoTaxi', sedan: 'sedan', suv: 'suv', pickup: 'pickup', sotrama: 'sotrama' };
const GLASS = [0.05, 0.07, 0.09], TRIM = [0.045, 0.045, 0.05];
/** garde les triangles des parties demandées (partId) ; couleur de sommet par partie si cols est donné */
function pickParts(g, ids, cols, rz, inc, exc) {   // inc / exc : triangles à prendre / à laisser en plus (par indice t)
  const P = g.attributes.partId.array, I = g.index.array, A = g.attributes.position.array, keep = [];
  const roof = (t) => { const a = I[t]*3, b = I[t + 1]*3, c = I[t + 2]*3, ux = A[b] - A[a], uy = A[b + 1] - A[a + 1], uz = A[b + 2] - A[a + 2], vx = A[c] - A[a], vy = A[c + 1] - A[a + 1], vz = A[c + 2] - A[a + 2];
    const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx; const cx = (A[a] + A[b] + A[c])/3; return ny/Math.hypot(nx, ny, nz) > 0.45 && (!rz || (cx < rz[1] + 0.2 && cx > rz[0] - 0.2)); };   // pavillon (toit) : vers le ciel
  for (let t = 0; t < I.length; t += 3) { const id = Math.round(P[I[t]]); if (exc && exc(t, id)) continue; if (ids.includes(id) || (rz && ids.includes(0) && id === 1 && roof(t)) || (inc && inc(t, id))) keep.push(I[t], I[t + 1], I[t + 2]); }   // le tri toit / vitre se fait ensuite pixel par pixel
  if (!keep.length) return null;
  const o = new THREE.BufferGeometry(); o.setAttribute('position', g.attributes.position); o.setAttribute('normal', g.attributes.normal); o.setAttribute('partId', g.attributes.partId); o.setIndex(keep);
  if (cols) { const c = new Float32Array(g.attributes.position.count*3); for (let v = 0; v < P.length; v++) c.set(cols[Math.round(P[v])] || [1, 1, 1], v*3); o.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  return o;
}
/** phares / feux : plaques qui épousent la face avant (ou arrière) de la carrosserie, aux endroits donnés par la table New York */
function lampGeometry(body, lamp, front) {
  if (!lamp) return null; const p = body.attributes.position.array;
  const u0 = lamp.inner[0], u1 = Math.min(lamp.outer[0], lamp.inner[0] + 0.4), y0 = Math.min(lamp.inner[1], lamp.outer[1]), y1 = Math.max(lamp.inner[2], lamp.outer[2]);
  const surf = (u, y) => { let z = front ? -1e9 : 1e9; for (let i = 0; i < p.length; i += 3) { if (Math.abs(Math.abs(p[i]) - u) > 0.07 || Math.abs(p[i + 1] - y) > 0.08) continue; z = front ? Math.max(z, p[i + 2]) : Math.min(z, p[i + 2]); } return Math.abs(z) > 1e8 ? null : z + (front ? 0.012 : -0.012); };
  const pos = [], N = 4;
  for (const s of [-1, 1]) for (let k = 0; k < N; k++) { const ua = u0 + (u1 - u0)*k/N, ub = u0 + (u1 - u0)*(k + 1)/N;
    const q = [[ua, y0], [ub, y0], [ub, y1], [ua, y1]].map(([u, y]) => { const z = surf(u, y); return z === null ? null : [s*u, y, z]; }); if (q.some(v => v === null)) continue;
    for (const t of [[0, 1, 2], [0, 2, 3], [0, 2, 1], [0, 3, 2]]) for (const v of t) pos.push(...q[v]); }   // deux faces (visible des deux côtés)
  if (!pos.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}

// ---------- détails peints par le code (comme le matériau de Slop New York, mais en WebGL) ----------
// carrosserie : joints de portières, poignées, liseré chromé, bas de caisse, calandre, prise d'air, joint de capot, coffre,
// plaques ; vitres : reflet du ciel selon l'angle, montants noirs ; roues : pneu, jante alliage à 5 branches ; enseigne TAXI
const curveAt = (c, z) => { if (!c || !c.length) return 0; const s = [...c].sort((a, b) => b[0] - a[0]); if (z >= s[0][0]) return s[0][1]; for (let i = 1; i < s.length; i++) if (z >= s[i][0]) { const [z0, v0] = s[i - 1], [z1, v1] = s[i]; return v1 + (v0 - v1)*(z - z1)/(z0 - z1 || 1); } return s[s.length - 1][1]; };
const box2 = (o) => { if (!o) return [0, 0, 0, 0]; let mx = 0, y0 = 9, y1 = -9; for (const [x, y] of o) { mx = Math.max(mx, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [mx, y0, y1, 1]; };
const V4 = (a) => new THREE.Vector4(a[0] ?? 99, a[1] ?? 99, a[2] ?? 99, a[3] ?? 99);
function nyUniforms(spec, lift) {
  const L = (y) => lift && y > 0.85 ? 0.85 + (y - 0.85)*1.45 : y, belt = L(curveAt(spec.edge, 0)), sh = L(curveAt(spec.shoulder, 0));
  const pl = spec.plates || [0.5, 0.7], lid = (spec.rear && spec.rear.lid) || [0.6, 0.6];
  return { uDoors: { value: V4(spec.doors || []) }, uHandles: { value: V4(spec.handles || []) }, uPillars: { value: V4((spec.cabin && spec.cabin.pillars) || []) },
    uBelt: { value: belt }, uHandleY: { value: (sh + belt)/2 + 0.02 }, uSill: { value: curveAt(spec.sill, 0) }, uClad: { value: spec.cladding || 0 },
    uGrille: { value: V4(box2(spec.front && spec.front.grille && spec.front.grille.outline).map(L)) }, uIntake: { value: V4(box2(spec.front && spec.front.intake && spec.front.intake.outline).map(L)) },
    uPlates: { value: new THREE.Vector2(L(pl[0]), L(pl[1])) }, uLid: { value: new THREE.Vector2(lid[0], L(lid[1])) }, uHood: { value: L((spec.front && spec.front.hood) || 0.8) },
    uChrome: { value: spec.chrome ? 1 : 0 }, uZ: { value: new THREE.Vector2(spec.zFront, spec.zRear) }, uCowl: { value: (spec.cabin && spec.cabin.cowl) || 0.8 },
    uSeats: { value: V4((spec.interior && spec.interior.seats) || []) }, uRoofF: { value: spec.cabin.roofFront }, uRoofR: { value: spec.cabin.roofRear }, uDeck: { value: spec.cabin.deck },
    uRoofY: { value: L(curveAt(spec.cabin.roofY, (spec.cabin.roofFront + spec.cabin.roofRear)/2)) }, uDashY: { value: belt + 0.03 },
    uBand: { value: spec.name === 'bamakoTaxi' ? 0.5 : 0 }, uWear: { value: { bamakoTaxi: 1, sedan: 0.6, suv: 0.45, pickup: 0.7, sotrama: 0.55 }[spec.name] || 0 }, uSot: { value: spec.name === 'sotrama' ? 1 : 0 }, uSlide: { value: new THREE.Vector3(...(spec.slidingDoor || [0, 0, 0])) }, uBandCol: { value: new THREE.Color(0.035, 0.5, 0.14) }, uCP: { value: 0 } };   // taxi de Bamako : bande verte en bas de caisse
}
const OBJ_VS = (s) => s.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vObj = position; vObjN = normal;');
// taxi de Bamako : bruit de valeur (usure de la peinture, poussière)
const TAXI_GLSL = `
float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y); }
`;
const BODY_FS = `
  { vec3 c = diffuseColor.rgb; float Z = vObj.x, X = abs(vObj.z), Y = vObj.y; vec3 N = normalize(vObjN);
    bool side = abs(N.z) > 0.55, fr = N.x > 0.5, rr = N.x < -0.5, top = N.y > 0.6; float seam = 0.0;
    if ((uSot > 0.5 || uBand > 0.0) && vPartB > 4.5 && vPartB < 5.5) c = vec3(0.03, 0.03, 0.035);   // rétroviseurs noirs (taxi, sotrama)
    if (uSot > 0.5) {   // sotrama : toit blanc, bas de caisse bleu et bande jaune (sauf les turquoise), vitres des passagers, porte latérale ouverte (côté trottoir)
      bool turq = c.b > c.g * 0.6;
      if (Y > 1.93 || (top && Y > 1.5)) c = vec3(0.82, 0.82, 0.8);
      else if (!turq && !top && Y < 0.66) c = vec3(0.04, 0.16, 0.55); else if (!turq && !top && Y < 0.72) c = vec3(0.85, 0.6, 0.03);
      if (side && Z < uRoofR - 0.05 && Z > uZ.y + 0.3 && Y > 1.2 && Y < 1.74) { float w = fract((Z - uZ.y) / 0.82); if (w > 0.07 && w < 0.93 && Y > 1.25 && Y < 1.7) c = vec3(0.03, 0.04, 0.05) + vec3(0.06, 0.08, 0.1) * (Y - 1.25) * 2.0; }   // vitres de passagers
      if (side && vObj.z > 0.0 && Z < uSlide.x && Z > uSlide.y && Y > uSill + 0.06 && Y < 1.78) c = vec3(0.025, 0.022, 0.02);   // porte latérale ouverte : intérieur sombre
    }
    if (uBand > 0.0 && Y < uBand && !top) c = uBandCol * (0.92 + 0.08 * fract(sin(dot(floor(vObj.xz * 3.0), vec2(12.9898, 78.233))) * 43758.5453));   // bande verte (taxi de Bamako)
    if (uWear > 0.0) {   // vieux véhicules (taxi surtout) : peinture fatiguée, poussière rouge en bas, bosses, toit délavé
      vec2 wp = side ? vec2(Z, Y) : (fr || rr) ? vec2(vObj.z, Y) : vec2(Z, vObj.z); float n1 = tNoise(wp*5.0 + vInst*31.0), n2 = tNoise(wp*21.0 + vInst*17.0);
      c *= 1.0 - uWear*(0.12 - 0.16*n1); c = mix(c, vec3(0.52, 0.34, 0.19), (1.0 - smoothstep(0.3, 0.95, Y))*(0.2 + 0.5*n2)*0.42*uWear);
      if (!top) c *= 1.0 - 0.2*uWear*smoothstep(0.7, 0.8, tNoise(wp*3.5 + vInst*57.0));
      if (top) c = mix(c, c*vec3(1.0, 0.93, 0.72), 0.45*uWear*tNoise(wp*2.5 + vInst*9.0));   // toit et capot délavés par le soleil
    }
    float dd =min(min(abs(Z - uDoors.x), abs(Z - uDoors.y)), min(abs(Z - uDoors.z), abs(Z - uDoors.w)));
    if (side && Y > uSill + 0.05 && Y < uBelt - 0.015) seam = max(seam, 1.0 - smoothstep(0.004, 0.01, dd));                              // joints de portières
    float hd = min(min(abs(Z - uHandles.x), abs(Z - uHandles.y)), min(abs(Z - uHandles.z), abs(Z - uHandles.w)));
    if (side && hd < 0.085 && abs(Y - uHandleY) < 0.016) c = uChrome > 0.5 ? vec3(0.78, 0.79, 0.81) : c*0.45;                             // poignées
    if (side && uChrome > 0.5 && abs(Y - (uBelt - 0.014)) < 0.009 && Z < uCowl && Z > uZ.y + 0.45) c = vec3(0.8, 0.81, 0.83);           // liseré chromé
    if (Y < uClad || (side && Y < uSill + 0.035)) c = vec3(0.07, 0.07, 0.075);                                                          // bas de caisse
    if (top && Z > uCowl && abs(X - 0.66) < 0.005) seam = 1.0;                                                                          // capot
    if (fr) {
      if (abs(Y - uHood) < 0.005) seam = 1.0;
      if (uGrille.w > 0.5 && X < uGrille.x && Y > uGrille.y && Y < uGrille.z) { c = vec3(0.05); if (fract(Y*30.0) < 0.3) c = vec3(0.2);  // calandre
        if (X > uGrille.x - 0.02 || Y < uGrille.y + 0.014 || Y > uGrille.z - 0.014) c = vec3(0.72, 0.73, 0.75); }
      if (uIntake.w > 0.5 && X < uIntake.x && Y > uIntake.y && Y < uIntake.z) { c = vec3(0.04); if (fract(X*24.0) < 0.25 || fract(Y*24.0) < 0.25) c = vec3(0.12); }
      if (X < 0.26 && abs(Y - uPlates.x) < 0.058) { c = vec3(0.9, 0.88, 0.8); if (X > 0.24 || abs(Y - uPlates.x) > 0.048) c = vec3(0.1); else if (abs(Y - uPlates.x) < 0.024 && fract(X*20.0) < 0.55) c = vec3(0.08); } }   // plaque
    if (rr) {
      if ((abs(X - uLid.x) < 0.005 && Y > uLid.y) || (abs(Y - uLid.y) < 0.005 && X < uLid.x)) seam = 1.0;                              // coffre
      if (X < 0.26 && abs(Y - uPlates.y) < 0.058) { c = vec3(0.9, 0.88, 0.8); if (X > 0.24 || abs(Y - uPlates.y) > 0.048) c = vec3(0.1); else if (abs(Y - uPlates.y) < 0.024 && fract(X*20.0) < 0.55) c = vec3(0.08); } }
    diffuseColor.rgb = mix(c, c*0.22, seam); }`;
function bodyMaterial(U, color) {
  const m = new THREE.MeshPhongMaterial({ color: color ? new THREE.Color().setRGB(...color) : 0xffffff, shininess: 70, specular: 0x4a4a4a });
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U);
    sh.vertexShader = OBJ_VS(sh.vertexShader).replace('#include <common>', '#include <common>\nattribute float partId; varying float vPartB; varying float vInst;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPartB = partId;\n  #ifdef USE_INSTANCING\n    vInst = fract(sin(float(gl_InstanceID)*12.9898 + 4.1)*43758.5453);\n  #else\n    vInst = 0.37;\n  #endif');   // vInst : une valeur par voiture du trafic (numéro de taxi, usure)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN; varying float vPartB; varying float vInst; uniform vec4 uDoors, uHandles, uPillars, uGrille, uIntake; uniform float uBelt, uHandleY, uSill, uClad, uHood, uChrome, uCowl, uRoofF, uRoofR, uBand, uWear, uSot, uRoofY, uDeck, uCP; uniform vec3 uBandCol, uSlide; uniform vec2 uPlates, uLid, uZ;\n' + TAXI_GLSL)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (vPartB > 0.5 && vPartB < 1.5 && (uCP > 0.5 || (!(uSot < 0.5 && normalize(vObjN).y > 0.72 && vObj.x < uRoofF - 0.05 && vObj.x > uRoofR + 0.12) && !(uSot > 0.5 && (vObj.x < uRoofR - 0.02 || vObj.y > uRoofY - (normalize(vObjN).x > 0.3 ? 0.22 : 0.1)))))) discard;\n  if (uCP > 0.5 && normalize(vObjN).y > 0.2 && vObj.x < uCowl - 0.03 && vObj.x > uDeck + 0.02 && vObj.y > uBelt - 0.3 && vObj.y < uRoofY - 0.2) discard;\n  if (uCP > 0.5 && uSot > 0.5 && vObj.x < uRoofR + 0.02) discard;')   // morceau d'habitacle : la carrosserie n'en garde que le toit
      .replace('#include <color_fragment>', '#include <color_fragment>' + BODY_FS); };
  m.customProgramCacheKey = () => 'nyBody'; return withReflection(m, 0.45);   // peinture vernie : reflète la ville
}
function glassMaterial(U, color) {
  // pare-brise, lunette et vitres : on prolonge le regard dans l'habitacle (tableau de bord, sièges, conducteur et parfois un passager),
  // bande noire sérigraphiée, essuie-glaces, rétroviseur intérieur, bande pare-soleil, dégivrage arrière, poussière de latérite,
  // reflet du ciel, des toits et du sol (de plus en plus fort en biais)
  const m = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 140, specular: 0x6a6a6a });
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U); sh.uniforms.uBodyCol = { value: color ? new THREE.Color().setRGB(...color) : new THREE.Color(1, 1, 1) };
    sh.vertexShader = OBJ_VS(sh.vertexShader).replace('#include <common>', '#include <common>\nattribute float partId; varying float vPart; varying vec3 vDirObj; varying float vOcc; varying vec3 vBC; uniform vec3 uBodyCol;\n#ifdef USE_INSTANCING\nattribute vec3 aBodyCol;\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vPart = partId;
  #ifdef USE_INSTANCING
    vBC = aBodyCol;
    mat4 mw = modelMatrix * instanceMatrix; vOcc = fract(sin(float(gl_InstanceID)*12.9898 + 4.1)*43758.5453);
  #else
    vBC = uBodyCol;
    mat4 mw = modelMatrix; vOcc = 0.2;
  #endif
  vDirObj = transpose(mat3(mw)) * ((mw * vec4(position, 1.0)).xyz - cameraPosition);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vObj; varying vec3 vObjN; varying float vPart; varying vec3 vDirObj; varying float vOcc; varying vec3 vBC;
uniform vec4 uPillars; uniform vec4 uSeats; uniform float uCowl, uRoofF, uRoofR, uDeck, uRoofY, uBelt, uDashY, uSot;`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (uSot > 0.5 && vObj.y > uRoofY - (normalize(vObjN).x > 0.3 ? 0.22 : 0.1)) discard;\n  if (vPart > 0.5 && vPart < 1.5 && (uSot < 0.5 && normalize(vObjN).y > 0.72 && vObj.x < uRoofF - 0.05 && vObj.x > uRoofR + 0.12)) discard;')   // le toit est dessiné par la carrosserie
      .replace('#include <color_fragment>', `#include <color_fragment>
        float glass = (vPart > 0.5 && vPart < 1.5) ? 1.0 : 0.0, frit = 0.0, dust = 0.0, pil = 0.0; vec3 Nn = normalize(vObjN);
        bool ws = glass > 0.5 && Nn.x > 0.3, bl = glass > 0.5 && Nn.x < -0.3, sw = glass > 0.5 && !ws && !bl;
        bool pillar = sw && min(min(abs(vObj.x - uPillars.x), abs(vObj.x - uPillars.y)), abs(vObj.x - uPillars.z)) < 0.05;
        if (glass > 0.5) {
          vec3 d = normalize(vDirObj), o = vObj, ic = vec3(0.03, 0.03, 0.035); float best = 1e9;
          if (d.y < -0.02) { float t = (uDashY - o.y)/d.y; vec3 h = o + d*t; if (t > 0.0 && h.x > uCowl - 0.6 && h.x < uCowl + 0.15 && abs(h.z) < 0.72) { best = t; ic = vec3(0.055, 0.055, 0.06); } }   // tableau de bord
          for (int k = 0; k < 3; k++) { float sx = k == 0 ? uSeats.x : (k == 1 ? uSeats.y : uSeats.z); if (sx > 50.0 || abs(d.x) < 1e-3) continue;
            float t = (sx - o.x)/d.x; if (t <= 0.0 || t > best) continue; vec3 h = o + d*t; float az = abs(h.z);
            if (az > 0.1 && az < 0.72 && h.y > 0.42 && h.y < uBelt + 0.22) { best = t; ic = vec3(0.1, 0.095, 0.09); }                   // dossiers
            else if (az > 0.22 && az < 0.58 && h.y >= uBelt + 0.22 && h.y < uBelt + 0.38) { best = t; ic = vec3(0.08); } }              // appuie-têtes
          if (abs(d.x) > 1e-3) { float px = uSeats.x + 0.24, t = (px - o.x)/d.x; if (t > 0.0 && t < best) { vec3 h = o + d*t;            // conducteur (à gauche) et parfois un passager
              vec3 skin = mix(vec3(0.16, 0.09, 0.06), vec3(0.3, 0.19, 0.12), fract(vOcc*7.3)), shirt = mix(vec3(0.5, 0.48, 0.42), vec3(0.12, 0.2, 0.42), fract(vOcc*3.7));
              for (int s = 0; s < 2; s++) { float zc = s == 0 ? -0.36 : 0.36; if (s == 1 && vOcc < 0.55) continue; vec2 q = vec2(h.z - zc, h.y - (uBelt + 0.3));
                if (dot(q, q) < 0.0095) { best = t; ic = skin; } else if (abs(h.z - zc) < 0.21 && h.y > uBelt - 0.1 && h.y < uBelt + 0.2) { best = t; ic = shirt; } } } }
          diffuseColor.rgb = ic*0.8;   // habitacle à l'ombre du toit
          if (ws) { float t = clamp((vObj.x - uRoofF)/(uCowl - uRoofF), 0.0, 1.0), az = abs(vObj.z);
            if (t < 0.055 || t > 0.95 || abs(Nn.z) > 0.26) frit = 1.0; if (abs(Nn.z) > 0.26) pil = 1.0;                                                                 // sérigraphie noire
            if (t > 0.06 && t < 0.15 && az < 0.075) frit = 1.0;                                                                       // rétroviseur intérieur
            if (t > 0.07 && t < 0.17 && az < 0.012) frit = 1.0;
            float zl = vObj.z + 0.04, tw = 0.885 + 0.05*clamp(abs(zl)/0.62, 0.0, 1.0);                                                // essuie-glaces au repos
            if (abs(zl) < 0.62 && abs(t - tw + 0.02*sign(zl)) < 0.007) frit = 1.0;
            if (t < 0.17) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.09, 0.14), 0.55);                                    // bande pare-soleil
            dust = smoothstep(0.7, 0.95, t)*0.35; }
          if (bl) { float t = clamp((uRoofR - vObj.x)/(uRoofR - uDeck), 0.0, 1.0);
            if (t < 0.06 || t > 0.94 || abs(Nn.z) > 0.26) frit = 1.0; if (abs(Nn.z) > 0.26) pil = 1.0;
            if (t > 0.15 && t < 0.85 && fract(t*13.0) < 0.07 && abs(vObj.z) < 0.55) diffuseColor.rgb = vec3(0.18, 0.12, 0.1);          // dégivrage
            dust = smoothstep(0.55, 0.95, t)*0.45; }
          if (sw) { if (vObj.y < uBelt + 0.03 || vObj.y > uRoofY - 0.07 || pillar) frit = 1.0; if (pillar) pil = 1.0; dust = smoothstep(uBelt + 0.25, uBelt + 0.03, vObj.y)*0.3; }
          if (frit > 0.5) diffuseColor.rgb = pil > 0.5 ? vBC : vec3(0.012);
          else diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.3, 0.2), dust);                                                 // poussière de latérite
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (glass > 0.5 && frit < 0.5) { vec3 V = normalize(vViewPosition), Rv = reflect(V, normal);
          float fres = 0.05 + 0.95*pow(1.0 - abs(dot(V, normal)), 4.0), up = Rv.y;
          vec3 env = mix(vec3(0.16, 0.13, 0.1), vec3(0.55, 0.66, 0.78), smoothstep(-0.05, 0.35, up));                                // sol -> ciel
          float roofs = step(up, 0.04 + 0.12*step(0.5, fract(Rv.x*4.0 + 0.3)) + 0.06*step(0.7, fract(Rv.x*11.0)));                    // toits de la ville dans le reflet
          env = mix(env, vec3(0.22, 0.2, 0.18), roofs*smoothstep(-0.1, 0.0, up));
          totalEmissiveRadiance += env*(0.02 + 0.2*fres)*(1.0 - dust); }   // (le vrai reflet de la ville vient de js/reflections.js)`); };
  m.customProgramCacheKey = () => 'nyGlass3'; return withReflection(m, 0.85);
}
function wheelMaterial(R) {
  const m = new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 40, specular: 0x333333 });
  m.onBeforeCompile = (sh) => { sh.uniforms.uR = { value: R }; sh.vertexShader = OBJ_VS(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN; uniform float uR;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float r = length(vObj.xy)/uR, a = atan(vObj.y, vObj.x); vec3 c;
          if (abs(normalize(vObjN).z) < 0.5) c = vec3(0.045)*(0.8 + 0.2*step(0.5, fract(a*9.55)));                       // bande de roulement
          else if (r > 0.7) c = vec3(0.05);                                                                             // flanc du pneu
          else if (r > 0.63) c = vec3(0.7, 0.71, 0.73);                                                                 // rebord de jante
          else { float sp = abs(fract(a*0.7958) - 0.5), spoke = 1.0 - smoothstep(0.1, 0.16, sp);                         // jante alliage : 5 branches
            c = mix(vec3(0.07), vec3(0.66, 0.67, 0.7), max(spoke, step(r, 0.22)));
            if (abs(r - 0.14) < 0.025 && fract(a*0.7958 + 0.5) < 0.12) c = vec3(0.25); }                              // écrous
          diffuseColor.rgb = c; }`); };
  m.customProgramCacheKey = () => 'nyWheel'; return withReflection(m, 0.3);
}
let _taxiTex = null;
function signMaterial(sign) {
  if (!_taxiTex) { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96; const g = cv.getContext('2d'); g.fillStyle = '#f6efd6'; g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#1a1a1a'; g.font = 'bold 64px Arial Black, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TAXI', 128, 52); _taxiTex = new THREE.CanvasTexture(cv); _taxiTex.colorSpace = THREE.SRGBColorSpace; }
  const b = new THREE.Box3(), v = new THREE.Vector3(), P = sign.attributes.position, I = sign.index.array;   // boîte de l'enseigne seule (les morceaux partagent les sommets de toute la voiture)
  for (let i = 0; i < I.length; i++) b.expandByPoint(v.fromBufferAttribute(P, I[i]));
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => { sh.uniforms.uTxt = { value: _taxiTex }; sh.uniforms.uB = { value: new THREE.Vector4(b.min.x, b.max.x, b.min.y, b.max.y) }; sh.vertexShader = OBJ_VS(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN; uniform sampler2D uTxt; uniform vec4 uB;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec2 uv = vec2((vObj.x - uB.x)/(uB.y - uB.x), (vObj.y - uB.z)/(uB.w - uB.z)); if (vObjN.z < 0.0) uv.x = 1.0 - uv.x;
          diffuseColor.rgb = abs(normalize(vObjN).z) > 0.5 ? texture2D(uTxt, uv).rgb : vec3(0.95, 0.92, 0.8); }`); };
  m.customProgramCacheKey = () => 'nyTaxiSign'; return m;
}


// ---------- avant construit par le code (phares, clignotants, calandre, pare-chocs) : taxi et sotrama de Bamako ----------
// repère New York (x côté, y haut, z avant), avant la rotation ; la surface avant est trouvée en projetant les triangles de la carrosserie
function frontSurf(g, back) {   // back : surface arrière (la plus reculée) au lieu de la surface avant
  const A = g.attributes.position.array, I = g.index.array, tris = [];
  for (let t = 0; t < I.length; t += 3) { const a = I[t]*3, b = I[t + 1]*3, c = I[t + 2]*3; const ux = A[b] - A[a], uy = A[b + 1] - A[a + 1], uz = A[b + 2] - A[a + 2], vx = A[c] - A[a], vy = A[c + 1] - A[a + 1], vz = A[c + 2] - A[a + 2];
    const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx, L = Math.hypot(nx, ny, nz) || 1; if (Math.abs(nz/L) > 0.25 && (back ? Math.min(A[a + 2], A[b + 2], A[c + 2]) < -0.5 : Math.max(A[a + 2], A[b + 2], A[c + 2]) > 0.5)) tris.push([A[a], A[a + 1], A[a + 2], A[b], A[b + 1], A[b + 2], A[c], A[c + 1], A[c + 2]]); }
  return (x, y) => { let best = back ? 1e9 : -1e9; for (const q of tris) { const d = (q[4] - q[7])*(q[0] - q[6]) + (q[6] - q[3])*(q[1] - q[7]); if (Math.abs(d) < 1e-9) continue;
      const l1 = ((q[4] - q[7])*(x - q[6]) + (q[6] - q[3])*(y - q[7]))/d, l2 = ((q[7] - q[1])*(x - q[6]) + (q[0] - q[6])*(y - q[7]))/d, l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue; const z = l1*q[2] + l2*q[5] + l3*q[8]; best = back ? Math.min(best, z) : Math.max(best, z); } return Math.abs(best) > 1e8 ? null : best; };
}
function frontKit(full, kind) {
  const S = frontSurf(full), kit = [], lens = [], rl = [], bk = { 1: [], '-1': [] }, AMB = [0.95, 0.5, 0.06], ORA = [1, 0.45, 0.04];   // bk : doubles des éléments orange du taxi (clignotants), un par côté (js/signal.js les allume à la place d'un bloc rapporté)
  const zAt = (x0, x1, y0, y1) => { const zs = []; for (const x of [x0, (x0 + x1)/2, x1]) for (const y of [y0, (y0 + y1)/2, y1]) { const z = S(x, y); if (z !== null) zs.push(z); } return zs.length ? [Math.min(...zs), Math.max(...zs)] : null; };
  const add = (set, col, x0, x1, y0, y1, out = 0.01, deep = 0.04) => { for (const sg of [-1, 1]) { if (sg < 0 && x0 === -x1) continue; const a = sg > 0 ? x0 : -x1, b = sg > 0 ? x1 : -x0, zz = zAt(a, b, y0, y1); if (!zz) continue;
      const zf = zz[1] + out, d = zf - zz[0] + deep, g = new THREE.BoxGeometry(b - a, y1 - y0, d).toNonIndexed(); g.translate((a + b)/2, (y0 + y1)/2, zf - d/2); g.deleteAttribute('uv'); if (col === AMB || col === ORA) bk[sg].push(g.clone().translate(0, 0, 0.004));
      if (col) { const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); kit.push(g); } else lens.push(g); } };
  const BLK = [0.025, 0.025, 0.028], CHR = [0.72, 0.72, 0.74], DGR = [0.12, 0.12, 0.13];
  const RS = frontSurf(full, true);
  const addR = (rg, col, x0, x1, y0, y1, out = 0.01, deep = 0.05) => { for (const sg of [-1, 1]) { if (sg < 0 && x0 === -x1) continue; const a = sg > 0 ? x0 : -x1, b = sg > 0 ? x1 : -x0, zs = [];
    for (const x of [a, (a + b)/2, b]) for (const y of [y0, (y0 + y1)/2, y1]) { const z = RS(x, y); if (z !== null) zs.push(z); } if (!zs.length) continue;
    const zf = Math.min(...zs) - out, d = Math.max(...zs) - zf + deep, g = new THREE.BoxGeometry(b - a, y1 - y0, d).toNonIndexed(); g.translate((a + b)/2, (y0 + y1)/2, zf + d/2); g.deleteAttribute('uv'); if (col === AMB || col === ORA) bk[sg].push(g.clone().translate(0, 0, -0.004));
    if (col) { const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); kit.push(g); } else rg.push(g); } };
  if (kind === 'sotrama') {   // Mercedes T1 : phares rectangulaires dans un cadre noir, clignotants orange à côté, large calandre noire à lamelles, pare-chocs gris foncé
    add(1, BLK, -0.47, 0.47, 0.6, 0.9, 0.01);
    for (let k = 0; k < 6; k++) add(1, DGR, -0.44, 0.44, 0.63 + k*0.045, 0.65 + k*0.045, 0.02);
    add(1, BLK, 0.49, 0.9, 0.7, 0.9, 0.012); add(null, null, 0.52, 0.74, 0.725, 0.875, 0.022); add(1, ORA, 0.76, 0.87, 0.725, 0.875, 0.022);
    add(1, DGR, -0.95, 0.95, 0.34, 0.5, 0.07); add(1, [0.95, 0.93, 0.88], -0.22, 0.22, 0.38, 0.47, 0.085);
    addR(rl, ORA, 0.8, 0.9, 0.62, 0.8, 0.02);   // clignotant arrière sur le bord extérieur du feu
    for (const x of [-0.7, 0, 0.7]) { const g = new THREE.SphereGeometry(0.035, 8, 6).toNonIndexed(); g.scale(1.4, 1, 0.8); g.translate(x, 2.34, 1.085); g.deleteAttribute('uv'); const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(ORA, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); kit.push(g); }   // feux de gabarit orange sur le toit
  } else if (kind === 'taxi') {   // Mercedes W124 : grands phares rectangulaires (verre clair + clignotant orange à l'extérieur) dans un cadre noir, liseré chromé
    const SIL = [0.55, 0.56, 0.6], BUL = [1, 0.97, 0.85];
    const disc = (col, x, y, r0, r1, out) => { for (const sg of [-1, 1]) { const zl = zAt(0.34, 0.71, 0.585, 0.745), z0 = S(x, y), z = z0 === null ? null : Math.max(z0, zl ? zl[1] - 0.024 : z0); if (z === null) continue; const g = (r0 > 0 ? new THREE.RingGeometry(r0, r1, 20) : new THREE.CircleGeometry(r1, 20)).toNonIndexed(); g.translate(sg*x, y, z + out); g.deleteAttribute('uv');
      const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); kit.push(g); } };
    add(1, BLK, 0.31, 0.82, 0.56, 0.775, 0.01);                       // cadre noir, plus grand qu'avant
    add(1, CHR, 0.325, 0.81, 0.752, 0.764, 0.018);                    // liseré chromé au-dessus
    add(1, CHR, 0.325, 0.81, 0.566, 0.576, 0.018);                    // et en dessous
    add(null, null, 0.34, 0.71, 0.585, 0.745, 0.024);                  // verre clair (matière lumineuse)
    add(1, AMB, 0.725, 0.80, 0.585, 0.745, 0.045);                     // clignotant orange à l'extérieur
    add(1, BLK, 0.713, 0.722, 0.585, 0.745, 0.05);                     // séparation verre / clignotant
    for (let k = 1; k < 4; k++) add(1, [0.62, 0.62, 0.58], 0.345, 0.705, 0.585 + k*0.04, 0.585 + k*0.04 + 0.004, 0.03);   // nervures du verre
    disc(SIL, 0.525, 0.665, 0.05, 0.075, 0.034);                       // réflecteur : couronne argentée
    disc(BUL, 0.525, 0.665, 0, 0.05, 0.036);                           // ampoule
    add(1, AMB, 0.52, 0.66, 0.42, 0.46, 0.02);                         // feux dans le pare-chocs
    disc([0.2, 0.2, 0.21], 0.72, 0.43, 0.04, 0.052, 0.03); disc(BUL, 0.72, 0.43, 0, 0.04, 0.032);   // antibrouillards ronds
    add(1, [0.09, 0.09, 0.1], -0.76, 0.76, 0.355, 0.4, 0.024);          // bande de pare-chocs en plastique noir (190)
    // arrière : feux larges à nervures (rouge = feu de stop / veilleuse, orange = clignotant) dans un cadre noir, bande de pare-chocs noire
    addR(rl, BLK, 0.3, 0.8, 0.585, 0.8, 0.008);                       // cadre noir des feux
    addR(rl, null, 0.33, 0.65, 0.6, 0.785, 0.02);                       // verre rouge, vers l'intérieur (matière du feu de stop)
    for (let k = 1; k < 3; k++) addR(rl, [0.1, 0.02, 0.02], 0.335, 0.645, 0.6 + k*0.062, 0.6 + k*0.062 + 0.006, 0.026);   // nervures
    addR(rl, AMB, 0.66, 0.78, 0.6, 0.785, 0.02);        // clignotant orange sur le bord extérieur (côté de l'aile)
    addR(rl, [0.09, 0.09, 0.1], -0.76, 0.76, 0.345, 0.405, 0.026);    // bande de pare-chocs noire
  }
  else {   // berline, 4x4, pick-up : clignotants orange sur le bord extérieur des phares et des feux (allumés par js/signal.js), pare-buffle du 4x4 et du pick-up
    const G = { sedan: { f: [0.7, 0.79, 0.64, 0.765], r: [0.75, 0.84, 0.782, 0.892] }, suv: { f: [0.73, 0.82, 0.838, 0.968], r: [0.81, 0.9, 0.962, 1.074] }, pickup: { f: [0.895, 0.985, 0.995, 1.19], r: [0.86, 0.95, 0.86, 1.0] } }[kind];
    if (G) { add(1, AMB, G.f[0], G.f[1], G.f[2], G.f[3], 0.016); addR(rl, AMB, G.r[0], G.r[1], G.r[2], G.r[3], 0.018); }
    const BB = { suv: [0.42, 0.84, 0.09], pickup: [0.47, 0.93, 0.09] }[kind];
    if (BB) { const [y0, y1, o] = BB, BG = [0.06, 0.06, 0.065]; add(1, BG, 0.3, 0.34, y0, y1, o, 0.05); add(1, BG, 0.62, 0.66, y0, y1, o, 0.05); add(1, BG, -0.66, 0.66, y1 - 0.035, y1, o, 0.05); }   // pare-buffle : quatre montants fins et une barre en haut
  }
  const m = (L) => { if (!L.length) return null; const g = mergeGeometries(L); g.computeVertexNormals(); return g; };
  return { kit: m(kit), lens: m(lens), rl: m(rl), blink: bk[1].length ? { '-1': m(bk[1]), 1: m(bk[-1]) } : null };   // NY +x = côté gauche de la voiture (z négatif) : clés = côté du clignotant (-1 gauche)
}

function nyKind(k, base) {
  const spec = BODY_SPECS[NY_OF[k]];
  const lift = false ? (g) => { const a = g.attributes.position.array; for (let i = 1; i < a.length; i += 3) if (a[i] > 0.85) a[i] = 0.85 + (a[i] - 0.85)*1.45; g.attributes.position.needsUpdate = true; g.computeVertexNormals(); } : null;   // sotrama : monospace surélevé (vitres et toit), passages de roue intacts
  const full = buildCarGeometry(spec, false); if (lift) lift(full);
  const prox = buildCarProxyGeometry(spec); if (lift) lift(prox);
  let front = lampGeometry(full, spec.front && spec.front.lamp, true); let rear = lampGeometry(full, spec.rear && spec.rear.lamp, false);
  const FK = frontKit(full, k); if (FK) { if (FK.lens) front = FK.lens; if (FK.rl) rear = FK.rl; if (FK.blink) for (const g of Object.values(FK.blink)) g.rotateY(Math.PI/2); if (FK.kit) FK.kit.rotateY(Math.PI/2); }   // phares visibles (la plaque d'origine ne trouvait pas la face avant)
  const cols = { 1: GLASS, 2: [0.04, 0.04, 0.045], 4: TRIM, 6: [0.98, 0.94, 0.78] };
  full.rotateY(Math.PI/2); prox.rotateY(Math.PI/2); for (const g of [front, rear]) if (g) g.rotateY(Math.PI/2);   // une seule rotation, avant le découpage (les morceaux partagent les mêmes sommets)
  const rz = [spec.cabin.roofRear, spec.cabin.roofFront];
  // sotrama : les flancs de la caisse à toit haut (derrière le poste de conduite) sont de la carrosserie peinte (vitres dessinées par le shader), pas du vitrage
  const FA = full.attributes.position.array, FI = full.index.array, railY = curveAt(spec.cabin.roofY, spec.cabin.roofRear) - (spec.cabin.roofEdge + spec.cabin.roofCrown),
    cargo = k === 'sotrama' ? (t, id) => id === 1 && ((FA[FI[t]*3] + FA[FI[t + 1]*3] + FA[FI[t + 2]*3])/3 < spec.cabin.roofRear - 0.02 || (FA[FI[t]*3 + 1] + FA[FI[t + 1]*3 + 1] + FA[FI[t + 2]*3 + 1])/3 > railY + 0.005) : null;   // + le toit haut au-dessus du pare-brise et des vitres de la cabine
  const body = pickParts(full, [0, 5], null, rz, cargo), detail = pickParts(full, [1, 4], cols, rz, null, cargo), sign = pickParts(full, [6]), proxy = pickParts(prox, [0, 1, 2, 6], { 0: [1, 1, 1], ...cols });
  const r = spec.wheelRadius, wz = spec.wheelZ, wx = spec.wheelX;
  const wheels = [[wz, wx, true], [wz, -wx, true], [-wz, wx, false], [-wz, -wx, false]].map(([x, z, f]) => ({ x, y: r, z, r, w: 0.24, front: f }));
  const tyre = new THREE.CylinderGeometry(r, r, 0.24, 16).toNonIndexed(), hub = new THREE.CylinderGeometry(r*0.58, r*0.58, 0.25, 12).toNonIndexed();
  const paint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n*3); for (let i = 0; i < n; i++) a.set(c, i*3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
  const wg = mergeGeometries([paint(tyre, [0.035, 0.035, 0.04]), paint(hub, [0.62, 0.63, 0.66])]); wg.rotateX(Math.PI/2);
  const U = nyUniforms(spec, false);   // le sotrama a sa vraie hauteur (plus de rehausse)
  return { ...base, len: spec.zFront - spec.zRear, wb: 2*wz, wheels, body, detail, front, rear, sign: sign || (FK && FK.kit) || null, blink: (FK && FK.blink) || null, proxy, wheelGeo: wg, smooth: true, ny: NY_OF[k], spec,
    makeBody: (color) => { const UU = { ...U, uCP: { value: 0 } }, m = bodyMaterial(UU, color); m.userData.cp = UU.uCP; return m; },   // uCP : vue cabine (le couvercle de la carrosserie au niveau de la ceinture disparaît pour qu'on voie l'habitacle)
     bodyMat: bodyMaterial(U, null), detailMat: glassMaterial(U), makeDetail: (color) => glassMaterial(U, color), wheelMat: wheelMaterial(r), signMat: sign ? signMaterial(sign) : (FK && FK.kit ? new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x333333 }) : null) };
}

/** clignotants des véhicules faits en code (moto, katakatani, camion) : doubles des triangles orange déjà dessinés sur le véhicule, un lot par côté (-1 gauche = z négatif, 1 droite), décalés de 4 mm le long de leur normale ; js/signal.js les allume à la place d'un bloc rapporté */
function amberBlink(g, ref) {
  if (!g || !g.attributes.color) return null; const ng = g.index ? g.toNonIndexed() : g, P = ng.attributes.position.array, C = ng.attributes.color.array, out = { '-1': [], 1: [] };
  for (let t = 0; t < P.length; t += 9) { const R = C[t], G = C[t + 1], B = C[t + 2]; if (Math.abs(R - ref[0]) > 0.025 || Math.abs(G - ref[1]) > 0.025 || Math.abs(B - ref[2]) > 0.025) continue; const cz = (P[t + 2] + P[t + 5] + P[t + 8])/3; if (Math.abs(cz) < 0.04) continue;
    const ux = P[t + 3] - P[t], uy = P[t + 4] - P[t + 1], uz = P[t + 5] - P[t + 2], vx = P[t + 6] - P[t], vy = P[t + 7] - P[t + 1], vz = P[t + 8] - P[t + 2];
    let nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx; const L = Math.hypot(nx, ny, nz) || 1; nx *= 0.004/L; ny *= 0.004/L; nz *= 0.004/L;
    const a = out[cz < 0 ? '-1' : 1]; for (let v = 0; v < 9; v += 3) a.push(P[t + v] + nx, P[t + v + 1] + ny, P[t + v + 2] + nz); }
  if (!out['-1'].length || !out[1].length) return null;
  const mk = (a) => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return b; }; return { '-1': mk(out['-1']), 1: mk(out[1]) };
}

/** camion à capot chargé (js/camion.js) : remplace la boîte du modèle exporté ; mêmes champs d'interface (len, wb, wheels, body, detail, front, rear, wheelGeo) */
function camionKind(base) {
  const B = buildCamion();
  // seat : siège du conducteur dans le repère du modèle (f : avant, l : vers la gauche, y : hauteur de la racine du personnage) ; pose : réglages de HeroModel.pose ; cam : caméra cabine [avant, hauteur]
  return { ...base, len: B.len, wb: B.wb, wheels: B.wheels, body: B.body, detail: B.detail, detailSolo: B.detailSolo, drvGeo: B.drvGeo, glass: B.glass, front: B.front, rear: B.rear, sign: null, wheelGeo: B.wheelGeo, wheelMat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    seat: { f: 1.62, l: 0.5, y: 1.06, pose: { lean: 0, legx: 0.14, up: [0.05, -0.45, 1], fo: [0, 0.4, 1] } }, cam: [1.7, 2.2], steer: B.steer };   // steer : volant à part (tourne avec la direction ; remplacé par celui de js/cockpit.js en vue cabine)
}
/** moto Jakarta de conduite (pilote et passager, js/moto_jakarta.js en mode ride) : roues à bâtons dorées qui tournent, phare et feu arrière à part */
function motoKind(base) {
  const J = buildJakarta({ ride: true }), JS = buildJakarta({ ride: true, riders: false, bars: true }), BP = [0.44, 1.12, 0], R = 0.3, RUB = [0.045, 0.045, 0.05], GOLD = [0.86, 0.68, 0.22], HUB = [0.62, 0.62, 0.65];
  const pc = (g, c) => { if (g.index) g = g.toNonIndexed(); if (g.attributes.uv) g.deleteAttribute('uv'); const n = g.attributes.position.count, a = new Float32Array(n*3); for (let i = 0; i < n; i++) a.set(c, i*3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const spokes = []; for (let k = 0; k < 3; k++) { const b = new THREE.BoxGeometry(0.43, 0.022, 0.022); b.rotateZ(k*Math.PI/3 + 0.3); spokes.push(b); }
  const hub = new THREE.CylinderGeometry(0.05, 0.05, 0.12, 8); hub.rotateX(Math.PI/2);
  const wg = mergeGeometries([pc(new THREE.TorusGeometry(0.262, 0.042, 4, 16), RUB), pc(new THREE.TorusGeometry(0.215, 0.014, 3, 16), GOLD), pc(mergeGeometries(spokes.map(g => g.toNonIndexed())), GOLD), pc(hub, HUB)]);
  const wheels = [{ x: 0.61, y: R, z: 0, r: R, w: 0.1, front: true }, { x: -0.61, y: R, z: 0, r: R, w: 0.12, front: false }];
  return { ...base, len: 1.9, wb: 1.22, wheels, body: J.body, detail: J.fixed, detailSolo: JS.fixed, front: J.front, rear: J.rear, sign: null, wheelGeo: wg, wheelMat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    seat: { f: -0.27, l: 0, y: 0.56, pose: { lean: 0.6, legx: 0.45, up: [0.25, -0.55, 0.8], fo: [0.2, -0.35, 0.9] } }, cam: [0.2, 1.5], steer: (JS.bars.translate(-BP[0], -BP[1], -BP[2]), { geo: JS.bars, pos: BP, axis: [-0.4, 0.92, 0], gain: 1 }) };   // detailSolo : sans pilote ni passager (le conducteur est le personnage du jeu)
}

export class Models {
  constructor() { this.kinds = {}; this.mats = {}; }
  async load() {
    const data = await (await fetch('data/vehicles.json')).json();
    this.mats.body = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    this.mats.detail = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mats.front = new THREE.MeshBasicMaterial({ color: 0xfff0cf }); this.mats.rear = new THREE.MeshBasicMaterial({ color: 0xffffff }); this.mats.sign = new THREE.MeshBasicMaterial({ color: 0xfff6d8 });
    this.mats.wheel = new THREE.MeshLambertMaterial({ color: 0x151517, flatShading: true });
    this.mats.bodyS = new THREE.MeshLambertMaterial({ color: 0xffffff }); this.mats.detailS = new THREE.MeshLambertMaterial({ vertexColors: true }); this.mats.proxy = new THREE.MeshLambertMaterial({ vertexColors: true }); this.mats.wheelS = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });   // carrosseries lisses (New York)
    for (const k of KINDS) {
      const m = data[k], w0 = m.wheels[0];
      const wg = new THREE.CylinderGeometry(w0.r, w0.r, w0.w, 9); wg.rotateX(Math.PI/2);          // axle along local z
      this.kinds[k] = { name: k, len: m.len, wb: m.wb, wheels: m.wheels, body: geo(m.body, false), detail: geo(m.detail, true), front: geo(m.lf, false), rear: geo(m.lr, false), sign: geo(m.sg, false), wheelGeo: wg, phys: PHYS[k], colors: BODY_COLORS[k] };
      if (k === 'tricycle') { const B = buildKatakatani(); Object.assign(this.kinds[k], { len: B.len, wb: B.wb, wheels: B.wheels, body: B.body, detail: B.detail, front: B.front, rear: B.rear, sign: null, wheelGeo: B.wheelGeo, wheelMat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), detailSolo: B.detailSolo, drvGeo: B.drvGeo, steer: B.steer }); }   // katakatani (js/katakatani.js) ; detailSolo / drvGeo / steer : version du joueur (conducteur et guidon à part)
      if (k === 'truck') this.kinds[k] = camionKind(this.kinds[k]);   // camion à capot chargé (js/camion.js)
      if (k === 'moto') this.kinds[k] = motoKind(this.kinds[k]);   // Jakarta avec pilote et passager (js/moto_jakarta.js)
      if (k === 'tricycle' || k === 'truck' || k === 'moto') this.kinds[k].blink = amberBlink(this.kinds[k].detail, { moto: [0.6, 0.33, 0.05], truck: [1, 0.5, 0.05], tricycle: [1, 0.48, 0.05] }[k]);   // clignotants = éléments orange déjà dessinés (voir js/signal.js)
      if (NY_OF[k]) try { this.kinds[k] = nyKind(k, this.kinds[k]); } catch (e) { console.warn('carrosserie New York indisponible pour', k, e); }   // modèle de Slop New York
    }
    return this;
  }
}
/** portière articulée (animation de sortie / d'entrée) : un seul panneau par voiture, charnière au bord avant, construit à la demande ; null si la voiture n'a pas de portière (moto, camion...) */
function makeDoor(K, color) {
  const sp = K && K.spec; if (!sp || !sp.doors || sp.doors.length < 2) return null;
  const x0 = sp.doors[0], x1 = sp.doors[1], w = x0 - x1, xm = (x0 + x1)/2, hw = curveAt(sp.halfWidth, xm);
  const yb = curveAt(sp.sill, xm) + 0.02, yBelt = curveAt(sp.edge, xm), yTop = curveAt(sp.cabin.roofY, xm) - 0.1, zo = hw + 0.012;
  const g = new THREE.Group(), pivot = new THREE.Group(); g.add(pivot); g.visible = false;
  // le panneau est dessiné pour le côté +z ; le côté -z s'obtient en retournant le groupe (scale.z = -1)
  const pm = new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(...color), side: THREE.DoubleSide }), gm = new THREE.MeshLambertMaterial({ color: 0x0a0e12, side: THREE.DoubleSide });
  const lo = new THREE.Mesh(new THREE.BoxGeometry(w, yBelt - yb, 0.05), pm); lo.position.set(-w/2, (yb + yBelt)/2, -0.02);
  const sh = new THREE.Shape(); sh.moveTo(0, yBelt); sh.lineTo(-w, yBelt); sh.lineTo(-w, yTop); sh.lineTo(-w*0.32, yTop); sh.lineTo(0, yBelt + (yTop - yBelt)*0.28); sh.closePath();   // vitre trapézoïdale (montant avant incliné)
  const gl = new THREE.Mesh(new THREE.ShapeGeometry(sh), gm); gl.position.z = 0;
  pivot.add(lo, gl);
  if (sp.name === 'bamakoTaxi') { const hb = 0.5, gr = new THREE.Mesh(new THREE.BoxGeometry(w, hb - yb, 0.052), new THREE.MeshLambertMaterial({ color: new THREE.Color(0.035, 0.5, 0.14), side: THREE.DoubleSide }));   // bande verte du bas de caisse aussi sur la portière qui s'ouvre
    lo.geometry = new THREE.BoxGeometry(w, yBelt - hb, 0.05); lo.position.y = (hb + yBelt)/2; gr.position.set(-w/2, (yb + hb)/2, -0.02); gr.castShadow = gr.receiveShadow = false; pivot.add(gr); }
  g.position.set(x0, 0, 0); pivot.position.z = zo;
  for (const m of [lo, gl]) { m.castShadow = false; m.receiveShadow = false; }
  /** side : +1 / -1 (côté z de la voiture), amt : 0 fermée (masquée) .. 1 ouverte (~65°) */
  g.userData.mats = { paint: pm, glass: gm };
  g.userData.set = (side, amt) => { g.visible = amt > 0.0005; g.scale.z = side; pivot.rotation.y = amt*1.13; };
  return g;
}
/** single (non-instanced) vehicle for the player */
export class CarMesh {
  constructor(models, kind, color, opts) {
    const K = models.kinds[kind], M = models.mats; this.kind = kind; this.K = K; this.root = new THREE.Group(); this.root.rotation.order = 'YXZ'; this.parts = new THREE.Group(); this.root.add(this.parts); this.axles = kind === 'moto' ? this.parts : new THREE.Group(); if (this.axles !== this.parts) this.root.add(this.axles);   // caisse (parts) suspendue au-dessus des roues (axles)
    const mk = (g, mat, name) => { if (!g) return null; const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; this.parts.add(m); this[name] = m; return m; };
    const bm = K.makeBody ? K.makeBody(color || K.colors[0]) : new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(...(color || K.colors[0])), flatShading: !K.smooth });
    const drv = !!(opts && opts.driver && K.seat);   // conducteur 3D : seulement la voiture du joueur et la vitrine du garage (le trafic reste instancié, sans conducteur)
    const solo = !!(opts && opts.driver && K.detailSolo), dmat = K.makeDetail ? K.makeDetail(color || K.colors[0]) : (K.detailMat || (K.smooth ? M.detailS : M.detail));   // solo : version du joueur (sans pilote ni passager, conducteur et guidon / volant à part)
    mk(K.body, bm, 'body'); mk(solo ? K.detailSolo : K.detail, dmat, 'detail'); if (solo && K.drvGeo) mk(K.drvGeo, dmat, 'drvBody');
    if (solo && K.steer) { const st = new THREE.Mesh(K.steer.geo, dmat); st.position.set(...K.steer.pos); st.castShadow = true; this.parts.add(st); this.steerMesh = st; this._sax = new THREE.Vector3(...K.steer.axis).normalize(); }   // volant / guidon qui tourne avec la direction (setSteerView)
     mk(K.front, M.front, 'front'); this.rearMat = new THREE.MeshBasicMaterial({ color: 0x5a0a08 }); mk(K.rear, this.rearMat, 'rear'); mk(K.sign, K.signMat || M.sign, 'sign');
    this.wheels = K.wheels.map(w => { const g = new THREE.Group(); g.position.set(w.x, w.y, w.z); const m = new THREE.Mesh(K.wheelGeo, K.wheelMat || (K.smooth ? M.wheelS : M.wheel)); m.castShadow = true; g.add(m); this.axles.add(g); return { g, m, front: w.front && kind !== 'moto', r: w.r }; });
    this.bodyMat = bm; this.spin = 0; this._col = color || K.colors[0];
    if (kind === 'sotrama' && !(opts && opts.apprenti === false)) { this.apprenti = makeApprenti(); this.parts.add(this.apprenti); }   // l'apprenti accroché à la porte ouverte
    if (drv && K.glass) { this.glassMat = new THREE.MeshLambertMaterial({ color: 0x2c5878, transparent: true, opacity: 0.4, depthWrite: false, flatShading: true }); const gm = new THREE.Mesh(K.glass, this.glassMat); gm.renderOrder = 2; this.parts.add(gm); this.glass = gm; }   // vitrage translucide (le camion : pare-brise et vitres de portière)
    if (drv) this._loadDriver();
  }
  /** conducteur = le personnage du jeu (data/personnage.glb) assis, mains sur le guidon / le volant ; pose générée en code (HeroModel.pose), animation Idle */
  _loadDriver() {
    const S = this.K.seat; this._drvOn = true; this._t0 = 0;
    loadHeroModel().then(src => {
      if (this._dead) return; const hm = new HeroModel(src); this.hero = hm; Object.assign(hm.pose, { sit: 1, grip: 1 }, S.pose);
      hm.root.position.set(S.f, S.y, -S.l); hm.root.rotation.y = Math.PI/2; hm.root.visible = this._drvOn && !this._cp; hm.play('Idle', 0.8, 0); this.parts.add(hm.root); hm.tick(0.001);
      if (this.onDriver) this.onDriver(hm);
    }).catch(e => console.warn('conducteur indisponible', e));
  }
  /** montre / cache le conducteur 3D (sortie de voiture : le personnage à pied prend le relais) */
  setDriver(on) { this._drvOn = !!on; if (this.hero) { this.hero.root.visible = this._drvOn && !this._cp; if (on) this.hero.tick(0.001); } }
  /** vue cabine (js/cockpit.js) : le conducteur 3D, le volant / guidon de la carrosserie et le haut du conducteur du tricycle sont cachés (le cockpit a les siens) */
  setCockpit(on) { on = !!on; if (on === !!this._cp) return; this._cp = on; if (this.hero) this.hero.root.visible = this._drvOn && !on; if (this.steerMesh) this.steerMesh.visible = !on; if (this.drvBody) this.drvBody.visible = !on; const cp = this.bodyMat && this.bodyMat.userData && this.bodyMat.userData.cp; if (cp) cp.value = on ? 1 : 0; if (this.rear) this.rear.visible = !on;
    if (this.kind === 'truck' && this.bodyMat) { if (!this.cabClip) this.cabClip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e3); this.bodyMat.clippingPlanes = on ? [this.cabClip] : null; this.bodyMat.needsUpdate = true; } }   // camion : en vue cabine le pavillon est coupé (plan horizontal, mis à jour par js/cockpit.js) pour que le toit ne mange pas l'image
  /** volant / guidon visible de l'extérieur : braquage des roues (rad, + = droite) */
  setSteerView(steer) { if (this.steerMesh) this.steerMesh.quaternion.setFromAxisAngle(this._sax, -steer*this.K.steer.gain); }
  /** anime le conducteur (appelé à chaque setPose ; dt mesuré ici) */
  tickDriver(dt) { const hm = this.hero; if (hm && this._drvOn) hm.tick(dt); }
  dispose() { this._dead = true; if (this.hero) this.hero.dispose(); if (this.glassMat) this.glassMat.dispose(); }
  /** anime la portière : side +1 / -1 (côté z de la caisse), amt 0 (fermée, masquée) .. 1 (ouverte) ; sans effet pour une voiture sans portière */
  setDoor(side, amt) {
    if (this.door === undefined) { this.door = makeDoor(this.K, this._col); if (this.door) this.parts.add(this.door); }
    if (this.door) this.door.userData.set(side, amt);
  }
  /** matériaux du panneau de portière { paint, glass } (restylage : style_flat.js) ; null si la voiture n'a pas de portière */
  getDoorMaterials() { this.setDoor(1, 0); return this.door ? this.door.userData.mats : null; }
  setPose(x, y, z, yaw, pitch, roll) { this.root.position.set(x, y, z); this.root.rotation.set(roll, -yaw, pitch); if (this.hero && this._drvOn && !this._cp) { const t = performance.now(), dt = this._t0 ? Math.min(0.05, (t - this._t0)/1000) : 0.016; this._t0 = t; this.hero.tick(dt); } else this._t0 = 0; }
  setWheels(dist, steer) { for (const w of this.wheels) { w.g.rotation.set(0, w.front ? -steer : 0, 0); w.m.rotation.z = -dist/w.r; } }
  setBrake(on, night) { this.rearMat.color.setRGB(on ? 1.5 : (0.22 + 0.5*night), on ? 0.06 : 0.02, 0.02); }
}
