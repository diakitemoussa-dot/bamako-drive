// Choisit les carrefours qui gardent leurs feux tricolores (circulation fluide : quelques grands carrefours, pas les 84 de data/signals.json).
//   node tools/choisir_feux.mjs            -> écrit data/feux_choisis.json et affiche la liste
//   node tools/choisir_feux.mjs --max 18   -> change le nombre maximum de carrefours (défaut 14)
// Critères (tous mesurables, rejoués à chaque lancement) :
//  1. au moins 3 branches d'arrivée, dont au moins une grande route (classe OSM trunk ou primary ; le champ rank du graphe n'est pas la classe : 7 500 arêtes sur 9 760 ont rank 1) ;
//  2. une croix de routes qui comptent : au moins 2 routes distinctes (champ road) de classe trunk / primary / secondary parmi les branches ;
//  3. aucune arête du nœud (entrante ou sortante) en voie privée (noCar), en hauteur (niveau 1), de pont, ni sans goudron (data/arretes_sans_route.json) :
//     pas de feu sur / près d'un pont ou d'un échangeur ;
//  4. aucun pont / rampe à moins de 60 m du carrefour (aucune arête de niveau 1 ou de pont dont un point est à < 60 m) ;
//  00. recalage : data/signals.json référence d'anciens numéros d'arêtes ; la branche est recalée sur le graphe actuel d'après sa géométrie (voir plus bas) ;
//  0. groupes : des feux à moins de 70 m l'un de l'autre (deux chaussées d'un grand axe) forment UN carrefour : équipés ensemble avec le même cycle et le même décalage ; un couloir de plus de 2 feux rapprochés est écarté ;
//  0b. un groupe dont deux nœuds sont à moins de 30 m (double carrefour avec une liaison de ~20 m) est écarté : mesuré en simulation, la file du 2e feu remplit la liaison et bloque le 1er ;
//  5. score = somme sur les branches de (classe OSM 1..5 + bonus rank) x nombre de voies ; glouton : on garde les meilleurs en imposant 260 m minimum entre deux carrefours équipés
//     (les couloirs de 3-4 feux à 50 m d'écart de data/signals.json sont réduits à un seul : sinon file immobile d'un carrefour à l'autre) ;
//  6. plan de secours à durées fixes (?feuxfixes) : cycle de 48 s = vert principal 26 s + orange 3 s + tout rouge 1 s, vert secondaire 14 s + orange 3 s + tout rouge 1 s (champ rouge de data/feux_choisis.json, lu par js/traffic.js).
//     Par défaut les feux sont « à la demande » (js/traffic.js, FEU_G_MIN...) : le principal reste vert tant que personne n'attend sur le secondaire ; le champ vert sert alors à repérer l'axe principal (le plus long). Avec 2 phases le rouge d'un axe est forcément plus long que son vert en plan fixe (l'autre axe passe + 4 s de dégagement par phase).
//     Un carrefour à 3 phases (étoile) est ramené à 2 : l'axe principal d'un côté, tous les autres ensemble de l'autre (les croisements se règlent à l'intérieur du carrefour par les priorités du trafic).
//     La phase « principale » est celle qui porte le plus de voies de grandes routes. Décalage (offset) aléatoire mais fixe (graine).
import fs from 'node:fs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const MAX = +arg('--max', 14), ESPACE = +arg('--espace', 260), PONT_M = 60, VERT_P = +arg('--vp', 26), VERT_S = +arg('--vs', 14), ORANGE = 3, ROUGE_TOUS = +arg('--tr', 1);
const g = JSON.parse(fs.readFileSync('data/graph.json', 'utf8')), sig = JSON.parse(fs.readFileSync('data/signals.json', 'utf8'));
let sansRoute = new Set(); try { sansRoute = new Set(JSON.parse(fs.readFileSync('data/arretes_sans_route.json', 'utf8')).map(q => q.id)); } catch (_) { }
const E = g.edges.map(m => ({ id: m[0], from: m[1], to: m[2], len: m[3], limit: m[4], nl: m[6], rank: m[8], level: m[9], bridge: m[10], road: m[11], dir: m[12], off: m[13], n: m[14], noCar: m[15] === 1 }));
const out = new Map(), inn = new Map(); for (const e of E) { (out.get(e.from) || out.set(e.from, []).get(e.from)).push(e); (inn.get(e.to) || inn.set(e.to, []).get(e.to)).push(e); }
// points (x, z) des arêtes en hauteur : pour la règle des 60 m
const ptsGz = (await import('node:zlib')).gunzipSync(fs.readFileSync('data/graph_pts.bin.gz')); const np = ptsGz.readUInt32LE(0), PTS = new Float32Array(ptsGz.buffer.slice(ptsGz.byteOffset + 4, ptsGz.byteOffset + 4 + np*8));
const hauts = E.filter(e => e.level === 1 || e.bridge === 1 || sansRoute.has(e.id)), hp = []; for (const e of hauts) for (let i = 0; i < e.n; i += 2) hp.push([PTS[(e.off + i)*2], PTS[(e.off + i)*2 + 1]]);
const pres = (x, z) => hp.some(p => (p[0] - x)**2 + (p[1] - z)**2 < PONT_M*PONT_M);
const PLACES = [['Monument de la Paix', -843.6, 853.8], ['Grand Marché', 656, -586], ["Monument de l'Indépendance", -183, 212], ['Ecobank (Ave de la Nation)', -251, 337], ['Tour BCEAO', 510, 705], ['Cathédrale', 377, -520], ['Grande Mosquée', 1058, -880], ['Stade Modibo Keïta', 1059, -2342], ['Palais de la Culture', 1315, 1636], ['Azalaï Hôtel', -523, 1091], ['Radisson Collection', -1263, 1077], ['Cité Administrative', -768, 1170], ["Hôtel de l'Amitié", 1034, 86], ['Hôtel Libya', 1060, 511], ['Gare de Bamako', 437, -1040], ['CHU Gabriel Touré', 660, -1353], ['Musée National', 378, -2172], ['Assemblée Nationale', 1016, -1046], ['Mémorial Modibo Keïta', -662, 911], ['CICB', -300, 984]];
const lieu = (x, z) => { let b = null, bd = 1e12; for (const [n, px, pz] of PLACES) { const d = (px - x)**2 + (pz - z)**2; if (d < bd) { bd = d; b = n; } } return b + ' (' + Math.round(Math.sqrt(bd)) + ' m)'; };
const CL = { trunk: 5, primary: 4, secondary: 3, tertiary: 2, residential: 1, unclassified: 1 }, LIEN = 70, GROUPE_MAX = 2, LIAISON_MIN = 30;
// 0) RECALAGE DES ARÊTES : les numéros d'arêtes écrits dans data/signals.json datent d'un ancien export du graphe (aucun ne pointe plus vers le bon carrefour : 337 références sur 337 sont fausses). Sans recalage, des feux
//    commandaient des routes au hasard dans toute la ville (voitures arrêtées à des feux invisibles, carrefours bloqués) : c'est la cause probable du retrait des feux. On retrouve donc, pour chaque branche d'arrivée,
//    les arêtes qui entrent dans le nœud, roulent dans le sens T de la branche et passent à moins de 4,5 m du point d'arrêt `stop` (7 m en repli) ; les branches sans arête sont supprimées.
let recalees = 0, perdues = 0;
for (const s of sig) { const ins = (inn.get(s.node) || []).filter(e => !e.noCar);
  for (const a of s.approaches) { const hit = (tol) => ins.filter(e => { const k = e.n - 1, hx = PTS[(e.off + k)*2] - PTS[(e.off + Math.max(0, k - 3))*2], hz = PTS[(e.off + k)*2 + 1] - PTS[(e.off + Math.max(0, k - 3))*2 + 1], L = Math.hypot(hx, hz) || 1; if ((hx*a.T[0] + hz*a.T[1])/L < 0.75) return false;
      for (let i = Math.max(0, k - 14); i <= k; i++) if (Math.hypot(PTS[(e.off + i)*2] - a.stop[0], PTS[(e.off + i)*2 + 1] - a.stop[1]) < tol) return true; return false; }).map(e => e.id);
    let h = hit(4.5); if (!h.length) h = hit(7); a.edges = h; if (h.length) recalees++; else perdues++; }
  s.approaches = s.approaches.filter(a => a.edges.length); for (const ph of s.phases) ph.edges = s.approaches.filter(a => a.phase === s.phases.indexOf(ph)).flatMap(a => a.edges); }
