// Bibliothèque des outils « murs » (make_murs_osm.mjs, make_murs_cours.mjs) : garde-fou qui interdit tout mur sur la route, la bordure ou une voie du trafic.
// Tout est en LECTURE (aucun fichier existant n'est modifié). Repère : coordonnées du jeu (m), x est, z sud.
import fs from 'fs';
import { loadMask, loadLanes, loadEdges, man, T, TX0, TZ0 } from './lib_tuiles_arbres.mjs';
export const H_MUR = 1.8;                       // hauteur imposée par l'utilisateur
export const MARGES = { asphalte: 1.5, bordure: 0.75, voie: 3.0, ruban: 1.0, objet: 0 };   // distances minimales mur <-> route (m)

const D = new URL('../data/', import.meta.url);
export const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = dx*dx + dz*dz, u = L > 0 ? Math.max(0, Math.min(1, ((x - ax)*dx + (z - az)*dz)/L)) : 0; return Math.hypot(x - ax - u*dx, z - az - u*dz); };

/** garde-fou : bad(x, z) -> nom de la règle violée ('asphalte', 'bordure', 'voie', 'ruban', 'objet') ou null ; lane(x, z) -> distance à la voie la plus proche (toutes voies, y compris privées) */
export function makeGuard(opts = {}) {
  const M = { ...MARGES, ...opts };
  const road = loadMask('roadmask.bin.gz', 1), kerb = loadMask('kerbmask.bin.gz', 0.5), obj = loadMask('objmask.bin.gz', 0.5), lanes = loadLanes();
  // rubans de data/roads.json (routes « en code », demi-largeur w) : index en cases de 16 m
  const roads = JSON.parse(fs.readFileSync(new URL('roads.json', D))), C = 16, cells = new Map();
  for (const r of Object.values(roads)) { const p = r.p; for (let i = 0; i + 3 < p.length; i += 2) { const s = { ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3], w: r.w };
    for (let a = Math.floor(Math.min(s.ax, s.bx)/C - 0.5); a <= Math.floor(Math.max(s.ax, s.bx)/C + 0.5); a++) for (let c = Math.floor(Math.min(s.az, s.bz)/C - 0.5); c <= Math.floor(Math.max(s.az, s.bz)/C + 0.5); c++) { const k = a*100000 + c; (cells.get(k) || cells.set(k, []).get(k)).push(s); } } }
  const ribbon = (x, z) => { const a = cells.get(Math.floor(x/C)*100000 + Math.floor(z/C)); if (!a) return 1e9; let m = 1e9; for (const s of a) m = Math.min(m, segD(x, z, s.ax, s.az, s.bx, s.bz) - s.w); return m; };   // distance au bord du ruban (négatif dedans)
  const ring = (m, x, z, r) => { for (let k = 0; k < 8; k++) { const a = k*Math.PI/4; if (m.get(x + Math.cos(a)*r, z + Math.sin(a)*r)) return true; } return false; };
  const near = (m, x, z, r) => m.get(x, z) || ring(m, x, z, r) || (r > 1 && ring(m, x, z, r/2));   // case + anneau(x) autour du point
  // toutes les voies (privées comprises) pour les portails ; loadLanes ignore les voies noCar : on les ajoute ici
  const E = loadEdges().filter(e => e.noCar && !e.bridge && e.level !== 1), nc = new Map();
  for (const e of E) for (let i = 0; i + 1 < e.pts.length; i++) { const a = e.pts[i], b = e.pts[i + 1]; for (let p = Math.floor(Math.min(a[0], b[0])/C) - 1; p <= Math.floor(Math.max(a[0], b[0])/C) + 1; p++) for (let q = Math.floor(Math.min(a[1], b[1])/C) - 1; q <= Math.floor(Math.max(a[1], b[1])/C) + 1; q++) { const k = p*100000 + q; (nc.get(k) || nc.set(k, []).get(k)).push([a[0], a[1], b[0], b[1]]); } }
  const privLane = (x, z) => { const a = nc.get(Math.floor(x/C)*100000 + Math.floor(z/C)); if (!a) return 1e9; let m = 1e9; for (const s of a) m = Math.min(m, segD(x, z, ...s)); return m; };
  const laneD = (x, z) => { const n = lanes.nearest(x, z, false, 40); return Math.min(n ? n.d : 1e9, privLane(x, z)); };
  return {
    M, road, kerb, obj, lanes, laneD, ribbon,
    bad(x, z, noObj) {
      if (near(road, x, z, M.asphalte)) return 'asphalte';
      if (near(kerb, x, z, M.bordure)) return 'bordure';
      const n = lanes.nearest(x, z, false, M.voie + 0.2); if (n && n.d < M.voie) return 'voie';
      if (ribbon(x, z) < M.ruban) return 'ruban';
      if (!noObj && obj.get(x, z)) return 'objet';
      return null;
    },
  };
}

