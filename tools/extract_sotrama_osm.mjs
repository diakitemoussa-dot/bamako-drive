// Extrait les VRAIES lignes de sotrama de Bamako depuis OpenStreetMap (relations route=bus, réseau « sotrama ») et écrit data/sotrama_lignes.json
// (tracé simplifié + arrêts nommés, dans les coordonnées du jeu, arrêts calés sur le graphe routier). Données OSM : licence ODbL.
//
//   node tools/extract_sotrama_osm.mjs [--cache <fichier.json>] [--refetch] [--out data/sotrama_lignes.json]
//
// - Récupération : API Overpass, UNE seule requête (relations avec géométrie `out geom` + étiquettes des nœuds d'arrêts), mise en cache dans --cache (réutilisé si présent, sauf --refetch).
// - Calage OSM -> jeu : EXACTEMENT tools/sens_osm_lib.mjs (`proj`, Mercator R·cos(lat0), LAT0/LON0/OX/OY), le même que apply_osm_traffic.mjs et lib_reel.mjs.
// - Graphe : data/graph.json + data/graph_pts.bin.gz (même lecteur que sens_osm_lib.loadGraph). Un arrêt est calé sur le point de voie le plus proche, orienté dans le sens du tracé,
//   hors arêtes interdites aux voitures (m[15] = 1) ; on préfère le niveau sol / hors pont comme js/missions/route.js `laneNear`. e = indice d'arête (g.edges[e]), i = indice du point dans l'arête
//   (comme g.px(e, i)), à utiliser avec stopPoint(g, g.edges[e], i) côté jeu.
// Ne modifie aucun fichier existant : écrit seulement le fichier de sortie.
import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
import { proj, loadGraph } from './sens_osm_lib.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const CACHE = arg('--cache', path.join(os.tmpdir(), 'sotrama_osm_cache.json')), OUT = arg('--out', path.join(ROOT, 'data/sotrama_lignes.json')), REFETCH = process.argv.includes('--refetch');
const BBOX = '12.50,-8.15,12.75,-7.85', EXTRA_IDS = [10261271, 10275951];   // 2 relations « Bus … » sans « Sotrama » dans le nom, mais du même réseau (liste du premier tri)
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function fetchOverpass() {
  const q = `[out:json][timeout:240];(rel["route"="bus"]["network"="sotrama"](${BBOX});rel["route"="bus"]["name"~"[Ss]otrama"](${BBOX});rel(id:${EXTRA_IDS.join(',')});)->.r;.r out geom;node(r.r);out body;`;
  for (let k = 0; k < 6; k++) {
    const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'osm-research-script/1.0', 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
    if (r.ok) return await r.json();
    if (r.status === 400) throw new Error('Requête Overpass invalide : ' + (await r.text()).replace(/<[^>]+>/g, ' ').slice(0, 300));
    console.error('Overpass', r.status, '- nouvel essai dans', 20*(k + 1), 's'); await sleep(20000*(k + 1));
  }
  throw new Error('Overpass indisponible');
}

// ---------- géométrie ----------
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function dp(pts, tol) {   // Douglas-Peucker itératif
  if (pts.length < 3) return pts.slice(); const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let md = 0, mi = -1; const A = pts[a], B = pts[b], dx = B[0] - A[0], dz = B[1] - A[1], L2 = dx*dx + dz*dz;
    for (let i = a + 1; i < b; i++) { const P = pts[i]; let d; if (!L2) d = dist(P, A); else { let t = ((P[0] - A[0])*dx + (P[1] - A[1])*dz)/L2; t = Math.max(0, Math.min(1, t)); d = Math.hypot(A[0] + dx*t - P[0], A[1] + dz*t - P[1]); } if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  return pts.filter((_, i) => keep[i]);
}
/** densifie : au plus `maxSeg` m entre deux points consécutifs (le tracé reste fidèle sur les longues lignes droites) */
function densify(pts, maxSeg) { const o = [pts[0]]; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], d = dist(a, b), n = Math.ceil(d/maxSeg); for (let k = 1; k <= n; k++) o.push([a[0] + (b[0] - a[0])*k/n, a[1] + (b[1] - a[1])*k/n]); } return o; }
const plen = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]); return s; };
/** projette P sur la polyligne : { s: abscisse curviligne, d: distance, h: cap local (dx, dz unitaire) } */
function onLine(line, cum, P) { let best = { d: 1e18, s: 0, h: [1, 0] };
  for (let i = 1; i < line.length; i++) { const A = line[i - 1], B = line[i], dx = B[0] - A[0], dz = B[1] - A[1], L2 = dx*dx + dz*dz; if (!L2) continue; let t = ((P[0] - A[0])*dx + (P[1] - A[1])*dz)/L2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(A[0] + dx*t - P[0], A[1] + dz*t - P[1]); if (d < best.d) { const L = Math.sqrt(L2); best = { d, s: cum[i - 1] + t*L, h: [dx/L, dz/L] }; } }
  return best; }

