// Carte PNG de contrôle (outil de vérification) : emprises du jeu (rouge), OSM (bleu), Overture (vert), Google (jaune) sur une fenêtre.
// Usage : node tools/carte_batiments.mjs x0 z0 taille(m) px/m sortie.png [dalles_dir]
import fs from 'fs'; import zlib from 'zlib';
import { allGameBuildings, loadOsmBuildings, loadOverture, loadGoogle, bbox, inside } from './lib_batiments.mjs';
const [x0, z0, S, K, out] = [+process.argv[2], +process.argv[3], +process.argv[4], +process.argv[5], process.argv[6]]; const N = Math.round(S*K), img = Buffer.alloc(N*N*3, 255);
const px = (x, z, c) => { const i = Math.floor((x - x0)*K), j = Math.floor((z - z0)*K); if (i < 0 || j < 0 || i >= N || j >= N) return; const o = (j*N + i)*3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; };
const line = (a, b, c) => { const L = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])*K*1.5)); for (let s = 0; s <= L; s++) px(a[0] + (b[0] - a[0])*s/L, a[1] + (b[1] - a[1])*s/L, c); };
const fill = (r, c, alpha) => { const bb = bbox(r); if (bb[2] < x0 || bb[0] > x0 + S || bb[3] < z0 || bb[1] > z0 + S) return; for (let z = Math.max(bb[1], z0); z < Math.min(bb[3], z0 + S); z += 1/K) for (let x = Math.max(bb[0], x0); x < Math.min(bb[2], x0 + S); x += 1/K) if (inside(x, z, r)) { const i = Math.floor((x - x0)*K), j = Math.floor((z - z0)*K), o = (j*N + i)*3; for (let k = 0; k < 3; k++) img[o + k] = img[o + k]*(1 - alpha) + c[k]*alpha; } };
const G = allGameBuildings(); for (const b of G) fill(b.ring, [230, 60, 60], 0.55);
const cover = (b) => { const bb = bbox(b.ring); let n = 0, c = 0; for (let z = bb[1]; z <= bb[3]; z += 1) for (let x = bb[0]; x <= bb[2]; x += 1) if (inside(x, z, b.ring)) { n++; for (const g of G) if (g.bb && x >= g.bb[0] && x <= g.bb[2] && z >= g.bb[1] && z <= g.bb[3] && inside(x, z, g.ring)) { c++; break; } } return n ? c/n : 1; };
G.forEach(g => { g.bb = bbox(g.ring); });
for (const [L, c] of [[loadGoogle(), [230, 190, 0]], [loadOverture(), [0, 150, 0]], [loadOsmBuildings(), [0, 60, 230]]]) for (const b of L) { const bb = bbox(b.ring); if (bb[2] < x0 || bb[0] > x0 + S || bb[3] < z0 || bb[1] > z0 + S) continue; const absent = cover(b) < 0.1; for (let i = 0; i < b.ring.length; i++) { line(b.ring[i], b.ring[(i + 1) % b.ring.length], absent ? [220, 0, 220] : c); } }
const raw = Buffer.alloc((N*3 + 1)*N); for (let j = 0; j < N; j++) { raw[j*(N*3 + 1)] = 0; img.copy(raw, j*(N*3 + 1) + 1, j*N*3, (j + 1)*N*3); }
const crc = (b) => { let c, t = crc.t || (crc.t = Array.from({ length: 256 }, (_, n) => { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; })); c = 0xffffffff; for (const v of b) c = t[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(N, 0); ih.writeUInt32BE(N, 4); ih[8] = 8; ih[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])); console.log('ok', out);
