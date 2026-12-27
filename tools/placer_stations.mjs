// Place les stations-service dans le jeu : lit data/stations_service.json (lecture seule) + les dalles, le masque de chaussée, le graphe de voies, le fleuve,
// décide quelles stations sont modélisées (niveau 1 / 2 / 3), calcule leur emplacement final (hors chaussée, hors pont, sans bâtiment voisin intact)
// et écrit data/stations_modeles.json (c'est le fichier lu par js/stations.js ; il contient aussi la table des livrées à modifier à la main).
//   node tools/placer_stations.mjs            (écrit data/stations_modeles.json ; garde les livrées déjà présentes dans le fichier)
// Repère : x est, z sud, mètres ; angle = atan2(dz, dx) en degrés (0 = +x, 90 = +z). Cadre local d'une station : u = axe long (angle a), v = côté route (angle f = a ± 90).
// Ne modifie aucun autre fichier.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
import { man, T, TX0, TZ0, readTile, tileAt, deck, samp, loadMask, loadLanes, loadRiver, groundReal } from './lib_tuiles_arbres.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'data/stations_modeles.json');
const S = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/stations_service.json'), 'utf8'));
const rm = loadMask('roadmask.bin.gz', 1), km = loadMask('kerbmask.bin.gz', 0.5), om = loadMask('objmask.bin.gz', 0.5), lanes = loadLanes(), inRiver = loadRiver();
const RAD = Math.PI / 180, r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;

// ---------- 1. décisions (niveau, livrée, nom, doublons, exclusions) ----------
const EXCLUES = {
  // st31 (Shell : bâtiment OSM amenity=fuel confirmé par Overture/Uberall à 12 m) et st44 (auvent OSM mesuré, aucune route du jeu à 168 m) ne sont plus exclues (complément stations2).
  st48: 'Position trop incertaine : nœud « Station AGG » à 1,9 m d\'altitude près d\'un pont / d\'une rampe (Avenue Al Quds), à 19 m de la route ; risque de poser un modèle sur l\'ouvrage.',
  st28: 'POI OSM « BOUTIQUE SHELL » (boutique, pas une station), sans amenity=fuel, bâtiment du jeu de plus de 8 m sur l\'emprise : non établi comme station-service.'
};
// doublons probables (données : 6 paires). type 'meme' = même nom/aucun nom -> on garde le meilleur point (emprise) ; type 'conflit' = noms / marques différents ->
// identité non établie : UN seul modèle neutre sans nom ni couleur à l'emplacement du point retenu (les deux noms OSM sont gardés dans les remarques).
const DOUBLONS = {
  st04: { garde: 'st04', autre: 'st05', type: 'conflit' }, st07: { garde: 'st07', autre: 'st08', type: 'conflit' }, st12: { garde: 'st13', autre: 'st12', type: 'conflit' },
  st18: { garde: 'st18', autre: 'st19', type: 'meme' }, st32: { garde: 'st32', autre: 'st33', type: 'conflit' }, st42: { garde: 'st43', autre: 'st42', type: 'meme' }
};
const FUSION = {}; // id ignoré -> id gardé
for (const d of Object.values(DOUBLONS)) FUSION[d.autre] = d;
const byId = Object.fromEntries(S.stations.map(s => [s.id, s]));
const txt = s => (s || '').trim();
const isShell = s => /shell/i.test(txt(s.marque) + ' ' + txt(s.nom) + ' ' + txt(s.marque_complement && s.marque_complement.marque)),isOryx = s => /oryx/i.test(txt(s.marque) + ' ' + txt(s.nom));
const isTotal = s => /total|ndc|oilibya|\bola\b|\bstar\b/i.test(txt(s.marque) + ' ' + txt(s.nom) + ' ' + txt(s.operateur));

