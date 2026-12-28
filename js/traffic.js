// AI traffic: IDM car-following on the lane graph, curve slow-down, junction conflict rules, traffic lights, motorbike weaving, pedestrians. Everything is instanced.
import * as THREE from 'three';
import { KINDS } from './vehicles.js';
import { install } from './traffic_extras.js';
import { installRules } from './traffic_rules.js';

const MIX_BIG = { moto: 33, sedan: 17, taxi: 14, sotrama: 15, suv: 7, pickup: 5, truck: 4, tricycle: 3 };
const MIX_SMALL = { moto: 52, sedan: 14, taxi: 8, sotrama: 4, suv: 4, pickup: 5, truck: 2, tricycle: 11 };
const PAR = { moto: [3.4, 4.0, 0.7, 1.0, 0.95, 1.35, 3.2], sedan: [2.2, 3.0, 1.3, 2.0, 0.85, 1.25, 2.4], taxi: [2.4, 3.2, 1.1, 1.8, 1.0, 1.4, 2.6], suv: [2.1, 3.0, 1.3, 2.2, 0.85, 1.2, 2.4],
  pickup: [1.8, 3.0, 1.4, 2.2, 0.8, 1.1, 2.2], sotrama: [1.7, 3.0, 1.2, 2.0, 0.9, 1.25, 2.3], truck: [1.0, 2.5, 1.8, 3.0, 0.65, 0.9, 1.8], tricycle: [1.2, 3.0, 1.2, 1.5, 0.5, 0.75, 2.0] };
const DENS = [0.8, 1.3, 5.5, 8.0, 11.0, 11.0];             // vehicles / km / lane by road rank (0 unclassified .. 5 trunk)
const TRIM = 6.0, DS = 2.5;
const PATIENCE_CROIS = 6, PATIENCE_SORTIE = 8;   // secondes d'attente à la ligne avant de s'insérer malgré un croisement en cours / une sortie encombrée
// Feux « à la demande » (2 phases) : l'axe principal reste vert tant que personne n'attend sur l'axe secondaire ; l'axe secondaire passe dès qu'un véhicule (ou le joueur) attend, après le vert minimum du principal, et rend la main quand sa file est écoulée. Orange 3 s et tout rouge : voir data/feux_choisis.json. ?feuxfixes = ancien plan à durées fixes (champ vert / cycle)
const FEU_G_MIN = [22, 7], FEU_G_MAX2 = 12, FEU_GAP = 3.5, FEU_DEM = 55;   // [vert mini principal, vert mini secondaire] (s) ; vert maxi secondaire ; trou (s) sans véhicule avant de rendre la main ; distance (m) à la ligne où un véhicule compte comme « en attente »
const QUEUE_VL = 0.4, QUEUE_V = 4, QUEUE_S0 = 0.5;   // départ de file (dans l'IDM) : dès que le véhicule de devant roule, le suiveur réduit sa distance d'arrêt s0 : ~1 s entre deux départs au lieu de ~2 s ; vitesse mini du véhicule de devant, vitesse maxi du suiveur, facteur sur la distance d'arrêt s0
const FEU_LIBRE = [1.5, 3];   // à un feu vert, un véhicule refusé par les règles du carrefour (hors feu) depuis 1,5 s ignore les arrêtés / sorties encombrées, depuis 3 s aussi les croisements en cours
const PED_S = 14;   // un piéton qui ne traverse pas (au bord de la route, groupe qui discute) et qui bloque un véhicule depuis PED_S s est replacé ailleurs (jamais à moins de 35 m du joueur)
const DL_S = 8, DL_GHOST = 5;   // détecteur d'interblocage : un cycle d'attente (A attend B ... attend A) dont un membre est arrêté depuis DL_S s : le plus ancien passe « en fantôme » (sans attendre leader / garde / carrefour, jamais le feu rouge) pendant DL_GHOST s
const LIBRE_1 = 5, LIBRE_2 = 9;   // anti-interblocage : un véhicule à la ligne bloqué par les règles du carrefour depuis LIBRE_1 s cumulées (hw, hors feu rouge) ignore les réservations, les priorités et les sorties encombrées (jamais le feu rouge, ni un véhicule physiquement dans son chemin) ; depuis LIBRE_2 s il passe aussi malgré un croisement en cours
const STUCK_PRES = 70, STUCK_LOIN = 30;   // secondes d'arrêt avant qu'un véhicule bloqué soit replacé ailleurs : 70 s près du joueur (une file au feu rouge dure jusqu'à ~35 s : jamais de disparition visible), 30 s au loin
const rnd = (a, b) => a + Math.random()*(b - a);
const pickW = (mix) => { const ks = Object.keys(mix); let t = 0; for (const k of ks) t += mix[k]; let r = Math.random()*t; for (const k of ks) { r -= mix[k]; if (r <= 0) return k; } return ks[0]; };

class Piece {
  constructor(key, xy, edge, conn) { this.key = key; this.xy = xy; this.edge = edge; this.conn = conn; this.agents = []; const n = xy.length/2; this.n = n; this.cum = new Float32Array(n); this.ang = new Float32Array(n); let a0 = 0;
    for (let i = 1; i < n; i++) { const dx = xy[i*2] - xy[i*2 - 2], dz = xy[i*2 + 1] - xy[i*2 - 1]; this.cum[i] = this.cum[i - 1] + Math.hypot(dx, dz); let a = Math.atan2(dz, dx); if (i > 1) { while (a - a0 > Math.PI) a -= 2*Math.PI; while (a - a0 < -Math.PI) a += 2*Math.PI; } this.ang[i] = a; a0 = a; }
    this.ang[0] = n > 1 ? this.ang[1] : 0; this.L = this.cum[n - 1]; const tr = Math.min(TRIM, 0.3*this.L); this.a = conn ? 0 : tr; this.b = conn ? this.L : this.L - tr;
    this.vc = new Float32Array(n).fill(45); for (let i = 1; i < n - 1; i++) { const ds = Math.max(this.cum[i + 1] - this.cum[i - 1], 1e-3) * 0.5; this.vc[i] = Math.min(45, Math.max(2.5, Math.sqrt(2.4/Math.max(Math.abs(this.ang[i + 1] - this.ang[i - 1])/(2*ds), 1e-3)))); }
    for (let k = 0; k < 2; k++) for (let i = 1; i < n - 1; i++) this.vc[i] = (this.vc[i - 1] + this.vc[i]*2 + this.vc[i + 1])/4;
    this.limit = 14; this.rank = 0; this.node = -1; this.nl = 1; this.lane = 0; this.par = -1; this.mid = [xy[(n >> 1)*2], xy[(n >> 1)*2 + 1]]; }
  at(s) { s = Math.min(Math.max(s, 0), this.L); let lo = 0, hi = this.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; }
    const f = (s - this.cum[lo])/Math.max(this.cum[hi] - this.cum[lo], 1e-6), xy = this.xy; return { x: xy[lo*2] + f*(xy[hi*2] - xy[lo*2]), z: xy[lo*2 + 1] + f*(xy[hi*2 + 1] - xy[lo*2 + 1]), ang: this.ang[lo] + f*(this.ang[hi] - this.ang[lo]), i: lo, f }; }
  vAhead(s, H, k) { let v = 99; const i0 = this.idx(s), i1 = this.idx(Math.min(this.L, s + H)); for (let i = i0; i <= i1 && i < this.n; i++) v = Math.min(v, Math.sqrt((this.vc[i]*k)**2)); return v; }
  idx(s) { let lo = 0, hi = this.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; } return lo; }
}

