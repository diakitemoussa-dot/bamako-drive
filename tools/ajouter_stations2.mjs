// Complète data/stations_service.json avec les nouvelles sources (Overture Maps Places, arrêts Sotrama OSM) : une nouvelle station (st50) et des « marque_complement » (Shell) sur des stations existantes.
//   node tools/ajouter_stations2.mjs      (idempotent ; sauvegarde : data/stations_service_avant_stations2.json)
// Rien n'est inventé : positions = points publiés par Overture (fournisseur Uberall = localisateur Shell, confiance 0,99) ; aucune emprise, aucune dimension (nœud seul).
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url'; import { proj } from './sens_osm_lib.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), F = path.join(ROOT, 'data/stations_service.json');
const S = JSON.parse(fs.readFileSync(F, 'utf8')); const roads = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roads.json'), 'utf8'));
const r1 = v => Math.round(v * 10) / 10, norm = a => ((a % 360) + 360) % 360;
const OVT = 'Overture Maps Places (release 2026-12-16.0), catégorie gas_station, source Uberall (localisateur Shell), licence CDLA Permissive 2.0 : https://docs.overturemaps.org/attribution/';
function route(x, z) { let b = null; for (const r of roads) { if (r.c < 1) continue; const p = r.p; for (let k = 2; k < p.length; k += 2) { const ax = p[k - 2], az = p[k - 1], bx = p[k], bz = p[k + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; t = Math.max(0, Math.min(1, t)); const px = ax + t * dx, pz = az + t * dz, d = Math.hypot(x - px, z - pz); if (!b || d < b.d) b = { d, px, pz, axe: norm(Math.atan2(dz, dx) * 180 / Math.PI), w: r.w }; } } return b; }
// 1. compléments de marque sur des stations existantes
const COMPL = {
  st30: { marque: 'Shell', certitude: 'forte', source: OVT + ' : « Shell » (confiance 0,99) à 2 m du nœud OSM amenity=fuel sans marque.' },
  st25: { marque: 'Shell', certitude: 'moyenne', source: OVT + ' : « Shell » (confiance 0,95) à 2 m ; OSM porte « Total » (ancien, TotalEnergies a quitté le Mali en 2025) ; le localisateur Shell liste « Shell Place de l\'Indépendance » (nom seul) et la station est Boulevard de l\'Indépendance.' }
};
const CONFLITS = { // même endroit, marques contradictoires entre sources : on ne tranche pas (modèle neutre), on le note
  st17: 'Overture/Uberall place un « Shell » (0,99) à 19 m (x -1473, z -474) alors qu\'OSM dit Oilibya / OLA ÉNERGIE : marque non tranchée.',
  st38: 'Overture/Uberall place un « Shell » (0,99) à 32 m (x 1565, z -276) alors qu\'OSM dit Oilibya et le POI « OLA ÉNERGIE » est au même point : marque non tranchée.'
};
for (const s of S.stations) { if (COMPL[s.id]) s.marque_complement = COMPL[s.id]; if (CONFLITS[s.id]) s.conflit_de_marque = CONFLITS[s.id]; }
// 2. nouvelle station
if (!S.stations.some(s => s.id === 'st50')) {
  const x = 1643.9, z = -2228.8, nr = route(x, z), cap = norm(Math.atan2(nr.pz - z, nr.px - x) * 180 / Math.PI);
  S.stations.push({ id: 'st50', osm_ids: [], nom: 'Shell', marque: 'Shell', operateur: null, x, z, y_sol: null, source_position: 'overture_uberall', lat_lon: null, emprise: [], emprise_source: 'aucune', dimensions: null, orientation_deg: null, orientation_source: null,
    cote_route: { route: '(route du jeu la plus proche)', route_osm_id: null, route_osm_distance_m: null, route_jeu_largeur_m: nr.w, distance_m: r1(nr.d), angle_deg: null, axe_route_deg: r1(nr.axe), direction_vers_la_route_deg: r1(cap), remarque_angle: 'orientation supposée : parallèle à la route du jeu la plus proche, façade tournée vers elle' },
    ilots_estimes: null, ilots_estimes_source: null, entrees_sorties: { portails_et_entrees_osm: [], voies_de_service_osm: [] }, boutique_ou_services: [], batiments_osm_associes: [], batiments_jeu_a_remplacer: [],
    tags_osm: {}, certitude: 'overture+sotrama_osm', pois_osm_nom_de_station_voisins: [],
    sources_complementaires: [ { source: OVT, nom_exact: 'Shell', confiance: 0.99, position: 'x 1643.9, z -2228.8 (projection tools/sens_osm_lib.mjs)' }, { source: 'OpenStreetMap, arrêt Sotrama (survey 2019 SOTRAMA / World Bank) « Shell », x 1673, z -2218, à 31 m de ce point', nom_exact: 'Shell' } ],
    problemes: ['absente d\'OSM comme amenity=fuel (nouvelle source Overture)', 'point seulement : pas d\'emprise ni d\'auvent connus, dimensions et orientation supposées', 'à 68 m de st40 (Total OSM) : deux stations distinctes (marques différentes), pas un doublon'], remarques: [] });
}
if (!/Overture/.test(S.licence)) S.licence += ' ; positions complémentaires : Overture Maps Places (CDLA Permissive 2.0 / CC BY selon la source, https://docs.overturemaps.org/attribution/)';
S.date_complement = new Date().toISOString().slice(0, 10); S.complement_sources = 'Overture Maps Places + arrêts Sotrama OSM (voir sources_complementaires / marque_complement) ; recherche web Oryx/Shell/Total : noms seuls, sans coordonnées.';
S.stats = { ...S.stats, stations_apres_complement: S.stations.length };
fs.writeFileSync(F, JSON.stringify(S, null, 1)); console.log('stations', S.stations.length);
