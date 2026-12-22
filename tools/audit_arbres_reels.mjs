// Audit de fidélité : compare les arbres du jeu (dalles d'un dossier) aux DONNÉES RÉELLES de Bamako (OSM, canopée Meta/WRI, ESA WorldCover). Lecture seule.
//  - rappel : part des cimes réelles de la canopée (hors bâtiments) qui ont un arbre du jeu à moins de 4 m ; part des arbres OSM (natural=tree) présents à moins de 3 m
//  - précision : part des arbres du jeu qui ont une raison réelle (canopée >= 2 m à moins de 3 m, zone OSM arborée, WorldCover « arbres/buissons », arbre OSM) ; le reste est « sans raison réelle »
//  - surfaces boisées OSM (bois, vergers, parcs, cimetières…) : nombre d'arbres du jeu par hectare et zones vides ; couverture de canopée du jeu vs réelle par cases de 500 m (corrélation)
// Usage : node tools/audit_arbres_reels.mjs --dir=data/tiles_avant_arbres --tag=original   (puis --dir=data/tiles_avant_arbresreels --tag=avant, --dir=data/tiles --tag=apres)   -> data/audit_arbres_reels.json
import fs from 'fs'; import { fileURLToPath } from 'url';
import { man, readTile, D } from './lib_tuiles_arbres.mjs';
import { loadChm, loadWc, detectCrowns } from './lib_reel.mjs';
import { loadOsmArbres, inZone } from './osm_arbres_lib.mjs';
const { dims } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('../js/tree_species.js', import.meta.url), 'utf8')));
const arg = (k, d) => (process.argv.find(a => a.startsWith('--' + k + '=')) || '').slice(k.length + 3) || d;
const dir = arg('dir', 'data/tiles'), tag = arg('tag', 'apres'), DIR = fileURLToPath(new URL('../' + dir, import.meta.url));
const CH = loadChm(), WC = loadWc(), O = loadOsmArbres(), crowns = detectCrowns({ hmin: 2.5 });
// arbres du jeu
const G = []; for (const m of man.tiles) { const t = readTile(m.ix, m.iz, DIR); if (!t) continue;
  for (let k = 0; k < (t.head.nt || 0); k++) G.push({ x: t.trees[k*6] + t.ox, z: t.trees[k*6 + 2] + t.oz, R: t.trees[k*6 + 5], H: t.trees[k*6 + 3] + t.trees[k*6 + 4], src: 'herite' });
  if (t.head.ntn && t.secs.tn) { const b = t.secs.tn; for (let k = 0; k < t.head.ntn; k++) { const sb = b.readUInt8(k*8 + 6), x = b.readInt16LE(k*8)*0.05 + t.ox, z = b.readInt16LE(k*8 + 2)*0.05 + t.oz, d = dims(sb & 15, b.readUInt8(k*8 + 7), x, z, sb >> 4); G.push({ x, z, R: d.R, H: d.th + d.ch, src: 'nouveau', sp: sb & 15 }); } } }
