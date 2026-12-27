// Lampadaires solaires de Bamako (remplacent les anciens lampadaires) : mât gris-bleu à deux bras, deux panneaux solaires au sommet
// (bleu nuit à cellules dessus, blanc dessous), deux affiches dos à dos sur le mât ("À LOUER" sur certains, "KABAKOO" sur d'autres).
// Modèle Blender (Documents/Sotrama_modele.blend) réduit à ~230 triangles : mât + bras + luminaire = deux tableaux compressés
// (millimètres, Int16 / Uint8, base64), le reste (panneaux, affiches, textures) est construit ici. 4 InstancedMesh pour toute la ville.
// Taille : le modèle fait 4,17 m ; il est mis à l'échelle ici (SCALE) pour faire ~10 m comme les anciens mâts.
import * as THREE from 'three';

const POLE_V = 'BAAYANf/BABSENf/KAAYAPf/KABSEPf/FQAYACMAFQBSECMA5f8YAB4A5f9SEB4A2/8YAO//2/9SEO//AgCBDq4CDgCCDq4CCACkDq4C+P+jDq4C9P+CDq4CAQDHDQAADQDXDQAABwDsDQAA9//qDQAA9P/TDQAAAgCIDoUDDgCIDoUDCACkDoUD+P+jDoUD9P+IDoUDIQCcDsMCIQCcDm0DJwCNDm0DJgCNDsMC2f+MDsMC2f+MDm0D3v+cDm0D3v+cDsMCCACyDhoD+P+vDhoDIQCjDhgDJgCHDhgD2f+FDhgD3v+iDhgDAQCBDlL9DQCDDlL9BgCkDlL99v+jDlL98/+DDlL9AACJDnv8DACJDnv8BgCkDnv89v+jDnv88/+JDnv8IACcDj39IACcDpP8JQCNDpP8JQCNDj392P+MDj391/+MDpP83P+cDpP83P+cDj39BgCyDub89v+vDub8IACjDuj8JQCHDuj81/+FDuj83P+iDuj8gv5BECj+g/5BEMT/e/5IECj+fP5IEMT/f/5RECj+f/5REMT/if5QECj+if5QEMT/i/5GECj+i/5GEMT/hwFBELv/e/5BELz/hwFIELT/e/5IELT/hwFRELj/e/5RELj/hwFQEMH/e/5QEML/hwFGEMP/e/5GEMT/fgFBECj+fgFBEMT/dgFIECj+dwFIEMT/egFRECj+ewFREMT/hAFQECj+hAFQEMT/hgFGECj+hwFGEMT/fwFBENoBfwFBED4AhwFIENoBhgFIED4AgwFRENoBggFRED4AeQFQENoBeQFQED4AdwFGENoBdwFGED4Ae/5BEEcAhwFBEEYAe/5IEE4AhwFIEE0Ae/5REEoAhwFREEoAe/5QEEEAhwFQEEAAe/5GED4AhwFGED4AhP5BENoBhP5BED4AjP5IENoBi/5IED4AiP5RENoBh/5RED4Afv5QENoBfv5QED4AfP5GENoBe/5GED4A', POLE_I = 'AQIAAwQCBQYEAQcFBwgGCQAIAgYIEwoOEg4NEQ0MCxEMChALJSAdFxgUIhYhICINIxskIRkMFRoWGQsMHiYlHxgXIh8XDiANGiEWGSQcIgwNJxMrKxIqKhEpKBEQJxAPOD01Li0sOi4vOjgqPDI7OTE7LTIzKDEpPjY9MDcvOjc+Kzg1OTIuNDsxKToqP0JBQURDREVDQEZERkdFSD9HRT9DSUxLS05NTVBPSlBOUFFPUklRT0lNU1ZVVVhXWFlXVFpYWltZXFNbWVNXXWBfX2JhYmNhXmRiZGVjZl1lY11hZ2ppaWxrbG1raG5sbm9tcGdvbWdrcXRzc3Z1dnd1cnh2eHl3enF5d3F1AQMCAwUEBQcGBQMBAQkHBwkICQEACAACAgQGEw8KEhMOERINCxARCg8QJSYgFBUWFhcUIhcWICYiIxobISMZFRsaGRwLHh8mHx4YIiYfDh0gGiMhGSMkIiEMJw8TKxMSKhIRKCkRJygQOD49LDAvLy4sOjkuOj44PDMyOSkxLS4yKDQxPjc2MDY3Oi83Kyo4OTsyNDw7KTk6P0BCQUJEREZFREJAQEhGRkhHSEA/Rz9FP0FDSUpMS0xOTU5QTkxKSlJQUFJRUkpJUUlPSUtNU1RWVVZYWFpZWFZUVFxaWlxbXFRTW1NZU1VXXV5gX2BiYmRjYmBeXmZkZGZlZl5dZV1jXV9hZ2hqaWpsbG5tbGpoaHBubnBvcGhnb2dtZ2lrcXJ0c3R2dnh3dnRycnp4eHp5enJxeXF3cXN1', HEAD_V = 'AgCBDq4CDgCCDq4C9P+CDq4CAgCIDoUDDgCIDoUD9P+IDoUDJwCNDm0DJgCNDsMC2f+MDsMC2f+MDm0DDgCCDhoDAgCCDhoD9P+CDhoDJgCHDhgD2f+FDhgDAQCBDlL9DQCDDlL98/+DDlL9AACJDnv8DACJDnv88/+JDnv8JQCNDpP8JQCNDj392P+MDj391/+MDpP8DACDDub8AQCDDub88/+DDub8JQCHDuj81/+FDuj8', HEAD_I = 'AQ0KBAsKBQ4MAwwLDQQKDgIMCwIAAQsAEBwWGhMZFB0YGxIaExwZER0bERoPEBoZAQcNBAMLBQkOAwUMDQYEDggCCwwCAQoLEBkcGhITFBsdGxQSExUcERcdERsaEA8a';
const SCALE = 2.4;            // taille du lampadaire dans le jeu (1 = 4,17 m ; 2,4 = 10 m)
const R0 = 520, CAP0 = 900;   // rayon d'affichage autour du joueur, nombre maxi de lampadaires affichés (valeurs par défaut ; selon la qualité : prof.lampR, prof.lampCap, voir js/quality.js)
// images des deux affiches : mets ici le chemin d'une image (ex. 'data/pub_louer.png') pour remplacer le texte ; null = texte dessiné
const PUB_IMAGES = [null, null];   // [À LOUER, KABAKOO]
const PC = [0.18, 0.24, 0.32], HC = [0.45, 0.46, 0.48], WHITE = [0.9, 0.9, 0.9], SILVER = [1, 1, 1];   // mât acier gris-bleu, luminaire gris, dessous des panneaux blanc

