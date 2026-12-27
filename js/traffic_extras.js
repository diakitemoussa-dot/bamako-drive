// Street furniture (traffic lights, zebra crossings, signs) and pedestrians for the AI traffic. Installed onto Traffic.prototype.
import * as THREE from 'three';
import { installPeds } from './pedestrians.js';
const rnd = (a, b) => a + Math.random()*(b - a);
const LAMP = { R: [1.0, 0.05, 0.04], A: [1.0, 0.58, 0.02], G: [0.08, 1.0, 0.25] };

function signTexture(kind, val) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.clearRect(0, 0, 128, 128);
  if (kind === 'speed') { g.fillStyle = '#d3201a'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 46, 0, 7); g.fill(); g.fillStyle = '#111'; g.font = 'bold 54px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(val), 64, 68); }
  else if (kind === 'stop') { g.fillStyle = '#c4141a'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI/8 + i*Math.PI/4; g.lineTo(64 + 62*Math.cos(a), 64 + 62*Math.sin(a)); } g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 5; g.stroke(); g.fillStyle = '#fff'; g.font = 'bold 36px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('STOP', 64, 66); }
  else if (kind === 'yield') { g.fillStyle = '#d3201a'; g.beginPath(); g.moveTo(6, 22); g.lineTo(122, 22); g.lineTo(64, 122); g.closePath(); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(26, 34); g.lineTo(102, 34); g.lineTo(64, 100); g.closePath(); g.fill(); }
  else { g.fillStyle = '#0a3fa8'; g.fillRect(6, 6, 116, 116); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(64, 20); g.lineTo(108, 100); g.lineTo(20, 100); g.closePath(); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.arc(64, 54, 8, 0, 7); g.fill(); g.fillRect(58, 62, 12, 22); g.fillRect(52, 84, 8, 12); g.fillRect(68, 84, 8, 12); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

import { gunzipSync } from 'fflate';
const sgn = (v) => v < 0 ? -1 : 1;
export function install(T) {
  const P = T.prototype;
  P._buildFurniture = function () {
    this.furn = {}; const box = new THREE.BoxGeometry(1, 1, 1), dark = new THREE.MeshLambertMaterial({ color: 0x4a4e55, flatShading: true }), head = new THREE.MeshLambertMaterial({ color: 0x0b0b0d, flatShading: true });
    const mk = (g, m, cap, color) => { const o = new THREE.InstancedMesh(g, m, cap); o.frustumCulled = false; o.count = 0; o.castShadow = o.receiveShadow = !!this.prof.shadows; if (color) o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap*3), 3); this.scene.add(o); this.objs.push(o); return o; };
    this.furn.poles = mk(box, dark, 420); this.furn.arms = mk(box, dark, 420); this.furn.heads = mk(box, head, 700); this.furn.lamps = mk(box, new THREE.MeshBasicMaterial({ color: 0xffffff }), 2200, true);
    this.furn.zebra = mk(box, new THREE.MeshLambertMaterial({ color: 0xe9e9e2 }), 2400); this.furn.spoles = mk(box, dark, 1300);
    const pg = new THREE.PlaneGeometry(0.8, 0.8); this.furn.signs = {};
    const defs = [['speed', 40], ['speed', 50], ['speed', 60], ['stop', 0], ['yield', 0], ['cross', 0]];
    for (const [k, v] of defs) { const tex = signTexture(k, v); const m = new THREE.MeshBasicMaterial({ map: tex, transparent: k === 'speed', alphaTest: 0.5, side: THREE.DoubleSide }); this.furn.signs[k + v] = mk(pg, m, 500); }
    this.signList = this.signList || null; this.lampIdx = []; this.lastState = new Map();
    fetch('data/signs.json').then(r => r.json()).then(s => { this.signList = s; this.furnT = 0; }).catch(() => {});
  };
  P._furniture = function (dt) {
    this.furnT -= dt; const p = this.player; const moved = Math.hypot(p.x - this.furnPos[0], p.z - this.furnPos[1]) > 120;
    if (this.furnT <= 0 || moved) { this.furnT = 4; this.furnPos = [p.x, p.z]; this._rebuildFurniture(); }
    // lamp colours by phase state (only when a phase changes)
    if (this.lampIdx.length) { const night = this.night; let dirty = false; const lamps = this.furn.lamps, C = new THREE.Color();
      for (const L of this.lampIdx) { const st = this.sigState(L.node, L.phase); const key = L.node + '_' + L.phase; const prev = L.last; const nk = st + (night > 0.4 ? 'n' : 'd'); if (L.last === nk) continue; L.last = nk;
        const on = LAMP[L.col === 0 ? 'R' : L.col === 1 ? 'A' : 'G'], act = st === (L.col === 0 ? 'R' : L.col === 1 ? 'A' : 'G'), gain = act ? (night > 0.4 ? 2.0 : 1.3) : 0.04; lamps.setColorAt(L.i, C.setRGB(on[0]*gain, on[1]*gain, on[2]*gain)); dirty = true; }
      if (dirty) lamps.instanceColor.needsUpdate = true; }
  };
  P._rebuildFurniture = function () {
    const p = this.player, R = 620, R2 = R*R, world = this.world, F = this.furn, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler(), C = new THREE.Color();
    let np = 0, na = 0, nh = 0, nl = 0, nz = 0, ns = 0; this.lampIdx = []; const cols = [];
    const put = (mesh, i, x, y, z, sx, sy, sz, ry) => { E.set(0, ry, 0); Q.setFromEuler(E); V.set(x, y, z); S.set(sx, sy, sz); M.compose(V, Q, S); mesh.setMatrixAt(i, M); };
    // seuls les N carrefours à feux les plus proches (N = prof.trafficLights, plafond 20 ; un carrefour = un groupe de nœuds voisins) sont dessinés ET actifs (les voitures ignorent les feux des autres, trop loin pour être vus)
    const dG = new Map(); for (const s of this.g.signals) { const d = (s.x - p.x)**2 + (s.z - p.z)**2; if (d <= R2 && d < (dG.get(s.grp) ?? 1e18)) dG.set(s.grp, d); }   // un « feu » = un carrefour (groupe de nœuds voisins) ; on garde les N plus proches
    const gk = new Set([...dG].sort((a, b) => a[1] - b[1]).slice(0, this.prof.trafficLights ?? 99).map(q => q[0])), near = this.g.signals.filter(s => gk.has(s.grp)); this.sigAct = new Set(near.map(s => s.node));
    for (const s of near) {
      for (const a of s.approaches) { const T = a.T, ry = -Math.atan2(T[1], T[0]), Rn = [-T[1], T[0]], L = [T[1], -T[0]];     // R = right of travel, L = left
        const b0x = a.stop[0] + T[0]*1.2 + Rn[0]*2.5, b0z = a.stop[1] + T[1]*1.2 + Rn[1]*2.5;
        const bx = a.pole ? a.pole[0] : b0x, bz = a.pole ? a.pole[1] : b0z, extra = a.pole ? Math.hypot(bx - b0x, bz - b0z) : 0;   // a.pole : poteau repoussé hors de la chaussée (route large)
        const gy = world.ground(bx, bz, null); if (gy === null || np >= 418) continue;
        put(F.poles, np++, bx, gy + 2.8, bz, 0.22, 5.6, 0.22, ry); cols.push([bx, bz, 0.26, gy, gy + 5.6]); const reach = 2.5 + extra + (a.nl === 2 ? 3.4 : 0) + 0.6; put(F.arms, na++, bx + L[0]*reach/2, gy + 5.45, bz + L[1]*reach/2, 0.14, 0.14, reach, -Math.atan2(L[1], L[0]));
        const heads = [[a.stop[0] + T[0]*1.2, a.stop[1] + T[1]*1.2]]; if (a.nl === 2) heads.push([a.stop[0] + T[0]*1.2 + L[0]*3.4, a.stop[1] + T[1]*1.2 + L[1]*3.4]);
        for (const h of heads) { if (nh >= 698) break; put(F.heads, nh++, h[0], gy + 4.75, h[1], 0.32, 1.05, 0.34, ry); for (let c = 0; c < 3 && nl < 2198; c++) { const lx = h[0] - T[0]*0.18, lz = h[1] - T[1]*0.18, ly = gy + 4.75 + [0.32, 0, -0.32][c]; put(F.lamps, nl, lx, ly, lz, 0.05, 0.22, 0.22, ry); F.lamps.setColorAt(nl, C.setRGB(0.05, 0.05, 0.05)); this.lampIdx.push({ i: nl, node: s.node, phase: a.phase, col: c, last: '' }); nl++; } }
        const Cc = a.C; for (let k = -3; k <= 3 && nz < 2398; k++) { const zx = Cc[0] - T[0]*2.4 + Rn[0]*k, zz = Cc[1] - T[1]*2.4 + Rn[1]*k, zy = world.ground(zx, zz, gy); if (zy === null) continue; put(F.zebra, nz++, zx, zy + 0.05, zz, 3.0, 0.04, 0.5, ry); } } }
    // passages piétons sans feu (bandes blanches)
    if (this.zebras) for (const zb of this.zebras) { if ((zb.x - p.x)**2 + (zb.z - p.z)**2 > R2) continue; const ry = -Math.atan2(zb.T[1], zb.T[0]); for (let k = -5; k <= 5 && nz < 2398; k++) { const zx = zb.x + zb.Rn[0]*k, zz = zb.z + zb.Rn[1]*k, zy = world.ground(zx, zz, null); if (zy === null) continue; put(F.zebra, nz++, zx, zy + 0.06, zz, 3.0, 0.04, 0.5, ry); } }
    // signs
    const counts = {}; let sp = 0; if (this.signList) for (const s of this.signList) { if ((s[0] - p.x)**2 + (s[1] - p.z)**2 > R2 || world.elevated(s[0], s[1])) continue; const gy = world.ground(s[0], s[1], null); if (gy === null) continue; const key = s[4] === 'speed' ? 'speed' + (s[5] === 40 || s[5] === 50 || s[5] === 60 ? s[5] : 50) : s[4] + 0; const m = F.signs[key]; if (!m) continue; const i = counts[key] || 0; if (i >= 498 || sp >= 1298) continue; counts[key] = i + 1;
      put(F.spoles, sp++, s[0], gy + 1.18, s[1], 0.08, 2.36, 0.08, 0); cols.push([s[0], s[1], 0.16, gy, gy + 2.4]); put(m, i, s[0] - s[2]*0.07, gy + 1.97, s[1] - s[3]*0.07, 1, 1, 1, Math.atan2(-s[2], -s[3])); }
    for (const k in F.signs) { F.signs[k].count = counts[k] || 0; F.signs[k].instanceMatrix.needsUpdate = true; }
    const set = (m, n) => { m.count = n; m.instanceMatrix.needsUpdate = true; }; set(F.poles, np); set(F.arms, na); set(F.heads, nh); set(F.lamps, nl); set(F.zebra, nz); set(F.spoles, sp); if (F.lamps.instanceColor) F.lamps.instanceColor.needsUpdate = true;
    for (const L of this.lampIdx) L.last = ''; this.sigCount = { poles: np, lamps: nl, zebra: nz, signs: sp }; this.world.extraCols = this.world.parkCols && this.world.parkCols.length ? cols.concat(this.world.parkCols) : cols;
  };
  P._signals = function (dt) { };
  // ---------- trottoirs : les piétons marchent À CÔTÉ du goudron, jamais dessus (masque généré depuis le modèle : data/roadmask.bin.gz) ----------
  P._loadRoadMask = function () {
    if (this._maskP) return; this._maskP = fetch('data/roadmask.bin.gz').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => {
      const raw = gunzipSync(new Uint8Array(b)), dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      this.rmask = { x0: dv.getInt32(0, true), z0: dv.getInt32(4, true), w: dv.getInt32(8, true), h: dv.getInt32(12, true), bits: raw.subarray(16) };
    }).catch(() => { this.rmask = null; });
  };
  P.onAsphalt = function (x, z) {
    const m = this.rmask; if (!m) return false; const ix = Math.floor(x - m.x0), iz = Math.floor(z - m.z0); if (ix < 0 || iz < 0 || ix >= m.w || iz >= m.h) return false;
    const k = iz*m.w + ix; return (m.bits[k >> 3] >> (7 - (k & 7))) & 1;
  };
  /** distance (m) à parcourir depuis (x,z) dans la direction (dx,dz) pour sortir du goudron ; -1 si le point de départ n'est pas sur le goudron, 99 si introuvable */
  P._asphaltExit = function (x, z, dx, dz) {
    if (!this.onAsphalt(x, z)) return -1;
    for (let d = 0.5; d <= 18; d += 0.5) if (!this.onAsphalt(x + dx*d, z + dz*d) && !this.onAsphalt(x + dx*(d + 1), z + dz*(d + 1))) return d;
    return 99;
  };
  /** décalage latéral (signé) qui place le piéton sur l'accotement, à ~1,4 m du bord du goudron ; null s'il n'y a pas de goudron ici */
  P._curbOff = function (q, side) {
    const nx = Math.sin(q.ang)*side, nz = -Math.cos(q.ang)*side, e = this._asphaltExit(q.x, q.z, nx, nz); if (e < 0 || e >= 99) return null;
    for (const m of [1.5, 1.1, 0.8]) { const d = e + m; if (!this.world.solid(q.x + nx*d, q.z + nz*d)) return side*d; }
    return side*(e + 0.5);
  };
  P._pedSide = function (Pc, s) {   // côté le plus proche du bord de la route
    const q = Pc.at(s), nx = Math.sin(q.ang), nz = -Math.cos(q.ang), a = this._asphaltExit(q.x, q.z, nx, nz), b = this._asphaltExit(q.x, q.z, -nx, -nz);
    if (a < 0 && b < 0) return 0; if (a < 0) return -1; if (b < 0) return 1; return a <= b ? 1 : -1;
  };
  /** distances (de chaque côté du centre du passage) jusqu'au bord de la chaussée + 1,4 m ; 5,3 m par défaut si le masque ne couvre pas l'endroit */
  P._xwExt = function (xw) {
    if (xw.ext) return xw.ext; if (!this.rmask) return { '1': 5.3, '-1': 5.3 };   // masque pas encore chargé : valeurs par défaut, sans mémoriser
    let bad = false; const f = (sd) => { const e = this._asphaltExit(xw.x, xw.z, xw.Rn[0]*sd, xw.Rn[1]*sd); if (e >= 99) bad = true; return e < 0 || e >= 99 ? 5.3 : Math.max(2.5, e + 1.4); };
    const r = { '1': f(1), '-1': f(-1), bad }; return (xw.ext = r);   // bad : carrefour géant, pas de bord trouvé → les piétons n'y traversent pas
  };
  // piétons : js/pedestrians.js
  installPeds(T);
}
