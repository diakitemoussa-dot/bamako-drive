// Animations du personnage de Taama (clips Mixamo de personnage-sahel.glb) -> squelette à 15 os des piétons de Bamako (js/ped_body.js) : data/ped_anim.json
// SEULES les animations sont reprises (le corps du jeu Bamako reste le même). Le fichier de Taama n'est jamais modifié.
// Méthode (retargeting par rotations monde) : pour chaque os, D(t) = W_anim(t) * W_repos^-1 (rotation monde que fait l'os Mixamo par rapport à sa pose de repos en T),
// puis R_piéton(t) = D(t) * S, où S ramène la direction du segment du piéton au repos (bras le long du corps) sur celle de l'os Mixamo au repos (bras en T).
// Ainsi chaque segment (cuisse, jambe, bras, avant-bras, pied, buste, tête) prend la même direction monde que dans l'animation d'origine, et le plan de flexion (coude, genou) est conservé.
// Le bassin (hanches) donne le déplacement vertical / latéral, mis à l'échelle du piéton (bassin à 0,96 m).
// Usage : node tools/make_ped_anim.mjs [chemin/personnage-sahel.glb]
import fs from 'fs';
const SRC = process.argv[2] || 'C:/Users/Kabakoo Apprenant.e/Desktop/MES PROJETS/mosquee-djenne-copie/assets/models/personnage-sahel.glb';
const OUT = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/ped_anim.json';
const FPS = 30, CLIPS = ['Idle', 'Walk', 'Run', 'Walk Backward', 'Jump', 'Land', 'Wave', 'Punch', 'Cross Punch', 'Kick', 'Victory', 'Hit Reaction'];

// ---------- mini maths (quaternions [x,y,z,w], vecteurs [x,y,z]) ----------
const qmul = (a, b) => [a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1], a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0], a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3], a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2]];
const qinv = a => [-a[0], -a[1], -a[2], a[3]];
const qnorm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v/l); };
const qrot = (q, v) => { const t = [2*(q[1]*v[2] - q[2]*v[1]), 2*(q[2]*v[0] - q[0]*v[2]), 2*(q[0]*v[1] - q[1]*v[0])]; return [v[0] + q[3]*t[0] + q[1]*t[2] - q[2]*t[1], v[1] + q[3]*t[1] + q[2]*t[0] - q[0]*t[2], v[2] + q[3]*t[2] + q[0]*t[1] - q[1]*t[0]]; };
const qslerp = (a, b, t) => { let d = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3]; if (d < 0) { b = b.map(v => -v); d = -d; } if (d > 0.9995) return qnorm(a.map((v, i) => v + (b[i] - v)*t)); const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t)*th)/s, wb = Math.sin(t*th)/s; return a.map((v, i) => v*wa + b[i]*wb); };
const norm3 = v => { const l = Math.hypot(...v) || 1; return v.map(x => x/l); };
const arc = (a, b) => { a = norm3(a); b = norm3(b); const d = a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; if (d > 0.999999) return [0, 0, 0, 1]; if (d < -0.999999) return [1, 0, 0, 0]; const c = [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]]; return qnorm([c[0], c[1], c[2], 1 + d]); };

