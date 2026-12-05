// Rétrécit les terre-pleins du milieu dans les tuiles (même déplacement que dans Blender : data/median_segs.json = arêtes longues du terre-plein avec leur déplacement, coordonnées du jeu).
// Les sommets (goudron classe 2, peinture 8, bordures 9, dessus du terre-plein) à moins de R de l'arête suivent le déplacement : bordures et goudron restent collés.
// Le masque de routes est complété : la bande libérée entre l'ancienne et la nouvelle arête devient du goudron.
// Usage : node tools/narrow_medians.mjs [--dry]. Originaux : data/tiles_avant_median/ et data/roadmask_avant_median.bin.gz (lus en priorité : relancer est sans danger).
import fs from 'fs'; import zlib from 'zlib';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', BK = D + 'tiles_avant_median/', RBK = D + 'roadmask_avant_median.bin.gz', dry = process.argv.includes('--dry'), QS = 0.02, R = 0.9;
const J = JSON.parse(fs.readFileSync(D + 'median_segs.json', 'utf8')), SEGS = J.segs;
const man = JSON.parse(fs.readFileSync(D + 'manifest.json', 'utf8')), TILE = man.tile, TX0 = man.tx0, TZ0 = man.tz0;
if (!fs.existsSync(BK) && !dry) { fs.mkdirSync(BK); for (const t of man.tiles) fs.copyFileSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`, BK + `t_${t.ix}_${t.iz}.bin.gz`); }
if (!fs.existsSync(RBK) && !dry) fs.copyFileSync(D + 'roadmask.bin.gz', RBK);
const src = (ix, iz) => (fs.existsSync(BK + `t_${ix}_${iz}.bin.gz`) ? BK : D + 'tiles/') + `t_${ix}_${iz}.bin.gz`;
function parse(buf) {
  const b = zlib.gunzipSync(buf), hl = b.readUInt32LE(4), head = JSON.parse(b.slice(8, 8 + hl).toString().replace(/\0+$/, '')), base = 8 + hl;
  const offs = Object.entries(head.off).sort((a, c) => a[1] - c[1]), secs = {}; offs.forEach(([k, o], i) => { secs[k] = b.slice(base + o, base + (i + 1 < offs.length ? offs[i + 1][1] : b.length - base)); });
  return { head, secs, order: offs.map(x => x[0]) };
}
function build(t) {
  let off = 0; const blobs = []; t.head.off = {}; for (const k of t.order) { t.head.off[k] = off; blobs.push(t.secs[k]); off += t.secs[k].length; }
  let hb = Buffer.from(JSON.stringify(t.head)); hb = Buffer.concat([hb, Buffer.alloc((4 - hb.length % 4) % 4)]); const pre = Buffer.alloc(8); pre.write('BKT1', 0); pre.writeUInt32LE(hb.length, 4);
  return zlib.gzipSync(Buffer.concat([pre, hb, ...blobs]), { level: 9 });
}
// déplacement en (x, z) : arête longue la plus proche (distance < r, paramètre t dans [-0.03, 1.03]) ; interpolation des déplacements des deux bouts
const BOXES = SEGS.map(s => ({ x0: Math.min(s.a[0], s.b[0]) - R - 2, x1: Math.max(s.a[0], s.b[0]) + R + 2, z0: Math.min(s.a[1], s.b[1]) - R - 2, z1: Math.max(s.a[1], s.b[1]) + R + 2 }));
function disp(x, z, r) {
  let best = null;
  for (let i = 0; i < SEGS.length; i++) { const b = BOXES[i]; if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue; const s = SEGS[i];
    const abx = s.b[0] - s.a[0], abz = s.b[1] - s.a[1], L2 = abx*abx + abz*abz; if (L2 < 1e-9) continue;
    let t = ((x - s.a[0])*abx + (z - s.a[1])*abz)/L2; if (t < -0.03 || t > 1.03) continue; t = Math.max(0, Math.min(1, t));
    const dx = x - (s.a[0] + abx*t), dz = z - (s.a[1] + abz*t), d = Math.hypot(dx, dz);
    if (d < r && (!best || d < best.d)) best = { d, x: s.da[0]*(1 - t) + s.db[0]*t, z: s.da[1]*(1 - t) + s.db[1]*t }; }
  return best;
}
// zone concernée -> tuiles
let X0 = 1e9, X1 = -1e9, Z0 = 1e9, Z1 = -1e9; for (const s of SEGS) for (const p of [s.a, s.b]) { X0 = Math.min(X0, p[0]); X1 = Math.max(X1, p[0]); Z0 = Math.min(Z0, p[1]); Z1 = Math.max(Z1, p[1]); }
X0 -= 4; X1 += 4; Z0 -= 4; Z1 += 4;
// rayons : goudron (2) et peinture (8) 1,5 m (le bord du goudron peut être à >0,9 m de l'arête) ; bordures 0,9 ; dessus du terre-plein (0) 0,5
const stat = {}; let changed = 0, moved = 0;
for (const t of man.tiles) {
  const tx0 = TX0 + t.ix*TILE, tz0 = TZ0 + t.iz*TILE; if (tx0 > X1 || tx0 + TILE < X0 || tz0 > Z1 || tz0 + TILE < Z0) continue;
  const tl = parse(fs.readFileSync(src(t.ix, t.iz))), { head, secs } = tl; if (!secs.pos) continue;
  const q = new Int16Array(secs.pos.buffer.slice(secs.pos.byteOffset, secs.pos.byteOffset + head.n*6)), c = new Uint8Array(secs.col.buffer.slice(secs.col.byteOffset, secs.col.byteOffset + head.n*4)); let n = 0;
  for (let i = 0; i < head.n; i++) { const cl = c[i*4 + 3], y = q[i*3 + 1]*QS; if (cl === 4 || cl === 5 || cl === 7 || cl === 1) continue; if (cl === 0 && y < 0.3) continue;   // ni lumières, ni murs, ni sol bas
    const x = head.ox + q[i*3]*QS, z = head.oz + q[i*3 + 2]*QS, d = disp(x, z, (cl === 2 || cl === 8) ? 1.5 : (cl === 0 ? 0.5 : R)); if (!d || (Math.abs(d.x) < 1e-4 && Math.abs(d.z) < 1e-4)) continue;
    q[i*3] = Math.round((x + d.x - head.ox)/QS); q[i*3 + 2] = Math.round((z + d.z - head.oz)/QS); n++; stat[cl] = (stat[cl] || 0) + 1; }
  if (!n) continue; moved += n; if (dry) continue;
  tl.secs.pos = Buffer.from(q.buffer, q.byteOffset, head.n*6); if (tl.secs.pos.length % 4) tl.secs.pos = Buffer.concat([tl.secs.pos, Buffer.alloc(4 - tl.secs.pos.length % 4)]);
  fs.writeFileSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`, build(tl)); t.bytes = fs.statSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`).size; changed++;
}
console.log('sommets déplacés:', moved, '| par classe:', JSON.stringify(stat), dry ? '(simulation)' : '| tuiles réécrites: ' + changed);
// masque de routes : la bande libérée devient du goudron
const raw = zlib.gunzipSync(fs.readFileSync(fs.existsSync(RBK) ? RBK : D + 'roadmask.bin.gz')), dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
const M = { x0: dv.getInt32(0, true), z0: dv.getInt32(4, true), w: dv.getInt32(8, true), h: dv.getInt32(12, true) }, bits = Buffer.from(raw.subarray(16));
const setBit = (ix, iz) => { if (ix < 0 || iz < 0 || ix >= M.w || iz >= M.h) return; const k = iz*M.w + ix; bits[k >> 3] |= 1 << (7 - (k & 7)); };
const inQuad = (px, pz, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { if (((P[i][1] > pz) !== (P[j][1] > pz)) && (px < (P[j][0] - P[i][0])*(pz - P[i][1])/(P[j][1] - P[i][1]) + P[i][0])) c = !c; } return c; };
let cells = 0;
for (const s of SEGS) { if (Math.abs(s.da[0]) + Math.abs(s.da[1]) + Math.abs(s.db[0]) + Math.abs(s.db[1]) < 1e-3) continue;
  const P = [s.a, s.b, [s.b[0] + s.db[0], s.b[1] + s.db[1]], [s.a[0] + s.da[0], s.a[1] + s.da[1]]];
  const x0 = Math.floor(Math.min(...P.map(p => p[0]))), x1 = Math.ceil(Math.max(...P.map(p => p[0]))), z0 = Math.floor(Math.min(...P.map(p => p[1]))), z1 = Math.ceil(Math.max(...P.map(p => p[1])));
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if (inQuad(x + 0.5, z + 0.5, P)) { setBit(x - M.x0, z - M.z0); cells++; } }
console.log('cases de masque passées en goudron:', cells);
if (dry) process.exit(0);
const out = Buffer.concat([raw.subarray(0, 16), bits]); fs.writeFileSync(D + 'roadmask.bin.gz', zlib.gzipSync(out, { level: 9 }));
man.v = Math.floor(Date.now()/1000); fs.writeFileSync(D + 'manifest.json', JSON.stringify(man)); console.log('masque et manifeste écrits');
