// Télécharge, depuis l'API Overpass publique, les lampadaires OpenStreetMap (highway=street_lamp, man_made=street_lamp) et les routes éclairées (lit=yes)
// pour la seule zone du jeu (sous-boîtes, pauses, reprise sur plusieurs miroirs, cache disque). Aucune donnée personnelle n'est envoyée (agent générique).
// Données © les contributeurs d'OpenStreetMap, licence ODbL. Usage : node tools/osm_fetch_lampadaires.mjs [--force]
import fs from 'fs';
const OUT = 'C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/osm_lampadaires/'; fs.mkdirSync(OUT, { recursive: true });
const UA = 'osm-research-script/1.0';
const EP = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://lz4.overpass-api.de/api/interpreter', 'https://overpass.openstreetmap.fr/api/interpreter'];
const S = 12.6135, N = 12.6655, W = -8.0265, E = -7.9775, NX = 3, NY = 3;   // zone du jeu + marge (calage tools/sens_osm_lib.mjs)
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const Q = {
  lampes: (b) => `[out:json][timeout:90];(node["highway"="street_lamp"](${b});node["man_made"="street_lamp"](${b});node["man_made"="mast"]["tower:type"="lighting"](${b}););out;`,
  eclaire: (b) => `[out:json][timeout:90];(way["highway"]["lit"~"^(yes|24/7|automatic)$"](${b}););out geom;`,
};
const force = process.argv.includes('--force'); let ok = 0, ko = 0;
for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) for (const k of Object.keys(Q)) {
  const f = `${OUT}${k}_${i}_${j}.json`; if (!force && fs.existsSync(f)) { ok++; continue; }
  const b = [S + (N - S)*j/NY, W + (E - W)*i/NX, S + (N - S)*(j + 1)/NY, W + (E - W)*(i + 1)/NX].map(v => v.toFixed(5)).join(',');
  let done = false, wait = 10000;
  for (let t = 0; t < 10 && !done; t++) {
    const ep = EP[t % EP.length];
    try { const r = await fetch(ep, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(Q[k](b)), signal: AbortSignal.timeout(120000) });
      const txt = await r.text(); if (r.ok && txt.startsWith('{') && !/"remark"/.test(txt.slice(0, 600))) { fs.writeFileSync(f, txt); done = true; ok++; console.log('ok', k, i, j, txt.length, ep.slice(8, 25)); }
      else console.log('fail', k, i, j, r.status, ep.slice(8, 25), txt.slice(0, 80).replace(/\s+/g, ' ')); }
    catch (e) { console.log('err', k, i, j, ep.slice(8, 25), String(e.message).slice(0, 60)); }
    if (!done) { await sleep(wait); wait = Math.min(wait*1.3, 40000); }
  }
  if (!done) ko++; await sleep(4000);
}
console.log('termine', { ok, ko });