const b64 = (s, T) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); };
const hash = (x, z, k = 0) => { const s = Math.sin(x*12.9898 + z*78.233 + k*37.719)*43758.5453; return s - Math.floor(s); };

function meshFrom(vb, ib, col) {   // tableau compressé -> BufferGeometry (mm, repère trois), normales lissées, couleur unie
  const v = b64(vb, Int16Array), n = v.length/3, p = new Float32Array(v.length); for (let i = 0; i < v.length; i++) p[i] = v[i]/1000;
  const c = new Float32Array(n*3); for (let i = 0; i < n; i++) c.set(col, i*3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setIndex(new THREE.BufferAttribute(b64(ib, Uint8Array), 1)); g.computeVertexNormals(); return g.toNonIndexed();   // normales lissées calculées avant, puis triangles directs (la fusion ne garde pas l'index)
}
function quadGeo(pts, uvs, col, normal) {   // plan à 4 coins (sens trigo vu de la normale), couleur unie
  const p = [], u = [], c = [], nr = [];
  for (const k of [0, 1, 2, 0, 2, 3]) { p.push(...pts[k]); u.push(...uvs[k]); c.push(...col); nr.push(...normal); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); return g;
}
function merge(list) {
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) { const n = list.reduce((a, g) => a + g.attributes[k].array.length, 0), A = new Float32Array(n); let o = 0; for (const g of list) { A.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(A, 3)); }
  return out;
}

