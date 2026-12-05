// Hauteur fine du sol : data/gfine.bin
// La grille de hauteur des tuiles (h0) n'a qu'une mesure tous les 2,5 m : elle ne voit pas le trottoir surélevé (~25 cm) ni les bords de route,
// donc la voiture s'enfonçait dans le trottoir. Ici, pour chaque case de 0,5 m, on garde de combien la VRAIE surface (terrain, trottoir, asphalte des tuiles)
// dépasse h0 (de 2 mm en 2 mm, jusqu'à 0,5 m). Le jeu (js/world.js, ground()) l'ajoute à h0. Ponts/rampes (h1) : inchangés.
// Usage : node tools/make_gfine.mjs   (à relancer après chaque export des tuiles)
import fs from 'fs'; import zlib from 'zlib';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', QS = 0.02, CS = 0.5, N = 500, STEP = 0.002, MAXD = 0.5, MIND = 0.02;
const man = JSON.parse(fs.readFileSync(D + 'manifest.json', 'utf8'));
const CLS = new Set([0, 2, 8]);   // terrain, asphalte, traits : pas les murs (1), l'eau (3), les ponts (12), les blocs de terre-plein (9, gérés par kerbmask)
function parse(buf) {
  const b = zlib.gunzipSync(buf), hl = b.readUInt32LE(4), head = JSON.parse(b.slice(8, 8 + hl).toString().replace(/\0+$/, '')), base = 8 + hl;
  const offs = Object.entries(head.off).sort((a, c) => a[1] - c[1]), secs = {}; offs.forEach(([k, o], i) => { secs[k] = b.slice(base + o, base + (i + 1 < offs.length ? offs[i + 1][1] : b.length - base)); });
  return { head, secs };
}
const chunks = [], index = {}; let off = 0, withData = 0, cells = 0;
for (const t of man.tiles) {
  const f = D + `tiles/t_${t.ix}_${t.iz}.bin.gz`; if (!fs.existsSync(f)) continue;
  const { head, secs } = parse(fs.readFileSync(f)); if (!head.n || !secs.pos || !secs.col || !secs.h0) continue;
  const n = head.n, q = new Int16Array(secs.pos.buffer.slice(secs.pos.byteOffset, secs.pos.byteOffset + n * 6)), col = new Uint8Array(secs.col.buffer.slice(secs.col.byteOffset, secs.col.byteOffset + n * 4));
  const h0 = new Int16Array(secs.h0.buffer.slice(secs.h0.byteOffset, secs.h0.byteOffset + 101 * 101 * 2));
  const H0 = (x, z) => {   // h0 bilinéaire (coordonnées locales à la tuile) ; null si une case manque
    let gx = x / 2.5, gz = z / 2.5; if (gx < 0 || gz < 0 || gx > 100 || gz > 100) return null; let i = Math.min(99, Math.floor(gx)), j = Math.min(99, Math.floor(gz)); const fx = gx - i, fz = gz - j;
    const a = h0[j * 101 + i], b = h0[j * 101 + i + 1], c = h0[(j + 1) * 101 + i], d = h0[(j + 1) * 101 + i + 1]; if (a === -32768 || b === -32768 || c === -32768 || d === -32768) return null;
    return ((a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz) / 50;
  };
  const best = new Float32Array(N * N); let any = false;
  for (let i = 0; i + 2 < n; i += 3) {
    if (!CLS.has(col[i * 4 + 3]) || !CLS.has(col[(i + 1) * 4 + 3]) || !CLS.has(col[(i + 2) * 4 + 3])) continue;
    const V = [0, 1, 2].map(k => [q[(i + k) * 3] * QS, q[(i + k) * 3 + 1] * QS, q[(i + k) * 3 + 2] * QS]);   // x, y, z locaux (la tuile commence à ox, oz : h0 est local à (ox, oz))
    if (Math.min(V[0][1], V[1][1], V[2][1]) > 6 + 1e9) continue;
    const [a, b, c] = V, d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-9) continue;
    const ny = Math.abs(d) / Math.max(1e-9, Math.hypot(...[(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), d])); if (ny < 0.4) continue;   // face presque verticale : pas une surface roulable
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) / CS)), x1 = Math.min(N - 1, Math.floor(Math.max(a[0], b[0], c[0]) / CS)), z0 = Math.max(0, Math.floor(Math.min(a[2], b[2], c[2]) / CS)), z1 = Math.min(N - 1, Math.floor(Math.max(a[2], b[2], c[2]) / CS));
    for (let Z = z0; Z <= z1; Z++) for (let X = x0; X <= x1; X++) {
      const px = (X + 0.5) * CS, pz = (Z + 0.5) * CS, l1 = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / d, l2 = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / d, l3 = 1 - l1 - l2; if (l1 < 0 || l2 < 0 || l3 < 0) continue;
      const y = l1 * a[1] + l2 * b[1] + l3 * c[1], g = H0(px, pz); if (g === null) continue; const dl = y - g; if (dl > MAXD + 0.02 || dl < -0.1) continue; if (dl > best[Z * N + X]) best[Z * N + X] = dl;   // surfaces plus hautes (toits, étages) ou plus basses : ignorées
    }
  }
  const out = new Uint8Array(N * N); let nz = 0; for (let k = 0; k < out.length; k++) { const v = best[k]; if (v >= MIND && v <= MAXD) { out[k] = Math.min(255, Math.round(v / STEP)); nz++; } }
  if (!nz) continue; const gz = zlib.gzipSync(Buffer.from(out.buffer), { level: 9 }); index[t.ix + '_' + t.iz] = [off, gz.length]; chunks.push(gz); off += gz.length; withData++; cells += nz;
}
const hdr = Buffer.from(JSON.stringify({ cs: CS, n: N, step: STEP, tiles: index })), pre = Buffer.alloc(4); pre.writeUInt32LE(hdr.length, 0);
fs.writeFileSync(D + 'gfine.bin', Buffer.concat([pre, hdr, ...chunks]));
console.log('tuiles avec données :', withData, '| cases > 2 cm :', cells, '| taille', (fs.statSync(D + 'gfine.bin').size / 1e6).toFixed(2), 'Mo');
