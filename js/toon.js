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
uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uRes; uniform float uNear, uFar, uSpeed, uNight, uTime, uInk;
float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  // ---- contour d'encre : différences de profondeur relatives avec les 4 voisins (épaisseur ~ 1,3 px à 900 px de haut)
  vec2 px = vec2(1.0) / uRes * max(1.0, uRes.y / 780.0) * 1.15;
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

export class Toon {
  constructor(renderer, samples = 0) {
    this.r = renderer; this.samples = samples; this.w = 0; this.h = 0; this.rt = null; this.t = 0;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.4 }, uFar: { value: 6000 }, uSpeed: { value: 0 }, uNight: { value: 0 }, uTime: { value: 0 }, uInk: { value: 0.85 } } });
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); quad.frustumCulled = false; this.scene.add(quad);
  }
  _size() {
    const s = this.r.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(2, s.x | 0), h = Math.max(2, s.y | 0); if (this.rt && w === this.w && h === this.h) return;
    this.w = w; this.h = h; if (this.rt) { this.rt.depthTexture.dispose(); this.rt.dispose(); }
    const dt = new THREE.DepthTexture(w, h); dt.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: dt, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.mat.uniforms.uRes.value.set(w, h);
  }
  render(scene, camera, speed = 0, night = 0, dt = 0.016) {
    this._size(); this.t += dt; const U = this.mat.uniforms;
    U.uNear.value = camera.near; U.uFar.value = camera.far; U.uSpeed.value = speed; U.uNight.value = night; U.uTime.value = this.t;
    U.tColor.value = this.rt.texture; U.tDepth.value = this.rt.depthTexture;
    this.r.setRenderTarget(this.rt); this.r.clear(); this.r.render(scene, camera);
    this.r.setRenderTarget(null); this.r.render(this.scene, this.cam);
  }
}