// affiches : atlas 2 tuiles (160 x 256 px chacune) : À LOUER | KABAKOO, aux couleurs de la charte Kabakoo
function posterTexture() {
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 256; const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const frame = (x) => { g.fillStyle = '#55415D'; g.fillRect(x, 0, 160, 256); g.strokeStyle = '#F9D58B'; g.lineWidth = 5; g.strokeRect(x + 8, 8, 144, 240); };
  const draw = (k) => {
    const x = k*160; frame(x); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#F8F3EA';
    if (k === 0) {   // À LOUER
      g.font = '900 40px Rubik, Lato, Arial, sans-serif'; g.fillText('À', x + 80, 78); g.fillText('LOUER', x + 80, 132);
      g.fillStyle = '#F9D58B'; g.fillRect(x + 30, 172, 100, 5);                       // filet or
      g.font = '700 17px Rubik, Lato, Arial, sans-serif'; g.fillStyle = '#C3A5C7'; g.fillText('Contactez-nous', x + 80, 204);
    } else {         // KABAKOO
      g.font = '900 27px Rubik, Lato, Arial, sans-serif'; g.fillText('KABAKOO', x + 80, 110);
      g.fillStyle = '#F9D58B'; g.fillRect(x + 30, 138, 100, 5);
      g.font = '700 17px Rubik, Lato, Arial, sans-serif'; g.fillStyle = '#C3A5C7'; g.fillText('Academies', x + 80, 168);
    } };
  draw(0); draw(1);
  PUB_IMAGES.forEach((src, k) => { if (!src) return; const im = new Image(); im.onload = () => { g.drawImage(im, k*160 + 8, 8, 144, 240); tex.needsUpdate = true; }; im.src = src; });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { draw(0); draw(1); PUB_IMAGES.forEach((src, k) => { if (src) { const im = new Image(); im.onload = () => { g.drawImage(im, k*160 + 8, 8, 144, 240); tex.needsUpdate = true; }; im.src = src; } }); tex.needsUpdate = true; });
  tex.needsUpdate = true; return tex;
}
function cellTexture() {   // cellules de panneau solaire : bleu nuit entouré d'un liseré argenté (la tuile se répète)
  const cv = document.createElement('canvas'); cv.width = cv.height = 32; const g = cv.getContext('2d');
  g.fillStyle = '#c4c8d0'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#0d1838'; g.fillRect(2, 2, 29, 29);
  g.fillStyle = '#16244d'; g.fillRect(2, 2, 29, 4);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}

const PANELS = [[-0.410, 0.412, -0.474, -0.048], [-0.410, 0.412, 0.050, 0.476]], PY = 4.178;   // [x0, x1, z0, z1] de chaque panneau, hauteur
const PUBX = [-0.043, 0.057], PUBY = [1.644, 2.558], PUBZ = 0.285;

