// Annule tools/corriger_batiments.mjs : pour chaque dalle sauvegardée dans data/tiles_avant_batiments/, remet les sections de bâtiments (pos, col, solid, nombre de sommets n)
// d'origine dans la dalle ACTUELLE, sans toucher aux autres sections (arbres trees/tn, sol, bordures…) qu'un autre outil a pu modifier depuis. Usage : node tools/restaurer_batiments.mjs
import fs from 'fs'; import zlib from 'zlib'; import { fileURLToPath } from 'url';
const DD = fileURLToPath(new URL('../data/', import.meta.url)), BAK = DD + 'tiles_avant_batiments/', CUR = process.env.TILES_DIR ? process.env.TILES_DIR.replace(/\\/g, '/').replace(/\/$/, '') + '/' : DD + 'tiles/';
const rd = (f) => { const b = zlib.gunzipSync(fs.readFileSync(f)), hl = b.readUInt32LE(4), head = JSON.parse(b.subarray(8, 8 + hl).toString().replace(/\0+$/, '')), base = 8 + hl, offs = Object.entries(head.off).sort((a, c) => a[1] - c[1]), secs = {};
  offs.forEach(([k, o], i) => { secs[k] = Buffer.from(b.subarray(base + o, base + (i + 1 < offs.length ? offs[i + 1][1] : b.length - base))); }); return { b, head, secs, order: offs.map(o => o[0]) }; };
let n = 0; for (const f of fs.readdirSync(BAK)) { if (!f.endsWith('.bin.gz')) continue; const old = rd(BAK + f), cur = rd(CUR + f); const head = JSON.parse(JSON.stringify(cur.head)); head.n = old.head.n; const secs = { ...cur.secs }; for (const k of ['pos', 'col', 'solid']) if (old.secs[k]) secs[k] = old.secs[k];
  let o = 0; const off = {}; for (const k of cur.order) { off[k] = o; o += secs[k].length; } head.off = off; const js = Buffer.from(JSON.stringify(head)), hl = Math.ceil((js.length + 1)/4)*4, hb = Buffer.alloc(hl); js.copy(hb); const hdr = Buffer.alloc(8); cur.b.copy(hdr, 0, 0, 8); hdr.writeUInt32LE(hl, 4);
  fs.writeFileSync(CUR + f, zlib.gzipSync(Buffer.concat([hdr, hb, ...cur.order.map(k => secs[k])]), { level: 9 })); n++; }
console.log('dalles restaurées :', n);
