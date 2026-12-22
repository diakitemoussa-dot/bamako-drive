// Contrôle (LECTURE SEULE) des sens de circulation du jeu contre OpenStreetMap : sens uniques, ronds-points, sens interdits.
//  - A) graphe -> OSM : chaque CHAUSSÉE du graphe (route + sens + niveau, voir sens_osm_lib.mjs) est comparée à la voie OSM parallèle la plus proche (même niveau : sol / pont) ;
//       si c'est une voie à sens unique (oneway=yes / -1, junction=roundabout), la chaussée doit rouler dans le même sens, sinon c'est un CONTRESENS.
//  - B) OSM -> graphe : pour chaque voie OSM à sens unique, le graphe doit contenir une voie de circulation dans le bon sens à proximité (et pas seulement des voies à contresens) ;
//       sinon la rue est « absente du graphe » (rue OSM hors des routes générées du jeu) ou « entièrement à contresens ».
//  - C) ronds-points du jeu (blosm_data/roundabouts.json) : tout tronçon de l'anneau tourné dans le sens horaire est à contresens (conduite à droite : sens inverse des aiguilles d'une montre).
//  - E) voies interdites aux voitures (accès privé / zone militaire / piétonnes / marché / terrain de sport) : chaque arête concernée doit porter le drapeau noCar (16e valeur de graph.json).
//  - D) graphe : nœuds sans sortie / sans entrée (voitures qui disparaissent), demi-tours entre routes différentes, restrictions de virage OSM (type=restriction).
// Les données OSM brutes sont lues dans blosm_data/osm (voir osm_parse.mjs) ; calage OSM -> jeu : voir sens_osm_lib.mjs.
// Usage : node tools/verify_sens_osm.mjs [--avant] [--graph=graph_xxx.json --pts=graph_pts_xxx.bin.gz] [--json=chemin_rapport.json] [--rues]
//   --avant : contrôle la sauvegarde data/graph_avant_osm.json (état avant l'application d'OpenStreetMap) ; --rues : détaille toutes les rues ; code de sortie 1 si un contresens subsiste.
import fs from 'fs'; import { fileURLToPath } from 'url'; import { loadOsm, loadGraph, classifyGroups, findNoCar, nameOf } from './sens_osm_lib.mjs';
const D = fileURLToPath(new URL('../data/', import.meta.url)), arg = (k) => { const a = process.argv.find(s => s.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : null; }, has = (k) => process.argv.includes('--' + k);
const J = D + (arg('graph') || (has('avant') ? 'graph_avant_osm.json' : 'graph.json')), P = D + (arg('pts') || (has('avant') ? 'graph_pts_avant_osm.bin.gz' : 'graph_pts.bin.gz'));
const osm = loadOsm(), { O, ways } = osm, G = loadGraph(J, P), { E, px, pz, head } = G;
// ---------- A) graphe -> OSM ----------
const { groups, ambigus } = classifyGroups(G, osm);
const S = { aretes: E.length, chaussees: groups.size, chaussees_verifiees: 0, conformes: 0, partielles: 0, douteuses: 0, contresens: 0, aretes_verifiees: 0, aretes_contresens: 0, longueur_verifiee_m: 0, longueur_contresens_m: 0, ambigus_echantillons: ambigus };
const A_bad = [], A_doubt = [], A_part = [], streets = new Map(), st = (name) => { let s = streets.get(name); if (!s) streets.set(name, s = { chaussees_verifiees: 0, conformes: 0, partielles: 0, douteuses: 0, contresens: 0, osm_tronc_m: 0, osm_servis_m: 0, osm_absents_m: 0, osm_contresens_seul_m: 0 }); return s; };
for (const q of groups.values()) { if (q.verdict === 'non_verifiee') continue; S.chaussees_verifiees++; S.aretes_verifiees += q.es.length; S.longueur_verifiee_m += q.len; const e0 = q.es[0], W = q.bad ? q.Wb : q.Wo, s = st(nameOf(W)); s.chaussees_verifiees++;
  const rec = { aretes: q.es.map(e => e.id), route: q.road, sens: q.dir, rue: nameOf(W), osm_way: W.id, rond_point: W.round, echantillons_mauvais: q.bad, sur: q.dec, x: Math.round(px(e0, e0.n >> 1)), z: Math.round(pz(e0, e0.n >> 1)), long_m: Math.round(q.len), chaussee_opposee: q.opp ? q.opp.verdict : 'aucune' };
  if (q.verdict === 'conforme') { S.conformes++; s.conformes++; } else if (q.verdict === 'contresens') { S.contresens++; S.aretes_contresens += q.es.length; S.longueur_contresens_m += q.len; s.contresens++; A_bad.push(rec); }
  else if (q.verdict === 'douteuse') { S.douteuses++; s.douteuses++; A_doubt.push(rec); } else { S.partielles++; s.partielles++; A_part.push(rec); } }
S.longueur_contresens_m = Math.round(S.longueur_contresens_m); S.longueur_verifiee_m = Math.round(S.longueur_verifiee_m);
// ---------- B) OSM -> graphe ----------
const GC = 20, gg = new Map(); for (const e of E) for (let i = 0; i < e.n; i += 2) { const k = Math.floor(px(e, i)/GC) + ',' + Math.floor(pz(e, i)/GC); let a = gg.get(k); if (!a) gg.set(k, a = []); a.push(e.id*4096 + i); }
function servi(x, z, hx, hz, up, rule, R = 12) { let okd = 1e9, badd = 1e9; const cx = Math.floor(x/GC), cz = Math.floor(z/GC);
  for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) { const l = gg.get(a + ',' + b); if (!l) continue; for (const v of l) { const e = E[(v/4096) | 0], i = v % 4096; if (e.up !== up) continue; const d = Math.hypot(px(e, i) - x, pz(e, i) - z); if (d > R) continue; const [ex, ez] = head(e, i), cs = ex*hx + ez*hz; if (Math.abs(cs) < 0.75) continue; if (cs*rule > 0) okd = Math.min(okd, d); else badd = Math.min(badd, d); } }
  return okd < 1e9 ? 'ok' : badd < 1e9 ? 'contre' : 'absent'; }