export class Traffic {
  constructor(scene, world, graph, models, prof) { this.scene = scene; this.world = world; this.g = graph; this.models = models; this.prof = prof; this.agents = []; this.pieces = new Map(); this.nodeState = new Map(); this.confl = new Map(); this.confZ = new Map(); this.t = 0; this.night = 0; this.player = null; this.density = 0.7; this.count = 0; this.renderR = 360; this.rr = 0; this.furnT = 0; this.furnPos = [1e9, 1e9]; this.on = false; }
  async init() { this._buildSignals(); this._buildMeshes(); this._buildFurniture(); this._buildPeds(); this.world.onTilesChanged = (f => () => { f && f(); this.furnT = 0; })(this.world.onTilesChanged); }
  rebind(scene, world, prof) { this.scene = scene; this.world = world; this.prof = prof; this.off(); this._buildMeshes(); this._buildFurniture(); this._buildPeds(); if (this.player) this.start({ x: this.player.x, z: this.player.z }, this.density, this.player); }
  off() { for (const o of this.objs || []) { this.scene.remove(o); } this.objs = []; }
  // ---------- pieces ----------
  edgePiece(id) {
    let p = this.pieces.get('e' + id); if (p) return p; const e = this.g.edges[id], xy = new Float32Array(e.n*2); for (let i = 0; i < e.n; i++) { xy[i*2] = this.g.px(e, i); xy[i*2 + 1] = this.g.pz(e, i); }
    p = new Piece('e' + id, xy, id, null); p.limit = e.limit/3.6; p.rank = e.rank; p.node = e.to; p.nl = e.nl; p.lane = e.lane; p.par = e.par; p.bridge = e.bridge === 1; this.pieces.set(p.key, p); return p;
  }
  /** distance (m) du centre de la voie jusqu'au bord droit du tablier (là où le sol tombe), sondée tous les 0,5 m ; 0 si le tablier n'est pas chargé */
  _deckEdge(ag) {
    const W = this.world, q = ag.piece.at(ag.s), dk = W.deckAt(q.x, q.z, 0, 1e9); if (dk === null) return 0; const sn = Math.sin(q.ang), cs = Math.cos(q.ang); let d = 1.5;
    for (; d < 9; d += 0.5) { const y = W.ground(q.x - sn*d, q.z + cs*d, dk); if (y === null || y < dk - 0.6) break; }
    return d - 0.5;
  }
  connPiece(A, B) {
    const key = 'c' + A.edge + '_' + B.edge; let p = this.pieces.get(key); if (p) return p; const a = A.at(A.b), b = B.at(B.a), d = Math.hypot(b.x - a.x, b.z - a.z), h = Math.max(1.5, 0.5*d + 0.5);
    const c1 = [a.x + h*Math.cos(a.ang), a.z + h*Math.sin(a.ang)], c2 = [b.x - h*Math.cos(b.ang), b.z - h*Math.sin(b.ang)], xy = new Float32Array(26);
    for (let i = 0; i < 13; i++) { const t = i/12, u = 1 - t; xy[i*2] = u*u*u*a.x + 3*u*u*t*c1[0] + 3*u*t*t*c2[0] + t*t*t*b.x; xy[i*2 + 1] = u*u*u*a.z + 3*u*u*t*c1[1] + 3*u*t*t*c2[1] + t*t*t*b.z; }
    p = new Piece(key, xy, null, [A.edge, B.edge]); p.limit = Math.min(A.limit, B.limit); p.rank = A.rank; p.node = this.g.edges[A.edge].to; this.pieces.set(key, p); return p;
  }
  conflict(c1, c2) { const k = c1.key < c2.key ? c1.key + '|' + c2.key : c2.key + '|' + c1.key; let r = this.confl.get(k); if (r === undefined) { r = false; for (let i = 0; i < c1.n && !r; i++) for (let j = 0; j < c2.n; j++) if ((c1.xy[i*2] - c2.xy[j*2])**2 + (c1.xy[i*2 + 1] - c2.xy[j*2 + 1])**2 < 5.8) { r = true; break; } this.confl.set(k, r); } return r; }
  /** où (abscisses curvilignes sur c2) la trajectoire c2 passe à moins de 2,4 m de c1 : [début, fin] ou null (mémorisé) ; sert à lâcher un croisement dès que le véhicule en conflit l'a dépassé */
  conflictZone(c1, c2) { const k = c1.key + '>' + c2.key; let r = this.confZ.get(k); if (r !== undefined) return r; r = null;
    for (let j = 0; j < c2.n; j++) for (let i = 0; i < c1.n; i++) if ((c1.xy[i*2] - c2.xy[j*2])**2 + (c1.xy[i*2 + 1] - c2.xy[j*2 + 1])**2 < 5.8) { r = r ? [Math.min(r[0], c2.cum[j]), Math.max(r[1], c2.cum[j])] : [c2.cum[j], c2.cum[j]]; break; }
    this.confZ.set(k, r); return r; }
  /** conflit encore « vivant » entre le mouvement conn (qui veut entrer) et le mouvement pk déjà engagé : faux si tous les véhicules de pk ont déjà dépassé la zone commune */
  conflictLive(conn, pk) { if (!this.conflict(conn, pk)) return false; const z = this.conflictZone(conn, pk); if (!z) return true; if (!pk.agents.length) return false; for (const o of pk.agents) if (o.s - o.len*0.5 < z[1] + 1.0) return true; return false; }
  // ---------- signals ----------
  _buildSignals() { if (this.sigDyn === undefined) this.sigDyn = !/[?&]feuxfixes/.test(typeof location !== 'undefined' ? location.search : ''); this.sig = new Map(); this.edgeSig = new Map(); this._grpRt = new Map(); for (const s of this.g.signals) { this.sig.set(s.node, s); s.phases.forEach((ph, pi) => ph.edges.forEach(e => this.edgeSig.set(e, [s.node, pi])));
      s.dyn = this.sigDyn !== false && s.phases.length === 2; if (!s.dyn) continue; s.main = s.phases[0].green >= s.phases[1].green ? 0 : 1; let r = this._grpRt.get(s.grp); if (!r) this._grpRt.set(s.grp, r = { role: 0, st: 'G', t0: this.t - Math.random()*10, dem: [0, 0], lastOwn: this.t, nodes: [] }); r.nodes.push(s); s.rt = r; } }
  /** état d'un feu « à la demande » : r.role = axe au vert (0 principal, 1 secondaire), r.st = G / A (orange) / R (tout rouge) */
  _swNow(r) { const t = this.t, el = t - r.t0, other = 1 - r.role, own = r.dem[r.role];
    if (r.dem[other]) { const minG = own ? FEU_G_MIN[r.role] : 4; return r.role === 0 ? el >= minG : el >= minG && ((!own && t - r.lastOwn > FEU_GAP) || el >= FEU_G_MAX2); }
    return r.role === 1 && el >= FEU_G_MIN[1] && !own && t - r.lastOwn > FEU_GAP; }
  _sigDemand(r) { const pl = this.player; r.dem[0] = r.dem[1] = 0;
    for (const s of r.nodes) for (let role = 0; role < 2; role++) { if (r.dem[role]) continue; const ph = role === 0 ? s.main : 1 - s.main;
      for (const e of s.phases[ph].edges) { const P = this.pieces.get('e' + e); if (!P) continue; for (const o of P.agents) if (P.b - o.s < FEU_DEM) { r.dem[role] = 1; break; } if (r.dem[role]) break; }
      if (!r.dem[role] && pl && pl.y < 5000) for (const a of s.approaches) if (a.phase === ph) { const al = (a.stop[0] - pl.x)*a.T[0] + (a.stop[1] - pl.z)*a.T[1], la = (a.stop[0] - pl.x)*(-a.T[1]) + (a.stop[1] - pl.z)*a.T[0]; if (al > -4 && al < 45 && Math.abs(la) < 7) { r.dem[role] = 1; break; } } } }
  _sigRun(dt) { if (!this._grpRt || !this._grpRt.size) return; this._sd = (this._sd || 0) + dt; const scan = this._sd >= 0.25; if (scan) this._sd = 0;
    for (const r of this._grpRt.values()) { if (scan) this._sigDemand(r); const t = this.t, el = t - r.t0, s0 = r.nodes[0];
      if (r.st === 'G') { if (r.dem[r.role]) r.lastOwn = t; if (this._swNow(r)) { r.st = 'A'; r.t0 = t; } }
      else if (r.st === 'A') { if (el >= s0.phases[0].amber) { r.st = 'R'; r.t0 = t; } }
      else if (el >= (s0.rouge ?? 1)) { r.role = 1 - r.role; r.st = 'G'; r.t0 = t; r.lastOwn = t; } } }
  _dynState(sg, phase, ahead) { const r = sg.rt, role = phase === sg.main ? 0 : 1; if (!ahead) return r.st === 'R' ? 'R' : r.role === role ? r.st : 'R';
    let st = r.st, rl = r.role, ago = this.t - r.t0, rem = ahead; const am = sg.phases[0].amber, ro = sg.rouge ?? 1;   // projection : le feu garde son état sauf si un changement est déjà demandé
    if (st === 'G') { let w = null; if (r.dem[1 - rl]) { const minG = r.dem[rl] ? FEU_G_MIN[rl] : 4; w = Math.max(0, minG - ago); } if (w === null || w >= rem) return rl === role ? 'G' : 'R'; rem -= w; st = 'A'; ago = 0; }
    if (st === 'A') { const left = am - ago; if (rem < left) return rl === role ? 'A' : 'R'; rem -= left; st = 'R'; ago = 0; }
    if (st === 'R') { const left = ro - ago; if (rem < left) return 'R'; rl = 1 - rl; }
    return rl === role ? 'G' : 'R'; }
  sigState(node, phase, ahead = 0) { const sg = this.sig.get(node); if (sg.dyn) return this._dynState(sg, phase, ahead); /* sg.rouge = tout rouge de dégagement après chaque orange (s) */ let t = (this.t + ahead + sg.offset) % sg.cycle; for (let pi = 0; pi < sg.phases.length; pi++) { const ph = sg.phases[pi]; if (t < ph.green) return pi === phase ? 'G' : 'R'; t -= ph.green; if (t < ph.amber) return pi === phase ? 'A' : 'R'; t -= ph.amber; if (t < sg.rouge) return 'R'; t -= sg.rouge; } return 'R'; }
  // ---------- node access ----------
  ns(node) { let s = this.nodeState.get(node); if (!s) this.nodeState.set(node, s = { act: new Map() }); return s; }
  canEnter(ag, A, conn, B) {
    let sgn = this.edgeSig.get(A.edge); if (sgn && this.sigAct && !this.sigAct.has(sgn[0])) sgn = undefined; if (ag._ghost > this.t) { if (sgn && this.sigState(sgn[0], sgn[1]) === 'R') { ag._why = 'feu-R'; ag._wtg = null; return false; } return true; }
    const st = this.ns(A.node), hw = ag.hw || 0, l1 = hw > (sgn ? FEU_LIBRE[0] : LIBRE_1), l2 = hw > (sgn ? FEU_LIBRE[1] : LIBRE_2), imp = (ag.wE || 0) > 6 || l1; if (!imp && !this.ruleClear(ag, A, conn)) { ag._why = 'ruleClear'; ag._wtg = null; return false; }
    { const wq = st.wq, fresh = wq && this.t - wq.t < 0.6 && wq.ag !== ag && wq.ag.piece === wq.P;   // un véhicule qui attend depuis longtemps a réservé son passage : les arrivants en conflit le laissent passer
      if (!l1 && !sgn && fresh && conn.key !== wq.k && (ag.wE || 0) <= wq.w && this.conflict(conn, this.pieces.get(wq.k))) { ag._why = 'wq'; ag._wtg = wq.ag; return false; }
      if (imp && !sgn && (!fresh || ag.wE > wq.w) && B.agents.every(o => o.s >= B.a + 3.5 + ag.len)) st.wq = { ag, P: A, k: conn.key, t: this.t, w: ag.wE }; }   // STOP / cédez le passage ; après 6 s d'attente le véhicule force le passage (comme à Bamako), sans ignorer les véhicules déjà dans le carrefour
    if (sgn) { const ls = this.sigState(sgn[0], sgn[1]); if (ls === 'R' || (ls === 'A' && (A.b - ag.s) > ag.v*ag.v/7 + 1)) { ag._why = 'feu-' + ls; ag._wtg = null; return false; } }
    const w2 = ag.wE || 0;   // patience : après PATIENCE_CROIS s d'attente à la ligne le véhicule s'insère malgré un croisement en cours, après PATIENCE_SORTIE s malgré une sortie encombrée (jamais au rouge) : plus d'interblocage de carrefour
    if (w2 < PATIENCE_CROIS && !l2) for (const [k, rec] of st.act) { if (rec.n <= 0 || k === conn.key || rec.from === A.edge) continue; if (this.t - rec.t < 7 && this.conflictLive(conn, this.pieces.get(k))) { if (l1) { const pk = this.pieces.get(k); if (pk.agents.every(o => o.v < 0.3)) continue; } ag._why = 'conflit'; ag._wtg = this.pieces.get(k); return false; } }
    for (const o of B.agents) { if (o === ag) continue; if ((w2 < PATIENCE_SORTIE && !l1 && o.s < B.a + 3.5 + ag.len) || (o.s < B.a + 1.5 + ag.len*0.5 && o.v < 0.3)) { ag._why = 'sortie-pleine'; ag._wtg = o; return false; } }   // même en patience, jamais sur un véhicule arrêté juste à la sortie
    if (!sgn && !imp) for (const ei of this.g.inn.get(A.node) || []) { if (ei === A.edge) continue; if (this.g.edges[ei].rank > A.rank) { const Q = this.pieces.get('e' + ei); if (Q) for (const o of Q.agents) { const d = Q.b - o.s; if (d < 24 && o.v > 1.2 && d/o.v < 3.2 && (!o.next[0] || o.next[0].edge !== null || this.conflict(conn, o.next[0]))) { ag._why = 'prioritaire'; ag._wtg = o; return false; } } } }   // le prioritaire n'arrête que s'il arrive dans moins de 3,2 s ET si son mouvement croise le nôtre
    ag._why = null; return true;
  }
  acquire(ag, A, conn) { const st = this.ns(A.node); let r = st.act.get(conn.key); if (!r) st.act.set(conn.key, r = { n: 0, t: 0, from: A.edge }); r.n++; r.t = this.t; ag.hold = [A.node, conn.key]; }
  release(ag) { if (!ag.hold) return; const r = this.ns(ag.hold[0]).act.get(ag.hold[1]); if (r) r.n = Math.max(0, r.n - 1); ag.hold = null; }
  // ---------- routing ----------
  choose(A, ag) {
    const g = this.g, node = A.node, Ae = g.edges[A.edge]; let outs = (g.out.get(node) || []).filter(ei => !g.edges[ei].noCar); if (!outs.length) return -1; { const o2 = outs.filter(ei => g.edges[ei].from !== g.edges[ei].to || g.edges[ei].len > 40); if (o2.length) outs = o2; }   // jamais une petite boucle qui revient sur son propre nœud (le véhicule serait son propre obstacle) si une autre sortie existe
     const a_end = A.at(A.b).ang, groups = new Map();   // jamais sur une voie privée / zone militaire (noCar)
    for (const ei of outs) { const e = g.edges[ei], k = e.road*2 + (e.dir > 0 ? 1 : 0); (groups.get(k) || groups.set(k, []).get(k)).push(ei); }
    const cand = []; for (const lanes of groups.values()) { const e0 = g.edges[lanes[0]]; if (e0.road === Ae.road && e0.dir !== Ae.dir && groups.size > 1) continue; const P0 = this.edgePiece(lanes[0]); let d = Math.abs(((P0.at(P0.a).ang - a_end + Math.PI) % (2*Math.PI) + 2*Math.PI) % (2*Math.PI) - Math.PI);
      cand.push([(e0.rank === Ae.rank ? 3 : e0.rank > Ae.rank ? 1.6 : 1)*(d < 0.45 ? 1.5 : d < 1.4 ? 1 : d < 2.2 ? 0.6 : 0.05), lanes, d > 2.6]); }
    if (cand.length > 1 && cand.some(c => !c[2])) for (const c of cand) if (c[2]) c[0] = 0;   // demi-tour sur une autre route (> 150°) : jamais si une autre direction existe (OSM : 10 restrictions « no_u_turn » aux ouvertures de terre-plein)
    if (!cand.length) return outs[0]; let t = 0; for (const c of cand) t += c[0]; let r = Math.random()*t, sel = cand[0][1]; for (const c of cand) { r -= c[0]; if (r <= 0) { sel = c[1]; break; } }
    if (sel.length === 2) { const pick = Ae.nl === 2 ? Ae.lane : (Math.random() < (['taxi', 'moto', 'sedan', 'suv'].includes(ag.kind) ? 0.45 : 0.75) ? 0 : 1); return sel[pick] ?? sel[0]; } return sel[0];
  }
  plan(ag) { while (ag.next.length < 2) { const last = ag.next.length ? ag.next[ag.next.length - 1] : ag.piece; if (last.edge === null) return; const ei = this.choose(last, ag); if (ei < 0) return; const B = this.edgePiece(ei); ag.next.push(this.connPiece(last, B), B); } }
  /** sens du virage d'un tronçon de croisement : -1 gauche, +1 droite, 0 tout droit (angle croissant = vers la droite) */
  turnOf(p) { if (p._turn === undefined) { let d = 0; if (p.conn) { d = p.at(p.b).ang - p.at(p.a).ang; d = Math.atan2(Math.sin(d), Math.cos(d)); } p._turn = Math.abs(d) < 0.4 ? 0 : d > 0 ? 1 : -1; } return p._turn; }
  /** clignotant à afficher pour un véhicule : dans le virage, ou dans les 45 derniers mètres avant */
  signalOf(ag) { const P = ag.piece; if (P.conn) return this.turnOf(P); const nx = ag.next[0]; return nx && nx.conn && P.b - ag.s < 45 ? this.turnOf(nx) : 0; }
  // ---------- spawn ----------
  start(center, density, player) {
    this.player = player; this.density = density; this.on = true; for (const a of this.agents) this.detach(a); this.agents.length = 0; this.nodeState.clear(); for (const p of this.pieces.values()) p.agents.length = 0;
    const n = Math.round(this.prof.traffic*density); for (let i = 0; i < n; i++) { const k = pickW(Math.random() < 0.55 ? MIX_BIG : MIX_SMALL), ag = this._newAgent(k); this.agents.push(ag); if (!this.place(ag, center.x, center.z, 30, 520, true)) this.detach(ag); }
    this.agents = this.agents.filter(a => a.piece); this.count = this.agents.length; this._initPeds(center);
  }
  _newAgent(kind) { const K = this.models.kinds[kind], p = PAR[kind]; return { uid: (this._uidc = (this._uidc || 0) + 1), kind, K, len: K.len, a: p[0], b: p[1], T: p[2], s0: p[3], fv: Math.min(rnd(p[4], p[5]), kind === 'moto' ? 1.05 : 1.0),   /* respect des limitations de vitesse */ alat: p[6], piece: null, s: 0, v: 0, lat: 0, latT: 0, latTimer: rnd(1, 6), next: [], hold: null, stuck: 0, blocked: 0, vlT: 0, vlP: null, vcache: 99, wang: rnd(0, 6.28), steer: 0, roll: 0, pitch: 0, y: null, x: 0, z: 0, ang: 0, color: null, wheelR: K.wheels[0].r, slot: -1 }; }
  detach(ag) { if (ag.piece) { const i = ag.piece.agents.indexOf(ag); if (i >= 0) ag.piece.agents.splice(i, 1); } if (ag.hold) this.release(ag); ag.piece = null; }
  place(ag, cx, cz, rmin, rmax, initial = false) {
    const g = this.g, cell = 24, r = Math.ceil(rmax/cell), ids = new Set(); const ci = Math.floor(cx/cell), cj = Math.floor(cz/cell);
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) { const a = g.grid.get(i*100000 + j); if (a) for (const id of a) ids.add(id); }
    const c = []; let tot = 0; for (const id of ids) { const e = g.edges[id]; if (e.len < 25 || e.noCar) continue; const mx = g.px(e, e.n >> 1) - cx, mz = g.pz(e, e.n >> 1) - cz, d = Math.hypot(mx, mz); if (d < rmin || d > rmax) continue; const w = e.len*DENS[e.rank]*(e.nl === 2 ? 0.5 : 1); tot += w; c.push([id, w]); }
    for (let tr = 0; tr < 40 && tot > 0; tr++) { let q = Math.random()*tot, id = c[0][0]; for (const [i, w] of c) { q -= w; if (q <= 0) { id = i; break; } } const P = this.edgePiece(id); if (P.b - P.a < 10) continue; const s = rnd(P.a, P.b - 4);
      if (P.agents.some(o => Math.abs(o.s - s) < 13)) continue; this.detach(ag); ag.piece = P; ag.s = s; ag.v = 0.7*Math.min(P.limit*ag.fv, 12); ag.next = []; ag.lat = 0; ag.latT = 0; if (ag.kind === 'moto' && P.bridge) ag.latTimer = 0; ag.stuck = 0; ag.hw = 0; ag.blocked = 0; ag.vlP = null; ag.y = null; ag.i = P.idx(s); P.agents.push(ag); return true; }   // ag.i = index de point DANS la nouvelle voie (sinon l'ancien index dépassait la voie et donnait un angle « undefined » : roulis / braquage NaN, carrosserie invisible pour toujours)
    return false;
  }
  /** détecteur d'interblocage : suit « qui attend qui » (refus de canEnter, leader arrêté, garde anti-interpénétration) depuis chaque véhicule arrêté depuis DL_S s ; un cycle = interblocage, le plus ancien du cycle passe en fantôme DL_GHOST s */
  _deadlock() {
    const nxt = (a) => { if (a._ghost > this.t) return null; const w = a._wtg; if (a._why && a._why !== 'feu-R' && a._why !== 'feu-A' && w) { if (w.agents) { let m = null; for (const o of w.agents) if (o !== a && (!m || o.stuck > m.stuck)) m = o; return m; } return w === a ? null : w; }
      const l = a._ld; if (l && l !== a && l.stuck > 1) return l; return a._gd && a._gd.stuck > 1 ? a._gd : null; };
    for (const a of this.agents) { if (!a.piece || a.stuck < DL_S || a._ghost > this.t) continue; const seen = new Map([[a, 0]]), ch = [a]; let c = a;
      for (let i = 0; i < 12; i++) { const n = nxt(c); if (!n || !n.piece) break; if (seen.has(n)) { const cyc = ch.slice(seen.get(n)); let m = cyc[0]; for (const o of cyc) if (o.stuck > m.stuck || (o.stuck === m.stuck && o.uid < m.uid)) m = o; m._ghost = this.t + DL_GHOST; this.dlCount = (this.dlCount || 0) + 1; break; } seen.set(n, ch.length); ch.push(n); c = n; } }
  }
  // ---------- simulation ----------
  leader(ag, H = 70) {
    const P = ag.piece, half = ag.len*0.5; let best = null;
    for (const o of P.agents) { if (o === ag || o.s <= ag.s || Math.abs(o.lat - ag.lat) >= 1.05) continue; const gp = o.s - ag.s - half - o.len*0.5; if (!best || gp < best[0]) best = [gp, o.v, o]; }
    if (best) return best; let acc = P.b - ag.s;
    for (const Q of ag.next) { if (acc > H) break; for (const o of Q.agents) { if (Math.abs(o.lat - ag.lat) >= 1.05) continue; const gp = acc + (o.s - Q.a) - half - o.len*0.5; if (!best || gp < best[0]) best = [gp, o.v, o]; } if (best) return best; acc += Q.b - Q.a; }
    return null;
  }
  playerAhead(ag) {   // the player as an obstacle in this vehicle's lane
    const p = this.player; if (!p) return null; const dx = p.x - ag.x, dz = p.z - ag.z; if (dx*dx + dz*dz > 1600) return null; const c = Math.cos(ag.ang), s = Math.sin(ag.ang), fwd = dx*c + dz*s, lat = -dx*s + dz*c;
    if (fwd > 0 && fwd < 38 && Math.abs(lat) < 1.4 && Math.abs(p.y - ag.yy) < 3) return [fwd - ag.len*0.5 - p.len*0.5, Math.max(0, p.vf*Math.cos(p.yaw - ag.ang))]; return null;
  }
  step(dt) {
    this.t += dt; const pl = this.player; if (!this._rulesDone) this._buildRules(); this._sigRun(dt);
    // grille spatiale (cases de 12 m) des véhicules actifs : sert à empêcher deux véhicules d'entrer l'un dans l'autre (voies différentes, carrefours, motos qui se faufilent)
    const GR = this._gr || (this._gr = new Map()); GR.clear(); for (const o of this.agents) { if (!o.piece || o.x === undefined) continue; const k = Math.floor(o.x/12)*100003 + Math.floor(o.z/12); let l = GR.get(k); if (!l) GR.set(k, l = []); l.push(o); }
    const wOf = (o) => o.kind === 'moto' ? 0.85 : o.kind === 'truck' ? 2.5 : 1.9;
    for (const ag of this.agents) {
      let P = ag.piece; if (!P) continue; if (!ag.next.length) this.plan(ag); if (!ag.next.length && P.edge !== null && P.b - ag.s < 6) { this.place(ag, pl.x, pl.z, 380, 520); continue; }
      let v0 = Math.min(P.limit*ag.fv, 33); if (ag.kind === 'moto') v0 = Math.max(v0, Math.min(P.limit*1.15, 20)*ag.fv/1.1);
      ag.vlT -= dt; if (ag.vlT <= 0 || ag.vlP !== P) { const k = ag.alat/2.4, H = 45; let vc = P.vAhead(ag.s, H, k), acc = P.b - ag.s; vc = Math.min(vc, Math.sqrt(0 + 1e9));
        for (const Q of ag.next) { if (acc > H) break; vc = Math.min(vc, Q.vAhead(Q.a, Math.min(Q.L - Q.a, H - acc), k) + 0*acc); if (Q.edge !== null) vc = Math.min(vc, Q.limit*ag.fv); acc += Q.b - Q.a; }
        const dEnd = Math.max(0, Math.min(P.b - ag.s, H)); ag.vcache = vc; ag.vlT = 0.2 + Math.random()*0.15; ag.vlP = P; }
      let vlim = Math.min(v0, ag.vcache);
      let lead = this.leader(ag), gap = null, vl = 0; ag._ld = lead ? lead[2] : null; if (lead && !(ag._ghost > this.t)) { gap = lead[0]; vl = lead[1]; }
      ag._gd = null; if (ag.x !== undefined && !this.noGuard && !(ag._ghost > this.t)) {   // véhicule juste devant dans la même direction (n'importe quelle voie) : on freine, jamais d'interpénétration
        const c = Math.cos(ag.ang), sn = Math.sin(ag.ang), wa = wOf(ag), gx = Math.floor(ag.x/12), gz = Math.floor(ag.z/12);
        for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) { const l = GR.get((gx + ix)*100003 + gz + iz); if (!l) continue;
          for (const o of l) { if (o === ag || (o._gd === ag && ag.uid < o.uid)) continue; const dx = o.x - ag.x, dz = o.z - ag.z, fwd = dx*c + dz*sn; if (fwd <= 0 || fwd > 14) continue; const lat = -dx*sn + dz*c; if (Math.abs(lat) >= (wa + wOf(o))*0.5 + 0.1) continue;
            if (Math.abs(Math.abs(o.ang - ag.ang) % (2*Math.PI) - 0) > 0.9 && Math.abs(Math.abs(o.ang - ag.ang) % (2*Math.PI) - 2*Math.PI) > 0.9) continue;   // cap trop différent (carrefour) : réglé par les règles de priorité
            const gp = fwd - ag.len*0.5 - o.len*0.5; if (gap === null || gp < gap) { gap = gp; vl = Math.max(0, o.v); ag._gd = o; } } }
      }
      const pa = pl ? this.playerAhead(ag) : null; if (pa && (gap === null || pa[0] < gap)) { gap = pa[0]; vl = pa[1]; }
      if (P.edge !== null && ag.next.length >= 2) { const dist = P.b - ag.s, stopd = ag.v*ag.v/(2*ag.b) + 6; if (dist < stopd && !this.canEnter(ag, P, ag.next[0], ag.next[1])) { const g2 = dist - 1.5 - ag.len*0.5; if (gap === null || g2 < gap) { gap = g2; vl = 0; } if (ag.v < 1) { ag.wE = (ag.wE || 0) + dt; if (ag._why !== 'feu-R' && ag._why !== 'feu-A') ag.hw = (ag.hw || 0) + dt; } } else ag.wE = 0; } else ag.wE = 0;
      { const rg = this.ruleGate(ag, P, dt); if (rg) { if (rg.gap !== null && (gap === null || rg.gap < gap)) { gap = rg.gap; vl = 0; } if (rg.vcap !== null) vlim = Math.min(vlim, rg.vcap); } }   // STOP / cédez le passage
      { const pg = this.pedAhead(ag); if (pg !== null && ag.v < 0.3) { ag._pedW = (ag._pedW || 0) + dt; if (ag._pedW > PED_S && ag._pedB && ag._pedB.mode !== 'cross' && ag._pedB.mode !== 'zcross' && ag._pedB.mode !== 'wait' && this._pedRespawn && Math.hypot(ag._pedB.x - pl.x, ag._pedB.z - pl.z) > 35) { this._pedRespawn(ag._pedB); ag._pedW = 0; } } else if (pg === null && ag._pedW) ag._pedW = Math.max(0, ag._pedW - dt); if (pg !== null && (gap === null || pg < gap)) { gap = Math.max(pg, 0.05); vl = 0; } }   // piéton devant
      ag._gap = gap; ag._vl = vlim;
      const v = ag.v, aFree = ag.a*(1 - Math.pow(v/Math.max(vlim, 0.5), 4)); let a = aFree;
      if (gap !== null) { const sst = (vl > QUEUE_VL && v < QUEUE_V ? ag.s0*QUEUE_S0 : ag.s0) + Math.max(0, v*ag.T + v*(v - vl)/(2*Math.sqrt(ag.a*ag.b))); a = aFree - ag.a*Math.pow(sst/Math.max(gap, 0.3), 2); }
      a = Math.max(-9, Math.min(ag.a, a)); if (gap !== null && gap < 0.3) a = Math.max(a, -9);
      const nv = Math.max(0, v + a*dt), ds = 0.5*(v + nv)*dt; ag.v = nv; ag.brake = a < -2.0;
      ag.blocked = (gap !== null && gap < 14 && vl < 0.7*vlim && nv < 0.8*vlim) ? ag.blocked + dt : Math.max(0, ag.blocked - dt); ag.stuck = nv < 0.15 ? ag.stuck + dt : 0;
      if (ag.kind === 'moto') { ag.latTimer -= dt; if (ag.latTimer <= 0) { ag.latT = ag.blocked > 0.8 ? (Math.random() < 0.6 ? 1 : -1)*rnd(0.7, 1.15) : rnd(-0.5, 0.9); ag.latTimer = rnd(2.5, 7);
        if (ag.piece.bridge) { const eb = this._deckEdge(ag); if (eb > 1.5) ag.latT = -(eb - 1.0 - rnd(0, 0.6)); } } }   // sur un pont, la moto roule sur la bande du bord (à droite, près du garde-corps), pas sur la chaussée du milieu
      if (ag.lat !== ag.latT) { const r = (ag.kind === 'moto' ? 1.6 : 1.9)*dt; ag.lat += Math.max(-r, Math.min(r, ag.latT - ag.lat)); }
      ag.s += ds; ag.wang = (ag.wang + ds/ag.wheelR) % (2*Math.PI);
      while (ag.s >= ag.piece.b && ag.next.length) {
        const over = ag.s - ag.piece.b, old = ag.piece, nx = ag.next.shift(); if (old.edge !== null && nx.conn !== null && !ag.hold) this.acquire(ag, old, nx); if (old.conn !== null && ag.hold) this.release(ag);
        const i = old.agents.indexOf(ag); if (i >= 0) old.agents.splice(i, 1); ag.piece = nx; ag.hw = 0; nx.agents.push(ag); ag.s = nx.a + over; if (ag.kind !== 'moto') ag.latT = 0; else if (nx.bridge || old.bridge) ag.latTimer = 0; if (ag.next.length < 2) this.plan(ag);
      }
      if (ag.s > ag.piece.b) { ag.s = ag.piece.b; ag.v = 0; }
      const R = ag.piece, q = R.at(ag.s); ag.ang = q.ang; ag.x = q.x + Math.sin(q.ang)*ag.lat; ag.z = q.z - Math.cos(q.ang)*ag.lat; { const kb = this.world.kerbs; if (ag.lat !== 0 && kb && kb.o && kb.big(ag.x, ag.z)) { ag.lat = 0; ag.latT = 0; ag.x = q.x; ag.z = q.z; } } /* un véhicule qui se décale ne rentre pas dans un mur / pilier */ ag.yy = ag.y ?? 0; ag.i = q.i;
      if (ag.stuck > (Math.hypot(ag.x - pl.x, ag.z - pl.z) < 150 ? STUCK_PRES : STUCK_LOIN) || (ag.piece && Math.hypot(ag.x - pl.x, ag.z - pl.z) > 700)) { if (!this.place(ag, pl.x, pl.z, 330, 560)) ag.stuck = 0; }
    }
    this._dd = (this._dd || 0) + dt; if (this._dd >= 1) { this._dd = 0; this._deadlock(); }
    this._stepPeds(dt);
  }
  // ---------- rendering ----------
  _buildMeshes() {
    this.objs = this.objs || []; const cap = Math.max(60, Math.ceil(this.prof.traffic*1.15)), M = this.models.mats; this.inst = {}; this.cap = cap;
    this.frontMat = new THREE.MeshBasicMaterial({ color: 0xfff0cf });   // verres de phares de la circulation : matériau à eux (jaune chaud la nuit), les véhicules du joueur et du garage gardent M.front
    const mk = (geo, mat, c, tint) => { const m = new THREE.InstancedMesh(geo, mat, c); m.frustumCulled = false; m.count = 0; m.castShadow = m.receiveShadow = !!this.prof.shadows; this.scene.add(m); this.objs.push(m); if (tint) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c*3), 3); return m; };
    for (const k of KINDS) { const K = this.models.kinds[k], c = cap; this.inst[k] = { body: mk(K.body, K.bodyMat || (K.smooth ? M.bodyS : M.body), c, true), detail: mk(K.makeDetail ? (() => { const g = K.detail.clone(); g.setAttribute('aBodyCol', new THREE.InstancedBufferAttribute(new Float32Array(c*3), 3)); return g; })() : K.detail, K.detailMat || (K.smooth ? M.detailS : M.detail), c), proxy: K.proxy ? mk(K.proxy, M.proxy, c, true) : null, pn: 0, front: K.front ? mk(K.front, this.frontMat, c) : null, rear: K.rear ? mk(K.rear, new THREE.MeshBasicMaterial({ color: 0x5a0a08 }), c, true) : null, sign: K.sign ? mk(K.sign, K.signMat || M.sign, c) : null, wheels: mk(K.wheelGeo, K.wheelMat || (K.smooth ? M.wheelS : M.wheel), c*K.wheels.length), n: 0 }; this.inst[k].rearMat = this.inst[k].rear && this.inst[k].rear.material; }
    // halos de phares (nuit) : un point lumineux additif par phare, positionné chaque image devant les véhicules affichés
    { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'), r = g.createRadialGradient(32, 32, 1, 32, 32, 31); r.addColorStop(0, 'rgba(255,228,140,1)'); r.addColorStop(0.25, 'rgba(255,212,105,.65)'); r.addColorStop(1, 'rgba(255,196,85,0)');   // phares jaunes g.fillStyle = r; g.fillRect(0, 0, 64, 64);
      const geo = new THREE.BufferGeometry(); this.hlPos = new Float32Array(cap*2*3); geo.setAttribute('position', new THREE.BufferAttribute(this.hlPos, 3)); geo.setDrawRange(0, 0);
      this.hl = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 2.6, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); this.hl.frustumCulled = false; this.scene.add(this.hl); this.objs.push(this.hl);
      const cr = document.createElement('canvas'); cr.width = cr.height = 64; const gr = cr.getContext('2d'), rr = gr.createRadialGradient(32, 32, 1, 32, 32, 31); rr.addColorStop(0, 'rgba(255,120,100,1)'); rr.addColorStop(0.3, 'rgba(255,40,30,.7)'); rr.addColorStop(1, 'rgba(255,20,10,0)'); gr.fillStyle = rr; gr.fillRect(0, 0, 64, 64);
      const geo2 = new THREE.BufferGeometry(); this.rlPos = new Float32Array(cap*2*3); geo2.setAttribute('position', new THREE.BufferAttribute(this.rlPos, 3)); this.rlCol = new Float32Array(cap*2*3).fill(0.3); geo2.setAttribute('color', new THREE.BufferAttribute(this.rlCol, 3)); geo2.setDrawRange(0, 0);
      this.rl = new THREE.Points(geo2, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cr), vertexColors: true, size: 1.5, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); this.rl.frustumCulled = false; this.scene.add(this.rl); this.objs.push(this.rl); }
    { const cb = document.createElement('canvas'); cb.width = cb.height = 64; const gb = cb.getContext('2d'), rb = gb.createRadialGradient(32, 32, 1, 32, 32, 31); rb.addColorStop(0, 'rgba(255,225,120,1)'); rb.addColorStop(0.35, 'rgba(255,150,20,.95)'); rb.addColorStop(1, 'rgba(255,120,0,0)'); gb.fillStyle = rb; gb.fillRect(0, 0, 64, 64);
      const geo3 = new THREE.BufferGeometry(); this.blPos = new Float32Array(cap*2*3); geo3.setAttribute('position', new THREE.BufferAttribute(this.blPos, 3)); geo3.setDrawRange(0, 0);
      this.bl = new THREE.Points(geo3, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cb), size: 0.75, sizeAttenuation: true, transparent: true, depthWrite: false })); this.bl.frustumCulled = false; this.scene.add(this.bl); this.objs.push(this.bl); }   // clignotants des véhicules IA
    // faisceaux de phares (nuit) : un « décalque » additif jaune posé sur la route devant chaque voiture allumée proche (InstancedMesh, aucune lumière dynamique), de même teinte que les phares du joueur (0xffd68a) ; cône qui s'élargit et s'éteint avec la distance
    { const W = 256, H = 128, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), im = g.createImageData(W, H);
      for (let x = 0; x < W; x++) { const t = x/(W - 1), hw = 0.10 + 0.40*Math.pow(t, 0.8), I = Math.pow(1 - t, 1.35)*Math.min(1, t*14 + 0.15); for (let y = 0; y < H; y++) { const u = Math.abs((y + 0.5)/H*2 - 1)*0.5/hw, e = Math.max(0, 1 - u*u*u), a = I*e*e; const o = (y*W + x)*4; im.data[o] = 255; im.data[o + 1] = 218; im.data[o + 2] = 140; im.data[o + 3] = Math.round(255*Math.min(1, a)); } }
      g.putImageData(im, 0, 0); const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping;
      const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI/2); pg.translate(0.5, 0, 0); this.beamCap = Math.max(4, this.prof.trafficBeams ?? 18);
      this.beams = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ map: tx, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, opacity: 0 }), this.beamCap); this.beams.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.beamCap*3), 3); this.beams.frustumCulled = false; this.beams.count = 0; this.beams.visible = false; this.beams.renderOrder = 2; this.scene.add(this.beams); this.objs.push(this.beams); this._bc = []; this.beamWx = 1; }
    this.M4 = new THREE.Matrix4(); this.M5 = new THREE.Matrix4(); this.M6 = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.E = new THREE.Euler(0, 0, 0, 'YXZ'); this.V = new THREE.Vector3(); this.S1 = new THREE.Vector3(1, 1, 1); this.S2 = new THREE.Vector3(1, 1, 1); this.C = new THREE.Color();
  }
  setNight(k) { this.night = k; if (this.beams) { this.beams.material.opacity = Math.min(1, k*1.1); this.beams.visible = k > 0.03; } if (this.hl) this.hl.material.opacity = Math.min(0.75, k*0.85); if (this.rl) this.rl.material.opacity = Math.min(1, k*1.1); for (const kn of KINDS) { const I = this.inst[kn]; if (I && I.rearMat) I.rearMat.color.setRGB(0.3 + 1.3*k, 0.03 + 0.04*k, 0.02); } const f = 0.9 + 0.9*k; for (const kn of KINDS) { const I = this.inst[kn]; if (I.front) I.front.material.color.setRGB(0.55 + 3.2*k, (0.5 + 2.6*k)*0.96, (0.3 + 1.4*k)*0.6); } }
  update(dt, night, camera) {
    if (!this.on) return; this.step(Math.min(dt, 0.1)); this.cam = camera; const cx = this.focus.x, cz = this.focus.z, R2 = this.renderR*this.renderR;
    this.S1.setScalar(this.scale || 1); for (const k of KINDS) { this.inst[k].n = 0; this.inst[k].pn = 0; } let shown = 0; let hn = 0, rn = 0, bn = 0; if (this._bc) this._bc.length = 0; const hlOn = this.night > 0.05 && this.hl; if (this.hl) this.hl.material.size = 0.9*(this.scale || 1);   // phares : petits points jaunes collés aux feux (le faisceau est le décalque this.beams) if (this.rl) this.rl.material.size = 1.5*(this.scale || 1);
    for (const ag of this.agents) {
      if (!ag.piece) continue; const dx = ag.x - cx, dz = ag.z - cz; if (dx*dx + dz*dz > R2) continue;
      const I = this.inst[ag.kind], far = !!I.proxy && (dx*dx + dz*dz > 4900 || I.n >= 70); if ((far ? I.pn : I.n) >= this.cap) continue; const i = far ? I.pn++ : I.n++; shown++;   // au loin (> 70 m) : silhouette allégée
      { const pv = ag._pv ?? ag.v, brk = ag.v < 0.8 || pv - ag.v > 0.04; ag._pv = ag.v;
        if (dt > 0 && ag.kind !== 'moto') { const acc = Math.max(-12, Math.min(6, (ag.v - pv)/dt)), tp = Math.max(-1.3, Math.min(1, acc/9))*0.05*(ag.kind === 'truck' || ag.kind === 'sotrama' ? 1.3 : 1), h = Math.min(dt, 1/30);   // amortisseurs : plongée au freinage, rebond à l'arrêt
          for (let t = 0; t < dt - 1e-6; t += h) { const hh = Math.min(h, dt - t); ag.spv = (ag.spv || 0) + (((tp - (ag.sp || 0))*68) - (ag.spv || 0)*7)*hh; ag.sp = Math.max(-0.12, Math.min(0.12, (ag.sp || 0) + ag.spv*hh)); } } ag._br = (ag._br || 0) + ((brk ? 1 : 0) - (ag._br || 0))*Math.min(1, dt*10); }
      // une voiture qui roule sur une route au sol (niveau 0, pas un pont) ne monte JAMAIS sur un tablier : elle passe dessous (réf. de hauteur nulle = on ignore les tabliers)
      const pc = ag.piece; if (pc._l0 === undefined || pc._l0u) { const ids = pc.edge !== null && pc.edge !== undefined ? [pc.edge] : (pc.conn || []); let unk = false; pc._l0 = ids.length > 0 && ids.every(i => { const ed = this.g.edges[i]; if (!ed || ed.level !== 0 || ed.bridge) return false; const ej = this.g.elevJoin(this.world, i); if (ej === undefined) unk = true; return !ej; }); pc._l0u = unk; pc._lv1 = ids.some(i => { const ed = this.g.edges[i]; return ed && (ed.level === 1 || ed.bridge); }); }   // une arête « niveau 0 » qui finit sur un pont / une rampe (g.elevJoin) roule en fait sur le tablier à ce bout : pas de hauteur nulle, sinon la voiture plonge dans la tranchée en terre sous la rampe (échangeur, culée du pont Fahd)
      let yr = null; if (!pc._l0) { const dkb = pc.bridge ? this.world.deckAt(ag.x, ag.z, 0, 1e9) : null; if (dkb !== null) yr = dkb;   /* arête de pont (bridge=1) : la voie EST le tablier, jamais le fleuve en dessous (une voiture née à la limite des dalles chargées, tablier pas encore indexé, gardait la hauteur du joueur et roulait dans le lit du fleuve) */
        else if (ag.y !== null && ag.y !== undefined) yr = ag.y; else { const dk = this.world.deckAt(ag.x, ag.z, 0, 1e9); yr = dk !== null && this.world.supported(ag.x, ag.z, dk) ? dk : (pc._lv1 ? this.player.y : null); } }   // sur un pont / une rampe : à la naissance on colle au tablier (et non à la hauteur du joueur, sinon une voiture née sous le pont y reste) ; ensuite on suit la hauteur de la voiture : la grille de tablier est fausse au bord des tabliers et une arête « niveau 1 » peut longer le sol sous un tablier (échangeur du Monument de la Paix) : la re-déduire à chaque image faisait sauter les voitures
      let dm = false; if (pc._l0 && !this.noDM) { const dkx = this.world.deckAt(ag.x, ag.z, 0, 1e9); if (dkx !== null) { const g0 = this.world.ground(ag.x, ag.z, null); if (g0 !== null && dkx - g0 > 2.5 && !this.world.supported(ag.x, ag.z, g0) && this.world.supported(ag.x, ag.z, dkx)) { yr = dkx; dm = true; } } }   // arête « niveau 0 » dont la vraie route est sur un tablier (viaduc, bretelle du bout sud du pont Fahd) : aucune surface au niveau du sol là (trou sous le tablier), donc on roule sur le tablier et pas dans le vide en dessous
      let gy = this.world.ground(ag.x, ag.z, yr); if (gy === null) { if (far) I.pn--; else I.n--; continue; }
      if (ag.kind !== 'moto' && !far) { const hx = -Math.sin(ag.ang)*0.85, hz = Math.cos(ag.ang)*0.85, c = gy + 0.06, a1 = this.world.ground(ag.x + hx, ag.z + hz, yr), a2 = this.world.ground(ag.x - hx, ag.z - hz, yr);   // roues de gauche / droite : la caisse repose sur la plus haute (jamais une roue enfoncée dans la chaussée), sans monter sur un trottoir (+6 cm max)
        if (a1 !== null && a1 > gy) gy = Math.max(gy, Math.min(a1, c)); if (a2 !== null && a2 > gy) gy = Math.max(gy, Math.min(a2, c)); } if (ag.y === null || Math.abs(gy - ag.y) > 8) { ag.y = gy; ag._gh = 0; } else { const mv = ag._px === undefined ? 0 : Math.hypot(ag.x - ag._px, ag.z - ag._pz), lim = 0.35*mv + 0.04;
          if (gy < ag.y - 0.5 && (ag._gh = (ag._gh || 0) + 1) <= 5) gy = ag.y; else if (gy >= ag.y - 0.5) ag._gh = 0;   // chute brutale de la surface (fissure dans le maillage d'une rampe, bord de tuile) : on garde la hauteur 5 images (≈ 1,5 m) avant de l'accepter, sinon la voiture plonge puis ressaute
          const d = (gy - ag.y)*Math.min(1, dt*14); ag.y += d > 0 ? Math.min(Math.max(d, 0), Math.max(lim, 0.05)) : Math.max(-lim, d); if (ag.y < gy - 0.02 && ag.y > gy - 0.1) ag.y = gy - 0.02; else if (ag.y > gy + 0.25 && ag.y < gy + 0.6) ag.y = gy + 0.25; }   /* jamais enfoncée de plus de 2 cm dans la route (les marches de plus de 10 cm sont franchies en quelques images, sans saut) */ ag._px = ag.x; ag._pz = ag.z;   // ramps: climb at a realistic grade, never jump
      const L = ag.K.wb ? ag.K.wb/2 : 0.9, f = [Math.cos(ag.ang), Math.sin(ag.ang)]; const gf = this.world.ground(ag.x + f[0]*L, ag.z + f[1]*L, pc._l0 && !dm ? null : ag.y), gb = this.world.ground(ag.x - f[0]*L, ag.z - f[1]*L, pc._l0 && !dm ? null : ag.y); const pitch = (gf !== null && gb !== null && Math.abs(gf - gb) < 2) ? Math.max(-0.35, Math.min(0.35, Math.atan2(gf - gb, 2*L))) : 0; ag.pitch += (pitch - ag.pitch)*Math.min(1, dt*8);
      const ki = Math.min(Math.max(ag.i | 0, 0), ag.piece.n - 1); let kap = (ag.piece.ang[Math.min(ki + 1, ag.piece.n - 1)] - ag.piece.ang[Math.max(ki - 1, 0)])/Math.max(ag.piece.cum[Math.min(ki + 1, ag.piece.n - 1)] - ag.piece.cum[Math.max(ki - 1, 0)], 1e-3); if (!Number.isFinite(kap)) kap = 0;   // index borné à la voie + garde : un NaN ici rendait la carrosserie invisible (matrice NaN) alors que les feux restaient affichés
      if (!Number.isFinite(ag.steer)) ag.steer = 0; if (!Number.isFinite(ag.roll)) ag.roll = 0; if (!Number.isFinite(ag.pitch)) ag.pitch = 0; if (!Number.isFinite(ag.sp)) ag.sp = 0; if (!Number.isFinite(ag.spv)) ag.spv = 0; if (!Number.isFinite(ag.wang)) ag.wang = 0;
      const st = ag.K.wb ? Math.max(-0.55, Math.min(0.55, Math.atan(ag.K.wb*kap))) : 0; ag.steer += (st - ag.steer)*Math.min(1, dt*8); const rl = ag.kind === 'moto' ? -Math.atan(ag.v*ag.v*kap/9.81)*0.85 : -Math.atan(ag.v*ag.v*kap/9.81)*0.1; ag.roll += (Math.max(-0.55, Math.min(0.55, rl)) - ag.roll)*Math.min(1, dt*6);
      this.E.set(ag.roll, -ag.ang, ag.pitch); this.Q.setFromEuler(this.E); this.V.set(ag.x, ag.y + 0.02, ag.z); this.M4.compose(this.V, this.Q, this.S1);
      let MB = this.M4; if (!far && ag.sp) { this.E.set(0, 0, ag.sp); this.Q.setFromEuler(this.E); this.V.set(0, -Math.abs(ag.sp)*0.4, 0); this.M6.compose(this.V, this.Q, this.S1).premultiply(this.M4); MB = this.M6; }   // caisse sur ses ressorts, roues au sol
      if (hlOn) { const hw2 = ag.kind === 'moto' ? 0 : 0.6*(this.scale || 1), bx = f[0]*(ag.len*0.5 + 0.12), bz = f[1]*(ag.len*0.5 + 0.12), n2 = hw2 ? 2 : 1; for (let q = 0; q < n2; q++) { const sd = hw2 ? (q ? hw2 : -hw2) : 0, o = rn++*3; this.rlPos[o] = ag.x - bx - f[1]*sd; this.rlPos[o + 1] = ag.y + (ag.kind === 'truck' || ag.kind === 'sotrama' ? 0.95 : 0.7); this.rlPos[o + 2] = ag.z - bz + f[0]*sd; const v = 0.22 + 0.9*ag._br; this.rlCol[o] = this.rlCol[o + 1] = this.rlCol[o + 2] = v; } }
      if (hlOn && !far && this.beams && dx*dx + dz*dz < 4900) this._bc.push(ag, dx*dx + dz*dz);
      if (hlOn) { const hw = ag.kind === 'moto' ? 0 : 0.55*(this.scale || 1), fx = f[0]*(ag.len*0.5 + 0.1), fz = f[1]*(ag.len*0.5 + 0.1), n = hw ? 2 : 1; for (let q = 0; q < n; q++) { const sd = hw ? (q ? hw : -hw) : 0, o = hn++*3; this.hlPos[o] = ag.x + fx - f[1]*sd; this.hlPos[o + 1] = ag.y + (ag.kind === 'truck' || ag.kind === 'sotrama' ? 0.9 : 0.65); this.hlPos[o + 2] = ag.z + fz + f[0]*sd; } }
      { const sg = this.signalOf(ag); if (sg) { if (ag._bo === undefined) ag._bo = Math.random(); if (((this.t*1.6 + ag._bo) % 1) < 0.5) { const sc = this.scale || 1, lat = (ag.kind === 'moto' ? 0.3 : ag.kind === 'truck' ? 1.0 : ag.kind === 'sotrama' ? 0.9 : 0.78)*sc*sg, hy = ag.y + (ag.kind === 'truck' ? 1.0 : ag.kind === 'sotrama' ? 0.95 : 0.78);
          for (const fo of [ag.len*0.5, -ag.len*0.5]) { const o = bn++*3; this.blPos[o] = ag.x + f[0]*fo - f[1]*lat; this.blPos[o + 1] = hy; this.blPos[o + 2] = ag.z + f[1]*fo + f[0]*lat; } } } }
      if (!far && I.rear && I.rear.instanceColor) { const vr = 0.3 + 0.7*ag._br; I.rear.instanceColor.setXYZ(i, vr, vr, vr); }
      if (!ag.color) ag.color = ag.K.colors[(Math.random()*ag.K.colors.length) | 0];
      if (far) { I.proxy.setMatrixAt(i, this.M4); I.proxy.instanceColor.setXYZ(i, ag.color[0], ag.color[1], ag.color[2]); continue; }
      I.body.setMatrixAt(i, MB); I.detail.setMatrixAt(i, MB); if (I.front) I.front.setMatrixAt(i, MB); if (I.rear) I.rear.setMatrixAt(i, MB); if (I.sign) I.sign.setMatrixAt(i, MB);
      I.body.instanceColor.setXYZ(i, ag.color[0], ag.color[1], ag.color[2]); if (I.detail.geometry.attributes.aBodyCol) I.detail.geometry.attributes.aBodyCol.setXYZ(i, ag.color[0], ag.color[1], ag.color[2]);
      const nw = ag.K.wheels.length; for (let w = 0; w < nw; w++) { const W = ag.K.wheels[w]; this.E.set(0, W.front && ag.kind !== 'moto' ? -ag.steer : 0, -ag.wang); this.Q.setFromEuler(this.E); this.V.set(W.x, W.y, W.z); this.M5.compose(this.V, this.Q, this.S1); this.M5.premultiply(this.M4); I.wheels.setMatrixAt(i*nw + w, this.M5); }
    }
    if (this.beams) { const bc = this._bc, nb = bc.length/2; let n = 0;   // les voitures allumées les plus proches (au plus this.beamCap) : un faisceau chacune, qui suit le cap et la hauteur de la route (tablier compris)
      if (nb > 0) { const idx = []; for (let i = 0; i < nb; i++) idx.push(i); idx.sort((p, q) => bc[p*2 + 1] - bc[q*2 + 1]); const wx = this.beamWx || 1;
        for (let j = 0; j < idx.length && n < this.beamCap; j++) { const ag = bc[idx[j]*2], moto = ag.kind === 'moto', big = ag.kind === 'truck' || ag.kind === 'sotrama', Lb = moto ? 17 : big ? 26 : 23, Wb = moto ? 6 : big ? 12 : 10.5, fx = Math.cos(ag.ang), fz = Math.sin(ag.ang), pc = ag.piece, yr = pc._l0 ? null : ag.y;
          const gF = this.world.ground(ag.x + fx*Lb*0.8, ag.z + fz*Lb*0.8, yr); let pit = ag.pitch; if (gF !== null && Math.abs(gF - ag.y) < 3) pit = Math.max(-0.3, Math.min(0.3, Math.atan2(gF - ag.y, Lb*0.8)));
          this.E.set(0, -ag.ang, pit); this.Q.setFromEuler(this.E); this.V.set(ag.x + fx*ag.len*0.45, ag.y + 0.05, ag.z + fz*ag.len*0.45); this.S2.set(Lb, 1, Wb); this.M4.compose(this.V, this.Q, this.S2); this.beams.setMatrixAt(n, this.M4);
          const sh = ag._beamI === undefined ? (ag._beamI = 0.85 + Math.random()*0.3) : ag._beamI, c = Math.min(0.5, (moto ? 0.26 : 0.34)*sh*wx); this.beams.setColorAt(n, this.C.setRGB(c, c, c)); n++; } }
      this.beams.count = n; this.beams.instanceMatrix.needsUpdate = true; if (this.beams.instanceColor) this.beams.instanceColor.needsUpdate = true; }
    if (this.hl) { this.hl.geometry.setDrawRange(0, hn); this.hl.geometry.attributes.position.needsUpdate = true; }
    if (this.bl) { this.bl.material.size = 0.75*(this.scale || 1); this.bl.geometry.setDrawRange(0, bn); this.bl.geometry.attributes.position.needsUpdate = true; }
    if (this.rl) { this.rl.geometry.setDrawRange(0, rn); this.rl.geometry.attributes.position.needsUpdate = true; this.rl.geometry.attributes.color.needsUpdate = true; }
    for (const kn of KINDS) { const R = this.inst[kn].rear; if (R && R.instanceColor) R.instanceColor.needsUpdate = true; }
    for (const k of KINDS) { const I = this.inst[k], n = I.n, nw = this.models.kinds[k].wheels.length; for (const p of ['body', 'detail', 'front', 'rear', 'sign']) if (I[p]) { I[p].count = n; I[p].instanceMatrix.needsUpdate = true; } I.wheels.count = n*nw; I.wheels.instanceMatrix.needsUpdate = true; if (I.body.instanceColor) I.body.instanceColor.needsUpdate = true; if (I.detail.geometry.attributes.aBodyCol) I.detail.geometry.attributes.aBodyCol.needsUpdate = true; if (I.proxy) { I.proxy.count = I.pn; I.proxy.instanceMatrix.needsUpdate = true; I.proxy.instanceColor.needsUpdate = true; } }
    this.shown = shown; this._signals(dt); this._furniture(dt); this._renderPeds(dt);
  }
  /** Exploration 3D : la circulation suit le point regardé (focus = {x, z, y, len, vf, yaw}) ; les véhicules sont agrandis avec l'altitude pour rester visibles. */
  beginExplore(focus) { this._pl = this.player; this._dens = this.density; this.renderR = 700; this.scale = 1; this.start({ x: focus.x, z: focus.z }, this.density, focus); }
  endExplore(player) { this.renderR = 360; this.scale = 1; this.S1.setScalar(1); if (player) this.start({ x: player.x, z: player.z }, this._dens ?? this.density, player); else { this.on = false; this.hide(); } }
  hide() { if (this.beams) this.beams.count = 0; if (this.bl) this.bl.geometry.setDrawRange(0, 0); if (this.hl) this.hl.geometry.setDrawRange(0, 0); if (this.rl) this.rl.geometry.setDrawRange(0, 0); for (const k of KINDS) { const I = this.inst[k]; for (const p of ['body', 'detail', 'front', 'rear', 'sign', 'wheels']) if (I[p]) I[p].count = 0; I.n = 0; } }
  nearPositions(R) { const out = [], cx = this.focus.x, cz = this.focus.z, R2 = R*R; for (const a of this.agents) if (a.piece && (a.x - cx)**2 + (a.z - cz)**2 < R2) out.push([a.x, a.z]); return out; }
  // ---------- player collisions ----------
  collidePlayer(p, dt) {
    for (const ag of this.agents) { if (!ag.piece) continue; const dx = ag.x - p.x, dz = ag.z - p.z; const rr = (ag.len + p.len)*0.5*0.78; if (dx*dx + dz*dz > rr*rr*1.4) continue; if (Math.abs((ag.y ?? p.y) - p.y) > 2.5) continue;
      // oriented boxes, 3 circles per vehicle
      const cp = [-0.3, 0, 0.3].map(f => [p.x + Math.cos(p.yaw)*p.len*f, p.z + Math.sin(p.yaw)*p.len*f]), ca = [-0.3, 0, 0.3].map(f => [ag.x + Math.cos(ag.ang)*ag.len*f, ag.z + Math.sin(ag.ang)*ag.len*f]); const r1 = p.wid*0.52, r2 = (ag.kind === 'moto' ? 0.45 : ag.kind === 'truck' ? 1.15 : 0.9);
      let hit = null; for (const a of cp) for (const b of ca) { const ddx = b[0] - a[0], ddz = b[1] - a[1], d = Math.hypot(ddx, ddz); if (d < r1 + r2) { hit = [ddx/(d || 1), ddz/(d || 1), r1 + r2 - d]; break; } } if (!hit) continue;
      const rel = Math.hypot(p.vx - ag.v*Math.cos(ag.ang), p.vz - ag.v*Math.sin(ag.ang)); const mp = p.P.mass, ma = ag.kind === 'truck' ? 7500 : ag.kind === 'moto' ? 190 : ag.kind === 'sotrama' ? 2400 : 1300, w = ma/(mp + ma);
      p.x -= hit[0]*hit[2]*w; p.z -= hit[1]*hit[2]*w; ag.x += hit[0]*hit[2]*(1 - w)*0.5; ag.z += hit[1]*hit[2]*(1 - w)*0.5; const pushV = Math.max(0, p.vx*hit[0] + p.vz*hit[1]); p.vx -= hit[0]*pushV*w*1.2; p.vz -= hit[1]*pushV*w*1.2; ag.v = Math.max(0, ag.v - 2.5);
      if (rel > 2.5 && (ag.hitT || 0) < this.t - 0.8) { ag.hitT = this.t; p.onCrash && p.onCrash(rel); } }
  }
}
install(Traffic); installRules(Traffic);
