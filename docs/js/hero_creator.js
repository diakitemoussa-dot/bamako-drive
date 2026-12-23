// Choix du personnage (menu du début) : le joueur choisit parmi plusieurs personnages ; aperçu 3D animé (Idle de Taama) ;
// le choix est gardé dans localStorage (« bd_hero ») et appliqué au personnage à pied (js/onfoot.js).
import * as THREE from 'three';
import { HERO } from './pedestrians.js';
import { loadHeroModel, HeroModel } from './hero_model.js';

const KEY = 'bd_hero', SEEN = 'bd_hero_seen';
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage refusé */ } } };
export function loadHero() { try { const j = JSON.parse(ls.get(KEY)); return j && typeof j === 'object' ? Object.assign({}, HERO.def, j) : null; } catch (e) { return null; } }
export function saveHero(c) { ls.set(KEY, JSON.stringify(c)); }
export const heroSeen = () => !!ls.get(SEEN) || !!ls.get(KEY);
export const markHeroSeen = () => ls.set(SEEN, '1');
const ri = n => (Math.random()*n) | 0, rp = a => a[ri(a.length)];
export function randomHero() {
  const fem = Math.random() < 0.5 ? 1 : 0, outfit = fem ? rp(['pagne', 'pagne', 'boubou', 'chemise']) : rp(['chemise', 'chemise', 'boubou']);
  return { fem, h: Math.random(), skin: ri(HERO.skins.length), hairLen: fem ? 0.4 + Math.random()*0.6 : Math.random()*0.35, hair: Math.random() < 0.8 ? 0 : ri(HERO.hairs.length), outfit,
    head: outfit === 'pagne' && Math.random() < 0.6 ? 'foulard' : outfit === 'boubou' && Math.random() < 0.6 ? 'kufi' : outfit === 'chemise' && Math.random() < 0.15 ? 'kufi' : 'none',
    pat: ri(HERO.pats.length), c1: ri(HERO.colors.length), c2: ri(HERO.colors.length), pant: ri(HERO.pants.length), shoe: ri(HERO.shoes.length) };
}

const Q0 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI/2), V0 = new THREE.Vector3();
const _m = new THREE.Matrix4(), _l = new THREE.Matrix4(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _qi = new THREE.Quaternion();
const G0 = { leg: [0, 0], knee: [0.04, 0.04], fwd: [0, 0], out: [0, 0], elbow: [0.22, 0.22] };
let BODY = null, ACC = null;

class Preview {
  constructor(cv) { this.cv = cv; this.yaw = 0; this.idle = 0; this.drag = null; this.on = false; this.hm = null; }
  init() {
    const r = this.r = new THREE.WebGLRenderer({ canvas: this.cv, antialias: true, alpha: true }); r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    const s = this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
    s.add(new THREE.HemisphereLight(0xf8f3ea, 0x55415d, 1.5)); const d = new THREE.DirectionalLight(0xfff0cf, 2.2); d.position.set(3, 6, 5); s.add(d); const d2 = new THREE.DirectionalLight(0xc3a5c7, 1.0); d2.position.set(-5, 3, -4); s.add(d2);
    this.stage = new THREE.Group(); s.add(this.stage);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.89, 0.12, 48), new THREE.MeshLambertMaterial({ color: 0x6a5174 })); disc.position.y = -0.06; s.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.016, 8, 72), new THREE.MeshBasicMaterial({ color: 0xf9d58b })); ring.rotation.x = Math.PI/2; ring.position.y = 0.004; s.add(ring);
    const cv = this.cv; cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', e => { this.drag = { x: e.clientX }; this.idle = 3; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (!this.drag) return; this.yaw += (e.clientX - this.drag.x)*0.012; this.drag.x = e.clientX; this.idle = 3; });
    const up = () => { this.drag = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  /** charge (une seule fois) le modèle GLB puis l'installe sur la scène d'aperçu, animation Idle */
  set() {
    if (!this.r) this.init(); this.fit(); if (this.hm || this.loading) return; this.loading = true;
    loadHeroModel().then(src => { this.hm = new HeroModel(src); this.stage.add(this.hm.root); this.hm.play('Idle', 1, 0); }).catch(e => console.warn('personnage.glb', e)).finally(() => { this.loading = false; });
  }
  fit() {
    if (!this.r) return; const w = this.cv.clientWidth || 1, h = this.cv.clientHeight || 1; this.r.setSize(w, h, false); this.cam.aspect = w/h; this.cam.updateProjectionMatrix();
    const t = Math.tan(this.cam.fov*Math.PI/360), dist = Math.max(3.0/2/t, 1.4/2/(t*this.cam.aspect)) + 0.5; this.cam.position.set(0, 1.0, dist); this.cam.lookAt(0, 0.92, 0); this._w = w; this._h = h;
  }
  start() { this.on = true; this.idle = 0; requestAnimationFrame(() => this.fit()); }
  stop() { this.on = false; }
  frame(dt) {
    if (!this.on || !this.r || !this.hm) return; if (this.cv.clientWidth !== this._w || this.cv.clientHeight !== this._h) this.fit();
    if (this.idle > 0) this.idle -= dt; else this.yaw += dt*0.35;
    this.hm.tick(dt); this.stage.rotation.y = this.yaw; this.r.render(this.scene, this.cam);
  }
}

/** les personnages proposés au joueur : nom, présentation et tenue (indices dans HERO : peau, cheveux, couleurs, tissus, pantalons, chaussures) */
export const HEROES = [
  { id: 'moussa', name: 'Moussa', blurb: 'Ton personnage : prêt à marcher, courir et sauter dans les rues de Bamako.', cfg: {} },
];
const IDKEY = 'bd_hero_id';
export const heroIndex = () => { const i = HEROES.findIndex(h => h.id === ls.get(IDKEY)); return i < 0 ? 0 : i; };

/** montage de l'écran « Choisis ton personnage » : flèches ‹ › entre les personnages, aperçu 3D animé ; onDone() quand le joueur valide */
export function setupHeroCreator(root, onDone) {
  const $ = id => root.querySelector(id), pv = new Preview($('#heroCv')); let i = heroIndex();
  const dots = $('#hcDots'); const one = HEROES.length < 2; ['#hcPrev', '#hcNext'].forEach(q => { $(q).style.display = one ? 'none' : ''; }); dots.style.display = one ? 'none' : ''; $('#hcCount').style.display = one ? 'none' : ''; HEROES.forEach((h, k) => { const d = document.createElement('i'); d.onclick = () => { i = k; show(); }; dots.appendChild(d); });
  function show() { const H = HEROES[i]; $('#hcCount').textContent = (i + 1) + ' / ' + HEROES.length; $('#hcName').textContent = H.name; $('#hcBlurb').textContent = H.blurb;
    dots.childNodes.forEach((d, k) => d.classList.toggle('on', k === i)); pv.set(); }
  const step = d => { i = (i + d + HEROES.length) % HEROES.length; show(); };
  $('#hcPrev').onclick = () => step(-1); $('#hcNext').onclick = () => step(1);
  $('#hcOk').onclick = () => { const H = HEROES[i]; saveHero(Object.assign({}, HERO.def, H.cfg)); ls.set(IDKEY, H.id); markHeroSeen(); onDone && onDone(H); };
  return { start() { i = heroIndex(); show(); pv.start(); }, stop() { pv.stop(); }, step, ok: () => $('#hcOk').click(), frame: dt => pv.frame(dt), get on() { return pv.on; } };
}
