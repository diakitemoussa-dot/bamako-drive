// Style « dessin animé » (inspiré du look de crazytrotro.com : couleurs vives, contours encrés, effets de vitesse) — style et effets seulement.
// La scène est dessinée dans une texture (avec profondeur), puis un seul passage plein écran ajoute :
//   - un contour d'encre foncée sur les silhouettes (détection de contours sur la profondeur), atténué au loin
//   - une étalonnage vif : saturation, contraste, teinte chaude le jour, ombres légèrement violettes
//   - une vignette douce et des traits de vitesse sur les bords quand on roule vite
// Désactivation : ajouter ?toon=0 à l'adresse. Profil « Économe » : désactivé par défaut (?toon=1 pour le forcer).
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAG = `
varying vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uRes; uniform float uNear, uFar, uSpeed, uNight, uTime, uInk, uInkW;
float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  // ---- contour d'encre : différences de profondeur relatives avec les 4 voisins (épaisseur ~ 1,3 px à 900 px de haut)
  vec2 px = vec2(1.0) / uRes * max(1.0, uRes.y / 780.0) * uInkW;
  float d0 = lin(texture2D(tDepth, vUv).r);
  float dl = lin(texture2D(tDepth, vUv + vec2(-px.x, 0.0)).r), dr = lin(texture2D(tDepth, vUv + vec2(px.x, 0.0)).r);
  float du = lin(texture2D(tDepth, vUv + vec2(0.0, px.y)).r), dd = lin(texture2D(tDepth, vUv + vec2(0.0, -px.y)).r);
  float e = max(max(abs(d0 - dl), abs(d0 - dr)), max(abs(d0 - du), abs(d0 - dd))) / max(d0, 0.5);
  float edge = smoothstep(0.025, 0.08, e) * (1.0 - smoothstep(140.0, 520.0, d0)) * step(d0, uFar * 0.5);
  // ---- étalonnage vif
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = min(c, vec3(1.7)); c = mix(vec3(l), c, 1.0 + 0.32 * (1.0 - uNight * 0.6) * (1.0 - smoothstep(0.6, 1.3, l)));   // saturation (pas sur les halos de feux très lumineux)
  c = (c - 0.18) * 1.07 + 0.18;                                                      // un peu plus de contraste
  c *= mix(vec3(1.05, 1.0, 0.93), vec3(0.95, 0.97, 1.05), uNight);                   // jour chaud, nuit froide
  c += vec3(0.012, 0.004, 0.02) * (1.0 - smoothstep(0.0, 0.25, l));                  // ombres légèrement violettes
  c = max(c, 0.0);
  vec3 ink = vec3(0.035, 0.02, 0.055);
  c = mix(c, ink, edge * uInk);
  // ---- vignette douce
  vec2 q = vUv - 0.5; float r = length(q * vec2(uRes.x / uRes.y, 1.0));
  c *= 1.0 - 0.34 * smoothstep(0.45, 1.05, r);
  // ---- traits de vitesse sur les bords
  float k = smoothstep(24.0, 52.0, uSpeed);
  if (k > 0.001) {
    float a = atan(q.y, q.x), seg = floor(a * 46.0 + floor(uTime * 14.0) * 7.0), h = hash(seg);
    float line = step(0.72, h) * smoothstep(0.34, 0.78, r) * (0.35 + 0.65 * hash(seg + 3.0));
    c = mix(c, vec3(1.0, 0.97, 0.88) * 1.4, line * k * 0.22);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// 2e passage (Économe / Moyenne, qui n'ont pas de MSAA) : anti-crénelage de type FXAA sur l'image FINIE (contours d'encre compris), puis tonemapping + sRVB.
// Seuls les pixels de bord (contraste local) sont retouchés : 5 lectures ailleurs, 9 sur les bords.
const FRAG_AA = `
varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uRes;
float lumA(vec3 c) { return sqrt(max(dot(min(c, vec3(2.0)), vec3(0.299, 0.587, 0.114)), 0.0)); }
vec3 tapC(vec2 uv) { return texture2DLodEXT(tIn, uv, 0.0).rgb; }
void main() {
  vec2 ip = 1.0 / uRes; vec3 c = tapC(vUv);
  vec3 cN = tapC(vUv + vec2(0.0, ip.y)), cS = tapC(vUv - vec2(0.0, ip.y)), cE = tapC(vUv + vec2(ip.x, 0.0)), cW = tapC(vUv - vec2(ip.x, 0.0));
  float lM = lumA(c), lN = lumA(cN), lS = lumA(cS), lE = lumA(cE), lW = lumA(cW);
  float lMin = min(lM, min(min(lN, lS), min(lE, lW))), lMax = max(lM, max(max(lN, lS), max(lE, lW)));
  if (lMax - lMin > max(0.04, lMax * 0.1)) {
    float lNW = lumA(tapC(vUv + vec2(-ip.x, ip.y))), lNE = lumA(tapC(vUv + ip)), lSW = lumA(tapC(vUv - ip)), lSE = lumA(tapC(vUv + vec2(ip.x, -ip.y)));
    vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
    float red = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
    dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), vec2(-6.0), vec2(6.0)) * ip;
    vec3 rA = 0.5 * (tapC(vUv + dir * (1.0 / 3.0 - 0.5)) + tapC(vUv + dir * (2.0 / 3.0 - 0.5)));
    vec3 rB = rA * 0.5 + 0.25 * (tapC(vUv - dir * 0.5) + tapC(vUv + dir * 0.5));
    float lB = lumA(rB); c = (lB < lMin || lB > lMax) ? rA : rB;
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Toon {
  constructor(renderer, samples = 0) {
    this.r = renderer; this.samples = samples; this.w = 0; this.h = 0; this.rt = null; this.t = 0;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.4 }, uFar: { value: 6000 }, uSpeed: { value: 0 }, uNight: { value: 0 }, uTime: { value: 0 }, uInk: { value: 0.85 }, uInkW: { value: 1.15 } } });
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); quad.frustumCulled = false; this.scene.add(quad);
    const aq = new URLSearchParams(location.search).get('aa'); this.aa = aq === '1' ? true : aq === '0' ? false : samples === 0;   // ?aa=1|0 pour forcer ; par défaut : seulement sans MSAA
    if (this.aa) { this.mat.uniforms.uInk.value = 0.95; this.mat.uniforms.uInkW.value = 1.45; }   // l'anti-crénelage adoucit un peu le trait : on le renforce pour garder des contours d'encre francs
    this.matAA = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG_AA, depthTest: false, depthWrite: false, uniforms: { tIn: { value: null }, uRes: { value: new THREE.Vector2(1, 1) } } });
    this.sceneAA = new THREE.Scene(); const q2 = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.matAA); q2.frustumCulled = false; this.sceneAA.add(q2); this.rt2 = null;
  }
  _size() {
    const s = this.r.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(2, s.x | 0), h = Math.max(2, s.y | 0); if (this.rt && w === this.w && h === this.h) return;
    this.w = w; this.h = h; if (this.rt) { this.rt.depthTexture.dispose(); this.rt.dispose(); }
    const dt = new THREE.DepthTexture(w, h); dt.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: dt, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.mat.uniforms.uRes.value.set(w, h);
    if (this.rt2) this.rt2.dispose(); this.rt2 = null;
    if (this.aa) { this.rt2 = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.matAA.uniforms.uRes.value.set(w, h); }
  }
  render(scene, camera, speed = 0, night = 0, dt = 0.016) {
    this._size(); this.t += dt; const U = this.mat.uniforms;
    U.uNear.value = camera.near; U.uFar.value = camera.far; U.uSpeed.value = speed; U.uNight.value = night; U.uTime.value = this.t;
    U.tColor.value = this.rt.texture; U.tDepth.value = this.rt.depthTexture;
    this.r.setRenderTarget(this.rt); this.r.clear(); this.r.render(scene, camera);
    if (this.rt2) { this.r.setRenderTarget(this.rt2); this.r.render(this.scene, this.cam); this.matAA.uniforms.tIn.value = this.rt2.texture; this.r.setRenderTarget(null); this.r.render(this.sceneAA, this.cam); }
    else { this.r.setRenderTarget(null); this.r.render(this.scene, this.cam); }
  }
}
