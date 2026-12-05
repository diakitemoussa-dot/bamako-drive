// Routes en code : data/roads.json (lignes centrales + demi-largeur) lues par js/road_gen.js, d'après blosm_data/road_export.json.
// Coordonnées du jeu : x = x Blender, z = -y Blender. Usage : node tools/make_roads_json.mjs
import fs from 'fs'; import zlib from 'zlib';
const src = JSON.parse(fs.readFileSync('C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/road_export.json', 'utf8'));
const SKIP = new Set(['footway', 'path', 'pedestrian', 'track', 'unknown']), CODE = { primary: 1, trunk: 2, secondary: 3, tertiary: 4, unclassified: 5, residential: 6, service: 7 };
const out = []; let skipped = 0, raised = 0;
for (const r of src) {
  if (SKIP.has(r.c) || !CODE[r.c] || r.dense.length < 2) { skipped++; continue; }
  const p = []; for (const [x, y] of r.dense) p.push(Math.round(x * 10) / 10, Math.round(-y * 10) / 10);
  if (Math.max(...r.h) > 0.6) { raised++; out.push({ c: CODE[r.c], w: r.hw, t: r.tw ? 1 : 0, r: 1, h: r.h.map(v => Math.round(v * 10) / 10), p }); continue; }     // routes surélevées (ponts, rampes) : ruban à la hauteur du tablier, hauteurs relatives au sol
  out.push({ c: CODE[r.c], w: r.hw, t: r.tw ? 1 : 0, p });
}
fs.writeFileSync('data/roads.json', JSON.stringify(out));
// contrôle : part des points centraux situés sur le goudron (roadmask)
const rb = zlib.gunzipSync(fs.readFileSync('data/roadmask.bin.gz')), x0 = rb.readInt32LE(0), z0 = rb.readInt32LE(4), W = rb.readInt32LE(8), H = rb.readInt32LE(12);
let on = 0, n = 0; for (const r of out) for (let i = 0; i < r.p.length; i += 2) { n++; const ix = Math.floor(r.p[i] - x0), iz = Math.floor(r.p[i + 1] - z0); if (ix < 0 || iz < 0 || ix >= W || iz >= H) continue; const k = iz * W + ix; if ((rb[16 + (k >> 3)] >> (7 - (k & 7))) & 1) on++; }
console.log('routes:', out.length, '| ignorées:', skipped, '| surélevées:', raised, '| points sur goudron:', (100 * on / n).toFixed(1) + '%', '| taille', (fs.statSync('data/roads.json').size / 1e6).toFixed(2), 'Mo');
