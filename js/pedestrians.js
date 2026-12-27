// Piétons de Bamako (idée reprise de Slop New York, pedestrian-system.js, licence MIT, adaptée) :
// silhouettes locales (boubou, pagne + mousor, bassine sur la tête, écoliers), marcheurs, groupes qui causent,
// vendeuses avec table et parasol, traversées aux passages, esquive de la voiture du joueur et du klaxon,
// chute quand on est renversé puis on se relève et on retourne à son chemin. Installé sur Traffic.prototype.
import * as THREE from 'three';
const PASSAGE_PAUSE = [16, 26], PASSAGE_VAGUE = 4, PIETONS_PAR_PASSAGE = 8;   // circulation fluide : après une vague de piétons, un passage piéton sans feu reste fermé aux piétons 16 à 26 s (les voitures repartent) ; les piétons qui arrivent dans les 4 s après le début de la vague traversent avec elle
import { BONE, BONE_COUNT, BIND, LIMB, SIDES, buildPersonGeometry } from './ped_body.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildJakarta, buildJakartaFar } from './moto_jakarta.js';
const GRID_MARK = { mode: 'off', x: 1e9, z: 1e9 };   // place réservée dans pedGrid pendant le placement initial (ignorée par traffic_rules)
const PED_CELL = 4;   // piétons max par case de 16 m dans une rue ordinaire (x affluence : ~14 au cœur des marchés)
const MOTO_NEAR = 120, MOTO_FAR = 500, MOTO_BACK = 1.3;   // MOTO_BACK : centre de la moto à 1,3 m du bord du goudron (roue avant ~0,5 m derrière la bordure)   // motos garées : détaillées / simplifiées
const BUSY_X = 1.8, SIT_LEG = 1.45, SIT_DROP = 0.5;   // vendeuse assise : flexion de la hanche (rad), descente du bassin (m)   // au plus 1,8 fois le nombre normal de piétons dans un quartier animé
const rnd = (a, b) => a + Math.random()*(b - a);
const pick = (a) => a[(Math.random()*a.length) | 0];
// couleurs de wax / bazin / basin
const WAX = [[0.12, 0.2, 0.55], [0.95, 0.62, 0.1], [0.75, 0.12, 0.45], [0.1, 0.6, 0.6], [0.15, 0.5, 0.2], [0.93, 0.93, 0.9], [0.45, 0.7, 0.92], [0.8, 0.2, 0.12], [0.55, 0.2, 0.6], [0.95, 0.85, 0.3]];
const SHIRT = [[0.92, 0.92, 0.88], [0.15, 0.35, 0.7], [0.8, 0.7, 0.15], [0.1, 0.45, 0.25], [0.15, 0.15, 0.18], [0.85, 0.3, 0.15], [0.6, 0.6, 0.62]];
const PANTS = [[0.14, 0.15, 0.2], [0.3, 0.27, 0.22], [0.2, 0.25, 0.38], [0.1, 0.1, 0.12]];
const SKIN = [[0.3, 0.18, 0.12], [0.38, 0.24, 0.16], [0.24, 0.14, 0.1], [0.45, 0.3, 0.2]];
const BASIN = [[0.85, 0.15, 0.12], [0.15, 0.35, 0.8], [0.15, 0.6, 0.25], [0.92, 0.92, 0.9], [0.7, 0.7, 0.72]];
const WOOD = [0.42, 0.28, 0.16];
const LIMBS = [0.14, 0.15, 0.2];

const SHOES = [[0.12, 0.08, 0.06], [0.2, 0.14, 0.09], [0.08, 0.08, 0.09], [0.55, 0.4, 0.25]];   // sandales, babouches, tapettes
const SHOE = SHOES[0], HAIR = [0.05, 0.04, 0.035];

// ---------- tissus : data/ped_textures.png (tools/make_ped_textures.py), 16 motifs colorés par deux couleurs A / B ----------
const TX = { WAX: [0, 1, 2, 3], BAZIN: 4, BOGOLAN: 5, DENIM: 6, COTTON: 7, CHECK: 8, KAKI: 9, STRIPE: 10, SKIN: 11, FACE: 12, HAIR: 13, LEATHER: 14, LACE: 15 };
const lighten = (c, k) => c.map(v => Math.min(1, v*k + 0.04));
const fab = (a, b, t) => ({ a, b: b || a, t });
const waxFab = () => { const a = pick(WAX); let b = pick(WAX); if (b === a) b = WAX[(WAX.indexOf(a) + 3) % WAX.length]; return fab(a, b, pick(TX.WAX)); };
const PEDTEX = { uPedTex: { value: null }, uPedTexOn: { value: 0 }, loading: false };
function loadPedTextures() {
  if (PEDTEX.loading) return; PEDTEX.loading = true; const img = new Image();
  img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, L = Math.round(c.height/c.width);
    const t = new THREE.DataArrayTexture(new Uint8Array(d.buffer.slice(0)), c.width, c.width, L); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    PEDTEX.uPedTex.value = t; PEDTEX.uPedTexOn.value = 1; };
  img.onerror = () => console.warn('ped_textures.png introuvable : piétons en couleurs unies');
  img.src = 'data/ped_textures.png';
}
// couleur finale = mélange A -> B selon le motif (R), ombrage/trame (G), encre sombre (B)
const PED_FRAG = `uniform highp sampler2DArray uPedTex; uniform float uPedTexOn;
varying vec3 vPedCol; varying vec3 vPedCol2; flat varying float vTile; varying vec2 vTexUV;
vec3 pedShade() {
  if (uPedTexOn < -0.5) return mix(vPedCol, vPedCol2, 0.3)*0.97;   // corps lointains : couleur moyenne du tissu, sans lire la texture
  if (uPedTexOn < 0.5 || vTile < -0.5) return vPedCol;
  vec2 st = vTexUV; if (abs(vTile - 12.0) < 0.5) st.y = clamp(st.y, 0.004, 0.996);
  vec4 t = texture(uPedTex, vec3(st, vTile)); vec3 c = mix(vPedCol, vPedCol2, t.r)*(t.g*1.25); return mix(c, vec3(0.03), t.b);
}`;

// ---------- skinning WebGL du corps de Slop New York : 15 os par personne dans une texture flottante ----------
// ligne = une personne ; texels 2b / 2b+1 = os b : (quaternion) et (translation, échelle) ; 30..37 = couleur A des parties (alpha = motif) ;
// 38 = (femme, cheveux) ; 39..46 = couleur B des parties
const POSE_W = 48, POSE = { leg: [0, 0], knee: [0, 0], fwd: [0, 0], out: [0, 0], elbow: [0, 0] };
const _R = Array.from({ length: BONE_COUNT }, () => new THREE.Quaternion()), _J = Array.from({ length: BONE_COUNT }, () => new THREE.Vector3());
const _pq = new THREE.Quaternion(), _pa = new THREE.Quaternion(), _pt = new THREE.Vector3(), _pu = new THREE.Vector3(), _AXX = new THREE.Vector3(1, 0, 0), _AXZ = new THREE.Vector3(0, 0, 1);
function writePose(D, row, Q0, pos0, s, fem, G) {
  const bind = BIND[fem];
  const place = (b, parent, q) => { _R[b].copy(q); if (parent < 0) _J[b].copy(bind[b]); else _J[b].copy(bind[b]).sub(bind[parent]).applyQuaternion(_R[parent]).add(_J[parent]); };
  _pq.identity(); place(BONE.PELVIS, -1, _pq); place(BONE.CHEST, -1, _pq); place(BONE.HEAD, BONE.CHEST, _pq);
  for (let k = 0; k < 2; k++) { const side = SIDES[k], ua = LIMB.upperArm[k], fa = LIMB.forearm[k];
    _pq.copy(_R[BONE.CHEST]).multiply(_pa.setFromAxisAngle(_AXZ, side*G.out[k])).multiply(_pa.setFromAxisAngle(_AXX, -G.fwd[k])); place(ua, BONE.CHEST, _pq);
    _pq.multiply(_pa.setFromAxisAngle(_AXX, -G.elbow[k])); place(fa, ua, _pq);
    const th = LIMB.thigh[k], sh = LIMB.shin[k], ft = LIMB.foot[k], to = LIMB.toe[k];
    _pq.setFromAxisAngle(_AXX, -G.leg[k]); place(th, -1, _pq); _pq.multiply(_pa.setFromAxisAngle(_AXX, G.knee[k])); place(sh, th, _pq);
    _pq.multiply(_pa.setFromAxisAngle(_AXX, -G.knee[k]*0.5)); place(ft, sh, _pq); place(to, ft, _pq); }
  const o = row*POSE_W*4;
  for (let b = 0; b < BONE_COUNT; b++) { _pq.copy(Q0).multiply(_R[b]); _pt.copy(_J[b]).applyQuaternion(Q0).multiplyScalar(s).add(pos0); _pu.copy(bind[b]).applyQuaternion(_pq).multiplyScalar(s); _pt.sub(_pu);
    const i = o + b*8; D[i] = _pq.x; D[i + 1] = _pq.y; D[i + 2] = _pq.z; D[i + 3] = _pq.w; D[i + 4] = _pt.x; D[i + 5] = _pt.y; D[i + 6] = _pt.z; D[i + 7] = s; }
  D[o + 38*4] = fem;
}
// ---------- animations du personnage joueur : clips Mixamo de Taama (tools/make_ped_anim.mjs -> data/ped_anim.json), rotations monde des 15 os ----------
const ANIM = { ready: false, clips: {} }, PARENT = [-1, -1, 1, 1, 3, 1, 5, -1, 7, 8, 9, -1, 11, 12, 13];
const NOMINAL = { Walk: 1.35, Run: 3.8 };   // vitesse (m/s) à laquelle chaque cycle de marche / de course n'a pas de glissement de pieds
fetch('data/ped_anim.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => {
  const un = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Int16Array(u.buffer); };
  for (const k in j.clips) { const c = j.clips[k], q16 = un(c.q), h16 = un(c.h), q = new Float32Array(q16.length), h = new Float32Array(h16.length); for (let i = 0; i < q.length; i++) q[i] = q16[i]/32767; for (let i = 0; i < h.length; i++) h[i] = h16[i]/10000; ANIM.clips[k] = { n: c.n, dur: c.dur, loop: c.loop, q, h }; }
  ANIM.ready = true; }).catch(() => console.warn('animations des personnages indisponibles (data/ped_anim.json) : poses simples'));