// ---------- lecture du GLB ----------
const buf = fs.readFileSync(SRC), jl = buf.readUInt32LE(12), J = JSON.parse(buf.slice(20, 20 + jl).toString()), bin = buf.slice(20 + jl + 8);
const { MeshoptDecoder } = await import('file:///C:/Users/Kabakoo%20Apprenant.e/Documents/bamako_game/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'); await MeshoptDecoder.ready;
const vcache = new Map();
function viewBytes(vi) {   // octets d'une vue (décompressés si EXT_meshopt_compression)
  if (vcache.has(vi)) return vcache.get(vi); const v = J.bufferViews[vi], e = v.extensions && v.extensions.EXT_meshopt_compression; let out;
  if (e) { out = new Uint8Array(e.count*e.byteStride); MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, new Uint8Array(bin.buffer, bin.byteOffset + (e.byteOffset || 0), e.byteLength), e.mode, e.filter || 'NONE'); }
  else out = new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset || 0), v.byteLength);
  vcache.set(vi, out); return out;
}
const CT = { 5126: [4, 'getFloat32', 1], 5122: [2, 'getInt16', 32767], 5120: [1, 'getInt8', 127], 5123: [2, 'getUint16', 65535], 5121: [1, 'getUint8', 255] };
const acc = (i) => { const a = J.accessors[i], n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], by = viewBytes(a.bufferView), [sz, fn, nm] = CT[a.componentType], out = new Float32Array(a.count*n), dv = new DataView(by.buffer, by.byteOffset, by.byteLength), stride = J.bufferViews[a.bufferView].byteStride || sz*n;
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) { let x = dv[fn]((a.byteOffset || 0) + k*stride + c*sz, true); if (a.componentType !== 5126 && a.normalized) x = Math.max(-1, x/nm); out[k*n + c] = x; } return { data: out, n, count: a.count }; };
const N = J.nodes, idx = name => N.findIndex(x => x.name === name), parent = {}; N.forEach((n, i) => (n.children || []).forEach(c => parent[c] = i));
const restQ = N.map(n => n.rotation ? n.rotation.slice() : [0, 0, 0, 1]), restT = N.map(n => n.translation ? n.translation.slice() : [0, 0, 0]), restS = N.map(n => n.scale ? n.scale[0] : 1);
function world(nodeIdx, Q, T) {   // rotation et position monde d'un nœud, pour des rotations / translations locales données
  const chain = []; for (let i = nodeIdx; i !== undefined; i = parent[i]) chain.unshift(i);
  let q = [0, 0, 0, 1], p = [0, 0, 0], s = 1;
  for (const i of chain) { const lp = T[i].map(x => x*s), r = qrot(q, lp); p = [p[0] + r[0], p[1] + r[1], p[2] + r[2]]; q = qmul(q, Q[i]); s *= restS[i]; }
  return { q: qnorm(q), p };
}

// ---------- correspondance os piéton <-> os Mixamo (os, enfant qui donne la direction du segment, direction du segment dans la pose de repos du piéton) ----------
const SIN8 = Math.sin(0.14), COS8 = Math.cos(0.14);
const MAP = [   // [os piéton, os Mixamo, enfant Mixamo, direction du segment au repos du piéton]
  [0, 'Hips', 'Spine', [0, 1, 0]], [1, 'Spine2', 'Neck', [0, 1, 0]], [2, 'Head', 'HeadTop_End', [0, 1, 0]],
  [3, 'LeftArm', 'LeftForeArm', [SIN8, -COS8, 0]], [4, 'LeftForeArm', 'LeftHand', [SIN8, -COS8, 0]],
  [5, 'RightArm', 'RightForeArm', [-SIN8, -COS8, 0]], [6, 'RightForeArm', 'RightHand', [-SIN8, -COS8, 0]],
  [7, 'LeftUpLeg', 'LeftLeg', [0, -1, 0]], [8, 'LeftLeg', 'LeftFoot', [0, -1, 0]], [9, 'LeftFoot', 'LeftToeBase', [0, -0.06, 0.135]], [10, 'LeftToeBase', 'LeftToe_End', [0, 0, 1]],
  [11, 'RightUpLeg', 'RightLeg', [0, -1, 0]], [12, 'RightLeg', 'RightFoot', [0, -1, 0]], [13, 'RightFoot', 'RightToeBase', [0, -0.06, 0.135]], [14, 'RightToeBase', 'RightToe_End', [0, 0, 1]]];
const bones = MAP.map(([pb, mn, cn, v0]) => ({ pb, node: idx('mixamorig:' + mn), child: idx('mixamorig:' + cn), v0 }));
const rest = world(idx('mixamorig:Hips'), restQ, restT); const wRest = bones.map(b => world(b.node, restQ, restT));
for (let i = 0; i < bones.length; i++) { const b = bones[i], w = wRest[i], c = world(b.child, restQ, restT); b.S = arc(b.v0, [c.p[0] - w.p[0], c.p[1] - w.p[1], c.p[2] - w.p[2]]); b.Winv = qinv(w.q); }
const hipsRest = rest.p, K = 0.96/hipsRest[1];   // mètres Mixamo -> piéton (bassin à 0,96 m)
console.log('bassin au repos (m) :', hipsRest.map(v => v.toFixed(3)).join(' '), '| échelle', K.toFixed(3));
const footIdx = [idx('mixamorig:LeftFoot'), idx('mixamorig:RightFoot')];

