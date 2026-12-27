// Vraies lignes de sotrama (OpenStreetMap, data/sotrama_lignes.json) : chargeur paresseux et tolérant, validation des arrêts sur le graphe, construction d'une course.
// Aucun libellé de ligne n'est montré au joueur (pas de numéro) : seulement le terminus (champ `vers`). Fichier absent ou invalide → null : le jeu retombe sur le tirage au hasard.
import { stopPoint, nearestLandmark } from './route.js';

export const N_STOPS_LIGNE = 6, ECART_ARRETS = 250, MIN_RESTANTS = 3;   // 6 arrêts par course, arrêts à moins de 250 m du précédent ignorés
const MAX_GRAPHE = 35, MAX_CALAGE = 30, ATTENTE_MAX = 8000;
let _p = null, _lignes, _t0 = 0;   // _lignes : undefined = pas encore prêt, null = indisponible, [] ou tableau = prêt

/** nom d'affichage sûr : les noms OSM sont des données externes (pas de balises, pas de retours à la ligne, longueur bornée) */
export const propre = s => typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48) : '';

/** noms OSM qui ne disent rien (« Station », « Arret Sotrama Officiel »…) : traités comme sans nom (repli sur le monument le plus proche) */
const VIDE = /^(arr[eê]t|station|terminus|sotrama|officiel|bus)( (arr[eê]t|station|terminus|sotrama|officiel|bus))*$/i;
const roulable = e => !!e && e.rank >= 1 && !e.noCar && !e.spotBad && e.level === 0 && !e.bridge && e.n >= 3;
/** cap local du tracé OSM près de (x,z) : [dx,dz] normalisé, ou null */
function capTrace(tr, x, z) {
  if (!Array.isArray(tr) || tr.length < 2) return null; let bj = 0, bd = Infinity;
  for (let j = 0; j < tr.length; j++) { const d = (tr[j][0] - x)**2 + (tr[j][1] - z)**2; if (d < bd) { bd = d; bj = j; } }
  const a = tr[Math.max(0, bj - 1)], b = tr[Math.min(tr.length - 1, bj + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); return l > 1 ? [dx/l, dz/l] : null;
}
const cosCap = (g, e, i, c) => { const h = g.heading(e, i); return Math.cos(h)*c[0] + Math.sin(h)*c[1]; };

/** valide un arrêt du JSON ; renvoie { x, z, e (objet arête), i, nom } ou null */
function validerArret(g, a, tr) {
  if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.z) || !(a.dist_graphe <= MAX_GRAPHE)) return null;
  const nom0 = a.generique ? '' : propre(a.nom) || propre(a.nom_osm), nom = VIDE.test(nom0) ? '' : nom0, cap = a.sens_voie === 'non_verifie' ? capTrace(tr, a.x, a.z) : null;
  let e = Number.isInteger(a.e) ? g.edges[a.e] : null, i = a.i;
  const ok = roulable(e) && Number.isInteger(i) && i >= 0 && i < e.n && Math.hypot(g.px(e, i) - a.x, g.pz(e, i) - a.z) <= MAX_CALAGE && (!cap || cosCap(g, e, i, cap) > 0);
  if (ok) return { x: a.x, z: a.z, e, i, nom };
  // recalage : voie roulable la plus proche, dans le sens du tracé quand on le connaît
  const c = capTrace(tr, a.x, a.z), n = g.nearest(a.x, a.z, MAX_CALAGE, ed => roulable(ed) && (!c || cosCap(g, ed, Math.min(ed.n >> 1, ed.n - 1), c) > 0.3));
  return n && n.i >= 1 && n.i <= n.edge.n - 2 ? { x: a.x, z: a.z, e: n.edge, i: n.i, nom } : null;
}

