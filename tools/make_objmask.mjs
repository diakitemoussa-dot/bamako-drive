// Masque de collision des GROS objets (murs, clôtures, piliers, bâtiments bas...) : data/objmask.bin.gz
// Pour chaque triangle vertical (mur) de la géométrie des tuiles, posé au sol et d'au moins 0,7 m de haut, on marque le long de son arête basse
// les cases de 0,5 m. Les bordures basses (< 0,7 m) restent franchissables. Usage : node tools/make_objmask.mjs (à relancer après chaque export des tuiles)
import fs from 'fs'; import zlib from 'zlib';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', QS = 0.02, CS = 0.5, HMIN = 0.7;
const man = JSON.parse(fs.readFileSync(D + 'manifest.json', 'utf8'));
const X0 = man.tx0, Z0 = man.tz0, W = Math.round(man.nx * man.tile / CS), H = Math.round(man.nz * man.tile / CS);
const bits = new Uint8Array((W * H + 7) >> 3); let marked = 0, walls = 0;
function parse(buf) {
  const b = zlib.gunzipSync(buf), hl = b.readUInt32LE(4), head = JSON.parse(b.slice(8, 8 + hl).toString().replace(/\0+$/, '')), base = 8 + hl;
  const offs = Object.entries(head.off).sort((a, c) => a[1] - c[1]), secs = {}; offs.forEach(([k, o], i) => { secs[k] = b.slice(base + o, base + (i + 1 < offs.length ? offs[i + 1][1] : b.length - base)); });
  return { head, secs };
}
function mark(x, z) { const ix = Math.floor((x - X0) / CS), iz = Math.floor((z - Z0) / CS); if (ix < 0 || iz < 0 || ix >= W || iz >= H) return; const k = iz * W + ix; if (!((bits[k >> 3] >> (7 - (k & 7))) & 1)) { bits[k >> 3] |= 1 << (7 - (k & 7)); marked++; } }
const SKIP = new Set([2, 3, 4, 6, 7, 8, 9]);
for (const t of man.tiles) {
  const f = D + `tiles/t_${t.ix}_${t.iz}.bin.gz`; if (!fs.existsSync(f)) continue;
  const { head, secs } = parse(fs.readFileSync(f)); if (!secs.pos || !head.n || !secs.h0) continue;
  const h0 = new Int16Array(secs.h0.buffer.slice(secs.h0.byteOffset, secs.h0.byteOffset + 101 * 101 * 2));
  const gnd = (x, z) => { const gx = (x - head.ox) / 2.5, gz = (z - head.oz) / 2.5; const i = Math.max(0, Math.min(99, Math.floor(gx))), j = Math.max(0, Math.min(99, Math.floor(gz))), v = h0[j * 101 + i]; return v === -32768 ? null : v / 50; };
  const q = new Int16Array(secs.pos.buffer.slice(secs.pos.byteOffset, secs.pos.byteOffset + head.n * 6)), c = new Uint8Array(secs.col.buffer.slice(secs.col.byteOffset, secs.col.byteOffset + head.n * 4));
  for (let i = 0; i + 2 < head.n; i += 3) {
    if (SKIP.has(c[i * 4 + 3])) continue;
    const P = [0, 1, 2].map(k => [head.ox + q[(i + k) * 3] * QS, q[(i + k) * 3 + 1] * QS, head.oz + q[(i + k) * 3 + 2] * QS]);
    const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2], vx = P[2][0] - P[0][0], vy = P[2][1] - P[0][1], vz = P[2][2] - P[0][2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = Math.hypot(nx, ny, nz); if (nl < 1e-6 || Math.abs(ny / nl) > 0.3) continue;   // mur vertical seulement
    const s = P.slice().sort((a, b) => a[1] - b[1]), h = s[2][1] - s[0][1]; if (h < HMIN) continue;
    const g = gnd((s[0][0] + s[1][0]) / 2, (s[0][2] + s[1][2]) / 2); if (g === null || s[0][1] > g + 0.8 || s[0][1] < g - 6) continue;   // posé au sol (pas sur un tablier)
    walls++; const L = Math.hypot(s[1][0] - s[0][0], s[1][2] - s[0][2]), n = Math.max(1, Math.ceil(L / 0.125));
    for (let k = 0; k <= n; k++) mark(s[0][0] + (s[1][0] - s[0][0]) * k / n, s[0][2] + (s[1][2] - s[0][2]) * k / n);
    mark(s[2][0], s[2][2]);
  }
}
// jamais de collision sur le goudron : on efface les cases situées sur la chaussée (roadmask 1 m), sinon des murs/parapets de pont au bord ou sous la route bloqueraient les voitures
{ const rb = zlib.gunzipSync(fs.readFileSync(D + 'roadmask.bin.gz')), rx0 = rb.readInt32LE(0), rz0 = rb.readInt32LE(4), rw = rb.readInt32LE(8), rh = rb.readInt32LE(12); let cleared = 0;
  const road = (x, z) => { const ix = Math.floor(x - rx0), iz = Math.floor(z - rz0); if (ix < 0 || iz < 0 || ix >= rw || iz >= rh) return false; const k = iz * rw + ix; return ((rb[16 + (k >> 3)] >> (7 - (k & 7))) & 1) === 1; };
  for (let iz = 0; iz < H; iz++) for (let ix = 0; ix < W; ix++) { const k = iz * W + ix; if (!((bits[k >> 3] >> (7 - (k & 7))) & 1)) continue; if (road(X0 + (ix + 0.5) * CS, Z0 + (iz + 0.5) * CS)) { bits[k >> 3] &= ~(1 << (7 - (k & 7))); cleared++; } }
  console.log('cases effacées sur le goudron:', cleared); }
// maj 2712b : obstacles posés SUR le goudron qui doivent bloquer quand même (barrières jersey du Monument de la Paix, poteaux des panneaux de direction) : data/objmask_extra.json
if (fs.existsSync(D + 'objmask_extra.json')) { let ex = 0;
  for (const [x1, z1, x2, z2, hw] of JSON.parse(fs.readFileSync(D + 'objmask_extra.json', 'utf8')).segments) {
    const L = Math.hypot(x2 - x1, z2 - z1), ux = L > 1e-6 ? (x2 - x1) / L : 1, uz = L > 1e-6 ? (z2 - z1) / L : 0, n = Math.max(1, Math.ceil(L / 0.125)), m = Math.max(0, Math.ceil(hw / 0.125));
    for (let k = 0; k <= n; k++) for (let j = -m; j <= m; j++) { const w = m ? j / m * hw : 0; mark(x1 + (x2 - x1) * k / n - uz * w, z1 + (z2 - z1) * k / n + ux * w); }
    ex++; }
  console.log('obstacles ajoutés (objmask_extra.json):', ex); }
const hdr = Buffer.alloc(16); hdr.writeInt32LE(Math.round(X0), 0); hdr.writeInt32LE(Math.round(Z0), 4); hdr.writeInt32LE(W, 8); hdr.writeInt32LE(H, 12);
const gz = zlib.gzipSync(Buffer.concat([hdr, Buffer.from(bits)]), { level: 9 }); fs.writeFileSync(D + 'objmask.bin.gz', gz);
console.log('murs:', walls, '| cases:', marked, '| fichier', (gz.length / 1e6).toFixed(2), 'Mo');
