// Style « FLAT DESIGN » : aplats de couleur, sans reflets ni dégradés, ombrage minimal. Réversible.
//   ?style=classic (DÉFAUT : cartoon = dessin animé + reflets + ombres) | ?style=flat (activé à la demande) ; le choix est gardé (localStorage) et un réglage « Style » est ajouté au menu.
// 3D : pas de post-traitement « toon », pas de tonemapping ACES, pas d'ombres portées, pas de reflets de voitures (plus léger), matériaux sans brillance,
//      éclairage ambiant dominant + soleil doux, ciel en bandes plates avec disque de soleil.
// UI : css/flat.css (activé par la classe body.flat).
import * as THREE from 'three';

const _q = new URLSearchParams(location.search).get('style');
let _saved = null; try { _saved = localStorage.getItem('bd_style'); } catch (e) {}
if (_q === 'flat' || _q === 'classic') { try { localStorage.setItem('bd_style', _q); } catch (e) {} }
export const FLAT = (_q || _saved || 'classic') !== 'classic';

if (FLAT) {
  document.documentElement.classList.add('flat');
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/flat.css'; document.head.appendChild(l);
  addEventListener('DOMContentLoaded', () => document.body.classList.add('flat'));
  if (document.body) document.body.classList.add('flat');
}
addEventListener('DOMContentLoaded', () => {   // réglage « Style » dans le menu (recharge la page, comme la qualité)
  const q = document.getElementById('qualList'); if (!q || !q.parentElement || !q.parentElement.parentElement) return;
  const row = document.createElement('div'); row.className = 'row'; row.innerHTML = '<label>Style</label><div id="styleList" class="chips"><button data-s="flat">Flat</button><button data-s="classic">Classique</button></div>';
  q.parentElement.after(row);
  row.querySelectorAll('button').forEach(b => { if ((b.dataset.s === 'flat') === FLAT) b.classList.add('on'); b.onclick = () => { if ((b.dataset.s === 'flat') === FLAT) return; try { localStorage.setItem('bd_style', b.dataset.s); } catch (e) {} const u = new URL(location.href); u.searchParams.set('style', b.dataset.s); location.replace(u.toString()); }; });
});

/** à appeler juste après la création du renderer */
export function flatRenderer(renderer) {
  if (!FLAT) return;
  renderer.toneMapping = THREE.NoToneMapping;      // couleurs franches, pas de courbe de cinéma
  renderer.shadowMap.enabled = false;              // pas d'ombres portées : moins de passes de rendu
}

// ---- ciel : bandes plates + disque de soleil (remplace le ciel physique et son dégradé)
const SKY_FRAG = `varying vec3 vD; uniform vec3 uHor, uMid, uTop, uSunDir, uSunCol, uCloudCol; uniform float uSun, uCloud;
  void main() {
    vec3 d = normalize(vD); float e = max(d.y, 0.0);
    vec3 c = mix(uHor, uMid, step(0.07, e)); c = mix(c, uTop, step(0.30, e));
    float sd = dot(d, normalize(uSunDir)); c = mix(c, uSunCol, step(0.9992, sd) * uSun);
    gl_FragColor = vec4(c, 1.0);
  }`;
let _skyDone = false;
function flatSky(atmo) {
  if (!atmo.exSky) atmo._buildExSky();
  if (!_skyDone) { atmo.exSky.material.fragmentShader = SKY_FRAG; atmo.exSky.material.needsUpdate = true; atmo.exSky.scale.setScalar(0.78); _skyDone = true; }   // sphère plus petite que la distance de vue max (6000)
  atmo.sky.visible = false; atmo.exSky.visible = true; atmo.exSky.position.copy(atmo.sky.position);
  atmo._exSkyUpdate(atmo.elev, atmo.night);
}

// ---- matériaux : on retire brillance et reflets (sans recompiler les shaders), une seule fois par matériau
const _done = new WeakSet(); let _t = 0;
function flatMat(m) {
  if (!m || _done.has(m)) return; _done.add(m);
  if (m.isMeshStandardMaterial) { m.roughness = 1; m.metalness = 0; m.envMapIntensity = 0; }
  else if (m.isMeshPhongMaterial) { m.shininess = 1; if (m.specular) m.specular.setScalar(0); m.reflectivity = 0; }
}
function sweep(scene) {
  scene.traverse(o => { const m = o.material; if (!m) return; if (Array.isArray(m)) { for (let i = 0; i < m.length; i++) flatMat(m[i]); } else flatMat(m); });
}

/** une fois par image, juste après atmo.update(...) */
export function flatFrame(atmo, scene, dt) {
  if (!FLAT || !atmo || !scene) return;
  flatSky(atmo);
  // éclairage : ambiant dominant, soleil adouci (peu de relief)
  atmo.sun.intensity *= 0.5;
  atmo.hemi.intensity = 2.3 - 1.65 * Math.min(1, atmo.night || 0); atmo.hemi.color.setRGB(0.9, 0.93, 1.0); atmo.hemi.groundColor.setRGB(0.62, 0.58, 0.55);
  _t -= dt; if (_t <= 0) { _t = 1.2; sweep(scene); }
}
