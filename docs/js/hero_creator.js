// Choix du personnage (menu du début) : le joueur choisit parmi plusieurs personnages ; aperçu 3D animé (Idle de Taama) ;
// le choix est gardé dans localStorage (« bd_hero ») et appliqué au personnage à pied (js/onfoot.js).
import * as THREE from 'three';
import { HERO, heroLook, heroPlay, heroTick, heroAnimOk, buildHeroCloth, writePose, writePoseQ, writeColors, skinnedMaterial, accMaterial, loadPedTextures, POSE_W, buildPersonGeometry } from './pedestrians.js';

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
  constructor(cv) { this.cv = cv; this.yaw = -1.9; this.idle = 0; this.drag = null; this.on = false; this.cfg = null; this.accs = []; this.pd = {}; }
  init() {
    loadPedTextures(); if (!BODY) { BODY = buildPersonGeometry(1); }
    const r = this.r = new THREE.WebGLRenderer({ canvas: this.cv, antialias: true, alpha: true }); r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); r.setClearColor(0x000000, 0);
    const s = this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
    s.add(new THREE.HemisphereLight(0xf8f3ea, 0x55415d, 1.5)); const d = new THREE.DirectionalLight(0xfff0cf, 2.2); d.position.set(3, 6, 5); s.add(d); const d2 = new THREE.DirectionalLight(0xc3a5c7, 1.0); d2.position.set(-5, 3, -4); s.add(d2);
    this.stage = new THREE.Group(); s.add(this.stage);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.89, 0.12, 48), new THREE.MeshLambertMaterial({ color: 0x6a5174 })); disc.position.y = -0.06; s.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.016, 8, 72), new THREE.MeshBasicMaterial({ color: 0xf9d58b })); ring.rotation.x = Math.PI/2; ring.position.y = 0.004; s.add(ring);
    this.tex = new THREE.DataTexture(new Float32Array(POSE_W*4), POSE_W, 1, THREE.RGBAFormat, THREE.FloatType); this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter;
    this.mats = [skinnedMaterial(this.tex, false), skinnedMaterial(this.tex, true)];
    this.row = { value: 0 }; this.hc = buildHeroCloth(this.tex, this.row); for (const k in this.hc.meshes) this.stage.add(this.hc.meshes[k]);
    const body = new THREE.InstancedMesh(BODY, this.mats[0], 1); body.customDepthMaterial = this.mats[1]; body.frustumCulled = false; this.stage.add(body);
    const cv = this.cv; cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', e => { this.drag = { x: e.clientX }; this.idle = 3; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (!this.drag) return; this.yaw += (e.clientX - this.drag.x)*0.012; this.drag.x = e.clientX; this.idle = 3; });
    const up = () => { this.drag = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  /** (re)construit la tenue à partir de la configuration */
  set(cfg) {
    if (!this.r) this.init(); this.cfg = cfg; const old = this.pd, pd = this.pd = {}; heroLook(pd, cfg); pd.a = old.a || null;
    this.hc.set(pd);
    this.fit();
  }
  fit() {
    if (!this.r) return; const w = this.cv.clientWidth || 1, h = this.cv.clientHeight || 1; this.r.setSize(w, h, false); this.cam.aspect = w/h; this.cam.updateProjectionMatrix();
    const t = Math.tan(this.cam.fov*Math.PI/360), dist = Math.max(3.0/2/t, 1.4/2/(t*this.cam.aspect)) + 0.5; this.cam.position.set(0, 1.0, dist); this.cam.lookAt(0, 0.92, 0); this._w = w; this._h = h;
  }
  start() { this.on = true; this.idle = 0; requestAnimationFrame(() => this.fit()); }
  stop() { this.on = false; }
  frame(dt) {
    if (!this.on || !this.r || !this.cfg) return; if (this.cv.clientWidth !== this._w || this.cv.clientHeight !== this._h) this.fit();
    if (this.idle > 0) this.idle -= dt; else this.yaw += dt*0.35;
    const pd = this.pd, D = this.tex.image.data, fem = pd.kind === 'woman' || pd.fem ? 1 : 0;
    if (!heroAnimOk(pd)) heroPlay(pd, 'Idle', 1, true);
    if (heroAnimOk(pd)) { heroTick(pd, dt); V0.set(0, 0, 0); writePoseQ(D, 0, Q0, V0, pd.h, fem, pd); } else writePose(D, 0, Q0, V0, pd.h, fem, G0);
    writeColors(D, 0, pd.parts, pd.hairLen, pd.tunic); this.hc.sim(dt, 0, 0); this.tex.needsUpdate = true;
    this.stage.rotation.y = this.yaw; this.r.render(this.scene, this.cam);
  }
}

