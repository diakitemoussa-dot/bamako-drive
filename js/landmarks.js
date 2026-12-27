// Monuments texturés (hôtels, cathédrale, mosquée, Monument de la Paix…) : géométrie + textures cuites dans Blender
// (tools/export_g_landmarks.py → data/landmarks.glb). Chargés une fois, puis ajoutés à chaque (re)création de la scène.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shared } from './world.js';

let cache = null;
/** les fenêtres des monuments sont dans la texture cuite (gris-bleu, peu saturé) : la nuit, on repère ces pixels et on en allume une partie au hasard */
function windowsAtNight(sh) {
  sh.uniforms.uNight = shared.uNight;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; uniform float uNight; float lmh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
    .replace('#include <map_fragment>', `#include <map_fragment>
      float lmWin = 0.0;
      #ifdef USE_MAP
      { vec3 sc = pow(max(sampledDiffuseColor.rgb, vec3(0.0)), vec3(1.0 / 2.2)); float mx = max(sc.r, max(sc.g, sc.b)), mn = min(sc.r, min(sc.g, sc.b));
        lmWin = step(sc.r + 0.02, sc.b) * step(mx, 0.72) * step(0.25, mx) * step(mx - mn, 0.3);
      #ifdef LM_ARCH
        lmWin = step(sc.b + 0.04, sc.r) * step(0.4, mx) * step(mx, 0.66) * step(0.2, mx - mn);
      #endif
      }
      #endif`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
      #ifdef LM_UV
      vec2 cl = floor(vMapUv * 86.0); float gain = 0.75; float thr = 0.62;
      #else
      vec2 cl = vec2(floor((vWP.x + vWP.z) * 0.9), floor(vWP.y * 0.33)); float gain = 1.6; float thr = 0.45;
      #endif
       float on = step(thr, lmh(cl)); totalEmissiveRadiance += vec3(1.0, 0.78, 0.46) * lmWin * on * (0.7 + 0.8 * lmh(cl + 7.3)) * uNight * gain; }`);
}
function load() {
  if (!cache) cache = new GLTFLoader().loadAsync('data/landmarks.glb').then(g => {
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      if (/Independance/.test(o.name)) {   // modèle détaillé : on garde le matériau standard du GLB (couleur + carte de relief + rugosité), sans métal (pas d'environnement dans le jeu)
        const sm = o.material; for (const t of [sm.map, sm.normalMap, sm.roughnessMap]) if (t) t.anisotropy = 8;
        sm.metalness = 0; sm.metalnessMap = null; sm.envMapIntensity = 0; o.material = sm; return;
      }
      const map = o.material && o.material.map;
      if (map) { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; }
      const m = new THREE.MeshLambertMaterial({ map: map || null, color: map ? 0xffffff : 0xcccccc, side: THREE.DoubleSide });
      const uvc = /Radisson/.test(o.name); const arc = /Memorial/.test(o.name); if (uvc) m.defines = { LM_UV: '' }; if (arc) m.defines = { LM_ARCH: '' }; if (map) m.onBeforeCompile = windowsAtNight; m.customProgramCacheKey = () => (map ? 'lmwin' : 'lmplain') + (uvc ? 'uv' : '') + (arc ? 'arc' : '');
      o.material = m;
    });
    return g.scene;
  }).then(root => !root ? root : new GLTFLoader().loadAsync('data/panneaux.glb').then(p => {   // maj 2712b : panneaux de direction (tools/export_h_panneaux.py), image gardée telle quelle, sans lumières de nuit
    p.scene.traverse(o => { if (!o.isMesh) return; const sm = o.material, map = sm && sm.map;
      if (map) { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; }
      o.material = new THREE.MeshLambertMaterial({ map: map || null, color: map ? 0xffffff : 0xcccccc, side: sm ? sm.side : THREE.FrontSide }); });
    p.scene.name = 'panneaux'; root.add(p.scene); return root;
  }).catch(e => { console.warn('panneaux.glb indisponible', e); return root; })).catch(e => { console.warn('landmarks.glb indisponible', e); return null; });
  return cache;
}
/** monuments dont les dalles n'ont pas (ou presque pas) de collision sous le modèle (audit : 5 à 70 % des cases couvertes) : on trace leur emprise depuis le maillage */
const SANS_COLLISION = /^(Assemblee_Nationale|CHU_Gabriel_Toure|Gare_Bamako|Memorial_Keita|Musee_National|LM_Stade_Modibo_Keita)/;
/** centres [x, z, x, z…] des cases de 2 m (grille de world.solid) touchées par les triangles de ces monuments au-dessus de 3 m ; les murs verticaux sont échantillonnés le long de leurs arêtes */
function solidPoints(root) {
  root.updateMatrixWorld(true); const seen = new Set(), out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  root.traverse(o => { if (!o.isMesh || !SANS_COLLISION.test(o.name)) return;
    const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count;
    // relief (maj 2512b) : « au-dessus de 3 m » se compte depuis le bas du monument (posé sur sa plateforme), plus depuis y = 0
    let y0 = Infinity; for (let k = 0; k < P.count; k++) { a.fromBufferAttribute(P, k).applyMatrix4(o.matrixWorld); if (a.y < y0) y0 = a.y; }
    for (let k = 0; k < n; k += 3) {
      a.fromBufferAttribute(P, I ? I.getX(k) : k).applyMatrix4(o.matrixWorld); b.fromBufferAttribute(P, I ? I.getX(k + 1) : k + 1).applyMatrix4(o.matrixWorld); c.fromBufferAttribute(P, I ? I.getX(k + 2) : k + 2).applyMatrix4(o.matrixWorld);
      if (Math.max(a.y, b.y, c.y) < y0 + 3) continue;
      const len = Math.max(Math.hypot(b.x - a.x, b.z - a.z), Math.hypot(c.x - a.x, c.z - a.z), Math.hypot(c.x - b.x, c.z - b.z)), st = Math.min(60, Math.max(1, Math.ceil(len)));
      for (let u = 0; u <= st; u++) for (let v = 0; v <= st - u; v++) { const x = a.x + (b.x - a.x)*u/st + (c.x - a.x)*v/st, z = a.z + (b.z - a.z)*u/st + (c.z - a.z)*v/st, ix = Math.floor(x/2), iz = Math.floor(z/2), key = ix*100003 + iz; if (seen.has(key)) continue; seen.add(key); out.push(ix*2 + 1, iz*2 + 1); }
    } });
  return out;
}
/** ajoute les monuments à la scène (ombres selon le profil de qualité) */
export async function addLandmarks(scene, prof) {
  const root = await load(); if (!root) return null;
  const inst = root.clone(true); inst.name = 'landmarks';
  inst.userData.solidPts = new Float32Array(solidPoints(inst));   // lu par world.js (cases pleines ajoutées aux dalles)
  inst.traverse(o => { if (o.isMesh) { o.castShadow = !!prof.shadows; o.receiveShadow = !!prof.shadows; } });
  scene.add(inst); return inst;
}
