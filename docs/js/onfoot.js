// Mode « à pied » : le joueur descend de la voiture (E / X manette / bouton « Descendre »), marche / court / saute dans la rue, salue les gens (E) et les frappe (G), puis remonte dans sa voiture (E / X / bouton « Monter ») : on le voit sortir de la portière et y rentrer.
// Le personnage est un piéton comme les autres (mode 'hero' dans pedestrians.js, même corps animé) ; la voiture reste garée, frein à main serré.
// Touches : ZQSD / WASD / flèches = marcher · Maj = courir · Espace = sauter · G = frapper · E ou X (manette) = parler / monter · souris (glisser) ou stick droit = caméra.
import * as THREE from 'three';
import { HeroCollider } from './hero_collider.js';
import { loadHeroModel, HeroModel } from './hero_model.js';   // personnage GLB (data/personnage.glb) et ses animations

const WALK = 1.7, RUN = 5.2, JUMP = 5.4, GRAV = 15, STEP = 0.55, FALL_MAX = 1.8, RAD = 0.3, REACH = 2.5, CAR_REACH = 2.6;
const GREET = { m: ['I ni sɔgɔma !', 'Bonjour !'], a: ['I ni tile !', 'Bonjour !'], s: ['I ni wula !', 'Bonsoir !'], n: ['I ni su !', 'Bonsoir !'] };
const REPLY = ['Hɛrɛ doron ! Et toi, ça va ?', 'N ba, tɔɔrɔ si tɛ ! La famille va bien ?', 'Hɛrɛ sira ? Dieu merci, ça va !', 'Ça va, merci ! Tu cherches ton chemin ?', 'Bonjour mon frère ! Bonne journée !', 'Ça va bien ! Il fait chaud aujourd\'hui !', 'I ni ce ! Bienvenue à Bamako !'];
const REPLY_VEND = ['Viens voir, tout est frais ici !', 'Pas cher, pas cher ! Je te fais un prix !', 'Bonjour ! Qu\'est-ce que tu cherches ?', 'Achète, c\'est bon pour ta famille !'];
const ANGRY = ['Eh ! Pourquoi tu fais ça ?!', 'Tu es fou ou quoi ?!', 'Hé ! Respecte les gens !', 'Allah ! Quel malpoli !', 'Mais ça va pas la tête ?!'];
const sm = (t) => t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3 - 2*t), doorAmt = (u, a) => sm((u - a[0])/(a[1] - a[0]))*(1 - sm((u - a[2])/(a[3] - a[2])));   // ouverture de portière : [début ouverture, ouverte, début fermeture, fermée]
const SEQ_EXIT = 1.6, SEQ_ENTER = 1.6, SEQ_DOOR = 0.55, SEAT_L = 0.4, SEAT_F = 0.15;   // durées (s) de la sortie / de l'entrée dans la voiture ; siège conducteur à gauche (conduite à gauche, circulation à droite)
const angLerp = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a))*k;
const ease = u => u*u*(3 - 2*u), lerp = (a, b, u) => a + (b - a)*u;
const SPECIAL = new Set(['walk', 'chat', 'plaza', 'vend', 'wait']);

export class OnFoot {
  /** ctx : { world, input, getPlayer(), getTraffic(), getAtmo(), toast(msg, kind, t) } */
  constructor(ctx) {
    loadHeroModel().then(src => { this._src = src; }).catch(() => {});
    this.c = ctx; this.on = false; this.x = this.y = this.z = 0; this.yaw = 0; this.speed = 0; this.hornT = 0; this.len = 0.6; this.wid = 0.6;   // champs lus par les piétons / la circulation (this.focus)
    this.vx = undefined; this.vz = undefined;   // volontairement indéfinis : un piéton n'écrase personne (voir _stepPeds)
    this.v = { x: 0, z: 0 }; this.vy = 0; this.air = false; this.camYaw = 0; this.camPitch = 0.28; this.camD = 3.6; this.pd = null; this.punchT = 0; this.punchCool = 0; this.talkT = 0; this.v3 = new THREE.Vector3();
    this.seq = null; this.ctx = null; this.bub = []; this.nearPed = null; this.nearCar = false; this.jumpHeld = false; this.pad = { jump: false, use: false, punch: false };
    this.touch = { mx: 0, mz: 0, run: false, id: null, lid: null, lx: 0, ly: 0 }; this._ui();
  }
  get pos() { return this.v3.set(this.x, this.y + 1, this.z); }

