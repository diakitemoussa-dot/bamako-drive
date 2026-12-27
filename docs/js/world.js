// City streaming: 250 m tiles (compact binary), shaders for walls/windows/water/lamps, ground height + collision queries.
import * as THREE from 'three';
import { gunzipSync } from 'fflate';
import { TreeField } from './trees.js';
import { dims, trunkRadius, legacySpecies, NONE } from './tree_species.js';
import { Murs, murHit } from './murs.js';   // murs de clôture de 1,8 m (js/murs.js)

const HASH = 'float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }';
// eau : bruit de valeur + somme de vagues directionnelles (gradient analytique) -> normale perturbee, reflet du ciel (Fresnel), eclat du soleil, turbidite du Niger
const WATER = `
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
vec2 wg(vec2 p, vec2 d, float k, float sp, float a, float t){ return d * (k * a * cos(dot(p, d) * k + t * sp)); }
vec2 waterGrad(vec2 p, float t, float lod){
  vec2 g = wg(p, normalize(vec2(0.92, 0.38)), 0.11, 0.55, 0.9, t) + wg(p, normalize(vec2(-0.35, 0.94)), 0.19, 0.7, 0.7, t);
  g += (wg(p, normalize(vec2(0.55, -0.83)), 0.47, 1.1, 0.5, t) + wg(p, normalize(vec2(-0.8, -0.6)), 0.83, 1.5, 0.34, t)) * lod;
  g += (wg(p, normalize(vec2(0.2, 0.98)), 1.7, 2.1, 0.2, t) + wg(p, normalize(vec2(0.97, -0.25)), 2.9, 2.6, 0.12, t)) * lod * lod;
  vec2 q = p * 0.9 + vec2(t * 0.22, -t * 0.17); float n0 = vn(q), nx = vn(q + vec2(0.35, 0.0)), nz = vn(q + vec2(0.0, 0.35));
  g += vec2(nx - n0, nz - n0) * 1.6 * lod;
  return g;
}`;
export const shared = { uWin: { value: 1 }, uNight: { value: 0 }, uDusk: { value: 0 }, uSky: { value: new THREE.Color(0.6, 0.7, 0.85) }, uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
  uSwTex: { value: new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1) }, uSwO: { value: new THREE.Vector2() }, uSwN: { value: 512 }, uSwOn: { value: 0 }, uRD: { value: 1 },
  uKeep: { value: Array.from({ length: 24 }, () => new THREE.Vector3(1e9, 1e9, 0)) } };   // zones des lieux célèbres (x, z, rayon) : murs laissés d'origine (main.js)   // goudron et trottoirs (js/road_field.js)

// hasard sans sinus (Dave Hoskins) : reste stable avec les grandes coordonnées de la ville (le sinus devient du bruit de pixels)
const HWS = `
float hws(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 hws3(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
// distance au bord de cellule (Voronoï 3D, comme le matériau Bamako_Talus de Blender : galets)
float vorEdge3(vec3 p){ vec3 ip = floor(p), fp = fract(p); float f1 = 9.0, f2 = 9.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec3 g = vec3(float(i), float(j), float(k)); vec3 r = g + hws3(ip + g) - fp; float d = dot(r, r); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; }
  return 0.5 * (sqrt(f2) - sqrt(f1)); }
float vnw(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(hws(i), hws(i + vec2(1.0, 0.0)), f.x), mix(hws(i + vec2(0.0, 1.0)), hws(i + vec2(1.0, 1.0)), f.x), f.y); }`;

