// Cinématique de découverte d'un monument (Carnet de Bamako) : le jeu se met en pause (voiture, missions, police figées),
// la caméra quitte le joueur et tourne autour du monument en alternant VOL (haut, vue d'ensemble) et MARCHE (à hauteur
// d'homme, pas lent, léger balancement). Elle tourne en boucle jusqu'à ce que le joueur touche OK sur la fiche (stop()),
// puis revient derrière le joueur. La ville continue de vivre : c'est main.js qui garde ces mises à jour (cineFrame).
// Anti-collision : au départ, des rayons partent du monument vers chaque direction du tour (72), pour le vol et pour la
// marche, contre les maillages proches (bâtiments, arbres, poteaux, monuments) ; la caméra reste en deçà du premier obstacle.
import * as THREE from 'three';

const N = 72, T_IN = 1.8, T_OUT = 1.3;
const T_FLY = 8, T_DOWN = 3.5, T_WALK = 10, T_UP = 3.5, CYCLE = T_FLY + T_DOWN + T_WALK + T_UP;   // un cycle vol → descente → marche → montée
const EYE = 1.7, WALK_SPEED = 1.3, FLY_DEG_S = 14;                                                   // hauteur des yeux (m), pas (m/s), vitesse en vol (°/s)
const ease = t => t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3)/2;
const smooth = t => t*t*(3 - 2*t);
const CSS = `
#cineBars::before, #cineBars::after { content:''; position:fixed; left:0; right:0; height:9vh; background:#000; z-index:7; transition:transform .6s ease; pointer-events:none; }
#cineBars::before { top:0; transform:translateY(-100%); } #cineBars::after { bottom:0; transform:translateY(100%); }
#cineBars.on::before, #cineBars.on::after { transform:none; }
#cineMode { position:fixed; left:calc(16px + var(--safe-l, 0px)); top:calc(9vh + 10px); z-index:9; padding:5px 12px; border-radius:12px; background:rgba(0,0,0,.45); color:#F8F3EA; font:700 13px Lato, sans-serif; opacity:0; transition:opacity .4s; pointer-events:none; }
#cineBars.on ~ #cineMode { opacity:1; }
#dcCard.cine { top:auto; bottom:calc(9vh + 14px + var(--safe-b, 0px)); }
`;

export class Cinematique {
  /** deps : { camera, scene, world } */
  constructor(deps) {
    this.d = deps; this.on = false; this.t = 0; this._ray = new THREE.Raycaster(); this._v = new THREE.Vector3(); this._look = new THREE.Vector3(); this._lk = new THREE.Vector3();
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.bars = document.createElement('div'); this.bars.id = 'cineBars'; document.body.appendChild(this.bars);
    this.modeEl = document.createElement('div'); this.modeEl.id = 'cineMode'; document.body.appendChild(this.modeEl);
  }