/** les personnages proposés au joueur : nom, présentation et tenue (indices dans HERO : peau, cheveux, couleurs, tissus, pantalons, chaussures) */
export const HEROES = [
  { id: 'moussa', name: 'Moussa', blurb: 'Le chauffeur du quartier : chemise à carreaux bleue et jean.', cfg: { fem: 0, h: 0.55, skin: 3, hairLen: 0.12, hair: 0, outfit: 'chemise', head: 'none', pat: 1, c1: 8, c2: 0, pant: 0, shoe: 0 } },
  { id: 'awa', name: 'Awa', blurb: 'Pagne wax bleu et foulard noué : la reine du marché.', cfg: { fem: 1, h: 0.45, skin: 2, hairLen: 0.8, hair: 0, outfit: 'pagne', head: 'foulard', pat: 4, c1: 8, c2: 0, pant: 0, shoe: 1 } },
  { id: 'seydou', name: 'Seydou', blurb: 'Grand boubou bazin vert et kufi blanc, élégant pour le vendredi.', cfg: { fem: 0, h: 0.65, skin: 4, hairLen: 0.1, hair: 0, outfit: 'boubou', head: 'kufi', pat: 7, c1: 5, c2: 0, pant: 0, shoe: 3 } },
  { id: 'fanta', name: 'Fanta', blurb: 'Pagne wax rose et orange, cheveux longs, toujours pressée.', cfg: { fem: 1, h: 0.5, skin: 1, hairLen: 1, hair: 1, outfit: 'pagne', head: 'none', pat: 5, c1: 10, c2: 3, pant: 0, shoe: 3 } },
  { id: 'ibrahima', name: 'Ibrahima', blurb: 'Le sportif : chemise rayée jaune, pantalon kaki.', cfg: { fem: 0, h: 0.85, skin: 5, hairLen: 0.05, hair: 0, outfit: 'chemise', head: 'none', pat: 2, c1: 4, c2: 1, pant: 2, shoe: 4 } },
  { id: 'mariam', name: 'Mariam', blurb: 'Boubou wax violet et foulard assorti pour les grandes fêtes.', cfg: { fem: 1, h: 0.4, skin: 3, hairLen: 0.6, hair: 0, outfit: 'boubou', head: 'foulard', pat: 3, c1: 9, c2: 4, pant: 0, shoe: 1 } },
  { id: 'bakary', name: 'Bakary', blurb: 'Tunique blanche brodée, pantalon sombre et mocassins : le commerçant élégant.', cfg: { fem: 0, h: 0.55, skin: 3, hairLen: 0.5, hair: 0, outfit: 'tunique', head: 'none', pat: 0, c1: 0, c2: 0, pant: 5, shoe: 2 } },
  { id: 'kadiatou', name: 'Kadiatou', blurb: 'Jean noir et chemise rouge : la citadine moderne.', cfg: { fem: 1, h: 0.5, skin: 0, hairLen: 0.7, hair: 2, outfit: 'chemise', head: 'none', pat: 0, c1: 2, c2: 0, pant: 1, shoe: 4 } },
];
const IDKEY = 'bd_hero_id';
export const heroIndex = () => { const i = HEROES.findIndex(h => h.id === ls.get(IDKEY)); return i < 0 ? 0 : i; };

/** montage de l'écran « Choisis ton personnage » : flèches ‹ › entre les personnages, aperçu 3D animé ; onDone() quand le joueur valide */
export function setupHeroCreator(root, onDone) {
  const $ = id => root.querySelector(id), pv = new Preview($('#heroCv')); let i = heroIndex();
  const dots = $('#hcDots'); HEROES.forEach((h, k) => { const d = document.createElement('i'); d.onclick = () => { i = k; show(); }; dots.appendChild(d); });
  function show() { const H = HEROES[i]; $('#hcCount').textContent = (i + 1) + ' / ' + HEROES.length; $('#hcName').textContent = H.name; $('#hcBlurb').textContent = H.blurb;
    dots.childNodes.forEach((d, k) => d.classList.toggle('on', k === i)); pv.set(Object.assign({}, HERO.def, H.cfg)); }
  const step = d => { i = (i + d + HEROES.length) % HEROES.length; show(); };
  $('#hcPrev').onclick = () => step(-1); $('#hcNext').onclick = () => step(1);
  $('#hcOk').onclick = () => { const H = HEROES[i]; saveHero(Object.assign({}, HERO.def, H.cfg)); ls.set(IDKEY, H.id); markHeroSeen(); onDone && onDone(H); };
  return { start() { i = heroIndex(); show(); pv.start(); }, stop() { pv.stop(); }, step, ok: () => $('#hcOk').click(), frame: dt => pv.frame(dt), get on() { return pv.on; } };
}