// ---------- goudron, trottoirs : méthode du jeu New York (mrdoob/slop-newyork, tsl-materials.js : createRoadSurfaceMaterial,
// createSidewalkMaterial, roadWear, roadCracks), traduite en GLSL. uSwTex = distances au goudron autour du joueur (js/road_field.js).
const KERB_COL = `
const vec3 KERB_RED = vec3(0.56, 0.014, 0.01); const vec3 KERB_WHITE = vec3(0.86, 0.85, 0.82);   // peinture des bordures (linéaire : rouge vif, blanc franc)
`;
const ROADFX = KERB_COL + `
uniform sampler2D uSwTex; uniform vec2 uSwO; uniform float uSwN; uniform float uSwOn; uniform float uRD; uniform vec3 uKeep[24];
bool inKeep(vec2 p){ for (int i = 0; i < 24; i++) { vec2 d = p - uKeep[i].xy; if (dot(d, d) < uKeep[i].z * uKeep[i].z) return true; } return false; }
vec4 swF(vec2 p){ vec2 uv = (p - uSwO) / uSwN; if (uSwOn < 0.5 || uv.x < 0.003 || uv.y < 0.003 || uv.x > 0.997 || uv.y > 0.997) return vec4(1.0, 0.0, 0.0, 0.0); return texture2D(uSwTex, uv); }
float swSD(vec2 p){ vec4 t = swF(p); return (t.r - t.g) * 7.97; }
// axes de la rue pour les joints et les fissures : direction prise au centre d'une case de 16 m et arrondie à 3° près
// (sinon, avec des coordonnées de ~1 km, le moindre écart d'angle tord les lignes en courbes de niveau)
vec2 roadTanRaw(vec2 p, float e){ vec2 g = vec2(swSD(p + vec2(e, 0.0)) - swSD(p - vec2(e, 0.0)), swSD(p + vec2(0.0, e)) - swSD(p - vec2(0.0, e))); float l = length(g); return l > 0.05 ? vec2(-g.y, g.x) / l : vec2(0.0); }
vec2 roadAxis(vec2 p){ vec2 t = roadTanRaw((floor(p / 16.0) + 0.5) * 16.0, 4.0); if (dot(t, t) < 0.5) t = roadTanRaw(p, 3.0); if (dot(t, t) < 0.5) return vec2(1.0, 0.0);
  float a = atan(t.y, t.x); a = floor(a / 0.05236 + 0.5) * 0.05236; return vec2(cos(a), sin(a)); }
// une famille de fissures : une ligne sinueuse par bande de sp m en u, en tronçons ; une part rebouchée au goudron (« serpents »)
vec2 crackFam(float u, float v, float fw, float sp, float seed, float sealedShare){
  float band = floor(u / sp); float lx = hws(vec2(band, seed)), ly = hws(vec2(band, seed + 7.1)), lz = hws(vec2(band, seed + 3.3));
  float course = (vnw(vec2(v * 0.22, band * 7.13 + seed)) - 0.5) * sp * 0.1 + (vnw(vec2(v * 3.1, band * 3.71 + seed)) - 0.5) * 0.04;
  float d = abs(u - (band + lx * 0.6 + 0.2) * sp - course);
  float run = smoothstep(0.56, 0.64, vnw(vec2(v * 0.11, band * 5.31 + seed))) * step(0.35, hws(vec2(band, seed + 9.7)));
  float sealed = step(1.0 - sealedShare, ly);
  float hw = mix(0.004 + lz * 0.004, 0.02 + lz * 0.02, sealed);
  float eff = max(hw, fw * 0.6);
  float cover = (1.0 - smoothstep(eff, eff + fw, d)) * (hw / eff) * run;
  return vec2(cover * (1.0 - sealed), cover * sealed);
}
// goudron : grain des cailloux, marbrures, zones usées, rapiéçages bordés de joint, fissures, taches d'huile, nids-de-poule, plaques d'égout,
// et (Bamako) latérite poussée contre la bordure
// traits blancs des chaussées (shader, maj 2026-12-26) : mêmes formules que le matériau Blender Bamako_Asphalte (tools/maj/traits/bl_shader.py, règles IISR) ;
// R = (d cm, w cm, s 2 cm, pas de voie cm) et F = (mode 1 double sens / 2 sens unique / 0 aucun, bord G, bord D, style) par sommet (sections rl/rf des dalles, tools/export_d_write.py)
// bords : 0 rien (bordure) / 1 T2 3 m sur 6,5 m / 2 continu ; style : 0 T1 3 m trait / 10 m vide, 1 annonce T3 3 m / 1,33 m, 2 continu
float rlBand(float x, float h, float f){ return clamp((h - abs(x)) / f, 0.0, 1.0); }
float rlDash(float s, float P, float fs){ return clamp((1.5 - abs(mod(s, P) - 1.5)) / fs + 0.5, 0.0, 1.0); }
float roadLines(vec4 R, vec4 F){
  float d = R.x * 0.01, w = R.y * 0.01, s = R.z * 0.02, pitch = R.w * 0.01, mode = F.x, eL = F.y, eR = F.z, sty = F.w;
  float fd = max(fwidth(d), 0.03), fs = max(fwidth(s), 0.03);
  float dashed = sty < 0.5 ? rlDash(s, 13.0, fs) : (sty < 1.5 ? rlDash(s, 13.0 / 3.0, fs) : 1.0), t2 = rlDash(s, 6.5, fs);
  float we = w - 0.35;
  float edgeL = rlBand(d + we, 0.09, fd) * step(0.5, eL) * max(step(1.5, eL), t2);
  float edgeR = rlBand(d - we, 0.09, fd) * step(0.5, eR) * max(step(1.5, eR), t2);
  float two = 1.0 - step(1.5, mode), pit = max(pitch, 0.5), ad = abs(d);
  float dbl = two * step(1.5, floor(w / pit + 0.5));
  float centre = two * (dbl * rlBand(ad - 0.18, 0.09, fd) + (1.0 - dbl) * rlBand(d, 0.06, fd) * dashed);
  float t = two > 0.5 ? ad : d + w, k = floor(t / pit + 0.5), lim = w * (2.0 - two);
  float div = rlBand(t - k * pit, 0.06, fd) * step(0.5, k) * step(k * pit, lim - 0.5) * dashed;
  return clamp(edgeL + edgeR + centre + div, 0.0, 1.0);
}
vec3 asphaltCol(vec2 p, float dist, float fw){
  // palette du jeu New York : liant sombre / cailloux à nu (moyenne ~ le gris d'origine de Bamako Drive)
  vec3 cD = pow(vec3(0.243, 0.251, 0.263), vec3(2.2)), cL = pow(vec3(0.416, 0.424, 0.439), vec3(2.2)), base = mix(cD, cL, 0.45);
  float detail = 1.0 - smoothstep(22.0, 240.0, dist);
  float gfade = 1.0 - smoothstep(0.04, 0.12, fw);
  vec2 r1 = vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8) * 14.0;
  float grit = (vnw(r1) - 0.5) * 0.34 * gfade + (vnw(vec2(p.x * 0.93 + p.y * 0.37, p.y * 0.93 - p.x * 0.37) * 33.0 + 17.0) - 0.5) * 0.22 * (1.0 - smoothstep(0.015, 0.05, fw));
  float fine = (vnw(p * 3.2) - 0.5) * 0.18;
  float mottle = vnw(p * 0.9 + 41.0) * 0.65 + vnw(p * 2.3 + 7.0) * 0.35;
  float worn = smoothstep(0.5, 0.78, vnw(p * 0.045 + 71.0));
  float stain = smoothstep(0.62, 0.86, vnw(p * 0.42)) * detail;
  vec3 c = mix(cD, cL, clamp(0.45 + grit * 0.9 + fine * 0.9 + (vnw(p * 0.18) - 0.5) * 0.08 + (smoothstep(0.3, 0.7, mottle) - 0.5) * 0.08 + worn * 0.08, 0.0, 1.0)) * (1.0 - stain * 0.18);
  vec4 fld = swF(p);
  if (uRD > 0.5 && detail > 0.0) {
    vec2 t = roadAxis(p), n = vec2(-t.y, t.x), q = vec2(dot(p, t), dot(p, n));
    // rapiéçages (tranchées et trous rebouchés) : une case de 11 m sur deux, dans le sens de la rue
    vec2 pc = floor(q / 11.0); float ha = hws(pc + 3.1), hb = hws(pc + 17.7), hc = hws(pc + 29.3);
    float has = step(0.5, ha), trench = step(0.6, hb);
    vec2 ctr = (pc + 0.5 + (vec2(hc, hws(pc + 41.0)) - 0.5) * mix(0.4, 0.08, trench)) * 11.0;
    vec2 cutH = vec2(0.6 + hb * 1.8, 0.5 + hc * 1.4), trH = hc > 0.5 ? vec2(2.4 + ha * 2.0, 0.3 + hb * 0.25) : vec2(0.3 + hb * 0.25, 2.4 + ha * 2.0);
    vec2 pq = abs(q - ctr) - mix(cutH, trH, trench); float pd = max(pq.x, pq.y);
    float cover = (1.0 - smoothstep(-fw, fw, pd)) * has;
    float seal = (1.0 - smoothstep(0.025, 0.025 + fw, abs(pd))) * has * detail;
    float fresh = step(0.55, hws(pc + 53.0));
    vec3 oldP = mix(c, pow(vec3(0.467, 0.471, 0.478), vec3(2.2)), 0.45) * 1.08, freshP = pow(vec3(0.231, 0.235, 0.247), vec3(2.2));
    // rapiéçages désactivés (demande utilisateur : taches rectangulaires sur le goudron)
    // c = mix(c, mix(oldP, freshP, fresh), cover) * (1.0 - seal * 0.5);
    // fissures en travers et en long, faïençage dans les zones usées
    if (fw < 0.3) {
      vec2 ck = max(crackFam(q.x, q.y, fw, 6.5, 11.0, 0.55), crackFam(q.y + 50.0, q.x, fw, 3.4, 151.0, 0.5));
      if (worn > 0.01 && fw < 0.04) { vec2 bk = max(crackFam(q.x, q.y, fw, 1.3, 83.0, 0.0), crackFam(q.y, q.x, fw, 1.1, 197.0, 0.0)); ck.x = max(ck.x, bk.x * worn); }
      ck *= (1.0 - cover) * detail;
      c = mix(c, pow(vec3(0.204, 0.208, 0.216), vec3(2.2)), ck.y * 0.8) * (1.0 - ck.x * 0.5);
    }
    // taches d'huile (une case de 2,5 m sur trois)
    { vec2 oc = floor(p / 2.5); float ho = hws(oc + 17.0); if (ho > 0.66) { vec2 o = (oc + 0.2 + 0.6 * vec2(hws(oc + 5.0), hws(oc + 9.0))) * 2.5; float rr = 0.1 + 0.25 * hws(oc + 13.0); float d = length(p - o) * (1.0 + (vnw(p * 5.0) - 0.5) * 0.8); c *= 1.0 - 0.45 * (1.0 - smoothstep(rr * 0.3, rr + fw, d)) * (0.4 + 0.6 * fract(ho * 5.37)) * detail; } }
    // nids-de-poule, surtout dans les zones usées
    { vec2 hc2 = floor(p / 7.0); float hh = hws(hc2 + 211.0); if (hh > 0.975 - worn * 0.12) { vec2 o = (hc2 + 0.2 + 0.6 * vec2(hws(hc2 + 1.0), hws(hc2 + 2.0))) * 7.0; float rr = 0.12 + 0.24 * hws(hc2 + 3.0); float d = length(p - o) * (1.0 + (vnw(p * 6.0) - 0.5) * 0.5); float ph = 1.0 - smoothstep(rr * 0.35, rr + fw, d); c = mix(c, c * 0.5 + pow(vec3(0.3, 0.2, 0.13), vec3(2.2)) * 0.25, ph); } }
    // plaques d'égout en fonte (une case de 14 m sur trois), seulement sur la chaussée et loin du bord
    { vec2 mc = floor(p / 14.0); float hm = hws(mc + 149.0); if (hm > 0.66) { vec2 o = (mc + 0.2 + 0.6 * vec2(hws(mc + 71.0), hws(mc + 73.0))) * 14.0; float r = length(p - o); if (r < 0.42 && fld.g * 7.97 > 1.0) { float aa = max(fw, 0.004); float inside = 1.0 - smoothstep(0.4 - aa, 0.4, r); float ring = 1.0 - smoothstep(0.012, 0.012 + aa, abs(fract(r / 0.045) - 0.5) * 0.045); vec3 iron = mix(vec3(0.012, 0.011, 0.01), vec3(0.05, 0.048, 0.045), ring * (1.0 - smoothstep(0.02, 0.06, fw))); c = mix(c, iron, inside * detail); } } }
  }
  // latérite poussée contre la bordure par le vent et les roues, et voile de poussière sur l'usure
  float dIn = fld.g * 7.97, sandN = vnw(p * 0.7 + 9.0) * 0.6 + vnw(p * 3.0) * 0.4;
  float sand = (1.0 - smoothstep(0.05, 0.2 + 0.6 * sandN, dIn)) * step(fld.r, fld.g) * smoothstep(0.45, 0.75, sandN);
  vec3 sandC = pow(vec3(0.6, 0.42, 0.28), vec3(2.2)) * (0.85 + 0.3 * vnw(p * 5.0));
  c = mix(c, sandC, sand * 0.7);
  return mix(c, sandC * 0.3, 0.06 * worn);
}
// trottoir : dalles de béton de 1,5 x 1,25 m alignées sur la bordure (joints, dalles remplacées, fissures, taches, poussière de latérite),
// sur des axes droits orientés selon la rue ; bord extérieur mangé par le sable. Rend la couleur et la part de trottoir (0..1).
// bordure peinte au bord d'un terre-plein central (goudron des deux côtés) : bande de 32 cm, blocs d'1 m rouge / blanc, face côté route plus sombre
// bordure modélisée (Bamako_Bordure, couleur d'origine 0.78 / 0.77 / 0.73 à ±8 % près) : gris clair neutre
bool isBordure(vec3 c){ return c.r > 0.66 && c.r < 0.9 && abs(c.g / c.r - 0.987) < 0.02 && abs(c.b / c.r - 0.936) < 0.025; }
// terre-plein central ? (en s'éloignant du goudron, on retrouve du goudron à moins de ~30 m)
float isMedian(vec2 p){ float e = 0.75; vec2 g = vec2(swSD(p + vec2(e, 0.0)) - swSD(p - vec2(e, 0.0)), swSD(p + vec2(0.0, e)) - swSD(p - vec2(0.0, e))); float l = length(g); if (l < 0.05) return 0.0; g /= l;
  for (int k = 1; k <= 16; k++) { if (swSD(p + g * (1.8 * float(k) + 0.6)) < 0.0) return 1.0; } return 0.0; }   // jusqu'à ~30 m (terre-pleins larges)
vec4 sidewalkCol(vec2 p, float dist, float fw){
  vec4 fld = swF(p); float dOut = fld.r * 7.97;
  if (fld.b > 0.5 || fld.r >= 0.999 || dOut <= 0.0) return vec4(0.0);
  float W = isMedian(p) > 0.5 ? 1.1 : 2.5, edgeN = (vnw(p * 0.35) - 0.5) * 0.6;   // trottoirs des terre-pleins : étroits (1,1 m au lieu de 2,5 m)
  if (dOut > W + 0.8) return vec4(0.0);
  float detail = 1.0 - smoothstep(16.0, 190.0, dist), jf = 1.0 - smoothstep(0.04, 0.14, fw);
  vec2 t = roadAxis(p); float u = dot(p, t), v = dOut, vv = dot(p, vec2(-t.y, t.x));   // u, vv : axes droits de la rue (joints) ; v : distance à la bordure (largeur)
  float brick = step(0.35, vnw(p * 0.004 + 3.0));   // par quartier : pavés rouge brique (~65 %) ou dalles de béton clair
  vec3 A = mix(pow(vec3(0.74, 0.72, 0.68), vec3(2.2)), pow(vec3(0.74, 0.47, 0.36), vec3(2.2)), brick), B = mix(pow(vec3(0.64, 0.62, 0.58), vec3(2.2)), pow(vec3(0.62, 0.37, 0.28), vec3(2.2)), brick);
  vec3 c;
  {
    vec2 FS = brick > 0.5 ? vec2(0.4, 0.2) : vec2(1.5, 1.25); float prow = floor(vv / FS.y);
    vec2 fc = vec2(u / FS.x + (brick > 0.5 ? 0.5 * mod(prow, 2.0) : 0.0), vv / FS.y), fid = floor(fc), fl = fract(fc) - 0.5;
    float fh = hws(fid + 3.7), replaced = step(0.86, fh);
    float e = min((0.5 - abs(fl.x)) * FS.x, (0.5 - abs(fl.y)) * FS.y); float jfp = brick > 0.5 ? 1.0 - smoothstep(0.006, 0.02, fw) : jf;   // joints fins des pavés : effacés plus tôt (moiré)
    float joint = (1.0 - smoothstep(0.004, 0.004 + fw, e)) * jfp, grime = (1.0 - smoothstep(0.02, 0.02 + fw, e)) * jfp;
    float tone = vnw(p * 0.48);
    float stain = smoothstep(0.52, 0.86, vnw(p * 0.8 + 17.0) * 0.65 + vnw(p * 2.6) * 0.35) * mix(0.24, 0.08, replaced);
    float grit = (vnw(p * 14.0) - 0.5) * 0.08 * detail * (1.0 - smoothstep(0.02, 0.07, fw));
    float ang = hws(fid + 5.5) * 3.14159, hasCrack = step(0.875, hws(fid + 41.7)) * (1.0 - replaced);
    float cd = dot(fl * vec2(1.5, 1.25), vec2(cos(ang), sin(ang))) - (hws(fid + 8.8) - 0.5) * 0.6 + (vnw(p * 1.7 + 3.7) - 0.5) * 0.07;
    float crack = (1.0 - smoothstep(0.0015, 0.0015 + fw, abs(cd))) * hasCrack * smoothstep(0.004, 0.02, e) * jf * (1.0 - brick);
    c = mix(B, A, tone) * (1.0 + (fh - 0.5) * 0.2) * mix(1.0, 1.1, replaced) * (1.0 - stain) * (1.0 + grit) * (1.0 - grime * 0.18);
    c *= (1.0 - joint * 0.55 * detail) * (1.0 - crack * 0.45);
  }
  // poussière de latérite : dans les joints, en traînées, et de plus en plus vers l'extérieur
  vec3 dust = pow(vec3(0.62, 0.43, 0.29), vec3(2.2));
  float dAmt = 0.04 + 0.22 * smoothstep(0.6, 1.0, v / W) + 0.22 * smoothstep(0.62, 0.85, vnw(p * 0.5 + 21.0));
  c = mix(c, dust * (0.9 + 0.2 * vnw(p * 4.0)), clamp(dAmt, 0.0, 0.5));
  c *= mix(0.86, 1.0, smoothstep(0.0, 0.25, v));                                         // caniveau le long de la bordure
  float edge = abs(v - (W + edgeN - 0.12)); c *= 1.0 - 0.18 * (1.0 - smoothstep(0.06, 0.06 + fw, edge)) * jf;   // bordurette
  float sw = 1.0 - smoothstep(W - 0.05 + edgeN, W + 0.12 + edgeN, v);
  return vec4(c, sw * (1.0 - brick));   // quartiers « brique » : on garde la terre d'origine du sol (demande de l'utilisateur), pas de pavés
}`;
export function makeCityMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; attribute vec3 aN; varying vec3 vFN; varying vec3 vUVW; attribute vec4 aRD; attribute vec4 aRF; varying vec4 vRD; varying vec4 vRF;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vWPos = (modelMatrix * vec4(position, 1.0)).xyz; vFN = aN; vRD = aRD; vRF = aRF;
      { vec3 tn = normalize(vec3(-aN.z, 0.0, aN.x) + vec3(1e-5, 0.0, 0.0)); if (tn.x < 0.0 || (abs(tn.x) < 1e-3 && tn.z < 0.0)) tn = -tn; vec3 q = vWPos;   /* même repère pour les deux faces d'un mur double (sinon scintillement) */ vUVW = vec3(dot(q, tn) / 3.3, (q.y + 0.35) / 3.1, dot(vec3(floor(q.x / 9.0), 0.0, floor(q.z / 9.0)), vec3(0.37, 0.0, 0.61))); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vFN; varying vec3 vUVW; varying vec4 vRD; varying vec4 vRF; uniform float uNight; uniform float uDusk; uniform float uWin; uniform vec3 uSky; uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunCol;\n' + HASH + WATER + HWS + ROADFX)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 emitC = vec3(0.0);
        diffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2));
        float cls = floor(vColor.a * 255.0 + 0.5);
        vec3 wn = normalize(vFN);
        if (cls == 1.0 && uWin > 0.5 && abs(wn.y) < 0.35) {
          // façades dessinées par le code : style par bâtiment (vitré, persiennes, grilles, bandes, claustras), encadrements, appuis,
          // coulures sous les appuis, bandeaux d'étage, enduit et pied de mur salis ; détails atténués au loin (pas de scintillement)
          vec2 uv = vUVW.xy; vec2 cell = floor(uv); vec2 f = fract(uv);
          float ang = atan(wn.z, wn.x); if (ang < 0.0) ang += 3.14159265; float side = floor(ang * 1.2732 + 0.5);   // orientation du mur sans son sens : les deux faces d'un mur double ont le même style
          vec2 nf = vec2(cos(ang), sin(ang)); float plane = dot(vWPos.xz, nf);                       // distance du plan du mur à l'origine : constante sur tout le mur (et ses deux faces)
          float seed = hws(vec2(floor(plane * 0.5 + 0.25), side * 3.1 + 0.5));                       // style du bâtiment (et non par pixel)
          float hh = hws(cell + seed * 91.0);
          float dist = length(cameraPosition - vWPos), detail = 1.0 - smoothstep(90.0, 230.0, dist);
          vec3 base = diffuseColor.rgb; bool keepZ = inKeep(vWPos.xz);   // lieu célèbre : on garde le bâtiment d'origine
          // enduit peint à la bamakoise (vidéos de référence, 78 scènes) : ivoire, crème, sable, jaune pâle, saumon, bleu ciel, vert d'eau,
          // gris clair, passés par le soleil ; le CHU et la Cité administrative gardent leur couleur
          { vec3 v0 = vColor.rgb; float gr = v0.g / max(v0.r, 0.01), br = v0.b / max(v0.r, 0.01);
            bool keep = (abs(gr - 0.768) < 0.03 && abs(br - 0.671) < 0.04) || (abs(gr - 0.894) < 0.03 && abs(br - 0.706) < 0.04) || keepZ;
            if (!keep) { float pk = hws(vec2(seed * 57.3, 4.1));
              vec3 pc = pk < 0.30 ? vec3(0.949, 0.929, 0.902) : pk < 0.55 ? vec3(0.937, 0.863, 0.761) : pk < 0.70 ? vec3(0.847, 0.725, 0.541) : pk < 0.80 ? vec3(0.933, 0.851, 0.541)
                      : pk < 0.88 ? vec3(0.949, 0.757, 0.639) : pk < 0.93 ? vec3(0.718, 0.843, 0.933) : pk < 0.97 ? vec3(0.78, 0.937, 0.847) : vec3(0.81, 0.81, 0.81);
              base = pow(pc * (0.86 + 0.08 * hws(vec2(seed, 8.8))), vec3(2.2));
              // étages inachevés en parpaings gris nus (~15 % des bâtiments, au-dessus du rez-de-chaussée)
              if (hws(vec2(seed, 12.7)) < 0.15 && cell.y >= 1.0) { float row = floor(uv.y * 15.5); vec2 bp = vec2(uv.x * 8.25 + 0.5 * mod(row, 2.0), uv.y * 15.5);
                vec2 bf = fract(bp); float mort = (1.0 - step(0.06, bf.x) * step(0.08, bf.y)) * detail;
                base = pow(vec3(0.62, 0.62, 0.6) * (0.92 + 0.12 * hws(floor(bp))), vec3(2.2)) * (1.0 - 0.22 * mort); } } }
          float grain = vnw(vWPos.xz * 1.7 + vec2(vWPos.y * 1.3));
          base *= 0.93 + 0.1 * mix(0.5, grain, detail);
          base *= mix(0.8, 1.0, smoothstep(0.0, 0.35, uv.y));                                        // pied de mur sali
          base = mix(base, base * vec3(1.0, 0.84, 0.7), 0.25 * (1.0 - smoothstep(0.0, 0.25, uv.y))); // poussière de latérite
          if (cell.y > 0.5 && detail > 0.0) { if (f.y < 0.045) base *= mix(1.0, 1.12, detail); else if (f.y < 0.08) base *= mix(1.0, 0.82, detail); }   // bandeau de dalle
          float ts = hws(vec2(seed, 31.0)), type = keepZ ? floor(seed * 5.0) : ts < 0.38 ? 2.0 : ts < 0.66 ? 1.0 : ts < 0.82 ? 0.0 : ts < 0.92 ? 3.0 : 4.0;   // 2 grilles (38 %), 1 persiennes, 0 vitré, 3 bandes, 4 claustras
          vec2 lo = vec2(0.30, 0.34), hi = vec2(0.70, 0.74);                                         // fenêtre ~1,3 x 1,25 m
          if (type == 3.0) { lo = vec2(0.12, 0.46); hi = vec2(0.88, 0.76); }
          bool claustra = type == 4.0 && mod(cell.x, 4.0) == 1.0;
          if (claustra) { lo = vec2(0.2, 0.12); hi = vec2(0.8, 0.95); }
          vec2 elo = lo - vec2(0.04, 0.0), ehi = hi + vec2(0.04, 0.04);
          bool inWin = all(greaterThan(f, lo)) && all(lessThan(f, hi));
          bool inSur = all(greaterThan(f, elo)) && all(lessThan(f, ehi));
          float fr = hws(vec2(seed, 2.0)); vec3 frameC = keepZ ? mix(vec3(0.82, 0.8, 0.76), base * 0.72, step(0.5, fr)) : fr < 0.5 ? vec3(0.8, 0.79, 0.76) : fr < 0.75 ? vec3(0.03, 0.09, 0.05) : vec3(0.03, 0.03, 0.035);   // encadrements : blanc 50 %, vert foncé 25 %, noir 25 %
          float sh5 = hws(vec2(seed, 5.0)); vec3 shC = keepZ ? mix(mix(vec3(0.1, 0.32, 0.22), vec3(0.14, 0.26, 0.52), step(0.33, seed)), vec3(0.36, 0.22, 0.13), step(0.66, sh5)) : sh5 < 0.45 ? vec3(0.155, 0.27, 0.1) : sh5 < 0.7 ? vec3(0.75, 0.75, 0.72) : sh5 < 0.85 ? vec3(0.3, 0.3, 0.3) : vec3(0.36, 0.22, 0.13);   // persiennes : vert passé, blanc, gris, bois
          vec3 col = base;
          if (!claustra && f.x > lo.x - 0.05 && f.x < hi.x + 0.05 && f.y > lo.y - 0.07 && f.y <= lo.y) col = mix(base, base * 1.15 + 0.05, detail);   // appui
          else if (!claustra && f.x > lo.x && f.x < hi.x && f.y <= lo.y - 0.07 && f.y > lo.y - 0.32) {                                            // coulures
            float sx = hws(vec2(floor(uv.x * 55.0), cell.y + seed)); col = base * (1.0 - 0.2 * detail * step(0.55, sx) * (f.y - (lo.y - 0.32)) / 0.25); }
          if (inSur && !inWin) col = frameC * (0.95 + 0.05 * grain);
          if (type == 1.0 && hh >= 0.6 && !inSur && f.y > lo.y && f.y < hi.y && ((f.x > lo.x - 0.3 && f.x < elo.x) || (f.x > ehi.x && f.x < hi.x + 0.3)))
            col = mix(col, shC * (0.72 + 0.28 * step(0.45, fract((f.y - lo.y) / (hi.y - lo.y) * 11.0))), detail);                                 // volets ouverts rabattus
          if (inWin) {
            vec2 w = (f - lo) / (hi - lo);
            vec3 V = normalize(cameraPosition - vWPos);
            float fres = pow(1.0 - clamp(abs(dot(V, wn)), 0.0, 1.0), 3.0);
            float curtain = step(0.45, hh) * step(w.y, 0.88);
            vec3 curC = mix(vec3(0.7, 0.5, 0.32), vec3(0.42, 0.5, 0.68), hws(cell + 7.0));
            vec3 inside = mix(vec3(0.045, 0.04, 0.035), curC * 0.4, curtain * (0.8 + 0.2 * detail * sin(w.x * 14.0)));
            vec3 glass = mix(inside, uSky * 0.7, 0.16 + 0.55 * fres + 0.12 * w.y);
            glass *= mix(0.5, 1.0, smoothstep(0.0, 0.14, 1.0 - w.y));                                // ombre du linteau (profondeur)
            glass *= mix(0.72, 1.0, smoothstep(0.0, 0.08, w.x));
            float lit = step(0.6, hws(cell * 1.7 + seed * 13.0)), nightAmt = max(uNight, uDusk * 0.45 * step(0.75, hws(cell + 9.1)));   // ~40 % allumées, certaines dès le soir
            vec3 lightC = mix(vec3(1.0, 0.72, 0.4), vec3(0.78, 0.9, 1.0), step(0.6, hws(cell + 3.3)));                                    // ampoule chaude ou tube néon
            glass = mix(glass, mix(lightC * 0.55, curC * 0.7, curtain * 0.6), lit * nightAmt * 0.8);
            float gm = 1.0;                                                                           // part de vitre (seule la vitre éclaire)
            vec3 wc = glass, mullC = frameC * 0.85;
            if (type != 3.0 && (abs(w.x - 0.5) < 0.03 || abs(w.y - 0.62) < 0.025)) { wc = mullC; gm = 0.0; }   // montants
            if (type == 3.0 && fract(w.x * 3.0) < 0.035) { wc = mullC; gm = 0.0; }
            if (w.x < 0.03 || w.x > 0.97 || w.y < 0.04 || w.y > 0.96) { wc = mullC * 0.9; gm = 0.0; }
            if (type == 1.0 && hh < 0.6) { float gap = 1.0 - step(0.45, fract(w.y * 11.0)); wc = shC * (0.7 + 0.3 * (1.0 - gap)); gm = gap * 0.25; if (abs(w.x - 0.5) < 0.015) { wc *= 0.6; gm = 0.0; } }   // persiennes fermées : filet de lumière entre les lames
            if (type == 2.0 || (cell.y < 0.5 && type != 1.0)) { vec3 irn = !keepZ && hws(vec2(seed, 46.0)) < 0.25 ? vec3(0.02, 0.07, 0.04) : vec3(0.05, 0.05, 0.055);   // grilles en fer noires (ou vert foncé)
              bool bar = (keepZ || hws(vec2(seed, 44.0)) < 0.55) ? (fract(w.x * 6.0) < 0.12 || abs(w.y - 0.5) < 0.02) : (abs(fract(w.x * 4.0 + w.y * 3.0) - 0.5) < 0.06 || abs(fract(w.x * 4.0 - w.y * 3.0) - 0.5) < 0.06 || w.y < 0.03 || w.y > 0.97);   // barreaux ou losanges
              if (bar) { wc = irn; gm = 0.0; } }
            if (claustra) { vec2 cw = fract(w * vec2(4.0, 9.0)); float hole = step(0.25, cw.x) * step(cw.x, 0.75) * step(0.25, cw.y) * step(cw.y, 0.75); wc = mix(base * 1.05, vec3(0.05), hole); gm = hole * 0.6; }
            vec3 farC = mix(base * 0.22, uSky * 0.35, 0.35);                                           // au loin : fenêtre simple
            col = mix(farC, wc, detail);
            emitC = lightC * lit * gm * (0.55 + 0.5 * hws(cell * 3.1)) * nightAmt * 1.1 * (1.0 - 0.3 * curtain);   // lumière la nuit : seulement par la vitre, ampoule ou néon
          }
          diffuseColor.rgb = col;
        } else if (cls == 3.0) {
          vec3 Vw = cameraPosition - vWPos; float dist = length(Vw); vec3 V = Vw / max(dist, 1e-3);
          float lod = exp(-dist * 0.0045);                                    // les petites vagues disparaissent avec la distance (pas de scintillement)
          vec2 gr = waterGrad(vWPos.xz, uTime, lod);
          vec3 N = normalize(vec3(-gr.x * 0.55, 1.0, -gr.y * 0.55));
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float fr = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 skyC = mix(uSky, uSky * vec3(0.55, 0.72, 1.05), smoothstep(0.0, 0.9, R.y));
          float turb = 0.82 + 0.36 * vn(vWPos.xz * 0.012 + vec2(uTime * 0.01, 0.0));      // bancs de sediments : zones plus claires / plus sombres
          float crest = smoothstep(0.62, 1.0, vn(vWPos.xz * 0.55 + gr * 2.0 + uTime * 0.12)) * lod;
          vec3 body = diffuseColor.rgb * turb * (1.0 + 0.55 * crest);
          float sp = pow(max(dot(R, uSunDir), 0.0), 260.0) * 6.0 + pow(max(dot(R, uSunDir), 0.0), 24.0) * 0.35;
          diffuseColor.rgb = body * (1.0 - fr * 0.9);
          emitC = skyC * fr * 0.8 + uSunCol * sp * (0.25 + 0.75 * fr);
        } else if (cls == 4.0) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.96, 0.88), 0.35 + 0.55 * uNight); emitC = vec3(1.0, 0.96, 0.88) * uNight * 1.6;   // ampoule blanche (LED)
        } else if (cls == 7.0) {
          diffuseColor.rgb = vec3(0.6, 0.01, 0.005); emitC = vec3(1.0, 0.06, 0.03) * uDusk * (0.8 + 0.5 * sin(uTime * 2.4)) * 3.2;
        } else if (cls == 5.0) {
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.7, uSky * 0.55, 0.28);
          emitC = vec3(0.9, 0.75, 0.45) * 0.45 * uNight * step(0.5, h21(floor(vWPos.xz * 0.7) + floor(vWPos.y * 0.45)));
        } else if (cls == 8.0) {
          // marquage au sol incrusté dans le goudron (classe 8 : tools/tag_paint.mjs) : même goudron dessous (grain, usure, taches), peinture blanc cassé
          // écaillée par endroits, fanée par plaques, qui laisse voir les cailloux ; de loin, usure moyenne
          float dist = length(cameraPosition - vWPos), fw = length(fwidth(vWPos.xz)); vec2 pp = vWPos.xz;
          vec3 asp = asphaltCol(pp, dist, fw), paint = vec3(0.80, 0.78, 0.72) * (0.86 + 0.28 * vnw(pp * 41.0));
          float chips = smoothstep(0.60, 0.82, vnw(pp * 8.0 + 3.1)) * 0.7 + smoothstep(0.52, 0.85, vnw(pp * 0.32 + 11.0)) * 0.4 + (1.0 - smoothstep(0.35, 0.75, vnw(pp * 27.0 + 5.0))) * 0.12;
          float cover = 1.0 - mix(clamp(chips, 0.0, 0.85), 0.2, smoothstep(40.0, 220.0, dist));
          diffuseColor.rgb = mix(asp, paint, clamp(cover, 0.1, 0.95));
        } else if (cls == 2.0) {
          // chaussée : goudron façon New York (plus de facettes par triangle) ; le marquage peint garde sa couleur, usé par endroits
          float dist = length(cameraPosition - vWPos), fw = length(fwidth(vWPos.xz));
          vec3 asp = asphaltCol(vWPos.xz, dist, fw);
          diffuseColor.rgb = asp;   // toute la chaussée
          if (vRF.x > 0.5) {   // traits blancs : attributs aRD / aRF (0 = aucun trait)
            float ln = roadLines(vRD, vRF);
            if (ln > 0.001) {
              vec2 pp = vWPos.xz; vec3 paint = vec3(0.80, 0.78, 0.72) * (0.86 + 0.28 * vnw(pp * 41.0));
              float chips = smoothstep(0.60, 0.82, vnw(pp * 8.0 + 3.1)) * 0.7 + smoothstep(0.52, 0.85, vnw(pp * 0.32 + 11.0)) * 0.4 + (1.0 - smoothstep(0.35, 0.75, vnw(pp * 27.0 + 5.0))) * 0.12;
              float cover = 1.0 - mix(clamp(chips, 0.0, 0.85), 0.2, smoothstep(40.0, 220.0, dist));
              diffuseColor.rgb = mix(asp, paint, ln * clamp(cover, 0.1, 0.95));
            }
          }
        } else if (cls == 0.0 && isBordure(vColor.rgb) && swF(vWPos.xz).r * 7.97 < 3.0 && swF(vWPos.xz).b < 0.5) {
          // bordure modelisée dans Blender (matériau Bamako_Bordure, terre-pleins surtout) : blocs d'1 m rouges / blancs, face inclinée plus sombre
          float dist = length(cameraPosition - vWPos), fw = length(fwidth(vWPos.xz)), detail = 1.0 - smoothstep(16.0, 180.0, dist);
          vec2 t = roadAxis(vWPos.xz); float u = dot(vWPos.xz, t), blk = floor(u);
          float painted = 0.0;   // rouge/blanc : uniquement sur Bordures_RB (classe 6) et Bordures_Milieu (classe 9)
          vec3 stone = mix(vec3(0.36, 0.355, 0.33), vec3(0.47, 0.465, 0.43), vnw(vWPos.xz * 0.6)) * (1.0 + (vnw(vWPos.xz * 18.0) - 0.5) * 0.12 * detail);
          vec3 pc = mod(blk, 2.0) < 0.5 ? KERB_RED * (0.9 + 0.2 * hws(vec2(blk, 5.3))) : KERB_WHITE;
          vec3 col = mix(stone, pc, painted * mix(0.55, 1.0, smoothstep(0.25, 0.45, vnw(vec2(u * 2.5, vWPos.y * 18.0) + blk * 0.37))));
          col *= 1.0 - 0.42 * (1.0 - smoothstep(0.006, 0.006 + fw, abs(fract(u + 0.5) - 0.5))) * detail;   // joint entre blocs
          col *= mix(0.68, 1.0, smoothstep(0.5, 0.85, wn.y));                                            // face inclinée / verticale
          diffuseColor.rgb = mix(col, vec3(0.5, 0.3, 0.18), 0.05 + 0.1 * (1.0 - painted));
        } else if (cls == 0.0 && abs(wn.y) < 0.35 && length(cameraPosition - vWPos) < 300.0 && swF(vWPos.xz).r * 7.97 < 2.5 && swF(vWPos.xz).b < 0.5) {
          // flanc de terrain (terre-plein, accotement surélevé) collé au goudron : c'est une bordure -> blocs d'1 m rouges / blancs avec joints
          float fw = max(length(fwidth(vWPos.xz)), 0.002);
          vec2 t = roadAxis(vWPos.xz); float u = dot(vWPos.xz, t), blk = floor(u);
          vec3 pc = mod(blk, 2.0) < 0.5 ? KERB_RED * (0.9 + 0.2 * hws(vec2(blk, 5.3))) : KERB_WHITE;
          vec3 stone = mix(vec3(0.36, 0.355, 0.33), vec3(0.47, 0.465, 0.43), vnw(vWPos.xz * 0.6));
          vec3 col = stone;   // plus de rouge/blanc ici (flanc de terrain) : pierre grise
          col *= 1.0 - 0.42 * (1.0 - smoothstep(0.006, 0.006 + fw, abs(fract(u + 0.5) - 0.5)));
          diffuseColor.rgb = col * 0.85;   // face verticale : un peu plus sombre que le dessus
        } else if (cls == 12.0) {
          // ponts / échangeurs / talus (classe 12 = couleur du modèle) : béton coffré sur les faces droites (joints de banches, coulures),
          // talus revêtus de moellons à joints décalés, nuances de teinte et grain fin atténués au loin
          float dist = length(cameraPosition - vWPos), detail = 1.0 - smoothstep(25.0, 220.0, dist);
          vec3 base = diffuseColor.rgb; float tone = vnw(vWPos.xz * 0.35 + vWPos.y * 0.2);
          vec3 col = base * (0.86 + 0.28 * tone);
          float grain = (vnw(vWPos.xz * 9.0 + vWPos.y * 7.0) - 0.5) * 0.16;
          col *= 1.0 + grain * detail;
          float ay = abs(wn.y);
          if (ay < 0.45) {
            float ax = abs(wn.x) > abs(wn.z) ? vWPos.z : vWPos.x;
            vec2 pn = vec2(ax / 2.5, vWPos.y / 1.25); vec2 fp = fwidth(pn) + 1e-4;
            vec2 jd = abs(fract(pn + 0.5) - 0.5);
            float joint = (1.0 - smoothstep(0.012, 0.012 + fp.x, jd.x)) + (1.0 - smoothstep(0.012, 0.012 + fp.y, jd.y)); joint = min(joint, 1.0);
            float panel = hws(floor(pn + 0.5) + 7.7);
            col *= 1.0 - 0.28 * joint * detail;
            col *= 0.93 + 0.14 * panel;
            float streak = smoothstep(0.55, 0.85, vnw(vec2(ax * 1.7, vWPos.y * 0.08)));   // coulures verticales sombres
            col *= 1.0 - 0.22 * streak * (0.4 + 0.6 * detail) * smoothstep(0.0, 6.0, 12.0 - vWPos.y);
          } else if (ay < 0.97 && base.r - base.b > 0.1) {
            // talus : galets (même motif que Bamako_Talus dans Blender : Voronoï distance-au-bord, échelle 1.2 x 2.4 x 1.2 en coordonnées objet Blender)
            vec3 bp = vec3(vWPos.x * 1.2, -vWPos.z * 2.4, vWPos.y * 1.2);
            float ed = detail > 0.02 ? vorEdge3(bp) : 0.1;
            float rm = smoothstep(0.0, 0.2, ed);
            col = base * mix(vec3(0.52, 0.44, 0.37), vec3(1.0), rm) * 1.12;
            col *= 0.9 + 0.2 * hws(floor(bp.xy * 1.7) + floor(bp.z));
          }
          diffuseColor.rgb = col;
        } else if (cls == 0.0 && wn.y > 0.85) {
          // trottoir le long des routes goudronnées (distance au goudron : uSwTex) ; pas sur l'herbe ; bord de terre-plein : bordure peinte ; contre le goudron (< 80 cm) : caniveau en béton
          float dist = length(cameraPosition - vWPos);
          if (dist < 420.0 && diffuseColor.g < diffuseColor.r * 0.95) { float fw = length(fwidth(vWPos.xz));
            vec4 f0 = swF(vWPos.xz);
            if (f0.r > f0.g && f0.r * 7.97 < 0.8 && isMedian(vWPos.xz) < 0.5) diffuseColor.rgb = mix(vec3(0.3, 0.295, 0.28), vec3(0.4, 0.395, 0.37), vnw(vWPos.xz * 0.6)) * (0.9 + 0.2 * vnw(vWPos.xz * 7.0));   // caniveau (pied de bordure, hors terre-plein : sur les terre-pleins il faisait des ovales gris dans le dallage clair)
                        else { vec4 sw = sidewalkCol(vWPos.xz, dist, fw); diffuseColor.rgb = mix(diffuseColor.rgb, sw.rgb, sw.a); } }
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += emitC;');
  };
  return m;
}
export function makeKerbMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);   // carte des distances au goudron (terre-pleins)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aV; varying float vV; varying vec3 vKW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvV = aV; vKW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vV; varying vec3 vKW;\n' + HWS + ROADFX)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { // bordure (méthode New York, createCurbMaterial) : pierre grise mouchetée, joint tous les 1,5 m, dessus clair, face verticale plus sombre ;
          // segments peints comme à Bamako, écaillés ; poussière de latérite
          float dist = length(cameraPosition - vKW), detail = 1.0 - smoothstep(16.0, 180.0, dist);
          vec3 fn = normalize(cross(dFdx(vKW), dFdy(vKW))); float top = smoothstep(0.5, 0.85, abs(fn.y));
          float tone = vnw(vKW.xz * 0.6), speck = (vnw(vKW.xz * 18.0 + vKW.y * 11.0) - 0.5) * 0.12 * detail;
          vec3 stone = mix(vec3(0.36, 0.355, 0.33), vec3(0.47, 0.465, 0.43), tone) * (1.0 + speck);
          // bordures peintes en bandes rouges et blanches d'un bloc (~1 m), comme sur les avenues de Bamako ;
          // environ 70 % des portions de rue (~60 m) sont peintes, les autres restent en béton gris
          float seg = floor(vV), painted = max(step(0.3, hws(floor(vKW.xz / 60.0) + 2.1)), isMedian(vKW.xz));   // terre-plein : toujours peint
          float chip = mix(0.55, 1.0, smoothstep(0.25, 0.45, vnw(vec2(vV * 2.5, vKW.y * 18.0) + seg * 0.37)));   // un peu écaillée par endroits
          vec3 paintC = mod(seg, 2.0) < 0.5 ? KERB_RED * (0.9 + 0.2 * hws(vec2(seg, 5.3))) : KERB_WHITE;
          vec3 col = mix(stone, paintC, painted * chip);
          float fwv = max(fwidth(vV), 1e-4), jd = abs(fract(vV + 0.5) - 0.5);   // joint entre blocs d'1 m
          col *= 1.0 - 0.42 * (1.0 - smoothstep(0.006, 0.006 + fwv, jd)) * detail;
          col *= mix(0.68, 1.0, top);
          diffuseColor.rgb = mix(col, vec3(0.5, 0.3, 0.18), ((0.08 + 0.16 * hws(vec2(seg, 9.1))) * (1.0 - 0.5 * top) + 0.1 * smoothstep(0.6, 0.85, vnw(vKW.xz * 0.9))) * mix(1.0, 0.3, painted));
        }`);
  };
  return m;
}

const HEAD = 8;
function flatNormals(p) {   // per-triangle normal, Int8 normalised (3 bytes per vertex)
  const n = p.length/9, o = new Int8Array(n*9);
  for (let t = 0; t < n; t++) { const i = t*9, ax = p[i+3]-p[i], ay = p[i+4]-p[i+1], az = p[i+5]-p[i+2], bx = p[i+6]-p[i], by = p[i+7]-p[i+1], bz = p[i+8]-p[i+2];
    let x = ay*bz - az*by, y = az*bx - ax*bz, z = ax*by - ay*bx; const l = Math.hypot(x, y, z) || 1; x = Math.round(x/l*127); y = Math.round(y/l*127); z = Math.round(z/l*127);
    for (let k = 0; k < 3; k++) { o[i+k*3] = x; o[i+k*3+1] = y; o[i+k*3+2] = z; } }
  return o;
}
export class World {
  constructor(scene, quality) {
    this.scene = scene; this.q = quality; this.tiles = new Map(); this.loading = new Set(); this.man = null; this.mat = makeCityMaterial(); this.kmat = makeKerbMaterial();
    this.group = new THREE.Group(); scene.add(this.group); this.version = 0; this.treeMesh = null; this.lastCenter = [1e9, 1e9]; this.failed = new Set();
    this.treeGeoTrunk = this._trunkGeo(); this.treeGeoCrown = this._crownGeo();
    this.trunks = new THREE.InstancedMesh(this.treeGeoTrunk, new THREE.MeshLambertMaterial({ color: 0x5a3e24, flatShading: true }), 1); this.crowns = new THREE.InstancedMesh(this.treeGeoCrown, new THREE.MeshLambertMaterial({ flatShading: true }), 1);
    for (const m of [this.trunks, this.crowns]) { m.frustumCulled = false; m.count = 0; m.castShadow = m.receiveShadow = !!this.q.shadows; scene.add(m); }
    this.onTilesChanged = null; this.onTileLoaded = null;
    this.murs = null; try { this.murs = new Murs(this); } catch (e) { console.warn('murs indisponibles', e); }
    try { this.treeField = new TreeField(scene, quality); } catch (e) { console.warn('arbres New York indisponibles', e); this.treeField = null; }   // js/trees.js
  }
  _trunkGeo() { const g = new THREE.CylinderGeometry(0.14, 0.2, 1, 5); g.translate(0, 0.5, 0); return g; }
  _crownGeo() {   // pentagon bipyramid-like crown (8 faces), unit radius, ring at 42 % of the height
    const g = new THREE.BufferGeometry(); const R = 1, ring = []; for (let i = 0; i < 4; i++) { const a = i*Math.PI/2 + 0.4; ring.push([Math.cos(a)*R, 0.42, Math.sin(a)*R]); }
    const top = [0, 1, 0], bot = [0, 0, 0], v = [];
    for (let i = 0; i < 4; i++) { const a = ring[i], b = ring[(i+1)%4]; v.push(...a, ...top, ...b); v.push(...b, ...bot, ...a); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
  }
  async init() {
    this.gf = null; fetch('data/gfine.bin').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => { const u = new Uint8Array(b), hl = new DataView(b).getUint32(0, true); this.gf = { hdr: JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + hl))), base: 4 + hl, u }; }).catch(() => { this.gf = null; });   // hauteur fine du sol (trottoirs) : data/gfine.bin (tools/make_gfine.mjs)
    this.man = await (await fetch('data/manifest.json', { cache: 'no-cache' })).json(); this.index = new Map(this.man.tiles.map(t => [t.ix + ',' + t.iz, t]));
    this.supp = null; try { const r = await fetch('data/arbres_supp.bin.gz?v=1'); if (r.ok) { const raw = gunzipSync(new Uint8Array(await r.arrayBuffer())), hl = new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + hl))), b0 = raw.byteOffset + 4 + hl; this.supp = new Map(H.tiles.map(([ix, iz, s0, n]) => [ix + ',' + iz, new DataView(raw.buffer, b0 + s0*8, n*8)])); } } catch (e) { console.warn('arbres supplémentaires indisponibles', e); }   // arbres supplémentaires par dalle (tools/arbres_supp.mjs) : mêmes 8 octets que la section « tn » des dalles
    if (this.murs) try { await this.murs.init(); } catch (e) { console.warn('murs', e); this.murs.on = false; }   // data/murs_osm.json (?murs=0 : désactivé, ?murs=b : + prototype de cours)
    return this;
  }
  tileKey(x, z) { return Math.floor((x - this.man.tx0)/this.man.tile) + ',' + Math.floor((z - this.man.tz0)/this.man.tile); }
  /** cases pleines ajoutées par le code (monuments dont les dalles n'ont pas de collision : js/landmarks.js → userData.solidPts, centres [x, z, …] de cases 2 m) */
  _stampSolid(t) { const P = this._xs; if (!P || !t.solid) return; for (let k = 0; k < P.length; k += 2) { const i = Math.floor((P[k] - t.ox)/2), j = Math.floor((P[k + 1] - t.oz)/2); if (i < 0 || j < 0 || i > 124 || j > 124) continue; t.solid[j*16 + (i >> 3)] |= 128 >> (i & 7); } }
  update(px, pz, force) {
    if (this.treeField) this.treeField.update(px, pz);
    if (this.stations) this.stations.update(px, pz);   // stations-service (js/stations.js, créé par main.js)
    if (!this._xs && this.scene) { const L = this.scene.getObjectByName('landmarks'); if (L && L.userData.solidPts) { this._xs = L.userData.solidPts; for (const t of this.tiles.values()) this._stampSolid(t); } }
    const T = this.man.tile, R = this.q.tileRadius; const cx = Math.floor((px - this.man.tx0)/T), cz = Math.floor((pz - this.man.tz0)/T);
    const now = performance.now(); if (!force && cx === this.lastCenter[0] && cz === this.lastCenter[1] && now - (this._full || 0) < 1500) return; this._full = now; this.lastCenter = [cx, cz];
    const need = [], r = Math.ceil(R/T) + 1;
    for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
      const k = i + ',' + j; if (!this.index.has(k)) continue;
      const dx = Math.max(Math.abs(this.man.tx0 + (i + 0.5)*T - px) - T/2, 0), dz = Math.max(Math.abs(this.man.tz0 + (j + 0.5)*T - pz) - T/2, 0);
      if (dx*dx + dz*dz <= R*R) need.push([k, dx*dx + dz*dz, i, j]);
    }
    need.sort((a, b) => a[1] - b[1]); const keep = new Set(need.map(n => n[0]));
    let changed = false;
    for (const [k, t] of this.tiles) if (!keep.has(k)) { // keep a margin before unloading
      const dx = Math.max(Math.abs(t.ox + T/2 - px) - T/2, 0), dz = Math.max(Math.abs(t.oz + T/2 - pz) - T/2, 0);
      if (dx*dx + dz*dz > (R + T*0.6)**2) { this._dispose(t); this.tiles.delete(k); changed = true; }
    }
    for (const [k, , i, j] of need) if (!this.tiles.has(k) && !this.loading.has(k) && !this.failed.has(k)) this._load(k, i, j);
    if (changed) this._rebuildInstances();
  }
  async _load(k, i, j) {
    this.loading.add(k); let ok = false;
    for (let attempt = 0; attempt < 4 && !ok; attempt++) {
      try {
        const resp = await fetch(`data/tiles/t_${i}_${j}.bin.gz?v=${this.man.v || 0}`); if (!resp.ok) throw new Error(resp.status);
        const gz = new Uint8Array(await resp.arrayBuffer()); const raw = gunzipSync(gz); const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
        { const nt = this._build(buf); this._stampSolid(nt); this.tiles.set(k, nt); if (this.murs) this.murs.addTile(nt); } this._rebuildInstances(); if (this.onTileLoaded) this.onTileLoaded(k); ok = true;
      } catch (e) { console.warn('tile', k, 'attempt', attempt + 1, e); await new Promise(r => setTimeout(r, 400*(2**attempt))); }
    }
    if (!ok) { this.failed.add(k); setTimeout(() => { this.failed.delete(k); this.lastCenter = [1e9, 1e9]; }, 6000); }   // never give up for good: try again later
    this.loading.delete(k);
  }
  _build(buf) {
    const dv = new DataView(buf); const hl = dv.getUint32(4, true); const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, HEAD, hl)).replace(/\0+$/, ''));
    const base = HEAD + hl, off = head.off, qs = head.qs; const t = { ix: head.ix, iz: head.iz, ox: head.ox, oz: head.oz, meshes: [] };
    const toF = (i16, n) => { const f = new Float32Array(n*3); for (let i = 0; i < n*3; i++) f[i] = i16[i]*qs; return f; };
    if (head.n) {
      const n = head.n, pos = toF(new Int16Array(buf, base + off.pos, n*3), n), col = new Uint8Array(buf.slice(base + off.col, base + off.col + n*4));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); const nA = new THREE.BufferAttribute(flatNormals(pos), 3, true); g.setAttribute('aN', nA); g.setAttribute('normal', nA); g.computeBoundingSphere();   // 'normal' est nécessaire pour que les ombres soient reçues
      if (head.nrl && off.rl !== undefined && off.rf !== undefined) {   // traits blancs (maj 2026-12-26) : triangle de chaussée (classe 2) avec B = 255 -> R + 256 G = numéro du triangle dans rl/rf
        const nr = head.nrl, rl = new Int16Array(buf.slice(base + off.rl, base + off.rl + nr*24)), rf = new Uint8Array(buf.slice(base + off.rf, base + off.rf + nr*12)), aD = new Int16Array(n*4), aF = new Uint8Array(n*4);
        for (let i = 0; i < n; i += 3) { if (col[i*4 + 3] !== 2 || col[i*4 + 2] !== 255) continue; const k = col[i*4] | (col[i*4 + 1] << 8); if (k >= nr) continue; aD.set(rl.subarray(k*12, k*12 + 12), i*4); aF.set(rf.subarray(k*12, k*12 + 12), i*4); }
        g.setAttribute('aRD', new THREE.BufferAttribute(aD, 4)); g.setAttribute('aRF', new THREE.BufferAttribute(aF, 4));
      }
      const m = new THREE.Mesh(g, this.mat); m.position.set(head.ox, 0, head.oz); m.matrixAutoUpdate = false; m.updateMatrix(); m.castShadow = this.q.shadows; m.receiveShadow = this.q.shadows; this.group.add(m); t.meshes.push(m); t.main = m;
    }
    if (head.nk) {
      const n = head.nk, pos = toF(new Int16Array(buf, base + off.kpos, n*3), n), col = new Uint8Array(buf.slice(base + off.kcol, base + off.kcol + n*3)), v = new Float32Array(buf.slice(base + off.kv, base + off.kv + n*4));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3, true)); g.setAttribute('aV', new THREE.BufferAttribute(v, 1)); g.setAttribute('normal', new THREE.BufferAttribute(flatNormals(pos), 3, true)); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.kmat); m.position.set(head.ox, 0, head.oz); m.matrixAutoUpdate = false; m.updateMatrix(); m.receiveShadow = this.q.shadows; this.group.add(m); t.meshes.push(m); t.kerb = m;
    }
    t.kl = head.nkl && off.kl !== undefined ? { n: head.nkl, qs, p: new Int16Array(buf.slice(base + off.kl, base + off.kl + head.nklp*6)), c: new Uint16Array(buf.slice(base + off.kln, base + off.kln + head.nkl*2)), d: new Float32Array(buf.slice(base + off.kld, base + off.kld + head.nkl*4)) } : null;   // lignes des bornes rouge/blanc (maj bornes : tools/export_d_write.py, affichées par js/bornes.js)
    t.trees = head.nt ? new Float32Array(buf.slice(base + off.trees, base + off.trees + head.nt*24)) : null; t.nt = head.nt;
    t.tsp = null;
    if (head.ntn && off.tn !== undefined) {   // arbres issus de données réelles (tools/arbres_reels.mjs), 8 octets chacun : x, z, y (int16 : 5 cm, 5 cm, 1 cm), octet d'espèce (quartet bas = espèce, quartet haut = classe de taille mesurée), graine (la graine sert aussi de rang : seuls les premiers % sont gardés selon le palier de qualité)
      const nn = head.ntn, dvt = new DataView(buf, base + off.tn, nn*8), keep = Math.round((this.q.newTrees ?? 1)*256), old = head.nt || 0, tr = new Float32Array((old + nn)*6), sp = new Uint8Array(old + nn).fill(NONE); if (old) tr.set(t.trees); let m = old;
      for (let k = 0; k < nn; k++) { const seed = dvt.getUint8(k*8 + 7); if (seed >= keep) continue; const x = dvt.getInt16(k*8, true)*0.05, z = dvt.getInt16(k*8 + 2, true)*0.05, y = dvt.getInt16(k*8 + 4, true)*0.01, sb = dvt.getUint8(k*8 + 6), s = sb & 15, d = dims(s, seed, x + t.ox, z + t.oz, sb >> 4);
        tr[m*6] = x; tr[m*6 + 1] = y; tr[m*6 + 2] = z; tr[m*6 + 3] = d.th; tr[m*6 + 4] = d.ch; tr[m*6 + 5] = d.R; sp[m] = s; m++; }
      t.trees = tr.subarray(0, m*6); t.nt = m; t.tsp = sp.subarray(0, m);
    }
    const su = this.supp && this.supp.get(head.ix + ',' + head.iz);
    if (su) {   // arbres supplémentaires de la dalle (couvert dense, alignements, bosquets) : le palier de qualité (suppTrees) ne garde que les premiers %, la graine sert de rang
      const nn = su.byteLength/8, keep = Math.round((this.q.suppTrees ?? 1)*256), old = t.nt || 0, tr = new Float32Array((old + nn)*6), sp = new Uint8Array(old + nn).fill(NONE); if (old) { tr.set(t.trees); if (t.tsp) sp.set(t.tsp); } let m = old;
      for (let k = 0; k < nn; k++) { const seed = su.getUint8(k*8 + 7); if (seed >= keep) continue; const x = su.getInt16(k*8, true)*0.05, z = su.getInt16(k*8 + 2, true)*0.05, y = su.getInt16(k*8 + 4, true)*0.01, sb = su.getUint8(k*8 + 6), s = sb & 15, d = dims(s, seed, x + t.ox, z + t.oz, sb >> 4);
        tr[m*6] = x; tr[m*6 + 1] = y; tr[m*6 + 2] = z; tr[m*6 + 3] = d.th; tr[m*6 + 4] = d.ch; tr[m*6 + 5] = d.R; sp[m] = s; m++; }
      t.trees = tr.subarray(0, m*6); t.nt = m; t.tsp = sp.subarray(0, m);
    }
    if (t.nt) { if (!t.tsp) t.tsp = new Uint8Array(t.nt).fill(NONE); const T = t.trees; for (let k = 0; k < t.nt; k++) if (t.tsp[k] === NONE) t.tsp[k] = legacySpecies(T[k*6 + 3], T[k*6 + 4], T[k*6 + 5], T[k*6] + head.ox, T[k*6 + 2] + head.oz); }   // espèce définitive de chaque arbre (rendu et collider)
    t.cols = head.nc ? new Float32Array(buf.slice(base + off.cols, base + off.cols + head.nc*20)) : null; t.nc = head.nc || 0;
    t.lamps = head.nl ? new Float32Array(buf.slice(base + off.lamps, base + off.lamps + head.nl*12)) : null; t.nl = head.nl;
    t.h0 = new Int16Array(buf.slice(base + off.h0, base + off.h0 + 101*101*2)); t.h1 = head.h1 ? new Int16Array(buf.slice(base + off.h1, base + off.h1 + 101*101*2)) : null;
    t.solid = new Uint8Array(buf.slice(base + off.solid, base + off.solid + 125*16));
    try { t.gi = this._gidx(t); this._snapKerb(t); } catch (e) { t.gi = null; console.warn('index du sol', e); }   // doit être fait AVANT que road_gen retire l'ancien asphalte
    return t;
  }
  _dispose(t) { if (this.murs) this.murs.removeTile(t); for (const m of t.meshes) { this.group.remove(m); m.geometry.dispose(); } }
  _rebuildInstances() {
    if (this.treeField) {   // arbres : tableau plat de toutes les tuiles chargées (+ espèces) pour TreeField (l'ancien système cônes/troncs ci-dessous ne sert que de repli)
      let n = 0; for (const t of this.tiles.values()) n += t.nt || 0;
      const A = this._treeBuf && this._treeBuf.length >= n*6 ? this._treeBuf : (this._treeBuf = new Float32Array(n*6 + 600)), SP = this._treeSp && this._treeSp.length >= n ? this._treeSp : (this._treeSp = new Uint8Array(n + 100)); let j = 0;
      for (const t of this.tiles.values()) { if (!t.trees) continue; const T = t.trees; for (let k = 0; k < t.nt; k++, j++) { const o = k*6; A[j*6] = T[o] + t.ox; A[j*6 + 1] = T[o + 1]; A[j*6 + 2] = T[o + 2] + t.oz; A[j*6 + 3] = T[o + 3]; A[j*6 + 4] = T[o + 4]; A[j*6 + 5] = T[o + 5]; SP[j] = t.tsp ? t.tsp[k] : NONE; } }
      this.treeField.setTrees(A, j, SP); this.version++; if (this.onTilesChanged) this.onTilesChanged(); return;
    }
    let n = 0; for (const t of this.tiles.values()) n += t.nt || 0;
    const cap = Math.min(n, this.q.maxTrees); if (cap > this.trunks.instanceMatrix.count) {
      for (const k of ['trunks', 'crowns']) { const old = this[k]; this.scene.remove(old); const m = new THREE.InstancedMesh(old.geometry, old.material, Math.ceil(cap*1.3) + 200); m.frustumCulled = false; m.castShadow = m.receiveShadow = !!this.q.shadows; this.scene.add(m); this[k] = m; }
    }
    const M = new THREE.Matrix4(), C = new THREE.Color(), pc = this.pcenter || [0, 0]; let i = 0;
    for (const t of this.tiles.values()) { if (!t.trees) continue; const a = t.trees;
      for (let k = 0; k < t.nt && i < this.trunks.instanceMatrix.count; k++) {
        const x = a[k*6] + t.ox, y = a[k*6 + 1], z = a[k*6 + 2] + t.oz, th = a[k*6 + 3], ch = a[k*6 + 4], cr = a[k*6 + 5];
        M.makeScale(1, th, 1); M.setPosition(x, y, z); this.trunks.setMatrixAt(i, M);
        M.makeScale(cr*0.92, ch, cr*0.92); M.setPosition(x, y + th - 0.5, z); this.crowns.setMatrixAt(i, M);
        const h = Math.abs(Math.sin(x*12.9898 + z*78.233)*43758.5453) % 1; C.setRGB(0.05 + 0.1*h, 0.17 + 0.15*h, 0.04 + 0.05*h); this.crowns.setColorAt(i, C); i++;
      } }
    if (this.treeField) { const A = this._treeBuf && this._treeBuf.length >= i*6 ? this._treeBuf : (this._treeBuf = new Float32Array(i*6 + 600)); let j = 0;
      for (const t of this.tiles.values()) { if (!t.trees) continue; for (let k = 0; k < t.nt && j < i; k++, j++) { const o = k*6; A[j*6] = t.trees[o] + t.ox; A[j*6 + 1] = t.trees[o + 1]; A[j*6 + 2] = t.trees[o + 2] + t.oz; A[j*6 + 3] = t.trees[o + 3]; A[j*6 + 4] = t.trees[o + 4]; A[j*6 + 5] = t.trees[o + 5]; } }
      this.treeField.setTrees(A, j); i = 0; }   // arbres New York à la place des cônes
    this.trunks.count = this.crowns.count = i; this.trunks.instanceMatrix.needsUpdate = this.crowns.instanceMatrix.needsUpdate = true; if (this.crowns.instanceColor) this.crowns.instanceColor.needsUpdate = true;
    this.version++; if (this.onTilesChanged) this.onTilesChanged();
  }
  tileAt(x, z) { return this.tiles.get(this.tileKey(x, z)); }
  /** weighted bilinear sample; corners without data (-32768) are ignored, so the deck edge and the ramp start never drop to the ground below */
  _samp(a, gx, gz, need) {
    let i = Math.floor(gx), j = Math.floor(gz); if (i < 0) i = 0; if (j < 0) j = 0; if (i > 99) i = 99; if (j > 99) j = 99; const fx = Math.min(Math.max(gx - i, 0), 1), fz = Math.min(Math.max(gz - j, 0), 1), W = 101;
    const v = [a[j*W + i], a[j*W + i + 1], a[(j+1)*W + i], a[(j+1)*W + i + 1]], w = [(1-fx)*(1-fz), fx*(1-fz), (1-fx)*fz, fx*fz]; let sw = 0, sv = 0;
    for (let k = 0; k < 4; k++) if (v[k] !== -32768) { sw += w[k]; sv += w[k]*v[k]; } return sw >= need ? sv/sw/50 : null;
  }
  /** elevated deck height under (x,z) if the vehicle at height yRef is on it, else null */
  deckAt(x, z, yRef, tol = 2.6) { const t = this.tileAt(x, z); if (!t || !t.h1) return null; const hi = this._samp(t.h1, (x - t.ox)/2.5, (z - t.oz)/2.5, 0.3); if (hi === null || Math.abs(hi - yRef) > tol) return null; const lo = this._samp(t.h0, (x - t.ox)/2.5, (z - t.oz)/2.5, 0.99); return (lo === null || hi >= lo - 0.5) ? hi : null; }
  /** terrain / road surface height; yRef selects the elevated deck when the vehicle is on it */
  /** index spatial des triangles roulables (terrain, asphalte, traits ; faces pas trop raides) d'une tuile : cases de 4 m, format CSR.
   *  C'est le « raycast sous les roues » des jeux : la hauteur du sol est celle de la VRAIE surface, pas une interpolation de grille. */
  _gidx(t) {
    const m = t.main, km = t.kerb; if ((!m || !m.geometry.attributes.color) && !km) return null; const P = m ? m.geometry.attributes.position.array : new Float32Array(0), C = m ? m.geometry.attributes.color.array : null, K = km ? km.geometry.attributes.position.array : null, n0 = P.length / 9, n = n0 + (K ? K.length / 9 : 0), CS = 4, NC = 63, NN = NC * NC;   // les bandes de bordure (maillage « kerb », rouge/blanc) font partie du sol : on marche et on roule sur leur dessus (hauteur de sol = hauteur du maillage affiché)
    const use = new Uint8Array(n), box = new Int16Array(n * 4), cnt = new Uint32Array(NN + 1); let any = 0; const ex = [1e9, -1e9, 1e9, -1e9];   // étendue réelle (x, z locaux) des triangles de sol : la chaussée d'une dalle déborde sur ses voisines
    for (let i = 0; i < n; i++) {
      const A = i < n0 ? P : K, o = (i < n0 ? i : i - n0) * 9;
      if (i < n0) { const c = i * 12, k = C[c + 3]; if ((k !== 0 && k !== 2 && k !== 8) || C[c + 7] !== k || C[c + 11] !== k) continue; }
      const ux = A[o + 3] - A[o], uy = A[o + 4] - A[o + 1], uz = A[o + 5] - A[o + 2], vx = A[o + 6] - A[o], vy = A[o + 7] - A[o + 1], vz = A[o + 8] - A[o + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz); if (len < 1e-9 || Math.abs(ny) / len < 0.35) continue;   // face presque verticale : un mur, pas un sol
      const x0 = Math.max(0, Math.floor(Math.min(A[o], A[o + 3], A[o + 6]) / CS)), x1 = Math.min(NC - 1, Math.floor(Math.max(A[o], A[o + 3], A[o + 6]) / CS)), z0 = Math.max(0, Math.floor(Math.min(A[o + 2], A[o + 5], A[o + 8]) / CS)), z1 = Math.min(NC - 1, Math.floor(Math.max(A[o + 2], A[o + 5], A[o + 8]) / CS));
      if (A[o] < ex[0]) ex[0] = A[o]; if (A[o + 3] < ex[0]) ex[0] = A[o + 3]; if (A[o + 6] < ex[0]) ex[0] = A[o + 6]; if (A[o] > ex[1]) ex[1] = A[o]; if (A[o + 3] > ex[1]) ex[1] = A[o + 3]; if (A[o + 6] > ex[1]) ex[1] = A[o + 6]; if (A[o + 2] < ex[2]) ex[2] = A[o + 2]; if (A[o + 5] < ex[2]) ex[2] = A[o + 5]; if (A[o + 8] < ex[2]) ex[2] = A[o + 8]; if (A[o + 2] > ex[3]) ex[3] = A[o + 2]; if (A[o + 5] > ex[3]) ex[3] = A[o + 5]; if (A[o + 8] > ex[3]) ex[3] = A[o + 8];
      use[i] = 1; box[i * 4] = x0; box[i * 4 + 1] = x1; box[i * 4 + 2] = z0; box[i * 4 + 3] = z1; any++;
      for (let Z = z0; Z <= z1; Z++) for (let X = x0; X <= x1; X++) cnt[Z * NC + X + 1]++;
    }
    if (!any) return null; for (let k = 0; k < NN; k++) cnt[k + 1] += cnt[k];
    const refs = new Uint32Array(cnt[NN]), fill = cnt.slice(0, NN);
    for (let i = 0; i < n; i++) { if (!use[i]) continue; for (let Z = box[i * 4 + 2]; Z <= box[i * 4 + 3]; Z++) for (let X = box[i * 4]; X <= box[i * 4 + 1]; X++) refs[fill[Z * NC + X]++] = i; }
    return { P, K, n0, start: cnt, refs, CS, NC, ex };
  }
  /** hauteur de la surface roulable sous (x,z), la plus haute qui ne dépasse pas `ceil` (marche franchissable) ; null s'il n'y en a pas */
  _surf(t, x, z, ceil, noK) {
    const gi = t.gi; if (!gi) return null; const P = gi.P, lx = x - t.ox, lz = z - t.oz, NC = gi.NC; let X = Math.floor(lx / gi.CS), Z = Math.floor(lz / gi.CS); if (X < 0) X = 0; if (Z < 0) Z = 0; if (X >= NC) X = NC - 1; if (Z >= NC) Z = NC - 1;
    const c = Z * NC + X; let best = -1e9;
    for (let k = gi.start[c], e = gi.start[c + 1]; k < e; k++) {
      const r = gi.refs[k]; if (noK && r >= gi.n0) continue; const A = r < gi.n0 ? P : gi.K, o = (r < gi.n0 ? r : r - gi.n0) * 9, ax = A[o], az = A[o + 2], bx = A[o + 3], bz = A[o + 5], cx = A[o + 6], cz = A[o + 8], d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (d > -1e-9 && d < 1e-9) continue;
      const l1 = ((bz - cz) * (lx - cx) + (cx - bx) * (lz - cz)) / d, l2 = ((cz - az) * (lx - cx) + (ax - cx) * (lz - cz)) / d, l3 = 1 - l1 - l2; if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
      const y = l1 * A[o + 1] + l2 * A[o + 4] + l3 * A[o + 7]; if (y <= ceil && y > best) best = y;
    }
    return best > -1e8 ? best : null;
  }
  /** une seule fois par dalle : les sommets des bandes de bordure (rouge / blanc) qui touchent la chaussée ou le terrain à moins de 10 cm près sont recalés EXACTEMENT sur cette surface (plus de marche de quelques cm ni de fente entre la bordure et le sol) */
  _snapKerb(t) {
    const km = t.kerb, gi = t.gi; if (!km || !gi) return; const K = km.geometry.attributes.position.array; let n = 0;
    for (let v = 0; v < K.length; v += 3) { const y = K[v + 1], x = K[v] + t.ox, z = K[v + 2] + t.oz; let s = this._surf(t, x, z, y + 0.1, true); if (s === null) s = this._surf(t, x + 0.03, z, y + 0.1, true); if (s === null) s = this._surf(t, x - 0.03, z, y + 0.1, true); if (s === null) s = this._surf(t, x, z + 0.03, y + 0.1, true); if (s === null) s = this._surf(t, x, z - 0.03, y + 0.1, true); if (s !== null && s >= y - 0.1 && Math.abs(s - y) > 1e-4) { K[v + 1] = s; n++; } }
    t.snapped = n;
  }
  /** dalles voisines dont le sol (chaussée, trottoir, bordures) déborde sur la dalle t (mis en cache, recalculé quand l'ensemble des dalles change) */
  _nbrs(t) {
    if (t.nbv === this.version) return t.nb; const T = this.man.tile, L = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { if (!dx && !dz) continue; const n = this.tiles.get((t.ix + dx) + ',' + (t.iz + dz)); if (!n || !n.gi) continue; const e = n.gi.ex; if (n.ox + e[1] <= t.ox || n.ox + e[0] >= t.ox + T || n.oz + e[3] <= t.oz || n.oz + e[2] >= t.oz + T) continue; L.push(n); }
    t.nb = L; t.nbv = this.version; return L;
  }
  /** comme _surf, mais on interroge aussi les dalles voisines qui débordent sur ce point (le plus haut gagne, comme au rendu) */
  _surfN(t, x, z, ceil) {
    let b = this._surf(t, x, z, ceil); const nb = this._nbrs(t);
    for (let k = 0; k < nb.length; k++) { const n = nb[k], e = n.gi.ex; if (x < n.ox + e[0] || x > n.ox + e[1] || z < n.oz + e[2] || z > n.oz + e[3]) continue; const s = this._surf(n, x, z, ceil); if (s !== null && (b === null || s > b)) b = s; }
    return b;
  }
  /** hauteur fine : de combien la vraie surface (trottoir, bord de route) dépasse la grille h0 (cases de 0,5 m) ; décodée à la demande, par tuile */
  _fd(t, x, z) {
    if (t.fd === undefined) { t.fd = null; const e = this.gf && this.gf.hdr.tiles[t.ix + '_' + t.iz]; if (e) { try { t.fd = gunzipSync(this.gf.u.subarray(this.gf.base + e[0], this.gf.base + e[0] + e[1])); } catch (_) { t.fd = null; } } }
    const a = t.fd; if (!a) return 0; const N = 500, gx = (x - t.ox) / 0.5 - 0.5, gz = (z - t.oz) / 0.5 - 0.5; let i = Math.floor(gx), j = Math.floor(gz); const fx = gx - i, fz = gz - j; if (i < 0) i = 0; if (j < 0) j = 0; if (i > N - 2) i = N - 2; if (j > N - 2) j = N - 2;
    return ((a[j * N + i] * (1 - fx) + a[j * N + i + 1] * fx) * (1 - fz) + (a[(j + 1) * N + i] * (1 - fx) + a[(j + 1) * N + i + 1] * fx) * fz) * 0.002;
  }
  /** comme ground(), mais sans la hauteur fine (routes en code, tests) */
  groundBase(x, z, yRef = null, tol = 1.5) { this.noFine = true; try { return this.ground(x, z, yRef, tol); } finally { this.noFine = false; } }
  ground(x, z, yRef = null, tol = 1.5) {
    const t = this.tileAt(x, z); if (!t) return null; const gx = (x - t.ox)/2.5, gz = (z - t.oz)/2.5, lo = this._samp(t.h0, gx, gz, 0.99);
    if (t.h1 && yRef !== null) { const hi = this._samp(t.h1, gx, gz, 0.3); if (hi !== null && Math.abs(hi - yRef) < tol && hi >= (lo ?? -1e9) - 0.5) {
      if (t.gi && !this.noFine) {   // rampes / tabliers : la grille h1 (cases de 2,5 m) peut être décalée de la vraie surface rendue (remblai +50 cm, bord de tablier où elle mélange tablier et sol : jusqu'à plusieurs mètres) : la vraie surface prime
        const sf = this._surf(t, x, z, Math.max(hi, yRef) + 0.6); if (sf !== null && Math.abs(sf - hi) < 1) return sf;   // surface proche de la grille (plafond relevé à la hauteur de la voiture, pour ne pas retomber sur la grille 80 cm trop bas)
        const sy = this._surf(t, x, z, yRef + 0.5); if (sy === null || sy < yRef - 0.8) return hi;   // aucune vraie surface au niveau de la voiture (tablier absent de l'index) : la grille
        /* sinon la grille h1 est fausse ici (ex. voie au sol sous un tablier) : on retombe sur la vraie surface au niveau de la voiture */ }
      else return hi; } }
    if (lo !== null && !this.noFine) {
      const fd = this.gf ? this._fd(t, x, z) : 0;
      if (t.gi) { const sf = this._surfN(t, x, z, yRef !== null ? yRef + 0.5 : lo + 0.6); if (sf !== null && (sf >= lo + fd - 0.6 || (yRef !== null && sf >= yRef - 0.5))) return sf; }   // vraie surface (dalle courante + débords des dalles voisines, bordures comprises) : le sol suit exactement le maillage affiché ; on ne retombe sur la grille fine (h0 + hauteur fine) que si la surface est à plus de 60 cm sous elle (et que la voiture n'est pas posée dessus) ; marche max 50 cm au-dessus de la voiture
      if (this.gf) return lo + fd;                                                                                     // sinon : grille fine
    }
    return lo;
  }
  /** vrai si une vraie surface roulable existe à moins de `tol` de la hauteur y sous (x,z) (ou si la tuile n'a pas d'index de surface : on ne peut pas dire) */
  supported(x, z, y, tol = 0.8) { const t = this.tileAt(x, z); if (!t || !t.gi) return true; const s = this._surfN(t, x, z, y + tol); return s !== null && s >= y - tol; }
  /** vrai sur un pont, un échangeur ou une route surélevée (surface > 0,6 m au-dessus du terrain) : aucun objet de détail du jeu n'y est posé */
  elevated(x, z) { const t = this.tileAt(x, z); if (!t || !t.h1) return false; return this._samp(t.h1, (x - t.ox)/2.5, (z - t.oz)/2.5, 0.3) !== null; }
  hasDeck(x, z) { const t = this.tileAt(x, z); return !!(t && t.h1); }
  solid(x, z) {
    const t = this.tileAt(x, z); if (!t) return false; const i = Math.floor((x - t.ox)/2), j = Math.floor((z - t.oz)/2); if (i < 0 || j < 0 || i > 124 || j > 124) return false;
    return (t.solid[j*16 + (i >> 3)] >> (7 - (i & 7))) & 1;
  }
  /** comme solid() (grille de 2 m), plus les murs de clôture (masque de 0,5 m) : pour les piétons de la ville, qui ne testent que ce masque */
  solidM(x, z) { return this.solid(x, z) || murHit(x, z); }
  /** thin vertical obstacles (lamp posts, tree trunks, signal / sign poles) near (x,z): calls fn(cx, cz, r, y0, y1) */
  forColliders(x, z, rad, fn) {
    const seen = new Set();
    for (const [dx, dz] of [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad]]) { const t = this.tileAt(x + dx, z + dz); if (!t || seen.has(t)) continue; seen.add(t);
      if (t.cols) for (let k = 0; k < t.nc; k++) { const cx = t.cols[k*5] + t.ox, cz = t.cols[k*5 + 1] + t.oz; if (Math.abs(cx - x) < rad && Math.abs(cz - z) < rad) { const cr = t.cols[k*5 + 2]; fn(cx, cz, cr === 0.5 ? 0.85 : cr, t.cols[k*5 + 3], t.cols[k*5 + 4]); } }
      if (t.trees) for (let k = 0; k < t.nt; k++) { const cx = t.trees[k*6] + t.ox, cz = t.trees[k*6 + 2] + t.oz; if (Math.abs(cx - x) < rad && Math.abs(cz - z) < rad) { const tr = t.tsp ? trunkRadius(t.tsp[k]) : 0.28; if (tr > 0) fn(cx, cz, tr, t.trees[k*6 + 1], t.trees[k*6 + 1] + t.trees[k*6 + 3]); } } }   // rayon de tronc selon l'espèce (palmier fin, baobab énorme ; arbustes sans collider)
    if (this.extraCols) for (const c of this.extraCols) if (Math.abs(c[0] - x) < rad && Math.abs(c[1] - z) < rad) fn(c[0], c[1], c[2], c[3], c[4]);
    if (this.stationCols) for (const c of this.stationCols) if (Math.abs(c[0] - x) < rad && Math.abs(c[1] - z) < rad) fn(c[0], c[1], c[2], c[3], c[4]);   // poteaux, îlots, pompes, totems des stations-service (js/stations.js)
    if (this.lampCols) this.lampCols(x, z, rad, fn);   // poteaux des lampadaires ajoutés (js/solar_lamps.js)
  }
  allLamps(out) { out.length = 0; for (const t of this.tiles.values()) if (t.lamps) for (let k = 0; k < t.nl; k++) out.push(t.lamps[k*3] + t.ox, t.lamps[k*3 + 1], t.lamps[k*3 + 2] + t.oz); return out; }
}