function decide(s) {
  const d = { id: s.id, nom_osm: txt(s.nom) || null, marque_osm: txt(s.marque) || null };
  if (EXCLUES[s.id] || s.exclue) return { ...d, modelise: false, niveau: 0, raison_non_modelise: EXCLUES[s.id] || s.exclue };
  const f = FUSION[s.id];
  if (f) { const g = byId[f.garde]; return { ...d, modelise: false, niveau: 0, raison_non_modelise: `Doublon probable de ${f.garde} (${f.type === 'meme' ? 'même station cartographiée deux fois : on garde le point ayant la meilleure emprise' : 'noms ou marques différents (« ' + (txt(s.nom) || txt(s.marque) || 'sans nom') + ' » / « ' + (txt(g.nom) || txt(g.marque) || 'sans nom') + ' ») : identité non établie, un seul modèle neutre est posé'}). Fusionné, pas de second modèle.` }; }
  if (s.decision) { const D = s.decision; return { ...d, modelise: true, niveau: D.niveau, livree: D.livree || 'neutre', nom_affiche: D.nom_affiche ?? null, raison: D.raison, remarques: [...(D.remarques || [])] }; }   // décision explicite (data/stations_service.json -> decision), prioritaire sur les règles par marque
  const dbl = DOUBLONS[s.id] || Object.values(DOUBLONS).find(x => x.garde === s.id);
  if (dbl && dbl.type === 'conflit') { const o = byId[dbl.garde === s.id ? dbl.autre : dbl.garde]; return { ...d, modelise: true, niveau: 3, livree: 'neutre', nom_affiche: null,
    raison: `Niveau 3 neutre sans nom : doublon avec ${o.id} (« ${txt(s.nom) || txt(s.marque) || 'sans nom'} » contre « ${txt(o.nom) || txt(o.marque) || 'sans nom'} », ${Math.round(Math.hypot(s.x - o.x, s.z - o.z))} m d'écart) : la marque et le nom réels sont contradictoires dans OSM, rien n'est affiché. À trancher sur place puis promouvoir.`, remarques: [`fusion avec ${o.id}`] }; }
  const poi = /poi_sans_amenity_fuel/.test(s.certitude || '');
  if (isShell(s) || isOryx(s)) { const sh = isShell(s); return { ...d, modelise: true, niveau: 1, livree: sh ? 'shell' : 'oryx', nom_affiche: sh ? 'SHELL' : 'ORYX',
    raison: `Niveau 1 : marque ${sh ? 'Shell' : 'Oryx'} identifiée par ${s.marque_complement && !/shell/i.test(txt(s.marque) + txt(s.nom)) ? 'Overture Maps / localisateur Shell (' + s.marque_complement.certitude + ')' : s.source_position === 'overture_uberall' ? 'Overture Maps / localisateur Shell + arrêt Sotrama OSM « Shell »' : 'OSM (' + (txt(s.nom) || txt(s.marque)) + ')'}, couleurs de marque issues de data/stations_marques.json ; forme exacte du totem / de l'auvent à Bamako inconnue (générique).`,
    remarques: [...(s.marque_complement ? ['marque complétée par Overture : ' + s.marque_complement.source] : []), ...(s.sources_complementaires ? s.sources_complementaires.map(c => 'source : ' + c.source) : [])] }; }
  if (isTotal(s)) { const m = txt(s.marque) || '', n = txt(s.nom);
    return { ...d, modelise: true, niveau: 2, livree: 'neutre', nom_affiche: n || m || null, remarques: s.conflit_de_marque ? ['conflit de sources : ' + s.conflit_de_marque] : [],
      raison: `Niveau 2 : marque connue (${m || n}) mais enseigne ACTUELLE incertaine (TotalEnergies a quitté le Mali en 01/2025, réseau repris par Coly Energy puis NDC Énergie en 01/2026 ; Oilibya = OLA ; Star) : modèle neutre, seul le texte OSM « ${n || m} » est écrit, aucune couleur ni logo de marque.` }; }
  return { ...d, modelise: true, niveau: 3, livree: 'neutre', nom_affiche: txt(s.nom) || null,
    raison: txt(s.nom) ? `Niveau 3 : station non reconnue (aucune apparence connue), modèle neutre ; nom propre OSM « ${txt(s.nom)} » écrit en texte simple.` : 'Niveau 3 : station non reconnue et sans nom OSM, modèle neutre sans aucun texte.',
    remarques: poi ? ['pas de amenity=fuel dans OSM : simple POI portant un nom de station, position approximative'] : [] };
}

