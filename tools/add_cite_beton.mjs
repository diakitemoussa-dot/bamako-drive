// Ajoute aux tuiles le béton autour de la Cité Administrative (objet Blender Cite_Trottoir_Beton, exporté dans data/cite_beton.json en coordonnées du jeu).
// Sans export complet : on ajoute seulement des triangles de classe 0 (sol) dans les tuiles concernées, avec la couleur du béton (même codage que export_a : sRGB ; teinte différente par case de 1 m, façon pavé).
// Usage : node tools/add_cite_beton.mjs [--dry]. Tuiles d'origine gardées dans data/tiles_avant_beton/ (lues en priorité : relancer est sans danger).
// ORDRE si on rejoue tout : remove_old_cite.mjs PUIS add_cite_beton.mjs (remove_old_cite relit data/tiles_avant_cite et effacerait ce béton).
import fs from 'fs'; import zlib from 'zlib';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', BK = D + 'tiles_avant_beton/', dry = process.argv.includes('--dry'), QS = 0.02;
const J = JSON.parse(fs.readFileSync(D + 'cite_beton.json', 'utf8')), TRIS = J.tris, LIN = J.colour_linear;
const man = JSON.parse(fs.readFileSync(D + 'manifest.json', 'utf8')), TILE = man.tile, TX0 = man.tx0, TZ0 = man.tz0;
if (!fs.existsSync(BK) && !dry) { fs.mkdirSync(BK); for (const t of man.tiles) fs.copyFileSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`, BK + `t_${t.ix}_${t.iz}.bin.gz`); }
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
const raw = zlib.gunzipSync(fs.readFileSync(D + 'roadmask.bin.gz')), dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
const M = { x0: dv.getInt32(0, true), z0: dv.getInt32(4, true), w: dv.getInt32(8, true), h: dv.getInt32(12, true), bits: raw.subarray(16) };
const asph = (x, z) => { const ix = Math.floor(x - M.x0), iz = Math.floor(z - M.z0); if (ix < 0 || iz < 0 || ix >= M.w || iz >= M.h) return false; const k = iz*M.w + ix; return (M.bits[k >> 3] >> (7 - (k & 7))) & 1; };
const srgb = c => c <= 0.0031308 ? c*12.92 : 1.055*Math.pow(Math.max(c, 1e-6), 1/2.4) - 0.055;
let rnd = 11; const R = () => (rnd = (rnd*16807) % 2147483647) / 2147483647;
// triangles -> tuiles (par centre), couleur par triangle
const byTile = new Map();
let cellJit = 1, tIdx = 0, onRoad = 0;
for (const T of TRIS) {
  if ((tIdx++ & 1) === 0) cellJit = 1 + (R() - 0.5)*0.26;
  const cx = (T[0][0] + T[1][0] + T[2][0])/3, cz = (T[0][2] + T[1][2] + T[2][2])/3, ix = Math.floor((cx - TX0)/TILE), iz = Math.floor((cz - TZ0)/TILE);
  if (asph(cx, cz) || asph(T[0][0], T[0][2]) || asph(T[1][0], T[1][2]) || asph(T[2][0], T[2][2])) { onRoad++; continue; }   // jamais de béton sur le goudron
  const jit = cellJit, c = LIN.map(v => Math.round(Math.min(1, Math.max(0, srgb(Math.min(1, v*jit))))*255));
  const key = ix + '_' + iz; if (!byTile.has(key)) byTile.set(key, []); byTile.get(key).push({ T, c });
}
console.log('triangles sur le goudron (masque de routes), ignorés:', onRoad, '| gardés:', TRIS.length - onRoad);
console.log('triangles:', TRIS.length, '| tuiles concernées:', byTile.size, JSON.stringify([...byTile].map(([k, v]) => [k, v.length])));
if (dry) process.exit(0);
let changed = 0;
for (const t of man.tiles) { const key = t.ix + '_' + t.iz, add = byTile.get(key); if (!add) continue;
  const tl = parse(fs.readFileSync(src(t.ix, t.iz))), { head, secs } = tl;
  const oldQ = secs.pos ? new Int16Array(secs.pos.buffer.slice(secs.pos.byteOffset, secs.pos.byteOffset + head.n*6)) : new Int16Array(0);
  const oldC = secs.col ? new Uint8Array(secs.col.buffer.slice(secs.col.byteOffset, secs.col.byteOffset + head.n*4)) : new Uint8Array(0);
  const q = Array.from(oldQ), c = Array.from(oldC); let bad = 0;
  for (const { T, c: col } of add) for (let k = 0; k < 3; k++) {
    const x = Math.round((T[k][0] - head.ox)/QS), y = Math.round(T[k][1]/QS), z = Math.round((T[k][2] - head.oz)/QS);
    if (Math.abs(x) > 32767 || Math.abs(y) > 32767 || Math.abs(z) > 32767) bad++; q.push(x, y, z); c.push(col[0], col[1], col[2], 0); }
  if (bad) { console.log('tuile', key, ': sommets hors plage', bad, '-> ignorée'); continue; }
  tl.secs.pos = Buffer.from(new Int16Array(q).buffer); if (tl.secs.pos.length % 4) tl.secs.pos = Buffer.concat([tl.secs.pos, Buffer.alloc(4 - tl.secs.pos.length % 4)]);
  tl.secs.col = Buffer.from(new Uint8Array(c)); tl.head.n = q.length/3; if (!tl.order.includes('pos')) tl.order.unshift('pos'); if (!tl.order.includes('col')) tl.order.push('col');
  fs.writeFileSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`, build(tl)); t.n = tl.head.n; t.bytes = fs.statSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`).size; changed++; }
man.v = Math.floor(Date.now()/1000); fs.writeFileSync(D + 'manifest.json', JSON.stringify(man)); console.log('tuiles réécrites:', changed);
