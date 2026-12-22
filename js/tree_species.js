// Espèces d'arbres « Bamako » (formes légères) : table partagée par js/trees.js (rendu), js/world.js (chargement des dalles, colliders) et
// tools/ajouter_arbres.mjs (placement). Les nouveaux arbres sont stockés dans les dalles en 8 octets (section « tn ») : x, z, y locaux, espèce, graine ;
// les dimensions (tronc, couronne, rayon) sont déduites ici de la graine, donc identiques côté outil et côté jeu.
// Indices 0 à 2 = les 3 espèces « New York » de trees.js (cartes de feuillage) ; 255 = espèce non précisée (arbres d'origine : choisie d'après leurs dimensions).
export const SPECIES = [
  { name: 'platane', th: [2.0, 3.0], ch: [4.5, 7.0], R: [1.8, 3.2], tr: 0.28 }, { name: 'févier', th: [2.0, 3.0], ch: [4.0, 6.5], R: [1.6, 2.8], tr: 0.28 }, { name: 'orme', th: [2.2, 3.2], ch: [5.0, 7.5], R: [2.0, 3.4], tr: 0.28 },   // 0 à 2 : arbres « New York » (cartes de feuillage, plus détaillés de près)
  { name: 'manguier',      th: [2.0, 3.0], ch: [6.0, 7.6],  R: [3.4, 4.8], tr: 0.40 },   // 3 : grosse couronne ronde et dense, très répandu
  { name: 'caïlcédrat',    th: [5.0, 6.5], ch: [7.0, 9.0],  R: [4.4, 5.6], tr: 0.42 },   // 4 : grand arbre d'avenue, couronne haute et large
  { name: 'palmier',       th: [7.0, 9.5], ch: [2.0, 3.0],  R: [2.4, 3.2], tr: 0.18 },   // 5 : rônier / palmier à huile / cocotier : tronc fin + palmes
  { name: 'baobab',        th: [5.0, 6.5], ch: [4.0, 5.5],  R: [4.0, 5.2], tr: 1.05 },   // 6 : tronc énorme, branches nues
  { name: 'flamboyant',    th: [3.0, 4.0], ch: [4.5, 6.0],  R: [5.0, 6.4], tr: 0.28 },   // 7 : parasol rouge-orangé
  { name: 'eucalyptus',    th: [6.0, 8.0], ch: [7.0, 9.0],  R: [2.2, 3.2], tr: 0.20 },   // 8 : haut et fin
  { name: 'arbuste',       th: [0.2, 0.4], ch: [1.1, 1.8],  R: [1.0, 1.6], tr: 0 },      // 9 : arbuste / haie (pas de collider)
  { name: 'bougainvillier', th: [0.2, 0.4], ch: [1.1, 1.8], R: [0.8, 1.3], tr: 0 },      // 10 : touffe magenta contre les murs
];
export const FIRST_LOW = 3, NONE = 255;
const fr = (v) => v - Math.floor(v);
const h01 = (s, k, x = 0, z = 0) => fr(Math.sin(s*12.9898 + k*78.233 + x*0.731 + z*1.377)*43758.5453);
/** facteur d'échelle d'une classe de taille (0 = 1, sinon 0,5 + 0,1 x classe, soit de 0,6 à 2,0) : la classe est le quartet haut de l'octet d'espèce d'un arbre de dalle (tools/arbres_reels.mjs) */
export const sizeScale = (cls) => cls ? 0.5 + 0.1*cls : 1;
/** dimensions d'un nouvel arbre : { th, ch, R, az } (az = étirement non uniforme de la couronne, 0,85 à 1,18) ; cls = classe de taille (hauteur et rayon mesurés sur la canopée réelle) */
export function dims(sp, seed, x = 0, z = 0, cls = 0) {
  const S = SPECIES[sp], l = (a, u) => a[0] + (a[1] - a[0])*u, k = h01(seed, 1, x, z), big = h01(seed, 2, x, z), c = sizeScale(cls);
  return { th: l(S.th, h01(seed, 3, x, z))*c, ch: l(S.ch, k)*c, R: l(S.R, big)*c, az: 0.85 + 0.33*h01(seed, 4, x, z) };
}
/** classe de taille (1 à 15) qui donne à l'espèce sp une hauteur totale H et un rayon de couronne R aussi proches que possible de ceux mesurés (moyenne géométrique pondérée des deux rapports) */
export function sizeClass(sp, H, R) {
  const S = SPECIES[sp], Hm = (S.th[0] + S.th[1] + S.ch[0] + S.ch[1])/2, Rm = (S.R[0] + S.R[1])/2, s = Math.pow(Math.max(0.2, H/Hm), 0.65)*Math.pow(Math.max(0.2, R/Rm), 0.35);   // la hauteur compte davantage que la largeur
  return Math.max(1, Math.min(15, Math.round((s - 0.5)/0.1)));
}
/** espèce d'un arbre OpenStreetMap d'après ses étiquettes species / genus / leaf_type (null = inconnue) */
export function speciesFromOsm(t) {
  const q = ((t.species || '') + ' ' + (t.genus || '') + ' ' + (t['species:en'] || '') + ' ' + (t['species:fr'] || '') + ' ' + (t.taxon || '')).toLowerCase();
  if (/mangifera|mango|manguier/.test(q)) return 3; if (/azadirachta|neem|nim/.test(q)) return 3; if (/khaya|caïlc|cailc|mahogany|acajou/.test(q)) return 4;
  if (/adansonia|baobab/.test(q)) return 6; if (/delonix|flamboy|poinciana/.test(q)) return 7; if (/eucalypt/.test(q)) return 8;
  if (/roystonea|elaeis|cocos|borassus|phoenix|palm|raphia|hyphaene|washingtonia/.test(q) || t.leaf_type === 'palm') return 5; if (/bougainvill/.test(q)) return 9;
  if (/ficus|tamarind|terminalia|celtis|albizia|samanea|cassia|senna|moringa|vitellaria|parkia|ceiba|bombax|prosopis|acacia|citrus|psidium|ziziphus|anacardium/.test(q)) return 3;
  return null;
}
/** rayon du collider de tronc (m) d'un arbre d'espèce sp (0 = pas de collider) */
export const trunkRadius = (sp) => sp === NONE ? 0.28 : SPECIES[sp].tr;
/** espèce d'un arbre d'origine (dalle sans espèce) : même répartition que le jeu d'origine entre les 3 arbres de New York (45 % / 35 % / 20 %, d'après sa position) ; renvoie 0..2 */
export function legacySpecies(th, ch, R, x, z) {
  const h1 = Math.abs(Math.sin(x*12.9898 + z*78.233)*43758.5453) % 1;
  return h1 < 0.45 ? 0 : h1 < 0.8 ? 1 : 2;
}
