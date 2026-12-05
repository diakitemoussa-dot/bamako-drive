// Marquages au sol -> classe 8 « peinture » : les triangles blancs plats posés sur le goudron (lignes, flèches, zébras) passent de la classe 0 à 8,
// pour que le shader de js/world.js les dessine comme de la peinture incrustée dans le goudron (même grain, usure, éclats) au lieu de plaques blanches.
// Détection : classe 0, quasi blanc (r >= 225, g = r, b = r - 1 à 3 : le blanc de Bamako_Marquage / Route_Zebra), face tournée vers le haut,
// et au moins une case de 1 m du masque de routes (data/roadmask.bin.gz) autour de son centre est du goudron.
// Usage : node tools/tag_paint.mjs [--dry]. Tuiles d'origine gardées dans data/tiles_avant_peinture/ (lues en priorité : relancer est sans danger).
import fs from 'fs'; import zlib from 'zlib';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', BK = D + 'tiles_avant_peinture/', dry = process.argv.includes('--dry'), QS = 0.02;
const man = JSON.parse(fs.readFileSync(D + 'manifest.json', 'utf8'));
if (!fs.existsSync(BK) && !dry) { fs.mkdirSync(BK); for (const t of man.tiles) fs.copyFileSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`, BK + `t_${t.ix}_${t.iz}.bin.gz`); }
const src = (ix, iz) => (fs.existsSync(BK + `t_${ix}_${iz}.bin.gz`) ? BK : D + 'tiles/') + `t_${ix}_${iz}.bin.gz`;
const raw = zlib.gunzipSync(fs.readFileSync(D + 'roadmask.bin.gz')), dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
const M = { x0: dv.getInt32(0, true), z0: dv.getInt32(4, true), w: dv.getInt32(8, true), h: dv.getInt32(12, true), bits: raw.subarray(16) };
const asph = (x, z) => { const ix = Math.floor(x - M.x0), iz = Math.floor(z - M.z0); if (ix < 0 || iz < 0 || ix >= M.w || iz >= M.h) return false; const k = iz*M.w + ix; return (M.bits[k >> 3] >> (7 - (k & 7))) & 1; };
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
let tagged = 0, bright = 0, changed = 0;
for (const t of man.tiles) {
  const tl = parse(fs.readFileSync(src(t.ix, t.iz))), { head, secs } = tl; if (!secs.pos || !head.n) continue;
  const q = new Int16Array(secs.pos.buffer.slice(secs.pos.byteOffset, secs.pos.byteOffset + head.n*6)), c = new Uint8Array(secs.col.buffer.slice(secs.col.byteOffset, secs.col.byteOffset + head.n*4)); let n = 0;
  for (let i = 0; i < head.n; i += 3) {
    const r = c[i*4], g = c[i*4 + 1], b = c[i*4 + 2], a = c[i*4 + 3]; if (a !== 0 || r < 225 || Math.abs(g - r) > 1 || r - b < 1 || r - b > 3) continue;
    const P = [0, 1, 2].map(k => [head.ox + q[(i + k)*3]*QS, q[(i + k)*3 + 1]*QS, head.oz + q[(i + k)*3 + 2]*QS]);
    const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2], vx = P[2][0] - P[0][0], vy = P[2][1] - P[0][1], vz = P[2][2] - P[0][2];
    const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx, L = Math.hypot(nx, ny, nz) || 1; if (Math.abs(ny/L) < 0.95) continue; bright++;
    const cx = (P[0][0] + P[1][0] + P[2][0])/3, cz = (P[0][2] + P[1][2] + P[2][2])/3;
    if (!(asph(cx, cz) || asph(cx + 0.9, cz) || asph(cx - 0.9, cz) || asph(cx, cz + 0.9) || asph(cx, cz - 0.9))) continue;
    for (let k = 0; k < 3; k++) c[(i + k)*4 + 3] = 8; n++; }
  tagged += n; if (!n || dry) continue; secs.col = Buffer.from(c); fs.writeFileSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`, build(tl)); t.bytes = fs.statSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`).size; changed++;
}
console.log('triangles blancs plats:', bright, '| passés en classe 8 (peinture):', tagged);
if (dry) process.exit(0);
man.v = Math.floor(Date.now()/1000); fs.writeFileSync(D + 'manifest.json', JSON.stringify(man)); console.log('tuiles réécrites:', changed);