// ---------- 2. bâtiments des dalles (composantes connexes de triangles de classe 1) ----------
const compCache = new Map();
function comps(ix, iz) {
  const k = ix + ',' + iz; if (compCache.has(k)) return compCache.get(k); const t = readTile(ix, iz); let out = [];
  if (t && t.head.n && t.secs.pos && t.secs.col) {
    const n = t.head.n, qs = t.head.qs, q = new Int16Array(t.secs.pos.buffer.slice(t.secs.pos.byteOffset, t.secs.pos.byteOffset + n * 6)), C = t.secs.col, id = new Map(), par = []; const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    const vid = i => { const key = q[i * 3] + ',' + q[i * 3 + 1] + ',' + q[i * 3 + 2]; let v = id.get(key); if (v === undefined) { v = par.length; par.push(v); id.set(key, v); } return v; };
    const tris = []; for (let i = 0; i < n; i += 3) { const k0 = C[i * 4 + 3]; if (k0 !== C[(i + 1) * 4 + 3] || k0 !== C[(i + 2) * 4 + 3]) continue;
      if (k0 === 0) { // auvent / toit générique de classe 0 (plaque bleue posée à plus de 1,5 m du sol, ex. OSM building=roof)
        let ok = t.h0 !== null; for (let j = 0; ok && j < 3; j++) { const x = q[(i + j) * 3] * qs, y = q[(i + j) * 3 + 1] * qs, z = q[(i + j) * 3 + 2] * qs, g = samp(t.h0, x / 2.5, z / 2.5, 0.99); if (g === null || y - g < 1.5) ok = false; } if (!ok) continue; }
      else if (k0 !== 1) continue; const a = vid(i), b = vid(i + 1), c = vid(i + 2); par[find(a)] = find(b); par[find(b)] = find(c); tris.push([i, a]); }
    const M = new Map(); for (const [i, a] of tris) { const r = find(a); let c = M.get(r); if (!c) M.set(r, c = { x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9, y1: -1e9, pts: [], ntri: 0 }); c.ntri++;
      for (let j = 0; j < 3; j++) { const x = q[(i + j) * 3] * qs + t.ox, y = q[(i + j) * 3 + 1] * qs, z = q[(i + j) * 3 + 2] * qs + t.oz; c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.z0 = Math.min(c.z0, z); c.z1 = Math.max(c.z1, z); c.y1 = Math.max(c.y1, y); c.pts.push(x, z); } }
    out = [...M.values()];
  }
  const trees = []; if (t) { if (t.trees) for (let i = 0; i < (t.head.nt || 0); i++) trees.push([t.trees[i * 6] + t.ox, t.trees[i * 6 + 2] + t.oz]);
    if (t.head.ntn && t.secs.tn) { const b = t.secs.tn; for (let i = 0; i < t.head.ntn; i++) trees.push([b.readInt16LE(i * 8) * 0.05 + t.ox, b.readInt16LE(i * 8 + 2) * 0.05 + t.oz]); }
    if (t.cols) for (let i = 0; i < (t.head.nc || 0); i++) trees.push([t.cols[i * 5] + t.ox, t.cols[i * 5 + 1] + t.oz, 'poteau']); }
  const r = { comps: out, trees }; compCache.set(k, r); return r;
}
function near(x0, z0, x1, z1) { const res = { comps: [], trees: [] }; const ix0 = Math.floor((x0 - TX0) / T), ix1 = Math.floor((x1 - TX0) / T), iz0 = Math.floor((z0 - TZ0) / T), iz1 = Math.floor((z1 - TZ0) / T);
  for (let i = ix0; i <= ix1; i++) for (let j = iz0; j <= iz1; j++) { const c = comps(i, j); res.comps.push(...c.comps); res.trees.push(...c.trees); } return res; }

// ---------- 3. cadre, disposition, évaluation ----------
const frame = (P) => { const a = P.axe * RAD, f = P.front * RAD; return { ux: Math.cos(a), uz: Math.sin(a), vx: Math.cos(f), vz: Math.sin(f) }; };
const toW = (P, u, v) => { const F = frame(P); return [P.cx + u * F.ux + v * F.vx, P.cz + u * F.uz + v * F.vz]; };
const toL = (P, x, z) => { const F = frame(P); const dx = x - P.cx, dz = z - P.cz; return [dx * F.ux + dz * F.uz, dx * F.vx + dz * F.vz]; };
const norm = a => ((a % 360) + 360) % 360;
const angDiff = (a, b) => { let d = Math.abs(norm(a) - norm(b)) % 360; return d > 180 ? 360 - d : d; };

