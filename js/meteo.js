// Météo de Bamako : états (dégagé, nuageux, harmattan, brouillard, pluie, orage, vent de poussière, « selon la saison »), nuages, pluie, poussière, vent, éclairs, sons.
// Module ISOLÉ : il s'ajoute PAR-DESSUS le rendu (voile, nuages, couches de particules, légère modulation du brouillard et de la lumière) et se retire proprement.
// Avec « dégagé » (réglage par défaut) il ne touche à rien : valeurs d'origine de js/sky.js, aucun objet dessiné. Appelé à la fin de Atmosphere.update (sky.js) -> meteo.apply(dt).
import * as THREE from 'three';
import { shared } from './world.js';
import { setTreeWind } from './trees.js';

/** adhérence sous la pluie (1 = route sèche) : une seule constante par temps ; utilisée par Player._surfaceMu (world.gripK). Mettre 1 pour supprimer tout effet sur la conduite. */
export const GRIP_PLUIE = 0.9, GRIP_ORAGE = 0.84;

/** quantité de débris (feuilles, papiers, sacs) dans l'état « vent de poussière » : 1 = comme l'orage, 0 = aucun. Avant : 1 ; maintenant 0,2 (5 fois moins). */
export const DEBRIS_POUSSIERE = 0.2;

/** foule dehors selon la météo (1 = comme d'habitude) : piétons des rues, marchandes du marché, promeneurs des lieux calmes et vendeuses du sotrama (js/pedestrians.js `crowdK`, js/hawkers.js). Les clients des missions, l'apprenti et le joueur à pied ne sont jamais touchés. */
export const FOULE_PAR_METEO = { degage: 1, nuageux: 1, harmattan: 0.7, brouillard: 0.7, poussiere: 0.7, pluie: 0.27, orage: 0.04, faiblit: 0.4, accalmie: 0.65, coup: 0.45, pluieforte: 0.2 };

/** cycle de la pluie (états « pluie » et « orage », et « selon la saison » en hivernage) : pluie -> elle faiblit -> accalmie (pluie arrêtée, ciel gris, sol mouillé) -> coup de vent -> la pluie reprend (parfois plus forte). Durées en secondes [min, max], tirées au hasard. */
export const CYCLE_S = { pluie: [180, 330], orage: [150, 240], pluie2: [60, 100], faiblit: [40, 60], accalmie: [60, 120], coup: [15, 25] };
/** chance (0-1) d'un coup de vent avant la reprise, et d'une reprise plus forte */
export const CYCLE_COUP = 0.7, CYCLE_FORTE = 0.3;
/** séchage du sol en secondes (de tout mouillé à sec) : lent par temps gris, un peu plus vite sous un ciel sec (dégagé, harmattan, poussière). Le sol se mouille en ~50 s de pluie moyenne. */
export const SECHAGE_GRIS_S = 480, SECHAGE_SEC_S = 300;
/** `?cycle=rapide` : tout le cycle (phases, humidité du sol) va 12 fois plus vite, pour tester */
const CYCLE_RAPIDE = 12;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (a, b, x) => { const t = clamp((x - a)/(b - a), 0, 1); return t*t*(3 - 2*t); };

// ---- états : valeurs visées (toutes lissées dans le temps). mix = part de la couleur de brume ; farK/nearK = visibilité (× brouillard d'origine) ; sunK/hemiK = lumière ;
//      dusk = « assombrissement » minimal (allume phares et lampadaires) ; rain/dust/cover = pluie, poussière, couverture nuageuse ; domeH/domeT = voile du ciel (horizon / zénith) ;
//      wind = force du vent ; dark = noirceur des nuages ; cr/cg/cb = teinte ; wx/wz = direction vers laquelle le vent POUSSE (x = est, z = sud), gardée comme un angle `wa` qui tourne lentement et dans le plus court sens : le vent ne fait JAMAIS d'aller-retour
const KEYS = ['mix', 'farK', 'nearK', 'sunK', 'hemiK', 'dusk', 'rain', 'dust', 'cover', 'domeH', 'domeT', 'wind', 'dark', 'grip', 'storm', 'deb', 'foule', 'cr', 'cg', 'cb', 'wa'];
const FOGK = ['mix', 'farK', 'nearK', 'sunK', 'dusk', 'domeH', 'domeT', 'cover'];
const NEUTRE = ['mix', 'farK', 'nearK', 'sunK', 'hemiK', 'dusk', 'rain', 'dust', 'cover', 'domeH', 'domeT', 'storm', 'grip', 'foule'];
const RATE = { foule: 0.06, wind: 0.5, rain: 0.07, storm: 0.1, grip: 0.08, dust: 0.18, domeH: 0.25, domeT: 0.25 };   // vitesse de transition (1/s) ; défaut 0,25 : l'orage arrive vent d'abord, puis ciel noir, puis pluie
const DEF = { mix: 0, farK: 1, nearK: 1, sunK: 1, hemiK: 1, dusk: 0, rain: 0, dust: 0, cover: 0, domeH: 0, domeT: 0, wind: 0.2, dark: 0, grip: 1, storm: 0, deb: 1, foule: 1, cr: 0.7, cg: 0.75, cb: 0.8, wx: 0.8, wz: 0.6 };   // direction par défaut = celle d'origine des arbres (js/trees.js)
const S = o => { const r = Object.assign({}, DEF, o); r.wa = Math.atan2(r.wz, r.wx); return r; };
const ETATS = {
  degage: S({}),
  nuageux: S({ mix: 0.3, farK: 0.95, nearK: 0.9, sunK: 0.78, hemiK: 0.96, cover: 0.55, domeT: 0.14, wind: 0.35, dark: 0.08, cr: 0.72, cg: 0.76, cb: 0.82, wx: 0.71, wz: -0.71 }),
  harmattan: S({ mix: 0.85, farK: 0.42, nearK: 0.35, sunK: 0.55, hemiK: 0.93, dust: 0.6, cover: 0.14, domeH: 0.85, domeT: 0.42, wind: 0.5, dark: 0.05, cr: 0.86, cg: 0.7, cb: 0.5, wx: -0.71, wz: 0.71 }),   // vent sec du nord-est, ciel voilé ocre
  brouillard: S({ mix: 0.9, farK: 0.27, nearK: 0.08, sunK: 0.5, hemiK: 0.95, dusk: 0.4, cover: 0.1, domeH: 0.95, domeT: 0.5, wind: 0.04, dark: 0.05, cr: 0.8, cg: 0.82, cb: 0.84 }),
  pluie: S({ mix: 0.7, farK: 0.5, nearK: 0.45, sunK: 0.38, hemiK: 0.86, dusk: 0.45, rain: 0.7, cover: 1, domeH: 0.7, domeT: 0.75, wind: 0.5, dark: 0.55, grip: GRIP_PLUIE, cr: 0.5, cg: 0.55, cb: 0.62, wx: -0.92, wz: 0.38 }),   // même vent que l'orage : la direction ne change pas pendant le cycle orage / pluie / accalmie
  orage: S({ mix: 0.8, farK: 0.36, nearK: 0.3, sunK: 0.16, hemiK: 0.72, dusk: 0.7, rain: 1, cover: 1, domeH: 0.8, domeT: 0.9, wind: 1, dark: 1, grip: GRIP_ORAGE, storm: 1, cr: 0.3, cg: 0.32, cb: 0.4, wx: -0.92, wz: 0.38 }),   // ligne de grains : vent fort, ciel noir, éclairs
  poussiere: S({ mix: 0.85, farK: 0.3, nearK: 0.25, sunK: 0.42, hemiK: 0.9, dusk: 0.4, dust: 1, cover: 0.25, domeH: 0.9, domeT: 0.6, wind: 1, dark: 0.15, deb: DEBRIS_POUSSIERE, cr: 0.82, cg: 0.5, cb: 0.3, wx: -0.9, wz: 0.43 })
};
// phases du cycle de la pluie (jamais choisies au menu) : même vent que l'orage (vers l'ouest-sud-ouest) pour que la direction ne change pas pendant tout le cycle
const WP = { wx: -0.92, wz: 0.38 };   // = direction de ETATS.pluie et ETATS.orage
Object.assign(ETATS, {
  faiblit: S({ mix: 0.6, farK: 0.6, nearK: 0.55, sunK: 0.45, hemiK: 0.88, dusk: 0.35, rain: 0.28, cover: 1, domeH: 0.6, domeT: 0.6, wind: 0.4, dark: 0.4, grip: GRIP_PLUIE, cr: 0.52, cg: 0.57, cb: 0.64, ...WP }),
  accalmie: S({ mix: 0.45, farK: 0.78, nearK: 0.7, sunK: 0.7, hemiK: 0.93, dusk: 0, rain: 0, cover: 0.62, domeH: 0.38, domeT: 0.32, wind: 0.2, dark: 0.15, cr: 0.62, cg: 0.67, cb: 0.74, ...WP }),   // pluie arrêtée, ciel gris avec des éclaircies, vent faible
  coup: S({ mix: 0.6, farK: 0.6, nearK: 0.55, sunK: 0.45, hemiK: 0.88, dusk: 0.3, rain: 0.06, cover: 0.9, domeH: 0.55, domeT: 0.55, wind: 0.85, dark: 0.55, cr: 0.5, cg: 0.55, cb: 0.63, ...WP }),   // le vent se lève avant la reprise
  pluieforte: S({ mix: 0.75, farK: 0.42, nearK: 0.36, sunK: 0.28, hemiK: 0.8, dusk: 0.55, rain: 1, cover: 1, domeH: 0.78, domeT: 0.85, wind: 0.8, dark: 0.8, grip: GRIP_ORAGE, cr: 0.4, cg: 0.44, cb: 0.52, ...WP }) });
