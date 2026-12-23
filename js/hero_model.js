// Personnage jouable unique : data/personnage.glb (SkinnedMesh Mixamo, clips Idle / Walking / Running / Jump_Over_Obstacle_2).
// Chargé une seule fois ; chaque usage (aperçu du menu, jeu à pied) reçoit son propre clone (SkeletonUtils) et son AnimationMixer.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const URL = 'data/personnage.glb', HEIGHT = 1.75;   // hauteur voulue (le fichier mesure 1,9 m)
// noms d'actions du jeu -> clip du GLB (Wave/Punch/Kick n'existent pas : repli propre)
const MAP = { Idle: 'Idle', Walk: 'Walking', Run: 'Running', Jump: 'Jump_Over_Obstacle_2', Wave: 'Idle', Punch: 'Idle', Kick: 'Idle', 'Cross Punch': 'Idle' };
const _qm = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _dq = new THREE.Quaternion(), _id = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const SIT_DROP = 0.42;   // m : les hanches descendent (assis, pose ajoutée par-dessus l'animation Idle)
let cache = null;
export function loadHeroModel() { if (!cache) cache = new GLTFLoader().loadAsync(URL).then(g => ({ scene: g.scene, clips: g.animations })).catch(e => { cache = null; throw e; }); return cache; }

export class HeroModel {
  constructor(src) {
    this.root = new THREE.Group(); this.root.name = 'HeroModel';
    this.model = cloneSkinned(src.scene); this.model.scale.setScalar(HEIGHT/1.9);
    this.model.rotation.y = 0;   // le modèle regarde +Z (Mixamo)
    this.model.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = false; if (o.material) o.material.envMapIntensity = 0.6; } });
    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model); this.actions = {}; this.cur = null;
    for (const c of src.clips) {
      // pas de déplacement de racine dans les clips : le jeu déplace le personnage (hanches : on garde la hauteur, on fige x/z)
      const clip = c.clone(); for (const t of clip.tracks) if (/Hips\.position$/.test(t.name)) { const v = t.values, x0 = v[0], z0 = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; } }
      this.actions[c.name] = this.mixer.clipAction(clip);
    }
    // pose procédurale (assise + bras tendu vers la poignée), appliquée après le mixer : sit / reach 0..1 ; rx : côté du bras (x du modèle : +1 = gauche du personnage), rz : avant (+) ou arrière (-)
    this.pose = { sit: 0, reach: 0, rx: 1, rz: 0.7, grip: 0, lean: 0, legx: 0.14, up: [0.3, -0.45, 0.8], fo: [0.2, -0.35, 0.9] };   // grip : les deux mains sur le guidon / le volant (up : bras, fo : avant-bras ; x > 0 = vers l'extérieur) ; lean : buste penché en avant (rad) ; legx : écart des cuisses
    this.B = {}; this.model.traverse(o => { if (o.isBone) this.B[o.name.replace('mixamorig', '')] = o; });
    const mats = new Set(); this.model.traverse(o => { if (o.isMesh && o.material) for (const m of [].concat(o.material)) mats.add(m); }); this.materials = [...mats];   // matériaux du personnage (restylage : style_flat.js)
    this.actions.Jump_Over_Obstacle_2 && (this.actions.Jump_Over_Obstacle_2.setLoop(THREE.LoopOnce, 1).clampWhenFinished = true);
  }
  /** joue une action du jeu (Idle/Walk/Run/Jump/Wave/…) ou un nom de clip ; speed = vitesse de lecture, fade = fondu en secondes */
  play(name, speed = 1, fade = 0.2, restart = false) {
    const a = this.actions[MAP[name] || name] || this.actions.Idle; if (!a) return;
    if (a === this.cur) { a.timeScale = speed; if (restart && a.loop === THREE.LoopOnce) { a.reset().play(); } return; }
    a.enabled = true; a.setEffectiveWeight(1); a.timeScale = speed; if (a.loop === THREE.LoopOnce) a.reset(); a.play();
    if (this.cur) this.cur.crossFadeTo(a, fade, false);
    this.cur = a;
  }
  tick(dt) { this.mixer.update(dt); const p = this.pose; if (p.sit > 0.001 || p.reach > 0.001 || p.grip > 0.001) this._applyPose(p); }
  /** oriente l'os vers la direction (repère du modèle) avec le poids w, sans connaître les axes locaux du squelette */
  _aim(name, childName, x, y, z, w) {
    const b = this.B[name], c = this.B[childName]; if (!b || !c || w <= 0.001) return;
    b.getWorldPosition(_a); c.getWorldPosition(_b); _c.subVectors(_b, _a).normalize(); _t.set(x, y, z).normalize().applyQuaternion(_qm);
    _dq.setFromUnitVectors(_c, _t); _dq.slerp(_id.identity(), 1 - w);
    b.getWorldQuaternion(_wq); _wq.premultiply(_dq); b.parent.getWorldQuaternion(_pq); b.quaternion.copy(_pq.invert().multiply(_wq)); b.updateMatrixWorld(true);
  }
  _applyPose(p) {
    this.model.updateMatrixWorld(true); this.model.getWorldQuaternion(_qm); const h = this.B.Hips, S = p.sit, R = p.reach;
    if (S > 0.001 && h) { h.getWorldPosition(_a); _b.set(0, -SIT_DROP*S, 0).applyQuaternion(_qm); _a.add(_b); h.position.copy(h.parent.worldToLocal(_a)); h.updateMatrixWorld(true); }
    if (S > 0.001) for (const k of ['Left', 'Right']) { const o = k === 'Left' ? 1 : -1;
      this._aim(k + 'UpLeg', k + 'Leg', p.legx*o, -0.04, 1, S); this._aim(k + 'Leg', k + 'Foot', 0, -1, 0.12, S); this._aim(k + 'Foot', k + 'ToeBase', 0, -0.3, 1, S); }
    if (p.lean > 0.001) { const c = Math.cos(p.lean), n = Math.sin(p.lean); this._aim('Spine', 'Spine1', 0, c, n, 1); this._aim('Spine1', 'Spine2', 0, c, n, 1); this._aim('Spine2', 'Neck', 0, c, n, 1); this._aim('Neck', 'Head', 0, 1, 0.12, 1); }
    if (p.grip > 0.001) for (const k of ['Left', 'Right']) { const o = k === 'Left' ? 1 : -1; this._aim(k + 'Arm', k + 'ForeArm', o*p.up[0], p.up[1], p.up[2], p.grip); this._aim(k + 'ForeArm', k + 'Hand', o*p.fo[0], p.fo[1], p.fo[2], p.grip); }
    if (R > 0.001) { const k = p.rx > 0 ? 'Left' : 'Right', x = p.rx*0.6; this._aim(k + 'Arm', k + 'ForeArm', x, -0.2, p.rz, R); this._aim(k + 'ForeArm', k + 'Hand', x, -0.15, p.rz, R); }
  }
  dispose() { this.mixer.stopAllAction(); this.root.removeFromParent(); }
}
