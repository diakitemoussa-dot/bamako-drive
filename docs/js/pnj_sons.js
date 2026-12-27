// Sons des PNJ : chaque véhicule de la circulation proche fait entendre SON moteur (timbre de son type, régime qui suit sa vitesse et ses accélérations,
// roulement, freinage, klaxon à lui, effet Doppler) et chaque personne proche a SA voix (homme / femme / enfant, grave / aiguë) qu'elle utilise de façon
// naturelle : murmures de conversation, rires, fredonnements, saluts, vendeuses qui crient leur marchandise, « Aïe ! » quand on la touche, apprenti de sotrama.
// Tout est synthétisé (WebAudio, aucun fichier audio), dans le contexte de js/audio.js, avec un seul chemin de mixage : bus PNJ -> filtre météo -> compresseur -> master.
// Il y a un nombre LIMITÉ de voix partagées (POOL, selon la qualité : js/quality.js, champs snV / snP) : les PNJ les plus proches en reçoivent une, réaffectée avec un fondu.
// Chaque PNJ garde un identifiant stable (uid du véhicule, _sn.sid de la personne) qui fixe son timbre : il sonne toujours pareil.
// Réglages : les constantes juste en dessous. Paramètre d'URL : ?sonspnj=0 coupe tout (retour aux 5 moteurs de js/ambience.js), ?sonspnj=0.5 règle le volume.
const R_VEH = 72;             // rayon d'écoute des véhicules (m) ; au-delà, silence
const R_PED = 22;             // rayon d'écoute des personnes (m) ; les cris (vendeuses, appels) portent 1,5 fois plus loin
const VOL_DEFAUT = 0.6;       // volume du bus PNJ (0..1), réglable dans le menu pause (localStorage bd_vol_pnj)
const BASE_VEH = 0.16;        // niveau d'un moteur de voiture à 0 m (avant distance)
const BASE_PED = 5.0;         // niveau d'une voix à 0 m (mesuré hors ligne : murmure à 5 m = -33 dB, soit ~8 dB sous le moteur du joueur)
const MAX_KLAXONS = 4;        // klaxons simultanés au plus
const PAS_VEH = 0.33, PAS_PED = 0.25;   // période de choix des véhicules / personnes (s)
const KEY_VOL = 'bd_vol_pnj', C_SON = 343;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a)*t;
/** nombre pseudo-aléatoire stable dans [0,1) pour (identifiant, numéro) */
function hf(id, k) { let h = (Math.imul(id | 0, 374761393) + Math.imul(k | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0)/4294967296; }
const pickW = (arr, w) => { let t = 0; for (const x of w) t += x; let r = Math.random()*t; for (let i = 0; i < arr.length; i++) { r -= w[i]; if (r <= 0) return arr[i]; } return arr[0]; };
const rnd = (a, b) => a + Math.random()*(b - a), pick = (a) => a[(Math.random()*a.length) | 0];

// ---------------- véhicules ----------------
// lo / hi : fréquence d'allumage au ralenti / à plein régime (Hz) ; lp : brillance du filtre [ralenti, plein] ; w : forme d'onde (0 voiture, 1 diesel, 2 deux-temps / mono) ;
// lfo : [forme, multiple de la fréquence, profondeur, plafond Hz] = rugosité / cliquetis ; v : poids du volume ; gears : vitesse (m/s) au bout de chaque rapport ; hn : klaxon
const VK = {
  sedan:    { lo: 32, hi: 155, lp: [380, 1500], w: 0, lfo: ['sine', 0.25, 0.05, 60], v: 1,    gears: [5, 10, 16, 23, 33],   hn: [405, 505, 0.30, [1, 1, 2], 1] },
  taxi:     { lo: 30, hi: 150, lp: [360, 1400], w: 0, lfo: ['sine', 0.25, 0.06, 60], v: 1,    gears: [5, 10, 16, 22, 30],   hn: [420, 525, 0.22, [1, 2, 2, 3], 1] },
  suv:      { lo: 27, hi: 140, lp: [330, 1250], w: 0, lfo: ['sine', 0.25, 0.07, 60], v: 1.05, gears: [5, 10, 16, 23, 32],   hn: [365, 458, 0.35, [1, 2], 1.05] },
  pickup:   { lo: 24, hi: 125, lp: [300, 1100], w: 1, lfo: ['triangle', 0.5, 0.12, 60], v: 1.1, gears: [4, 8, 13, 19, 27],  hn: [345, 432, 0.35, [1, 2], 1.05] },
  sotrama:  { lo: 22, hi: 112, lp: [280, 1000], w: 1, lfo: ['triangle', 0.5, 0.14, 60], v: 1.15, gears: [3.5, 7, 11, 16, 22], hn: [320, 400, 0.80, [1, 1, 2], 1.1] },
  truck:    { lo: 16, hi: 90,  lp: [230, 800],  w: 1, lfo: ['triangle', 0.5, 0.20, 40], v: 1.4, gears: [2.5, 5, 8, 12, 17],  hn: [196, 247, 1.10, [1], 1.4] },
  moto:     { lo: 46, hi: 250, lp: [520, 2600], w: 2, lfo: ['sawtooth', 0.5, 0.22, 90], v: 0.8, gears: [6, 11, 17, 24],     hn: [640, 800, 0.14, [1, 2, 3], 0.8] },
  tricycle: { lo: 34, hi: 140, lp: [400, 1100], w: 2, lfo: ['square', 0.4, 0.45, 26], v: 0.9, gears: [4, 8, 13, 18],         hn: [780, 0, 0.18, [1, 2], 0.8] },   // katakatani : cliquetis lent et profond
};

// ---------------- voix humaines ----------------
// voyelles : formants F1, F2, F3 (Hz, voix d'homme adulte)
const VOW = { a: [730, 1090, 2440], e: [530, 1840, 2480], i: [280, 2250, 2900], o: [500, 900, 2400], u: [320, 800, 2200] };
// consonnes : [fréquence du bruit (Hz, 0 = voisée), durée (s), creux d'amplitude, niveau de bruit]
const CON = { '': [0, 0, 1, 0], s: [5200, 0.07, 0.2, 0.9], c: [3400, 0.07, 0.2, 0.8], k: [2300, 0.035, 0.25, 0.9], t: [4200, 0.03, 0.25, 0.8], h: [1800, 0.06, 0.5, 0.7], n: [0, 0.05, 0.35, 0], m: [0, 0.06, 0.3, 0], b: [0, 0.04, 0.3, 0], g: [0, 0.04, 0.3, 0], l: [0, 0.04, 0.4, 0], w: [0, 0.05, 0.4, 0] };
const VOWS = ['a', 'e', 'o', 'i', 'u'], VOWW = [0.35, 0.2, 0.2, 0.15, 0.1], CONS = ['', 'n', 'm', 'k', 't', 's', 'b', 'l', 'g', 'w'];
const GREETS = [   // « a ni sogoma », « i ni ce », « i ka kene », « n ba », « a be ta wa »…
  [['', 'a'], ['n', 'i'], ['s', 'o'], ['g', 'o'], ['m', 'a']], [['', 'i'], ['n', 'i'], ['c', 'e']], [['', 'i'], ['k', 'a'], ['k', 'e'], ['n', 'e']], [['n', 'a'], ['b', 'a']],
  [['', 'a'], ['b', 'e'], ['t', 'a'], ['w', 'a']], [['k', 'e'], ['n', 'e']], [['b', 'a'], ['m', 'a'], ['k', 'o']], [['', 'i'], ['n', 'a'], ['t', 'o']],
];
const CRIES = [   // marchandises des vendeuses : namasa (bananes), lenourou (oranges), mangoro, ji (eau), tiga (arachides)… + « bé »
  [['n', 'a'], ['m', 'a'], ['s', 'a'], ['b', 'e']], [['l', 'e'], ['n', 'u'], ['l', 'u'], ['b', 'e']], [['m', 'a'], ['n', 'o'], ['g', 'o'], ['l', 'o'], ['b', 'e']], [['', 'i'], ['b', 'e']], [['t', 'i'], ['g', 'a'], ['b', 'e']], [['k', 'o'], ['l', 'a'], ['b', 'e']],
];
const APPRENTI = [   // « Bamako ! », « Sebenikoro ! », « Ebe ta wa ? » : l'apprenti qui appelle les clients
  [['b', 'a'], ['m', 'a'], ['k', 'o'], ['b', 'a'], ['m', 'a'], ['k', 'o']], [['s', 'e'], ['b', 'e'], ['n', 'i'], ['k', 'o'], ['l', 'o']], [['', 'e'], ['b', 'e'], ['t', 'a'], ['w', 'a']], [['k', 'a'], ['l', 'a'], ['b', 'a'], ['n', 'a']],
];
const PENTA = [1, 1.125, 1.25, 1.5, 1.667, 2];

/** paramètres de la voix d'une personne (stables : ne dépendent que de son identifiant et de son type) */
function voiceOf(sid, kind) {
  const r = (k) => hf(sid, 20 + k);
  if (kind === 'child') return { f0: 270 + 110*r(0), fs: 1.36 + 0.1*r(1), rate: 0.95 + 0.3*r(2), breath: 0.1 + 0.2*r(3), amp: 0.85 };
  if (kind === 'woman') return { f0: 185 + 70*r(0), fs: 1.15 + 0.07*r(1), rate: 0.85 + 0.3*r(2), breath: 0.08 + 0.22*r(3), amp: 0.95 };
  if (kind === 'apprenti') return { f0: 135 + 40*r(0), fs: 1 + 0.05*r(1), rate: 0.95 + 0.15*r(2), breath: 0.1, amp: 1.2 };
  if (kind === 'boubou') return { f0: 88 + 38*r(0), fs: 0.96 + 0.06*r(1), rate: 0.75 + 0.25*r(2), breath: 0.1 + 0.2*r(3), amp: 1 };
  return { f0: 98 + 42*r(0), fs: 0.98 + 0.08*r(1), rate: 0.85 + 0.3*r(2), breath: 0.08 + 0.2*r(3), amp: 1 };   // man
}

/** fabrique la suite de syllabes d'une phrase : [consonne, voyelle, durée relative, hauteur relative, intensité] ; renvoie { syl, breath, loud } */
function phrase(type, P, T = 2) {
  const S = [], add = (c, v, d = 1, p = 1, a = 1) => S.push([c, v, d, p, a]);
  if (type === 'murmur') {   // conversation : phrases de 3 à 7 syllabes séparées de pauses ; la hauteur retombe en fin de phrase
    let tt = 0;
    while (tt < T) { const n = 3 + ((Math.random()*5) | 0); let pm = rnd(1.02, 1.12); for (let i = 0; i < n; i++) { const d = rnd(0.8, 1.3), last = i === n - 1; add(pick(CONS), pickW(VOWS, VOWW), last ? d*1.5 : d, pm*(1 + rnd(-0.07, 0.07)), rnd(0.65, 1)*(last ? 0.8 : 1)); pm *= last ? 1 : 0.985; tt += 0.17*d/P.rate; }
      S[S.length - 1].push(rnd(0.25, 0.6)); tt += 0.4; }   // pause après la phrase (sixième champ)
    return { syl: S, breath: P.breath*0.6, loud: 1 };
  }
  if (type === 'greet') { const g = pick(GREETS); g.forEach(([c, v], i) => add(c, v, i === g.length - 1 ? 1.7 : 1, i === g.length - 1 ? 0.88 : 1.05 + 0.04*i, i === g.length - 1 ? 0.85 : 1)); return { syl: S, breath: P.breath, loud: 1.15 }; }
  if (type === 'cry') { const g = pick(CRIES); g.forEach(([c, v], i) => add(c, v, i === g.length - 1 ? 2.4 : 1.35, 1.18 + 0.05*i, 1.15)); S[S.length - 1][3] = 1.38; return { syl: S, breath: P.breath*0.5, loud: 1.7 }; }   // montée vers « bé ! » étiré
  if (type === 'apprenti') { const g = pick(APPRENTI); g.forEach(([c, v], i) => add(c, v, i === g.length - 1 ? 2 : 1.15, 1.12 + 0.03*(i % 3), 1.2)); return { syl: S, breath: 0.05, loud: 1.9 }; }
  if (type === 'call') { add('h', pick(['e', 'a', 'o']), 3.2, 1.2, 1.2); S[0][3] = 1.3; return { syl: S, breath: P.breath, loud: 1.6 }; }   // « Éé ! » appel à un ami
  if (type === 'ouch') { add('', 'a', 1.3, 1.45, 1.3); add('', 'i', 2.2, 1.18, 1.1); return { syl: S, breath: 0.1, loud: 1.6 }; }   // « aïe ! »
  if (type === 'laugh') { const n = 3 + ((Math.random()*3) | 0); for (let i = 0; i < n; i++) add('h', 'a', 0.75, 1.18 - 0.07*i + rnd(-0.03, 0.03), 1.7 - 0.15*i); return { syl: S, breath: 0.55, loud: 1.1 }; }
  if (type === 'giggle') { const n = 5 + ((Math.random()*3) | 0); for (let i = 0; i < n; i++) add('h', i % 2 ? 'i' : 'e', 0.5, 1.25 + 0.1*(i % 2), 1.4); return { syl: S, breath: 0.5, loud: 1 }; }
  if (type === 'chant') { const n = 4 + ((Math.random()*3) | 0); for (let i = 0; i < n; i++) add('n', 'a', 1, i % 3 === 2 ? 1.26 : 1, 0.9); S[n - 1][2] = 2; return { syl: S, breath: 0.1, loud: 1 }; }   // comptine d'enfant : « na na na »
  if (type === 'hum') { const n = 4 + ((Math.random()*3) | 0); let k = (Math.random()*3) | 0; for (let i = 0; i < n; i++) { k = clamp(k + pick([-2, -1, -1, 0, 1, 1, 2]), 0, PENTA.length - 1); add('m', Math.random() < 0.6 ? 'o' : 'u', rnd(2.2, 3.6), 0.85*PENTA[k], 0.75); } S.hum = true; return { syl: S, breath: 0.03, loud: 0.7 }; }
  /* sigh : « hmm… » d'attente */ add('h', 'e', 3, 1.04, 0.6); add('m', 'u', 3.2, 0.92, 0.55); return { syl: S, breath: P.breath, loud: 0.7 };
}

export class PnjSons {
  /** ctx : { getTraffic, getHawkers, getPlayer, getFoot, getCamera, getMeteo, getAtmo } ; prof : profil de qualité (snV, snP) */
  constructor(sound, ambience, ctx, prof) {
    this.s = sound; this.c = sound.ctx; this.x = ctx; this.amb = ambience; this.prof = prof; this.on = false; this.hushed = false; this.ok = false;
    const q = new URLSearchParams(location.search).get('sonspnj'); this.urlMul = q === null || q === '' ? 1 : clamp(parseFloat(q), 0, 1.5); if (!isFinite(this.urlMul)) this.urlMul = 1;
    if (this.urlMul <= 0 || !this.c) return;
    const c = this.c; let vol = VOL_DEFAUT; try { const s = parseFloat(localStorage.getItem(KEY_VOL)); if (isFinite(s)) vol = clamp(s, 0, 1); } catch (e) { /* ignoré */ }
    this.vol = vol;
    // bus : gain -> filtre météo (étouffe les sons sous la pluie, le vent, la poussière) -> compresseur / limiteur -> master du jeu
    this.bus = c.createGain(); this.bus.gain.value = 0; this.wlp = c.createBiquadFilter(); this.wlp.type = 'lowpass'; this.wlp.frequency.value = 14000; this.wlp.Q.value = 0.5;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -20; this.comp.knee.value = 10; this.comp.ratio.value = 6; this.comp.attack.value = 0.006; this.comp.release.value = 0.25;
    this.bus.connect(this.wlp); this.wlp.connect(this.comp); this.comp.connect(sound.master);
    // 3 sources de bruit partagées par toutes les voix (une seule lecture chacune, pas une par voix)
    this.nz = [0, 1, 2].map(i => { const s = c.createBufferSource(); s.buffer = sound.noiseBuf; s.loop = true; s.start(0, i*0.61); const g = c.createGain(); g.gain.value = 1; s.connect(g); return g; });
    // formes d'onde des moteurs : voiture (douce), diesel (graves marqués), deux-temps (rêche)
    const wv = (n, f) => { const re = new Float32Array(n + 1), im = new Float32Array(n + 1); for (let k = 1; k <= n; k++) im[k] = f(k); return c.createPeriodicWave(re, im); };
    this.waves = [wv(16, k => (1/Math.pow(k, 1.18))*(k === 2 ? 1.35 : k === 3 ? 0.9 : 1)*(k % 2 === 0 ? 1 : 0.85)), wv(14, k => (k <= 6 ? 1/Math.pow(k, 0.8) : 0.4/k)*(k === 2 || k === 4 ? 1.25 : 1)), wv(22, k => (1/Math.pow(k, 0.9))*(k % 2 ? 1.15 : 0.7))];
    this.hornWave = sound.hornWave || wv(12, k => (k % 2 ? 1 : 0.55)/Math.pow(k, 0.95));
    const touch = matchMedia('(pointer:coarse)').matches, mk = touch ? 0.7 : 1;   // téléphone : moins de voix
    this.nV = Math.max(4, Math.round((prof.snV || 10)*mk)); this.nP = Math.max(3, Math.round((prof.snP || 6)*mk)); this.rV = R_VEH*(this.nV < 12 ? 0.85 : 1);
    this.veh = []; this.ped = []; this.shots = new Set(); this.t = 0; this.hornOk = 0; this.pickV = 0; this.pickP = 0; this.fr = 0; this.sidc = 100; this.nextWalk = 0; this.wT = 0; this.duck = 1; this.duckT = 0; this.L = null;
    this.st = { n: 0, ms: 0, avg: 0, max: 0, honks: 0, words: 0, steals: 0, nodes: 0, honkR: 0 };   // mesures
    this._best = []; this.ok = true; this.on = true;
    this.setVol(vol); const sl = document.getElementById('pnjVol'); if (sl) { sl.value = vol; sl.oninput = () => this.setVol(parseFloat(sl.value)); }
    if (ambience) ambience.pnj = this;
  }
  setVol(v) { this.vol = clamp(+v || 0, 0, 1); try { localStorage.setItem(KEY_VOL, String(this.vol)); } catch (e) { /* ignoré */ } this._bus(); }
  _bus() { if (!this.ok) return; const live = !this.hushed && this.s.on; this.bus.gain.setTargetAtTime(live ? this.vol*this.urlMul*this.duck : 0, this.c.currentTime, live ? 0.15 : 0.06); }
  hush(on) { if (!this.ok) return; this.hushed = on; this._bus(); }

  // ---------------- construction des voix (progressive : 1 par image, pas de à-coup au démarrage) ----------------
  _grow() {
    for (let k = 0; k < 1; k++) { if (this.veh.length < this.nV) this.veh.push(this._mkVeh(this.veh.length)); else if (this.ped.length < this.nP) this.ped.push(this._mkPed(this.ped.length)); else break; }
  }
  _mkVeh(i) {
    const c = this.c, g = (v) => { const n = c.createGain(); n.gain.value = v; return n; }, bq = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const o1 = c.createOscillator(), o2 = c.createOscillator(), o2g = g(0.7), lp = bq('lowpass', 500, 0.7), am = g(1), lfo = c.createOscillator(), lfoG = g(0.05), out = g(0), pan = c.createStereoPanner();
    o1.setPeriodicWave(this.waves[0]); o2.setPeriodicWave(this.waves[0]); lfo.frequency.value = 12; o1.connect(lp); o2.connect(o2g); o2g.connect(lp); lp.connect(am); am.connect(out); lfo.connect(lfoG); lfoG.connect(am.gain); out.connect(pan);
    const rb = bq('bandpass', 700, 0.6), rg = g(0), bb = bq('bandpass', 2100, 5), bg = g(0); this.nz[i % 3].connect(rb); rb.connect(rg); rg.connect(out); this.nz[(i + 1) % 3].connect(bb); bb.connect(bg); bg.connect(out);
    o1.start(); o2.start(); lfo.start(); this.st.nodes += 13;
    return { k: 'veh', i, o1, o2, lp, lfo, lfoG, am, out, pan, rb, rg, bb, bg, ag: null, state: 'idle', until: 0, pv: 0, acc: 0, lt: 0, rpm: 0.1, on: false, sd: 0 };
  }
  _mkPed(i) {
    const c = this.c, g = (v) => { const n = c.createGain(); n.gain.value = v; return n; }, bq = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 120; const sum = g(1), nbp = bq('bandpass', 1500, 0.8), nG = g(0), env = g(0), lp = bq('lowpass', 6000, 0.6), dg = g(0), pan = c.createStereoPanner();
    o.connect(sum); this.nz[i % 3].connect(nbp); nbp.connect(nG); nG.connect(sum);
    const F = [[700, 6, 1.7], [1100, 8, 1.0], [2400, 10, 0.55]].map(([f, q, gn]) => { const b = bq('bandpass', f, q), gg = g(gn); sum.connect(b); b.connect(gg); gg.connect(env); return b; });
    env.connect(lp); lp.connect(dg); dg.connect(pan); o.start(); this.st.nodes += 14;
    return { k: 'ped', i, o, nbp, nG, env, f1: F[0], f2: F[1], f3: F[2], lp, dg, pan, src: null, state: 'idle', until: 0, score: 0, lt: 0, on: false, sd: 0, kind: '', P: null, loud: 1 };
  }
  _conn(v, yes) { if (yes === v.on) return; v.on = yes; try { if (yes) v.pan.connect(this.bus); else v.pan.disconnect(); } catch (e) { /* ignoré */ } }

  // ---------------- écoute : position, direction et vitesse de celui qui écoute ----------------
  _listener() {
    const P = this.x.getPlayer && this.x.getPlayer(); if (!P) return null; const f = this.x.getFoot && this.x.getFoot(), cam = this.x.getCamera && this.x.getCamera(), L = this._L || (this._L = {});
    if (f && f.on) { L.x = f.x; L.z = f.z; L.vx = 0; L.vz = 0; } else { L.x = P.x; L.z = P.z; L.vx = P.vx || 0; L.vz = P.vz || 0; }
    let yaw = P.yaw || 0; if (cam && cam.matrixWorld) { const e = cam.matrixWorld.elements, fx = -e[8], fz = -e[10]; if (fx*fx + fz*fz > 1e-4) yaw = Math.atan2(fz, fx); }
    L.rx = -Math.sin(yaw); L.rz = Math.cos(yaw); return L;
  }
  _rl = { d: 0, pan: 0, rv: 0 };
  _rel2(L, x, z, vx, vz) { const R = this._rl, dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz) || 1, ux = dx/d, uz = dz/d; R.d = d; R.pan = clamp(ux*L.rx + uz*L.rz, -1, 1); R.rv = (vx - L.vx)*ux + (vz - L.vz)*uz; return R; }

  update(dt) {
    if (!this.ok || !this.on) return; const t0 = performance.now(), c = this.c, now = c.currentTime;
    if (!this.s.on) { if (!this._muted) { this._muted = true; this._bus(); } return; } else if (this._muted) { this._muted = false; this._bus(); }
    if (this.hushed) return; this.t += dt; this.fr++; this._grow();
    const L = this.L = this._listener(); if (!L) return;
    this.wT -= dt; if (this.wT <= 0) { this.wT = 0.5; this._weather(now); }
    this.pickV -= dt; if (this.pickV <= 0) { this.pickV = PAS_VEH; this._pickVeh(L, now); }
    this.pickP -= dt; if (this.pickP <= 0) { this.pickP = PAS_PED; this._scanPeds(L, now, PAS_PED); this._scanHawkers(L, now); }
    this._tickVeh(L, now); this._tickPed(L, now);
    const ms = performance.now() - t0, S = this.st; S.n++; S.ms += ms; S.avg += (ms - S.avg)*0.02; if (ms > S.max) S.max = ms;
  }
  /** météo : sous la pluie, l'orage, la poussière ou le vent fort les sons sont plus étouffés ; PNJ moins bavards la nuit et sous la pluie (voir _iv) ; voix de mission = les PNJ baissent */
  _weather(now) {
    const m = this.x.getMeteo && this.x.getMeteo(), cu = m && m.cur, rain = cu ? cu.rain || 0 : 0, storm = cu ? cu.storm || 0 : 0, dust = cu ? cu.dust || 0 : 0, wind = cu ? cu.wind || 0 : 0;
    this.rain = rain; this.storm = storm; const w = clamp(rain*0.8 + storm*0.4 + dust*0.5 + Math.max(0, wind - 0.5)*0.4, 0, 1); this.wlp.frequency.setTargetAtTime(lerp(14000, 2800, w), now, 1.0);
    const at = this.x.getAtmo && this.x.getAtmo(); this.night = at ? clamp(at.night || 0, 0, 1) : 0;
    let sp = false; try { sp = typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking; } catch (e) { /* ignoré */ }
    const du = sp ? 0.45 : 1; if (du !== this.duck) { this.duck = du; this._bus(); }   // une voix de client / de mission parle : les PNJ se font plus discrets
  }
  /** délai avant la prochaine prise de parole : plus long la nuit, sous la pluie, sous l'orage */
  _iv(a, b) { return rnd(a, b)*(1 + 2.2*(this.night || 0))*(1 + 1.4*(this.rain || 0) + 0.8*(this.storm || 0)); }

  // ---------------- moteurs : choix des N plus proches puis mise à jour de chaque voix ----------------
  _pickVeh(L, now) {
    const T = this.x.getTraffic && this.x.getTraffic(); if (!T || !T.agents) return; const R2 = this.rV*this.rV, N = this.nV, best = this._best; best.length = 0;
    for (const a of T.agents) {
      if (!a.piece || a.x === undefined) continue; const dx = a.x - L.x, dz = a.z - L.z, d2 = dx*dx + dz*dz; if (d2 > R2) continue; const key = d2*(a._sv ? 0.7 : 1);   // hystérésis : celui qui a déjà une voix la garde un peu plus longtemps
      if (best.length < N || key < best[best.length - 1][0]) { let i = best.length; while (i > 0 && best[i - 1][0] > key) i--; best.splice(i, 0, [key, a]); if (best.length > N) best.pop(); }
    }
    for (const v of this.veh) if (v.ag && v.state === 'on' && !best.some(b => b[1] === v.ag)) this._offVeh(v, now);
    for (const [, a] of best) {
      if (a._sv) continue; const v = this.veh.find(x => x.state === 'idle' && now >= x.until); if (!v) break; this._onVeh(v, a, now);
    }
  }
  _onVeh(v, a, now) {
    const K = VK[a.kind] || VK.sedan, id = a.uid | 0, c = this.c; v.ag = a; a._sv = v; v.state = 'on'; v.pv = a.v; v.acc = 0; v.lt = now; v.rpm = 0.1; v.fresh = true;
    v.sc = 0.90 + 0.20*hf(id, 1); v.lpk = 0.85 + 0.3*hf(id, 3); v.ph = hf(id, 4)*6.28; v.K = K; v.hcool = now + 2 + 6*hf(id, 5); v.sayT = 5 + 10*hf(id, 6);
    v.o1.setPeriodicWave(this.waves[K.w]); v.o2.setPeriodicWave(this.waves[K.w]); v.o2.detune.value = 4 + 9*hf(id, 2); v.lfo.type = K.lfo[0]; v.lfoG.gain.value = K.lfo[2]*(0.8 + 0.4*hf(id, 7));
    const crackle = K.w === 2; v.bb.frequency.value = crackle ? 900 + 500*hf(id, 8) : 1800 + 800*hf(id, 8); v.bb.Q.value = crackle ? 1.4 : 5; v.rb.frequency.value = 500 + 500*hf(id, 9);
    v.out.gain.cancelScheduledValues(now); v.out.gain.setValueAtTime(0, now); this._conn(v, true);
  }
  _offVeh(v, now) {   // fondu court puis la voix est libre
    v.state = 'out'; v.until = now + 0.14; if (v.ag) v.ag._sv = null; v.out.gain.cancelScheduledValues(now); v.out.gain.setTargetAtTime(0, now, 0.03);
  }
  _tickVeh(L, now) {
    const T = this.x.getTraffic && this.x.getTraffic(), n = this.veh.length;
    for (let j = 0; j < n; j++) {
      const v = this.veh[j];
      if (v.state === 'out') { if (now >= v.until) { v.ag = null; v.state = 'idle'; this._conn(v, false); } continue; }
      if (v.state !== 'on' || (v.i + this.fr) % 3) continue;   // chaque voix est mise à jour une image sur trois (~20 fois par seconde) : peu d'appels WebAudio
      const a = v.ag; if (!a || !a.piece || !T || !T.on) { this._offVeh(v, now); continue; }
      const dtv = Math.max(0.016, now - v.lt); v.lt = now; const K = v.K, R = this._rel2(L, a.x, a.z, a.v*Math.cos(a.ang), a.v*Math.sin(a.ang)), d = R.d;
      if (d > this.rV + 12) { this._offVeh(v, now); continue; }
      // accélération lissée (m/s²), rapport de boîte -> régime
      v.acc += ((a.v - v.pv)/dtv - v.acc)*0.35; v.pv = a.v; const thr = clamp(v.acc/3, -1, 1), g = K.gears; let gi = 0; while (gi < g.length - 1 && a.v > g[gi]) gi++;
      const low = gi ? g[gi - 1] : 0, fr = clamp((a.v - low)/(g[gi] - low), 0, 1.1); let rpm = a.v < 0.35 ? 0.1 : 0.22 + 0.62*fr + 0.1*Math.max(thr, 0); rpm += 0.025*Math.sin(this.t*3.1 + v.ph); rpm = clamp(rpm, 0.05, 1.05);
      const dop = C_SON/(C_SON + clamp(R.rv, -45, 45)), f = (K.lo + (K.hi - K.lo)*rpm)*v.sc*dop, tc = v.fresh ? 0.001 : 0.07;
      v.o1.frequency.setTargetAtTime(f, now, tc); v.o2.frequency.setTargetAtTime(f*1.003, now, tc);
      v.lp.frequency.setTargetAtTime(Math.max(240, (K.lp[0] + K.lp[1]*rpm + 260*Math.max(thr, 0))*v.lpk/(1 + d/55)), now, 0.1);
      v.lfo.frequency.setTargetAtTime(Math.min(K.lfo[3], Math.max(6, f*K.lfo[1])), now, 0.1);
      // volume : décroissance avec la distance, fondu vers le bord du rayon, plus fort en accélérant, plus discret à l'arrêt
      const prox = Math.pow(1/(1 + d/8), 1.35), edge = clamp((this.rV - d)/(this.rV*0.25), 0, 1), vol = BASE_VEH*K.v*prox*edge*(0.45 + 0.55*clamp(a.v/5, 0, 1))*(1 + 0.3*Math.max(thr, 0))*(thr < -0.4 ? 0.8 : 1);
      v.out.gain.setTargetAtTime(vol, now, v.fresh ? 0.05 : 0.09); v.pan.pan.setTargetAtTime(R.pan*0.9, now, 0.08);
      v.rg.gain.setTargetAtTime(Math.min(0.22, a.v*0.009)*(a.kind === 'truck' ? 1.4 : 1), now, 0.15);
      const dec = -v.acc, crack = K.w === 2;   // freinage : sifflement ; moto / katakatani : pétarade à la décélération
      let bgv = 0; if (crack) { if (dec > 1.2 && a.v > 3 && Math.random() < 0.3) bgv = 0.35 + 0.4*Math.random(); } else bgv = clamp((dec - 2.3)/4, 0, 1)*0.32*clamp(a.v/4, 0, 1);
      v.bg.gain.setTargetAtTime(bgv, now, crack ? 0.012 : 0.1);
      v.fresh = false;
      // klaxons à eux : coincé derrière un autre, ou gros freinage
      if (now > v.hcool) {
        if ((a.blocked > 4.5 && Math.random() < 0.004) || (dec > 5.5 && a.v > 3.5 && Math.random() < 0.15)) { this.honk(a, dec > 5.5 ? 1 : 2); this.st.honkR++; v.hcool = now + 14 + 18*Math.random(); }   // coincé longtemps derrière un autre / gros freinage : rare, jamais en rafale
      }
      // apprenti du sotrama : appelle les clients
      if (a.kind === 'sotrama') { v.sayT -= dtv; if (v.sayT <= 0) { v.sayT = this._iv(7, 16); if (a.v < 9 && d < R_PED*1.5) { this._sayApp(a); } } }
    }
  }

  // ---------------- klaxon d'un véhicule (une seule émission, effet Doppler à l'instant du klaxon) ----------------
  /** retourne true si le klaxon est pris en charge (même s'il n'est pas joué parce que trop loin ou trop de klaxons) */
  honk(a, n0) {
    if (!this.ok || !this.on || !a) return false; const L = this.L; if (!L) return false; if (this.hushed || !this.s.on) return true;
    const c = this.c, K = VK[a.kind] || VK.sedan, [f1, f2, dur, counts, v0] = K.hn, id = (a.uid | 0), n = n0 || counts[(Math.random()*counts.length) | 0];
    const R = this._rel2(L, a.x, a.z, a.v*Math.cos(a.ang), a.v*Math.sin(a.ang)), vol = 0.2*v0*Math.pow(1/(1 + R.d/14), 1.2); if (vol < 0.004 || this.shots.size >= MAX_KLAXONS || c.currentTime < this.hornOk) return true; this.hornOk = c.currentTime + 0.7;   // jamais deux klaxons à moins de 0,7 s
    const t0 = c.currentTime + 0.02, tone = 0.96 + 0.08*hf(id, 11), dop = C_SON/(C_SON + clamp(R.rv, -40, 40)), nodes = [];
    const pan = c.createStereoPanner(); pan.pan.value = R.pan; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(900, 3600/(1 + R.d/70)); const g = c.createGain(); g.gain.value = 0.0001; pan.connect(lp); lp.connect(g); g.connect(this.bus); nodes.push(pan, lp, g);
    let t = t0; const d1 = dur*(0.85 + 0.3*hf(id, 12));
    for (let k = 0; k < n; k++) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.setValueAtTime(vol*0.85, t + d1); g.gain.exponentialRampToValueAtTime(0.0001, t + d1 + 0.06); t += d1 + 0.06 + dur*0.45; }
    const total = t - t0 + 0.1; let last = null;
    for (const f of [f1, f2]) { if (!f) continue; const o = c.createOscillator(), og = c.createGain(); o.setPeriodicWave(this.hornWave); o.frequency.value = f*tone*dop; og.gain.value = 0.3; o.connect(og); og.connect(pan); o.start(t0); o.stop(t0 + total); nodes.push(o, og); last = o; }
    const shot = { nodes }; this.shots.add(shot); this.st.honks++; if (last) last.onended = () => { for (const nd of nodes) { try { nd.disconnect(); } catch (e) { /* ignoré */ } } this.shots.delete(shot); }; else this.shots.delete(shot);
    return true;
  }

  // ---------------- personnes : prises de parole naturelles ----------------
  _sn(pd) { return pd._sn || (pd._sn = { sid: ++this.sidc, next: this._iv(2, 20), m: pd.mode, T: 0, cross: false }); }
  _scanPeds(L, now, dt) {
    const T = this.x.getTraffic && this.x.getTraffic(); if (!T || !T.peds) return; const Rm = R_PED*1.5, R2 = Rm*Rm;
    for (const pd of T.peds) {
      const m = pd.mode; if (m === 'off' || m === 'hero') continue; const dx = pd.x - L.x, dz = pd.z - L.z, d2 = dx*dx + dz*dz; if (d2 > R2) continue;
      const S = this._sn(pd); const was = S.m; S.m = m;
      if (m === 'hit') { if (was !== 'hit') this._say(pd, 'ouch', pd.kind, S.sid); continue; }   // renversé : « aïe ! »
      if (m === 'chat' && pd.grp) { const G = pd.grp, sp = G.members[G.sp]; if (sp === pd) { if (G._snT === undefined || G.t < G._snT - 1e-3) { if (Math.random() < 0.8) { const ty = Math.random() < 0.1 ? (pd.kind === 'child' ? 'giggle' : 'laugh') : 'murmur'; this._say(pd, ty, pd.kind, S.sid, false, clamp(((G.next || 3) - G.t)*0.85, 0.8, 3.2)); } } G._snT = G.t; } continue; }   // tour de parole du groupe (js/pedestrians.js : G.sp = qui parle, G.next = durée du tour)
      if (m === 'cross') { if (!S.cross) { S.cross = true; if (Math.random() < 0.25) this._say(pd, 'call', pd.kind, S.sid, true); } continue; } else S.cross = false;
      S.next -= dt; if (S.next > 0) continue;
      if (m === 'vend') { this._say(pd, 'cry', pd.kind, S.sid, true); S.next = this._iv(4.5, 9); continue; }   // vendeuse à son étal
      if (m === 'walk') {   // marcheur : rarement, et jamais trop de monde à la fois
        S.next = this._iv(18, 45); if (!pd.moving || now < this.nextWalk) continue; this.nextWalk = now + 1.2; const kid = pd.kind === 'child';
        this._say(pd, kid ? pickW(['chant', 'giggle', 'greet'], [0.4, 0.4, 0.2]) : pickW(['hum', 'greet', 'call', 'murmur', 'laugh'], [0.3, 0.3, 0.12, 0.13, 0.15]), pd.kind, S.sid, false, 1.4); continue;
      }
      if (m === 'wait') { S.next = this._iv(8, 20); this._say(pd, pickW(['sigh', 'murmur', 'call'], [0.35, 0.4, 0.25]), pd.kind, S.sid, false, 1.5); continue; }
      if (m === 'plaza') { S.next = this._iv(5, 13); this._say(pd, Math.random() < 0.15 ? 'laugh' : 'murmur', pd.kind, S.sid, false, 2); continue; }
      S.next = this._iv(10, 25);
    }
  }
  _scanHawkers(L, now) {   // vendeuses du sotrama : elles crient quand leur bulle apparaît
    const H = this.x.getHawkers && this.x.getHawkers(); if (!H || !H.list) return;
    for (const h of H.list) { if (!h._sid) h._sid = ++this.sidc; const talk = h.showT >= 0; if (talk && !h._snSaid) { h._snSaid = true; this._say(h, 'cry', 'woman', h._sid, true); } else if (!talk) h._snSaid = false; }
  }
  /** une voix prend la parole : cherche une voix libre (ou vole celle d'un PNJ moins audible), programme la phrase sur l'horloge audio */
  _say(src, type, kind, sid, loud, T = 2) {
    const L = this.L; if (!L || !this.ok || !this.on || this.hushed || !this.s.on) return false; const c = this.c, now = c.currentTime;
    const R = this._rel2(L, src.x, src.z, 0, 0), d = R.d, Rmax = R_PED*(loud ? 1.5 : 1); if (d > Rmax) return false;
    const P0 = voiceOf(sid, kind), ph = phrase(type, P0, T), lo = ph.loud, score = Math.pow(1/(1 + d/3.5), 1.5)*lo;
    let v = this.ped.find(x => x.state === 'idle' && now >= x.until); let stole = false;
    if (!v) { let w = null; for (const x of this.ped) if (x.state === 'on' && x.src !== src && (!w || x.score < w.score)) w = x; if (w && score > 1.4*w.score && now - w.t0 > 0.35) { v = w; stole = true; } }
    if (!v) return false;
    if (v.src && v.src !== src && v.state === 'on') this.st.steals++;
    this._speak(v, src, ph, P0, kind, score, lo, now, stole); return true;
  }
  _speak(v, src, ph, P, kind, score, lo, now, stole) {
    const t0 = now + (stole ? 0.06 : 0.04);
    for (const p of [v.o.frequency, v.f1.frequency, v.f2.frequency, v.f3.frequency, v.nG.gain, v.nbp.frequency]) p.cancelScheduledValues(now);
    v.env.gain.cancelScheduledValues(now); v.env.gain.setValueAtTime(v.env.gain.value, now); v.env.gain.linearRampToValueAtTime(0, t0);
    v.src = src; v.P = P; v.kind = kind; v.state = 'on'; v.score = score; v.loud = lo; v.t0 = now; v.lt = now; v.fresh = true;
    // position / volume d'emblée (pas de glissement depuis l'ancien PNJ)
    const L = this.L, R = this._rel2(L, src.x, src.z, 0, 0); this._conn(v, true); const gv = this._pedGain(R.d, lo); v.dg.gain.cancelScheduledValues(now); v.dg.gain.setValueAtTime(gv, now); v.pan.pan.cancelScheduledValues(now); v.pan.pan.setValueAtTime(R.pan*0.9, now); v.lp.frequency.cancelScheduledValues(now); v.lp.frequency.setValueAtTime(clamp(7500/(1 + R.d/14), 1500, 7500), now);
    // programmation des syllabes
    let t = t0; const fsc = P.fs, S = ph.syl, n = S.length, base = 0.17/P.rate, hum = !!S.hum;
    const op = v.o.frequency, fq = [v.f1.frequency, v.f2.frequency, v.f3.frequency], ev = v.env.gain, ng = v.nG.gain, nf = v.nbp.frequency, brt = ph.breath;
    ev.setValueAtTime(0.0001, t); ng.setValueAtTime(brt*0.35, t); let lvl = 0.0001, f0p = 0;
    for (let i = 0; i < n; i++) {
      const [cs, vw, dm, pm, am, pause] = S[i], cn = CON[cs] || CON[''], dur = base*dm, cd = Math.min(cn[1], dur*0.5), amp = 0.3*am*P.amp*(i ? 1 : 0.9), vf = VOW[vw] || VOW.a;
      const fa = P.f0*pm*(hum ? 1 : 1), fb = fa*(hum ? 1 : (i === n - 1 ? 0.9 : 0.97));
      if (i === 0) { op.setValueAtTime(fa, t); fq.forEach((p, k) => p.setValueAtTime(vf[k]*fsc, t)); }
      else { op.linearRampToValueAtTime(fa, t + 0.025); fq.forEach((p, k) => p.linearRampToValueAtTime(vf[k]*fsc, t + Math.min(0.05, dur*0.4))); }
      if (hum) { op.linearRampToValueAtTime(fa*1.012, t + dur*0.35); op.linearRampToValueAtTime(fa*0.994, t + dur*0.7); }   // petit vibrato du fredonnement
      op.linearRampToValueAtTime(fb, t + dur);
      // enveloppe : creux de la consonne, voyelle, léger relâchement
      ev.setValueAtTime(lvl, t); if (cd > 0) { ev.linearRampToValueAtTime(amp*cn[2], t + 0.012); ev.linearRampToValueAtTime(amp, t + cd + 0.025); } else ev.linearRampToValueAtTime(amp, t + 0.03);
      lvl = pause ? 0.0001 : amp*0.18; ev.linearRampToValueAtTime(lvl, t + dur);
      // bruit : bouffée de la consonne, puis souffle de la voix
      if (cn[3] > 0) { nf.setValueAtTime(cn[0], t); ng.setValueAtTime(brt*0.35, t); ng.linearRampToValueAtTime(cn[3]*0.55*P.amp, t + 0.006); ng.linearRampToValueAtTime(brt*0.35, t + cd + 0.01); } else if (i === 0 || brt > 0.3) { ng.linearRampToValueAtTime(brt*0.35, t + 0.01); }
      t += dur + (pause ? pause : 0.012);
    }
    ev.linearRampToValueAtTime(0, t + 0.04); ng.linearRampToValueAtTime(0, t + 0.04); v.until = t + 0.08; v.dur = t - t0;
  }
  _pedGain(d, lo) { const R = R_PED*1.5; return BASE_PED*Math.pow(1/(1 + d/3.5), 1.5)*clamp((R - d)/(R*0.25), 0, 1)*Math.min(1.5, 0.75 + 0.25*lo); }
  _tickPed(L, now) {
    for (const v of this.ped) {
      if (v.state === 'idle') continue;
      if (v.state === 'out') { if (now >= v.until) { v.state = 'idle'; v.until = 0; this._conn(v, false); } continue; }
      if (now >= v.until) { v.state = 'out'; v.until = now + 0.25; v.src = null; continue; }   // phrase finie
      if ((v.i + this.fr) % 2) continue; const s = v.src, md = s && s.mode; if (!s || md === 'off' || md === 'hero' || s.piece === null) { v.env.gain.cancelScheduledValues(now); v.env.gain.setTargetAtTime(0, now, 0.03); v.until = now + 0.2; v.state = 'out'; v.src = null; continue; }
      const R = this._rel2(L, s.x, s.z, 0, 0); v.score = Math.pow(1/(1 + R.d/3.5), 1.5)*v.loud; v.dg.gain.setTargetAtTime(this._pedGain(R.d, v.loud), now, 0.08); v.pan.pan.setTargetAtTime(R.pan*0.9, now, 0.08); v.lp.frequency.setTargetAtTime(clamp(7500/(1 + R.d/14), 1500, 7500), now, 0.15);
      if (R.d > R_PED*1.7) { v.env.gain.cancelScheduledValues(now); v.env.gain.setTargetAtTime(0, now, 0.04); v.until = now + 0.2; v.state = 'out'; v.src = null; }
    }
  }
  /** PNJ dont la voix est à elle (apprenti de sotrama...) : on passe par la même voix partagée */
  _sayApp(a) { return this._say(a, 'apprenti', 'apprenti', ((a.uid | 0)*7 + 3), true); }

  /** photographie pour les mesures (?debug) */
  snap() {
    const L = this.L; const vs = this.veh.filter(v => v.state === 'on').map(v => ({ kind: v.ag && v.ag.kind, uid: v.ag && v.ag.uid, f: +v.o1.frequency.value.toFixed(1), g: +v.out.gain.value.toFixed(4), pan: +v.pan.pan.value.toFixed(2), d: L && v.ag ? +Math.hypot(v.ag.x - L.x, v.ag.z - L.z).toFixed(1) : null, lp: +v.lp.frequency.value.toFixed(0) }));
    const ps = this.ped.filter(v => v.state !== 'idle').map(v => ({ kind: v.kind, f0: v.P && +v.P.f0.toFixed(0), g: +v.dg.gain.value.toFixed(4), pan: +v.pan.pan.value.toFixed(2), env: +v.env.gain.value.toFixed(3) }));
    const { n, ms, avg, max, honks, steals, nodes, honkR } = this.st; return { veh: vs, ped: ps, nV: this.nV, nP: this.nP, built: [this.veh.length, this.ped.length], shots: this.shots.size, cpu: { n, avgMs: +(ms/Math.max(1, n)).toFixed(4), emaMs: +avg.toFixed(4), maxMs: +max.toFixed(3) }, honks, honkR, steals, nodes, bus: +this.bus.gain.value.toFixed(3), wlp: +this.wlp.frequency.value.toFixed(0) };
  }
}