for (const k in ETATS) ETATS[k].foule = FOULE_PAR_METEO[k] === undefined ? 1 : FOULE_PAR_METEO[k];
export const CHOIX = [
  { id: 'degage', nom: 'Dégagé', sub: 'Ciel clair, comme d’habitude.' },
  { id: 'nuageux', nom: 'Nuageux', sub: 'Des nuages qui avancent avec le vent.' },
  { id: 'harmattan', nom: 'Harmattan', sub: 'Vent sec, voile de poussière, soleil pâle.' },
  { id: 'brouillard', nom: 'Brouillard', sub: 'Brume épaisse, on voit à peine au loin.' },
  { id: 'pluie', nom: 'Pluie', sub: 'Il pleut, la route glisse un peu.' },
  { id: 'orage', nom: 'Orage', sub: 'Pluie forte, vent, ciel noir et éclairs.' },
  { id: 'poussiere', nom: 'Vent de poussière', sub: 'Un vent chargé de poussière rouge.' },
  { id: 'saison', nom: 'Selon la saison', sub: () => 'Comme ce mois-ci à Bamako : ' + saisonNom(new Date().getUTCMonth()) + '.' }];
const IDS = new Set(CHOIX.map(c => c.id));
const ALIAS = { clair: 'degage', 'dégagé': 'degage', soleil: 'degage', nuage: 'nuageux', nuages: 'nuageux', brume: 'brouillard', pluvieux: 'pluie', poussière: 'poussiere', sable: 'poussiere', season: 'saison', auto: 'saison' };

// ---- saisons de Bamako (mois 0 = janvier) : sèche fraîche avec harmattan (nov.-fév.), chaude (mars-mai), hivernage = saison des pluies (juin-sept.)
function saisonNom(m) { return m >= 5 && m <= 8 ? 'hivernage (saison des pluies)' : m >= 2 && m <= 4 ? 'saison chaude' : m >= 9 && m <= 10 ? 'fin de l’hivernage' : 'saison sèche (harmattan)'; }
function pool(m, h) {
  const P = [];
  if (m === 11 || m <= 1) { P.push(['degage', 3], ['harmattan', 4], ['nuageux', 1]); if (h < 9.5) P.push(['brouillard', 1.5]); }
  else if (m <= 4) { P.push(['degage', 2], ['nuageux', 2], [m === 2 ? 'harmattan' : 'poussiere', 2]); if (m === 4) P.push(['orage', 1.2], ['pluie', 0.6]); }
  else if (m <= 8) { P.push(['nuageux', 2], ['pluie', m === 6 || m === 7 ? 3.5 : 3], ['orage', m === 6 || m === 7 ? 2.6 : 2], ['degage', 1]); }
  else { P.push(['degage', 3], ['nuageux', 1.5]); if (m === 9) P.push(['pluie', 1.2], ['orage', 0.6]); else P.push(['harmattan', 1.5]); }
  return P;
}

// ---- shaders (couleurs brutes, comme la brume : pas de tonemapping ici, la brume est mélangée de la même façon)
const RAIN_VS = `attribute vec4 aS; uniform vec3 uCam, uBox, uRel; uniform vec2 uOff; uniform float uT, uLen, uA, uOn; varying float vA;
void main() { vec3 rel = mod(aS.xyz*uBox + vec3(uOff.x, -11.0*uT, uOff.y) - uCam, uBox) - uBox*0.5; float d = length(rel);
  vec3 wp = uCam + rel - normalize(uRel)*uLen*aS.w; vA = uA*smoothstep(1.8, 5.0, d)*(1.0 - smoothstep(uBox.x*0.3, uBox.x*0.5, d));
  gl_Position = uOn > 0.5 ? projectionMatrix*viewMatrix*vec4(wp, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`;
const RAIN_FS = `uniform vec3 uCol; varying float vA; void main() { gl_FragColor = vec4(uCol, vA); }`;
const SPL_VS = `attribute vec4 aS; uniform vec3 uCam; uniform vec2 uBox; uniform float uT, uG, uA, uSc, uOn; varying float vA;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
void main() { float ph = uT*2.2 + aS.w*9.0, id = floor(ph), p = fract(ph); vec2 r = vec2(h(aS.xy + id*0.137), h(aS.yx + id*0.291 + 3.7));
  vec2 rel = mod(r*uBox - uCam.xz, uBox) - uBox*0.5; vec4 mv = viewMatrix*vec4(uCam.x + rel.x, uG + 0.03, uCam.z + rel.y, 1.0); float d = length(rel);
  vA = uA*(1.0 - p)*(1.0 - smoothstep(uBox.x*0.25, uBox.x*0.5, d))*smoothstep(1.0, 3.0, d);
  gl_PointSize = clamp(uSc*(0.25 + 0.55*p)*0.3/(-mv.z), 1.0, 36.0); gl_Position = uOn > 0.5 ? projectionMatrix*mv : vec4(2.0, 2.0, 2.0, 1.0); }`;
const SPL_FS = `uniform vec3 uCol; varying float vA; void main() { vec2 c = gl_PointCoord - 0.5; float d = length(vec2(c.x, c.y*2.6))*2.0; gl_FragColor = vec4(uCol, smoothstep(0.3, 0.0, abs(d - 0.8))*vA); }`;
const DUST_VS = `attribute vec4 aS; uniform vec3 uCam, uBox; uniform vec2 uOff; uniform float uT, uA, uSc, uSize, uOn; varying float vA;
void main() { vec3 rel = mod(aS.xyz*uBox + vec3(uOff.x, 0.15*uT, uOff.y) - uCam, uBox) - uBox*0.5; vec4 mv = viewMatrix*vec4(uCam + rel, 1.0); float d = length(rel);
  vA = uA*(0.4 + 0.6*aS.w)*smoothstep(4.0, 12.0, d)*(1.0 - smoothstep(uBox.x*0.3, uBox.x*0.5, d));
  gl_PointSize = clamp(uSc*uSize*(0.6 + 0.8*aS.w)/(-mv.z), 1.0, 60.0); gl_Position = uOn > 0.5 ? projectionMatrix*mv : vec4(2.0, 2.0, 2.0, 1.0); }`;