console.log('recalage des arêtes : branches recalées', recalees, '| sans arête (supprimées)', perdues);
const rej = {}; const no = (k, n = 1) => { rej[k] = (rej[k] || 0) + n; };
// 1) groupes : des feux à moins de 70 m l'un de l'autre sont UN seul grand carrefour (ex. 2 chaussées d'un grand axe) : même cycle, même décalage, équipés ensemble ou pas du tout
const seen = new Set(), groupes = []; for (const a of sig) { if (seen.has(a.node)) continue; const st = [a], c = []; seen.add(a.node); while (st.length) { const u = st.pop(); c.push(u); for (const v of sig) if (!seen.has(v.node) && Math.hypot(u.x - v.x, u.z - v.z) < LIEN) { seen.add(v.node); st.push(v); } } groupes.push(c); }
const struct = (s) => { const around = [...(out.get(s.node) || []), ...(inn.get(s.node) || [])]; if (around.find(e => e.noCar || e.level !== 0 || e.bridge === 1 || sansRoute.has(e.id))) return 'noCar / niveau haut / pont / sans goudron sur le nœud'; if (pres(s.x, s.z)) return 'pont ou rampe à moins de ' + PONT_M + ' m'; return null; };
const nodeScore = (s) => { let sc = 0; for (const a of s.approaches) sc += ((CL[a.c] || 1) + Math.max(0, Math.max(...a.edges.map(i => E[i].rank)) - 2))*Math.max(...a.edges.map(i => E[i].nl), 1); return sc; };
const cand = [];
for (let c of groupes) {
  const bad = c.map(struct).find(Boolean); if (bad) { no(bad); continue; }
  if (c.some((u, i) => c.some((v, j) => j > i && Math.hypot(u.x - v.x, u.z - v.z) < LIAISON_MIN))) { no('deux nœuds à moins de ' + LIAISON_MIN + ' m (liaison trop courte : la file du 2e feu bloque le 1er, mesuré : file immobile)'); continue; }
  if (c.length > GROUPE_MAX) { no('couloir de plus de ' + GROUPE_MAX + ' feux rapprochés : écarté (mesuré : 3 feux à 60 m saturent la liaison, files qui ne se vident pas)'); continue; }
  const ar = c.flatMap(s => s.approaches); if (ar.length < 3) { no('moins de 3 branches'); continue; }
  if (!ar.some(a => a.c === 'trunk' || a.c === 'primary')) { no('aucune grande route (trunk / primary)'); continue; }
  const roads = new Set(); for (const a of ar) if (CL[a.c] >= 3) for (const i of a.edges) roads.add(E[i].road); if (roads.size < 2) { no('pas une croix de routes (< 2 routes trunk / primary / secondary)'); continue; }
  const cx = c.reduce((t, s) => t + s.x, 0)/c.length, cz = c.reduce((t, s) => t + s.z, 0)/c.length; cand.push({ c, cx, cz, score: c.reduce((t, s) => t + nodeScore(s), 0), lead: c.reduce((b, s) => nodeScore(s) > nodeScore(b) ? s : b) });
}
cand.sort((a, b) => b.score - a.score); const pick = [];
for (const c of cand) { if (pick.length >= MAX) break; if (pick.some(p => Math.hypot(p.cx - c.cx, p.cz - c.cz) < ESPACE)) { no('trop près d\'un carrefour déjà retenu (< ' + ESPACE + ' m)'); continue; } pick.push(c); }
let seed = 12345; const rnd = () => (seed = (seed*1664525 + 1013904223) >>> 0)/4294967296;
const feux = [];
for (const { c, cx, cz, lead } of pick) {
  const w = (s, ph) => s.approaches.filter(a => a.phase === ph).reduce((t, a) => t + (CL[a.c] || 1)*Math.max(...a.edges.map(i => E[i].nl), 1), 0);
  const roadsOf = (s, ph) => new Set(s.approaches.filter(a => a.phase === ph).flatMap(a => a.edges.map(i => E[i].road)));
  const np = Math.min(2, Math.max(...c.map(s => s.phases.length))), leadP = lead.phases.length >= 2 && w(lead, 1) > w(lead, 0) ? 1 : 0, mainRoads = roadsOf(lead, leadP), cptRoad = new Map(); for (const s2 of c) for (const x of new Set(s2.approaches.flatMap(a => a.edges.map(i => E[i].road)))) cptRoad.set(x, (cptRoad.get(x) || 0) + 1); const partages = new Set([...cptRoad].filter(([, n]) => n >= 2).map(([x]) => x));
  const mk = (principale) => Array.from({ length: np }, (_, i) => np === 1 ? VERT_P + VERT_S : i === principale ? VERT_P : VERT_S);
  const cyc = (vert) => +vert.reduce((t, v) => t + v + ORANGE + ROUGE_TOUS, 0).toFixed(1), cy = cyc(mk(0)), offset = +(rnd()*cy).toFixed(1);
  for (const s of c) {
    // même route principale dans tout le groupe : on privilégie les routes qui traversent plusieurs nœuds du groupe (ex. l'axe qui passe par les deux chaussées) ; la phase du nœud qui les porte est la phase « longue »
    let principale = -1, best = 0; s.phases.forEach((_, ph) => { const r = roadsOf(s, ph); let k = 0; for (const x of r) if (partages.has(x)) k += 2; else if (mainRoads.has(x)) k += 1; if (k > best) { best = k; principale = ph; } });
    if (principale < 0) principale = s === lead ? leadP : (s.phases.length >= 2 && w(s, 1) > w(s, 0) ? 1 : 0);
    let phEd = s.phases.map(q => q.edges); if (s.phases.length >= 3) { for (const a of s.approaches) a.phase = a.phase === principale ? 0 : 1; principale = 0; phEd = [0, 1].map(i => s.approaches.filter(a => a.phase === i).flatMap(a => a.edges)); }
    const vert = mk(principale);
    feux.push({ node: s.node, approaches: s.approaches, phEdges: phEd, rouge: ROUGE_TOUS, x: Math.round(s.x), z: Math.round(s.z), lieu: lieu(cx, cz), vert, orange: ORANGE, cycle: cyc(vert), offset, branches: s.approaches.length, principale, groupe: c.length > 1 ? c.map(q => q.node).join('+') : undefined });
  }
}
fs.writeFileSync('data/feux_choisis.json', JSON.stringify(feux));
console.log('carrefours de data/signals.json :', sig.length, '| groupes :', groupes.length, '| candidats après critères :', cand.length, '| retenus :', pick.length, 'carrefours =', feux.length, 'nœuds à feux (max ' + MAX + ' carrefours, espacement ' + ESPACE + ' m)');
console.log('rejets :', rej);
for (const f of feux) console.log(`nœud ${f.node}  x=${f.x} z=${f.z}  ${f.branches} branches  vert ${f.vert.join('/')} s  cycle ${f.cycle} s  décalage ${f.offset}  ${f.lieu}${f.groupe ? '  [groupe ' + f.groupe + ']' : ''}`);