function preparer(g, d) {
  if (!d || !Array.isArray(d.lignes) || !g || !g.edges) return null; const out = [];
  for (const l of d.lignes) {
    if (!l || !Array.isArray(l.arrets)) continue; const vers = propre(l.vers); if (!vers) continue;
    const arrets = []; for (const a of l.arrets) { const v = validerArret(g, a, l.trace); if (v) arrets.push(v); }
    if (arrets.length >= 3) out.push({ ref: String(l.ref ?? ''), vers, sens: l.sens, arrets });
  }
  return out.length ? out : null;
}

/** lance (une seule fois) le chargement du JSON ; tolérant : toute erreur → null */
export function chargerLignes(g) {
  if (_p) return _p; _t0 = performance.now();
  _p = fetch('data/sotrama_lignes.json?v=1').then(r => r.ok ? r.json() : null).catch(() => null).then(d => { try { _lignes = preparer(g, d); } catch (err) { console.warn('lignes sotrama invalides', err); _lignes = null; } return _lignes; });
  return _p;
}
/** undefined = chargement en cours (réessayer plus tard), null = pas de lignes (tirage au hasard), sinon tableau de lignes validées */
export function lignesPretes(g) { if (!_p) chargerLignes(g); if (_lignes === undefined && performance.now() - _t0 > ATTENTE_MAX) _lignes = null; return _lignes; }

const nomArret = (E, s) => { if (s.nom) return s.nom; const lm = nearestLandmark(E, s.x, s.z); return lm ? lm.name : 'Arrêt'; };

/** course à partir de l'arrêt si de la ligne : arrêts suivants dans l'ordre, ceux à moins de 250 m du précédent ignorés, 6 au plus ; [{ name, x, z, e (objet), i }] */
export function arretsCourse(E, ligne, si, first = null) {
  const g = E.graph, a = ligne.arrets, s0 = a[si]; if (!s0) return [];
  const out = [{ name: nomArret(E, s0), ...(first || stopPoint(g, s0.e, s0.i)) }];
  for (let k = si + 1; k < a.length && out.length < N_STOPS_LIGNE; k++) {
    const s = a[k], prev = out.at(-1); if (Math.hypot(s.x - prev.x, s.z - prev.z) < ECART_ARRETS) continue;
    out.push({ name: nomArret(E, s), ...stopPoint(g, s.e, s.i) });
  }
  return out;   // moins de MIN_RESTANTS arrêts restants après le départ : la course s'arrête simplement au terminus (dernier arrêt de la ligne)
}

/** tire un vrai arrêt de ligne à dmin–dmax m du joueur (voie niveau 0, hors pont, hors noCar : déjà validé au chargement) ; vise une ligne différente de celles des cercles déjà posés ; { e, i, ligne, si } ou null */
export function tirerArret(E, p, dmin, dmax, pickups = []) {
  const L = lignesPretes(E.graph); if (!L) return null; const g = E.graph, cand = [];
  for (const l of L) for (let si = 0; si < l.arrets.length; si++) {
    const s = l.arrets[si], d = Math.hypot(g.px(s.e, s.i) - p.x, g.pz(s.e, s.i) - p.z); if (d < dmin || d > dmax) continue;
    if (pickups.some(q => Math.hypot(q.x - s.x, q.z - s.z) < 150)) continue;
    cand.push({ l, si, e: s.e, i: s.i, w: pickups.some(q => q.ligne && q.ligne.ref === l.ref) ? 0 : pickups.some(q => q.ligne === l) ? 1 : 2 });
  }
  cand.sort((u, v) => v.w - u.w || Math.random() - 0.5);   // lignes pas encore utilisées d'abord, puis au hasard
  let repli = null;   // on préfère un départ qui laisse au moins MIN_RESTANTS arrêts ; sinon une course plus courte qui finit au terminus (2 arrêts minimum)
  for (const c of cand) { const st = c.si < c.l.arrets.length - 1 ? arretsCourse(E, c.l, c.si) : []; if (st.length > MIN_RESTANTS) return { e: c.e, i: c.i, ligne: c.l, si: c.si }; if (st.length >= 2 && !repli) repli = { e: c.e, i: c.i, ligne: c.l, si: c.si }; }
  return repli;
}