export class SolarLamps {
  constructor(scene, world, traffic, prof, landmarks) {
    this.R = prof && prof.lampR || R0; this.CAP = prof && prof.lampCap || CAP0; this.world = world; this.traffic = traffic; this.scene = scene; this.places = (landmarks || []).map(l => ({ x: l.x, z: l.z })); this.pos = [1e9, 1e9]; this.t = 0; this.tiles = -1;
    // corps : mât + bras + luminaire (couleur de sommet) + dessous blanc des panneaux
    const under = PANELS.map(([x0, x1, z0, z1]) => quadGeo([[x0, PY - 0.004, z0], [x1, PY - 0.004, z0], [x1, PY - 0.004, z1], [x0, PY - 0.004, z1]], [[0, 0], [1, 0], [1, 1], [0, 1]], WHITE, [0, 1, 0]));
    const headG = meshFrom(HEAD_V, HEAD_I, HC), body = merge([meshFrom(POLE_V, POLE_I, PC), ...under]);
    // centres des deux ampoules (moitié z<0 et z>0 du mesh « ampoule ») : d'ici partent les halos et les taches de lumière au sol
    { const p = headG.attributes.position, s = [[0, 0, 0, 0], [0, 0, 0, 0]]; for (let i = 0; i < p.count; i++) { const h = p.getZ(i) < 0 ? 0 : 1; s[h][0] += p.getX(i); s[h][1] += p.getY(i); s[h][2] += p.getZ(i); s[h][3]++; } this.bulbs = s.map(a => [a[0]/a[3], a[1]/a[3] - 0.03, a[2]/a[3]]); }
    const top = merge(PANELS.map(([x0, x1, z0, z1]) => quadGeo([[x0, PY, z0], [x0, PY, z1], [x1, PY, z1], [x1, PY, z0]], [[0, 0], [0, 4], [8, 4], [8, 0]], SILVER, [0, 1, 0])));
    top.setAttribute('uv', new THREE.Float32BufferAttribute(PANELS.flatMap(() => [0, 0, 0, 4, 8, 4, 0, 0, 8, 4, 8, 0]), 2));
    const tex = posterTexture(), pub = (k) => {   // deux faces dos à dos, texte lisible des deux côtés
      const y0 = PUBY[0], y1 = PUBY[1], uv = (u, v) => [(k + u)/2, v];
      const a = quadGeo([[PUBX[0], y0, -PUBZ], [PUBX[0], y0, PUBZ], [PUBX[0], y1, PUBZ], [PUBX[0], y1, -PUBZ]], [uv(0, 0), uv(1, 0), uv(1, 1), uv(0, 1)], [1, 1, 1], [-1, 0, 0]);
      const b = quadGeo([[PUBX[1], y0, PUBZ], [PUBX[1], y0, -PUBZ], [PUBX[1], y1, -PUBZ], [PUBX[1], y1, PUBZ]], [uv(0, 0), uv(1, 0), uv(1, 1), uv(0, 1)], [1, 1, 1], [1, 0, 0]);
      const g = merge([a, b]); g.setAttribute('uv', new THREE.Float32BufferAttribute([...a.attributes.uv.array, ...b.attributes.uv.array], 2)); return g; };
    const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, this.CAP); m.frustumCulled = false; m.count = 0; m.castShadow = false; m.receiveShadow = false; scene.add(m); return m; };
    const lam = (o) => new THREE.MeshLambertMaterial(Object.assign({ vertexColors: true }, o));
    this.glow = new Float32Array(0); this.polesAll = []; this.onFill = null; this.extra = []; this.cg = new Map();
    // lampadaires ajoutés (tools/lampadaires_supp.mjs) : [x, z, y du sol, cap du bras en degrés, source] ; les dalles n'en contiennent que 467 pour toute la ville
    fetch('data/lampadaires_supp.json?v=1').then(r => r.ok ? r.json() : null).then(j => { if (j && j.lamps) { this.extra = j.lamps; this.tiles = -1; this.pos = [1e9, 1e9]; } }).catch(() => {});
    world.lampCols = (x, z, rad, fn) => this.colliders(x, z, rad, fn);   // poteaux des lampadaires ajoutés (lus par World.forColliders ; les mâts des dalles ont déjà leur obstacle dans t.cols)
    this.keep = []; fetch('data/lampes_ponts_garder.json').then(r => r.ok ? r.json() : null).then(j => { if (j && j.mats) { this.keep = j.mats; this.tiles = -1; this.pos = [1e9, 1e9]; } }).catch(() => {});   // mâts bleus des ponts du Niger (photo) : gardés, pas de lampadaire solaire dessus
    this.m = { body: mk(body, lam({})), head: mk(merge([headG]), lam({ emissive: 0x000000 })), top: mk(top, lam({ map: cellTexture() })), pubA: mk(pub(0), lam({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.4, side: THREE.DoubleSide })), pubB: mk(pub(1), lam({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.4, side: THREE.DoubleSide })) };
  }
  /** nuit : k = 0 (jour) .. 1 (nuit) ; l'ampoule du modèle s'allume en blanc chaud */
  setNight(k) { const m = this.m.head.material; m.emissive.setRGB(1, 0.97, 0.9).multiplyScalar(k*1.8); }
  /** vrai si (x, z) est à moins de d mètres du pied d'un mât remplacé */
  nearPole(x, z, d) { const d2 = d*d; for (const p of this.polesAll) if ((p[0] - x)**2 + (p[1] - z)**2 < d2) return true; return false; }
  rebind(scene) { this.scene = scene; for (const k in this.m) scene.add(this.m[k]); this.pos = [1e9, 1e9]; }
  _famous(x, z) { for (const p of this.places) if ((p.x - x)**2 + (p.z - z)**2 < 25*25) return true; return false; }
  update(dt, px, pz) {
    const T = this.traffic, W = this.world; if (!T || !T.rmask || !W) return; this.t -= dt;
    if (this.t > 0) return; const moved = (px - this.pos[0])**2 + (pz - this.pos[1])**2 > 30*30;
    if (!moved && W.tiles.size === this.tiles) return; this.t = 0.6; this.pos = [px, pz]; this.tiles = W.tiles.size; this._fill(px, pz);
  }
  /** cercles de collision des lampadaires ajoutés actuellement affichés (même forme que les obstacles des dalles : x, z, rayon, y bas, y haut) */
  colliders(x, z, rad, fn) { if (!this.cg.size) return; const a0 = Math.floor((x - rad)/16), a1 = Math.floor((x + rad)/16), b0 = Math.floor((z - rad)/16), b1 = Math.floor((z + rad)/16);
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) { const L = this.cg.get(a*100000 + b); if (L) for (const c of L) if (Math.abs(c[0] - x) < rad && Math.abs(c[1] - z) < rad) fn(c[0], c[1], 0.27, c[2], c[2] + 10.5); } }
  _fill(px, pz) {
    const T = this.traffic, W = this.world, M = this.m, R2 = this.R*this.R, mat = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(SCALE, SCALE, SCALE);
    let n = 0, nA = 0, nB = 0; this.polesAll = []; const cg = new Map(); const gl = []; const put = (mesh, i, x, y, z, ry) => { e.set(0, ry, 0); q.setFromEuler(e); V.set(x, y, z); mat.compose(V, q, S); mesh.setMatrixAt(i, mat); };
    // candidats : mâts des dalles (remplacés) puis lampadaires ajoutés ; les plus proches du joueur d'abord (plafond CAP)
    const cand = [];
    for (const t of W.tiles.values()) { if (!t.cols) continue;
      for (let k = 0; k < t.nc; k++) { const r = t.cols[k*5 + 2], hh = t.cols[k*5 + 4] - t.cols[k*5 + 3]; if (r < 0.1 || r > 0.4 || hh < 8 || hh > 14) continue;   // mâts de lampadaire (~11 m)
        const x = t.cols[k*5] + t.ox, z = t.cols[k*5 + 1] + t.oz; if (this.keep.some(([a, b]) => (a - x)**2 + (b - z)**2 < 1.0)) continue; this.polesAll.push([x, z]); const d2 = (x - px)**2 + (z - pz)**2; if (d2 > R2) continue;
        const y0 = t.cols[k*5 + 3]; if (W.elevated(x, z) && W.deckAt(x, z, y0, 2.6) === null) continue;   // sous un pont : non ; sur un tablier (échangeurs, rampes) : oui
        cand.push([x, z, y0, null, d2]); } }
    for (const L of this.extra) { const d2 = (L[0] - px)**2 + (L[1] - pz)**2; if (d2 > R2 || !W.tileAt(L[0], L[1])) continue; cand.push([L[0], L[1], L[2], L[3]*Math.PI/180, d2]); }
    cand.sort((a, b) => a[4] - b[4]);
    for (const c of cand) { if (n >= this.CAP) break; const x = c[0], z = c[1], y0 = c[2]; let ry = c[3];
      if (ry === null) {   // bras en travers de la route : direction où l'on trouve le goudron le plus près
        let best = null; for (let i = 0; i < 8; i++) { const an = i*Math.PI/8, dx = Math.cos(an), dz = Math.sin(an); let a2 = 0, b2 = 0;
          for (let d = 0.75; d < 14; d += 0.75) { if (!a2 && T.onAsphalt(x + dx*d, z + dz*d)) a2 = d; if (!b2 && T.onAsphalt(x - dx*d, z - dz*d)) b2 = d; if (a2 && b2) break; }
          const sc = (a2 || 40) + (b2 || 40); if (!best || sc < best[2]) best = [dx, dz, sc]; }
        ry = Math.atan2(best[0], best[1]); }
      else { const k = Math.floor(x/16)*100000 + Math.floor(z/16); (cg.get(k) || cg.set(k, []).get(k)).push([x, z, y0]); }
      put(M.body, n, x, y0, z, ry); put(M.top, n, x, y0, z, ry); put(M.head, n, x, y0, z, ry);
      const cs = Math.cos(ry), sn = Math.sin(ry); for (const [bx, by, bz] of this.bulbs) gl.push(x + (bx*cs + bz*sn)*SCALE, y0 + by*SCALE, z + (-bx*sn + bz*cs)*SCALE);
      if (hash(x, z, 7) < 0.5) put(M.pubA, nA++, x, y0, z, ry); else put(M.pubB, nB++, x, y0, z, ry);
      n++; }
    this.cg = cg; this.glow = new Float32Array(gl); M.body.count = M.top.count = M.head.count = n; M.pubA.count = nA; M.pubB.count = nB;
    for (const k in M) M[k].instanceMatrix.needsUpdate = true; this.n = n; if (this.onFill) this.onFill();
  }
}
