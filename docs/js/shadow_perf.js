// Optimisation CPU de la carte d'ombres (aucun changement visuel).
// three.js dessine tous les objets qui projettent une ombre avec UN SEUL matériau de profondeur partagé, dont les options (instanciation,
// couleur par instance, texture, face double) changent d'un objet à l'autre : à chaque changement le moteur recalcule les paramètres et la
// clé du programme (getParameters / getProgram), plusieurs centaines de fois par image. On donne donc à chaque famille d'objets son propre
// matériau de profondeur (4-6 au total) : plus de bascule, même carte d'ombres.
import * as THREE from 'three';

const cache = new Map();
const depthFor = (key) => { let m = cache.get(key); if (!m) { m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); cache.set(key, m); } return m; };

let inst = [];
/** à appeler régulièrement (1 fois par seconde) : les objets créés plus tard (dalles, piétons…) sont pris en charge au passage suivant */
export function sweepDepth(scene) {
  const list = [];
  scene.traverse(o => {
    if (o.isInstancedMesh) list.push({ m: o, v: -1, n: 0 });
    if (!o.isMesh || !o.castShadow || o.customDepthMaterial !== undefined || o.isSkinnedMesh) return;
    const m = o.material; if (!m || Array.isArray(m) || (m.alphaTest > 0 && (m.map || m.alphaMap)) || m.displacementMap || (m.clippingPlanes && m.clippingPlanes.length)) return;
    const g = o.geometry; if (!g || (g.morphAttributes && g.morphAttributes.position)) return;
    o.customDepthMaterial = depthFor((o.isInstancedMesh ? 'I' : 'M') + (o.isInstancedMesh && o.instanceColor ? 'c' : '') + (m.map ? 'm' : '') + m.side);
  });
  const old = new Map(inst.map(e => [e.m, e])); inst = list.map(e => old.get(e.m) || e);
}

/** à appeler juste avant le rendu : une flotte instanciée remise à jour à chaque image (voitures, piétons…) n'envoie au GPU que les `count` premières instances
 *  au lieu du tampon entier (la capacité est 2 à 10 fois plus grande que le nombre affiché). Les maillages mis à jour rarement (arbres, dalles) ne sont pas touchés. */
export function trimUploads() {
  for (const e of inst) {
    const m = e.m, a = m.instanceMatrix; if (!a) continue;
    // un maillage instancié vide (count = 0) n'affiche rien mais three.js choisit quand même son programme et envoie ses uniformes (passes principale, ombres, reflets) : on le masque tant qu'il est vide
    if (m.count === 0) { if (m.visible) { m.visible = false; e.hid = true; } continue; } if (e.hid) { m.visible = true; e.hid = false; }
    if (a.version !== e.v) { e.n = Math.min(e.n + 1, 9); e.v = a.version; } else e.n = 0;
    if (e.n < 4) continue;
    a.clearUpdateRanges(); a.addUpdateRange(0, m.count*16);
    const c = m.instanceColor; if (c && c.version !== e.cv) { c.clearUpdateRanges(); c.addUpdateRange(0, m.count*3); } e.cv = c ? c.version : 0;
  }
}
