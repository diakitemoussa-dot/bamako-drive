// Remplace, dans data/landmarks.glb, le Monument de l'Indépendance (nœud Monument_Independance_bk) par un modèle téléchargé
// (un seul maillage normalisé ~1 x 1,9 x 1 + textures). Allège le modèle pour le jeu : simplification du maillage (meshoptimizer),
// UNE seule texture (couleur de base, JPEG redimensionné fourni en 4e argument : les cartes normale/métal du modèle ne servent pas
// au matériau Lambert de js/landmarks.js). Les 35 autres monuments gardent leurs octets d'origine.
// Le modèle est mis à l'échelle sur la hauteur de l'ancien monument et posé sur sa base, au centre de son ancienne emprise.
// usage : MESHOPT_DIR=<dossier contenant node_modules/meshoptimizer> node glb_remplacer_independance.mjs ANCIEN.glb NOUVEAU.glb SORTIE.glb COULEUR.jpg [trianglesCibles=6000] [rotationDegY=0] [NORMALE.jpg] [METAL_RUGOSITE.jpg]
// Si NORMALE.jpg / METAL_RUGOSITE.jpg sont fournis (versions réduites des cartes du modèle), ils sont ajoutés au matériau : js/landmarks.js les utilise pour ce monument (relief sculpté, sommet doré).
import fs from 'fs';
import { createRequire } from 'module';
const [oldP, newP, outP, jpgP, tgtArg, rotArg, nrmP, mrP] = process.argv.slice(2);
const TARGET_TRIS = +(tgtArg || 6000), ROT = +(rotArg || 0) * Math.PI / 180;
const NAME = 'Monument_Independance_bk';
const require = createRequire(process.env.MESHOPT_DIR + '/');
const { MeshoptSimplifier } = require('meshoptimizer');

function readGlb(p) {
  const b = fs.readFileSync(p); let off = 12, js = null, bin = Buffer.alloc(0);
  while (off < b.length) { const cl = b.readUInt32LE(off), ct = b.readUInt32LE(off + 4), d = b.subarray(off + 8, off + 8 + cl); off += 8 + cl;
    if (ct === 0x4E4F534A) js = JSON.parse(d.toString('utf8')); else if (ct === 0x004E4942) bin = d; }
  return { js, bin };
}
function writeGlb(p, js, bin) {
  let jb = Buffer.from(JSON.stringify(js), 'utf8'); jb = Buffer.concat([jb, Buffer.alloc((4 - jb.length % 4) % 4, 0x20)]);
  bin = Buffer.concat([bin, Buffer.alloc((4 - bin.length % 4) % 4)]);
  const h = Buffer.alloc(12); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + jb.length + 8 + bin.length, 8);
  const c1 = Buffer.alloc(8); c1.writeUInt32LE(jb.length, 0); c1.writeUInt32LE(0x4E4F534A, 4);
  const c2 = Buffer.alloc(8); c2.writeUInt32LE(bin.length, 0); c2.writeUInt32LE(0x004E4942, 4);
  fs.writeFileSync(p, Buffer.concat([h, c1, jb, c2, bin]));
}
function accData(g, ai, Type) { const a = g.js.accessors[ai], bv = g.js.bufferViews[a.bufferView];
  const o = (bv.byteOffset || 0) + (a.byteOffset || 0), n = a.count * ({ SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type]);
  const copy = Buffer.from(g.bin.subarray(o, o + n * Type.BYTES_PER_ELEMENT)); return new Type(copy.buffer, copy.byteOffset, n); }

await MeshoptSimplifier.ready;
const O = readGlb(oldP), N = readGlb(newP);
const on = O.js.nodes.findIndex(n => n.name === NAME); if (on < 0) throw new Error('nœud absent : ' + NAME);
const om = O.js.nodes[on].mesh, op = O.js.meshes[om].primitives[0];
const oA = { POSITION: op.attributes.POSITION, NORMAL: op.attributes.NORMAL, TEXCOORD_0: op.attributes.TEXCOORD_0, IDX: op.indices };
const oPos = O.js.accessors[oA.POSITION];   // ancienne emprise, en coordonnées monde
const np = N.js.meshes[0].primitives[0];
let pos = accData(N, np.attributes.POSITION, Float32Array), nor = accData(N, np.attributes.NORMAL, Float32Array), uv = accData(N, np.attributes.TEXCOORD_0, Float32Array);
const idx0 = accData(N, np.indices, N.js.accessors[np.indices].componentType === 5125 ? Uint32Array : Uint16Array), idx = Uint32Array.from(idx0);
const nv0 = pos.length / 3; console.log('modèle : sommets', nv0, 'triangles', idx.length / 3);