/** spécification de base : canopées (u, v, L, W, rot) autour du centre + choix de la boutique ; d'après les données OSM mesurées, sinon valeurs SUPPOSÉES */
function baseSpec(s) {
  const cr = s.cote_route || {}, phi = cr.direction_vers_la_route_deg, axeRoute = cr.axe_route_deg;
  const au = (s.auvents_osm || []).filter(a => a.longueur && a.largeur).sort((a, b) => b.longueur * b.largeur - a.longueur * a.largeur);
  const emp = s.emprise && s.emprise.length ? s.emprise : null, dim = s.dimensions;
  const sp = { dimsSource: null, orientSource: null, posSource: null, canopies: [], plot: null };
  let cx, cz, axe;
  if (au.length) { const m = au[0]; cx = m.centre[0]; cz = m.centre[1]; axe = m.orientation_deg; sp.dimsSource = 'auvent OSM (building=roof) mesuré'; sp.orientSource = 'axe long de l\'auvent OSM'; sp.posSource = 'auvent OSM';
    sp.canopies = au.slice(0, 3).map((a, i) => ({ cxw: a.centre[0], czw: a.centre[1], L: Math.min(a.longueur, 40), W: Math.min(a.largeur, 16), ang: a.orientation_deg, main: i === 0 })); }
  else if (emp && dim) { const bat = /batiment_osm_amenity_fuel/.test(s.emprise_source || ''); const xs = emp.map(p => p[0]), zs = emp.map(p => p[1]); cx = (Math.min(...xs) + Math.max(...xs)) / 2; cz = (Math.min(...zs) + Math.max(...zs)) / 2; axe = s.orientation_deg ?? 0;
    // centre du rectangle orienté de l'emprise (et pas de la boîte alignée sur les axes)
    const a = axe * RAD, ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [x, z] of emp) { const u = x * ux + z * uz, v = x * vx + z * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2; cx = cu * ux + cv * vx; cz = cu * uz + cv * vz; sp.plot = { L: u1 - u0, W: v1 - v0 };
    const big = /terrain/.test(s.emprise_source || ''); sp.dimsSource = bat ? 'bâtiment OSM tagué amenity=fuel (le terrain de la station n\'est pas cartographié) : dimensions du bâtiment, à confirmer' : /overture|google/.test(s.emprise_source || '') ? 'emprise Overture / Google Open Buildings (à confirmer)' : big ? 'terrain OSM (landuse) : mesuré' : 'enveloppe des bâtiments / auvents OSM : mesuré';
    sp.orientSource = s.orientation_source || 'axe de l\'emprise'; sp.posSource = 'emprise ' + (s.emprise_source || '').split(' ')[0]; }
  else { cx = s.x; cz = s.z; axe = axeRoute ?? 0; sp.dimsSource = 'supposée (point seul, aucune emprise)'; sp.orientSource = 'supposée : parallèle à la route la plus proche'; sp.posSource = 'point OSM (nœud)'; }
  axe = norm(axe); if (axe >= 180) axe -= 180;
  let front = phi !== undefined ? phi : axe + 90; const cands = [axe + 90, axe - 90]; front = norm(cands.sort((p, q) => angDiff(p, front) - angDiff(q, front))[0]);
  sp.P = { cx, cz, axe, front }; sp.cr = cr; return sp;
}
function mkLayout(s, sp, variant) {
  const P = sp.P, out = { canopies: [], boutique: null, totem: null, dalle: null };
  let Lc, Wc;
  if (sp.canopies.length) { for (const c of sp.canopies.slice(0, variant.one ? 1 : 9)) { const [u, v] = toL(P, c.cxw, c.czw); let rot = norm(c.ang - P.axe); if (rot >= 180) rot -= 180; if (rot > 90) rot -= 180; out.canopies.push({ u: r1(u), v: r1(v), L: r1(c.L), W: r1(c.W), rot: r1(rot) }); } Lc = out.canopies[0].L; Wc = out.canopies[0].W; }
  else { const pl = sp.plot; let Lp, Wp; if (pl) { Lp = Math.max(pl.L, 8); Wp = Math.max(pl.W, 6); } else { const sz = [[22, 16], [18, 13], [14, 10]][variant.size]; Lp = sz[0]; Wp = sz[1]; }
    Wc = Math.max(4.5, Math.min(9, Wp * 0.5)); if (Wp - Wc < 4) Wc = Math.max(4, Wp - 3); Lc = Math.max(7, Math.min(28, Lp * 0.75)); if (Lp < 12) Lc = Lp - 1.5;
    out.canopies.push({ u: 0, v: r1(Wp / 2 - Wc / 2 - (pl && Wp > Wc + 9 ? 3.2 : 0.8)), L: r1(Lc), W: r1(Wc), rot: 0 }); out.plot = { L: r1(Lp), W: r1(Wp) }; }
  const m = out.canopies[0]; const Ds = 5, Ls = Math.max(5, Math.min(11, m.L * 0.45));
  const shops = [ [ 0, -(m.W / 2 + 1.6 + Ds / 2), Ls, Ds ], [ -m.L / 4, -(m.W / 2 + 1.6 + Ds / 2), Ls, Ds ], [ m.L / 4, -(m.W / 2 + 1.6 + Ds / 2), Ls, Ds ],
    [ m.L / 2 + 1.5 + 2, 0, 4, 4 ], [ -(m.L / 2 + 1.5 + 2), 0, 4, 4 ], [ 0, -(m.W / 2 + 1.4 + 1.6), 3.5, 3.2 ] ];
  const sh = shops[variant.shop]; out.boutique = variant.shop < shops.length ? { u: r1(sh[0]), v: r1(sh[1]), L: r1(sh[2]), W: r1(sh[3]) } : null;
  if (variant.shop >= shops.length) out.boutique = null;
  const tu = (variant.totemSide || 1) * (m.L / 2 + 2.2); out.totem = { u: r1(tu), v: r1(m.v + m.W / 2 + 0.8) };
  // dalle (béton) : enveloppe des éléments + débord
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; const ext = (u, v, L, W, rot = 0) => { const c = Math.cos(rot * RAD), si = Math.sin(rot * RAD); for (const [a, b] of [[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]]) { const x = u + a * c - b * si, y = v + a * si + b * c; u0 = Math.min(u0, x); u1 = Math.max(u1, x); v0 = Math.min(v0, y); v1 = Math.max(v1, y); } };
  for (const c of out.canopies) ext(c.u, c.v, c.L, c.W, c.rot); if (out.boutique) ext(out.boutique.u, out.boutique.v, out.boutique.L, out.boutique.W); ext(out.totem.u, out.totem.v, 1.2, 1.2);
  const ap = variant.apron; out.dalle = { u0: r1(u0 - ap), u1: r1(u1 + ap), v0: r1(v0 - ap), v1: r1(v1 + ap) };
  return out;
}
const rectPts = (P, R, step) => { const pts = []; for (let u = R.u0; u <= R.u1 + 1e-6; u += step) for (let v = R.v0; v <= R.v1 + 1e-6; v += step) pts.push(toW(P, u, v)); return pts; };
function inRect(P, R, x, z, m = 0) { const [u, v] = toL(P, x, z); return u >= R.u0 - m && u <= R.u1 + m && v >= R.v0 - m && v <= R.v1 + m; }
let CUR_BJ = [], CUR_EMP = null, CUR_EMPW = 0, CUR_S = null, CUR_LIBRE = false;
// stations OSM amenity=fuel réelles mais sans place libre au premier passage : on élargit la recherche (±16 m) et on accepte de retirer les petits bâtiments génériques du jeu voisins du point (le point OSM prouve la station, pas le bâtiment)
const LIBRE = new Set(['st03', 'st11', 'st22', 'st23']);
const pip = (poly, x, z) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; };
function evalPlacement(P, L, nb, limit = 1e9) {
  const R = L.dalle, c = { asphalte: 0, voie: 0, pont: 0, fleuve: 0, bordure: 0, objet: 0, batiment: 0, arbre: 0, poteau: 0, struct_route: 0 }, retire = [];
  const costOf = () => c.asphalte * 50 + c.voie * 50 + c.pont * 200 + c.fleuve * 200 + c.struct_route * 25 + c.batiment * 500 + c.bordure * 0.4 + c.objet * 0.6 + c.arbre * 4 + c.poteau * 2;
  const pts1 = rectPts(P, R, 1);
  for (const [x, z] of pts1) { if (rm.get(x, z)) c.asphalte++; }
  if (costOf() > limit) return { cost: costOf(), c, retire };
  for (const [x, z] of pts1) { if (deck(x, z) !== null) c.pont++; }
  for (const [x, z] of rectPts(P, R, 5)) if (inRiver(x, z)) c.fleuve++;
  if (costOf() > limit) return { cost: costOf(), c, retire };
  if (!c.asphalte) for (const [x, z] of pts1) { const n = lanes.nearest(x, z, false, 2.2); if (n && n.d < 1.4) c.voie++; }
  if (costOf() > limit) return { cost: costOf(), c, retire };
  // structures (auvents, boutique) : marge de 1 m par rapport au goudron
  const SR = []; for (const a of L.canopies) SR.push({ u0: a.u - a.L / 2 - 0.4, u1: a.u + a.L / 2 + 0.4, v0: a.v - a.W / 2 - 0.4, v1: a.v + a.W / 2 + 0.4 }); if (L.boutique) { const b = L.boutique; SR.push({ u0: b.u - b.L / 2 - 0.4, u1: b.u + b.L / 2 + 0.4, v0: b.v - b.W / 2 - 0.4, v1: b.v + b.W / 2 + 0.4 }); }
  for (const r of SR) for (const [x, z] of rectPts(P, r, 1)) if (rm.get(x, z)) c.struct_route++;
  if (costOf() > limit) return { cost: costOf(), c, retire };
  const wb = rectPts(P, { u0: R.u0 - 6, u1: R.u1 + 6, v0: R.v0 - 6, v1: R.v1 + 6 }, 3).concat(rectPts(P, R, 3)); let bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9; for (const [x, z] of wb) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
  const N = nb || near(bx0, bz0, bx1, bz1);
  for (const b of N.comps) { if (b.x1 < bx0 || b.x0 > bx1 || b.z1 < bz0 || b.z0 > bz1) continue; let hit = false; for (let i = 0; i < b.pts.length; i += 2) if (inRect(P, R, b.pts[i], b.pts[i + 1], 0.4)) { hit = true; break; } if (!hit) continue;
    const bcx = (b.x0 + b.x1) / 2, bcz = (b.z0 + b.z1) / 2, bw = b.x1 - b.x0, bh = b.z1 - b.z0;
    // retirable seulement s'il s'agit d'un bâtiment que les données désignent comme « bâtiment du jeu à remplacer » de CETTE station (centre dans l'emprise du bâtiment listé, taille comparable)
    const all = CUR_BJ.some(j => bcx >= j.x0 - 2.5 && bcx <= j.x1 + 2.5 && bcz >= j.z0 - 2.5 && bcz <= j.z1 + 2.5 && bw <= j.w + 8 && bh <= j.h + 8) || (CUR_EMP && pip(CUR_EMP, bcx, bcz) && bw <= CUR_EMPW * 1.8 + 6 && bh <= CUR_EMPW * 1.8 + 6) || (CUR_LIBRE && Math.hypot(bcx - CUR_S.x, bcz - CUR_S.z) < 22 && Math.max(bw, bh) < 30);
    if (all && Math.max(bw, bh) < 50) retire.push([r2(b.x0), r2(b.z0), r2(b.x1), r2(b.z1)]); else { c.batiment++; (c._b = c._b || []).push([r1(bcx), r1(bcz), r1(bw), r1(bh), b.ntri]); } }
  if (costOf() > limit) return { cost: costOf(), c, retire };
  for (const t of N.trees) if (inRect(P, R, t[0], t[1], 0.4)) { if (t[2]) c.poteau++; else c.arbre++; }
  for (const [x, z] of rectPts(P, R, 0.5)) { if (km.get(x, z)) c.bordure++; if (om.get(x, z) && !retire.some(b => x >= b[0] - 0.6 && x <= b[2] + 0.6 && z >= b[1] - 0.6 && z <= b[3] + 0.6)) c.objet++; }   // les murs des bâtiments retirés ne comptent pas (leurs cases de objmask sont libérées au chargement)
  return { cost: costOf(), c, retire };
}
function search(s, sp) {
  let best = null;
  const variants = []; for (const apron of [2.5, 1.2, 0.4]) for (const size of (sp.canopies.length || sp.plot ? [0] : [0, 1, 2])) for (const shop of [0, 1, 2, 3, 4, 5, 6]) variants.push({ apron, size, shop, totemSide: 1 });
  variants.push(...variants.slice(0, 7).map(v => ({ ...v, totemSide: -1 }))); if (sp.canopies.length > 1) variants.push(...variants.slice(0, 21).map(v => ({ ...v, one: true })));
  const mes = sp.canopies.length > 0 || !!sp.plot, shifts = []; if (CUR_LIBRE) { for (let dv = -16; dv <= 16; dv += 2) for (let du = -12; du <= 12; du += 2) shifts.push([du, dv]); } else for (let dv = mes ? -6 : -10; dv <= (mes ? 1 : 2); dv++) for (let du = mes ? -4 : -6; du <= (mes ? 4 : 6); du += 2) shifts.push([du, dv]); shifts.sort((a, b) => (Math.abs(a[0]) * 0.6 + Math.abs(a[1])) - (Math.abs(b[0]) * 0.6 + Math.abs(b[1])));
  const P0 = sp.P; let tried = 0;
  for (const v of variants) { const L = mkLayout(s, sp, v); if (v.shop > 3 && best && best.cost < 5 && false) continue;
    for (const [du, dv] of shifts) { const F = frame(P0), P = { ...P0, cx: P0.cx + du * F.ux + dv * F.vx, cz: P0.cz + du * F.uz + dv * F.vz };
      // pénalité de déplacement : on préfère rester près du point d'origine, la boutique « idéale » (variante 0) et le grand débord
      const pen = (Math.abs(du) * 0.3 + Math.abs(dv)) * 1.5 + v.shop * 1 + (v.apron < 2 ? 3 : 0);
      const e = evalPlacement(P, L, null, best ? best.tot - pen : 1e9); tried++; const tot = e.cost + pen;
      if (!best || tot < best.tot) best = { tot, cost: e.cost, c: e.c, retire: e.retire, P, L, v, du, dv, size: v.size };
      if (best.cost < 3 && best.tot < 14) return best; if (tried > (CUR_LIBRE ? 9000 : 2500)) return best; } }
  return best;
}