const B = { voies_osm_sens_unique: 0, longueur_osm_m: 0, servi_m: 0, contresens_seul_m: 0, absent_du_graphe_m: 0 }, B_bad = []; const B_ring = { voies: 0, long_m: 0, servi_m: 0, contresens_seul_m: 0, absent_m: 0 };
for (const W of ways) { if (!W.rule) continue; B.voies_osm_sens_unique++; const s = st(nameOf(W)); let sv = 0, ct = 0, ab = 0;
  for (let i = 1; i < W.pts.length; i++) { const [ax, az] = W.pts[i - 1], [bx, bz] = W.pts[i], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue; const hx = (bx - ax)/L, hz = (bz - az)/L, k = Math.max(1, Math.round(L/6)); for (let q = 0; q < k; q++) { const t = (q + 0.5)/k, r = servi(ax + (bx - ax)*t, az + (bz - az)*t, hx, hz, W.up, W.rule), l = L/k; if (r === 'ok') sv += l; else if (r === 'contre') ct += l; else ab += l; } }
  B.longueur_osm_m += W.len; B.servi_m += sv; B.contresens_seul_m += ct; B.absent_du_graphe_m += ab; s.osm_tronc_m += W.len; s.osm_servis_m += sv; s.osm_contresens_seul_m += ct; s.osm_absents_m += ab;
  if (W.round) { B_ring.voies++; B_ring.long_m += W.len; B_ring.servi_m += sv; B_ring.contresens_seul_m += ct; B_ring.absent_m += ab; }
  if (ct > 0.4*W.len && ct > 15) B_bad.push({ osm_way: W.id, rue: nameOf(W), rond_point: W.round, long_m: Math.round(W.len), contresens_seul_m: Math.round(ct), x: Math.round(W.pts[W.pts.length >> 1][0]), z: Math.round(W.pts[W.pts.length >> 1][1]) }); }
for (const o of [B, B_ring]) for (const k of Object.keys(o)) if (k.endsWith('_m')) o[k] = Math.round(o[k]);
// ---------- C) ronds-points du jeu ----------
const C_res = { anneaux: 0, aretes_sur_anneau: 0, horaires_a_contresens: 0, anticlockwise_ok: 0 }, C_bad = [];
try { const RB = JSON.parse(fs.readFileSync('C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/roundabouts.json', 'utf8')); C_res.anneaux = RB.length;
  for (const r of RB) { const cx = r.cx, cz = -r.cy; for (const e of E) { if (e.level !== 0 || e.n < 3) continue; let on = 0, cr = 0; for (let i = 0; i < e.n; i++) { const x = px(e, i), z = pz(e, i), d = Math.hypot(x - cx, z - cz); if (Math.abs(d - r.r) < Math.max(3.5, r.hw*2)) { on++; if (i + 1 < e.n) cr += (x - cx)*(pz(e, i + 1) - z) - (z - cz)*(px(e, i + 1) - x); } }
    if (on >= Math.max(4, e.n*0.6)) { C_res.aretes_sur_anneau++; if (cr > 0) { C_res.horaires_a_contresens++; C_bad.push({ arete: e.id, x: Math.round(cx), z: Math.round(cz), rayon: Math.round(r.r) }); } else C_res.anticlockwise_ok++; } } } } catch (err) { C_res.erreur = String(err.message || err); }
