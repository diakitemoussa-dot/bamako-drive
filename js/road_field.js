// Carte des distances au goudron autour du joueur, pour dessiner trottoirs, sable au bord de la chaussée et orientation des fissures
// (méthode du jeu New York de mrdoob/slop-newyork : dalles de béton alignées sur la bordure, goudron usé et rapiécé ; ici en WebGL).
// Rien ne change pour la conduite : c'est seulement une texture lue par le shader de la ville (world.js, uniforms uSw*).
// Texture RGBA8, 1 m par texel, ROAD_N x ROAD_N m centrée sur le joueur (recalculée quand il s'éloigne) :
//   R = distance au goudron depuis l'extérieur (m x 32, plafonnée à ~8 m), G = distance au bord depuis l'intérieur du goudron (m x 32),
//   B = 255 sous un bâtiment (pas de trottoir sur les toits).
import * as THREE from 'three';
import { shared } from './world.js';

export const ROAD_N = 512;
const CAP = 255/32;   // ~8 m

export class RoadField {
  constructor(world, traffic) {
    this.world = world; this.traffic = traffic; this.cx = 1e9; this.cz = 1e9; this.dirty = true; this.t = 0;
    this.data = new Uint8Array(ROAD_N*ROAD_N*4);
    this.tex = new THREE.DataTexture(this.data, ROAD_N, ROAD_N, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter; this.tex.generateMipmaps = false; this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    shared.uSwTex.value = this.tex; shared.uSwN.value = ROAD_N;
    this.dOut = new Float32Array(ROAD_N*ROAD_N); this.dIn = new Float32Array(ROAD_N*ROAD_N);
    world.onTileLoaded = ((prev) => (k) => { if (prev) prev(k); this.dirty = true; })(world.onTileLoaded);   // nouveaux bâtiments : refaire (sans se presser)
  }
  update(dt, px, pz) {
    const m = this.traffic && this.traffic.rmask; if (!m) return; this.t -= dt;
    const far = Math.abs(px - this.cx) > ROAD_N*0.22 || Math.abs(pz - this.cz) > ROAD_N*0.22;
    if (!far && !(this.dirty && this.t <= 0)) return;
    this.t = 2.5; this.dirty = false; this._build(m, Math.round(px), Math.round(pz));
  }
  _build(m, cx, cz) {
    const N = ROAD_N, x0 = cx - N/2, z0 = cz - N/2, A = this.dOut, B = this.dIn, D = this.data, W = this.world, INF = 1e4;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const ix = x0 + i - m.x0, iz = z0 + j - m.z0; let road = 0;
      if (ix >= 0 && iz >= 0 && ix < m.w && iz < m.h) { const k = iz*m.w + ix; road = (m.bits[k >> 3] >> (7 - (k & 7))) & 1; }
      const o = j*N + i; A[o] = road ? 0 : INF; B[o] = road ? INF : 0;
    }
    edt(A, N); edt(B, N); blur(A, N, this.tmp || (this.tmp = new Float32Array(N*N))); blur(B, N, this.tmp);   // distance euclidienne, lissée (le masque est en marches de 1 m)
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = j*N + i, p = o*4, dOut = Math.max(0, A[o] - 0.5), dIn = Math.max(0, B[o] - 0.5);
      D[p] = Math.min(255, Math.round(Math.min(dOut, CAP)*32)); D[p + 1] = Math.min(255, Math.round(Math.min(dIn, CAP)*32));
      D[p + 2] = A[o] > B[o] && A[o] < 9 && W.solid(x0 + i + 0.5, z0 + j + 0.5) ? 255 : 0; D[p + 3] = 0;
    }
    this.tex.needsUpdate = true; this.cx = cx; this.cz = cz;
    shared.uSwO.value.set(x0, z0); shared.uSwOn.value = 1;
  }
}

/** distance euclidienne exacte en cases (Felzenszwalb & Huttenlocher) : d[] = 0 sur les germes, grand ailleurs ; remplacée en place */
function edt(d, N) {
  const f = new Float64Array(N), g = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1), INF = 1e20;
  const pass = (get, set) => { for (let q = 0; q < N; q++) f[q] = get(q); let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < N; q++) { let s; while (true) { const r = v[k]; s = ((f[q] + q*q) - (f[r] + r*r))/(2*q - 2*r); if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break; } k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
    k = 0; for (let q = 0; q < N; q++) { while (z[k + 1] < q) k++; const r = v[k]; g[q] = (q - r)*(q - r) + f[r]; } for (let q = 0; q < N; q++) set(q, g[q]); };
  for (let i = 0; i < N*N; i++) d[i] = d[i] === 0 ? 0 : INF;
  for (let i = 0; i < N; i++) pass(q => d[q*N + i], (q, x) => { d[q*N + i] = x; });
  for (let j = 0; j < N; j++) pass(q => d[j*N + q], (q, x) => { d[j*N + q] = x; });
  for (let i = 0; i < N*N; i++) d[i] = Math.sqrt(d[i]);
}
/** flou 3 x 3 (deux fois) pour adoucir les marches du masque */
function blur(d, N, t) {
  for (let it = 0; it < 2; it++) { for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0, n = 0; for (let b = -1; b <= 1; b++) { const jj = j + b; if (jj < 0 || jj >= N) continue; for (let a = -1; a <= 1; a++) { const ii = i + a; if (ii < 0 || ii >= N) continue; s += d[jj*N + ii]; n++; } } t[j*N + i] = s/n; } d.set(t); }
}