const _po = new THREE.Vector3(), _pw = new THREE.Vector3(), _sq = new Float32Array(60), _sq2 = new Float32Array(60), _sh = [0, 0, 0], _sh2 = [0, 0, 0];
function sampleClip(c, t, q, h) {   // pose du clip à t secondes (boucle ou dernière image)
  const n = c.n, f = c.loop ? ((t/c.dur)%1 + 1)%1*n : Math.min(t/c.dur*(n - 1), n - 1), i = Math.floor(f), u = f - i, a = i % n, b = c.loop ? (i + 1) % n : Math.min(i + 1, n - 1);
  for (let k = 0; k < 15; k++) { const A = (a*15 + k)*4, B = (b*15 + k)*4; let d = c.q[A]*c.q[B] + c.q[A + 1]*c.q[B + 1] + c.q[A + 2]*c.q[B + 2] + c.q[A + 3]*c.q[B + 3], s = d < 0 ? -1 : 1, x = 0, y = 0, z = 0, w = 0;
    x = c.q[A]*(1 - u) + c.q[B]*s*u; y = c.q[A + 1]*(1 - u) + c.q[B + 1]*s*u; z = c.q[A + 2]*(1 - u) + c.q[B + 2]*s*u; w = c.q[A + 3]*(1 - u) + c.q[B + 3]*s*u; const l = Math.hypot(x, y, z, w) || 1; q[k*4] = x/l; q[k*4 + 1] = y/l; q[k*4 + 2] = z/l; q[k*4 + 3] = w/l; }
  for (let k = 0; k < 3; k++) h[k] = c.h[a*3 + k]*(1 - u) + c.h[b*3 + k]*u;
}
/** lance un clip sur le personnage joueur (fondu enchaîné de 0,18 s depuis le clip en cours) ; rate = vitesse de lecture ; sans effet si le clip joue déjà (sauf force) */
export function heroPlay(pd, name, rate = 1, force = false) {
  if (!ANIM.ready || !ANIM.clips[name]) return false; const a = pd.a;
  if (!a) { pd.a = { name, t: 0, rate, prev: null, pt: 0, bl: 1 }; return true; }
  if (a.name === name && !force) { a.rate = rate; return false; }
  a.prev = a.name; a.pt = a.t; a.name = name; a.t = 0; a.rate = rate; a.bl = 0; return true;
}
/** fait avancer l'animation du joueur ; renvoie vrai quand un clip non bouclé est terminé */
export function heroTick(pd, dt) { const a = pd.a; if (!a || !ANIM.ready) return false; const c = ANIM.clips[a.name]; a.t += dt*a.rate; if (a.bl < 1) { a.bl = Math.min(1, a.bl + dt/0.18); if (a.prev) { const pc = ANIM.clips[a.prev]; if (pc) a.pt += dt*(pc.loop ? 1 : 0.5); } } return !c.loop && a.t >= c.dur; }
export function heroAnimOk(pd) { return ANIM.ready && !!pd.a && !!ANIM.clips[pd.a.name]; }
function writePoseQ(D, row, Q0, pos0, s, fem, pd) {   // comme writePose, mais avec les rotations monde des os venant d'un clip (au lieu des angles de jambes / bras)
  const a = pd.a, c = ANIM.clips[a.name]; sampleClip(c, a.t, _sq, _sh);
  if (a.bl < 1 && a.prev && ANIM.clips[a.prev]) { sampleClip(ANIM.clips[a.prev], a.pt, _sq2, _sh2); const u = a.bl*a.bl*(3 - 2*a.bl);
    for (let k = 0; k < 15; k++) { const i = k*4, d = _sq[i]*_sq2[i] + _sq[i + 1]*_sq2[i + 1] + _sq[i + 2]*_sq2[i + 2] + _sq[i + 3]*_sq2[i + 3], sg = d < 0 ? -1 : 1; let x = _sq2[i]*sg*(1 - u) + _sq[i]*u, y = _sq2[i + 1]*sg*(1 - u) + _sq[i + 1]*u, z = _sq2[i + 2]*sg*(1 - u) + _sq[i + 2]*u, w = _sq2[i + 3]*sg*(1 - u) + _sq[i + 3]*u; const l = Math.hypot(x, y, z, w) || 1; _sq[i] = x/l; _sq[i + 1] = y/l; _sq[i + 2] = z/l; _sq[i + 3] = w/l; }
    for (let k = 0; k < 3; k++) _sh[k] = _sh2[k]*(1 - u) + _sh[k]*u; }
  const bind = BIND[fem], jump = a.name === 'Jump';
  for (let b = 0; b < BONE_COUNT; b++) { _R[b].set(_sq[b*4], _sq[b*4 + 1], _sq[b*4 + 2], _sq[b*4 + 3]); const par = PARENT[b]; if (par < 0) _J[b].copy(bind[b]); else _J[b].copy(bind[b]).sub(bind[par]).applyQuaternion(_R[par]).add(_J[par]); }
  _po.set(_sh[0], jump ? 0 : _sh[1], _sh[2]).applyQuaternion(Q0).multiplyScalar(s); const o = row*POSE_W*4;
  for (let b = 0; b < BONE_COUNT; b++) { _pq.copy(Q0).multiply(_R[b]); _pt.copy(_J[b]).applyQuaternion(Q0).multiplyScalar(s).add(pos0).add(_po); _pw.copy(bind[b]).applyQuaternion(_pq).multiplyScalar(s); _pt.sub(_pw);
    const i = o + b*8; D[i] = _pq.x; D[i + 1] = _pq.y; D[i + 2] = _pq.z; D[i + 3] = _pq.w; D[i + 4] = _pt.x; D[i + 5] = _pt.y; D[i + 6] = _pt.z; D[i + 7] = s; }
  D[o + 38*4] = fem;
}
export const HERO_NOMINAL = NOMINAL;
/** tissus des 8 parties (corps, jambes, chaussures, manches, mains, tête, cheveux x2) : { a, b, t } */
function writeColors(D, row, parts, hair, tun) {
  const o = row*POSE_W*4;
  for (let p = 0; p < 8; p++) { const F = parts[p], i = o + (30 + p)*4, j = o + (39 + p)*4; D[i] = F.a[0]; D[i + 1] = F.a[1]; D[i + 2] = F.a[2]; D[i + 3] = F.t; D[j] = F.b[0]; D[j + 1] = F.b[1]; D[j + 2] = F.b[2]; }
  D[o + 38*4 + 1] = hair; D[o + 38*4 + 2] = tun || 0;
}
function skinnedMaterial(tex, depth, far) {
  const m = depth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPose = { value: tex }; sh.uniforms.uPedTex = PEDTEX.uPedTex; sh.uniforms.uPedTexOn = far ? { value: -1 } : PEDTEX.uPedTexOn;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
uniform highp sampler2D uPose; attribute vec4 skin; attribute vec3 femaleDelta; attribute vec3 hairDelta;
varying vec3 vPedCol; varying vec3 vPedCol2; flat varying float vTile; varying vec2 vTexUV;
vec3 pedRot(vec4 q, vec3 v) { return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
void pedSkin(out vec3 P, out vec3 N) {
  int row = gl_InstanceID; vec4 meta = texelFetch(uPose, ivec2(38, row), 0); int part = int(skin.w + 0.5);
  vec3 p = position + femaleDelta*meta.x; if (part == 6) p += hairDelta*meta.y; float tSh = 0.0;
  if (part == 0 && meta.z > 0.0) { float tf = clamp((0.99 - p.y)/0.15, 0.0, 1.0); tSh = meta.z*tf; p.y -= tSh; p.xz *= 1.0 + 0.26*tf; }   // tunique : le bas de la chemise du corps est prolongé vers le bas et évasé (une seule pièce)
  int a = int(skin.x + 0.5), b = int(skin.y + 0.5);
  vec4 qa = texelFetch(uPose, ivec2(a*2, row), 0), ta = texelFetch(uPose, ivec2(a*2 + 1, row), 0), qb = texelFetch(uPose, ivec2(b*2, row), 0), tb = texelFetch(uPose, ivec2(b*2 + 1, row), 0);
  P = mix(ta.w*pedRot(qa, p) + ta.xyz, tb.w*pedRot(qb, p) + tb.xyz, skin.z);
  N = normalize(mix(pedRot(qa, normal), pedRot(qb, normal), skin.z));
  vec4 cA = texelFetch(uPose, ivec2(30 + part, row), 0); vPedCol = cA.rgb; vTile = cA.a; vPedCol2 = texelFetch(uPose, ivec2(39 + part, row), 0).rgb;
  // coordonnées du tissu en mètres (un motif = 32 cm) ; nombre entier de motifs autour de chaque membre (pas de couture visible)
  if (part == 5) vTexUV = vec2(uv.y, (1.752 - position.y)/0.255);                 // visage : non répété, face à l'avant
  else if (part == 6 || part == 7) vTexUV = vec2(uv.y*4.0, -position.y/0.12);
  else if (part == 3) vTexUV = vec2(uv.y, uv.x*0.6/0.32);
  else if (part == 4) vTexUV = vec2(uv.y, uv.x*0.6);
  else if (part == 2) vTexUV = vec2(uv.y, uv.x*2.0);
  else vTexUV = vec2(uv.y*(part == 0 ? 3.0 : 2.0), -(position.y - tSh)/0.32);
}`);
    if (depth) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 pedP, pedN; pedSkin(pedP, pedN); vec3 transformed = pedP;');
    else {
      sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 pedP; vec3 objectNormal; pedSkin(pedP, objectNormal);').replace('#include <begin_vertex>', 'vec3 transformed = pedP;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PED_FRAG).replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse*pedShade(), opacity );');
    }
  };
  m.customProgramCacheKey = () => depth ? 'pedSkinDepth' : far ? 'pedSkinFar' : 'pedSkinTex';
  return m;
}
/** silhouette lointaine (au-delà de 75 m) : ~80 sommets, sans os ; partie 0 = haut, 1 = bas (pantalon / pagne / boubou), 2 = peau */
function farGeometry() {
  const parts = [];
  const add = (g, part) => { g = g.toNonIndexed(); g.deleteAttribute('uv'); const n = g.attributes.position.count; g.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1)); parts.push(g); };
  const cyl = (rt, rb, h, y, seg) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, false); g.translate(0, y, 0); return g; };
  add(cyl(0.15, 0.19, 0.92, 0.46, 6), 1);                  // jambes / pagne
  add(cyl(0.19, 0.16, 0.56, 1.18, 6), 0);                  // buste
  for (const sx of [-0.24, 0.24]) { const a = cyl(0.045, 0.04, 0.6, 1.14, 4); a.translate(sx, 0, 0); add(a, 0); }   // bras
  const h = new THREE.SphereGeometry(0.105, 6, 4); h.translate(0, 1.6, 0); add(h, 2);
  return mergeGeometries(parts);
}
function farMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float part; attribute vec3 aBot; attribute vec3 aSkin; varying vec3 vFarCol;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFarCol = part < 0.5 ? instanceColor : part < 1.5 ? aBot : aSkin;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFarCol;').replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse*vFarCol, opacity );').replace('#include <color_fragment>', '');
  };
  m.customProgramCacheKey = () => 'pedFar';
  return m;
}
// ---------- créateur de personnage (menu du début, js/hero_creator.js) : tenue choisie par le joueur ----------
export const HERO = {
  skins: [[0.52, 0.36, 0.26], [0.45, 0.3, 0.2], [0.38, 0.24, 0.16], [0.3, 0.18, 0.12], [0.24, 0.14, 0.1], [0.17, 0.1, 0.07]],
  hairs: [[0.05, 0.04, 0.035], [0.2, 0.12, 0.07], [0.5, 0.15, 0.08], [0.6, 0.6, 0.62], [0.9, 0.75, 0.3]],
  colors: [[0.93, 0.93, 0.9], [0.1, 0.1, 0.12], [0.8, 0.2, 0.12], [0.95, 0.62, 0.1], [0.95, 0.85, 0.3], [0.15, 0.5, 0.2], [0.1, 0.6, 0.6], [0.45, 0.7, 0.92], [0.12, 0.2, 0.55], [0.55, 0.2, 0.6], [0.75, 0.12, 0.45], [0.33, 0.25, 0.36], [0.76, 0.65, 0.78], [0.42, 0.28, 0.16]],
  pats: [{ n: 'Uni', t: TX.COTTON }, { n: 'Carreaux', t: TX.CHECK }, { n: 'Rayures', t: TX.STRIPE }, { n: 'Wax 1', t: TX.WAX[0] }, { n: 'Wax 2', t: TX.WAX[1] }, { n: 'Wax 3', t: TX.WAX[2] }, { n: 'Wax 4', t: TX.WAX[3] }, { n: 'Bazin', t: TX.BAZIN }, { n: 'Bogolan', t: TX.BOGOLAN }],
  pants: [{ n: 'Jean bleu', c: [0.17, 0.25, 0.42], t: TX.DENIM }, { n: 'Jean noir', c: [0.07, 0.08, 0.1], t: TX.DENIM }, { n: 'Kaki', c: [0.5, 0.45, 0.3], t: TX.KAKI }, { n: 'Noir', c: [0.1, 0.1, 0.12], t: TX.COTTON }, { n: 'Gris', c: [0.3, 0.3, 0.33], t: TX.COTTON }, { n: 'Anthracite', c: [0.09, 0.09, 0.09], t: TX.COTTON }],
  shoes: [[0.12, 0.08, 0.06], [0.2, 0.14, 0.09], [0.08, 0.08, 0.09], [0.55, 0.4, 0.25], [0.85, 0.85, 0.82]],
  def: { fem: 0, h: 0.5, skin: 2, hairLen: 0.15, hair: 0, outfit: 'chemise', head: 'none', pat: 1, c1: 8, c2: 0, pant: 0, shoe: 0 },
};
/** applique la tenue choisie (cfg, voir HERO.def) sur un personnage : mêmes champs que pedLook */
export function heroLook(pd, cfg) {
  const C = Object.assign({}, HERO.def, cfg), at = (a, i) => a[Math.max(0, Math.min(a.length - 1, i | 0))];
  pedLook(pd, C.outfit === 'boubou' ? 'boubou' : C.outfit === 'pagne' ? 'woman' : 'man');
  pd.fem = C.fem ? 1 : 0; pd.h = 0.9 + 0.2*Math.max(0, Math.min(1, C.h)); pd.w = 1; pd.load = false; pd.hairLen = Math.max(0, Math.min(1, C.hairLen));
  pd.skin = at(HERO.skins, C.skin); pd.shoe = at(HERO.shoes, C.shoe);
  const P = at(HERO.pats, C.pat), a = at(HERO.colors, C.c1), b = at(HERO.colors, C.c2), top = fab(a, b, P.t), pt = at(HERO.pants, C.pant);
  let fBot = fab(pt.c, lighten(pt.c, 1.9), pt.t), fRobe = null, fWrap = null, fCap = null; pd.kufi = false; pd.basinCol = null;
  if (C.outfit === 'boubou') fRobe = fBot = top; else if (C.outfit === 'pagne') fRobe = fBot = fab(b, a, P.t);
  if (C.head === 'kufi') { pd.kufi = true; fCap = fab(a, lighten(a, 1.3), TX.LACE); } else if (C.head === 'foulard') fWrap = fab(b, a, P.t);
  pd.fTop = top; pd.fBot = fBot; pd.fRobe = fRobe; pd.fWrap = fWrap; pd.fCap = fCap; pd.hShirt = C.outfit === 'chemise'; pd.hTunic = C.outfit === 'tunique'; pd.tunic = pd.hTunic ? 0.14 : 0; pd.fPlacket = fab([0.78, 0.74, 0.66], [0.96, 0.94, 0.9], TX.LACE); pd.fBelt = fab([0.12, 0.08, 0.05], [0.24, 0.17, 0.1], TX.LEATHER);
  pd.top = a; pd.bot = fBot.a; pd.robe = fRobe ? fRobe.a : null; pd.wrap = fWrap ? fWrap.a : null; pd.cap = fCap ? fCap.a : null;
  const hc = at(HERO.hairs, C.hair), legF = C.outfit === 'chemise' || C.outfit === 'tunique' ? fBot : fRobe || fBot;
  pd.parts = [top, legF, fab(pd.shoe, lighten(pd.shoe, 1.4), TX.LEATHER), top, fab(pd.skin.map(v => v*0.78), null, TX.SKIN), fab(pd.skin, [0.9, 0.88, 0.82], TX.FACE), fab(hc, lighten(hc, 0.4), TX.HAIR), fab(hc, lighten(hc, 0.4), TX.HAIR)];
}

/** vêtements posés sur le corps (pagne, boubou, mousor, bonnet) : même tissu texturé, par instance (aTex = motif, répétitions u, v ; aColB = couleur B) */
function accMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPedTex = PEDTEX.uPedTex; sh.uniforms.uPedTexOn = PEDTEX.uPedTexOn;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTex; attribute vec3 aColB; varying vec3 vPedCol; varying vec3 vPedCol2; flat varying float vTile; varying vec2 vTexUV;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPedCol = instanceColor; vPedCol2 = aColB; vTile = aTex.x; vTexUV = uv*aTex.yz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PED_FRAG).replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse*pedShade(), opacity );').replace('#include <color_fragment>', '');
  };
  m.customProgramCacheKey = () => 'pedAccTex';
  return m;
}

const _AXY = new THREE.Vector3(0, 1, 0);
// ---------- pantin désarticulé (« ragdoll »), comme Slop New York (ragdoll.js) : 18 points reliés par des tiges (Verlet) ----------
// points : 0 bassin, 1 poitrine, 2 cou, 3 haut de la tête, 4/5 épaules G/D, 6/7 coudes, 8/9 poignets, 10/11 hanches, 12/13 genoux, 14/15 chevilles, 16/17 orteils
const RAG_N = 18, RAG_H = 1/120;
const RAG_STICKS = [[0, 1], [1, 2], [2, 3], [0, 2], [10, 11], [4, 5], [10, 4], [11, 5], [10, 5], [11, 4], [1, 4], [1, 5], [0, 10], [0, 11], [2, 4], [2, 5], [3, 1], [3, 4], [3, 5],
  [4, 6], [6, 8], [5, 7], [7, 9], [10, 12], [12, 14], [14, 16], [12, 16], [11, 13], [13, 15], [15, 17], [13, 17]];
const _ragBind = [0, 1].map(fem => { const B = BIND[fem], j = (b) => B[b].clone(), out = [];
  out[0] = j(BONE.PELVIS); out[1] = j(BONE.CHEST); out[2] = j(BONE.HEAD); out[3] = j(BONE.HEAD).add(new THREE.Vector3(0, 0.24, 0));
  for (let k = 0; k < 2; k++) { const side = SIDES[k], el = j(LIMB.forearm[k]);
    out[4 + k] = j(LIMB.upperArm[k]); out[6 + k] = el; out[8 + k] = el.clone().add(new THREE.Vector3(side*Math.sin(0.14)*0.255, -Math.cos(0.14)*0.255, 0));
    out[10 + k] = j(LIMB.thigh[k]); out[12 + k] = j(LIMB.shin[k]); out[14 + k] = j(LIMB.foot[k]); out[16 + k] = j(LIMB.toe[k]); }
  return out; });
const _rq = new THREE.Quaternion(), _rv = new THREE.Vector3(), _rw = new THREE.Vector3(), _rm = new THREE.Matrix4(), _rX = new THREE.Vector3(), _rY = new THREE.Vector3(), _rZ = new THREE.Vector3(), _rqt = new THREE.Quaternion(), _rqb = Array.from({ length: BONE_COUNT }, () => new THREE.Quaternion());
/** positions des 18 points pour un corps debout en (x, y, z), cap yaw, échelle s */
function ragStand(out, x, y, z, yaw, s, fem) { _rq.setFromAxisAngle(_AXY, Math.PI/2 - yaw); const B = _ragBind[fem];
  for (let i = 0; i < RAG_N; i++) { _rv.copy(B[i]).applyQuaternion(_rq).multiplyScalar(s); out[i*3] = x + _rv.x; out[i*3 + 1] = y + _rv.y; out[i*3 + 2] = z + _rv.z; } return out; }
/** début de la chute : corps debout, vitesses données par la voiture (les jambes partent plus vite que le haut : le corps bascule) */
function ragStart(pd, vx, vz, sp, lat) {
  const fem = pd.kind === 'woman' || pd.fem ? 1 : 0, s = pd.h, p = ragStand(new Float32Array(RAG_N*3), pd.x, pd.y - 0.1, pd.z, pd.head, s, fem), o = new Float32Array(p);
  const up = 1.4 + Math.min(sp, 25)*0.11, ln = Math.hypot(vx, vz) || 1, lx = -vz/ln*lat, lz = vx/ln*lat;
  for (let i = 0; i < RAG_N; i++) { const legs = i >= 10, a = (legs ? 1.05 : 0.72) + Math.random()*0.25, u = up + (legs ? 0.9 : 0) + (Math.random() - 0.5)*0.8;
    o[i*3] = p[i*3] - (vx*a + lx + (Math.random() - 0.5)*0.8)*RAG_H; o[i*3 + 1] = p[i*3 + 1] - u*RAG_H; o[i*3 + 2] = p[i*3 + 2] - (vz*a + lz + (Math.random() - 0.5)*0.8)*RAG_H; }
  const rest = RAG_STICKS.map(([a, b]) => Math.hypot(p[a*3] - p[b*3], p[a*3 + 1] - p[b*3 + 1], p[a*3 + 2] - p[b*3 + 2]));
  return { p, o, rest, fem, s, sleep: 0 };
}
/** un pas de simulation : gravité, tiges (6 passes), sol avec frottement */
function ragStep(R, dt, world) {
  const p = R.p, o = R.o, n = Math.min(6, Math.max(1, Math.round(dt/RAG_H))), g = -9.81*RAG_H*RAG_H; let moving = 0;
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < RAG_N*3; i += 3) { const vx = (p[i] - o[i])*0.996, vy = (p[i + 1] - o[i + 1])*0.996, vz = (p[i + 2] - o[i + 2])*0.996; o[i] = p[i]; o[i + 1] = p[i + 1]; o[i + 2] = p[i + 2]; p[i] += vx; p[i + 1] += vy + g; p[i + 2] += vz; moving += Math.abs(vx) + Math.abs(vy) + Math.abs(vz); }
    for (let it = 0; it < 6; it++) for (let s = 0; s < RAG_STICKS.length; s++) { const a = RAG_STICKS[s][0]*3, b = RAG_STICKS[s][1]*3;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], L = Math.hypot(dx, dy, dz) || 1e-6, d = (L - R.rest[s])/L*0.5;
      p[a] += dx*d; p[a + 1] += dy*d; p[a + 2] += dz*d; p[b] -= dx*d; p[b + 1] -= dy*d; p[b + 2] -= dz*d; }
    for (let i = 0; i < RAG_N; i++) { const j = i*3, r = i === 3 ? 0.11 : i <= 2 ? 0.12 : 0.05, gy = world.ground(p[j], p[j + 2], p[j + 1]) ?? p[j + 1] - 1;
      if (p[j + 1] < gy + r) { p[j + 1] = gy + r; o[j + 1] = p[j + 1] + (p[j + 1] - o[j + 1])*0.15; o[j] = p[j] - (p[j] - o[j])*0.82; o[j + 2] = p[j + 2] - (p[j + 2] - o[j + 2])*0.82; }   // rebond faible, frottement au sol
      if (world.solidM(p[j], p[j + 2])) { p[j] = o[j]; p[j + 2] = o[j + 2]; } }   // pas à travers les murs
  }
  R.sleep = moving/n < 0.004 ? R.sleep + dt : 0;
}
/** os du corps à partir des 18 points : tronc orienté par (hanches, cou), membres alignés sur leurs segments */
function writeRagPose(D, row, R) {
  const p = R.p, B = _ragBind[R.fem], s = R.s, P = (i, v) => v.set(p[i*3], p[i*3 + 1], p[i*3 + 2]);
  P(10, _rX).sub(P(11, _rw)).normalize(); P(2, _rY).sub(P(0, _rw)).normalize(); _rX.addScaledVector(_rY, -_rX.dot(_rY)).normalize(); _rZ.crossVectors(_rX, _rY);
  _rm.makeBasis(_rX, _rY, _rZ); _rqt.setFromRotationMatrix(_rm);
  const limb = (bone, ia, ib, ba, bb) => { _rv.copy(bb).sub(ba).normalize().applyQuaternion(_rqt); P(ib, _rw).sub(P(ia, _rZ)).normalize(); _rqb[bone].setFromUnitVectors(_rv, _rw).multiply(_rqt); };
  _rqb[BONE.PELVIS].copy(_rqt); _rqb[BONE.CHEST].copy(_rqt); limb(BONE.HEAD, 2, 3, B[2], B[3]);
  for (let k = 0; k < 2; k++) { limb(LIMB.upperArm[k], 4 + k, 6 + k, B[4 + k], B[6 + k]); limb(LIMB.forearm[k], 6 + k, 8 + k, B[6 + k], B[8 + k]);
    limb(LIMB.thigh[k], 10 + k, 12 + k, B[10 + k], B[12 + k]); limb(LIMB.shin[k], 12 + k, 14 + k, B[12 + k], B[14 + k]); limb(LIMB.foot[k], 14 + k, 16 + k, B[14 + k], B[16 + k]); _rqb[LIMB.toe[k]].copy(_rqb[LIMB.foot[k]]); }
  const joint = [0, 1, 2]; const bind = BIND[R.fem], o = row*POSE_W*4;
  const jointPt = (b) => b === BONE.PELVIS ? 0 : b === BONE.CHEST ? 1 : b === BONE.HEAD ? 2 : null;
  for (let b = 0; b < BONE_COUNT; b++) { let ip = jointPt(b); if (ip === null) for (let k = 0; k < 2; k++) { if (b === LIMB.upperArm[k]) ip = 4 + k; else if (b === LIMB.forearm[k]) ip = 6 + k; else if (b === LIMB.thigh[k]) ip = 10 + k; else if (b === LIMB.shin[k]) ip = 12 + k; else if (b === LIMB.foot[k]) ip = 14 + k; else if (b === LIMB.toe[k]) ip = 16 + k; }
    const q = _rqb[b]; P(ip, _rw); _rv.copy(bind[b]).applyQuaternion(q).multiplyScalar(s); _rw.sub(_rv);
    const i = o + b*8; D[i] = q.x; D[i + 1] = q.y; D[i + 2] = q.z; D[i + 3] = q.w; D[i + 4] = _rw.x; D[i + 5] = _rw.y; D[i + 6] = _rw.z; D[i + 7] = s; }
  D[o + 38*4] = R.fem;
}

/** tenue et silhouette d'un piéton (type : homme, boubou, femme, enfant) — partagée avec les clients des missions (missions/passenger.js) */
export function pedLook(pd, kind) {
  pd.kind = kind || (Math.random() < 0.12 ? 'child' : pick(['man', 'man', 'boubou', 'woman', 'woman', 'woman']));
  pd.skin = pick(SKIN); pd.load = false; pd.kufi = false; pd.shoe = pick(SHOES); pd.fem = pd.kind === 'woman' || (pd.kind === 'child' && Math.random() < 0.5) ? 1 : 0;
  let fTop, fBot, fRobe = null, fWrap = null, fCap = null; const r = Math.random();
  if (pd.kind === 'child') { pd.h = rnd(0.6, 0.7); pd.w = pd.h; fTop = fab([0.78, 0.68, 0.42], null, TX.KAKI); fBot = fab([0.15, 0.25, 0.55], null, TX.COTTON); }   // tenue d'écolier kaki et bleu
  else if (pd.kind === 'boubou') { pd.h = rnd(0.97, 1.08); pd.w = 1; const c = pick(WAX);
    fTop = r < 0.65 ? fab(c, lighten(c, 1.15), TX.BAZIN) : r < 0.9 ? waxFab() : fab([0.24, 0.15, 0.09], [0.88, 0.82, 0.7], TX.BOGOLAN); fRobe = fBot = fTop;
    pd.kufi = Math.random() < 0.6; fCap = Math.random() < 0.5 ? fab(c, lighten(c, 1.3), TX.LACE) : fab([0.92, 0.92, 0.9], [0.8, 0.8, 0.78], TX.LACE); }
  else if (pd.kind === 'woman') { pd.h = rnd(0.92, 1.02); pd.w = 1;
    fTop = r < 0.75 ? waxFab() : r < 0.9 ? (c => fab(c, lighten(c, 1.15), TX.BAZIN))(pick(WAX)) : fab([0.24, 0.15, 0.09], [0.88, 0.82, 0.7], TX.BOGOLAN);
    fRobe = Math.random() < 0.5 ? fTop : waxFab(); fBot = fRobe; fWrap = Math.random() < 0.7 ? (Math.random() < 0.5 ? fTop : waxFab()) : null; pd.load = !!fWrap && Math.random() < 0.4; pd.basinCol = pick(BASIN); }
  else { pd.h = rnd(0.94, 1.08); pd.w = 1; const c = pick(SHIRT);
    fTop = r < 0.4 ? fab(c, null, TX.COTTON) : r < 0.7 ? fab(c, pick(SHIRT), TX.CHECK) : r < 0.85 ? fab(c, lighten(c, 1.6), TX.STRIPE) : waxFab();
    const q = Math.random(); fBot = q < 0.6 ? (d => fab(d, lighten(d, 1.9), TX.DENIM))(pick([[0.1, 0.16, 0.3], [0.17, 0.25, 0.42], [0.07, 0.08, 0.1]])) : q < 0.85 ? fab([0.5, 0.45, 0.3], null, TX.KAKI) : fab(pick(PANTS), null, TX.COTTON);
    pd.kufi = Math.random() < 0.2; fCap = fab([0.92, 0.92, 0.9], [0.8, 0.8, 0.78], TX.LACE); }
  pd.fTop = fTop; pd.fBot = fBot; pd.fRobe = fRobe; pd.fWrap = fWrap; pd.fCap = fCap;
  pd.top = fTop.a; pd.bot = fBot.a; pd.robe = fRobe ? fRobe.a : null; pd.wrap = fWrap ? fWrap.a : null; pd.cap = fCap ? fCap.a : null;
  // les 8 parties du corps : corps, jambes, chaussures, manches, mains, tête (visage), cheveux x2
  const legF = pd.kind === 'man' || pd.kind === 'child' ? fBot : fRobe || fBot;
  pd.parts = [fTop, legF, fab(pd.shoe, lighten(pd.shoe, 1.4), TX.LEATHER), fTop, fab(pd.skin, null, TX.SKIN), fab(pd.skin, [0.9, 0.88, 0.82], TX.FACE), fab(HAIR, [0.13, 0.1, 0.08], TX.HAIR), fab(HAIR, [0.13, 0.1, 0.08], TX.HAIR)];
}

// ---------- tissus souples du joueur : pagne / boubou qui suivent le bassin et les jambes, foulard / kufi collés à l'os de la tête ----------
// (sommets lus dans la texture de pose du corps : même repère que le corps, +Z devant ; uRow = ligne du joueur)
const CLOTH_VS = `uniform highp sampler2D uPose; uniform int uRow; uniform vec4 uFlow;
vec3 cRot(vec4 q, vec3 v) { return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
vec3 cPt(int b, vec3 p) { vec4 q = texelFetch(uPose, ivec2(b*2, uRow), 0), t = texelFetch(uPose, ivec2(b*2 + 1, uRow), 0); return t.w*cRot(q, p) + t.xyz; }
vec3 cNm(int b, vec3 n) { return cRot(texelFetch(uPose, ivec2(b*2, uRow), 0), n); }`;
const CLOTH_SKIRT = `vec3 pp = position, nn = normal; float cs = smoothstep(-0.2, 0.2, pp.x), ck = pow(clamp((0.96 - pp.y)/0.7, 0.0, 1.0), 1.2)*0.6, cu = clamp((pp.y - 0.96)/0.3, 0.0, 1.0);
  vec3 cTop = mix(cPt(0, pp), cPt(1, pp), cu), cLeg = mix(cPt(11, pp), cPt(7, pp), cs);
  vec3 cN = mix(mix(cNm(0, nn), cNm(1, nn), cu), mix(cNm(11, nn), cNm(7, nn), cs), ck);`;
export function clothMaterial(tex, mode, rowU, flowU) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPedTex = PEDTEX.uPedTex; sh.uniforms.uPedTexOn = PEDTEX.uPedTexOn; sh.uniforms.uPose = { value: tex }; sh.uniforms.uRow = rowU; sh.uniforms.uFlow = flowU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTex; attribute vec3 aColB; varying vec3 vPedCol; varying vec3 vPedCol2; flat varying float vTile; varying vec2 vTexUV;\n' + CLOTH_VS)
      .replace('#include <beginnormal_vertex>', mode === 2 ? 'vec3 objectNormal = cNm(2, normal);' : mode === 5 ? 'vec3 objectNormal = cNm(1, normal);' : mode === 4 ? 'vec3 objectNormal = cNm(0, normal);' : CLOTH_SKIRT + '\n  vec3 objectNormal = normalize(cN);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  ' + (mode === 2 ? 'transformed = cPt(2, position);' : mode === 5 ? 'transformed = cPt(1, position);' : mode === 4 ? 'transformed = mix(cPt(0, position), cPt(1, position), clamp((position.y - 0.96)/0.3, 0.0, 1.0));' : 'transformed = mix(cTop, cLeg, ck); transformed.y = mix(cTop.y, cLeg.y, ck*0.25); vec3 cFl = cPt(9, vec3(0.09, 0.08, 0.0)), cFr = cPt(13, vec3(-0.09, 0.08, 0.0)), cC = cPt(0, vec3(0.0, pp.y, 0.0)); vec2 cU = transformed.xz - cC.xz; cU /= max(length(cU), 0.001); float cKt = smoothstep(0.55, 0.05, pp.y); vec2 cD = cFl.xz - cC.xz; float cL = length(cD) + 0.0001; float cAl = max(0.0, dot(cU, cD/cL)); transformed.xz += cU*cAl*cAl*max(0.0, cL - 0.1)*0.6*cKt; cD = cFr.xz - cC.xz; cL = length(cD) + 0.0001; cAl = max(0.0, dot(cU, cD/cL)); transformed.xz += cU*cAl*cAl*max(0.0, cL - 0.1)*0.6*cKt; float cT = pow(clamp((0.96 - pp.y)/0.7, 0.0, 1.0), 1.4), cA = 0.3 + uFlow.y; vec3 cAx = cPt(0, vec3(0.0, pp.y, 0.0)); transformed.xz += (transformed.xz - cAx.xz)*0.16*uFlow.y*cT; transformed.x += uFlow.x*cT + sin(pp.y*13.0 + pp.x*9.0 + uFlow.w*7.0)*0.016*cA*cT; transformed.z += uFlow.z*cT + cos(pp.y*11.0 + pp.z*9.0 + uFlow.w*6.0)*0.016*cA*cT;') + '\n  vPedCol = instanceColor; vPedCol2 = aColB; vTile = aTex.x; vTexUV = uv*aTex.yz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PED_FRAG).replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse*pedShade(), opacity );').replace('#include <color_fragment>', '');
  };
  m.customProgramCacheKey = () => 'pedCloth' + mode;
  return m;
}
/** foulard noué sur la tête : calotte qui épouse le crâne (front dégagé) + nœud derrière */
function foulardGeometry() {
  const g = new THREE.SphereGeometry(1, 24, 14, 0, Math.PI*2, 0, 1.95), a = g.attributes.position, v = new THREE.Vector3(), kd = new THREE.Vector3(0, 0.55, -0.83).normalize();
  for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); const bump = 1 + 0.5*Math.exp(-v.distanceToSquared(kd)*7);
    let x = v.x*0.132*bump, y = v.y*0.12*bump + 1.65, z = v.z*0.14*bump - 0.012; if (z > 0.03 && y < 1.705) y = 1.705; a.setXYZ(i, x, y, z); }
  g.computeVertexNormals(); return g;
}
/** les 4 tissus du joueur (une instance chacun, lue dans la ligne uRow de la texture de pose `tex`) ; set(pd) choisit ceux à montrer, hide() les cache */
export function buildHeroCloth(tex, rowU) {
  const flowU = { value: new THREE.Vector4() }, fp = [0, 0], fv = [0, 0]; let ft = 0;
  const A = pedAccessoryGeometries(), mk = (geo, mode, sz) => { const g = geo.clone(); if (sz !== 1) { g.scale(1, 1, sz); const a = g.attributes.position; for (let i = 0; i < a.count; i++) { const y = a.getY(i); if (y < 0.96) { const f = (0.96 - y)/0.93; a.setY(i, 0.96 - (0.96 - y)*1.18); a.setX(i, a.getX(i)*(1 + 0.6*f*f)); a.setZ(i, a.getZ(i)*(1 + 0.6*f*f)); } } } g.setAttribute('aTex', new THREE.InstancedBufferAttribute(new Float32Array(4), 4)); g.setAttribute('aColB', new THREE.InstancedBufferAttribute(new Float32Array(3), 3));
    const m = new THREE.InstancedMesh(g, clothMaterial(tex, mode, rowU, flowU), 1); m.frustumCulled = false; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3); m.setMatrixAt(0, new THREE.Matrix4()); m.visible = false; return m; };
  const kuf = A.kufi.clone(); kuf.scale(1.06, 1, 1.06); kuf.translate(0, 1.672, 0);
  const lat = (pts, sz) => { const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 20); g.scale(1, 1, sz); return g; };
  const tail = lat([[0.186, 0.83], [0.192, 0.87], [0.19, 0.93], [0.175, 1.0]], 0.8), belt = lat([[0.192, 0.935], [0.198, 0.945], [0.198, 0.99], [0.192, 1.0]], 0.8);
  const tun = lat([[0.12, 1.14], [0.14, 1.07], [0.158, 1.0], [0.173, 0.92], [0.184, 0.84], [0.19, 0.76]], 0.8), band = new THREE.TorusGeometry(0.08, 0.011, 6, 22); band.rotateX(Math.PI/2); band.scale(1, 1, 0.9); band.translate(0, 1.478, -0.012);
  const pl = new THREE.PlaneGeometry(0.065, 0.24, 1, 8); { const a = pl.attributes.position; for (let i = 0; i < a.count; i++) { const x = a.getX(i), y = a.getY(i); a.setXYZ(i, x, y + 1.3, 0.135 - x*x*3); } pl.computeVertexNormals(); }
  const col = new THREE.TorusGeometry(0.082, 0.02, 8, 22); col.rotateX(Math.PI/2); col.scale(1, 1, 0.9); col.translate(0, 1.47, -0.01);
  const M = { robe: mk(A.robe, 1, 0.82), boubou: mk(A.boubou, 1, 0.74), wrap: mk(foulardGeometry(), 2, 1), kufi: mk(kuf, 2, 1), tail: mk(tail, 4, 1), belt: mk(belt, 4, 1), collar: mk(col, 5, 1), tunic: mk(tun, 4, 1), band: mk(band, 5, 1), placket: mk(pl, 5, 1) };
  const fill = (m, F, ru, rv) => { m.visible = true; const at = m.geometry.attributes; at.aTex.setXYZW(0, F.t, ru, rv, 0); at.aColB.setXYZ(0, F.b[0], F.b[1], F.b[2]); m.instanceColor.setXYZ(0, F.a[0], F.a[1], F.a[2]); at.aTex.needsUpdate = at.aColB.needsUpdate = m.instanceColor.needsUpdate = true; };
  return { meshes: M,
    /** tissu : retard sur le déplacement (ressort amorti), gonflement et ondulations ; vx, vz = vitesse du joueur (monde) */
    sim(dt, vx, vz) { dt = Math.min(dt, 0.05); ft += dt; const tg = [-vx*0.1, -vz*0.1];
      for (let k = 0; k < 2; k++) { fv[k] += (70*(tg[k] - fp[k]) - 6.5*fv[k])*dt; fp[k] = Math.max(-0.28, Math.min(0.28, fp[k] + fv[k]*dt)); }
      flowU.value.set(fp[0], Math.min(1, Math.hypot(vx, vz)/3.5), fp[1], ft); },
    hide() { for (const k in M) M[k].visible = false; },
    set(pd) { this.hide(); if (pd.fRobe) { if (pd.kind === 'boubou') fill(M.boubou, pd.fRobe, 3, 4.6); else fill(M.robe, pd.fRobe, 3, 2.9); } if (pd.fWrap) fill(M.wrap, pd.fWrap, 3, 1.2); if (pd.kufi && pd.fCap) fill(M.kufi, pd.fCap, 3, 0.5);
      if (pd.hTunic) { fill(M.band, pd.fPlacket, 6, 1); fill(M.placket, pd.fPlacket, 1.6, 4); } else if (pd.hShirt) { fill(M.tail, pd.fTop, 3, 0.8); fill(M.belt, pd.fBelt, 3, 0.3); fill(M.collar, pd.fTop, 6, 1); } } };
}

/** vêtements posés sur le corps : pagne, boubou, mousor, bonnet, bassine (géométries partagées avec les clients des missions) */
export function pedAccessoryGeometries() {
  const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 18);
  const boubou = lathe([[0.27, 0.07], [0.265, 0.3], [0.245, 0.6], [0.225, 0.9], [0.21, 1.1], [0.205, 1.26], [0.195, 1.35], [0.16, 1.41], [0.11, 1.45], [0.072, 1.47]]);
  const robe = lathe([[0.165, 0.1], [0.175, 0.35], [0.185, 0.62], [0.182, 0.82], [0.162, 0.94], [0.148, 1.0], [0.138, 1.02]]);
  const kufi = new THREE.CylinderGeometry(0.105, 0.11, 0.09, 10); kufi.translate(0, 0.045, 0);
  const mousor = new THREE.SphereGeometry(0.125, 14, 9); mousor.scale(1, 0.78, 1.08); mousor.translate(0, 0.085, -0.015);
  return { boubou, robe, kufi, mousor };
}
export { writePose, writePoseQ, writeColors, skinnedMaterial, accMaterial, loadPedTextures, POSE_W, buildPersonGeometry };


// ---------- marchandises des étals (une géométrie par sorte, couleurs dans les sommets) ----------
// repère de l'étal : x le long de la table (1,25 m), +z côté route (clients), -z côté vendeuse, y = 0 au niveau du dessus de la table
const STALL_KINDS = ['fruit', 'legume', 'habits', 'jouets', 'chaussures', 'plastique', 'sacs', 'pagnes', 'sol_legumes', 'sol_sandales', 'sol_plastique', 'sol_divers'];
const GROUND_KINDS = [8, 8, 9, 9, 10, 11];   // vendeuses assises par terre (quartier de la Grande Mosquée)
const STREET_KINDS = [0, 0, 1, 1, 5, 6];   // vendeuses de bord de route hors marché : surtout fruits, légumes, bassines, sacs
function stallGoods() {
  const parts = [], R = (() => { let a = 7; return () => (a = (a*16807) % 2147483647)/2147483647; })(), rr = (a, b) => a + R()*(b - a);
  const add = (g, col, x, y, z, ry = 0) => { if (g.index) g = g.toNonIndexed(); if (ry) g.rotateY(ry); g.translate(x, y, z); const n = g.attributes.position.count, c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); parts.push(g); };
  const ball = (r, col, x, y, z, sy = 1, sx = 1) => { const g = new THREE.IcosahedronGeometry(r, 0); g.scale(sx, sy, 1); add(g, col, x, y + r*sy, z); };
  const box = (w, h, d, col, x, y, z, ry) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h/2, 0); add(g, col, x, y, z, ry); };
  const cyl = (r1, r0, h, col, x, y, z, seg = 8) => { const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1); g.translate(0, h/2, 0); add(g, col, x, y, z); };
  const pyr = (r, col, x, z, n, jit) => { let y = 0; for (let k = n; k > 0; k--) { for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) ball(r, jit ? jit() : col, x + (i - (k - 1)/2)*r*1.9, y, z + (j - (k - 1)/2)*r*1.9); y += r*1.45; } };
  const out = {}, done = (k) => { out[k] = mergeGeometries(parts); parts.length = 0; };
  const CLO = [...SHIRT, ...WAX];
  // fruits : pyramides d'oranges et de mangues, régime de bananes, pastèques par terre
  pyr(0.042, [0.95, 0.55, 0.08], -0.4, 0.05, 3); pyr(0.05, null, 0, 0.05, 3, () => [rr(0.55, 0.9), rr(0.6, 0.75), 0.12]);
  for (let i = 0; i < 9; i++) { const g = new THREE.CylinderGeometry(0.018, 0.016, 0.2, 5); g.rotateZ(1.1 + rr(-0.15, 0.15)); g.rotateY(i*0.35 - 1.4); add(g, [0.95, 0.85, 0.2], 0.38 + Math.cos(i*0.7)*0.05, 0.06 + (i % 3)*0.025, 0.02 + Math.sin(i*0.7)*0.06); }
  ball(0.15, [0.15, 0.4, 0.12], 0.45, -0.78, 0.48, 0.8, 1.25); ball(0.14, [0.2, 0.45, 0.15], -0.5, -0.78, 0.5, 0.8, 1.2); done('fruit');
  // légumes : petits tas de tomates, oignons, piments, gombos ; choux dans une bassine par terre
  for (let i = 0; i < 6; i++) { const col = [[0.85, 0.12, 0.08], [0.85, 0.12, 0.08], [0.55, 0.2, 0.35], [0.2, 0.55, 0.12], [0.8, 0.1, 0.05], [0.45, 0.6, 0.2]][i], x = -0.48 + (i % 3)*0.48, z = i < 3 ? 0.14 : -0.12, r = i === 3 || i === 5 ? 0.025 : 0.038;
    for (let k = 0; k < 4; k++) ball(r, col, x + (k % 2 - 0.5)*r*2, 0, z + ((k >> 1) - 0.5)*r*2); ball(r, col, x, r*1.4, z); }
  cyl(0.24, 0.16, 0.12, [0.15, 0.35, 0.8], 0.55, -0.78, 0.55, 10); for (let i = 0; i < 3; i++) ball(0.09, [0.55, 0.75, 0.35], 0.5 + i*0.05, -0.7, 0.5 + (i % 2)*0.08); done('legume');
  // vêtements : portant devant la table avec chemises et robes suspendues, piles pliées sur la table
  for (const x of [-0.72, 0.72]) box(0.03, 1.78, 0.03, [0.25, 0.25, 0.27], x, -0.78, 0.42); box(1.48, 0.03, 0.03, [0.25, 0.25, 0.27], 0, 0.98, 0.42);
  for (let i = 0; i < 6; i++) { const x = -0.6 + i*0.24, c = CLO[(i*3) % CLO.length], dress = i % 3 === 2; box(0.2, dress ? 0.8 : 0.5, 0.025, c, x, dress ? 0.18 : 0.48, 0.42, rr(-0.15, 0.15)); if (!dress) box(0.36, 0.1, 0.022, c, x, 0.88, 0.42); }
  for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) box(0.3, 0.045, 0.24, CLO[(i*5 + k*2) % CLO.length], -0.4 + i*0.4, k*0.045, -0.05);
  done('habits');
  // jouets : ballons, petites voitures, boîtes colorées, filet de ballons accroché au poteau
  const TOY = [[0.9, 0.15, 0.1], [0.15, 0.4, 0.9], [0.95, 0.8, 0.1], [0.2, 0.7, 0.3], [0.9, 0.4, 0.7], [0.95, 0.5, 0.1]];
  for (let i = 0; i < 5; i++) ball(0.07, TOY[i], -0.5 + i*0.25, 0, 0.12);
  for (let i = 0; i < 4; i++) { const x = -0.45 + i*0.3, c = TOY[(i + 2) % 6]; box(0.16, 0.06, 0.08, c, x, 0.012, -0.1); box(0.09, 0.04, 0.07, [0.6, 0.8, 0.95], x - 0.01, 0.07, -0.1); for (const a of [-0.05, 0.05]) for (const b of [-0.045, 0.045]) box(0.03, 0.025, 0.012, [0.08, 0.08, 0.08], x + a, 0, -0.1 + b); }
  for (let i = 0; i < 3; i++) box(0.18, 0.22, 0.1, TOY[(i*2 + 1) % 6], -0.35 + i*0.35, 0, -0.24);
  for (let i = 0; i < 5; i++) ball(0.06, TOY[(i + 3) % 6], -0.72 + (i % 2)*0.04, 0.6 + i*0.13, 0.36); done('jouets');
  // chaussures : paires de sandales et baskets alignées sur la table et par terre
  const SH = [[0.12, 0.08, 0.06], [0.9, 0.9, 0.88], [0.15, 0.3, 0.7], [0.55, 0.35, 0.2], [0.8, 0.15, 0.1], [0.1, 0.1, 0.1]];
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) for (const o of [-0.05, 0.05]) box(0.09, r === 1 ? 0.07 : 0.03, 0.24, SH[(r*4 + i) % 6], -0.45 + i*0.3 + o, r === 2 ? -0.78 : 0, r === 2 ? 0.55 : -0.15 + r*0.28);
  done('chaussures');
  // plastique : bassines empilées, seaux, bouilloires (satala)
  const PL = [[0.85, 0.15, 0.12], [0.15, 0.35, 0.8], [0.15, 0.6, 0.25], [0.95, 0.75, 0.1], [0.92, 0.92, 0.9]];
  for (let k = 0; k < 4; k++) cyl(0.27, 0.18, 0.11, PL[k], -0.32, k*0.05, 0, 10);
  for (let i = 0; i < 3; i++) { const x = 0.15 + i*0.2, c = PL[(i + 1) % 5]; cyl(0.07, 0.085, 0.17, c, x, 0, -0.15); const sp = new THREE.CylinderGeometry(0.012, 0.022, 0.12, 5); sp.rotateZ(-0.9); add(sp, c, x + 0.08, 0.1, -0.15); }
  for (let i = 0; i < 2; i++) cyl(0.13, 0.1, 0.26, PL[(i + 3) % 5], 0.2 + i*0.3, 0, 0.15, 10); cyl(0.32, 0.22, 0.14, PL[2], 0.45, -0.78, 0.55, 10); done('plastique');
  // céréales : riz, mil, maïs, arachides dans des sacs ouverts, sacs fermés par terre, calebasse pour mesurer
  const GR = [[0.95, 0.94, 0.88], [0.85, 0.7, 0.35], [0.95, 0.8, 0.2], [0.75, 0.5, 0.3]];
  for (let i = 0; i < 4; i++) { const x = -0.48 + i*0.32; cyl(0.13, 0.14, 0.32, [0.88, 0.86, 0.78], x, 0, 0); ball(0.12, GR[i], x, 0.26, 0, 0.5); }
  for (let i = 0; i < 3; i++) box(0.34, 0.5, 0.26, [0.86, 0.84, 0.76], -0.4 + i*0.4, -0.78, 0.5); ball(0.08, [0.6, 0.45, 0.25], 0.5, 0.1, -0.2, 0.5); done('sacs');
  // pagnes et bazins : piles de tissus pliés, coupons dépliés sur une corde
  for (let i = 0; i < 4; i++) for (let k = 0; k < 5; k++) box(0.26, 0.03, 0.2, WAX[(i*3 + k*7) % WAX.length], -0.45 + i*0.3, k*0.03, -0.05);
  for (const x of [-0.72, 0.72]) box(0.03, 1.75, 0.03, [0.4, 0.28, 0.16], x, -0.78, 0.45); box(1.46, 0.02, 0.02, [0.4, 0.28, 0.16], 0, 0.95, 0.45);
  for (let i = 0; i < 4; i++) box(0.32, 0.75, 0.015, WAX[(i*4 + 1) % WAX.length], -0.5 + i*0.33, 0.2, 0.45); done('pagnes');
  // --- par terre : y = 0 au sol ; la bâche est dessinée à part (pm.table aplatie), la vendeuse est assise sur un tabouret en z = -0,85
  const stool = () => { box(0.32, 0.26, 0.3, [0.42, 0.28, 0.16], 0, 0, -0.85); };
  // tas de tomates, piments, oignons, aubergines ; bassines et calebasses pleines
  for (let i = 0; i < 8; i++) { const col = [[0.85, 0.12, 0.08], [0.2, 0.55, 0.12], [0.55, 0.2, 0.35], [0.85, 0.12, 0.08], [0.9, 0.6, 0.1], [0.3, 0.15, 0.35], [0.85, 0.12, 0.08], [0.45, 0.6, 0.2]][i], x = -0.52 + (i % 4)*0.35, z = i < 4 ? 0.22 : -0.12, r = i === 1 || i === 7 ? 0.026 : 0.04;
    for (let k = 0; k < 4; k++) ball(r, col, x + (k % 2 - 0.5)*r*2, 0.015, z + ((k >> 1) - 0.5)*r*2); ball(r, col, x, 0.015 + r*1.4, z); }
  cyl(0.2, 0.14, 0.1, [0.15, 0.35, 0.8], -0.55, 0, -0.45, 10); ball(0.17, [0.85, 0.12, 0.08], -0.55, 0.04, -0.45, 0.35, 1);
  cyl(0.2, 0.14, 0.1, [0.92, 0.92, 0.9], 0.45, 0, -0.45, 10); ball(0.17, [0.9, 0.85, 0.75], 0.45, 0.04, -0.45, 0.35, 1); stool(); done('sol_legumes');
  // montagne de sandales et tapettes en vrac + paires alignées devant
  for (let i = 0; i < 70; i++) { const a = rr(0, 6.28), r = Math.sqrt(R())*0.42, x = Math.cos(a)*r*1.3, z = Math.sin(a)*r*0.8 + 0.05, h = (0.42 - r)*0.45; box(0.085, 0.025, 0.24, SH[i % 6], x, h, z, rr(0, 3.14)); }
  for (let i = 0; i < 6; i++) for (const o of [-0.05, 0.05]) box(0.085, 0.03, 0.24, SH[(i + 2) % 6], -0.6 + i*0.24 + o, 0, 0.48); stool(); done('sol_sandales');
  // bassines empilées, seaux, bidons jaunes, chaises en plastique
  for (let t = 0; t < 3; t++) for (let k = 0; k < 5; k++) cyl(0.25, 0.17, 0.1, PL[(t + k) % 5], -0.5 + t*0.5, k*0.045, 0.15, 10);
  for (let i = 0; i < 3; i++) box(0.18, 0.3, 0.12, [0.95, 0.8, 0.1], -0.45 + i*0.22, 0, -0.35); cyl(0.12, 0.1, 0.24, PL[1], 0.45, 0, -0.35, 10);
  for (let k = 0; k < 3; k++) { const c = [[0.92, 0.92, 0.9], [0.15, 0.35, 0.8], [0.85, 0.15, 0.12]][k]; box(0.42, 0.04, 0.42, c, 0.62, 0.42 + k*0.05, 0.3); box(0.42, 0.42, 0.04, c, 0.62, 0.44 + k*0.05, 0.1); }
  stool(); done('sol_plastique');
  // cartons de marchandises, sacs, ballots de tissu, tissus pliés sur la bâche
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3 - i % 2; k++) box(0.42, 0.3, 0.32, [0.7, 0.55, 0.35], -0.48 + i*0.45, k*0.3, -0.25);
  for (let i = 0; i < 3; i++) box(0.36, 0.45, 0.28, [0.86, 0.84, 0.76], -0.45 + i*0.42, 0, 0.3); for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) box(0.26, 0.035, 0.2, WAX[(i*3 + k*5) % WAX.length], -0.5 + i*0.33, 0.45 + k*0.035, 0.3);
  stool(); done('sol_divers');
  return out;
}

// ---------- motos garées en rang (marché de la Grande Mosquée) : modèle « Jakarta » dans moto_jakarta.js ----------
const MOTO_COL = [[0.78, 0.06, 0.06], [0.78, 0.06, 0.06], [0.78, 0.06, 0.06], [0.72, 0.72, 0.75], [0.72, 0.72, 0.75], [0.07, 0.07, 0.08], [0.1, 0.2, 0.62], [0.92, 0.92, 0.9], [0.5, 0.05, 0.08]];   // surtout rouges et argent, comme sur les photos
const RIM_COL = [[0.85, 0.66, 0.28], [0.85, 0.66, 0.28], [0.75, 0.75, 0.78]];   // jantes dorées ou argentées

export function installPeds(T) {
  const P = T.prototype; Object.defineProperty(P, 'focus', { get() { return this._foc || this.player; }, configurable: true });   // qui les piétons regardent / fuient : le joueur à pied, sinon la voiture
  const _PM = new THREE.Matrix4(), _PV = new THREE.Vector3(); P._frus = null;
  const _M = new THREE.Matrix4(), _L = new THREE.Matrix4(), _W = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _Q2 = new THREE.Quaternion(), _V = new THREE.Vector3(), _S = new THREE.Vector3(), _E = new THREE.Euler(), _C = new THREE.Color(), _Z = new THREE.Vector3(0, 0, 1), _AX = new THREE.Vector3(1, 0, 0), _QI = new THREE.Quaternion();

  P._buildPeds = function () {
    const cap = Math.max(20, Math.round(this.prof.peds*BUSY_X)), scap = Math.ceil(cap*0.24) + 2, sh = !!this.prof.shadows;
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const mk = (g, n, m = mat) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; o.count = 0; o.castShadow = o.receiveShadow = sh; o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n*3), 3); this.scene.add(o); this.objs.push(o); return o; };
    loadPedTextures();
    const mkT = (g, n) => { g.setAttribute('aTex', new THREE.InstancedBufferAttribute(new Float32Array(n*4), 4)); g.setAttribute('aColB', new THREE.InstancedBufferAttribute(new Float32Array(n*3), 3)); return mk(g, n, accMaterial()); };
    const box = (x, y, z, ty) => { const g = new THREE.BoxGeometry(x, y, z); g.translate(0, ty, 0); return g; };
    // vêtements taillés au corps (profils de révolution en mètres, aplatis d'avant en arrière par l'échelle z de l'instance)
    const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 18);
    const boubou = lathe([[0.27, 0.07], [0.265, 0.3], [0.245, 0.6], [0.225, 0.9], [0.21, 1.1], [0.205, 1.26], [0.195, 1.35], [0.16, 1.41], [0.11, 1.45], [0.072, 1.47]]);   // évasé vers le bas, épaules tombantes, col
    const robe = lathe([[0.165, 0.1], [0.175, 0.35], [0.185, 0.62], [0.182, 0.82], [0.162, 0.94], [0.148, 1.0], [0.138, 1.02]]);   // pagne : taille, hanches, bas droit
    const basin = new THREE.CylinderGeometry(0.32, 0.2, 0.13, 12); basin.translate(0, 0.065, 0);
    const kufi = new THREE.CylinderGeometry(0.105, 0.11, 0.09, 10); kufi.translate(0, 0.045, 0);
    const cone = new THREE.ConeGeometry(1.05, 0.4, 8); cone.translate(0, 0.2, 0);
    const mousor = new THREE.SphereGeometry(0.125, 14, 9); mousor.scale(1, 0.78, 1.08); mousor.translate(0, 0.085, -0.015);   // foulard noué, un peu en arrière sur la tête
    // corps de Slop New York (ped_body.js), animé par 15 os par personne lus dans une texture (skinning en WebGL)
    // deux niveaux de détail : corps fin pour les plus proches (hiCap au plus), corps simplifié (954 triangles) au-delà
    const mkBody = (geo, rows, far) => { const tex = new THREE.DataTexture(new Float32Array(POSE_W*rows*4), POSE_W, rows, THREE.RGBAFormat, THREE.FloatType); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
      const b = new THREE.InstancedMesh(geo, skinnedMaterial(tex, false, far), rows); b.customDepthMaterial = skinnedMaterial(tex, true); b.frustumCulled = false; b.count = 0; b.castShadow = b.receiveShadow = sh; this.scene.add(b); this.objs.push(b); return [b, tex]; };
    const hiCap = Math.min(cap, 40), midCap = Math.min(cap, 160), [body, tex] = mkBody(buildPersonGeometry(this.prof.peds <= 150 ? 0 : 1), hiCap), [bodyLo, texLo] = mkBody(buildPersonGeometry(0), cap, true);
    bodyLo.castShadow = false;   // moyenne distance : pas d'ombre (peu visible, coûte un 2e dessin de chaque corps)
    const farG = farGeometry(); farG.setAttribute('aBot', new THREE.InstancedBufferAttribute(new Float32Array(cap*3), 3)); farG.setAttribute('aSkin', new THREE.InstancedBufferAttribute(new Float32Array(cap*3), 3));
    const far = mk(farG, cap, farMaterial()); far.castShadow = false;
    this.pm = { cap, scap, hiCap, midCap, body, tex, bodyLo, texLo, far,
      robe: mkT(robe, cap), boubou: mkT(boubou, cap), wrap: mkT(mousor, cap), kufi: mkT(kufi, cap), basin: mk(basin, cap),
      table: mk(box(1, 1, 1, 0.5), scap), pole: mk(box(1, 1, 1, 0.5), scap), canopy: mk(cone, scap) };
    for (const k of ['robe', 'boubou', 'wrap', 'kufi', 'basin']) this.pm[k].castShadow = false;
    { // motos Jakarta garées : modèle détaillé de près (< 45 m), silhouette simple au-delà
      const mkM = (g, n, smooth, shadow) => { const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: !smooth }), n); m.frustumCulled = false; m.count = 0; m.castShadow = shadow && sh; m.receiveShadow = sh; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n*3), 3); this.scene.add(m); this.objs.push(m); return m; };
      const J = buildJakarta(); this.pm.motoNear = { body: mkM(J.body, MOTO_NEAR, true, true), fixed: mkM(J.fixed, MOTO_NEAR, true, true), rims: mkM(J.rims, MOTO_NEAR, true, false) }; this.pm.motos = mkM(buildJakartaFar(), MOTO_FAR, false, false); }
    // étals : une InstancedMesh par sorte de marchandise (couleurs dans les sommets, sans ombre portée)
    const gm = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), GG = stallGoods(); this.pm.goods = STALL_KINDS.map(k => { const o = new THREE.InstancedMesh(GG[k], gm, scap); o.frustumCulled = false; o.count = 0; o.receiveShadow = sh; this.scene.add(o); this.objs.push(o); return o; });   // vêtements : le corps porte déjà l'ombre
    this._hrow = { value: 0 }; this.pm.hc = buildHeroCloth(tex, this._hrow); for (const k in this.pm.hc.meshes) { this.scene.add(this.pm.hc.meshes[k]); this.objs.push(this.pm.hc.meshes[k]); }
    this.peds = []; this.pedGroups = []; this._frus = new THREE.Frustum(); this._frusOk = false;
  };

  /** tenue et silhouette d'un piéton (type : homme, boubou, femme, enfant) */
  P._pedLook = pedLook;
  P._newPed = function (kind) {
    const pd = { mode: 'off', x: 0, z: 0, y: 0, head: 0, speed: rnd(1.0, 1.55), ph: rnd(0, 6.28), ox: 0, oz: 0, tox: 0, toz: 0, avT: 0, run: 0, jump: 0, lookT: 0, look: 0, gestT: 0, gest: 0, pause: 0, edge: null, s: 0, lo: 0, hi: 1, dirn: 1, off: 2.9, wait: 0, prog: 0, side: 1, xw: null, moving: false, fall: 0, fy: 0 };
    this._pedLook(pd, kind); if (pd.kind === 'child') pd.speed *= 1.15; else if (pd.load) pd.speed *= 0.85; pd.speed0 = pd.speed; return pd;
  };

  P._initPeds = function (c) {
    this._loadRoadMask();
    this.peds = []; this.pedGroups = []; const n = this.prof.peds, pm = this.pm; this.pedGrid = new Map();   // remplie au fur et à mesure (plafond par bout de rue dès le départ)
    this.xwalks = []; for (const s of this.g.signals) for (const a of s.approaches) { const T = a.T, Rn = [-T[1], T[0]]; this.xwalks.push({ node: s.node, phase: a.phase, x: a.C[0] - T[0]*2.4, z: a.C[1] - T[1]*2.4, Rn, T }); }
    if (this.zebras) this.xwalks.push(...this.zebras);   // passages piétons sans feu
    // chargement intelligent : tout le monde vit dans un rayon pedR autour du joueur ; les piétons laissés derrière sont recyclés devant lui
    const PR = this.pedR = this.prof.pedR || 160; this.pedLimit = n; this._pedFps = 60; this._pedAdj = 0;
    const crossN = Math.round(n*0.2), mvN = Math.round(n*0.3), vendN = Math.min(pm ? pm.scap - 1 - mvN : 4, Math.max(2, Math.round(n*0.08))), groupN = Math.round(n*0.2);
    for (let i = 0; i < crossN; i++) { const pd = this._newPed(); pd.role = 'cross'; this.peds.push(pd); this._pedCross(pd, c.x, c.z, PR); this._gridAdd(pd); }
    for (let i = 0; i < vendN; i++) { const pd = this._newPed(Math.random() < 0.85 ? 'woman' : 'boubou'); pd.load = false; pd.role = 'vend'; this.peds.push(pd); this._pedVendor(pd, c.x, c.z, 0, PR); this._gridAdd(pd); }
    for (let k = 0; k < groupN;) { const m = Math.min(groupN - k, 2 + ((Math.random()*3) | 0)), mem = []; for (let i = 0; i < m; i++) { const pd = this._newPed(); pd.load = false; pd.role = 'chat'; mem.push(pd); this.peds.push(pd); } const G = { members: mem, sp: 0, t: 0, next: rnd(2, 5) }; this.pedGroups.push(G); for (const pd of mem) pd.grp = G; this._pedGroup(G, c.x, c.z, 0, PR); for (const pd of mem) this._gridAdd(pd); k += m; }
    while (this.peds.length < n) { const pd = this._newPed(); pd.role = 'walk'; this.peds.push(pd); this._pedWalk(pd, c.x, c.z, 0, PR); this._gridAdd(pd); }
    // réserve de marcheurs pour les quartiers animés (marchés, gares) : endormis ailleurs, réveillés par _pedLimitStep
    this.pedBase = n; this.mvN = mvN; const N = pm ? pm.cap : n; for (let i = 0; i < mvN && this.peds.length < N; i++) { const pd = this._newPed(Math.random() < 0.7 ? 'woman' : pick(['boubou', 'man'])); pd.load = false; pd.role = 'mvend'; pd.mode = 'off'; this.peds.push(pd); }   // marchandes du marché, installées seulement dans les zones animées
    while (this.peds.length < N) { const pd = this._newPed(); pd.role = 'walk'; pd.mode = 'off'; this.peds.push(pd); }
    this._pedFpsCap = N; this.pedLimit = Math.min(N, Math.round(n*this._busyMul(c.x, c.z)));
  };

  /** un endroit au bord d'une route proche : { Pc, s, side, off } (off = décalage latéral signé jusqu'à l'accotement) */
  P._pedSpot = function (cx, cz, rmin, rmax) {
    const g = this.g, cell = 24, r = Math.ceil(rmax/cell), ci = Math.floor(cx/cell), cj = Math.floor(cz/cell), ids = new Set();
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) { const a = g.grid.get(i*100000 + j); if (a) for (const id of a) ids.add(id); }
    const c = [], w = [], hmin = this._spotHot || 0; let wt = 0; for (const id of ids) { const e = g.edges[id]; if (e.len < 40 || e.level === 1 || e.bridge || (hmin && this._edgeHot(e) < hmin)) continue; const d = Math.hypot(g.px(e, e.n >> 1) - cx, g.pz(e, e.n >> 1) - cz); if (d < rmin || d > rmax) continue; c.push(id); wt += this._edgeHot(e)/(d + 30); w.push(wt); } if (!c.length) return null;
    const pickW = () => { const r = Math.random()*wt; let lo = 0, hi = w.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (w[m] < r) lo = m + 1; else hi = m; } return c[lo]; };   // rues proches plus souvent choisies
    let Pc = null, s = 0; const pl = this.focus, amin = this._spawnMin || 0, amax = this._spawnMax || 1e9;
    for (let tr = 0; tr < 12; tr++) { const P2 = this.edgePiece(amin > 0 ? pick(c) : pickW()), s2 = rnd(P2.a + 3, Math.max(P2.a + 4, P2.b - 3)); { const q = P2.at(s2); if ((!this._quietOk && this._quiet(q.x, q.z)) || this._cellFull(q.x, q.z)) continue; } if (pl && (amin > 0 || amax < 1e9)) { const q = P2.at(s2), d = Math.hypot(q.x - pl.x, q.z - pl.z); if (d > amax) continue; if (d < amin && (d < 22 || this._inView(q.x, q.z))) continue; } Pc = P2; s = s2; break; }
    if (!Pc) return null; let side = Math.random() < 0.5 ? 1 : -1, off = side*(2.9 + rnd(-0.3, 0.9));
    if (this.rmask) { const sd = this._pedSide(Pc, s); if (sd) { side = sd; const o = this._curbOff(Pc.at(s), sd); if (o !== null) off = o; } }
    return { Pc, s, side, off };
  };
  P._pedWalk = function (pd, cx, cz, rmin, rmax) {
    // départ sur le trottoir, pas sur le goudron
    let sp = null; for (let tr = 0; tr < 4 && !sp; tr++) { sp = this._pedSpot(cx, cz, rmin, rmax); if (sp && this.rmask) { const q = sp.Pc.at(sp.s); const ok = (o) => { const wx = q.x + Math.sin(q.ang)*o, wz = q.z - Math.cos(q.ang)*o; return !this.onAsphalt(wx, wz) && !this._median(wx, wz); };
      if (!ok(sp.off)) { const o2 = this._curbOff(q, -sp.side) ?? -sp.off; if (ok(o2)) { sp.off = o2; sp.side = -sp.side; } else sp = null; } } }   // côté terre-plein : on passe sur l'autre trottoir
    if (!sp) { pd.mode = 'off'; return; } const Pc = sp.Pc, span = rnd(18, 70); let lo = Math.max(Pc.a + 2, sp.s - span*0.5), hi = Math.min(Pc.b - 2, lo + span);

    Object.assign(pd, { mode: 'walk', edge: Pc, lo, hi: Math.max(hi, lo + 1), s: Math.min(Math.max(sp.s, lo), hi), dirn: Math.random() < 0.5 ? 1 : -1, off: sp.off, cside: this.rmask ? sp.side : undefined, pause: 0, ox: 0, oz: 0, tox: 0, toz: 0 });
  };
  /** vendeuse debout derrière sa table, sous un parasol, face à la route */
  /** endroit libre pour rester debout : ni dans un mur, ni sur le goudron (dès que le masque de la chaussée est chargé) */
  /** zone calme : presque personne à moins de QUIET m d'un lieu célèbre (Tour BCEAO, Monument de la Paix…) */
  const MOSQ = { x: 1058, z: -880, r: 300 };   // marché autour de la Grande Mosquée (là où la vidéo de référence a été filmée)
  const DARK_PARA = [[0.08, 0.08, 0.09], [0.08, 0.08, 0.09], [0.1, 0.13, 0.3], [0.35, 0.35, 0.37], [0.82, 0.76, 0.62], [0.9, 0.9, 0.88], [0.12, 0.35, 0.75], [0.45, 0.12, 0.12]];
  const QUIET_N = 8;   // zone calme : une poignée de promeneurs (1 par case de 16 m au plus), ni vendeuses ni groupes
  const QUIET = 110, QUIET_EXTRA = [[-132, 140]];   // + Institut Français du Mali
  /** quartiers animés [x, z, rayon m, intensité] — positions OSM (Grand Marché, Dabanani, Marché Rose, Rail-Da, gare, Gabriel Touré, Dibida…) */
  const HOT = [
    [657, -586, 220, 2.0], [690, -648, 120, 0.8], [860, -480, 170, 1.8], [940, -816, 110, 1.0], [1058, -880, 270, 2.4], [895, -761, 90, 0.8],   // Grand Marché, Marché Rose, Dabanani, Artisans, Grande Mosquée, Faladié-Railda
    [925, -1261, 160, 1.6], [660, -1353, 190, 2.0], [437, -1040, 150, 1.4], [369, -918, 100, 1.0], [303, -1038, 70, 0.8],   // Rail-Da, Gabriel Touré (gare de sotrama), gare ferroviaire, Train Gare Da, arrêt Kati
    [363, -640, 130, 1.2], [377, -520, 100, 0.8], [497, -608, 90, 1.0], [305, -115, 140, 1.5], [751, -131, 110, 1.0], [791, -330, 90, 1.0],   // Vox-Da, Cathédrale, marché, Dibida, Bozola, arrêt Dabanani
    ...[[739, -104], [735, -81], [-28, 420], [-1849, 1605], [-1335, 1302], [-2328, 1901], [-1399, 1320], [-1229, 1230], [-1670, 1517], [-1886, 1651], [79, 565], [799, -363], [836, 335], [536, -215], [491, -300], [555, -181], [341, -577], [320, -735], [279, -236], [858, -520], [503, -958], [576, -981], [101, -671], [116, -816], [916, -973], [-84, -740], [-867, -625], [840, 286]].map(([x, z]) => [x, z, 30, 0.35])];   // arrêts de sotrama
  P._quiet = function (x, z) { for (const L of this.places || []) { if (L.busy === undefined) L.busy = this._hot(L.x, L.z) > 1.6; if (!L.busy && (L.x - x)**2 + (L.z - z)**2 < QUIET*QUIET) return true; } for (const [qx, qz] of QUIET_EXTRA) if ((qx - x)**2 + (qz - z)**2 < QUIET*QUIET) return true; return false; };
  /** affluence d'un endroit : 1 = rue ordinaire, jusqu'à ~3,5 au cœur du Grand Marché (zones HOT, arrêts de sotrama) */
  P._hot = function (x, z) { let h = 1; for (const H of HOT) { const d2 = (H[0] - x)**2 + (H[1] - z)**2; if (d2 >= H[2]*H[2]) continue; const t = 1 - Math.sqrt(d2)/H[2]; h += H[3]*t*t*(3 - 2*t); } return Math.min(h, 3.5); };
  /** poids d'une rue pour y placer quelqu'un : bien plus de monde dans les rues commerçantes (affluence au carré) */
  P._edgeHot = function (e) { if (e._hot === undefined) { const g = this.g, h = this._hot(g.px(e, e.n >> 1), g.pz(e, e.n >> 1)); e._hot = h*h; } return e._hot; };
  /** combien de monde autour du joueur (x le nombre normal) : on regarde là où il est et un peu devant */
  /** longueur de trottoirs utilisables (m) à moins de R m, pondérée par l'affluence (rues commerçantes = davantage) */
  /** trop de monde déjà sur ce bout de rue ? (case de 16 m de pedGrid) : ~4 personnes dans une rue ordinaire, davantage selon l'affluence */
  /** lieu calme (hors marché) le plus proche à moins de r m, ou null */
  P._nearQuietPlace = function (x, z, r) { let best = null, bd = r*r; const all = [...(this.places || []), ...QUIET_EXTRA.map(([qx, qz]) => ({ x: qx, z: qz }))];
    for (const L of all) { if (L.busy === undefined) L.busy = this._hot(L.x, L.z) > 1.6; if (L.busy) continue; const d = (L.x - x)**2 + (L.z - z)**2; if (d < bd) { bd = d; best = L; } } return best; };
  P._gridAdd = function (pd) { if (pd.mode === 'off') return; const x = pd.bx ?? pd.x, z = pd.bz ?? pd.z; if (pd.mode === 'walk' && pd.edge) { const q = pd.edge.at(pd.s); this._gridAddXZ(q.x, q.z); } else this._gridAddXZ(x, z); };
  P._gridAddXZ = function (x, z) { const k = Math.floor(x/16)*65536 + Math.floor(z/16); let a = this.pedGrid.get(k); if (!a) this.pedGrid.set(k, a = []); a.push(GRID_MARK); };
  P._cellFull = function (x, z) { const PG = this.pedGrid; if (!PG) return false; const a = PG.get(Math.floor(x/16)*65536 + Math.floor(z/16)); return !!a && a.length >= (this._quiet(x, z) ? 1 : PED_CELL*this._hot(x, z)); };
  P._pedCapacity = function (x, z, R) { const g = this.g, cell = 24, r = Math.ceil(R/cell), ci = Math.floor(x/cell), cj = Math.floor(z/cell), seen = new Set(); let L = 0, LH = 0;
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) { const a = g.grid.get(i*100000 + j); if (a) for (const id of a) { if (seen.has(id)) continue; seen.add(id); const e = g.edges[id]; if (e.len < 40 || e.level === 1 || e.bridge) continue;
      if ((g.px(e, e.n >> 1) - x)**2 + (g.pz(e, e.n >> 1) - z)**2 > R*R) continue; L += e.len; LH += e.len*Math.sqrt(this._edgeHot(e)); } }
    return { L, LH }; };
  P._busyMul = function (x, z, yaw) { let h = this._hot(x, z); if (yaw !== undefined) h = Math.max(h, this._hot(x + Math.cos(yaw)*70, z + Math.sin(yaw)*70)); return Math.min(BUSY_X, 1 + 0.4*(h - 1)); };
  /** terre-plein central ou îlot : du goudron des deux côtés (dans une même direction) à moins de 13 m */
  const MED_D = [[1, 0], [0.707, 0.707], [0, 1], [-0.707, 0.707]], MED_R = [1.5, 3, 5, 7.5, 10, 13];
  P._median = function (x, z) { if (!this.rmask) return false;
    for (const [dx, dz] of MED_D) { let a = false, b = false; for (const r of MED_R) { if (!a && this.onAsphalt(x + dx*r, z + dz*r)) a = true; if (!b && this.onAsphalt(x - dx*r, z - dz*r)) b = true; if (a && b) return true; } } return false; };
  P._pedFree = function (x, z) { return !this.world.elevated(x, z) && !this._quiet(x, z) && !this._median(x, z) && !this.world.solidM(x, z) && !(this.rmask && this.onAsphalt(x, z)); };
  /** vendeuse debout derrière sa table, sous un parasol, face à la route ; table, vendeuse et poteau hors du goudron */
  /** rangées de motos garées de biais au bord du trottoir dans le quartier de la Grande Mosquée (calculées une fois, quand la chaussée est connue) */
  P._buildMotos = function () {
    const g = this.g, out = [], hash = new Map(), key = (x, z) => Math.floor(x/0.7)*65536 + Math.floor(z/0.7);
    const near = (x, z, yaw) => { for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const a = hash.get(key(x + i*0.7, z + j*0.7)); if (a) for (const m of a) { const d2 = (m.x - x)**2 + (m.z - z)**2, da = Math.abs(((m.yaw - yaw + 9.42478) % 6.28319) - 3.14159); if (d2 < 0.85*0.85 || (d2 < 2.1*2.1 && da < 2.9 && da > 0.3)) return true; } } return false; };   // ni trop près, ni en travers d'une autre
    let rnd = 12345; const R = () => (rnd = (rnd*16807) % 2147483647)/2147483647;
    for (const e of g.edges) { if (e.level === 1 || e.bridge || e.len < 30) continue; const mx = g.px(e, e.n >> 1), mz = g.pz(e, e.n >> 1); if (!this._mosq(mx, mz)) continue;
      for (const side of [1, -1]) { let run = 0, s0 = 0;
        for (let i = 0; i < e.n - 1; i++) { const ax = g.px(e, i), az = g.pz(e, i), bx = g.px(e, i + 1), bz = g.pz(e, i + 1), L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue; const tx = (bx - ax)/L, tz = (bz - az)/L, nx = -tz*side, nz = tx*side; let tt = 0; const qx0 = () => ax + tx*tt, qz0 = () => az + tz*tt;
          for (let t = 0; t < L; t += 0.9, s0 += 0.9) { tt = t; if (s0 < 12 || s0 > e.len - 12) { run = 0; continue; }
            if (run <= 0) { if (R() < 0.022 && this._hot(qx0(), qz0()) > 2) run = 3 + ((R()*6) | 0); else continue; } run--;
            const qx = ax + tx*t, qz = az + tz*t, ex = this._asphaltExit(qx, qz, nx, nz); if (ex < 0 || ex > 12) { run = 0; continue; }
            const x = qx + nx*(ex + MOTO_BACK), z = qz + nz*(ex + MOTO_BACK); if (this.world.solidM(x, z) || this.world.solidM(x + nx*1.3, z + nz*1.3) || this.onAsphalt(x - nx*0.85, z - nz*0.85)) continue;
            // roue avant vers la rue, de biais (0,55 rad vers le sens de la route)
            const m = { x, z, yaw: Math.atan2(-nz*Math.cos(0.55) + tz*Math.sin(0.55), -nx*Math.cos(0.55) + tx*Math.sin(0.55)), ax: nx, az: nz, col: MOTO_COL[(R()*MOTO_COL.length) | 0], rim: RIM_COL[(R()*RIM_COL.length) | 0], y: null }; if (near(x, z, m.yaw)) continue;
            out.push(m); const k = key(x, z); let a = hash.get(k); if (!a) hash.set(k, a = []); a.push(m); if (out.length >= 1500) break; } } } }
    // grille (cases de 3 m) pour que les piétons contournent les motos et que les étals ne se posent pas dessus
    const MG = this._motoGrid = new Map(); for (const m of out) { const k = Math.floor(m.x/3)*65536 + Math.floor(m.z/3); let a = MG.get(k); if (!a) MG.set(k, a = []); a.push(m); }
    return out;
  };
  /** moto garée la plus proche à moins de r m (ou null) */
  P._motoNear = function (x, z, r) { const MG = this._motoGrid; if (!MG) return null; const k = Math.floor(x/3)*65536 + Math.floor(z/3); let best = null, bd = r*r;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = MG.get(k + i*65536 + j); if (a) for (const m of a) { const d = (m.x - x)**2 + (m.z - z)**2; if (d < bd) { bd = d; best = m; } } } return best; };
  P._renderMotos = function () {
    const pl = this.focus, mm = this.pm && this.pm.motos; if (!mm) return;
    if (!this._motos) { if (!this.rmask || (pl.x - MOSQ.x)**2 + (pl.z - MOSQ.z)**2 > 700*700) return; this._motos = this._buildMotos(); this._motoAt = null; }
    if (this._motoAt && (pl.x - this._motoAt[0])**2 + (pl.z - this._motoAt[1])**2 < 225) return; this._motoAt = [pl.x, pl.z];
    const N = this.pm.motoNear, fin = (o, c) => { o.count = c; o.instanceMatrix.needsUpdate = true; o.instanceColor.needsUpdate = true; }; let n = 0, k = 0;
    for (const m of this._motos) { const d2 = (m.x - pl.x)**2 + (m.z - pl.z)**2; if (d2 > 170*170) continue; if (m.y === null) { m.y = this.world.ground(m.x, m.z, null); if (m.y === null) m.y = NaN; } if (m.y !== m.y) continue;
      _E.set(0, -m.yaw, 0.0); _Q2.setFromEuler(_E); _V.set(m.x, m.y, m.z); _S.set(1, 1, 1); _W.compose(_V, _Q2, _S);
      if (d2 < 45*45 && k < MOTO_NEAR) { N.body.setMatrixAt(k, _W); N.body.setColorAt(k, _C.setRGB(m.col[0], m.col[1], m.col[2])); N.fixed.setMatrixAt(k, _W); N.fixed.setColorAt(k, _C.setRGB(1, 1, 1)); N.rims.setMatrixAt(k, _W); N.rims.setColorAt(k, _C.setRGB(m.rim[0], m.rim[1], m.rim[2])); k++; }
      else if (n < MOTO_FAR) { mm.setMatrixAt(n, _W); mm.setColorAt(n, _C.setRGB(m.col[0], m.col[1], m.col[2])); n++; } }
    fin(mm, n); fin(N.body, k); fin(N.fixed, k); fin(N.rims, k);
  };
  P._mosq = function (x, z) { return (x - MOSQ.x)**2 + (z - MOSQ.z)**2 < MOSQ.r*MOSQ.r; };
  P._pedVendor = function (pd, cx, cz, rmin, rmax) {
    for (let tr = 0; tr < 14; tr++) { const sp = this._pedSpot(cx, cz, rmin, rmax); if (!sp) break; const q = sp.Pc.at(sp.s), nx = Math.sin(q.ang), nz = -Math.cos(q.ang), tx = Math.cos(q.ang), tz = Math.sin(q.ang), sd = sp.side || 1;
      const vid = this._mosq(q.x, q.z), gnd = vid && Math.random() < 0.6;
      const so = sp.off + sd*(gnd ? 0.75 : 0.6), vo = so + sd*(gnd ? 0.85 : 0.8), po = so + sd*0.45, sx = q.x + nx*so, sz = q.z + nz*so, vx = q.x + nx*vo, vz = q.z + nz*vo;
      const pts = [[vx, vz], [q.x + nx*po, q.z + nz*po]]; for (const a of [-0.7, 0.7]) for (const b of [-0.85, 0.4]) pts.push([sx + tx*a + nx*sd*b, sz + tz*a + nz*sd*b]);   // coins de la table, côté route avec 0,5 m de marge
      if (!pts.every(([x, z]) => this._pedFree(x, z)) || this._motoNear(sx, sz, 2.2)) continue;
      Object.assign(pd, { mode: 'vend', sit: gnd, ok: !!this.rmask, bx: vx, bz: vz, head: Math.atan2(-nz*sd, -nx*sd), ox: 0, oz: 0, tox: 0, toz: 0, stall: { x: sx, z: sz, ry: q.ang, gry: q.ang + (sd < 0 ? Math.PI : 0), pole: [q.x + nx*po, q.z + nz*po], kind: gnd ? pick(GROUND_KINDS) : pd.role === 'mvend' || this._hot(sx, sz) > 1.8 ? (Math.random()*8) | 0 : pick(STREET_KINDS), para: vid ? pick(DARK_PARA) : pick(WAX), ground: gnd, tarp: pick([[0.15, 0.35, 0.75], [0.12, 0.3, 0.7], [0.75, 0.7, 0.58], [0.3, 0.3, 0.32]]), big: vid ? 1.25 : 1 } }); return; }
    pd.stall = null; if (pd.role === 'mvend') { pd.mode = 'off'; return; } this._pedWalk(pd, cx, cz, rmin, rmax);
  };
  /** groupe de 2 à 4 personnes qui causent au bord de la route, en cercle, hors du goudron */
  P._pedGroup = function (G, cx, cz, rmin, rmax) {
    for (let tr = 0; tr < 14; tr++) { const sp = this._pedSpot(cx, cz, rmin, rmax); if (!sp) break; const q = sp.Pc.at(sp.s), nx = Math.sin(q.ang), nz = -Math.cos(q.ang), sd = sp.side || 1, o = sp.off + sd*1.2, gx = q.x + nx*o, gz = q.z + nz*o;
      const m = G.members.length, a0 = rnd(0, 6.28), spots = G.members.map((pd, i) => { const a = a0 + i*2*Math.PI/m + rnd(-0.25, 0.25), r = m === 2 ? 0.5 : rnd(0.58, 0.75); return [a, gx + Math.cos(a)*r, gz + Math.sin(a)*r]; });
      if (!this._pedFree(gx, gz) || !this._pedFree(gx - nx*sd*1.3, gz - nz*sd*1.3) || !spots.every(s => this._pedFree(s[1], s[2]))) continue;
      G.cx = gx; G.cz = gz; G.members.forEach((pd, i) => Object.assign(pd, { mode: 'chat', ok: !!this.rmask, bx: spots[i][1], bz: spots[i][2], head: spots[i][0] + Math.PI, ox: 0, oz: 0, tox: 0, toz: 0 })); return; }
    for (const pd of G.members) { pd.grp = null; this._pedWalk(pd, cx, cz, rmin, rmax); }
  };
  P._pedCross = function (pd, cx, cz, R) {
    const pl = this.focus, amin = this._spawnMin || 0, amax = this._spawnMax || 1e9, far = (x) => { if (!pl) return true; const d2 = (x.x - pl.x)**2 + (x.z - pl.z)**2; return d2 <= amax*amax && (d2 >= amin*amin || (d2 > 22*22 && !this._inView(x.x, x.z))); };
    const xs = this.xwalks.filter(x => (x.x - cx)**2 + (x.z - cz)**2 < R*R && !this._quiet(x.x, x.z) && !(x.ext && x.ext.bad) && far(x)); if (!xs.length) { this._pedWalk(pd, cx, cz, 0, R); return; }
    const tally = new Map(); for (const o of this.peds) if (o !== pd && o.xw && (o.mode === 'wait' || o.mode === 'cross')) tally.set(o.xw, (tally.get(o.xw) || 0) + 1); const xs2 = xs.filter(x => (tally.get(x) || 0) < PIETONS_PAR_PASSAGE); if (!xs2.length) { this._pedWalk(pd, cx, cz, 0, R); return; }   // au plus 8 piétons par passage : sinon tous ceux du quartier s'entassent sur le même zèbre et la circulation y reste arrêtée
    const xw = pick(xs2); let k = 0; for (const o of this.peds) if (o !== pd && o.xw === xw && (o.mode === 'wait' || o.mode === 'cross')) k++;
    // chacun sa place au bord du passage : 4 de front le long du passage, puis une rangée derrière (sinon tous attendent sur le même point)
    Object.assign(pd, { mode: 'wait', xw, side: Math.random() < 0.5 ? 1 : -1, wait: rnd(0, 12), ox: 0, oz: 0, tox: 0, toz: 0, run: 0, xo: ((k % 4) - 1.5)*0.8 + rnd(-0.12, 0.12), xd: Math.floor(k/4)*0.75 % 2.25 });
  };
  /** le point (x, z) est-il dans le champ de la caméra ? (sans tenir compte des murs) */
  P._inView = function (x, z) { if (!this._frusOk) return true; _PV.set(x, (this.focus.y || 0) + 1, z); return this._frus.containsPoint(_PV); };
  /** réapparition devant le joueur (dans le sens où il roule), assez loin pour ne pas surgir sous ses yeux */
  /** lieu célèbre le plus proche du joueur (liste LANDMARKS de main.js), à moins de 320 m */
  P._nearPlace = function (x, z) { let best = null, bd = 320*320; for (const L of this.places || []) { const d = (L.x - x)**2 + (L.z - z)**2; if (d < bd) { bd = d; best = L; } } return best; };
  /** promeneur sur l'esplanade d'un monument : il marche d'un point à l'autre (hors goudron, hors bâtiments et eau), s'arrête, regarde */
  P._pedPlaza = function (pd, L) {
    const pl = this.focus, amin = this._spawnMin || 0;
    for (let tr = 0; tr < 16; tr++) { const a = Math.random()*6.283, r = 16 + Math.random()*55, x = L.x + Math.cos(a)*r, z = L.z + Math.sin(a)*r;
      if (this.world.solidM(x, z) || this.onAsphalt(x, z) || this.world.ground(x, z, null) === null) continue;
      if (pl && amin > 0) { const d = Math.hypot(x - pl.x, z - pl.z); if (d < 22 || (d < amin && this._inView(x, z))) continue; }
      Object.assign(pd, { mode: 'plaza', place: L, bx: x, bz: z, tgt: null, pause: Math.random()*3, ox: 0, oz: 0, tox: 0, toz: 0, head: Math.random()*6.283 }); return true; }
    return false;
  };
  P._pedRespawn = function (pd, role) {
    const pl = this.focus, PR = this.pedR || 160, mv = pl.speed > 3, cx = mv ? pl.x + Math.cos(pl.yaw)*PR*0.45 : pl.x, cz = mv ? pl.z + Math.sin(pl.yaw)*PR*0.45 : pl.z;
    this._spawnMin = Math.max(60, PR*0.45); this._spawnMax = PR; pd.ox = pd.oz = pd.tox = pd.toz = 0; pd.avT = 0; pd.run = 0;
    const r = role || pd.role;
    if (r === 'cross') this._pedCross(pd, cx, cz, PR);
    else if (r === 'vend') this._pedVendor(pd, cx, cz, 0, PR);
    else if (r === 'mvend') { this._spotHot = 3.2; this._pedVendor(pd, cx, cz, 0, PR); this._spotHot = 0; }
    else if (r === 'chat' && pd.grp) this._pedGroup(pd.grp, cx, cz, 0, PR);
    else this._pedWalk(pd, cx, cz, 0, PR);
    this._spawnMin = 0; this._spawnMax = 0;
  };
  /** nombre de marcheurs ajusté à la fluidité : moins si l'appareil peine (< 28 images/s), plus s'il est à l'aise (> 40) */
  P._pedLimitStep = function (dt) {
    if (!(dt > 0)) return; this._pedFps += (1/dt - this._pedFps)*Math.min(1, dt*2); this._pedAdj -= dt; const n = this.peds.length, pl = this.focus;
    if (this._pedAdj <= 0) { this._pedAdj = 1.5; const lo = Math.round(n*0.25);
      if (this._pedFps < 28 && this._pedFpsCap > lo) this._pedFpsCap = Math.max(lo, this._pedFpsCap - Math.ceil(n*0.06));
      else if (this._pedFps > 40 && this._pedFpsCap < n) this._pedFpsCap = Math.min(n, this._pedFpsCap + Math.ceil(n*0.04));
      // monde voulu selon le quartier (marché = jusqu'à 1,8 fois plus), plafonné par ce que l'appareil supporte
      this.pedLimit = Math.min(this._pedFpsCap, Math.round((this.pedBase || n)*this._busyMul(pl.x, pl.z, pl.speed > 3 ? pl.yaw : undefined)*(this.crowdK === undefined ? 1 : this.crowdK))); }
    // marchandes du marché : plus on est au cœur d'un marché, plus il y en a ; endormies hors de vue quand on s'en va
    { const h = Math.max(this._hot(pl.x, pl.z), this._hot(pl.x + Math.cos(pl.yaw)*70, pl.z + Math.sin(pl.yaw)*70)), want = Math.round((this.mvN || 0)*Math.min(1, Math.max(0, (h - 1.4)/1.4))*Math.min(1, this._pedFpsCap/n*1.4)*(this.crowdK === undefined ? 1 : this.crowdK));
      let on = 0; for (const pd of this.peds) if (pd.role === 'mvend' && pd.mode !== 'off') on++;
      if (on < want) { let k = 2; for (const pd of this.peds) { if (k <= 0) break; if (pd.role === 'mvend' && pd.mode === 'off') { this._pedRespawn(pd); k--; } } }
      else if (on > want) { for (const pd of this.peds) if (pd.role === 'mvend' && pd.mode === 'vend' && ((pd.x - pl.x)**2 + (pd.z - pl.z)**2 > (this.pedR*0.7)**2 || !this._inView(pd.x, pd.z))) { pd.mode = 'off'; pd.stall = null; break; } } }
    // lieux calmes (Monument de la Paix, Tour BCEAO…) : pas vides pour autant, une poignée de promeneurs (QUIET_N) quand on est à côté
    if (!((this._quietT -= dt) > 0)) { this._quietT = 0.5; const L = this._nearQuietPlace(pl.x, pl.z, 260);
      if (L) { let inZ = 0; for (const pd of this.peds) if (pd.mode === 'walk' && (pd.x - L.x)**2 + (pd.z - L.z)**2 < QUIET*QUIET) inZ++;
        if (inZ < Math.round(QUIET_N*(this.crowdK === undefined ? 1 : this.crowdK))) { const pd = this.peds.find(p => p.role === 'walk' && (p.mode === 'off' || (p.mode === 'walk' && (p.x - pl.x)**2 + (p.z - pl.z)**2 > (this.pedR*0.8)**2)));
          if (pd) { const was = pd.mode; this._quietOk = true; this._spawnMin = 9999; this._spawnMax = 1e9; this._pedWalk(pd, L.x, L.z, 0, QUIET); this._quietOk = false; this._spawnMin = this._spawnMax = 0; if (pd.mode === 'off' && was === 'walk') this._pedRespawn(pd); } } } }
    let act = 0; for (const pd of this.peds) if (pd.mode !== 'off') act++;
    let k = 3;   // quelques changements par image seulement
    if (act > this.pedLimit) { for (const pd of this.peds) { if (k <= 0 || act <= this.pedLimit) break; if (pd.role === 'walk' && pd.mode === 'walk' && ((pd.x - pl.x)**2 + (pd.z - pl.z)**2 > (this.pedR*0.6)**2 || (this.crowdK < 1 && (pd.x - pl.x)**2 + (pd.z - pl.z)**2 > 900 && !this._inView(pd.x, pd.z)))) { pd.mode = 'off'; act--; k--; } } }
    else if (act < this.pedLimit && !((this._wakeCool -= dt) > 0)) { for (const pd of this.peds) { if (k <= 0 || act >= this.pedLimit) break; if (pd.role === 'walk' && pd.mode === 'off') { this._pedRespawn(pd); if (pd.mode !== 'off') act++; else { this._wakeCool = 0.25; break; } k--; } } }   // quartier plein : on attend un peu
  };
  /** coup de poing du joueur à pied : le piéton est projeté (pantin), se relève et fusille du regard ; ses voisins s'écartent en courant */
  P._punchPed = function (pd, dx, dz) {
    const L = Math.hypot(dx, dz) || 1, vx = dx/L*5.5, vz = dz/L*5.5; pd.prev = pd.mode === 'vend' || pd.mode === 'chat' ? pd.mode : (pd.mode === 'wait' || pd.mode === 'cross' ? 'walk' : pd.mode);
    pd.rag = ragStart(pd, vx, vz, 5.5, Math.random() < 0.5 ? 1.1 : -1.1); Object.assign(pd, { mode: 'hit', hitT: 0, fall: 0, fy: 0, moving: false });
    for (const o of this.peds) { if (o === pd || o.mode === 'off' || o.mode === 'hit' || o.mode === 'hero') continue; const ex = o.x - pd.x, ez = o.z - pd.z, d = Math.hypot(ex, ez); if (d > 9) continue; o.tox = ex/(d || 1)*3.5; o.toz = ez/(d || 1)*3.5; o.avT = 2.2; o.run = 2.4; o.lookT = 2; o.look = Math.atan2(-ez, -ex); }
  };
  P._pedHit = function (pd, pl) {   // renversé : projeté dans le sens de la voiture, tombe, reste à terre, puis se relève
    const sp = pl.speed; pd.prev = pd.mode; const ex = pd.x - pl.x, ez = pd.z - pl.z, lt = -ex*Math.sin(pl.yaw) + ez*Math.cos(pl.yaw);
    pd.rag = ragStart(pd, pl.vx, pl.vz, sp, (lt >= 0 ? 1 : -1)*1.3);   // pantin : projeté dans le sens de la voiture et un peu sur le côté
    Object.assign(pd, { mode: 'hit', hitT: 0, fall: 0, fy: 0, moving: false });
    pl.vx *= 0.94; pl.vz *= 0.94; if (this.onPedHit) this.onPedHit(sp);
  };

  /** position de base (sans esquive) selon l'activité ; met aussi le cap, la marche, etc. */
  P._pedBase = function (pd, dt) {
    if (pd.mode === 'walk') { const E = pd.edge, s0 = pd.s, off0 = pd.off;
      if (pd.pause > 0) { pd.pause -= dt; if (pd.pause <= 0) pd.dirn = -pd.dirn; }
      else { let s = pd.s + pd.dirn*pd.speed*dt; if (s > pd.hi || s < pd.lo) { s = Math.min(Math.max(s, pd.lo), pd.hi); if (Math.random() < 0.6) pd.pause = rnd(0.8, 3.5); else pd.dirn = -pd.dirn; } pd.s = s; }
      const q = E.at(pd.s); if (this.rmask) { if (pd.cside === undefined) pd.cside = this._pedSide(E, pd.s); if (pd.cside) { const o = this._curbOff(q, pd.cside); if (o !== null) pd.off += (o - pd.off)*Math.min(1, dt*3); } }
      const nbx = q.x + Math.sin(q.ang)*pd.off, nbz = q.z - Math.cos(q.ang)*pd.off;
      if (this.rmask && pd.bx !== undefined && this.onAsphalt(nbx, nbz)) {                       // jamais sur la chaussée hors des passages piétons
        if (!this.onAsphalt(pd.bx, pd.bz)) { pd.s = s0; pd.off = off0; if (pd.dirn > 0) pd.hi = Math.max(pd.lo + 0.5, s0); else pd.lo = Math.min(pd.hi - 0.5, s0); pd.dirn = -pd.dirn; pd.pause = rnd(0.4, 1.5); pd.road = 0; return false; }   // bord du trottoir : demi-tour
        pd.road = (pd.road || 0) + dt; } else pd.road = 0;                                       // déjà sur le goudron : recyclé dès que possible (voir _stepPeds)
      pd.bx = nbx; pd.bz = nbz; pd.head = pd.dirn > 0 ? q.ang : q.ang + Math.PI; return pd.pause <= 0; }
    if (pd.mode === 'wait' || pd.mode === 'cross') { const xw = pd.xw, ex = this._xwExt(xw);
      if (pd.mode === 'wait') { pd.wait -= dt; pd.head = Math.atan2(-xw.Rn[1]*pd.side, -xw.Rn[0]*pd.side); const l0 = pd.side*(ex[pd.side] + (pd.xd || 0)), xo = pd.xo || 0; pd.bx = xw.x + xw.Rn[0]*l0 + xw.T[0]*xo; pd.bz = xw.z + xw.Rn[1]*l0 + xw.T[1]*xo;
        if (pd.wait <= 0 && (xw.node === null ? this.zebraClear(xw) : this.sigState(xw.node, xw.phase) === 'R' && this.sigState(xw.node, xw.phase, 7.5) === 'R') && (this.t >= (xw.closed || 0) || (xw.act > 0 && this.t - xw.t0 < PASSAGE_VAGUE))) { pd.mode = 'cross'; pd.prog = 0; pd.run = 0; if (!(xw.act > 0) || this.t - xw.t0 > 40) { xw.t0 = this.t; xw.act = 0; } xw.act++; } return false; }   // passage (avec ou sans feu) : une « vague » de piétons traverse ensemble, puis le passage reste fermé aux piétons PASSAGE_PAUSE s (les voitures, y compris celles qui tournent, repartent)
      const xd = pd.xd || 0, l0 = pd.side*(ex[pd.side] + xd), l1 = -pd.side*(ex[-pd.side] + xd), len = Math.abs(l1 - l0); pd.prog += pd.speed*(pd.run > 0 ? 2.3 : 1)*dt; const k = Math.min(pd.prog/len, 1), lat = l0 + (l1 - l0)*k;
      const xo = pd.xo || 0; pd.bx = xw.x + xw.Rn[0]*lat + xw.T[0]*xo; pd.bz = xw.z + xw.Rn[1]*lat + xw.T[1]*xo; pd.head = Math.atan2(-xw.Rn[1]*pd.side, -xw.Rn[0]*pd.side); if (k >= 1) { pd.mode = 'wait'; pd.side = -pd.side; pd.wait = rnd(6, 22); if (xw.act > 0 && --xw.act <= 0) xw.closed = this.t + rnd(PASSAGE_PAUSE[0], PASSAGE_PAUSE[1]); } return true; }
    if (pd.mode === 'chat') { const G = pd.grp; if (G) pd.head = Math.atan2(G.cz - pd.bz, G.cx - pd.bx); return false; }
    if (pd.mode === 'plaza') {                                                       // promeneur : va vers un point, s'arrête, repart
      if (pd.pause > 0) { pd.pause -= dt; return false; }
      if (!pd.tgt) { for (let tr = 0; tr < 8; tr++) { const a = Math.random()*6.283, r = 3 + Math.random()*14, x = pd.bx + Math.cos(a)*r, z = pd.bz + Math.sin(a)*r;
          if (Math.hypot(x - pd.place.x, z - pd.place.z) > 80 || this.world.solidM(x, z) || this.onAsphalt(x, z)) continue; pd.tgt = [x, z]; break; } if (!pd.tgt) { pd.pause = 1; return false; } }
      const dx = pd.tgt[0] - pd.bx, dz = pd.tgt[1] - pd.bz, d = Math.hypot(dx, dz); if (d < 0.3) { pd.tgt = null; pd.pause = 1 + Math.random()*5; pd.lookT = 1.5; pd.look = Math.atan2(pd.place.z - pd.bz, pd.place.x - pd.bx); return false; }   // regarde le monument
      const st = Math.min(d, pd.speed*0.85*dt), nx = pd.bx + dx/d*st, nz = pd.bz + dz/d*st; if (this.world.solidM(nx, nz) || this.onAsphalt(nx, nz)) { pd.tgt = null; return false; }
      pd.bx = nx; pd.bz = nz; pd.head = Math.atan2(dz, dx); return true; }
    return false;   // vend : position fixe
  };

  P._stepPeds = function (dt) {
    const pl = this.focus, R2 = (this.renderR + 60)**2; this._pedT = (this._pedT || 0) + dt; const t = this._pedT;
    const pc = Math.cos(pl.yaw || 0), ps = Math.sin(pl.yaw || 0), half = (pl.wid || 1.9)*0.5, fast = pl.speed > 1.5, horn = pl.hornT > 0 && !this._hornWas; this._hornWas = pl.hornT > 0;
    const PR = this.pedR || 160, farR2 = (PR + 25)**2; let budget = 6, nearN = 0, actN = 0;
    if (this.cam) { this.cam.updateMatrixWorld(); _PM.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse); this._frus.setFromProjectionMatrix(_PM); this._frusOk = true; }
    this._pedLimitStep(dt);
    for (const G of this.pedGroups) { G.t += dt; if (G.t > G.next) { G.t = 0; G.next = rnd(2, 6); G.sp = (Math.random()*G.members.length) | 0; } }
    // grille pour que deux marcheurs qui se croisent s'écartent chacun sur leur droite
    const grid = new Map(); for (const pd of this.peds) if (pd.mode === 'walk') { const k = Math.floor(pd.x/3)*65536 + Math.floor(pd.z/3); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(pd); }
    for (const pd of this.peds) { if (pd.mode === 'off' || pd.mode === 'hero') continue;
      if (pd.mode === 'hit' && pd.rag) { pd.hitT += dt; const R = pd.rag;
        if (R.up === undefined && (pd.hitT < 2.4 || (R.sleep < 0.5 && pd.hitT < 5))) ragStep(R, dt, this.world);    // chute libre, roulé-boulé, glissade
        else { if (R.up === undefined) { const P = R.p, yaw = Math.atan2(P[8] - P[2], P[6] - P[0]), gy = this.world.ground(P[0], P[2], P[1]) ?? P[1] - 0.9;
            R.up = 0; R.from = Float32Array.from(P); R.yaw = yaw; R.stand = ragStand(new Float32Array(P.length), P[0], gy, P[2], yaw, R.s, R.fem); }
          R.up = Math.min(1, R.up + dt/1.4); const k = R.up*R.up*(3 - 2*R.up); for (let i = 0; i < R.p.length; i++) R.p[i] = R.from[i]*(1 - k) + R.stand[i]*k;   // se relève
          if (R.up >= 1) { pd.x = R.p[0]; pd.z = R.p[2]; pd.head = R.yaw; pd.rag = null; pd.mode = pd.prev || 'walk'; if (pd.mode === 'walk' && !pd.edge) { this._pedWalk(pd, pl.x, pl.z, this.renderR*0.5, this.renderR + 80); continue; }
            this._pedBase(pd, 0); pd.ox = pd.x - pd.bx; pd.oz = pd.z - pd.bz; pd.tox = pd.toz = 0; pd.avT = 0; pd.lookT = 2; pd.look = Math.atan2(pl.z - pd.z, pl.x - pd.x); pd.gestT = 1.6; } }
        if (pd.rag) { pd.x = pd.rag.p[0]; pd.z = pd.rag.p[2]; } pd.moving = false; continue; }
      if (pd.mode === 'hit') { pd.hitT += dt;
        if (pd.hitT < 3.3) { pd.x += pd.vx*dt; pd.z += pd.vz*dt; const fr = Math.exp(-dt*(pd.fy > 0.02 ? 0.5 : 3.5)); pd.vx *= fr; pd.vz *= fr; pd.fy += pd.vy*dt; pd.vy -= 11*dt; if (pd.fy <= 0) { pd.fy = 0; pd.vy = pd.vy < -3 ? -pd.vy*0.2 : 0; } pd.fall = Math.min(1.5, pd.fall + dt*3.4); }
        else if (pd.hitT < 4.5) { pd.fy = 0; pd.fall = Math.max(0, 1.5*(4.5 - pd.hitT)/1.2); }   // se relève
        else { pd.fall = 0; pd.fy = 0; pd.mode = pd.prev || 'walk'; if (pd.mode === 'walk' && !pd.edge) { this._pedWalk(pd, pl.x, pl.z, this.renderR*0.5, this.renderR + 80); continue; }
          this._pedBase(pd, 0); pd.ox = pd.x - pd.bx; pd.oz = pd.z - pd.bz; pd.tox = pd.toz = 0; pd.avT = 0; pd.lookT = 2; pd.look = Math.atan2(pl.z - pd.z, pl.x - pd.x); pd.gestT = 1.6; }   // retourne à son chemin en marchant, en fusillant la voiture du regard
        pd.moving = false; continue; }
      // placés avant que le masque de la chaussée soit chargé : on les replace hors du goudron dès qu'il arrive
      if (!pd.ok && this.rmask && (pd.mode === 'vend' || (pd.mode === 'chat' && pd.grp && pd.grp.members[0] === pd))) { if (pd.mode === 'vend') this._pedVendor(pd, pl.x, pl.z, 15, 450); else this._pedGroup(pd.grp, pl.x, pl.z, 15, 450); }
      let moving = this._pedBase(pd, dt);
      // --- la voiture du joueur arrive : on s'écarte de sa trajectoire (en courant si elle va vite ou klaxonne) ---
      const ex = pd.x - pl.x, ez = pd.z - pl.z, d2 = ex*ex + ez*ez;
      if (horn && d2 < 22*22) { pd.lookT = 1.4; pd.look = Math.atan2(-ez, -ex); if (pd.mode !== 'cross' && Math.random() < 0.35) pd.gestT = 1.2; }
      if (fast && d2 < 900) { const fw = ex*pc + ez*ps, lt = -ex*ps + ez*pc, reach = (pl.len || 4)*0.5 + 2 + pl.speed*1.1;
        if (fw > -(pl.len || 4)*0.5 && fw < reach && Math.abs(lt) < half + 1.3) { let sd = lt >= 0 ? 1 : -1; const need = half + 1.5 - Math.abs(lt);
          let tx = pd.ox - ps*sd*need, tz = pd.oz + pc*sd*need; if (this.world.solidM(pd.bx + tx, pd.bz + tz)) { sd = -sd; const n2 = half + 1.5 + Math.abs(lt); tx = pd.ox - ps*sd*n2; tz = pd.oz + pc*sd*n2; }
          const m = Math.hypot(tx, tz); if (m > 4) { tx *= 4/m; tz *= 4/m; } pd.tox = tx; pd.toz = tz; pd.avT = 1.6;
          if (pl.speed > 9 || pl.hornT > 0) { if (pd.run <= 0 && pd.fy === 0) pd.jump = 0.25; pd.run = 1.2; } if (pd.mode === 'cross') pd.run = 1.5;
          if (pd.lookT <= 0) { pd.lookT = 0.8; pd.look = Math.atan2(-ez, -ex); } } }
      if (pd.mode === 'walk' && pd.avT <= 0) { const k = Math.floor(pd.x/3)*65536 + Math.floor(pd.z/3), hc = Math.cos(pd.head), hs = Math.sin(pd.head);
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const a = grid.get(k + di*65536 + dj); if (a) for (const o of a) { if (o === pd) continue; const dx = o.x - pd.x, dz = o.z - pd.z; if (dx*dx + dz*dz < 1.4 && dx*hc + dz*hs > 0 && Math.cos(o.head - pd.head) < 0) { pd.tox = hs*0.45; pd.toz = -hc*0.45; pd.avT = 1.0; } } } }
      if (pd.mode === 'walk' && pd.avT <= 0 && this._motoGrid) { const m = this._motoNear(pd.bx, pd.bz, 1.9); if (m) { const pr = (pd.bx - m.x)*m.ax + (pd.bz - m.z)*m.az, need = 1.2 - pr; if (need > 0) { pd.tox = m.ax*need; pd.toz = m.az*need; pd.avT = 0.5; } } }   // contourne les motos garées par l'arrière
      // l'écart vers sa cible (esquive), puis retour progressif sur son chemin
      if (pd.avT > 0) pd.avT -= dt; else { pd.tox = 0; pd.toz = 0; }
      const dx = pd.tox - pd.ox, dz = pd.toz - pd.oz, dd = Math.hypot(dx, dz), vmax = (pd.run > 0 ? 4.5 : 1.4)*(pd.kind === 'child' ? 1.1 : 1);
      if (dd > 0.02) { const st = Math.min(dd, vmax*dt), nx = pd.ox + dx/dd*st, nz = pd.oz + dz/dd*st; if (!(this.world.solidM(pd.bx + nx, pd.bz + nz) || (pd.mode === 'walk' && this.rmask && this.onAsphalt(pd.bx + nx, pd.bz + nz) && !this.onAsphalt(pd.x, pd.z))) || pd.avT <= 0) { pd.ox = nx; pd.oz = nz; if (dd > 0.25) { moving = true; if (pd.avT <= 0 && dd > 0.6) pd.head = Math.atan2(dz, dx); } } }
      pd.x = pd.bx + pd.ox; pd.z = pd.bz + pd.oz;
      if (pd.run > 0) pd.run -= dt; if (pd.lookT > 0) pd.lookT -= dt; if (pd.gestT > 0) pd.gestT -= dt;
      if (pd.jump > 0) { pd.jump -= dt; pd.fy = Math.max(0, Math.sin((0.25 - pd.jump)/0.25*Math.PI)*0.25); } else pd.fy = 0;
      pd.moving = moving; if (moving) pd.ph += pd.speed*dt*(pd.run > 0 ? 7.5 : 4.4);
      // --- renversé par la voiture du joueur ---
      if (pl.vx !== undefined && pl.speed > 1.0 && d2 < 16) { const fw = ex*pc + ez*ps, lt = -ex*ps + ez*pc; if (Math.abs(fw) < (pl.len || 4)*0.5 + 0.2 && Math.abs(lt) < half + 0.25 && Math.abs(pd.y - pl.y) < 2.2) { this._pedHit(pd, pl); continue; } }
      // --- laissé derrière (hors du rayon) : recyclé devant le joueur, quelques-uns par image ---
      if (d2 > farR2 && budget > 0 && (pd.mode !== 'chat' || !pd.grp || pd.grp.members[0] === pd)) { budget--; this._pedRespawn(pd); continue; }
      // bout de rue surchargé (plus de 1,5 fois son plafond) : un promeneur en trop part ailleurs, hors de la vue du joueur
      if (pd.mode === 'walk' && budget > 0 && this.pedGrid && (d2 > 3600 || (d2 > 400 && !this._inView(pd.x, pd.z)))) { const a = this.pedGrid.get(Math.floor(pd.x/16)*65536 + Math.floor(pd.z/16));
        if (a && a.length > 1.5*(this._quiet(pd.x, pd.z) ? 1.5 : PED_CELL*this._hot(pd.x, pd.z))) { budget--; const i = a.indexOf(pd); if (i >= 0) a.splice(i, 1); this._pedRespawn(pd, pd.role === 'walk' ? 'walk' : undefined); continue; } }
      if (pd.mode === 'plaza' && budget > 0 && this._quiet(pd.x, pd.z) && (d2 > 900 && !this._inView(pd.x, pd.z) || d2 > 3600)) { budget--; this._pedRespawn(pd, 'walk'); continue; }
      if (pd.mode === 'walk' && ((pd.medT = (pd.medT ?? Math.random()) - dt) <= 0)) { pd.medT = 1; pd.med = this._median(pd.x, pd.z) ? (pd.med || 0) + 1 : 0; }   // sur un terre-plein central ?
      if (pd.mode === 'walk' && pd.med > 0 && budget > 0 && (d2 > 400 && !this._inView(pd.x, pd.z) || pd.med > 5)) { budget--; pd.med = 0; this._pedRespawn(pd, 'walk'); continue; }
      if (pd.mode === 'walk' && pd.road > 0.5 && budget > 0 && (d2 > 400 && !this._inView(pd.x, pd.z) || pd.road > 4)) { budget--; this._pedRespawn(pd, 'walk'); continue; }
      if (pd.mode === 'wait' && this.rmask && this._xwExt(pd.xw).bad) { this._pedRespawn(pd, 'walk'); continue; }
    }
    // rééquilibrage : trop peu de monde à moins de 60 m (arrivée dans un quartier, arrêt) -> on rapproche des marcheurs lointains, hors du champ de la caméra
    for (const pd of this.peds) { if (pd.mode === 'off') continue; actN++; if ((pd.x - pl.x)**2 + (pd.z - pl.z)**2 < 3600) nearN++; }
    if (nearN < actN*0.16 && !this._quiet(pl.x, pl.z)) {   // près d'un monument calme, peu de monde autour, c'est voulu
      let k = 2; for (const pd of this.peds) { if (k <= 0) break; if (pd.role !== 'walk' || pd.mode !== 'walk' || (pd.x - pl.x)**2 + (pd.z - pl.z)**2 < (PR*0.75)**2) continue;
      this._spawnMin = 9999; this._spawnMax = 60; this._pedWalk(pd, pl.x, pl.z, 0, 70); this._spawnMin = this._spawnMax = 0; if (pd.mode === 'off') this._pedRespawn(pd); k--; } }
    // grille des piétons (cases de 16 m) pour que les voitures IA ne testent que leurs voisins (traffic_rules.js, pedAhead)
    const PG = this.pedGrid || (this.pedGrid = new Map()); for (const a of PG.values()) a.length = 0;
    for (const pd of this.peds) { if (pd.mode === 'off') continue; const k = Math.floor(pd.x/16)*65536 + Math.floor(pd.z/16); let a = PG.get(k); if (!a) PG.set(k, a = []); a.push(pd); }
  };

  P._renderPeds = function (dt) {
    const pl = this.focus, pm = this.pm; if (!pm) return; const R2 = this.renderR**2, t = this._pedT || 0; let n = 0, nh = 0, nl = 0, nf = 0, nbb = 0, nr = 0, nw = 0, nk = 0, nb = 0, ns = 0; for (const G of pm.goods) G.count = 0; const D = pm.tex.image.data, DL = pm.texLo.image.data;
    const accT = (mesh, i, py, sx, sy, sz, F, ru, rv) => { acc(mesh, i, py, sx, sy, sz, F.a); const g = mesh.geometry, A = g.attributes.aTex, B = g.attributes.aColB; A.setXYZW(i, F.t, ru, rv, 0); B.setXYZ(i, F.b[0], F.b[1], F.b[2]); A.needsUpdate = B.needsUpdate = true; };
    const acc = (mesh, i, py, sx, sy, sz, col) => { _V.set(0, py, 0); _S.set(sx, sy, sz); _L.compose(_V, _QI, _S); _W.multiplyMatrices(_M, _L); mesh.setMatrixAt(i, _W); mesh.setColorAt(i, _C.setRGB(col[0], col[1], col[2])); };
    const world = (mesh, i, x, y, z, ry, sx, sy, sz, col) => { _E.set(0, -ry, 0); _Q2.setFromEuler(_E); _V.set(x, y, z); _S.set(sx, sy, sz); _W.compose(_V, _Q2, _S); mesh.setMatrixAt(i, _W); mesh.setColorAt(i, _C.setRGB(col[0], col[1], col[2])); };
    pm.hc.hide();
    for (const pd of this.peds) { if (pd.mode === 'off' || pd.glb || n >= pm.cap) continue; const dx = pd.x - pl.x, dz = pd.z - pl.z; if (dx*dx + dz*dz > R2) continue;
      const gy = pd.mode === 'hero' ? pd.gy : this.world.ground(pd.x, pd.z, pd.mode === 'cross' || pd.mode === 'hit' ? pl.y : null); if (gy === null) continue;
      pd.y += ((gy + 0.1) - pd.y)*Math.min(1, dt*10) + (Math.abs(gy + 0.1 - pd.y) > 1 ? gy + 0.1 - pd.y : 0);
      // stand de la vendeuse
      if (pd.mode === 'vend' && pd.stall && ns < pm.scap) { const S = pd.stall, sy = this.world.ground(S.x, S.z, pd.y) ?? pd.y - 0.1;
        if (S.ground) world(pm.table, ns, S.x, sy, S.z, S.ry, 1.55, 0.015, 1.15, S.tarp); else world(pm.table, ns, S.x, sy, S.z, S.ry, 1.25, 0.78, 0.62, WOOD); { const G = pm.goods[S.kind], i = G.count++; _E.set(0, -S.gry, 0); _Q2.setFromEuler(_E); _V.set(S.x, sy + (S.ground ? 0.015 : 0.78), S.z); _S.set(1, 1, 1); _W.compose(_V, _Q2, _S); G.setMatrixAt(i, _W); }
        world(pm.pole, ns, S.pole[0], sy, S.pole[1], 0, 0.05, 2.15, 0.05, [0.3, 0.3, 0.32]); world(pm.canopy, ns, S.pole[0], sy + 2.1, S.pole[1], S.ry, 0.85*S.big, 1, 0.85*S.big, S.para); ns++; }
      if (pd.mode === 'hit' && pd.rag) { const near = nh < pm.hiCap, row = near ? nh++ : nl++, Dt = near ? D : DL; writeRagPose(Dt, row, pd.rag); writeColors(Dt, row, pd.parts, pd.hairLen !== undefined ? pd.hairLen : pd.kind === 'woman' ? 1 : 0.15, pd.tunic); n++; continue; }   // pantin
      // niveau de détail : proche (< 25 m) corps fin texturé + ombre ; moyen (< 75 m) corps simplifié ; lointain : silhouette sans os
      const dd = dx*dx + dz*dz, lod = (dd < 625 || pd.mode === 'hero') && nh < pm.hiCap ? 0 : (dd < 5625 && nl < pm.midCap) || nf >= pm.cap ? 1 : 2, Dt = lod === 0 ? D : DL, row = lod === 0 ? nh++ : lod === 1 ? nl++ : 0;
      // --- posture : orientation (ou regard vers la voiture), chute, puis angles des membres selon l'activité (inchangée) ---
      let yaw = pd.head; if (pd.lookT > 0 && pd.mode !== 'hit') { const d = ((pd.look - yaw + Math.PI) % (2*Math.PI) + 2*Math.PI) % (2*Math.PI) - Math.PI; yaw += d*Math.min(1, pd.lookT*2); }
      const robed = !!pd.robe, run = pd.run > 0, A = pd.moving ? (robed ? 0.3 : run ? 0.7 : 0.42) : 0, G = POSE;
      for (let k = 0; k < 2; k++) { const ph = pd.ph + k*Math.PI; G.leg[k] = A*Math.sin(ph); G.knee[k] = pd.moving ? 0.06 + (run ? 1.3 : 0.8)*(A/0.42)*Math.max(0, Math.cos(ph))*0.8 : 0.04; G.fwd[k] = -0.75*G.leg[k]; G.out[k] = 0; G.elbow[k] = run ? 1.2 : 0.22; }
      if (pd.mode === 'chat' && pd.grp && pd.grp.members[pd.grp.sp] === pd) { G.fwd[1] = 0.85 + 0.35*Math.sin(t*6 + pd.ph); G.elbow[1] = 0.7; }
      if (pd.mode === 'vend') { const near = dx*dx + dz*dz < 144 && pl.speed < 4; G.fwd[0] = 0.45; G.elbow[0] = 1.1; if (near) { G.out[1] = 2.0 + 0.45*Math.sin(t*9); G.elbow[1] = 0.4; } else { G.fwd[1] = 0.45; G.elbow[1] = 1.1; } }
      if (pd.mode === 'vend' && pd.sit) { G.leg[0] = G.leg[1] = SIT_LEG; G.knee[0] = G.knee[1] = 1.45; G.fwd[0] = G.fwd[1] = 0.55; G.elbow[0] = G.elbow[1] = 1.2; }
      if (pd.gestT > 0) { G.fwd[1] = 2.3 + 0.25*Math.sin(t*12); G.out[1] = 0.2; G.elbow[1] = 0.35; }
      if (pd.mode === 'hero') {   // le joueur à pied : saut (jambes repliées, bras levés), coup de poing (bras droit tendu, buste en avant), salut (gestT)
        if (pd.fy > 0.05) { G.leg[0] = 0.55; G.leg[1] = -0.25; G.knee[0] = 1.0; G.knee[1] = 0.5; G.out[0] = G.out[1] = 1.3; G.fwd[0] = G.fwd[1] = 0.6; G.elbow[0] = G.elbow[1] = 0.4; }
        if (pd.punchT > 0) { const u = Math.sin((1 - pd.punchT/0.4)*Math.PI); G.fwd[1] = 0.4 + 1.2*u; G.out[1] = 0.05; G.elbow[1] = 1.3 - 1.2*u; G.fwd[0] = 0.5; G.elbow[0] = 1.5; } }
      if (pd.mode === 'hit') { G.out[0] = G.out[1] = 0.9; G.fwd[0] = G.fwd[1] = 0.3; G.leg[0] = 0.25; G.leg[1] = -0.1; G.knee[0] = G.knee[1] = 0.3; }
      if (pd.load && pd.mode !== 'hit') { G.out[0] = 2.9; G.fwd[0] = 0; G.elbow[0] = 0.3; }
      let bob = 0; if (pd.mode === 'hero' && heroAnimOk(pd)) bob = pd.fy; else if (pd.mode === 'hit') bob = pd.fy + Math.sin(pd.fall)*0.15; else if (pd.mode === 'vend' && pd.sit) bob = -SIT_DROP; else { const st = Math.abs(G.knee[0]) < Math.abs(G.knee[1]) ? 0 : 1; bob = pd.fy - 0.92*(1 - Math.cos(G.leg[st])); }
      // repère du corps (Slop New York : +Z devant, +X à gauche) : cap, puis chute en arrière
      _E.set(0, Math.PI/2 - yaw, 0); _Q.setFromEuler(_E); if (pd.mode === 'hit') _Q.multiply(_Q2.setFromAxisAngle(_AX, -pd.fall));
      _V.set(pd.x, pd.y + bob, pd.z); const s = pd.h;
      if (lod === 2) { _S.set(s, s, s); _M.compose(_V, _Q, _S); const F = pm.far, fa = F.geometry.attributes, lowC = pd.robe || pd.bot; F.setMatrixAt(nf, _M); F.setColorAt(nf, _C.setRGB(pd.top[0], pd.top[1], pd.top[2])); fa.aBot.setXYZ(nf, lowC[0], lowC[1], lowC[2]); fa.aSkin.setXYZ(nf, pd.skin[0], pd.skin[1], pd.skin[2]); nf++; n++; continue; }
      if (pd.mode === 'hero' && heroAnimOk(pd)) writePoseQ(Dt, row, _Q, _V, s, pd.kind === 'woman' ? 1 : pd.fem ? 1 : 0, pd); else writePose(Dt, row, _Q, _V, s, pd.kind === 'woman' ? 1 : pd.fem ? 1 : 0, G);
      // couleurs des parties : corps, jambes, chaussures, manches, mains, tête, cheveux (x2)
      writeColors(Dt, row, pd.parts, pd.hairLen !== undefined ? pd.hairLen : pd.kind === 'woman' ? 1 : 0.15, pd.tunic);
      // accessoires (pagne, boubou, mousor, bonnet, bassine), attachés au corps
      _S.set(s, s, s); _M.compose(_V, _Q, _S);
      if (pd.mode === 'hero' && heroAnimOk(pd) && Dt === D) { this._hrow.value = row; pm.hc.set(pd); pm.hc.sim(dt, pl.v ? pl.v.x : 0, pl.v ? pl.v.z : 0); }   // joueur : tissus souples lus dans sa ligne de pose
      else {
        if (pd.fRobe) { if (pd.kind === 'boubou') accT(pm.boubou, nbb++, 0, 1, 1, 0.74, pd.fRobe, 3, 4.6); else accT(pm.robe, nr++, 0, 1, 1, 0.82, pd.fRobe, 3, 2.9); }
        if (pd.fWrap) accT(pm.wrap, nw++, 1.67, 1, 1, 1, pd.fWrap, 3, 1.2);
        if (pd.kufi && pd.fCap) accT(pm.kufi, nk++, 1.71, 1, 1, 1, pd.fCap, 3, 0.5);
      }
      if (pd.load && pd.mode !== 'hit') acc(pm.basin, nb++, 1.84, 1, 1, 1, pd.basinCol);
      n++; }
    pm.far.count = nf; if (nf) { pm.far.instanceMatrix.needsUpdate = true; pm.far.instanceColor.needsUpdate = true; pm.far.geometry.attributes.aBot.needsUpdate = true; pm.far.geometry.attributes.aSkin.needsUpdate = true; }
    pm.body.count = nh; pm.bodyLo.count = nl; if (nh) pm.tex.needsUpdate = true; if (nl) pm.texLo.needsUpdate = true;
    const fin = (m, c) => { m.count = c; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; };
    fin(pm.robe, nr); fin(pm.boubou, nbb); fin(pm.wrap, nw); fin(pm.kufi, nk); fin(pm.basin, nb); for (const k of ['table', 'pole', 'canopy']) fin(pm[k], ns); for (const G of pm.goods) G.instanceMatrix.needsUpdate = true; this._renderMotos(); this.pedShown = n;
  };
}