// ---------- D) graphe : cul-de-sac, demi-tours, restrictions ----------
const outN = new Map(), inN = new Map(); for (const e of E) { outN.set(e.from, (outN.get(e.from) || 0) + 1); inN.set(e.to, (inN.get(e.to) || 0) + 1); }
const nodes = new Set([...outN.keys(), ...inN.keys()]); const sansSortie = [...nodes].filter(v => !outN.get(v)), sansEntree = [...nodes].filter(v => !inN.get(v));
const demiTour = []; { const outs = new Map(); for (const e of E) { if (!outs.has(e.from)) outs.set(e.from, []); outs.get(e.from).push(e); }
  for (const a of E) for (const b of outs.get(a.to) || []) { if (a.up !== b.up) continue; const [ax, az] = head(a, a.n - 1), [bx, bz] = head(b, 0); if (ax*bx + az*bz < -0.8 && b.road !== a.road) demiTour.push([a.id, b.id]); } }
const restr = [...O.rels.values()].filter(r => r.tags.type === 'restriction'); const rcount = {}; for (const r of restr) rcount[r.tags.restriction || '?'] = (rcount[r.tags.restriction || '?'] || 0) + 1;
// ---------- E) voies interdites aux voitures ----------
const nc = findNoCar(G, osm), E_res = { attendues: nc.size, signalees_noCar: [...nc.keys()].filter(id => G.meta[id][15] === 1).length, longueur_m: Math.round([...nc.keys()].reduce((a, id) => a + E[id].len, 0)), noCar_total_dans_graphe: G.meta.filter(m => m[15] === 1).length }; E_res.manquantes = E_res.attendues - E_res.signalees_noCar;
const rep = { graphe: J.replace(/^.*[\\/]/, ''), date: new Date().toISOString(),
  osm: { voies_conduite: ways.length, voies_sens_unique: ways.filter(w => w.rule && !w.round).length, ronds_points: ways.filter(w => w.round).length, voies_sens_inverse_oneway_moins1: ways.filter(w => w.rule === -1).length },
  A_graphe_vers_osm: S, B_osm_vers_graphe: B, B_ronds_points_osm: B_ring, C_ronds_points_du_jeu: C_res,
  E_voies_interdites_voitures: E_res, D_graphe: { noeuds: nodes.size, noeuds_sans_sortie: sansSortie.length, noeuds_sans_entree: sansEntree.length, transitions_demi_tour_entre_routes_differentes: demiTour.length }, restrictions_osm: { relations: restr.length, par_type: rcount },
  chaussees_a_contresens: A_bad, chaussees_douteuses: A_doubt, chaussees_partielles: A_part, osm_contresens_seul: B_bad, anneaux_horaires: C_bad };
const rows = [...streets.entries()].map(([name, s]) => ({ rue: name, ...s })).filter(r => has('rues') || r.contresens || r.douteuses || r.osm_contresens_seul_m > 15).sort((a, b) => (b.contresens - a.contresens) || (b.douteuses - a.douteuses) || a.rue.localeCompare(b.rue));
rep.par_rue = rows;
console.log('=== Contrôle des sens de circulation (OSM) ===', rep.graphe);
console.log('OSM :', JSON.stringify(rep.osm)); console.log('A) graphe -> OSM :', JSON.stringify(S)); console.log('B) OSM -> graphe :', JSON.stringify(B)); console.log('   dont ronds-points OSM :', JSON.stringify(B_ring));
console.log('C) ronds-points du jeu :', JSON.stringify(C_res)); console.log('E) voies interdites aux voitures (noCar) :', JSON.stringify(E_res)); console.log('D) graphe :', JSON.stringify(rep.D_graphe), '| restrictions OSM :', JSON.stringify(rep.restrictions_osm));
console.log('\nPar rue (conformes / partielles / douteuses / CONTRESENS ; tronçon OSM servi / à contresens seul / absent du graphe) :'); for (const r of rows.slice(0, has('rues') ? 1e9 : 40)) console.log(' ', r.rue.padEnd(40), 'vérif', r.chaussees_verifiees, 'conf', r.conformes, 'part', r.partielles, 'douteuses', r.douteuses, 'CONTRESENS', r.contresens, '| OSM', Math.round(r.osm_tronc_m), 'm : servi', Math.round(r.osm_servis_m), 'contre-seul', Math.round(r.osm_contresens_seul_m), 'absent', Math.round(r.osm_absents_m));
if (A_bad.length) { console.log('\nChaussées à contresens :'); for (const b of A_bad.slice(0, 80)) console.log(' ', JSON.stringify(b)); }
if (A_doubt.length) { console.log('\nChaussées douteuses (à surveiller, non modifiées) :'); for (const b of A_doubt.slice(0, 40)) console.log(' ', JSON.stringify(b)); }
if (arg('json')) { fs.writeFileSync(arg('json'), JSON.stringify(rep, null, 1)); console.log('\nrapport écrit :', arg('json')); }
process.exitCode = A_bad.length || C_bad.length || E_res.manquantes ? 1 : 0;