// ---------- 4. livrées (à modifier à la main : js/stations.js les lit) ----------
const LIVREES = {
  _aide: 'Table pilotable. Une station passe au niveau 1 en renseignant stations.<id>.niveau = 1, .livree = <clé ci-dessous> et .nom_affiche (texte). Couleurs en #RRGGBB (sRVB). Pour une nouvelle enseigne : ajouter une entrée ici (copier « neutre ») puis y renvoyer la station. Aucune forme de logo n\'est reproduite : seulement des couleurs et du texte.',
  neutre: { marque: null, source: 'neutre : aucune couleur de marque', auvent: { fascia: '#C9C6BE', bande: '#9B978D', dessous: '#EFECE4', poteaux: '#A9A59C', texte: '#34322F' }, totem: { fond: '#E4E1D8', texte: '#34322F', mat: '#8F8B82' },
    boutique: { murs: '#E8DCC4', bandeau: '#C9C6BE', liseret: '#9B978D', toit: '#B8B2A6', vitre: '#41545E' }, pompes: { corps: '#D8D5CD', accent: '#6F6B63', ecran: '#2B2A28' }, sol: '#B9B6AE', ilot: '#C9C6BE' },
  shell: { marque: 'Shell', source: 'data/stations_marques.json : jaune #FBCE07 / rouge #DD1D21 (sources tierces) ; formes locales inconnues ; texte SHELL, pas de logo', auvent: { fascia: '#FBCE07', bande: '#DD1D21', dessous: '#FFFFFF', poteaux: '#EDEDED', texte: '#DD1D21' }, totem: { fond: '#FBCE07', texte: '#DD1D21', mat: '#EDEDED' },
    boutique: { murs: '#F2F0EA', bandeau: '#FBCE07', liseret: '#DD1D21', toit: '#D9D6CE', vitre: '#41545E' }, pompes: { corps: '#F2F0EA', accent: '#DD1D21', ecran: '#2B2A28' }, sol: '#B9B6AE', ilot: '#DDDAD2' },
  oryx: { marque: 'Oryx', source: 'data/stations_marques.json : charte 2020 rouge #E31837 / noir #1F1E21 ; forme locale inconnue ; texte ORYX, pas de logo ; boutique OASIS non écrite (non établie ici)', auvent: { fascia: '#1F1E21', bande: '#E31837', dessous: '#F4F2EC', poteaux: '#2B2A2D', texte: '#FFFFFF' }, totem: { fond: '#1F1E21', texte: '#FFFFFF', mat: '#2B2A2D' },
    boutique: { murs: '#3A393B', bandeau: '#1F1E21', liseret: '#E31837', toit: '#2B2A2D', vitre: '#41545E' }, pompes: { corps: '#E9E7E1', accent: '#E31837', ecran: '#2B2A28' }, sol: '#A9A69E', ilot: '#CFCCC4' }
};

