// Exporte les sens uniques et ronds-points d'OpenStreetMap vers data/sens_osm.json (coordonnées du jeu, tracés orientés dans le sens de circulation autorisé).
// Utilisé par js/wrongway.js (« Sens interdit » du joueur) là où le graphe de circulation n'a pas de voie : 90 km de sens uniques OSM (RN5/RN6, Route de Ségou, trunk, etc.) ne sont pas dans le graphe.
// Format : { v, date, ways: [{ u: 1 si pont / niveau supérieur, r: 1 si rond-point, p: [x0, z0, x1, z1, ...] }] }   (x est, z sud, 0,1 m)
// Usage : node tools/export_sens_osm.mjs
import fs from 'fs'; import { fileURLToPath } from 'url'; import { loadOsm } from './sens_osm_lib.mjs';
const D = fileURLToPath(new URL('../data/', import.meta.url)), osm = loadOsm(), out = [];
for (const W of osm.ways) { if (!W.rule) continue; const pts = W.rule < 0 ? [...W.pts].reverse() : W.pts, p = []; let lx = 1e9, lz = 1e9;
  for (let i = 0; i < pts.length; i++) { const x = +pts[i][0].toFixed(1), z = +pts[i][1].toFixed(1); if (i && i < pts.length - 1 && Math.hypot(x - lx, z - lz) < 1.5) continue; p.push(x, z); lx = x; lz = z; }
  if (p.length >= 4) out.push({ u: W.up ? 1 : 0, r: W.round ? 1 : 0, p }); }
const json = JSON.stringify({ v: 1, date: new Date().toISOString().slice(0, 10), ways: out });
fs.writeFileSync(D + 'sens_osm.json', json); console.log('data/sens_osm.json :', out.length, 'voies,', out.reduce((s, w) => s + w.p.length/2, 0), 'points,', (json.length/1024).toFixed(0), 'Ko');