  // ---------------------------------------------------------------- interface (bulles, invite, boutons tactiles)
  _ui() {
    const css = document.createElement('style'); css.textContent = `
      #footPrompt{position:fixed;left:50%;bottom:16%;transform:translateX(-50%);z-index:25;display:none;padding:8px 16px;border-radius:18px;background:rgba(85,65,93,.92);color:#F8F3EA;font:600 15px Lato,'Open Sans',sans-serif;border:2px solid #F9D58B;pointer-events:none;text-align:center;white-space:nowrap}
      #footPrompt b{color:#F9D58B}
      .footBub{position:fixed;z-index:24;max-width:230px;padding:7px 12px;border-radius:16px;background:#F8F3EA;color:#55415D;font:600 14px Lato,'Open Sans',sans-serif;border:2px solid #55415D;pointer-events:none;transform:translate(-50%,-100%);text-align:center}
      #footUI{position:fixed;inset:0;z-index:4;display:none;touch-action:none;-webkit-user-select:none;user-select:none}
      #footUI .fb{position:absolute;width:64px;height:64px;border-radius:50%;background:rgba(85,65,93,.78);color:#F8F3EA;border:2px solid #F9D58B;font:700 13px Rubik,Lato,sans-serif;display:flex;align-items:center;justify-content:center;text-align:center;line-height:1.1;touch-action:none;box-shadow:0 4px 12px rgba(0,0,0,.35)}
      #footUI .fb:active,#footUI .fb.on{background:#F9D58B;color:#55415D}
      #footUI #fbUse{width:auto;min-width:112px;height:64px;padding:0 18px;border-radius:32px;gap:8px;background:#F9D58B;color:#55415D;border:2px solid #55415D;font-size:18px;right:calc(16px + env(safe-area-inset-right));bottom:calc(16px + env(safe-area-inset-bottom));box-shadow:0 5px 0 #55415D,0 8px 18px rgba(0,0,0,.35)}
      #footUI #fbUse[hidden]{display:none}
      #footUI #fbUse svg{width:24px;height:24px;flex:none}
      #footUI #fbUse:active{transform:translateY(4px);box-shadow:0 1px 0 #55415D;background:#F8F3EA}
      #footUI #fbUse.pop{animation:fbPop .3s ease-out}
      @keyframes fbPop{from{transform:scale(.7);opacity:0}to{transform:none;opacity:1}}
      #footUI #fbJump{right:calc(48px + env(safe-area-inset-right));bottom:calc(92px + env(safe-area-inset-bottom))}
      #footUI #fbRun{right:calc(124px + env(safe-area-inset-right));bottom:calc(92px + env(safe-area-inset-bottom))}
      #footUI #fbPunch{right:calc(144px + env(safe-area-inset-right));bottom:calc(16px + env(safe-area-inset-bottom))}
      @media (prefers-reduced-motion:reduce){#footUI #fbUse.pop{animation:none}}
      #footStick{position:absolute;left:5%;bottom:10%;width:130px;height:130px;border-radius:50%;background:rgba(85,65,93,.35);border:2px solid rgba(249,213,139,.7)}
      #footKnob{position:absolute;left:35px;top:35px;width:60px;height:60px;border-radius:50%;background:rgba(249,213,139,.9)}`;
    document.head.appendChild(css);
    this.prompt = document.createElement('div'); this.prompt.id = 'footPrompt'; document.body.appendChild(this.prompt);
    if (this.c.input.isTouch) {
      const u = this.ui = document.createElement('div'); u.id = 'footUI';
      u.innerHTML = '<div id="footStick"><div id="footKnob"></div></div><div class="fb" id="fbJump">Saut</div><div class="fb" id="fbPunch">Frapper</div><button class="fb" id="fbUse" hidden aria-live="polite"></button><div class="fb" id="fbRun">Courir</div>';
      document.body.appendChild(u); const T = this.touch, st = u.querySelector('#footStick'), kn = u.querySelector('#footKnob');
      const btn = (id, fn) => u.querySelector(id).addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); fn(e.currentTarget); });
      btn('#fbJump', () => { this.pad.jump = true; }); btn('#fbPunch', () => { this.pad.punch = true; }); btn('#fbUse', () => { this.pad.use = true; }); btn('#fbRun', el => { T.run = !T.run; el.classList.toggle('on', T.run); });
      st.addEventListener('pointerdown', e => { e.stopPropagation(); T.id = e.pointerId; st.setPointerCapture(e.pointerId); this._stick(e, st, kn); });
      st.addEventListener('pointermove', e => { if (e.pointerId === T.id) this._stick(e, st, kn); });
      const end = e => { if (e.pointerId === T.id) { T.id = null; T.mx = T.mz = 0; kn.style.transform = ''; } }; st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
      u.addEventListener('pointerdown', e => { if (e.target !== u || T.lid !== null) return; T.lid = e.pointerId; T.lx = e.clientX; T.ly = e.clientY; u.setPointerCapture(e.pointerId); });   // glisser ailleurs = tourner la caméra
      u.addEventListener('pointermove', e => { if (e.pointerId !== T.lid) return; this.camYaw += (e.clientX - T.lx)*0.006; this.camPitch = Math.max(-0.1, Math.min(1.1, this.camPitch + (e.clientY - T.ly)*0.004)); T.lx = e.clientX; T.ly = e.clientY; });
      const lend = e => { if (e.pointerId === T.lid) T.lid = null; }; u.addEventListener('pointerup', lend); u.addEventListener('pointercancel', lend);
    }
    // souris : glisser avec le bouton gauche pour tourner la caméra (ordinateur)
    const cv = document.getElementById('gl'); let drag = false, px = 0, py = 0;
    if (cv) { cv.addEventListener('mousedown', e => { if (!this.on || e.button !== 0) return; drag = true; px = e.clientX; py = e.clientY; });
      addEventListener('mouseup', () => { drag = false; }); addEventListener('mousemove', e => { if (!this.on || !drag) return; this.camYaw += (e.clientX - px)*0.005; this.camPitch = Math.max(-0.1, Math.min(1.1, this.camPitch + (e.clientY - py)*0.004)); px = e.clientX; py = e.clientY; });
      cv.addEventListener('wheel', e => { if (this.on) this.camD = Math.max(1.8, Math.min(7, this.camD + Math.sign(e.deltaY)*0.4)); }, { passive: true }); }
  }
  _stick(e, st, kn) { const r = st.getBoundingClientRect(), cx = r.left + r.width/2, cy = r.top + r.height/2; let dx = (e.clientX - cx)/(r.width/2), dy = (e.clientY - cy)/(r.height/2); const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    this.touch.mx = dx; this.touch.mz = dy; kn.style.transform = `translate(${dx*40}px,${dy*40}px)`; }
  _say(x, y, z, text, t = 3.2) { const el = document.createElement('div'); el.className = 'footBub'; el.textContent = text; document.body.appendChild(el); this.bub.push({ el, x, y, z, t, who: null }); return this.bub[this.bub.length - 1]; }

  // ---------------------------------------------------------------- descendre / remonter
  /** personnage GLB (data/personnage.glb) : modèle chargé une fois, un seul clone gardé pour toute la partie */
  _mount() {
    const sc = this.c.getScene && this.c.getScene(); if (!sc) return;
    const go = src => { if (!this.hm) this.hm = new HeroModel(src); const r = this.hm.root; if (r.parent !== sc) sc.add(r); r.visible = !!this.pd; this.hm.play('Idle', 1, 0); this._sync(); };
    if (this._src) go(this._src); else loadHeroModel().then(src => { this._src = src; if (this.on) go(src); }).catch(e => console.warn('personnage.glb', e));
  }
  _play(name, speed = 1, force = false) { if (this.hm) this.hm.play(name, speed, 0.2, force); }
  _sync() { if (!this.hm || !this.pd) return; const r = this.hm.root; r.position.set(this.x, this.y, this.z); r.rotation.y = Math.PI/2 - this.yaw; }
  /** siège du conducteur : voiture standard, ou K.seat (camion, moto : le personnage s'assoit exactement où le conducteur 3D sera) */
  _seat(P) { const s = P.K && P.K.seat; return s ? { f: s.f, l: s.l, y: s.y, pose: s.pose } : { f: SEAT_F, l: SEAT_L, y: 0.25, pose: null }; }
  _free(x, z, y) { const w = this.c.world, g = w.ground(x, z, y); if (g === null || Math.abs(g - y) > 0.9) return null; if (w.solid(x, z) && w.deckAt(x, z, y, 1.6) === null) return null; const kb = w.kerbs; if (kb && kb.big(x, z) && y - (w.groundBase(x, z) ?? 0) < 2.6) return null; return g; }
  exit() {
    const P = this.c.getPlayer(), T = this.c.getTraffic(); if (!P || !T || !T.peds || !T.peds.length) return false;
    if (Math.abs(P.speed) > 3.5) { this.c.toast('Arrête-toi d\'abord pour descendre', '', 1.6); return false; }
    const f = [Math.cos(P.yaw), Math.sin(P.yaw)], r = [-f[1], f[0]], hw = P.wid*0.5 + 0.85, hl = P.len*0.5 + 0.9; let spot = null;
    for (const [a, b] of [[0, -1], [0, 1], [-1, 0], [1, 0], [0, -1.8], [0, 1.8]]) { const x = P.x + f[0]*hl*a + r[0]*hw*b, z = P.z + f[1]*hl*a + r[1]*hw*b, g = this._free(x, z, P.y); if (g !== null) { spot = { x, z, g }; break; } }
    if (!spot) { this.c.toast('Pas de place pour descendre ici', '', 1.6); return false; }
    // un piéton libre devient le personnage du joueur (placé en tête de liste : toujours dessiné avec le corps détaillé)
    let pd = T.peds.find(p => p.mode === 'off' && p.role === 'walk' && !p.grp) || T.peds.find(p => p.role === 'walk' && !p.grp && p.mode === 'walk'); if (!pd) return false;
    const i = T.peds.indexOf(pd), j = 0; [T.peds[i], T.peds[j]] = [T.peds[j], T.peds[i]];
    T._pedLook(pd, 'man'); Object.assign(pd, { glb: true, mode: 'hero', role: 'hero', x: spot.x, z: spot.z, y: spot.g + 0.1, gy: spot.g, fy: 0, head: P.yaw, moving: false, run: 0, lookT: 0, gestT: 0, punchT: 0, a: null, edge: null, ox: 0, oz: 0, tox: 0, toz: 0, avT: 0 }); this.pd = pd; this._mount();
    const S = this._seat(P), sx = P.x + f[0]*S.f - r[0]*S.l, sz = P.z + f[1]*S.f - r[1]*S.l, sy = P.y + S.y;   // le personnage apparaît au siège conducteur puis marche jusqu'au point de sortie
    const dsd = Math.abs((spot.x - P.x)*r[0] + (spot.z - P.z)*r[1]) > 0.3 ? Math.sign((spot.x - P.x)*r[0] + (spot.z - P.z)*r[1]) : -1;   // côté de la portière qui s'ouvre (conducteur par défaut)
    if (P.car.setDriver) P.car.setDriver(false);   // le conducteur 3D (camion, moto) laisse la place au personnage à pied
    this.seq = { type: 'exit', side: dsd, t: 0, dur: SEQ_EXIT, a: { x: sx, y: sy, z: sz }, b: { x: spot.x, y: spot.g, z: spot.z }, dir: Math.atan2(spot.z - sz, spot.x - sx) };
    this.x = sx; this.z = sz; this.y = sy; pd.x = sx; pd.z = sz; this.yaw = this.seq.dir; this.camYaw = P.yaw; this.camPitch = 0.28; this.v.x = this.v.z = 0; this.vy = 0; this.air = false; this.speed = 0;
    this.on = true; T._foc = this; if (this.ui) this.ui.style.display = 'block'; const tc = document.getElementById('touch'); if (tc) tc.style.visibility = 'hidden'; const sp = document.getElementById('speedo'); if (sp) sp.style.visibility = 'hidden';
    this._play('Walk', 1.15, true); this._sync(); return true;
  }
  /** fin de la sortie : le personnage est à côté de la voiture */
  _exitDone() { this.seq = null; this._play('Idle', 1); this.c.toast(this.c.input.isTouch ? 'À pied · stick = marcher · Courir · Saut · Frapper · « Monter » près de la voiture' : 'À pied · ZQSD marcher · Maj courir · Espace sauter · G frapper · E ou X parler / monter', '', 4.5); }
  /** E / X / bouton « Monter » près de la voiture : le personnage marche jusqu'à la portière, monte, puis enter() rend la main à la voiture */
  _beginEnter() {
    const P = this.c.getPlayer(); if (!P || this.seq) return; const f = [Math.cos(P.yaw), Math.sin(P.yaw)], r = [-f[1], f[0]], side = ((this.x - P.x)*r[0] + (this.z - P.z)*r[1]) > 0 ? 1 : -1;   // portière du côté où se trouve le joueur
    const S = this._seat(P), d = P.wid*0.5 + 0.55, door = { x: P.x + f[0]*SEAT_F + r[0]*side*d, z: P.z + f[1]*SEAT_F + r[1]*side*d }, seat = { x: P.x + f[0]*S.f - r[0]*S.l, z: P.z + f[1]*S.f - r[1]*S.l };
    this.seq = { type: 'enter', side, t: 0, dur: SEQ_ENTER, a: { x: this.x, y: this.y, z: this.z }, door: { x: door.x, y: P.y, z: door.z }, seat: { x: seat.x, y: P.y + S.y, z: seat.z } };
    this.v.x = this.v.z = 0; this.speed = 0; this.act = null; this.touch.mx = this.touch.mz = 0; if (this.nearPed) this.nearPed = null; this.prompt.style.display = 'none'; this._play('Walk', 1.15, true);
  }
  /** avance la séquence de sortie / d'entrée (commandes bloquées pendant ce temps) */
  _runSeq(dt, P) {
    // phases (s) : SORTIE 0-.45 assis, main sur la poignée, portière qui s'ouvre · .45-.85 jambes dehors (il pivote) · .85-1.3 il se lève et sort · 1.3-1.6 il tire la portière derrière lui
    //              ENTRÉE 0-.5 il marche à la portière · .5-.85 main sur la poignée, portière qui s'ouvre · .85-1.3 il se baisse et s'assoit (jambes dedans) · 1.3-1.6 il tire la portière, qui se ferme
    const q = this.seq, pd = this.pd, hm = this.hm; q.t += dt; const T = q.t, u = Math.min(1, T/q.dur), f = [Math.cos(P.yaw), Math.sin(P.yaw)], r = [-f[1], f[0]], cy = P.yaw;
    const ex = P.x + f[0]*SEAT_F + r[0]*q.side*(P.wid*0.5 - 0.05), ez = P.z + f[1]*SEAT_F + r[1]*q.side*(P.wid*0.5 - 0.05);   // bord de la caisse côté portière
    let x, y, z, yaw, sit = 0, reach = 0, rz = 0.75, an = 'Idle', amt, done = u >= 1;
    if (q.type === 'exit') {
      const a = q.a, b = q.b, mx = lerp(a.x, ex, 0.6), mz = lerp(a.z, ez, 0.6), k1 = sm((T - 0.45)/0.4), k2 = sm((T - 0.85)/0.45);
      x = lerp(lerp(a.x, mx, k1), b.x, k2); z = lerp(lerp(a.z, mz, k1), b.z, k2); y = lerp(a.y, b.y, k2); yaw = angLerp(cy, q.dir, k1); sit = 1 - sm((T - 0.85)/0.4);
      reach = T < 0.45 ? sm(T/0.2) : T < 1.2 ? 1 - sm((T - 0.45)/0.3)*0.8 : sm((T - 1.25)/0.1)*(1 - sm((T - 1.42)/0.15)); if (T >= 1.2) rz = -0.8;
      an = T > 0.95 && T < 1.3 ? 'Walk' : 'Idle'; amt = doorAmt(u, [0.16, 0.4, 0.74, 0.97]);
    } else {
      const a = q.a, d = q.door, s = q.seat, mx = lerp(d.x, ex, 0.4), mz = lerp(d.z, ez, 0.4), inw = Math.atan2(-q.side*r[1], -q.side*r[0]), mv = Math.atan2(d.z - a.z, d.x - a.x);
      const k0 = sm(T/0.5), k1 = sm((T - 0.85)/0.35), k2 = sm((T - 1.15)/0.15);
      x = lerp(lerp(lerp(a.x, d.x, k0), mx, k1), s.x, k2); z = lerp(lerp(lerp(a.z, d.z, k0), mz, k1), s.z, k2); y = lerp(lerp(a.y, d.y, k0), s.y, k1);
      yaw = T < 0.3 ? mv : T < 1.0 ? angLerp(mv, inw, sm((T - 0.3)/0.2)) : angLerp(inw, cy, sm((T - 1.0)/0.3)); sit = sm((T - 0.85)/0.3);
      reach = T < 0.85 ? sm((T - 0.5)/0.2) : T < 1.25 ? 1 - sm((T - 0.85)/0.15) : sm((T - 1.3)/0.1)*(1 - sm((T - 1.45)/0.15));
      an = T < 0.5 ? 'Walk' : 'Idle'; amt = doorAmt(u, [0.35, 0.56, 0.8, 0.97]);
    }
    if (q.an !== an) { q.an = an; this._play(an, an === 'Walk' ? 1.15 : 1); }
    if (P.car && P.car.setDoor) P.car.setDoor(q.side, done ? 0 : amt);   // la portière s'ouvre quand la main est sur la poignée, se referme quand il l'a tirée
    this.yaw = yaw; this.x = x; this.z = z; this.y = y; this.speed = 0;
    if (pd) { pd.x = x; pd.z = z; pd.gy = y; pd.y = y + 0.1; pd.fy = 0; pd.head = yaw; pd.moving = false; }
    if (hm) { const ps = hm.pose, sp = this._seat(P).pose; ps.sit = done ? 0 : sit; ps.reach = done ? 0 : reach; ps.rx = -q.side; ps.rz = rz; if (sp) Object.assign(ps, sp, { grip: done ? 0 : sit, lean: done ? 0 : sp.lean*sit, legx: done ? 0.14 : 0.14 + (sp.legx - 0.14)*sit }); hm.root.position.set(x, y, z); hm.root.rotation.y = Math.PI/2 - yaw; hm.tick(dt); }
    if (done) { if (hm) { hm.pose.sit = hm.pose.reach = 0; } if (q.type === 'exit') this._exitDone(); else { this.seq = null; this.enter(); } }
  }
  enter(quiet) {
    const T = this.c.getTraffic(); this.on = false; T._foc = null; if (this.col) this.col.clearDebug(); if (this.hm) { this.hm.root.visible = false; } { const P = this.c.getPlayer(); if (P && P.car && P.car.setDriver) P.car.setDriver(true); } if (this.pd) { delete this.pd.glb; this.pd.mode = 'off'; this.pd.role = 'walk'; delete this.pd.hairLen; T._pedLook(this.pd); this.pd = null; }
    if (this.ui) this.ui.style.display = 'none'; const tc = document.getElementById('touch'); if (tc) tc.style.visibility = ''; const sp = document.getElementById('speedo'); if (sp) sp.style.visibility = ''; this.prompt.style.display = 'none';
    for (const b of this.bub) b.el.remove(); this.bub.length = 0; if (!quiet) this.c.toast('Retour dans la voiture', '', 1.4);
  }
  /** nouvelle partie (main.js begin) : abandonne le mode à pied sans animation ni message (la voiture du joueur va être remplacée) */
  reset() {
    const P = this.c.getPlayer(); if (this.seq && P && P.car && P.car.setDoor) P.car.setDoor(this.seq.side, 0);
    this.seq = null; this.pad.use = this.pad.jump = this.pad.punch = false; this.touch.mx = this.touch.mz = 0; this.v.x = this.v.z = 0; this.act = null;
    if (this.on) this.enter(true); this.suspend(false);
  }
  /** pause / menu : cache l'invite, les bulles et les commandes tactiles du mode à pied (sinon ils restent dessinés par-dessus le menu) ; on = faux : les rend (l'invite revient à l'image suivante) */
  suspend(on) {
    if (this.ui) this.ui.style.display = on || !this.on ? 'none' : 'block'; if (on) this.prompt.style.display = 'none';
    for (const b of this.bub) b.el.style.visibility = on ? 'hidden' : '';
  }
  /** touche E / bouton : parler à la personne la plus proche, sinon remonter dans la voiture, sinon (au volant) descendre */
  use() {
    if (this.seq) return;   // sortie / entrée en cours : pas de double appui
    if (!this.on) return this.exit();
    if (this.ctx === 'talk' && this.nearPed) return this._talk(this.nearPed);
    if (this.ctx === 'enter') return this._beginEnter();
  }
  /** bouton tactile « Descendre » (en voiture) : visible seulement à l'arrêt */
  carHud(P) { const b = document.getElementById('btnExit'); if (!b) return; const ok = !this.on && !!P && Math.abs(P.speed) <= 3.5; if (b.hidden === ok) { b.hidden = !ok; if (ok) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } } }

  // ---------------------------------------------------------------- dialogues et coups
  _talk(pd) {
    const A = this.c.getAtmo(), h = A ? A.hours : 12, tod = h < 11 ? 'm' : h < 17 ? 'a' : h < 21 ? 's' : 'n', g = GREET[tod];
    const dx = pd.x - this.x, dz = pd.z - this.z; this.yaw = Math.atan2(dz, dx); this.pd.gestT = 1.3; this.pd.lookT = 0; this.talkT = 0.6; this._play('Wave', 1.1, true); this.act = { name: 'Wave', t: 0.75 };
    this._say(this.x, this.y + 2.0, this.z, g[0] + ' ' + g[1]); if (pd.mode === 'walk') pd.pause = Math.max(pd.pause || 0, 5); if (pd.mode === 'plaza') pd.pause = Math.max(pd.pause || 0, 5);
    pd.lookT = 5; pd.look = Math.atan2(-dz, -dx); pd.gestT = 1.5;
    const list = pd.mode === 'vend' ? REPLY_VEND : REPLY, line = list[(Math.random()*list.length) | 0]; const b = this._say(pd.x, pd.y + 2.0, pd.z, line, 3.8); b.who = pd; b.delay = 1.0; b.el.style.display = 'none';
  }
  _punch() {
    if (this.punchCool > 0 || !this.pd) return; this.punchCool = 0.6; this.punchT = 0.4; this.pd.punchT = 0.4; this._pn = (this._pn || 0) + 1; { const nm = this._pn % 3 === 0 ? 'Kick' : this._pn % 2 ? 'Punch' : 'Cross Punch'; this._play(nm, 1.8, true); this.act = { name: nm, t: 0.62 }; } this.v.x *= 0.3; this.v.z *= 0.3; const T = this.c.getTraffic(), fx = Math.cos(this.yaw), fz = Math.sin(this.yaw); this._hitPending = 0.24;
    this._fx = fx; this._fz = fz; this._T = T;
  }
  _applyPunch() {
    const T = this._T, fx = this._fx, fz = this._fz; let best = null, bd = 1.7;
    for (const pd of T.peds) { if (!SPECIAL.has(pd.mode)) continue; const dx = pd.x - this.x, dz = pd.z - this.z, d = Math.hypot(dx, dz); if (d < bd && (dx*fx + dz*fz)/(d || 1) > 0.35) { bd = d; best = pd; } }
    if (!best) return; T._punchPed(best, best.x - this.x, best.z - this.z);
    const b = this._say(best.x, best.y + 2.0, best.z, ANGRY[(Math.random()*ANGRY.length) | 0], 3.4); b.who = best; b.delay = 1.2; b.el.style.display = 'none';
  }

  // ---------------------------------------------------------------- boucle
  _blocked(x, z, y, onDeck) {
    const w = this.c.world; if (!onDeck && w.solid(x, z) && w.deckAt(x, z, y, 1.6) === null) return true; const kb = w.kerbs; if (kb && !onDeck && y - (w.groundBase(x, z) ?? 0) < 2.6 && kb.big(x, z)) return true;
    let hit = false; w.forColliders(x, z, 1.2, (cx, cz, cr, y0, y1) => { if (hit || y1 < y + 0.25 || y0 > y + 1.7) return; const dx = cx - x, dz = cz - z; if (dx*dx + dz*dz < (cr + RAD)*(cr + RAD)) hit = true; }); return hit;
  }
  update(dt, e) {
    const c = this.c, w = c.world, I = c.input, k = I.keys, P = c.getPlayer(), T = c.getTraffic(); dt = Math.min(dt, 0.05);
    // manette : stick gauche = marcher, stick droit = caméra, A = sauter, B = frapper, X = parler / monter, gâchette = courir
    let gmx = 0, gmz = 0, grun = false; const gp = (navigator.getGamepads ? [...navigator.getGamepads()].find(g => g && g.connected) : null);
    if (this.seq) { this.pad.use = this.pad.jump = this.pad.punch = false; this._runSeq(dt, P); return; }
    if (gp) { const dz = v => Math.abs(v) < 0.16 ? 0 : Math.sign(v)*(Math.abs(v) - 0.16)/0.84; gmx = dz(gp.axes[0] || 0); gmz = dz(gp.axes[1] || 0); const rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0); this.camYaw += rx*dt*2.4; this.camPitch = Math.max(-0.1, Math.min(1.1, this.camPitch + ry*dt*1.2));
      grun = !!(gp.buttons[7] && gp.buttons[7].pressed) || !!(gp.buttons[10] && gp.buttons[10].pressed); const B = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
      if (B(0) && !this._g0) this.pad.jump = true; if (B(1) && !this._g1) this.pad.punch = true; this._g0 = B(0); this._g1 = B(1); }   // X (descendre / monter) arrive par input.js (e.use)
    if (e.use || this.pad.use) { this.pad.use = false; this.use(); if (!this.on) return; }
    if (e.punch || this.pad.punch) { this.pad.punch = false; this._punch(); }
    // direction voulue (relative à la caméra)
    let fw = 0, rt = 0; if (k.has('KeyW') || k.has('KeyZ') || k.has('ArrowUp')) fw += 1; if (k.has('KeyS') || k.has('ArrowDown')) fw -= 1; if (k.has('KeyD') || k.has('ArrowRight')) rt += 1; if (k.has('KeyA') || k.has('KeyQ') || k.has('ArrowLeft')) rt -= 1;
    fw += -gmz - this.touch.mz; rt += gmx + this.touch.mx; const m = Math.hypot(fw, rt); if (m > 1) { fw /= m; rt /= m; }
    const run = k.has('ShiftLeft') || k.has('ShiftRight') || grun || this.touch.run, vmax = (run ? RUN : WALK)*Math.min(1, m*1.0), cy = this.camYaw;
    const tx = (Math.cos(cy)*fw - Math.sin(cy)*rt)*vmax, tz = (Math.sin(cy)*fw + Math.cos(cy)*rt)*vmax, ka = Math.min(1, dt*(this.air ? 2 : 9));
    this.v.x += (tx - this.v.x)*ka; this.v.z += (tz - this.v.z)*ka;
    const jumpKey = k.has('Space'); if ((jumpKey && !this.jumpHeld || this.pad.jump) && !this.air) { this.vy = JUMP; this.air = true; this.act = { name: 'Jump', t: 0.3, jump: true }; this._play('Jump', 1.15, true); } this.jumpHeld = jumpKey; this.pad.jump = false;
    // déplacement : glisse le long des murs (essaie x, puis z)
    const onDeck = w.deckAt(this.x, this.z, this.y, 1.6) !== null; let nx = this.x + this.v.x*dt, nz = this.z + this.v.z*dt;
    const ok = (x, z) => { const g = w.ground(x, z, this.y); if (g === null) return false; if (g > this.y + STEP + 0.05) return false; if (!this.air && g < this.y - FALL_MAX && w.tileAt(x, z)) return false; return !this._blocked(x, z, this.y, onDeck); };
    if (!this.col) this.col = new HeroCollider(this.c);   // collider : murs, objets, véhicules, piétons (js/hero_collider.js) ; inactif pendant la sortie / l'entrée (voir this.seq plus haut)
    if (this.col) this.col.move(this, nx, nz, dt); else if (ok(nx, nz)) { this.x = nx; this.z = nz; } else if (ok(nx, this.z)) { this.x = nx; this.v.z = 0; } else if (ok(this.x, nz)) { this.z = nz; this.v.x = 0; } else { this.v.x = this.v.z = 0; }
    // hauteur : saut puis chute libre, sinon collé au sol (marche d'au plus STEP m)
    const g = w.ground(this.x, this.z, this.y); const gy = g === null ? this.y : g;
    if (this.air) { this.vy -= GRAV*dt; this.y += this.vy*dt; if (this.y <= gy && this.vy <= 0) { this.y = gy; this.vy = 0; this.air = false; } }
    else { if (gy < this.y - 0.08) { this.air = true; this.vy = 0; } else this.y += (gy - this.y)*Math.min(1, dt*18); if (Math.abs(gy - this.y) < 0.02) this.y = gy; }
    this.speed = Math.hypot(this.v.x, this.v.z); if (this.speed > 0.25) { const want = Math.atan2(this.v.z, this.v.x), d = ((want - this.yaw + Math.PI) % (2*Math.PI) + 2*Math.PI) % (2*Math.PI) - Math.PI; this.yaw += d*Math.min(1, dt*12); }
    // le piéton qui représente le joueur
    const pd = this.pd; if (pd) { pd.x = this.x; pd.z = this.z; pd.gy = gy; pd.y = gy + 0.1; pd.fy = Math.max(0, this.y - gy); pd.head = this.yaw; pd.moving = this.speed > 0.25; pd.run = this.speed > 3.2 ? 1 : 0; pd.ph += this.speed*dt*(this.speed > 3.2 ? 1.7 : 4.4)*0.9; if (pd.gestT > 0) pd.gestT -= dt; if (pd.punchT > 0) pd.punchT -= dt; }
    if (pd) { const A = this.act; if (A) { A.t -= dt; if (A.jump ? (A.t <= 0 && !this.air) : A.t <= 0) this.act = null; }
      if (!this.act) { if (this.air) this._play('Jump', 1.15); else if (this.speed > 3.0) this._play('Run', Math.max(0.7, Math.min(1.5, this.speed/4.2))); else if (this.speed > 0.25) this._play('Walk', Math.max(0.6, Math.min(1.5, this.speed/1.5))); else this._play('Idle', 1); }
      if (this.hm) this.hm.tick(dt); this._sync(); }
    if (this.punchCool > 0) this.punchCool -= dt; if (this._hitPending > 0) { this._hitPending -= dt; if (this._hitPending <= 0) this._applyPunch(); }
    // qui est à portée ? (invite en bas de l'écran)
    let np = null, bd = REACH*REACH; for (const q of T.peds) { if (!SPECIAL.has(q.mode)) continue; const d = (q.x - this.x)**2 + (q.z - this.z)**2; if (d < bd) { bd = d; np = q; } } this.nearPed = np;
    this.nearCar = !!P && Math.hypot(P.x - this.x, P.z - this.z) < P.len*0.5 + CAR_REACH && Math.abs(P.y - this.y) < 2.5;
    // action du moment (une seule, partagée par E / X / bouton tactile) : parler si quelqu'un est tout près, sinon monter si la voiture est à portée
    const nd = np ? Math.sqrt(bd) : 1e9; this.ctx = np && (nd < 1.6 || !this.nearCar) ? 'talk' : this.nearCar ? 'enter' : null;
    const touch = c.input.isTouch, key = '<b>E</b> / <b>X</b> · ', pr = []; if (this.ctx === 'talk') pr.push(key + (np.mode === 'vend' ? 'Parler à la vendeuse' : 'Saluer')); if (this.ctx === 'enter') pr.push(key + 'Monter dans la voiture'); if (np) pr.push('<b>G</b> / <b>B</b> · Frapper');
    this.prompt.innerHTML = pr.join('&nbsp;&nbsp;|&nbsp;&nbsp;'); this.prompt.style.display = pr.length && !touch ? 'block' : 'none';
    const fu = this.ui && this.ui.querySelector('#fbUse'); if (fu) { const lab = this.ctx === 'enter' ? 'Monter' : this.ctx === 'talk' ? (np.mode === 'vend' ? 'Parler' : 'Saluer') : ''; if (fu.dataset.k !== lab) { fu.dataset.k = lab; fu.hidden = !lab; if (lab) { const ic = this.ctx === 'enter' ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17h14M6 17l1.5-6h9L18 17M8 11l1-3h6l1 3"/><circle cx="8" cy="17" r="1.2"/><circle cx="16" cy="17" r="1.2"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v10H9l-5 4z"/></svg>'; fu.innerHTML = ic + '<span>' + lab + '</span>'; fu.setAttribute('aria-label', this.ctx === 'enter' ? 'Monter dans la voiture' : 'Parler'); fu.classList.remove('pop'); void fu.offsetWidth; fu.classList.add('pop'); } } }
  }
  /** voiture : immobile, frein à main (entrées nulles) */
  idleInput(inp) { inp.steer = 0; inp.throttle = 0; inp.brake = 0; inp.hand = true; inp.reverse = 0; return inp; }

  /** bulles de dialogue au-dessus des têtes (appelé à chaque image, même hors mode à pied pour finir de les effacer) */
  bubbles(dt, camera) {
    const W = innerWidth, H = innerHeight, v = new THREE.Vector3();
    for (let i = this.bub.length - 1; i >= 0; i--) { const b = this.bub[i]; if (b.delay > 0) { b.delay -= dt; if (b.delay <= 0) b.el.style.display = ''; else continue; } b.t -= dt; if (b.t <= 0) { b.el.remove(); this.bub.splice(i, 1); continue; }
      const p = b.who || (b.x === this.x ? null : null); const ax = b.who ? b.who.x : this.x, ay = (b.who ? b.who.y : this.y) + 2.05, az = b.who ? b.who.z : this.z; v.set(ax, ay, az).project(camera);
      if (v.z > 1 || v.z < -1) { b.el.style.display = 'none'; continue; } b.el.style.display = ''; b.el.style.left = ((v.x*0.5 + 0.5)*W) + 'px'; b.el.style.top = ((-v.y*0.5 + 0.5)*H) + 'px'; }
  }

  /** caméra derrière le personnage (coupée si un mur gêne) */
  camera(dt, cam) {
    const w = this.c.world, cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch); let hx = this.x, hy = this.y + 1.5, hz = this.z, d = this.camD, kc = 14;
    if (this.seq) { const P = this.c.getPlayer(); if (P) { hx = (this.x + P.x)/2; hz = (this.z + P.z)/2; hy = P.y + 1.5; kc = 5; } }   // pendant la sortie / l'entrée : la caméra reste centrée sur la voiture
    for (; d > 0.9; d -= 0.4) { const px = hx - Math.cos(this.camYaw)*cp*d, pz = hz - Math.sin(this.camYaw)*cp*d; if (!w.solid(px, pz)) break; }
    let px = hx - Math.cos(this.camYaw)*cp*d, py = hy + sp*d + 0.2, pz = hz - Math.sin(this.camYaw)*cp*d; const g = w.ground(px, pz, this.y); if (g !== null && py < g + 0.4) py = g + 0.4;
    const k = 1 - Math.exp(-dt*kc); cam.position.x += (px - cam.position.x)*k; cam.position.y += (py - cam.position.y)*k; cam.position.z += (pz - cam.position.z)*k;
    cam.lookAt(hx + Math.cos(this.camYaw)*1.5, hy - 0.1, hz + Math.sin(this.camYaw)*1.5); if (Math.abs(cam.fov - 62) > 0.05) { cam.fov += (62 - cam.fov)*Math.min(1, dt*4); cam.updateProjectionMatrix(); }
  }
}