const SOFT_FS = `uniform vec3 uCol; varying float vA; void main() { float d = length(gl_PointCoord - 0.5)*2.0; gl_FragColor = vec4(uCol, smoothstep(1.0, 0.15, d)*vA); }`;
const KICK_VS = `attribute float aA, aZ; uniform float uSc, uOn; varying float vA;
void main() { vec4 mv = viewMatrix*vec4(position, 1.0); vA = aA; gl_PointSize = clamp(uSc*aZ/(-mv.z), 1.0, 90.0); gl_Position = uOn > 0.5 ? projectionMatrix*mv : vec4(2.0, 2.0, 2.0, 1.0); }`;
const DEB_VS = `attribute vec4 aS; uniform vec3 uCam; uniform vec2 uBox, uWin; uniform float uT, uG, uA, uSc, uOn, uLum; varying vec4 vC; varying float vR;
void main() { vec2 rel = mod(aS.xy*uBox + uWin*(0.6 + 0.8*aS.z) - uCam.xz, uBox) - uBox*0.5; float h = 0.5 + aS.w*5.0 + sin(uT*(1.3 + aS.z*2.0) + aS.x*40.0)*0.6;
  vec4 mv = viewMatrix*vec4(uCam.x + rel.x, uG + h, uCam.z + rel.y, 1.0); float d = length(rel), k = floor(aS.z*4.0);
  vec3 col = k < 1.0 ? vec3(0.25, 0.38, 0.1) : k < 2.0 ? vec3(0.42, 0.27, 0.1) : k < 3.0 ? vec3(0.92, 0.9, 0.82) : vec3(0.95, 0.6, 0.68);
  vC = vec4(col*uLum, uA*smoothstep(3.0, 8.0, d)*(1.0 - smoothstep(uBox.x*0.3, uBox.x*0.5, d))); vR = uT*(2.0 + aS.x*5.0) + aS.y*6.28;
  gl_PointSize = clamp(uSc*(0.24 + 0.2*aS.x)/(-mv.z), 2.0, 40.0); gl_Position = uOn > 0.5 ? projectionMatrix*mv : vec4(2.0, 2.0, 2.0, 1.0); }`;
const DEB_FS = `varying vec4 vC; varying float vR; void main() { vec2 c = gl_PointCoord - 0.5; float s = sin(vR), co = cos(vR); c = vec2(co*c.x - s*c.y, s*c.x + co*c.y); float a = step(abs(c.x), 0.4)*step(abs(c.y), 0.2); gl_FragColor = vec4(vC.rgb, a*vC.a); }`;
const BOLT_VS = `void main() { gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.0); }`;
const BOLT_FS = `uniform float uA; void main() { gl_FragColor = vec4(0.82, 0.88, 1.0, uA); }`;
// sol mouillé : injecté dans le matériau de la ville au premier orage/pluie (js/world.js n'est pas modifié) ; uWet = 0 -> aucun effet. Goudron = surface plate, peu colorée et sombre : plus sombre + reflet du ciel en rasant, par plaques (flaques)
const WETFX = `{ float wl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), wc = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float rd = smoothstep(0.82, 0.96, abs(normalize(vFN).y))*(1.0 - smoothstep(0.03, 0.1, wc))*(1.0 - smoothstep(0.1, 0.32, wl));
  float pn = 0.65*vnw(vWPos.xz*0.21) + 0.35*vnw(vWPos.xz*0.63), th = mix(0.8, 0.5, smoothstep(0.12, 0.9, uWet)), pm = smoothstep(th, th + 0.1, pn)*smoothstep(0.1, 0.3, uWet)*rd, ww = smoothstep(0.0, 0.4, uWet)*rd;
  diffuseColor.rgb *= 1.0 - 0.36*ww - 0.2*pm; float fr = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0); totalEmissiveRadiance += uSky*((0.03 + 0.3*fr)*ww + (0.1 + 0.6*fr)*pm); }`;
const DOME_VS = `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0); }`;
const DOME_FS = `varying vec3 vD; uniform vec3 uCol; uniform float uH, uT, uF;
void main() { float e = clamp(normalize(vD).y, 0.0, 1.0); float a = vD.y < 0.0 ? uH : mix(uH, uT, smoothstep(0.0, 0.5, e)); gl_FragColor = vec4(mix(uCol, vec3(0.92, 0.95, 1.0), uF), clamp(a + uF*0.4, 0.0, 1.0)); }`;
const CLOUD_VS = `attribute vec4 aP; attribute vec3 aZ; uniform vec3 uCam; uniform vec2 uWind; uniform float uL, uT, uCover, uAlpha, uK, uLow; varying vec2 vUv; varying float vA, vH;
void main() { vec2 q = mod(aP.xz*uL + uWind - uCam.xz, vec2(uL)) - uL*0.5; vec3 c = vec3(uCam.x + q.x, mix(330.0 + aP.y*480.0, 150.0 + aP.y*250.0, uLow), uCam.z + q.y); float dist = length(q);
  vec3 f = normalize(vec3(q.x, 0.0, q.y) + vec3(1e-3, 0.0, 0.0)); vec3 rt = vec3(-f.z, 0.0, f.x); vec2 sz = aZ.xy*uK;
  vec3 wp = c + rt*(position.x*sz.x) + vec3(0.0, position.y*sz.y, 0.0);
  float pres = smoothstep(aZ.z - 0.12, aZ.z, uCover); vA = uAlpha*pres*(1.0 - smoothstep(uL*0.36, uL*0.5, dist))*smoothstep(200.0, 700.0, dist); vH = smoothstep(uL*0.08, uL*0.5, dist);
  vec2 cell = vec2(mod(aP.w, 2.0), floor(aP.w/2.0)); vUv = (cell + uv)*0.5;
  gl_Position = vA > 0.004 ? projectionMatrix*viewMatrix*vec4(wp, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`;
const CLOUD_FS = `uniform sampler2D uTex; uniform vec3 uLit, uShade, uHaze; varying vec2 vUv; varying float vA, vH;
void main() { vec4 t = texture2D(uTex, vUv); vec3 c = mix(uShade, uLit, t.r); c = mix(c, uHaze, vH*0.4); gl_FragColor = vec4(c, t.a*vA); }`;

/** atlas 2×2 de nuages « dessin animé » : r = lumière (1 dessus, 0,6 ombre), a = forme ; base plate, bosses arrondies, un croissant d'ombre dessous */
function cloudAtlas() {
  const W = 256, H = 128, cv = document.createElement('canvas'); cv.width = W*2; cv.height = H*2; const g = cv.getContext('2d');
  let s = 20240; const rnd = () => (s = (s*16807) % 2147483647)/2147483647;
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2)*W, oy = Math.floor(k/2)*H, yb = H*0.8, n = 6 + k % 3, puffs = [];
    for (let i = 0; i < n; i++) { const t = (i + 0.5)/n, r = W*(0.075 + 0.1*Math.pow(Math.sin(Math.PI*t), 0.8) + rnd()*0.03); puffs.push([ox + W*(0.1 + 0.8*t) + (rnd() - 0.5)*W*0.03, oy + yb - r*(0.55 + rnd()*0.45), r]); }
    puffs.push([ox + W*(0.38 + rnd()*0.24), oy + yb - W*0.17, W*0.15]);
    g.save(); g.beginPath(); g.rect(ox, oy, W, yb); g.clip();
    g.fillStyle = 'rgb(153,153,153)'; for (const p of puffs) { g.beginPath(); g.arc(p[0], p[1], p[2], 0, 6.2832); g.fill(); }
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgb(255,255,255)'; for (const p of puffs) { g.beginPath(); g.arc(p[0] - p[2]*0.12, p[1] - p[2]*0.27, p[2]*0.84, 0, 6.2832); g.fill(); }
    g.restore();
  }
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.NoColorSpace; tx.anisotropy = 1; return tx;
}