/** découpe une polyligne en tronçons « bons » (échantillons tous les `step` m) ; retourne { runs: [[[x,z],…]…], cut: {règle: nb d'échantillons}, total, kept (m) } */
export function cutPolyline(pts, guard, step = 0.5, minRun = 1.5, extra = null) {
  const S = []; for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L/step)); for (let k = (i === 1 ? 0 : 1); k <= n; k++) S.push([ax + (bx - ax)*k/n, az + (bz - az)*k/n]); }
  const cut = {}; const ok = S.map(p => { const r = guard.bad(p[0], p[1]) || (extra ? extra(p[0], p[1]) : null); if (r) cut[r] = (cut[r] || 0) + 1; return !r; });
  const runs = []; let cur = null; for (let i = 0; i < S.length; i++) { if (ok[i]) { (cur || (cur = [])).push(S[i]); } else if (cur) { runs.push(cur); cur = null; } } if (cur) runs.push(cur);
  const out = [], len = (r) => { let s = 0; for (let i = 1; i < r.length; i++) s += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]); return s; };
  let kept = 0; for (const r of runs) { const l = len(r); if (l >= minRun) { out.push(simplify(r)); kept += l; } }
  return { runs: out, cut, total: S.length, kept };
}
/** supprime les points quasi alignés (tolérance 5 cm) */
export function simplify(r, tol = 0.05) { if (r.length < 3) return r; const o = [r[0]]; let a = 0; for (let i = 2; i < r.length; i++) { let far = 0; for (let j = a + 1; j < i; j++) far = Math.max(far, segD(r[j][0], r[j][1], r[a][0], r[a][1], r[i][0], r[i][1])); if (far > tol) { o.push(r[i - 1]); a = i - 1; } } o.push(r[r.length - 1]); return o; }
export const r1 = (v) => Math.round(v*10)/10;
export { man, T, TX0, TZ0 };

// ---------- MURS CONTINUS : on DÉPLACE la ligne du mur (jamais de trou) au lieu de la couper ----------
export const K_MAX = 8, STEP = 0.5;
const nrm = (X, Z, i, closed) => { const n = X.length, g = (k) => closed ? (k % n + n) % n : Math.min(Math.max(k, 0), n - 1); const a = g(i - 4), b = g(i + 4); let tx = X[b] - X[a], tz = Z[b] - Z[a]; const l = Math.hypot(tx, tz) || 1; return [-tz/l, tx/l]; };
/** échantillonne une polyligne tous les STEP m ; closed : anneau (le point de fermeture dupliqué est retiré) */
export function densify(pts, closed) {
  let P = pts.slice(); if (closed && P.length > 1 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.05) P.pop(); if (closed) P.push(P[0]);
  const X = [], Z = []; for (let i = 1; i < P.length; i++) { const [ax, az] = P[i - 1], [bx, bz] = P[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L/STEP)); for (let k = 0; k < n; k++) { X.push(ax + (bx - ax)*k/n); Z.push(az + (bz - az)*k/n); } }
  if (!closed) { const l = P[P.length - 1]; X.push(l[0]); Z.push(l[1]); } return { X, Z };
}
/** Ajuste une polyligne pour qu'AUCUN échantillon ne viole le garde-fou (hors 'objet', que le mur existant remplace) en la décalant latéralement (0,5 à K_MAX m, côté qui s'éloigne de la route), avec raccord à 45 °.
 *  Retourne { X, Z, off, bad: [indices encore mauvais], closed, shifted: nb d'échantillons décalés, maxOff } */
