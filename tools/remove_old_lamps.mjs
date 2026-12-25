// Retire des tuiles les anciens lampadaires (mât + bras + luminaire) qui sont remplacés par les lampadaires solaires de js/solar_lamps.js.
// Sans Blender : les mâts sont repérés par les obstacles fins de chaque tuile (cols : rayon 0,1-0,4 m, hauteur 8-14 m, comme dans solar_lamps.js),
// puis on enlève les triangles qui sont entièrement (a) autour de l'axe du mât (rayon + 0,3 m) ou (b) dans la zone des bras (3,6 m autour de l'axe, au-dessus de y1-3,2 m).
// Les points lumineux de nuit (t.lamps) et les obstacles (t.cols) ne changent pas.
// Usage : node tools/remove_old_lamps.mjs [--dry]. Tuiles d'origine gardées dans data/tiles_avant_lampadaires/ (lues en priorité : relancer est sans danger).
import fs from 'fs'; import zlib from 'zlib';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', BK = D + 'tiles_avant_lampadaires/', dry = process.argv.includes('--dry'), QS = 0.02;
const man = JSON.parse(fs.readFileSync(D + 'manifest.json', 'utf8')), TILE = man.tile, TX0 = man.tx0, TZ0 = man.tz0;
const KEEP = fs.existsSync(D + 'lampes_ponts_garder.json') ? JSON.parse(fs.readFileSync(D + 'lampes_ponts_garder.json', 'utf8')).mats : [];   // mâts des ponts du Niger gardés tels quels (photo de l'utilisateur, maj 2412)
const kept = (x, z) => KEEP.some(([a, b]) => (a - x)**2 + (b - z)**2 < 1.0);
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
const tiles = new Map(), poles = [];
for (const t of man.tiles) {
  const tl = parse(fs.readFileSync(src(t.ix, t.iz))); tiles.set(t.ix + '_' + t.iz, tl); const { head, secs } = tl;
  if (secs.pos) { tl.q = new Int16Array(secs.pos.buffer.slice(secs.pos.byteOffset, secs.pos.byteOffset + head.n*6)); tl.c = new Uint8Array(secs.col.buffer.slice(secs.col.byteOffset, secs.col.byteOffset + head.n*4)); }
  if (secs.cols && head.nc) { const f = new Float32Array(secs.cols.buffer.slice(secs.cols.byteOffset, secs.cols.byteOffset + head.nc*20));
    for (let k = 0; k < head.nc; k++) { const r = f[k*5 + 2], hh = f[k*5 + 4] - f[k*5 + 3]; if (r < 0.1 || r > 0.4 || hh < 8 || hh > 14) continue; { const px = f[k*5] + head.ox, pz = f[k*5 + 1] + head.oz; if (kept(px, pz)) continue; poles.push({ x: px, z: pz, r, y0: f[k*5 + 3], y1: f[k*5 + 4] }); } } }
}
console.log('mâts à remplacer:', poles.length);
const ARM = 3.6, ARM_Y = 3.2, removed = new Map(); let nPole = 0, nArm = 0, nHead = 0;
for (const p of poles) {
  const ix = Math.floor((p.x - TX0)/TILE), iz = Math.floor((p.z - TZ0)/TILE);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const key = (ix + a) + '_' + (iz + b), tl = tiles.get(key); if (!tl || !tl.q) continue; const { q, c, head } = tl; let rm = removed.get(key); if (!rm) removed.set(key, rm = new Set());
    for (let i = 0; i < head.n; i += 3) { if (rm.has(i)) continue; let inPole = true, inArm = true;
      for (let k = 0; k < 3; k++) { const x = head.ox + q[(i + k)*3]*QS - p.x, y = q[(i + k)*3 + 1]*QS, z = head.oz + q[(i + k)*3 + 2]*QS - p.z, d = Math.hypot(x, z);
        if (d > p.r + 0.3 || y < p.y0 - 0.3 || y > p.y1 + 0.5) inPole = false; if (d > ARM || y < p.y1 - ARM_Y || y > p.y1 + 1.5) inArm = false; if (!inPole && !inArm) break; }
      if (inPole) { rm.add(i); nPole++; } else if (inArm) { rm.add(i); if (c[i*4 + 3] === 4) nHead++; else nArm++; } } } }
let tot = 0; for (const s of removed.values()) tot += s.size;
console.log('triangles retirés:', tot, '(mât', nPole, '| bras', nArm, '| luminaire émissif', nHead, ')');
if (dry) process.exit(0);
let changed = 0;
for (const t of man.tiles) { const key = t.ix + '_' + t.iz, rm = removed.get(key); if (!rm || !rm.size) continue; const tl = tiles.get(key), { q, c, head } = tl, kq = [], kc = [];
  for (let i = 0; i < head.n; i += 3) { if (rm.has(i)) continue; for (let k = 0; k < 3; k++) { kq.push(q[(i + k)*3], q[(i + k)*3 + 1], q[(i + k)*3 + 2]); kc.push(c[(i + k)*4], c[(i + k)*4 + 1], c[(i + k)*4 + 2], c[(i + k)*4 + 3]); } }
  tl.secs.pos = Buffer.from(new Int16Array(kq).buffer); if (tl.secs.pos.length % 4) tl.secs.pos = Buffer.concat([tl.secs.pos, Buffer.alloc(4 - tl.secs.pos.length % 4)]);
  tl.secs.col = Buffer.from(new Uint8Array(kc)); tl.head.n = kq.length/3; fs.writeFileSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`, build(tl)); t.n = tl.head.n; t.bytes = fs.statSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`).size; changed++; }
man.v = Math.floor(Date.now()/1000); fs.writeFileSync(D + 'manifest.json', JSON.stringify(man)); console.log('tuiles réécrites:', changed);