let cssDone = false;
function injectCss() {
  if (cssDone) return; cssDone = true; const st = document.createElement('style');
  st.textContent = '.mMeteo{grid-column:1/-1;display:flex;flex-direction:column;gap:6px;margin-top:6px}.mMeteo .mmT{font:800 15px Rubik,Lato,sans-serif;color:#F9D58B;letter-spacing:.08em;text-transform:uppercase}.mMeteo .mmR{display:flex;flex-wrap:wrap;gap:6px}'
    + '.mMeteo button{border:3px solid #2B2030;border-radius:999px;background:#F8F3EA;color:#55415D;font:800 14px Rubik,Lato,sans-serif;padding:6px 12px;min-height:36px;box-shadow:0 3px 0 #2B2030;touch-action:manipulation;cursor:pointer}.mMeteo button.on{background:#F9D58B}.mMeteo .mmS{font:600 12px Rubik,Lato,sans-serif;color:#F8F3EA;opacity:.85}'
    + '@media (max-height:520px){.mMeteo{gap:4px;margin-top:2px}.mMeteo button{min-height:30px;padding:3px 10px;font-size:12px}.mMeteo .mmS{display:none}}';
  document.head.appendChild(st);
}

export class Meteo {
  /** ctx : { scene, camera, renderer, atmo, prof, getWorld(), getSound(), getPlayer(), live() } */
  constructor(ctx) {
    this.x = ctx; this.atmo = ctx.atmo; this.scene = ctx.scene; this.cam = ctx.camera; this.baseFar = ctx.atmo.fog.far; this._farTouched = false;
    const pr = ctx.prof.pixelRatio || 1, tier = pr <= 1 ? 0 : pr <= 1.25 ? 1 : 2;   // 0 = Économe, 1 = Moyenne, 2 = Élevée
    this.NR = [700, 1500, 2600][tier]; this.NS = [70, 130, 220][tier]; this.ND = [260, 520, 900][tier]; this.NC = [26, 40, 60][tier]; this.NK = [28, 44, 64][tier]; this.NB = [50, 110, 180][tier];
    this.cur = Object.assign({}, DEF); this.tgt = Object.assign({}, DEF); this.vis = 0; this.t = 0; this.gt = Math.random()*100; this.flash = 0; this.flashAmp = 1; this._fl2 = 0; this._nextFlash = 4; this._thunderIn = -1; this._thunderVol = 1; this.wet = 0; this.wetU = { value: 0 }; this._wetPatched = false; this._fwd = new THREE.Vector3();
    this._seasonT = 0; this._cyc = false; this._phName = ''; this._phT = 0; this._seq = []; this._si = 0; this._spd = 1; try { if (/[?&]cycle=rapide/.test(location.search)) this._spd = CYCLE_RAPIDE; } catch (e) {} this._expl = false; this.wind = new THREE.Vector2(); this.windMs = 0; this.off = new THREE.Vector2(); this.offC = new THREE.Vector2(); this._o2 = new THREE.Vector2(); this.wang = Math.atan2(DEF.wz, DEF.wx); this._drift = 0; this._dAng = 0; this._treeWind = false;
    this._tint = new THREE.Color(); this._c2 = new THREE.Color(); this._c3 = new THREE.Color(); this._white = new THREE.Color(1, 1, 1);
    this._pp = new THREE.Vector3(); this._cv = new THREE.Vector3(); this._rel = new THREE.Vector3(); this._gy = 0; this._gT = 0; this._sc = 800;
    this._build();
    let ch = 'degage'; try { const u = new URLSearchParams(location.search).get('meteo'), s = localStorage.getItem('bd_meteo'); const norm = v => { v = (v || '').toLowerCase(); v = ALIAS[v] || v; return IDS.has(v) ? v : null; }; ch = norm(u) || norm(s) || 'degage'; this._urlForced = !!norm(u); } catch (e) {}
    this.choice = ch; this._retarget(true); Object.assign(this.cur, this.tgt);
    this._timer = setInterval(() => this._audioTick(), 200);
    if (/[?&]debug/.test(location.search)) window.__meteo = this;
  }
  /** choix du joueur (menu, étape « moment ») ; mémorisé dans localStorage `bd_meteo` */
  setChoice(id, save = true) { if (!IDS.has(id)) return; this.choice = id; this._retarget(true); if (save && !this._urlForced) try { localStorage.setItem('bd_meteo', id); } catch (e) {} }
  get id() { return this.curId; }
  /** pastilles « Météo » ajoutées à la fin de la liste de l'étape « moment » */
  buildMenu(box) {
    injectCss(); const w = document.createElement('div'); w.className = 'mMeteo'; const t = document.createElement('div'); t.className = 'mmT'; t.textContent = 'Météo'; const r = document.createElement('div'); r.className = 'mmR'; const s = document.createElement('div'); s.className = 'mmS';
    const show = () => { const c = CHOIX.find(x => x.id === this.choice); s.textContent = typeof c.sub === 'function' ? c.sub() : c.sub; r.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.id === this.choice)); };
    for (const c of CHOIX) { const b = document.createElement('button'); b.type = 'button'; b.dataset.id = c.id; b.textContent = c.nom; b.onclick = () => { this.setChoice(c.id); show(); }; r.appendChild(b); }
    w.append(t, r, s); box.appendChild(w); show();
  }
  _retarget(now) {
    let id = this.choice;
    if (id === 'saison') { const P = pool(new Date().getUTCMonth(), this.atmo.hours || 12); let tot = 0; for (const p of P) tot += p[1]; let r = Math.random()*tot; id = P[0][0]; for (const p of P) { r -= p[1]; if (r <= 0) { id = p[0]; break; } } this._seasonT = 150 + Math.random()*120; }
    this.curId = id; Object.assign(this.tgt, ETATS[id]); this._cycleInit(id); this._drift = (Math.random() < 0.5 ? -1 : 1)*0.0006; this._dAng = 0;
  }
  /** cycle de la pluie : seulement pour « pluie » et « orage » (et « selon la saison » quand elle en tire un) */
  _cycleInit(id) {
    this._cyc = id === 'pluie' || id === 'orage'; if (!this._cyc) { this._phName = ''; return; }
    this._seq = id === 'orage' ? ['orage', 'pluie2', 'faiblit', 'accalmie', 'coup'] : ['pluie', 'faiblit', 'accalmie', 'coup']; this._si = 0; this._setPhase(this._seq[0], false);
    if (this.choice === 'saison') this._seasonT = 700 + Math.random()*400;   // en saison : on laisse jouer le cycle (12 à 19 min) avant de retirer un temps
  }
  _setPhase(name, forte) {
    this._phName = forte ? 'pluieforte' : name; const d = CYCLE_S[forte ? 'pluie' : name], st = name === 'pluie2' ? 'pluie' : this._phName; this._phT = d[0] + Math.random()*(d[1] - d[0]); Object.assign(this.tgt, ETATS[st]);
  }
  _nextPhase() {
    const prev = this._phName; let i = (this._si + 1) % this._seq.length; if (this._seq[i] === 'coup' && Math.random() > CYCLE_COUP) i = (i + 1) % this._seq.length;
    this._si = i; const name = this._seq[i]; this._setPhase(name, name === 'pluie' && (prev === 'accalmie' || prev === 'coup') && Math.random() < CYCLE_FORTE);
  }
  get phase() { return this._cyc ? this._phName : ''; }
  _build() {
    const sc = this.scene, tier = this.NR === 700 ? 0 : this.NR === 1500 ? 1 : 2, me = this, rnd = Math.random;
    const mkAttr = (n, k) => { const a = new Float32Array(n*k); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
    const gate = (mesh, mat) => { mesh.onBeforeRender = (r, s, cam) => { mat.uniforms.uOn.value = cam === me.cam ? 1 : 0; mat.uniformsNeedUpdate = true; }; mesh.frustumCulled = false; mesh.visible = false; sc.add(mesh); };
    const tr = (o) => new THREE.ShaderMaterial(Object.assign({ transparent: true, depthWrite: false, fog: false, toneMapped: false }, o));
    // voile du ciel (horizon / zénith) : même couleur que la brume au loin
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(3400, 24, 12), tr({ side: THREE.BackSide, vertexShader: DOME_VS, fragmentShader: DOME_FS, uniforms: { uCol: { value: new THREE.Color() }, uH: { value: 0 }, uT: { value: 0 }, uF: { value: 0 } } }));
    this.dome.renderOrder = -1; this.dome.frustumCulled = false; this.dome.visible = false; sc.add(this.dome);
    // nuages : panneaux face à la caméra (un seul appel)
    { const g = new THREE.InstancedBufferGeometry(), pl = new THREE.PlaneGeometry(1, 1); g.index = pl.index; g.setAttribute('position', pl.attributes.position); g.setAttribute('uv', pl.attributes.uv); g.instanceCount = this.NC;
      const aP = mkAttr(this.NC, 4), aZ = new Float32Array(this.NC*3); for (let i = 0; i < this.NC; i++) { aP[i*4 + 3] = Math.floor(rnd()*4); const w = 520 + rnd()*520; aZ[i*3] = w; aZ[i*3 + 1] = w*(0.36 + rnd()*0.1); aZ[i*3 + 2] = (i + 0.5)/this.NC; }
      g.setAttribute('aP', new THREE.InstancedBufferAttribute(aP, 4)); g.setAttribute('aZ', new THREE.InstancedBufferAttribute(aZ, 3));
      this.cloudMat = tr({ vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, uniforms: { uTex: { value: cloudAtlas() }, uCam: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2() }, uL: { value: 6000 }, uT: { value: 0 }, uCover: { value: 0 }, uAlpha: { value: 0.95 }, uK: { value: 1 }, uLow: { value: 0 }, uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() } } });
      this.clouds = new THREE.Mesh(g, this.cloudMat); this.clouds.renderOrder = -0.9; this.clouds.frustumCulled = false; this.clouds.visible = false; sc.add(this.clouds); }
    // pluie : segments de droite (tête + queue), tout se calcule dans le shader
    { const n = this.NR, g = new THREE.BufferGeometry(), a = new Float32Array(n*8); for (let i = 0; i < n; i++) { const x = rnd(), y = rnd(), z = rnd(), j = i*8; a[j] = x; a[j + 1] = y; a[j + 2] = z; a[j + 3] = 0; a[j + 4] = x; a[j + 5] = y; a[j + 6] = z; a[j + 7] = 1; }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n*6), 3)); g.setAttribute('aS', new THREE.BufferAttribute(a, 4));
      this.rainMat = tr({ vertexShader: RAIN_VS, fragmentShader: RAIN_FS, uniforms: { uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(26, 18, 26) }, uOff: { value: new THREE.Vector2() }, uRel: { value: new THREE.Vector3(0, -10, 0) }, uT: { value: 0 }, uLen: { value: 1 }, uA: { value: 0.5 }, uOn: { value: 1 }, uCol: { value: new THREE.Color(0.7, 0.78, 0.88) } } });
      this.rain = new THREE.LineSegments(g, this.rainMat); this.rain.renderOrder = 5; gate(this.rain, this.rainMat); }
    // éclaboussures au sol (anneaux qui s'étalent)
    { const n = this.NS, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n*3), 3)); g.setAttribute('aS', new THREE.BufferAttribute(mkAttr(n, 4), 4));
      this.splMat = tr({ vertexShader: SPL_VS, fragmentShader: SPL_FS, uniforms: { uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector2(30, 30) }, uT: { value: 0 }, uG: { value: 0 }, uA: { value: 0.5 }, uSc: { value: 800 }, uOn: { value: 1 }, uCol: { value: new THREE.Color(0.8, 0.86, 0.92) } } });
      this.splash = new THREE.Points(g, this.splMat); this.splash.renderOrder = 5; gate(this.splash, this.splMat); }
    // poussière en suspension qui flotte avec le vent
    { const n = this.ND, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n*3), 3)); g.setAttribute('aS', new THREE.BufferAttribute(mkAttr(n, 4), 4));
      this.dustMat = tr({ vertexShader: DUST_VS, fragmentShader: SOFT_FS, uniforms: { uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(60, 26, 60) }, uOff: { value: new THREE.Vector2() }, uT: { value: 0 }, uA: { value: 0.3 }, uSc: { value: 800 }, uSize: { value: 0.3 }, uOn: { value: 1 }, uCol: { value: new THREE.Color(0.8, 0.65, 0.45) } } });
      this.dust = new THREE.Points(g, this.dustMat); this.dust.renderOrder = 5; gate(this.dust, this.dustMat); }
    // poussière soulevée derrière le véhicule du joueur (temps sec seulement)
    { const n = this.NK, g = new THREE.BufferGeometry(); this._kp = new Float32Array(n*3); this._ka = new Float32Array(n); this._kz = new Float32Array(n); this._kv = new Float32Array(n*3); this._kl = new Float32Array(n).fill(-1); this._ki = 0; this._kAcc = 0;
      g.setAttribute('position', new THREE.BufferAttribute(this._kp, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aA', new THREE.BufferAttribute(this._ka, 1).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aZ', new THREE.BufferAttribute(this._kz, 1).setUsage(THREE.DynamicDrawUsage));
      this.kickMat = tr({ vertexShader: KICK_VS, fragmentShader: SOFT_FS, uniforms: { uSc: { value: 800 }, uOn: { value: 1 }, uCol: { value: new THREE.Color(0.8, 0.65, 0.45) } } });
      this.kick = new THREE.Points(g, this.kickMat); this.kick.renderOrder = 5; gate(this.kick, this.kickMat); }
    // débris emportés par le vent : feuilles, papiers, sacs plastiques (petits carrés qui tournent)
    { const n = this.NB, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n*3), 3)); g.setAttribute('aS', new THREE.BufferAttribute(mkAttr(n, 4), 4));
      this.debMat = tr({ vertexShader: DEB_VS, fragmentShader: DEB_FS, uniforms: { uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector2(48, 48) }, uWin: { value: new THREE.Vector2() }, uT: { value: 0 }, uG: { value: 0 }, uA: { value: 1 }, uSc: { value: 800 }, uOn: { value: 1 }, uLum: { value: 1 } } });
      this.debris = new THREE.Points(g, this.debMat); this.debris.renderOrder = 5; gate(this.debris, this.debMat); }
    // éclair : ruban lumineux (tronc de 14 segments + une branche), reconstruit à chaque coup de foudre
    { const Q = 32, g = new THREE.BufferGeometry(), idx = []; for (let i = 0; i < Q; i++) { const b = i*4; idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
      this._bp = new Float32Array(Q*12); g.setAttribute('position', new THREE.BufferAttribute(this._bp, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx);
      this.boltMat = tr({ vertexShader: BOLT_VS, fragmentShader: BOLT_FS, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uA: { value: 0 } } });
      this.bolt = new THREE.Mesh(g, this.boltMat); this.bolt.renderOrder = 4; this.bolt.frustumCulled = false; this.bolt.visible = false; sc.add(this.bolt); }
    this._parts = [this.dome, this.clouds, this.rain, this.splash, this.dust, this.kick, this.debris, this.bolt];
  }
  /** coup de foudre à dk km : ruban vertical devant la caméra (la distance affichée est raccourcie pour rester visible) */
  _boltGeo(dk) {
    const cam = this.cam, p = this._bp, rnd = Math.random; cam.getWorldDirection(this._fwd); const az = Math.atan2(this._fwd.x, this._fwd.z) + (rnd() - 0.5)*1.9, D = clamp(dk*500 + 450, 550, 2100);
    const cx = cam.position.x + Math.sin(az)*D, cz = cam.position.z + Math.cos(az)*D, top = cam.position.y + 650 + rnd()*300, bot = this._gy || cam.position.y - 3, rx = Math.cos(az), rz = -Math.sin(az), hw = D*0.0036;
    const pts = []; let o = 0; for (let i = 0; i <= 14; i++) { o = clamp(o + (rnd() - 0.5)*D*0.06, -D*0.12, D*0.12); pts.push([cx + rx*o, top + (bot - top)*i/14, cz + rz*o]); }
    let q = 0; const quad = (A, B, w) => { const j = q++*12; p[j] = A[0] - rx*w; p[j + 1] = A[1]; p[j + 2] = A[2] - rz*w; p[j + 3] = A[0] + rx*w; p[j + 4] = A[1]; p[j + 5] = A[2] + rz*w; p[j + 6] = B[0] - rx*w; p[j + 7] = B[1]; p[j + 8] = B[2] - rz*w; p[j + 9] = B[0] + rx*w; p[j + 10] = B[1]; p[j + 11] = B[2] + rz*w; };
    for (let i = 0; i < 14; i++) quad(pts[i], pts[i + 1], hw*(1.2 - 0.5*i/14));
    { const i0 = 3 + Math.floor(rnd()*6), sg = rnd() < 0.5 ? -1 : 1; let a = pts[i0], x = a[0], y = a[1], z = a[2]; for (let i = 0; i < 6; i++) { const nx = x + rx*sg*D*0.03*(0.5 + rnd()), ny = y - (top - bot)/14*0.9, nz = z + rz*sg*D*0.03*(0.5 + rnd()); quad([x, y, z], [nx, ny, nz], hw*0.5*(1 - i/8)); x = nx; y = ny; z = nz; } }
    for (; q < 32; ) quad(pts[14], pts[14], 0);
    this.bolt.geometry.attributes.position.needsUpdate = true;
  }
  /** orage : éclair + flash de lumière tout de suite, tonnerre en retard (343 m/s) selon la distance, plus faible quand c'est loin */
  _strike() {
    const dk = 0.4 + Math.pow(Math.random(), 1.6)*4.6; this.flashAmp = clamp(1.15/(0.45 + dk*0.55), 0.22, 1); this.flash = this.flashAmp; this._fl2 = 0.1 + Math.random()*0.08; this._nextFlash = 3 + Math.random()*8 + (this.cur.storm < 0.9 ? 4 : 0);
    this._thunderIn = dk*1000/343; this._thunderVol = clamp(1.1/(0.5 + dk*0.9), 0.12, 1); this._boltGeo(dk); this._bolt = true;
  }
  /** sol mouillé : on ajoute (une seule fois) le calcul « mouillé » au matériau de la ville ; tant que uWet = 0 le rendu est celui d'origine */
  _patchWet(world) {
    const m = world && world.mat; if (!m || this._wetPatched || !m.onBeforeCompile) return; this._wetPatched = true; const prev = m.onBeforeCompile, U = this.wetU;
    m.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); sh.uniforms.uWet = U; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWet;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + WETFX); };
    m.needsUpdate = true;
  }
  /** brume matinale : dense tôt le matin, elle se lève vers 11 h (il en reste toujours un peu) */
  _fogTarget() { const h = this.atmo.hours, s = 1 - 0.55*smooth(7.5, 11, h), E = ETATS.brouillard; for (const k of FOGK) this.tgt[k] = DEF[k] + (E[k] - DEF[k])*s; }
  /** foule dehors : donne le coefficient aux piétons et aux vendeuses (undefined = comportement d'origine) */
  _crowd(k) { const T = this.x.getTraffic && this.x.getTraffic(), H = this.x.getHawkers && this.x.getHawkers(); if (T) T.crowdK = k; if (H) H.crowdK = k; }
  _hide() { for (const o of this._parts) if (o.visible) o.visible = false; }
  /** à appeler après atmo.update : applique la météo par-dessus les valeurs du cycle jour/nuit (recalculées à neuf à chaque image, donc rien à « défaire » sauf fog.far et l'adhérence) */
  apply(dt) {
    const a = this.atmo, c = this.cur, t = this.tgt, cam = this.cam, world = this.x.getWorld && this.x.getWorld();
    if (a.explore) { this._hide(); this._expl = true; this.vis = 0; return; }   // vue exploration / AR : aucun effet (le jeu règle lui-même la brume et le ciel)
    dt = clamp(dt, 0, 0.1);
    if (this.choice === 'saison' && dt > 0) { this._seasonT -= dt; if (this._seasonT <= 0) this._retarget(false); }
    if (this.curId === 'brouillard') this._fogTarget();
    const sdt = dt*this._spd;   // temps du cycle (x12 avec ?cycle=rapide)
    if (this._cyc && sdt > 0) { this._phT -= sdt; if (this._phT <= 0) this._nextPhase(); }
    for (const key of KEYS) { c[key] += (t[key] - c[key])*(dt > 0 ? 1 - Math.exp(-sdt*(RATE[key] || 0.25)) : 1); if (Math.abs(t[key] - c[key]) < 0.0015) c[key] = t[key]; }
    this.vis += ((this._expl ? 0 : 1) - this.vis)*(dt > 0 ? Math.min(1, dt*1.2) : 1); if (this._expl) { this._expl = false; this.vis = 0; }
    // humidité du sol = MÉMOIRE : monte sous la pluie (~50 s), descend très lentement quand elle s'arrête (SECHAGE_*_S) ; les flaques ne disparaissent que quand elle est presque à 0
    { const sec = this.curId === 'degage' || this.curId === 'harmattan' || this.curId === 'poussiere', dry = 1/(sec ? SECHAGE_SEC_S : SECHAGE_GRIS_S);
      if (dt > 0) this.wet = clamp(this.wet + sdt*(0.03*c.rain - (c.rain < 0.08 ? dry : 0)), 0, 1); else this.wet = Math.max(this.wet, clamp(c.rain*1.2, 0, 1));
      if (this.wet > 0.001 && !this._wetPatched) this._patchWet(world); if (this.wet < 0.0005) this.wet = 0; this.wetU.value = this.wet < 0.001 ? 0 : this.wet; }
    let neutre = true; for (const key of NEUTRE) if (c[key] !== DEF[key]) { neutre = false; break; }
    const gw = this.wet > 0.001 ? 1 - (1 - GRIP_PLUIE)*0.7*this.wet : 1;   // adhérence : un peu moins sur sol mouillé, même sans pluie
    if (neutre) { this._hide(); if (this._farTouched) { a.fog.far = this.baseFar; this._farTouched = false; } if (world && (world.gripK !== undefined || gw !== 1) && world.gripK !== gw) world.gripK = gw; this._crowd(undefined); if (this._treeWind) { setTreeWind(DEF.wx, DEF.wz, 1); this._treeWind = false; } this.flash = 0; return; }
    this._crowd(c.foule);
    if (dt > 0) { this.t = (this.t + dt) % 1000; this.gt += dt; }
    // ---- vent
    // la direction ne fait que TOURNER lentement (dans le plus court sens, ~5°/s au plus) quand l'état change, plus une dérive de ~2°/min dans un seul sens ; la force varie (rafales) mais reste positive : jamais d'aller-retour
    { if (dt > 0 && Math.abs(this._dAng) < 0.35) this._dAng += this._drift*dt; const ta = t.wa + this._dAng, d = ((ta - this.wang + Math.PI*3) % (Math.PI*2)) - Math.PI; this.wang = dt > 0 ? this.wang + clamp(d, -0.09*dt, 0.09*dt) : ta; this.wang = ((this.wang + Math.PI) % (Math.PI*2) + Math.PI*2) % (Math.PI*2) - Math.PI; }
    const gust = 0.78 + 0.22*Math.sin(this.gt*0.7) + 0.12*Math.sin(this.gt*1.9 + 1.0); this.windMs = c.wind*14*gust; this.wind.set(Math.cos(this.wang)*this.windMs, Math.sin(this.wang)*this.windMs);
    if (dt > 0) { this.off.addScaledVector(this.wind, dt); this.off.x %= 12000; this.off.y %= 12000; this.offC.addScaledVector(this.wind, dt*1.6); this.offC.x = (this.offC.x % 6000 + 6000) % 6000; this.offC.y = (this.offC.y % 6000 + 6000) % 6000; }   // déplacement cumulé : les nuages et particules avancent toujours dans le sens du vent (modulo invisible)
    setTreeWind(Math.cos(this.wang), Math.sin(this.wang), 0.55 + 0.55*this.windMs/10); this._treeWind = true;
    // ---- vitesse de la caméra (les gouttes filent en sens inverse du déplacement)
    if (dt > 0) { this._rel.copy(cam.position).sub(this._pp).divideScalar(dt); if (this._rel.lengthSq() > 6400) this._rel.setLength(80); this._cv.lerp(this._rel, 0.25); } this._pp.copy(cam.position);
    // ---- teinte et luminosité d'origine du cycle jour/nuit
    const fc = a.fog.color, L = clamp((0.299*fc.r + 0.587*fc.g + 0.114*fc.b)/0.76, 0.04, 1.15), tint = this._tint.setRGB(c.cr*L, c.cg*L, c.cb*L);
    // ---- éclairs (orage)
    if (c.storm > 0.35 && dt > 0) { this._nextFlash -= dt; if (this._nextFlash <= 0) this._strike(); }
    if (dt > 0) { if (this._fl2 > 0) { this._fl2 -= dt; if (this._fl2 <= 0) this.flash = 0.7*this.flashAmp; } this.flash = this.flash > 0.01 ? this.flash*Math.exp(-dt*7) : 0; if (this._thunderIn > 0) { this._thunderIn -= dt; if (this._thunderIn <= 0) this._thunder(this._thunderVol); } }
    { const b = this.bolt, on = this.flash > 0.05 && this.vis > 0.5 && !!this._bolt; b.visible = on; if (on) this.boltMat.uniforms.uA.value = clamp(this.flash/this.flashAmp, 0, 1); else this._bolt = false; }
    // ---- brouillard, lumière, phares
    a.fog.color.lerp(tint, c.mix); if (this.flash) a.fog.color.lerp(this._white, this.flash*0.3);
    a.fog.near = Math.max(4, a.fog.near*c.nearK); a.fog.far = Math.max(a.fog.near + 25, this.baseFar*c.farK); this._farTouched = true;
    shared.uSky.value.lerp(tint, c.mix*0.5);
    a.sun.intensity *= c.sunK; shared.uSunCol.value.multiplyScalar(c.sunK); a.hemi.intensity = a.hemi.intensity*c.hemiK + this.flash*2.2;
    if (c.dusk > a.dusk) { a.dusk = c.dusk; shared.uDusk.value = c.dusk; }
    if (world) world.gripK = Math.min(c.grip, gw);
    // ---- ciel : voile + nuages
    const v = this.vis;
    { const d = this.dome, u = d.material.uniforms, on = (c.domeH > 0.01 || c.domeT > 0.01 || this.flash > 0.02) && v > 0.01; d.visible = on; if (on) { d.position.copy(cam.position); u.uCol.value.copy(tint); u.uH.value = c.domeH*v; u.uT.value = c.domeT*v; u.uF.value = this.flash*0.6; } }
    { const m = this.clouds, u = this.cloudMat.uniforms, on = c.cover > 0.01 && v > 0.01; m.visible = on;
      if (on) { u.uCam.value.copy(cam.position); u.uWind.value.copy(this.offC); u.uT.value = this.t; u.uCover.value = c.cover; u.uAlpha.value = 0.95*v; u.uK.value = 1 + 0.7*smooth(0.5, 1, c.cover); u.uLow.value = c.dark*0.6;
        const b = clamp(L, 0.1, 1.05), lit = u.uLit.value.copy(this._white).lerp(a.sun.color, 0.4).lerp(tint, c.mix*0.25).multiplyScalar(b*(1 - 0.58*c.dark) + this.flash*0.5); lit.r = Math.min(lit.r, 1.1); u.uShade.value.copy(lit).multiply(this._c2.setRGB(0.62, 0.68, 0.82)).multiplyScalar(1 - 0.3*c.dark); u.uHaze.value.copy(a.fog.color); } }
    // ---- pluie, éclaboussures
    const sc = (this.x.renderer ? this.x.renderer.getDrawingBufferSize(this._rel2 || (this._rel2 = new THREE.Vector2())).y : innerHeight)/(2*Math.tan(cam.fov*0.00872665));   // pixels par mètre à 1 m
    { const r = this.rain, u = this.rainMat.uniforms, n = Math.floor(this.NR*c.rain), on = n > 0 && v > 0.01; r.visible = on;
      if (on) { r.geometry.setDrawRange(0, n*2); u.uCam.value.copy(cam.position); u.uT.value = this.t; u.uOff.value.copy(this.off).multiplyScalar(0.55); u.uRel.value.set(this.wind.x*0.55 - this._cv.x, -11 - this._cv.y, this.wind.y*0.55 - this._cv.z);
        u.uLen.value = clamp(u.uRel.value.length()*0.085, 0.7, 2.6); u.uA.value = (0.5 + 0.3*c.rain)*v; u.uCol.value.copy(fc).multiplyScalar(0.35).add(this._c2.setRGB(0.62, 0.7, 0.8).multiplyScalar(clamp(L, 0.12, 1)*0.65)); } }
    { const s = this.splash, u = this.splMat.uniforms, n = Math.floor(this.NS*Math.max(c.rain, c.cover > 0.4 ? 0.12*this.wet : 0)), on = n > 0 && v > 0.01 && this._ground(world, cam, dt); s.visible = on;   // accalmie : quelques gouttes qui tombent encore des toits
      if (on) { s.geometry.setDrawRange(0, n); u.uCam.value.copy(cam.position); u.uT.value = this.t; u.uG.value = this._gy; u.uA.value = 0.55*v; u.uSc.value = sc; u.uCol.value.copy(this.rainMat.uniforms.uCol.value); } }
    // ---- poussière en suspension et soulevée
    { const m = this.dust, u = this.dustMat.uniforms, n = Math.floor(this.ND*c.dust), on = n > 0 && v > 0.01; m.visible = on;
      if (on) { m.geometry.setDrawRange(0, n); u.uCam.value.copy(cam.position); u.uT.value = this.t; u.uOff.value.copy(this.off).multiplyScalar(0.7); u.uSc.value = sc; u.uSize.value = 0.1 + 0.2*c.dust; u.uA.value = (0.16 + 0.26*c.dust)*v; u.uCol.value.copy(tint).multiplyScalar(0.9).addScalar(0.05); } }
    { const m = this.debris, u = this.debMat.uniforms, n = Math.floor(this.NB*smooth(0.45, 1, c.wind)*c.deb), on = n > 0 && v > 0.01 && this._ground(world, cam, dt); m.visible = on;
      if (on) { m.geometry.setDrawRange(0, n); u.uCam.value.copy(cam.position); u.uT.value = this.t; u.uG.value = this._gy; u.uWin.value.copy(this.off).multiplyScalar(0.9); u.uSc.value = sc; u.uA.value = v; u.uLum.value = clamp(L, 0.15, 1); } }
    this._kicks(dt, c, v, sc, tint);
    this.curDt = dt;
  }
  _ground(world, cam, dt) { if (!world) return false; this._gT -= dt; if (this._gT <= 0) { this._gT = 0.2; const g = world.ground(cam.position.x, cam.position.z, cam.position.y - 1.5); if (g !== null && g !== undefined) this._gy = g; else return this._gok = false; this._gok = true; } return this._gok !== false; }
  /** poussière derrière le joueur : surtout sur terre et par temps sec (harmattan, vent de poussière) ; 0 ligne si la météo n'a pas de poussière */
  _kicks(dt, c, v, sc, tint) {
    const m = this.kick, u = this.kickMat.uniforms, p = this.x.getPlayer && this.x.getPlayer(), N = this.NK; let live = false;
    if (dt > 0) {
      if (p && c.dust > 0.05 && Math.abs(p.speed) > 4) { this._kAcc += dt*Math.min(1, Math.abs(p.speed)/22)*c.dust*(p.onRoad ? 7 : 16); const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), back = (p.len || 4)*0.5;
        while (this._kAcc >= 1) { this._kAcc -= 1; const i = this._ki = (this._ki + 1) % N, j = i*3, sp = (Math.random() - 0.5)*2.2; this._kp[j] = p.x - cy*back + sy*sp; this._kp[j + 1] = p.y + 0.25; this._kp[j + 2] = p.z - sy*back - cy*sp; this._kv[j] = this.wind.x*0.15 - cy*0.8 + (Math.random() - 0.5)*0.8; this._kv[j + 1] = 0.5 + Math.random()*0.7; this._kv[j + 2] = this.wind.y*0.15 - sy*0.8 + (Math.random() - 0.5)*0.8; this._kl[i] = 0; this._kz[i] = 0.7; this._ka[i] = 0.3*c.dust; } }
      for (let i = 0; i < N; i++) { let l = this._kl[i]; if (l < 0) continue; l += dt; if (l > 1.8) { this._kl[i] = -1; this._ka[i] = 0; continue; } this._kl[i] = l; const j = i*3; this._kp[j] += this._kv[j]*dt; this._kp[j + 1] += this._kv[j + 1]*dt; this._kp[j + 2] += this._kv[j + 2]*dt; this._kv[j + 1] *= 1 - dt*0.6; this._kz[i] = 0.7 + l*1.5; this._ka[i] = 0.3*c.dust*(1 - l/1.8)*(l < 0.15 ? l/0.15 : 1); }
      const g = m.geometry.attributes; g.position.needsUpdate = g.aA.needsUpdate = g.aZ.needsUpdate = true;
    }
    for (let i = 0; i < N; i++) if (this._kl[i] >= 0) { live = true; break; }
    m.visible = live && v > 0.01; if (m.visible) { u.uSc.value = sc; u.uCol.value.copy(tint).multiplyScalar(0.9).addScalar(0.05); }
  }
  // ---------------- sons (WebAudio, bruit filtré : aucun fichier) ----------------
  _audioInit(snd) {
    const c = snd.ctx, out = c.createGain(); out.gain.value = 1; out.connect(snd.master); const loop = (buf, off) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, off); return s; };
    const bq = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const rainG = c.createGain(); rainG.gain.value = 0; rainG.connect(out); const hp = bq('highpass', 1000, 0.5), lp = bq('lowpass', 8000, 0.5); loop(snd.noiseBuf, 0.3).connect(hp); hp.connect(lp); lp.connect(rainG);
    const body = bq('bandpass', 2600, 0.6), bg = c.createGain(); bg.gain.value = 0.5; loop(snd.noiseBuf, 1.1).connect(body); body.connect(bg); bg.connect(rainG);
    const windG = c.createGain(); windG.gain.value = 0; windG.connect(out); const wb = bq('bandpass', 380, 0.7); loop(snd.brownBuf, 0.5).connect(wb); wb.connect(windG);
    const wh = bq('bandpass', 950, 3), wg = c.createGain(); wg.gain.value = 0.25; loop(snd.noiseBuf, 1.7).connect(wh); wh.connect(wg); wg.connect(windG);
    this.au = { snd, c, out, rainG, windG, wb, wh };
  }
  _audioTick() {
    const snd = this.x.getSound && this.x.getSound(); if (!snd || !snd.ctx) return; if (!this.au || this.au.snd !== snd) { try { this._audioInit(snd); } catch (e) { return; } }
    const A = this.au, c = this.cur, tm = A.c.currentTime, live = this.x.live() && snd.on && !this.atmo.explore, gust = 0.78 + 0.22*Math.sin(this.gt*0.7);
    A.rainG.gain.setTargetAtTime(live ? c.rain*0.1 + 0.012*this.wet*(1 - clamp(c.rain*3, 0, 1)) : 0, tm, 0.8); A.windG.gain.setTargetAtTime(live ? Math.max(clamp((c.wind - 0.25)/0.75, 0, 1)*0.17*gust, 0.02*this.wet) : 0, tm, 0.6);   // accalmie : la pluie s'éteint doucement, il reste un bruit de fond léger (gouttes, vent faible)
    A.wb.frequency.setTargetAtTime(260 + 420*gust*c.wind, tm, 0.4); A.wh.frequency.setTargetAtTime(700 + 700*gust*c.wind, tm, 0.4);
  }
  _thunder(vol = 1) {
    const A = this.au; if (!A || !this.x.live() || !A.snd.on) return; const c = A.c, tm = c.currentTime, s = c.createBufferSource(), lp = c.createBiquadFilter(), g = c.createGain();
    s.buffer = A.snd.brownBuf; s.loop = true; lp.type = 'lowpass'; lp.frequency.setValueAtTime(420, tm); lp.frequency.exponentialRampToValueAtTime(70, tm + 3.5);
    g.gain.setValueAtTime(0.0001, tm); g.gain.exponentialRampToValueAtTime(0.55*vol, tm + 0.12); g.gain.exponentialRampToValueAtTime(0.18*vol, tm + 0.7); g.gain.linearRampToValueAtTime(0.4*vol, tm + 1.0); g.gain.exponentialRampToValueAtTime(0.0001, tm + 3.2 + 1.6*vol);
    s.connect(lp); lp.connect(g); g.connect(A.out); s.start(tm, Math.random()*1.5); s.stop(tm + 5);
  }
  dispose() {
    clearInterval(this._timer); for (const o of this._parts) { this.scene.remove(o); o.geometry.dispose(); o.material.dispose(); } if (this.au) { this.au.out.gain.value = 0; this.au.rainG.gain.value = 0; this.au.windG.gain.value = 0; }
    const w = this.x.getWorld && this.x.getWorld(); if (w && w.gripK !== undefined) w.gripK = 1; if (window.__meteo === this) delete window.__meteo;
  }
}
