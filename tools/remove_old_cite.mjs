// Retire des tuiles l'ANCIEN modèle de la Cité Administrative (murs et vitres des anciennes ailes) : il se superpose au nouveau modèle, qui est dans data/landmarks.glb.
// Sans Blender : les empreintes au sol des anciennes ailes viennent de data/old_cite_footprints.json (sorties de l'ancien objet Cite_Administrative ; x jeu = x Blender, z jeu = -y Blender).
// On enlève seulement les triangles de classe 1 (murs) et 5 (vitres/balcons) dont le centre est dans une empreinte (marge 0,6 m) ; le sol (classe 0) et le reste de la ville ne sont jamais touchés.
// Usage : node tools/remove_old_cite.mjs [--dry]. Tuiles d'origine gardées dans data/tiles_avant_cite/ (lues en priorité : relancer est sans danger).
import fs from 'fs'; import zlib from 'zlib';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', BK = D + 'tiles_avant_cite/', dry = process.argv.includes('--dry'), QS = 0.02, MARGE = 0.6, CLASSES = new Set([1, 5]);
const FP = JSON.parse(fs.readFileSync(D + 'old_cite_footprints.json', 'utf8'));
const man = JSON.parse(fs.readFileSync(D + 'manifest.json', 'utf8'));
// bbox de la zone (en coordonnées jeu)
let X0 = 1e9, X1 = -1e9, Z0 = 1e9, Z1 = -1e9; for (const f of FP) for (const [x, z] of f.poly) { X0 = Math.min(X0, x); X1 = Math.max(X1, x); Z0 = Math.min(Z0, z); Z1 = Math.max(Z1, z); }
X0 -= 5; X1 += 5; Z0 -= 5; Z1 += 5;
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
// point dans polygone (rayon) avec marge : le point ou un de ses voisins à MARGE m est dedans
function inPoly(px, pz, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (((zi > pz) !== (zj > pz)) && (px < (xj - xi)*(pz - zi)/(zj - zi) + xi)) c = !c; } return c; }
const near = (px, pz, f) => inPoly(px, pz, f.poly) || inPoly(px + MARGE, pz, f.poly) || inPoly(px - MARGE, pz, f.poly) || inPoly(px, pz + MARGE, f.poly) || inPoly(px, pz - MARGE, f.poly);
const fbox = FP.map(f => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const [x, z] of f.poly) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); } return [a - 1, b + 1, c - 1, d + 1]; });
const stats = { 1: 0, 5: 0 }, kept = {}; let changed = 0, tris = 0;
for (const t of man.tiles) {
  const tx0 = man.tx0 + t.ix*man.tile, tz0 = man.tz0 + t.iz*man.tile; if (tx0 > X1 || tx0 + man.tile < X0 || tz0 > Z1 || tz0 + man.tile < Z0) continue;
  const tl = parse(fs.readFileSync(src(t.ix, t.iz))), { head, secs } = tl; if (!secs.pos) continue;
  const q = new Int16Array(secs.pos.buffer.slice(secs.pos.byteOffset, secs.pos.byteOffset + head.n*6)), c = new Uint8Array(secs.col.buffer.slice(secs.col.byteOffset, secs.col.byteOffset + head.n*4));
  const kq = [], kc = []; let removed = 0;
  for (let i = 0; i < head.n; i += 3) { const cl = c[i*4 + 3]; let rm = false;
    if (CLASSES.has(cl)) { let cx = 0, cz = 0, ymin = 1e9; for (let k = 0; k < 3; k++) { cx += head.ox + q[(i + k)*3]*QS; cz += head.oz + q[(i + k)*3 + 2]*QS; ymin = Math.min(ymin, q[(i + k)*3 + 1]*QS); } cx /= 3; cz /= 3;
      if (cx > X0 && cx < X1 && cz > Z0 && cz < Z1) for (let f = 0; f < FP.length && !rm; f++) { const b = fbox[f]; if (cx < b[0] || cx > b[1] || cz < b[2] || cz > b[3]) continue; if (near(cx, cz, FP[f])) { rm = true; stats[cl]++; } } }
    if (rm) { removed++; continue; } for (let k = 0; k < 3; k++) { kq.push(q[(i + k)*3], q[(i + k)*3 + 1], q[(i + k)*3 + 2]); kc.push(c[(i + k)*4], c[(i + k)*4 + 1], c[(i + k)*4 + 2], c[(i + k)*4 + 3]); } }
  if (!removed) continue; tris += removed; kept[t.ix + '_' + t.iz] = removed; if (dry) continue;
  tl.secs.pos = Buffer.from(new Int16Array(kq).buffer); if (tl.secs.pos.length % 4) tl.secs.pos = Buffer.concat([tl.secs.pos, Buffer.alloc(4 - tl.secs.pos.length % 4)]);
  tl.secs.col = Buffer.from(new Uint8Array(kc)); tl.head.n = kq.length/3; fs.writeFileSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`, build(tl)); t.n = tl.head.n; t.bytes = fs.statSync(D + `tiles/t_${t.ix}_${t.iz}.bin.gz`).size; changed++;
}
console.log('triangles retirés:', tris, '| murs (classe 1):', stats[1], '| vitres (classe 5):', stats[5], '| tuiles concernées:', Object.keys(kept).length, JSON.stringify(kept));
if (dry) process.exit(0);
man.v = Math.floor(Date.now()/1000); fs.writeFileSync(D + 'manifest.json', JSON.stringify(man)); console.log('tuiles réécrites:', changed);