export function fitLine(pts, closed, guard, kmax = K_MAX) {
  const { X, Z } = densify(pts, closed), n = X.length, bad = (x, z) => guard.bad(x, z, true), N = [];
  for (let i = 0; i < n; i++) N.push(nrm(X, Z, i, closed));
  const b0 = X.map((x, i) => !!bad(x, Z[i])); const off = new Float64Array(n); const sideAt = new Int8Array(n);
  // runs de mauvais échantillons
  const runs = []; let s = -1; for (let i = 0; i < n; i++) { if (b0[i] && s < 0) s = i; if (!b0[i] && s >= 0) { runs.push([s, i - 1]); s = -1; } } if (s >= 0) runs.push([s, n - 1]);
  if (closed && runs.length > 1 && runs[0][0] === 0 && runs[runs.length - 1][1] === n - 1) { const l = runs.pop(); runs[0][0] = l[0] - n; }
  const at = (i) => (i % n + n) % n; const unres = new Uint8Array(n);
  for (const [a, b] of runs) {
    const pad = 6; let best = null;
    for (const sd of [1, -1]) { const ks = []; let ok = true;
      for (let i = a - pad; i <= b + pad; i++) { const j = at(i); if (!closed && (i < 0 || i >= n)) continue; let k = 0; if (b0[j]) { for (k = STEP; k <= kmax; k += STEP) if (!bad(X[j] + sd*k*N[j][0], Z[j] + sd*k*N[j][1])) break; if (k > kmax) { ok = false; break; } } ks.push([j, k]); }
      if (ok) { const m = Math.max(...ks.map(q => q[1])); if (!best || m < best.m) best = { sd, m, ks }; } }
    if (!best) { for (let i = a; i <= b; i++) if (closed || (i >= 0 && i < n)) unres[at(i)] = 1; continue; }
    for (const [j, k] of best.ks) if (k > 0) { const kk = k + STEP; if (kk > Math.abs(off[j])) { off[j] = best.sd*kk; sideAt[j] = best.sd; } }
  }
  // raccord : |off| décroît d'au plus 1 m par m le long de la ligne (2 passes : sens direct et inverse, avec rebouclage si anneau)
  const sl = STEP, pass = (dir) => { const rep = closed ? 2 : 1; for (let r = 0; r < rep; r++) for (let q = 0; q < n; q++) { const i = dir > 0 ? q : n - 1 - q, p = closed ? at(i - dir) : i - dir; if (p < 0 || p >= n) continue; const v = Math.abs(off[p]) - sl; if (v > Math.abs(off[i]) + 1e-9 && Math.sign(off[p]) !== 0) off[i] = Math.sign(off[p])*v; } };
  { const w = new Float64Array(off); for (let i = 0; i < n; i++) { let m = 0; for (let d = -3; d <= 3; d++) { const j = closed ? at(i + d) : i + d; if (j < 0 || j >= n) continue; if (Math.abs(w[j]) > Math.abs(m)) m = w[j]; } if (Math.abs(m) > Math.abs(off[i])) off[i] = m; } }   // fenêtre glissante : pas de décalage en dents de scie
  pass(1); pass(-1);
  // réparation locale : un échantillon dont le point ou les milieux avec ses voisins sont mauvais reçoit le décalage valide le plus proche de l'actuel (3 balayages)
  const P = (i, o) => [X[i] + o*N[i][0], Z[i] + o*N[i][1]], mid = (i, oi, j, oj) => { const a = P(i, oi), b = P(j, oj); return bad((a[0] + b[0])/2, (a[1] + b[1])/2); };
  const okAt = (i, o) => { const p = P(i, o); if (bad(p[0], p[1])) return false; const pr = closed ? at(i - 1) : i - 1, nx = closed ? at(i + 1) : i + 1; if (pr >= 0 && mid(pr, off[pr], i, o)) return false; if (nx < n && mid(i, o, nx, off[nx])) return false; return true; };
  for (let sw = 0; sw < 3; sw++) for (let i = 0; i < n; i++) { if (unres[i] || okAt(i, off[i])) continue; let fixed = false; for (let d = STEP; d <= 2*kmax && !fixed; d += STEP) for (const sg of [1, -1]) { const o = off[i] + sg*d; if (Math.abs(o) <= kmax && okAt(i, o)) { off[i] = o; fixed = true; break; } } }
  const qx = X.map((x, i) => x + off[i]*N[i][0]), qz = Z.map((z, i) => z + off[i]*N[i][1]);
  const still = []; let shifted = 0, maxOff = 0; for (let i = 0; i < n; i++) { if (Math.abs(off[i]) > 0) { shifted++; maxOff = Math.max(maxOff, Math.abs(off[i])); } if (unres[i] || bad(qx[i], qz[i])) still.push(i); }
  return { X: qx, Z: qz, X0: X, Z0: Z, off, bad: still, closed, shifted, maxOff, n };
}
/** découpe une ligne ajustée aux échantillons restants mauvais : liste de polylignes [[x,z]…] (anneau sans mauvais échantillon : 1 anneau fermé) */
export function pieces(f) {
  const { X, Z, bad, closed, n } = f, isB = new Uint8Array(n); for (const i of bad) isB[i] = 1; const out = [];
  if (!bad.length) { const p = X.map((x, i) => [x, Z[i]]); if (closed) p.push(p[0]); return { closed, parts: [p] }; }
  let start = 0; if (closed) { start = isB.findIndex(v => v === 1); } let cur = null;
  for (let q = 0; q < n; q++) { const i = closed ? (start + q) % n : q; if (isB[i]) { if (cur && cur.length > 1) out.push(cur); cur = null; } else (cur || (cur = [])).push([X[i], Z[i]]); } if (cur && cur.length > 1) out.push(cur);
  return { closed: false, parts: out };
}
export const plen = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };
