// Télécharge, depuis l'API Overpass publique, les données OSM liées à la végétation pour la seule zone du jeu (découpée en sous-boîtes),
// avec pauses, reprises sur plusieurs miroirs et cache disque (un fichier JSON par sous-boîte et par type de requête). Aucune donnée personnelle n'est envoyée.
// Données © les contributeurs d'OpenStreetMap, licence ODbL. Usage : node tools/osm_fetch_arbres.mjs [--force]
import fs from 'fs';
const OUT = 'C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/osm_arbres/'; fs.mkdirSync(OUT, { recursive: true });
const UA = 'bamako-osm-fetch';
const EP = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://lz4.overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
// zone du jeu (calage tools/sens_osm_lib.mjs) + 150 m de marge
const S = 12.6135, N = 12.6655, W = -8.0265, E = -7.9775, NX = 4, NY = 4;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const Q = {
  arbres: (b) => `[out:json][timeout:60];(node["natural"="tree"](${b});node["natural"="tree_row"](${b});way["natural"="tree_row"](${b}););out geom;`,
  zones: (b) => `[out:json][timeout:60];(way["natural"~"^(wood|scrub|wetland|grassland)$"](${b});way["landuse"~"^(forest|grass|meadow|village_green|cemetery|recreation_ground|orchard|farmland|greenfield|plant_nursery)$"](${b});way["leisure"~"^(park|garden|pitch|golf_course|nature_reserve)$"](${b});way["barrier"="hedge"](${b});rel["natural"~"^(wood|scrub|wetland)$"](${b});rel["landuse"~"^(forest|grass|meadow|cemetery|recreation_ground|orchard)$"](${b});rel["leisure"~"^(park|garden|golf_course)$"](${b}););out geom;`,
};
const force = process.argv.includes('--force'); let ok = 0, ko = 0;
for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) for (const k of Object.keys(Q)) {
  const f = `${OUT}${k}_${i}_${j}.json`; if (!force && fs.existsSync(f)) { ok++; continue; }
  const b = [S + (N - S)*j/NY, W + (E - W)*i/NX, S + (N - S)*(j + 1)/NY, W + (E - W)*(i + 1)/NX].map(v => v.toFixed(5)).join(',');
  let done = false, wait = 15000;
  for (let t = 0; t < 12 && !done; t++) {
    const ep = EP[t < 4 ? 0 : t % EP.length];
    try { const r = await fetch(ep, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(Q[k](b)), signal: AbortSignal.timeout(120000) });
      const txt = await r.text(); if (r.ok && txt.startsWith('{') && !/"remark"/.test(txt.slice(0, 600))) { fs.writeFileSync(f, txt); done = true; ok++; console.log('ok', k, i, j, txt.length, ep.slice(8, 25)); }
      else { console.log('fail', k, i, j, r.status, ep.slice(8, 25), txt.slice(0, 80).replace(/\s+/g, ' ')); } }
    catch (e) { console.log('err', k, i, j, ep.slice(8, 25), String(e.message).slice(0, 60)); }
    if (!done) { await sleep(wait); wait = Math.min(wait*1.3, 60000); }
  }
  if (!done) ko++; await sleep(6000);
}
console.log('termine', { ok, ko });
