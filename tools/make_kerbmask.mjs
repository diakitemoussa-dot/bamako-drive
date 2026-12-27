// Masque de collision des bordures (trottoirs, terre-pleins) : data/kerbmask.bin.gz
// Lit les tuiles : bordures rouge/blanc (section kpos, classe 6) et blocs de terre-plein (classe 9) posés au niveau du sol (y < 2,6 m ; les bordures de ponts sont ignorées),
// rastérise leur emprise au sol en cases de 0,5 m (bit = 1 : bordure). Le jeu (js/kerbs.js + player._collides) empêche la voiture de franchir une bordure.
// Usage : node tools/make_kerbmask.mjs   (à relancer après chaque export des tuiles)
import fs from 'fs'; import zlib from 'zlib';
const D = 'C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/', QS = 0.02, CS = 0.5, YMAX = 2.6;
const man = JSON.parse(fs.readFileSync(D + 'manifest.json', 'utf8'));
const X0 = man.tx0, Z0 = man.tz0, W = Math.round(man.nx * man.tile / CS), H = Math.round(man.nz * man.tile / CS);
const bits = new Uint8Array((W * H + 7) >> 3); let marked = 0, tris = 0, skipped = 0, nbornes = 0;
function parse(buf) {
  const b = zlib.gunzipSync(buf), hl = b.readUInt32LE(4), head = JSON.parse(b.slice(8, 8 + hl).toString().replace(/\0+$/, '')), base = 8 + hl;
  const offs = Object.entries(head.off).sort((a, c) => a[1] - c[1]), secs = {}; offs.forEach(([k, o], i) => { secs[k] = b.slice(base + o, base + (i + 1 < offs.length ? offs[i + 1][1] : b.length - base)); });
  return { head, secs };
}
function mark(ix, iz) { if (ix < 0 || iz < 0 || ix >= W || iz >= H) return; const k = iz * W + ix; if (!((bits[k >> 3] >> (7 - (k & 7))) & 1)) { bits[k >> 3] |= 1 << (7 - (k & 7)); marked++; } }
function raster(ax, az, bx, bz, cx, cz) {
  const minx = Math.min(ax, bx, cx), maxx = Math.max(ax, bx, cx), minz = Math.min(az, bz, cz), maxz = Math.max(az, bz, cz), st = 0.125;
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  for (let x = minx; x <= maxx + 1e-6; x += st) for (let z = minz; z <= maxz + 1e-6; z += st) {
    let inside = true;
    if (Math.abs(d) > 1e-9) { const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, e = -0.05; inside = l1 >= e && l2 >= e && 1 - l1 - l2 >= e; }
    if (inside) mark(Math.floor((x - X0) / CS), Math.floor((z - Z0) / CS));
  }
  // les sommets eux-mêmes (triangles très fins)
  for (const [x, z] of [[ax, az], [bx, bz], [cx, cz]]) mark(Math.floor((x - X0) / CS), Math.floor((z - Z0) / CS));
}
for (const t of man.tiles) {
  const f = D + `tiles/t_${t.ix}_${t.iz}.bin.gz`; if (!fs.existsSync(f)) continue;
  const { head, secs } = parse(fs.readFileSync(f));
  const h0 = secs.h0 ? new Int16Array(secs.h0.buffer.slice(secs.h0.byteOffset, secs.h0.byteOffset + 101 * 101 * 2)) : null;
  const gnd = (x, z) => { if (!h0) return null; const gx = (x - head.ox) / 2.5, gz = (z - head.oz) / 2.5; const i = Math.max(0, Math.min(99, Math.floor(gx))), j = Math.max(0, Math.min(99, Math.floor(gz))), v = h0[j * 101 + i]; return v === -32768 ? null : v / 50; };
  const take =(q, n, sel) => {   // q = Int16Array de n sommets ; sel(i) = faut-il garder le triangle commençant au sommet i
    for (let i = 0; i + 2 < n; i += 3) {
      if (!sel(i)) continue; const P = [0, 1, 2].map(k => [head.ox + q[(i + k) * 3] * QS, q[(i + k) * 3 + 1] * QS, head.oz + q[(i + k) * 3 + 2] * QS]);
      const g0 = gnd((P[0][0] + P[1][0] + P[2][0]) / 3, (P[0][2] + P[1][2] + P[2][2]) / 3) ?? 0;   // maj 2512b (relief) : hauteur comptée depuis le sol h0 de la dalle, plus depuis 0
      if (Math.min(P[0][1], P[1][1], P[2][1]) - g0 > YMAX || Math.max(P[0][1], P[1][1], P[2][1]) - g0 > YMAX + 1.5) { skipped++; continue; }
      tris++; raster(P[0][0], P[0][2], P[1][0], P[1][2], P[2][0], P[2][2]);
    }
  };
  if (secs.kpos && head.nk) take(new Int16Array(secs.kpos.buffer.slice(secs.kpos.byteOffset, secs.kpos.byteOffset + head.nk * 6)), head.nk, () => true);
  // maj bornes (2026-12-25) : bornes rouge/blanc séparées (section kl : lignes 20 cm hors du goudron, une borne 0,40 x 0,20 m tous les 0,90 m, même calcul que js/bornes.js).
  // Franchissables avec une petite secousse (+16 cm, player.js), comme les anciennes bordures : on marque l'emprise de chaque borne.
  if (secs.kl && head.nkl) {
    const q = new Int16Array(secs.kl.buffer.slice(secs.kl.byteOffset, secs.kl.byteOffset + head.nklp * 6)), cnt = new Uint16Array(secs.kln.buffer.slice(secs.kln.byteOffset, secs.kln.byteOffset + head.nkl * 2)), s0s = new Float32Array(secs.kld.buffer.slice(secs.kld.byteOffset, secs.kld.byteOffset + head.nkl * 4));
    let p = 0;
    for (let l = 0; l < head.nkl; l++) {
      const n = cnt[l]; let s = s0s[l];
      for (let i = 0; i + 1 < n; i++) {
        const a = p + i, b = a + 1, ax = head.ox + q[a*3]*QS, ay = q[a*3 + 1]*QS, az = head.oz + q[a*3 + 2]*QS, bx = head.ox + q[b*3]*QS, by = q[b*3 + 1]*QS, bz = head.oz + q[b*3 + 2]*QS, L = Math.hypot(bx - ax, bz - az);
        if (L < 1e-6) continue; const tx = (bx - ax)/L, tz = (bz - az)/L;
        for (let k = Math.ceil(s/0.9 - 1e-9); k*0.9 < s + L - 1e-9; k++) {
          const u = (k*0.9 - s)/L, x = ax + (bx - ax)*u, y = ay + (by - ay)*u, z = az + (bz - az)*u, g0 = gnd(x, z) ?? 0;
          if (y - g0 > YMAX) { skipped++; continue; }
          nbornes++; for (let e = -0.2; e <= 0.2001; e += 0.1) for (let w = -0.1; w <= 0.1001; w += 0.1) mark(Math.floor((x + tx*e - tz*w - X0) / CS), Math.floor((z + tz*e + tx*w - Z0) / CS));
        }
        s += L;
      }
      p += n;
    }
  }
  if (secs.pos && head.n) { const c = new Uint8Array(secs.col.buffer.slice(secs.col.byteOffset, secs.col.byteOffset + head.n * 4)); take(new Int16Array(secs.pos.buffer.slice(secs.pos.byteOffset, secs.pos.byteOffset + head.n * 6)), head.n, i => c[i * 4 + 3] === 9); }
}
const hdr = Buffer.alloc(16); hdr.writeInt32LE(Math.round(X0), 0); hdr.writeInt32LE(Math.round(Z0), 4); hdr.writeInt32LE(W, 8); hdr.writeInt32LE(H, 12);
const gz = zlib.gzipSync(Buffer.concat([hdr, Buffer.from(bits)]), { level: 9 }); fs.writeFileSync(D + 'kerbmask.bin.gz', gz);
console.log('triangles de bordure:', tris, '| bornes:', nbornes, '| ignorés (hors sol):', skipped, '| cases marquées:', marked, '| grille', W, 'x', H, '| fichier', (gz.length / 1e6).toFixed(2), 'Mo');