/** enchaîne les voies (way) de la relation dans l'ordre des membres, orientées bout à bout ; retourne { pts (x,z), ruptures (nb de sauts > 40 m), sautM (longueur totale des sauts) } */
function chain(ways) {
  const gs = ways.map(w => w.map(([la, lo]) => proj([la, lo]))).filter(g => g.length > 1), out = []; let breaks = 0, jump = 0;
  if (gs.length > 1) { const A = gs[0], B = gs[1], e = [A[0], A[A.length - 1]], s = [B[0], B[B.length - 1]]; let best = 1e18, flip = false;   // sens du 1er way : celui dont la fin touche le mieux le 2e
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const d = dist(e[i], s[j]); if (d < best) { best = d; flip = i === 0; } } if (flip) gs[0].reverse(); }
  for (const g of gs) { if (out.length) { const e = out[out.length - 1], dS = dist(e, g[0]), dE = dist(e, g[g.length - 1]); if (dE < dS) g.reverse(); const d = Math.min(dS, dE); if (d > 40) { breaks++; jump += d; } if (d > 150) out.brk = (out.brk || []).concat(out.length); if (d < 0.5) g.shift(); }
    for (const p of g) out.push(p); }
  return { pts: out, breaks, jump, brk: out.brk || [] };
}

// ---------- noms ----------
const strip = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const cleanBase = (s) => (s || '').replace(/[’‘`]/g, "'").replace(/_/g, ' ').replace(/\s+/g, ' ').replace(/\s*\/\s*/g, '/').trim();
const ALIAS = [[/^(railda|raida|rayda|rail da|rallye da|raillda|railda da)\b/i, 'Railda'], [/^vox ?da\b/i, 'Vox da']];   // « Railda » = gare / terminus de Rail-da (variantes OSM : Raida, Rallye da…) ; « Vox da »
function key(s) { return strip(s).toLowerCase().replace(/[^a-z0-9]/g, '').replace(/ck|c(?=[aou])/g, 'k').replace(/ou/g, 'u').replace(/kh/g, 'k').replace(/(.)\1/g, '$1'); }
// compteur de graphies : la plus fréquente sert de forme normalisée du groupe (aucune traduction ni invention de nom)
const freq = new Map(); const seeName = (s) => { const c = cleanBase(s); if (!c) return; const k = key(c); let m = freq.get(k); if (!m) freq.set(k, m = new Map()); m.set(c, (m.get(c) || 0) + 1); };
function canon(s) { let c = cleanBase(s); if (!c) return ''; for (const [re, rep] of ALIAS) if (re.test(c)) return c.replace(re, rep);
  const m = freq.get(key(c)); if (!m) return c; let b = c, bn = -1; for (const [v, n] of m) if (n > bn || (n === bn && v === c)) { b = v; bn = n; } return b; }
const isGeneric = (n) => !n || /^(arr[eê]t|arret)( sotrama)?$/i.test(n.trim());
function doubtName(raw, nom) { const w = []; if (!raw || !nom) return ['sans nom']; if (/[()=>]|revoir|=>/.test(raw)) w.push('remarque / texte de travail dans le nom'); if (/^\d+$/.test(nom)) w.push('nom numérique'); const t = nom.toLowerCase().split(' '); if (t.length > 1 && t.some((x, i) => i && x === t[i - 1])) w.push('mot répété'); if (nom.length > 45) w.push('nom très long'); if (isGeneric(nom)) w.push('nom générique (« Arrêt Sotrama » ou vide)'); if (/\bterminus\b/i.test(nom)) w.push('contient « terminus »'); if (raw.includes('_')) w.push('tirets bas dans OSM (nettoyé)'); return w; }

// ---------- main ----------
let J; if (!REFETCH && fs.existsSync(CACHE)) { J = JSON.parse(fs.readFileSync(CACHE, 'utf8')); console.log('cache lu :', CACHE); } else { J = await fetchOverpass(); fs.writeFileSync(CACHE, JSON.stringify(J)); console.log('Overpass OK ->', CACHE); }
const nodeTags = new Map(); for (const e of J.elements) if (e.type === 'node') nodeTags.set(e.id, e);
const rels = J.elements.filter(e => e.type === 'relation');
const timestamp = J.osm3s?.timestamp_osm_base || '';
console.log('relations :', rels.length, '| nœuds :', nodeTags.size, '| base OSM :', timestamp);

// emprise du jeu : dalles du manifeste (data/manifest.json : tx0, tz0, nx, nz, tile ; dalles absentes = vide)
const MAN = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manifest.json'), 'utf8')), T = MAN.tile, have = new Set(MAN.tiles.map(t => t.ix + ',' + t.iz));
const X0 = MAN.tx0, X1 = MAN.tx0 + MAN.nx*T, Z0 = MAN.tz0, Z1 = MAN.tz0 + MAN.nz*T;
const inMap = (p, margin = 0) => p[0] >= X0 - margin && p[0] <= X1 + margin && p[1] >= Z0 - margin && p[1] <= Z1 + margin && have.has(Math.floor((p[0] - X0)/T) + ',' + Math.floor((p[1] - Z0)/T));
const G = loadGraph(path.join(ROOT, 'data/graph.json'), path.join(ROOT, 'data/graph_pts.bin.gz'));
const noCar = (e) => G.g.edges[e.id][15] === 1;
// grille de points de voie (cellule 24 m)
const CELL = 24, grid = new Map(); for (const e of G.E) { if (noCar(e)) continue; for (let i = 0; i < e.n; i++) { const k = Math.floor(G.px(e, i)/CELL)*100000 + Math.floor(G.pz(e, i)/CELL); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(e.id, i); } }
function snap(x, z, h, maxD = 80) {   // h : cap local du tracé (unitaire) ; renvoie le point de voie le plus proche, orienté comme le tracé (cos > 0.5), sinon n'importe quel sens
  const cx = Math.floor(x/CELL), cz = Math.floor(z/CELL), r = Math.ceil(maxD/CELL); let best = null, any = null;
  for (let a = cx - r; a <= cx + r; a++) for (let b = cz - r; b <= cz + r; b++) { const L = grid.get(a*100000 + b); if (!L) continue;
    for (let q = 0; q < L.length; q += 2) { const e = G.E[L[q]], i = L[q + 1], dx = G.px(e, i) - x, dz = G.pz(e, i) - z, d = Math.hypot(dx, dz); if (d > maxD) continue;
      const lvl = (e.level === 0 && !e.bridge && e.rank >= 1) ? 0 : 6;   // préfère le niveau sol, hors pont, route principale (comme laneNear)
      const c = { e: e.id, i, d, sc: d + lvl };
      if (!any || c.sc < any.sc) any = c;
      if (h) { const [hx, hz] = G.head(e, i); if (hx*h[0] + hz*h[1] > 0.5 && (!best || c.sc < best.sc)) best = c; } }
  }
  const r2 = best || any; if (!r2) return null; return { e: r2.e, i: r2.i, d: r2.d, gx: G.px(G.E[r2.e], r2.i), gz: G.pz(G.E[r2.e], r2.i), sens_ok: !!best };
}

// 1er passage : toutes les graphies, pour normaliser
for (const r of rels) { seeName(r.tags.from); seeName(r.tags.to); for (const m of r.members) if (m.type === 'node' && /stop|platform/.test(m.role)) { const t = nodeTags.get(m.ref)?.tags; if (t) seeName(t.name); } }

const lignes = [], ecartes = [], stats = { arretsHorsCarte: 0, arretsHorsGraphe: 0, arretsSansNom: 0, arretsDoublons: 0, lignesAvecSautTrace: 0, lignesStopsDesordre: 0, nomsDouteux: new Map(), plusieursTroncons: 0, lignesRefDifferente: [], lignesDouteuses: 0 };
for (const r of rels) {
  const t = r.tags, wsRaw = r.members.filter(m => m.type === 'way' && m.geometry && m.geometry.length > 1 && (m.role === '' || m.role === 'route' || m.role === 'forward' || m.role === 'backward')).map(m => m.geometry.map(p => [p.lat, p.lon]));
  const ch = chain(wsRaw); const full = ch.pts, secs = []; { let a = 0; for (const b of [...ch.brk, full.length]) { if (b - a > 1) secs.push(full.slice(a, b)); a = b; } } const totalLen = secs.reduce((q, x) => q + plen(x), 0);
  const lineName = t.name || '';
  if (full.length < 2 || totalLen < 300) { ecartes.push({ id: r.id, nom: lineName, raison: 'tracé OSM absent ou inférieur à 300 m' }); continue; }
  // morceaux dans l'emprise (points hors carte retirés, tracé coupé aux sorties)
  const runs = []; for (const sec of secs) { let cur = []; for (const p of densify(sec, 10)) { if (inMap(p)) cur.push(p); else if (cur.length) { runs.push(cur); cur = []; } } if (cur.length) runs.push(cur); }
  runs.sort((a, b) => plen(b) - plen(a)); const insideLen = runs.reduce((s, x) => s + plen(x), 0);
  if (!runs.length || insideLen < 1000) { ecartes.push({ id: r.id, nom: lineName, ref: t.ref, raison: 'hors carte du jeu (' + Math.round(insideLen) + ' m dans l\'emprise sur ' + Math.round(totalLen) + ' m)', longueur_m: Math.round(totalLen) }); continue; }
  if (runs.length > 1) stats.plusieursTroncons++;
  const main = dp(runs[0], 2.0), trace = densify(main, 20);   // sommets conservés (écart 2 m) + au plus 20 m entre deux points
  // dp sur 'densify 10' puis re-densification : on garde au plus 20 m entre points
  const cum = [0]; for (let i = 1; i < trace.length; i++) cum.push(cum[i - 1] + dist(trace[i - 1], trace[i]));
  // arrêts
  const arrets = []; let ordreOk = 0, ordreKo = 0, lastS = -1, horsCarte = 0, doublons = 0, horsGraphe = 0;
  for (const m of r.members) { if (m.type !== 'node' || !/^(stop|platform)/.test(m.role)) continue; const nt = nodeTags.get(m.ref); const lat = nt ? nt.lat : m.lat, lon = nt ? nt.lon : m.lon; if (lat == null) continue;
    const p = proj([lat, lon]); if (!inMap(p)) { horsCarte++; continue; }
    const raw = nt?.tags?.name || '', nom = canon(raw), generique = isGeneric(nom); if (!raw) stats.arretsSansNom++;
    // doublon (stop_position + platform du même arrêt) : même nom à moins de 25 m d'un arrêt déjà gardé
    const prev = arrets[arrets.length - 1]; if (prev && prev._raw === raw && dist([prev.x, prev.z], p) < 25) { doublons++; continue; }
    const ol = onLine(trace, cum, p), sn = snap(p[0], p[1], ol.d < 60 ? ol.h : null);
    if (!sn) { horsGraphe++; continue; }
    const doubt = doubtName(raw, nom); for (const w of doubt) stats.nomsDouteux.set(w, (stats.nomsDouteux.get(w) || 0) + 1);
    if (ol.s >= lastS - 30) ordreOk++; else ordreKo++; lastS = Math.max(lastS, ol.s);
    arrets.push({ nom, nom_osm: raw, x: +p[0].toFixed(1), z: +p[1].toFixed(1), e: sn ? sn.e : null, i: sn ? sn.i : null, dist_graphe: sn ? +sn.d.toFixed(1) : null, ...(sn && !sn.sens_ok ? { sens_voie: 'non_verifie' } : {}), dist_trace: +ol.d.toFixed(1), ...(generique ? { generique: true } : {}), ...(doubt.length ? { doute: doubt } : {}), _raw: raw });
  }
  if (arrets.length < 3) { ecartes.push({ id: r.id, nom: lineName, ref: t.ref, raison: 'moins de 3 arrêts dans l\'emprise (' + arrets.length + ')', longueur_m: Math.round(totalLen) }); continue; }
  stats.arretsHorsCarte += horsCarte; stats.arretsHorsGraphe += horsGraphe; stats.arretsDoublons += doublons; if (ch.breaks) stats.lignesAvecSautTrace++; if (ordreKo > Math.max(1, 0.15*(ordreOk + ordreKo))) stats.lignesStopsDesordre++;
  for (const a of arrets) delete a._raw;
  const de = canon(t.from), vers = canon(t.to), ref = /^[0-9]+$/.test(t.ref || '') ? t.ref : '', refNom = /^Sotrama\s+([0-9]+)\b/.exec(lineName)?.[1];
  if (refNom && ref && refNom !== ref) stats.lignesRefDifferente.push({ id: r.id, nom_osm: lineName, ref_osm: ref, numero_dans_le_nom: refNom });
  const doutes = []; if (!/^Sotrama\s/i.test(lineName)) doutes.push('nom de relation sans « Sotrama »'); if (t.ref && !ref) doutes.push('ref OSM non numérique : ' + t.ref); if (refNom && ref && refNom !== ref) doutes.push('numéro dans le nom (' + refNom + ') différent de ref (' + ref + ')');
  { const mn = /[:]\s*(.+?)\s*(?:→|->|=>)\s*(.+)$/.exec(lineName); if (mn) { const kk = (x) => key(canon(x)), same = (a, b) => a === b || a.includes(b) || b.includes(a); if (!same(kk(mn[1]), kk(t.from || '')) || !same(kk(mn[2]), kk(t.to || ''))) doutes.push('nom de la relation (' + mn[1].trim() + ' → ' + mn[2].trim() + ') différent des étiquettes from/to (' + (t.from || '') + ' → ' + (t.to || '') + ')'); } }
  if (ch.breaks) doutes.push('tracé OSM discontinu (' + ch.breaks + ' saut(s) > 40 m)'); if (runs.length > 1) doutes.push('tracé en ' + runs.length + ' tronçons dans la carte'); if (doutes.length) stats.lignesDouteuses++;
  const first = full[0], last = full[full.length - 1], fmt = (q) => q.map(p => [+p[0].toFixed(1), +p[1].toFixed(1)]);
  lignes.push({ id_osm: r.id, ref, ...(refNom && refNom !== ref ? { ref_dans_le_nom: refNom } : {}), nom: /^[0-9]+$/.test(ref) ? `Sotrama ${ref} : ${de} → ${vers}` : `${de} → ${vers}`, nom_osm: lineName, de, vers, de_osm: t.from || '', vers_osm: t.to || '', sens: 'inconnu', arrets,
    longueur_m: Math.round(totalLen), longueur_dans_carte_m: Math.round(insideLen), coupee_a_la_carte: insideLen < totalLen - 50, ruptures_trace: ch.breaks, arrets_hors_carte: horsCarte, ordre_arrets_incoherent: ordreKo > Math.max(1, 0.15*(ordreOk + ordreKo)),
    _first: first, _last: last, ...(doutes.length ? { doutes } : {}), trace: fmt(trace), ...(runs.length > 1 ? { trace_autres_troncons: runs.slice(1).filter(q => plen(q) > 100).map(q => fmt(densify(dp(q, 2.0), 20))) } : {}) });
}

// sens aller / retour : paires de même numéro de ligne ; « aller » = direction qui part du terminus le plus proche du centre de la carte (0, 0), « retour » = vers ce terminus. Heuristique, pas une donnée OSM.
const byRef = new Map(); for (const l of lignes) (byRef.get(l.ref) || byRef.set(l.ref, []).get(l.ref)).push(l);
for (const [ref, ls] of byRef) { if (ls.length === 2) { const [a, b] = ls; const da = Math.hypot(a._first[0], a._first[1]), db = Math.hypot(b._first[0], b._first[1]); if (Math.abs(da - db) < 300) { a.sens = b.sens = 'inconnu'; } else if (da < db) { a.sens = 'aller'; b.sens = 'retour'; } else { a.sens = 'retour'; b.sens = 'aller'; } a.paire_id_osm = b.id_osm; b.paire_id_osm = a.id_osm; } }
for (const l of lignes) { delete l._first; delete l._last; }
lignes.sort((a, b) => (+a.ref || 999) - (+b.ref || 999) || a.sens.localeCompare(b.sens));

// ---------- stats ----------
const nArr = lignes.map(l => l.arrets.length), ds = lignes.flatMap(l => l.arrets.map(a => a.dist_graphe)).filter(d => d != null), sorted = [...ds].sort((a, b) => a - b), q = (p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length*p))] : null;
const term = new Map(); for (const l of lignes) for (const n of [l.de, l.vers]) term.set(n, (term.get(n) || 0) + 1);
const stat = {
  relations_osm: rels.length, lignes_gardees: lignes.length, lignes_ecartees: ecartes.length, ecartees: ecartes, lignes_coupees_a_la_carte: lignes.filter(l => l.coupee_a_la_carte).length,
  lignes_avec_plusieurs_troncons_dans_carte: stats.plusieursTroncons, lignes_sans_arret_dans_carte: lignes.filter(l => !l.arrets.length).length, lignes_avec_moins_de_2_arrets: lignes.filter(l => l.arrets.length < 2).length,
  arrets_total: nArr.reduce((a, b) => a + b, 0), arrets_par_ligne: { min: Math.min(...nArr), median: [...nArr].sort((a, b) => a - b)[nArr.length >> 1], max: Math.max(...nArr) },
  arrets_hors_carte_retires: stats.arretsHorsCarte, arrets_hors_graphe_retires_plus_de_80m: stats.arretsHorsGraphe, arrets_doublons_retires: stats.arretsDoublons, arrets_sans_nom: stats.arretsSansNom,
  arrets_non_cales: lignes.reduce((s, l) => s + l.arrets.filter(a => a.e == null).length, 0), arrets_a_plus_de_30m_du_graphe: ds.filter(d => d > 30).length, arrets_a_plus_de_15m_du_graphe: ds.filter(d => d > 15).length,
  dist_graphe_m: { mediane: q(0.5), p90: q(0.9), max: sorted[sorted.length - 1] }, arrets_sens_voie_non_verifie: lignes.reduce((s, l) => s + l.arrets.filter(a => a.sens_voie).length, 0),
  lignes_avec_rupture_de_trace: stats.lignesAvecSautTrace, lignes_avec_au_moins_un_doute: stats.lignesDouteuses, lignes_a_plusieurs_troncons_trace_en_plus: lignes.filter(l => l.trace_autres_troncons?.length).length, lignes_ordre_arrets_incoherent: stats.lignesStopsDesordre, lignes_refs_differentes_du_nom: stats.lignesRefDifferente,
  arrets_a_plus_de_30m_du_trace: lignes.reduce((s, l) => s + l.arrets.filter(a => a.dist_trace > 30).length, 0), noms_douteux: Object.fromEntries(stats.nomsDouteux),
  terminus_principaux: [...term.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n, c]) => ({ nom: n, lignes: c })),
  points_trace_total: lignes.reduce((s, l) => s + l.trace.length, 0),
  emprise_jeu_m: { x: [X0, X1], z: [Z0, Z1], dalles_existantes: MAN.tiles.length + '/' + MAN.nx*MAN.nz }
};
const doc = { version: 1, source: 'OpenStreetMap (ODbL), extrait le ' + new Date().toISOString().slice(0, 10) + (timestamp ? ' (base OSM du ' + timestamp + ')' : '') + ' via Overpass. © les contributeurs d\'OpenStreetMap, licence ODbL.',
  calage: 'tools/sens_osm_lib.mjs proj() : Mercator R·cos(lat0), lat0 12.6392, lon0 -8.0032, décalage -21.5 / 20 m ; x est, z sud. e = indice d\'arête de data/graph.json (g.edges[e]), i = indice du point dans l\'arête ; x,z = position OSM de l\'arrêt, dist_graphe = distance au point de voie calé (m).',
  avertissement: 'Exactitude sur le terrain NON vérifiée : données collaboratives OSM, à valider par des Bamakois (arrêts réels, sens, noms, lignes encore en service). « sens » (aller/retour) est une heuristique, pas une donnée OSM.',
  lignes, stats: stat };
fs.writeFileSync(OUT, JSON.stringify(doc)); const sz = fs.statSync(OUT).size;
console.log('écrit', OUT, (sz/1048576).toFixed(2), 'Mo'); console.log(JSON.stringify(stat, null, 1).slice(0, 6000));