// ---------- clips ----------
const b64 = (arr) => Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString('base64'), out = { fps: FPS, clips: {} };
for (const name of CLIPS) {
  const A = J.animations.find(a => a.name === name); if (!A) { console.log('clip absent :', name); continue; }
  const rot = {}, tra = {}; let dur = 0;
  for (const ch of A.channels) { const s = A.samplers[ch.sampler], t = acc(s.input), v = acc(s.output), node = ch.target.node; dur = Math.max(dur, t.data[t.count - 1]); if (ch.target.path === 'rotation') rot[node] = { t: t.data, v: v.data }; else if (ch.target.path === 'translation') tra[node] = { t: t.data, v: v.data }; }
  const sampleQ = (c, tm) => { const t = c.t, n = t.length; if (tm <= t[0]) return Array.from(c.v.slice(0, 4)); if (tm >= t[n - 1]) return Array.from(c.v.slice((n - 1)*4, n*4)); let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= tm) lo = m; else hi = m; } const u = (tm - t[lo])/(t[hi] - t[lo]); return qslerp(Array.from(c.v.slice(lo*4, lo*4 + 4)), Array.from(c.v.slice(hi*4, hi*4 + 4)), u); };
  const sampleT = (c, tm) => { const t = c.t, n = t.length; if (tm <= t[0]) return Array.from(c.v.slice(0, 3)); if (tm >= t[n - 1]) return Array.from(c.v.slice((n - 1)*3, n*3)); let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= tm) lo = m; else hi = m; } const u = (tm - t[lo])/(t[hi] - t[lo]); return [0, 1, 2].map(k => c.v[lo*3 + k] + (c.v[hi*3 + k] - c.v[lo*3 + k])*u); };
  const nf = Math.max(2, Math.round(dur*FPS)), Q = new Float32Array(nf*15*4), H = new Float32Array(nf*3), fp = [];
  let prev = null;
  for (let f = 0; f < nf; f++) {
    const tm = Math.min(dur, f/FPS*(dur*FPS/(nf - 1 + 1e-9))*0 + f/FPS), q = restQ.map(r => r.slice()), tr = restT.map(r => r.slice());
    for (const k in rot) q[k] = sampleQ(rot[k], tm); for (const k in tra) tr[k] = sampleT(tra[k], tm);
    for (let i = 0; i < bones.length; i++) { const b = bones[i], w = world(b.node, q, tr); let r = qnorm(qmul(qmul(w.q, b.Winv), b.S)); if (b.pb === 10 || b.pb === 14) { /* orteil : suit le pied */ r = Q.slice((f*15 + b.pb - 1)*4, (f*15 + b.pb - 1)*4 + 4).length ? Array.from(Q.slice((f*15 + b.pb - 1)*4, (f*15 + b.pb)*4)) : r; }
      if (prev) { const p = prev[i]; if (p[0]*r[0] + p[1]*r[1] + p[2]*r[2] + p[3]*r[3] < 0) r = r.map(v => -v); } Q.set(r, (f*15 + b.pb)*4); }
    prev = bones.map(b => Array.from(Q.slice((f*15 + b.pb)*4, (f*15 + b.pb)*4 + 4)));
    const hw = world(bones[0].node, q, tr).p; H[f*3] = (hw[0] - hipsRest[0])*K; H[f*3 + 1] = (hw[1] - hipsRest[1])*K; H[f*3 + 2] = (hw[2] - hipsRest[2])*K;
    fp.push(footIdx.map(n => world(n, q, tr).p));   // pieds (pour estimer la vitesse de marche)
  }
  // déplacement horizontal du bassin : retiré (le jeu déplace le personnage) ; garde seulement le balancement autour de la moyenne
  let mx = 0, mz = 0; const loop = !['Jump', 'Land', 'Wave', 'Punch', 'Cross Punch', 'Kick', 'Victory', 'Hit Reaction'].includes(name);
  for (let f = 0; f < nf; f++) { mx += H[f*3]; mz += H[f*3 + 2]; } mx /= nf; mz /= nf; const x0 = H[0], z0 = H[2];
  for (let f = 0; f < nf; f++) { H[f*3] -= loop ? mx : x0; H[f*3 + 2] -= loop ? mz : z0; }
  // repos : la capture de mouvement contient un bruit haute fréquence (quelques dixièmes de degré d'une image à l'autre) qui fait trembler le personnage immobile.
  // Même remède que Taama (app/clip-smooth.js) : moyenne gaussienne des images voisines, en boucle, et balancement du bassin réduit à 35 %.
  const noise = () => { let sum = 0, cnt = 0; for (let f = 1; f < nf - 1; f++) for (let b = 0; b < 15; b++) { const q = (i) => (i*15 + b)*4; let d = 0; const m = [0, 1, 2, 3].map(c => (Q[q(f - 1) + c] + Q[q(f + 1) + c])/2); const l = Math.hypot(...m) || 1; for (let c = 0; c < 4; c++) d += Q[q(f) + c]*m[c]/l; sum += 2*Math.acos(Math.min(1, Math.abs(d)))*180/Math.PI; cnt++; } return sum/cnt; };
  if (name === 'Idle') { const before = noise(), R = 9, SG = 4, ker = []; let ks = 0; for (let i = -R; i <= R; i++) { const g = Math.exp(-i*i/(2*SG*SG)); ker.push(g); ks += g; }
    const Q2 = new Float32Array(Q.length), H2 = new Float32Array(H.length), at = (i) => ((i % nf) + nf) % nf;
    for (let f = 0; f < nf; f++) { for (let b = 0; b < 15; b++) { const ci = (f*15 + b)*4, acc = [0, 0, 0, 0]; for (let k = -R; k <= R; k++) { const j = (at(f + k)*15 + b)*4; let d = 0; for (let c = 0; c < 4; c++) d += Q[ci + c]*Q[j + c]; const sg = d < 0 ? -1 : 1, w = ker[k + R]/ks; for (let c = 0; c < 4; c++) acc[c] += w*sg*Q[j + c]; } const l = Math.hypot(...acc) || 1; for (let c = 0; c < 4; c++) Q2[ci + c] = acc[c]/l; }
      for (let c = 0; c < 3; c++) { let acc = 0; for (let k = -R; k <= R; k++) acc += ker[k + R]/ks*H[at(f + k)*3 + c]; H2[f*3 + c] = acc; } }
    Q.set(Q2); for (let c = 0; c < 3; c++) { let m = 0; for (let f = 0; f < nf; f++) m += H2[f*3 + c]; m /= nf; for (let f = 0; f < nf; f++) H[f*3 + c] = m + (H2[f*3 + c] - m)*0.35; }
    console.log('  repos lissé : bruit image par image', before.toFixed(3), '->', noise().toFixed(3), 'degrés'); }
  // vitesse naturelle (m/s) : vitesse du pied d'appui par rapport au bassin
  let sp = 0, sc = 0; if (/^(Walk|Run)/.test(name) && !/Backward/.test(name)) for (let f = 1; f < nf; f++) { const l = fp[f].map((p, i) => p[1] < fp[f][1 - i][1] ? i : -1).find(x => x >= 0); if (l === undefined) continue; const dz = (fp[f][l][2] - fp[f][l][2]) + ((fp[f][l][2] - fp[f - 1][l][2])); sc++; sp += -dz*K*FPS; }
  const speed = sc ? Math.max(0.1, sp/sc) : 0;
  const q16 = new Int16Array(Q.length), h16 = new Int16Array(H.length); for (let i = 0; i < Q.length; i++) q16[i] = Math.round(Math.max(-1, Math.min(1, Q[i]))*32767); for (let i = 0; i < H.length; i++) h16[i] = Math.round(Math.max(-3.2, Math.min(3.2, H[i]))*10000);
  out.clips[name] = { n: nf, dur: +dur.toFixed(3), loop, speed: +speed.toFixed(2), q: b64(q16), h: b64(h16) };
  console.log(name.padEnd(14), 'images', nf, 'durée', dur.toFixed(2), 'boucle', loop, 'vitesse', speed.toFixed(2), 'bassin y', Math.min(...Array.from({ length: nf }, (_, f) => H[f*3 + 1])).toFixed(3), '..', Math.max(...Array.from({ length: nf }, (_, f) => H[f*3 + 1])).toFixed(3));
}
fs.writeFileSync(OUT, JSON.stringify(out)); console.log('écrit', OUT, (fs.statSync(OUT).size/1024).toFixed(0), 'Ko');