// simplification avec attributs (normales + UV) ; on prend l'erreur la plus petite qui atteint la cible
const attr = new Float32Array(nv0 * 5); for (let i = 0; i < nv0; i++) { attr.set(nor.subarray(i * 3, i * 3 + 3), i * 5); attr.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3); }
let best = null;
if (TARGET_TRIS >= idx.length / 3) { best = { ni: idx, e: 0, err: 0 }; console.log(' cible >= triangles du modèle : aucune simplification, maillage conservé tel quel'); }
else for (const err of [0.005, 0.01, 0.02, 0.04, 0.08, 0.15]) {
  const [ni, e] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attr, 5, [0.6, 0.6, 0.6, 1.2, 1.2], null, TARGET_TRIS * 3, err, ['Prune']);
  best = { ni, e, err }; console.log(' erreur max', err, '→', ni.length / 3, 'triangles (erreur réelle', e.toFixed(4) + ')'); if (ni.length / 3 <= TARGET_TRIS * 1.15) break;
}
const used = new Map(), P = [], Nn = [], U = [], I = [];
for (const v of best.ni) { let k = used.get(v); if (k === undefined) { k = used.size; used.set(v, k); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); Nn.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); U.push(uv[v * 2], uv[v * 2 + 1]); } I.push(k); }
const nv = used.size; if (nv > 65535) throw new Error('trop de sommets pour des indices 16 bits');
const fP = Float32Array.from(P), fN = Float32Array.from(Nn), fU = Float32Array.from(U), fI = Uint16Array.from(I);
const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], fP[i * 3 + a]); mx[a] = Math.max(mx[a], fP[i * 3 + a]); }
console.log('après : sommets', nv, 'triangles', fI.length / 3, 'boîte locale', mn.map(v => +v.toFixed(3)), mx.map(v => +v.toFixed(3)));

// placement : hauteur de l'ancien monument, base posée au même niveau, centre de l'ancienne emprise
const H = oPos.max[1] - oPos.min[1], s = H / (mx[1] - mn[1]);
const cx = (oPos.min[0] + oPos.max[0]) / 2, cz = (oPos.min[2] + oPos.max[2]) / 2, cyL = (mn[1] + mx[1]) / 2;
const ty = oPos.min[1] - mn[1] * s - 0.05;   // la base enfoncée de 5 cm dans le sol
const half = Math.sin(ROT / 2);
console.log('échelle', s.toFixed(3), 'hauteur', H.toFixed(2), 'm, largeur', ((mx[0] - mn[0]) * s).toFixed(2), 'm, centre', cx.toFixed(2), cz.toFixed(2), 'base y', (oPos.min[1]).toFixed(2));

const out = JSON.parse(JSON.stringify(O.js));
const jpg = fs.readFileSync(jpgP);
const rep = {};   // bufferView -> octets
const setAcc = (ai, bytes, count, extra) => { const a = out.accessors[ai]; a.count = count; Object.assign(a, extra || {}); rep[a.bufferView] = bytes; };
setAcc(oA.POSITION, Buffer.from(fP.buffer), nv, { min: mn, max: mx });
setAcc(oA.NORMAL, Buffer.from(fN.buffer), nv); delete out.accessors[oA.NORMAL].min; delete out.accessors[oA.NORMAL].max;
setAcc(oA.TEXCOORD_0, Buffer.from(fU.buffer), nv); delete out.accessors[oA.TEXCOORD_0].min; delete out.accessors[oA.TEXCOORD_0].max;
setAcc(oA.IDX, Buffer.from(fI.buffer), fI.length); out.accessors[oA.IDX].componentType = 5123;
const mat = out.materials[op.material], tex = mat.pbrMetallicRoughness.baseColorTexture.index, img = out.textures[tex].source;
rep[out.images[img].bufferView] = jpg; out.images[img].mimeType = 'image/jpeg';
const addTex = (file) => { const bvI = out.bufferViews.length; out.bufferViews.push({ buffer: 0, byteOffset: 0, byteLength: 0 }); rep[bvI] = fs.readFileSync(file);
  out.images.push({ mimeType: 'image/jpeg', bufferView: bvI }); out.textures.push({ sampler: out.textures[tex].sampler, source: out.images.length - 1 }); return out.textures.length - 1; };
if (nrmP) mat.normalTexture = { index: addTex(nrmP) };
if (mrP) { mat.pbrMetallicRoughness.metallicRoughnessTexture = { index: addTex(mrP) }; mat.pbrMetallicRoughness.metallicFactor = 1; mat.pbrMetallicRoughness.roughnessFactor = 1; }
out.nodes[on].translation = [cx, ty, cz]; out.nodes[on].scale = [s, s, s]; if (ROT) out.nodes[on].rotation = [0, half, 0, Math.cos(ROT / 2)];
void cyL;

const pieces = []; let off = 0;
out.bufferViews.forEach((v, i) => {
  const o0 = O.js.bufferViews[i] || v, data = rep[i] || O.bin.subarray(o0.byteOffset || 0, (o0.byteOffset || 0) + o0.byteLength);
  const nvw = { ...o0, byteOffset: off, byteLength: data.length, buffer: 0 }; out.bufferViews[i] = nvw; pieces.push(data);
  const pad = (4 - data.length % 4) % 4; pieces.push(Buffer.alloc(pad)); off += data.length + pad; });
const bin = Buffer.concat(pieces); out.buffers = [{ byteLength: bin.length }];
writeGlb(outP, out, bin);

// contrôle : les autres monuments sont identiques octet pour octet
const C = readGlb(outP); let same = 0, diff = 0;
O.js.bufferViews.forEach((v, i) => { if (rep[i]) return; const a = O.bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), c = C.js.bufferViews[i], b = C.bin.subarray(c.byteOffset, c.byteOffset + c.byteLength); (a.equals(b) ? same++ : diff++); });
console.log('bufferViews identiques', same, '| différents (hors monument)', diff, '| taille', (fs.statSync(oldP).size / 1e6).toFixed(2), 'Mo →', (fs.statSync(outP).size / 1e6).toFixed(2), 'Mo');
if (diff) process.exit(1);