  /** hauteur et taille du monument : boîte du modèle 3D (data/landmarks.glb) si on le trouve, sinon valeurs par défaut */
  _size(m, gy) {
    const root = this.d.scene.getObjectByName('landmarks'); let box = null;
    if (root && m.modele) root.traverse(o => { if (!box && o.isMesh && o.name.startsWith(m.modele)) box = new THREE.Box3().setFromObject(o); });
    if (box && !box.isEmpty()) return { cx: (box.min.x + box.max.x)/2, cz: (box.min.z + box.max.z)/2, h: Math.max(8, box.max.y - gy), r: Math.max(box.max.x - box.min.x, box.max.z - box.min.z)/2 };
    return { cx: m.x, cz: m.z, h: 18, r: 12 };
  }
  /** maillages qui peuvent gêner la caméra : proches du monument, opaques, ni sprites, ni particules, ni personnages animés ;
   *  les flottes instanciées étalées sur toute la ville (circulation) ont une sphère géante et sont ignorées */
  _obstacles(cx, cz, reach) {
    const out = [], c = new THREE.Vector3();
    this.d.scene.traverse(o => {
      if (!o.visible || !(o.isMesh || o.isInstancedMesh) || o.isSkinnedMesh || o.isSprite || o.isPoints || o.isLine) return;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material; if (mat && (mat.transparent && mat.opacity < 0.6 || mat.side === THREE.BackSide)) return;
      const g = o.geometry; if (!g || !g.attributes.position) return;
      if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); } else if (!g.boundingSphere) g.computeBoundingSphere();
      const bs = o.isInstancedMesh ? o.boundingSphere : g.boundingSphere; if (!bs || bs.radius > 1500) return;
      c.copy(bs.center).applyMatrix4(o.matrixWorld); const dx = c.x - cx, dz = c.z - cz, r = bs.radius + reach; if (dx*dx + dz*dz > r*r) return;
      out.push(o);
    });
    return out;
  }
  /** distance libre depuis o dans la direction (px,py,pz) - o, bornée à la longueur ; near = on ignore le monument lui-même */
  _free(obs, o, px, py, pz, near) {
    const dir = this._v.set(px - o.x, py - o.y, pz - o.z), L = dir.length(); dir.divideScalar(L);
    const ray = this._ray; ray.set(o, dir); ray.near = near; ray.far = L + 2;
    let hit = null; try { hit = ray.intersectObjects(obs, false)[0]; } catch (e) { hit = null; }
    return hit ? Math.max(0, hit.distance - 2) / L : 1;   // part du trajet utilisable (1 = tout est libre)
  }

  /** démarre : m = monument, from = position actuelle de la caméra, look = point regardé ; onEnd() une fois revenu au joueur */
  start(m, from, look, onEnd) {
    const W = this.d.world, gy = W.ground(m.x, m.z, null) ?? 0, s = this._size(m, gy); this.s = s; this.gy = gy;
    this.center = new THREE.Vector3(s.cx, gy + s.h*0.45, s.cz);
    const RF = Math.max(30, s.r*1.6 + s.h*1.2), HF = Math.max(10, s.h*0.6 + 6);   // vol : assez loin pour voir tout le monument
    const RW = Math.max(s.r + 6, Math.min(RF*0.5, s.r + 10));                         // marche : près du monument (sur la place, pas sur la chaussée autour)
    const obs = this._obstacles(s.cx, s.cz, RF + 12), oF = this.center, oW = new THREE.Vector3(s.cx, gy + EYE, s.cz), nearM = Math.max(1, s.r + 0.5);
    const rF = new Float32Array(N), hF = new Float32Array(N), rW = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = i/N*Math.PI*2, ca = Math.cos(a), sa = Math.sin(a);
      // vol : on se rapproche le long du rayon si un obstacle coupe la vue ; si c'est trop près, on monte d'abord
      let R = RF, H = HF;
      for (let k = 0; k < 4; k++) { const f = this._free(obs, oF, s.cx + ca*R, gy + H, s.cz + sa*R, Math.max(1, s.r*0.9)); if (f >= 1) break; if (f > 0.6 || k === 3) { R = Math.max(6, R*f); H = Math.max(s.h*0.45 + 2, (H - s.h*0.45)*f + s.h*0.45); break; } H += 8; }
      const gF = W.ground(s.cx + ca*R, s.cz + sa*R, null) ?? gy; rF[i] = R; hF[i] = Math.max(gy + H, gF + 3);
      // marche : à hauteur des yeux ; on s'arrête avant le premier obstacle (arbre, poteau, mur…)
      const fW = this._free(obs, oW, s.cx + ca*RW, gy + EYE, s.cz + sa*RW, nearM); rW[i] = Math.max(nearM + 1.5, RW*fW);
    }
    const sm = (A, op) => { for (let p = 0; p < 3; p++) { const B = A.slice(); for (let i = 0; i < N; i++) { const v = (B[(i + N - 1) % N] + B[i] + B[(i + 1) % N])/3; A[i] = op(A[i], v); } } };
    sm(rF, (x, v) => Math.min(x, v + 2)); sm(hF, (x, v) => Math.max(x, v)); sm(rW, (x, v) => Math.min(x, v + 0.5));   // lissage : jamais plus loin que la contrainte
    this.rF = rF; this.hF = hF; this.rW = rW;
    this.a = Math.atan2(from.z - s.cz, from.x - s.cx); this.dirA = Math.random() < 0.5 ? 1 : -1;   // départ du côté de la caméra, sens au hasard
    this.from = from.clone(); this.fromLook = look.clone(); this.t = 0; this.cyc = 0; this.step = 0; this.phase = 'in'; this.on = true; this.onEnd = onEnd;
    this.bars.classList.add('on'); this._mode('✈ En vol');
  }
  _mode(txt) { if (this.modeEl.textContent !== txt) this.modeEl.textContent = txt; }
  _tab(A, a) { const f = ((a/(Math.PI*2))%1 + 1)%1*N, i = Math.floor(f) % N, k = f - Math.floor(f); return A[i] + (A[(i + 1) % N] - A[i])*k; }
  /** w : 0 = vol, 1 = marche, selon l'instant du cycle */
  _w(c) { return c < T_FLY ? 0 : c < T_FLY + T_DOWN ? smooth((c - T_FLY)/T_DOWN) : c < T_FLY + T_DOWN + T_WALK ? 1 : 1 - smooth((c - T_FLY - T_DOWN - T_WALK)/T_UP); }
  /** position et point visé pour l'angle a et le mélange w */
  _pose(a, w, out, look) {
    const s = this.s, ca = Math.cos(a), sa = Math.sin(a), R = this._tab(this.rF, a) + (this._tab(this.rW, a) - this._tab(this.rF, a))*w;
    const x = s.cx + ca*R, z = s.cz + sa*R, g = this.d.world.ground(x, z, null) ?? this.gy;
    const bob = w > 0.9 ? Math.sin(this.step*2)*0.045*w : 0;   // pas : la tête monte et descend un peu
    const yF = this._tab(this.hF, a), yW = g + EYE + bob;
    out.set(x, yF + (yW - yF)*w, z);
    look.set(s.cx, this.center.y + (this.gy + Math.min(s.h*0.6, 14) - this.center.y)*w, s.cz);   // à pied : on lève les yeux vers le monument
    return out;
  }
  /** fait avancer la caméra ; back = { pos, look } : caméra du joueur, pour le retour */
  update(dt, back) {
    if (!this.on) return; const cam = this.d.camera, v = this._v, L = this._look; this.t += dt;
    if (this.phase === 'in') {
      const k = ease(Math.min(1, this.t/T_IN)); this._pose(this.a, 0, v, this._lk); cam.position.lerpVectors(this.from, v, k); L.lerpVectors(this.fromLook, this._lk, k);
      if (this.t >= T_IN) { this.phase = 'loop'; this.t = 0; }
    } else if (this.phase === 'loop') {
      this.cyc = (this.cyc + dt) % CYCLE; const w = this._w(this.cyc);
      const R = this._tab(this.rF, this.a) + (this._tab(this.rW, this.a) - this._tab(this.rF, this.a))*w;
      const om = (FLY_DEG_S*Math.PI/180)*(1 - w) + (WALK_SPEED/Math.max(4, R))*w;   // vitesse angulaire : vol rapide, marche au pas
      this.a += om*dt*this.dirA; if (w > 0.5) this.step += dt*WALK_SPEED*2.2;
      this._pose(this.a, w, v, L); cam.position.copy(v);
      this._mode(w < 0.05 ? '✈ En vol' : w > 0.95 ? '🚶 À pied' : w > this._wPrev ? '⬇ On se pose' : '⬆ On s\'envole'); this._wPrev = w;
    } else {
      const k = ease(Math.min(1, this.t/T_OUT)); cam.position.lerpVectors(this.outFrom, back.pos, k); L.lerpVectors(this.outLook, back.look, k);
      if (this.t >= T_OUT) { this.on = false; cam.lookAt(back.look); const f = this.onEnd; this.onEnd = null; if (f) f(); return; }
    }
    const gr = this.d.world.ground(cam.position.x, cam.position.z, null); if (gr !== null && cam.position.y < gr + 1.2) cam.position.y = gr + 1.2;
    cam.lookAt(L);
  }
  /** le joueur a touché OK : retour vers la caméra du joueur */
  stop() { if (!this.on || this.phase === 'out') return; this.phase = 'out'; this.t = 0; this.outFrom = this.d.camera.position.clone(); this.outLook = this._look.clone(); this.bars.classList.remove('on'); }
  skip() { this.stop(); }
  /** arrêt immédiat, sans rappel (retour au menu pendant la balade) */
  abort() { this.on = false; this.onEnd = null; this.bars.classList.remove('on'); }
}