const idx = new Map(), K = 10, key = (x, z) => Math.floor(x/K)*100000 + Math.floor(z/K); for (const g of G) { const k = key(g.x, g.z); (idx.get(k) || idx.set(k, []).get(k)).push(g); }
const near = (x, z, r) => { const out = []; for (let a = Math.floor((x - r)/K); a <= Math.floor((x + r)/K); a++) for (let b = Math.floor((z - r)/K); b <= Math.floor((z + r)/K); b++) for (const g of idx.get(a*100000 + b) || []) if (Math.hypot(g.x - x, g.z - z) <= r) out.push(g); return out; };
const chmMax = (x, z, r) => { let m = 0; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const h = CH.at(x + a, z + b); if (h !== 255 && h > m) m = h; } return m; };
const ZK = new Set(['bois', 'verger', 'parc', 'cimetiere', 'broussaille', 'zone_humide', 'golf']), zones = O.zones.filter(z => ZK.has(z.kind));
const osmIdx = new Map(); for (const t of O.trees) { const k = key(t.x, t.z); (osmIdx.get(k) || osmIdx.set(k, []).get(k)).push(t); }
const osmNear = (x, z, r) => { for (let a = Math.floor((x - r)/K); a <= Math.floor((x + r)/K); a++) for (let b = Math.floor((z - r)/K); b <= Math.floor((z + r)/K); b++) for (const t of osmIdx.get(a*100000 + b) || []) if (Math.hypot(t.x - x, t.z - z) <= r) return true; return false; };
// 1) précision
const why = { canopee_reelle: 0, zone_osm_arboree: 0, worldcover_arbres: 0, arbre_osm: 0, sans_raison_reelle: 0 }, whyBy = { herite: { ...why }, nouveau: { ...why } };
for (const g of G) { let w; if (osmNear(g.x, g.z, 4)) w = 'arbre_osm'; else if (chmMax(g.x, g.z, 3) >= 2) w = 'canopee_reelle'; else if (zones.some(z => inZone(z, g.x, g.z))) w = 'zone_osm_arboree'; else { const c = WC.at(g.x, g.z); w = c === 10 || c === 20 ? 'worldcover_arbres' : 'sans_raison_reelle'; } why[w]++; whyBy[g.src][w]++; }
// 2) rappel : cimes réelles (hors bâtiments : on ne garde que celles dont le centre est dans une dalle du jeu) et arbres OSM
let rc = 0, rcHit = 0; for (const c of crowns) { rc++; if (near(c.x, c.z, 4).length) rcHit++; }
let ot = 0, otHit = 0; for (const t of O.trees) { ot++; if (near(t.x, t.z, 3).length) otHit++; }
// 3) surfaces boisées OSM
const zs = {}; for (const z of zones) { if (z.area < 150) continue; let n = 0; for (const g of G) if (g.x > z.bb[0] && g.x < z.bb[2] && g.z > z.bb[1] && g.z < z.bb[3] && inZone(z, g.x, g.z)) n++; const e = zs[z.kind] || (zs[z.kind] = { zones: 0, ha: 0, arbres: 0, vides: 0 }); e.zones++; e.ha += z.area/1e4; e.arbres += n; if (!n) e.vides++; }
for (const e of Object.values(zs)) { e.ha = +e.ha.toFixed(1); e.arbres_par_ha = +(e.arbres/Math.max(e.ha, 1e-6)).toFixed(1); }
// 4) couverture de canopée par cases de 500 m : réelle (pixels >= 2 m) vs jeu (surface des couronnes)
const CS = 500, cells = new Map(); const cell = (x, z) => { const k = Math.floor(x/CS) + ',' + Math.floor(z/CS); return cells.get(k) || cells.set(k, { real: 0, game: 0, n: 0 }).get(k); };
for (let j = 0; j < CH.Hh; j += 2) for (let i = 0; i < CH.W; i += 2) { const h = CH.d[j*CH.W + i]; if (h === 255) continue; const [x, z] = CH.inv(i + 0.5, j + 0.5); if (x < -2400 || x > 2600 || z < -2800 || z > 2700) continue; const c = cell(x, z); c.tot = (c.tot || 0) + 1; if (h >= 2) c.real++; }
for (const g of G) { const c = cell(g.x, g.z); c.game += Math.PI*g.R*g.R*0.7; c.n++; }
const arr = [...cells.values()].filter(c => c.tot > 1500).map(c => ({ real: c.real/c.tot, game: Math.min(1, c.game/(c.tot*4*CH.pxm*CH.pxm)), n: c.n })), mean = (f) => arr.reduce((s, c) => s + f(c), 0)/arr.length;
const mr = mean(c => c.real), mg = mean(c => c.game), cov = mean(c => (c.real - mr)*(c.game - mg)), vr = mean(c => (c.real - mr)**2), vg = mean(c => (c.game - mg)**2), corr = cov/Math.sqrt(vr*vg);
const res = { dossier: dir, arbres_jeu: G.length, herites: G.filter(g => g.src === 'herite').length, nouveaux: G.filter(g => g.src === 'nouveau').length,
  precision: { ...why, part_avec_raison_reelle: +(1 - why.sans_raison_reelle/G.length).toFixed(3), herites: whyBy.herite, nouveaux: whyBy.nouveau },
  rappel: { cimes_reelles: rc, cimes_reelles_avec_arbre_du_jeu_a_4m: rcHit, part: +(rcHit/rc).toFixed(3), arbres_osm: ot, arbres_osm_a_3m: otHit, part_osm: ot ? +(otHit/ot).toFixed(3) : null },
  zones_osm_arborees: zs, couverture_par_cases_500m: { cases: arr.length, couverture_reelle_moyenne: +mr.toFixed(3), couverture_jeu_moyenne: +mg.toFixed(3), correlation: +corr.toFixed(3) } };
const out = new URL('audit_arbres_reels.json', D); let all = {}; try { all = JSON.parse(fs.readFileSync(out)); } catch (e) {} all[tag] = res; fs.writeFileSync(out, JSON.stringify(all, null, 1)); console.log(tag, JSON.stringify(res, null, 1));
