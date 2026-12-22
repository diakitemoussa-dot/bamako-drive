// Télécharge, par requêtes HTTP Range (~16 Mo sur les 4 Go de la dalle), la hauteur de canopée à ~1,2 m de résolution de « High Resolution Canopy Height Maps » (Meta + World Resources Institute, 2024,
// images source Maxar 2016-2020), dalle quadkey 033312302, limitée à la zone du jeu. Licence CC BY 4.0 : « Meta and World Resources Institute (WRI) - 2024. High Resolution Canopy Height Maps (CHM). »
// Sortie : blosm_data/canopee/chm_bamako.bin.gz (en-tête JSON + Uint8 de hauteurs en mètres, 255 = hors donnée). Aucune donnée personnelle envoyée (User-Agent générique).
import fs from 'fs'; import zlib from 'zlib';
const U = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/033312302.tif', UA = 'bamako-osm-fetch';
const rng = async (a, b) => { for (let t = 0; t < 5; t++) { try { const r = await fetch(U, { headers: { Range: `bytes=${a}-${b}`, 'User-Agent': UA } }); if (r.ok || r.status === 206) return Buffer.from(await r.arrayBuffer()); } catch (e) {} await new Promise(r => setTimeout(r, 3000*(t + 1))); } throw new Error('range ' + a); };
const R = 6378137, PX = 1.1943285669558783, OX = -939258.2035682457, OY = 1487158.8223163888;
const X = lo => lo*Math.PI/180*R, Y = la => R*Math.log(Math.tan(Math.PI/4 + la*Math.PI/360));
const x0 = Math.floor((X(-8.0265) - OX)/PX), x1 = Math.ceil((X(-7.9775) - OX)/PX), y0 = Math.floor((OY - Y(12.6655))/PX), y1 = Math.ceil((OY - Y(12.6135))/PX), W = x1 - x0, H = y1 - y0;
const offs = await rng(524660 + y0*8, 524660 + y1*8 - 1), cnts = await rng(372 + y0*8, 372 + y1*8 - 1);
const out = new Uint8Array(W*H); let tot = 0;
for (let r0 = 0; r0 < H; r0 += 400) { const r1 = Math.min(H, r0 + 400), a = Number(offs.readBigUInt64LE(r0*8)), last = Number(offs.readBigUInt64LE((r1 - 1)*8)) + Number(cnts.readBigUInt64LE((r1 - 1)*8));
  const buf = await rng(a, last - 1); tot += buf.length;
  for (let r = r0; r < r1; r++) { const o = Number(offs.readBigUInt64LE(r*8)) - a, c = Number(cnts.readBigUInt64LE(r*8)); const row = zlib.inflateSync(buf.subarray(o, o + c));
    for (let i = 1; i < row.length; i++) row[i] = (row[i] + row[i - 1]) & 255;      // prédicteur horizontal (TIFF predictor 2)
    out.set(row.subarray(x0, x1), r*W); }
  console.log('lignes', r1, '/', H, (tot/1e6).toFixed(1), 'Mo'); }
const h = {}; for (const v of out) h[v] = (h[v] || 0) + 1; console.log('histo (valeurs les plus fréquentes)', Object.entries(h).sort((a, b) => b[1] - a[1]).slice(0, 12).map(e => e.join(':')).join(' '));
const head = Buffer.from(JSON.stringify({ src: 'Meta/WRI High Resolution Canopy Height Maps 2024, CC BY 4.0', x0, y0, W, H, px: PX, ox: OX, oy: OY, crs: 'EPSG:3857' }));
const hb = Buffer.alloc(4); hb.writeUInt32LE(head.length);
fs.writeFileSync('C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/canopee/chm_bamako.bin.gz', zlib.gzipSync(Buffer.concat([hb, head, Buffer.from(out)]), { level: 9 }));
