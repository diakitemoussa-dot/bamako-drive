// Apprenti de sotrama (le « fare » / collecteur) accroché à la porte latérale ouverte, côté trottoir (+z).
// Repère de la voiture : x = avant, y = haut, z = côté trottoir. Personnage low-poly en couleurs de sommets.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
function colored(g, c) { const n = g.attributes.position.count, a = new Float32Array(n*3); for (let i = 0; i < n; i++) { a[i*3] = c[0]; a[i*3 + 1] = c[1]; a[i*3 + 2] = c[2]; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }
function limb(a, b, r0, r1, c) {   // tronc de cône entre deux points
  const d = b.clone().sub(a), L = d.length(), g = new THREE.CylinderGeometry(r1, r0, L, 8, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); g.translate((a.x + b.x)/2, (a.y + b.y)/2, (a.z + b.z)/2); return colored(g, c);
}
function ball(p, r, c, sy = 1) { const g = new THREE.SphereGeometry(r, 10, 8); g.scale(1, sy, 1); g.translate(p.x, p.y, p.z); return colored(g, c); }
function box(p, s, c, ry = 0) { const g = new THREE.BoxGeometry(s[0], s[1], s[2]); if (ry) g.rotateY(ry); g.translate(p.x, p.y, p.z); return colored(g, c); }

export function buildApprentiGeometry(seed = 0) {
  const SKIN = [0.36, 0.22, 0.14], SHIRT = seed % 2 ? [0.78, 0.68, 0.2] : [0.82, 0.82, 0.78], PANTS = [0.1, 0.14, 0.3], SHOE = [0.08, 0.07, 0.07], HAIR = [0.04, 0.03, 0.03], CAP = [0.75, 0.12, 0.1];
  const L = [];
  // jambes (pieds sur le marchepied), buste, cou, tête
  L.push(limb(V(0.16, 0.06, 0.02), V(0.12, 0.52, 0.05), 0.075, 0.09, PANTS), limb(V(0.12, 0.52, 0.05), V(0.06, 0.96, 0.0), 0.09, 0.105, PANTS));
  L.push(limb(V(-0.2, 0.06, -0.04), V(-0.14, 0.5, 0.0), 0.075, 0.09, PANTS), limb(V(-0.14, 0.5, 0.0), V(-0.06, 0.96, 0.0), 0.09, 0.105, PANTS));
  L.push(box(V(0.2, 0.03, 0.04), [0.3, 0.07, 0.13], SHOE), box(V(-0.12, 0.03, -0.04), [0.3, 0.07, 0.13], SHOE));
  L.push(limb(V(0, 0.95, 0), V(0, 1.5, 0), 0.19, 0.2, SHIRT)); L.push(box(V(0, 1.5, 0), [0.2, 0.08, 0.46], SHIRT));
  L.push(limb(V(0, 1.52, 0), V(0.02, 1.62, 0), 0.05, 0.05, SKIN)); L.push(ball(V(0.03, 1.74, 0), 0.115, SKIN, 1.12));
  L.push(ball(V(0.0, 1.78, 0), 0.118, HAIR, 0.9)); L.push(box(V(0.1, 1.83, 0), [0.22, 0.035, 0.2], CAP, 0)); L.push(ball(V(0.0, 1.82, 0), 0.12, CAP, 0.55));
  // bras : le bras intérieur (z<0) tient le haut de la caisse, l'autre le cadre de la porte
  const si = V(0, 1.47, -0.22), ei = V(0.1, 1.62, -0.3), hi = V(0.02, 1.84, -0.2);
  L.push(limb(si, ei, 0.055, 0.045, SHIRT), limb(ei, hi, 0.045, 0.04, SKIN), ball(hi, 0.05, SKIN));
  const so = V(0, 1.47, 0.22), eo = V(0.05, 1.72, 0.42);   // bras extérieur levé : l'avant-bras (qui salue) est un objet à part
  L.push(limb(so, eo, 0.055, 0.045, SHIRT));
  return mergeGeometries(L);
}


function forearmGeometry(seed) {   // origine = coude ; main au-dessus et un peu vers l'extérieur
  const SKIN = [0.36, 0.22, 0.14], h = V(0, 0.27, 0.07);
  return mergeGeometries([limb(V(0, 0, 0), h, 0.045, 0.04, SKIN), ball(h, 0.052, SKIN), box(V(0, 0.33, 0.09), [0.03, 0.09, 0.1], SKIN)]);   // + la paume ouverte
}

let _geo = null, _fgeo = null, _mat = null; const _texs = {};
export function bubbleTexture(text = 'Ebe ta wa ?') {
  if (_texs[text]) return _texs[text];
  const W = 512, H = 230, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const x0 = 14, y0 = 12, w = W - 28, h = 150, r = 46;
  const path = () => { g.beginPath(); g.moveTo(x0 + r, y0); g.arcTo(x0 + w, y0, x0 + w, y0 + h, r); g.arcTo(x0 + w, y0 + h, x0, y0 + h, r); g.lineTo(x0 + 150, y0 + h); g.lineTo(x0 + 96, H - 10); g.lineTo(x0 + 96, y0 + h); g.arcTo(x0, y0 + h, x0, y0, r); g.arcTo(x0, y0, x0 + w, y0, r); g.closePath(); };
  g.save(); g.translate(7, 8); path(); g.fillStyle = 'rgba(30,18,40,.55)'; g.fill(); g.restore();   // ombre portée « bande dessinée »
  path(); g.fillStyle = '#fff6dd'; g.fill(); g.lineWidth = 9; g.lineJoin = 'round'; g.strokeStyle = '#2a1b33'; g.stroke();
  let fs = 84; const ff = (n) => '400 ' + n + 'px "Lilita One", "Baloo 2", Rubik, "Arial Black", sans-serif'; g.font = ff(fs); while (g.measureText(text).width > W - 90 && fs > 30) { fs -= 4; g.font = ff(fs); } g.textAlign = 'center'; g.textBaseline = 'middle';
  const t = text, cx = W/2, cy = y0 + h/2 + 4;
  g.lineWidth = 12; g.strokeStyle = '#2a1b33'; g.strokeText(t, cx, cy); g.fillStyle = '#ffd36b'; g.fillText(t, cx, cy);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; return (_texs[text] = tx);
}
export function makeApprenti(seed = 0) {
  _geo = _geo || buildApprentiGeometry(seed); _fgeo = _fgeo || forearmGeometry(seed); _mat = _mat || new THREE.MeshLambertMaterial({ vertexColors: true });
  const g = new THREE.Group(), m = new THREE.Mesh(_geo, _mat); m.castShadow = true; g.add(m);
  const fa = new THREE.Mesh(_fgeo, _mat); fa.position.set(0.05, 1.72, 0.42); fa.castShadow = true; g.add(fa);   // avant-bras qui fait coucou
  const sm = new THREE.SpriteMaterial({ map: bubbleTexture(), transparent: true, alphaTest: 0.5, depthWrite: true, fog: false });
  const sp = new THREE.Sprite(sm); sp.renderOrder = 20; sp.center.set(0.2, 0); sp.position.set(0.1, 2.05, 0.55); sp.visible = false; g.add(sp);
  g.position.set(-0.3, 0.3, 1.1); g.rotation.x = 0.1;   // sur le marchepied, devant la porte ouverte, penché vers l'extérieur
  const ph = Math.random()*100, next0 = 1 + Math.random()*3; let nextAt = null, showT = -1;
  m.onBeforeRender = () => {   // animation pilotée par l'horloge (aucun branchement dans la boucle du jeu)
    const t = performance.now()/1000 + ph; if (nextAt === null) nextAt = t + next0;
    const talk = showT >= 0 ? t - showT : -1;
    fa.rotation.z = Math.sin(t*9) * (talk >= 0 ? 0.7 : 0.55); fa.rotation.x = 0.15 + Math.sin(t*9 + 1.2) * 0.08;   // la main balaie avant-arrière (visible de côté)
    if (talk < 0 && t > nextAt) showT = t;
    if (talk >= 0) {
      const D = 2.4, k = Math.min(1, talk/0.18), pop = k < 1 ? 1 + Math.sin(k*Math.PI)*0.18 : 1, fade = talk > D - 0.3 ? Math.max(0, (D - talk)/0.3) : 1;
      sp.visible = true; sp.scale.set(1.5*k*pop*fade, 0.675*k*pop*fade, 1);
      if (talk > D) { sp.visible = false; showT = -1; nextAt = t + 3.5 + Math.random()*5; }
    }
  };
  return g;
}