// ---------- 5. exécution ----------
/** évalue un candidat de position pour la station (c = fiche ou variante à position alternative) : renvoie la meilleure disposition */
function placeCand(s) {
  CUR_BJ = (s.batiments_jeu_a_remplacer || []).map(j => { const xs = j.emprise.map(p => p[0]), zs = j.emprise.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...zs) - Math.min(...zs) }; });
  CUR_EMP = s.emprise && s.emprise.length > 2 ? s.emprise : null; CUR_EMPW = CUR_EMP ? Math.max(...CUR_EMP.map(p => p[0])) - Math.min(...CUR_EMP.map(p => p[0])) + Math.max(...CUR_EMP.map(p => p[1])) - Math.min(...CUR_EMP.map(p => p[1])) : 0; CUR_EMPW /= 2;
  CUR_S = s; CUR_LIBRE = LIBRE.has(s.id) || !!s.recherche_elargie; const sp = baseSpec(s); return { sp, best: search(s, sp) };
}
let prev = null; try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (_) { /* première génération */ }
const res = {}; const log = [];
for (const s of S.stations) {
  const d = decide(s); const rel = { position: null, dimensions: null, orientation: null };
  if (!d.modelise) { res[s.id] = { ...d, fiabilite: null }; continue; }
  const cands = [s, ...(s.positions_alternatives || []).map(a => ({ ...s, x: a.x, z: a.z, cote_route: a.cote_route, emprise: [], emprise_source: 'aucune', dimensions: null, orientation_deg: null, auvents_osm: [], batiments_jeu_a_remplacer: [], _alt: a }))];
  let best = null, sp = null, sc = s; const tt = Date.now();
  for (const c of cands) { const o = placeCand(c); if (cands.length > 1) console.error('  candidat', c._alt ? c._alt.src : 'principal', o.best ? 'coût ' + Math.round(o.best.tot * 10) / 10 + ' déc. ' + r1(Math.hypot(o.best.du, o.best.dv)) + ' m' : 'aucun'); if (o.best && (!best || o.best.tot + (c._alt ? 3 : 0) < best.tot)) { best = o.best; sp = o.sp; sc = c; } }
  console.error(s.id, Date.now() - tt, 'ms');
  if (!best || best.cost > 100) { res[s.id] = { ...d, modelise: false, niveau: 0, raison_non_modelise: `Aucun emplacement libre trouvé (hors chaussée / pont / bâtiment intact) dans un rayon de 14 m autour du point : coût ${best ? Math.round(best.cost) : '?'} ; conflits ${best ? JSON.stringify(best.c) : ''}.`, fiabilite: null }; log.push(`${s.id} NON PLACÉE ${JSON.stringify(best && best.c._b)} frame=${JSON.stringify(best && best.P)}`); continue; }
  const moved = Math.hypot(best.du, best.dv);
  const hasDim = sp.dimsSource && !/supposée/.test(sp.dimsSource), dimConf = /Overture|Google|à confirmer/.test(sp.dimsSource || '');
  rel.dimensions = !hasDim ? 'supposée' : dimConf ? 'estimée (à confirmer)' : 'mesurée (OSM)';
  rel.orientation = /supposée/.test(sp.orientSource) ? 'supposée (parallèle à la route)' : 'OSM';
  rel.position = (!hasDim ? (sc._alt ? 'faible : point ' + sc._alt.src + ' seul' : s.source_position === 'overture_uberall' ? 'faible : point Overture seul' : s.source_position === 'google_releve_manuel' ? 'faible : point Google (relevé manuel) seul' : 'faible : nœud OSM seul') : dimConf ? 'moyenne : emprise à confirmer' : 'bonne : emprise OSM') + (moved > 0.5 ? `, décalée de ${r1(moved)} m pour libérer la chaussée / les bâtiments` : '');
  const G = []; const ys = []; for (const [x, z] of rectPts(best.P, best.L.dalle, 2)) { const y = groundReal(x, z); if (y !== null) ys.push(y); } const y0 = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : (s.y_sol || 0), dy = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
  const rq = [...new Set([...(d.remarques || []), ...(s.sources_complementaires || []).map(c => 'source : ' + c.source + (c.nom_exact ? ' — nom lu « ' + c.nom_exact + ' »' : '') + (c.confiance ? ' (' + c.confiance + ')' : '')), ...(s.conflit_de_marque ? ['conflit de sources : ' + s.conflit_de_marque] : []), ...(s.remarques || []).filter(r => !/doublon/.test(r))])]; if (dy > 0.8) rq.push(`terrain en pente (${r1(dy)} m sur la dalle) : poteaux de hauteur variable, dalle posée sur le sol`);
  if (best.c.batiment) rq.push(`${best.c.batiment} bâtiment(s) du jeu non retirables chevauchent la dalle (gros bâtiment voisin) : dalle posée à côté, vérifier visuellement`);
  if (best.c.arbre) rq.push(`${best.c.arbre} arbre(s) de la dalle dans l'emprise (le modèle les traverse)`);
  if (s.positions_alternatives) rq.push(`position retenue : ${sc._alt ? sc._alt.src + ' (x ' + sc._alt.x + ', z ' + sc._alt.z + ')' : 'position principale (x ' + s.x + ', z ' + s.z + ')'} ; positions évaluées : principale + ${s.positions_alternatives.map(a => a.src + ' (x ' + a.x + ', z ' + a.z + ')').join(' + ')} (la meilleure place libre est retenue)`);
  if (CUR_LIBRE) rq.push(`placement forcé (recherche élargie ±16 m, bâtiments génériques voisins retirés : ${best.retire.length}) : le point de la fiche prouve la station, pas sa forme ni sa position exacte`);
  if (best.c.asphalte || best.c.struct_route) rq.push('contact résiduel avec le masque de chaussée (bord de voie)');
  if (!best.L.boutique) rq.push('aucune place libre pour une boutique : auvent et pompes seuls');
  if (sc.cote_route && sc.cote_route.distance_m > 80) rq.push(`aucune route du jeu à moins de ${Math.round(sc.cote_route.distance_m)} m : station sans accès routier dans le jeu (auvent OSM mesuré, route absente des données)`);
  rq.push(`certitude : ${s.certitude}`);
  res[s.id] = { ...d, fiabilite: rel, remarques: rq, ilots: sc.ilots_estimes ? Math.min(4, sc.ilots_estimes) : null, ilots_source: sc.ilots_estimes ? 'hypothèse (surface du terrain)' : 'supposé', sources_dimensions: sp.dimsSource, source_orientation: sp.orientSource,
    placement: { cx: r1(best.P.cx), cz: r1(best.P.cz), axe_deg: r1(best.P.axe), front_deg: r1(best.P.front), y_sol_moyen: r2(y0), pente_m: r2(dy), auvents: best.L.canopies, boutique: best.L.boutique, totem: best.L.totem, dalle: best.L.dalle },
    retirer_batiments: best.retire, conflits_residuels: best.c, decalage_m: r1(moved) };
  log.push(`${s.id} niv${d.niveau} ${d.nom_affiche || '-'} dec=${r1(moved)} coût=${Math.round(best.cost)} retire=${best.retire.length} bat=${best.c.batiment} arbre=${best.c.arbre} cond=${JSON.stringify(Object.fromEntries(Object.entries(best.c).filter(([, v]) => v)))}`);
}
const n = [0, 0, 0, 0]; for (const r of Object.values(res)) n[r.modelise ? r.niveau : 0]++;
const doc = {
  licence: 'Positions et noms : données OpenStreetMap (c) les contributeurs d\'OpenStreetMap, licence ODbL, https://www.openstreetmap.org/copyright (via data/stations_service.json). Compléments : Overture Maps Places (CDLA Permissive 2.0 / CC BY) et relevé manuel de fiches publiques Google Maps (nom, position et marque lue seulement ; aucun avis, photo ni texte copié). Couleurs de marque : data/stations_marques.json.',
  genere_par: 'tools/placer_stations.mjs (relancer écrase « stations » ; la table « livrees » existante est conservée)', date: new Date().toISOString().slice(0, 10),
  repere: 'x est, z sud, mètres. placement : (cx, cz) centre de l\'auvent principal ; axe_deg = axe long u (atan2(dz,dx)) ; front_deg = côté route v ; auvents/boutique/totem en repère local (u le long de l\'axe, v vers la route, mètres) ; dalle = rectangle béton local.',
  niveaux: { 1: 'reconnue : marque + apparence établie (Shell, Oryx) : couleurs et nom de la marque en texte, architecture générique', 2: 'marque connue, enseigne actuelle incertaine (ex-Total, Oilibya/OLA, Star) : modèle neutre + texte OSM seulement', 3: 'non reconnue : modèle neutre, nom propre OSM seulement s\'il existe' },
  bilan: { niveau1: n[1], niveau2: n[2], niveau3: n[3], non_modelisees: n[0], total: S.stations.length },
  livrees: prev && prev.livrees ? prev.livrees : LIVREES, stations: res
};
fs.writeFileSync(OUT, JSON.stringify(doc, null, 1));
console.log(log.join('\n')); console.log('bilan', JSON.stringify(doc.bilan));
