// Télécharge (par requêtes HTTP Range, sans télécharger les 143 Mo) la seule dalle COG de l'ESA WorldCover 10 m (v200, 2021) qui couvre Bamako
// et la découpe sur la zone du jeu. Licence : CC BY 4.0, © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.
// Sortie : blosm_data/worldcover/bamako_wc.json { x0, y0, w, h, lon0, lat0, px, cls: base64(Uint8Array) } (pixels de 10 m, classes ESA : 10 arbres, 20 buissons, 30 herbe, 40 culture, 50 bâti, 60 nu, 80 eau, 90 zone humide).
import fs from 'fs'; import zlib from 'zlib';
const U = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N12W009_Map.tif', UA = 'bamako-osm-fetch';
const rng = async (a, b) => Buffer.from(await (await fetch(U, { headers: { Range: `bytes=${a}-${b}`, 'User-Agent': UA } })).arrayBuffer());
const PX = 3/36000, S = 12.6135, N = 12.6655, W = -8.0265, E = -7.9775;
const x0 = Math.floor((W + 9)/PX), x1 = Math.ceil((E + 9)/PX), y0 = Math.floor((15 - N)/PX), y1 = Math.ceil((15 - S)/PX);
const offs = await rng(13644, 13644 + 1296*4 - 1), cnts = await rng(18828, 18828 + 1296*4 - 1);
const w = x1 - x0, h = y1 - y0, cls = new Uint8Array(w*h);
for (let ty = Math.floor(y0/1024); ty <= Math.floor((y1 - 1)/1024); ty++) for (let tx = Math.floor(x0/1024); tx <= Math.floor((x1 - 1)/1024); tx++) {
  const k = ty*36 + tx, o = offs.readUInt32LE(k*4), c = cnts.readUInt32LE(k*4), t = zlib.inflateSync(await rng(o, o + c - 1)); // tuile 1024 x 1024, 1 octet par pixel
  for (let y = Math.max(y0, ty*1024); y < Math.min(y1, ty*1024 + 1024); y++) for (let x = Math.max(x0, tx*1024); x < Math.min(x1, tx*1024 + 1024); x++) cls[(y - y0)*w + (x - x0)] = t[(y - ty*1024)*1024 + (x - tx*1024)]; }
const hist = {}; for (const v of cls) hist[v] = (hist[v] || 0) + 1; console.log({ w, h, hist });
fs.writeFileSync('C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/worldcover/bamako_wc.json', JSON.stringify({ src: 'ESA WorldCover 10 m 2021 v200, CC BY 4.0', x0, y0, w, h, lon0: -9 + x0*PX, lat0: 15 - y0*PX, px: PX, cls: Buffer.from(cls).toString('base64') }));
