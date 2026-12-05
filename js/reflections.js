// Reflets des voitures : une petite caméra à 6 faces (« cube ») posée au-dessus de la voiture du joueur photographie la ville
// autour d'elle (ciel, bâtiments, rue, autres voitures, et la nuit les fenêtres et lampadaires allumés). Cette image sert de reflet
// à toutes les carrosseries, vitres et jantes. Une seule face est rafraîchie toutes les quelques images, pour ne pas ralentir le jeu.
// Deux images de reflet : les voitures lisent l'une pendant que la caméra dessine l'autre (sinon « boucle de rétroaction » WebGL),
// puis on les échange quand les 6 faces sont prêtes.
import * as THREE from 'three';

const SIZE = 128;
const mkTarget = () => { const t = new THREE.WebGLCubeRenderTarget(SIZE, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); t.texture.colorSpace = THREE.SRGBColorSpace; return t; };
let front = mkTarget(), back = mkTarget();
const cube = new THREE.CubeCamera(0.5, 320, back);
const mats = new Set();

/** reflet « vernis » : plus faible de face, beaucoup plus fort en biais (Fresnel) ; s'ajoute à la lumière de la surface */
export function withReflection(m, reflectivity) {
  m.envMap = front.texture; m.combine = THREE.AddOperation; m.reflectivity = reflectivity; mats.add(m);
  const prev = m.onBeforeCompile, dispose = m.dispose.bind(m);
  m.dispose = () => { mats.delete(m); dispose(); };
  m.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <envmap_fragment>', THREE.ShaderChunk.envmap_fragment.replace('outgoingLight += envColor.xyz * specularStrength * reflectivity;',
      'float frEnv = 0.04 + 0.96*pow(1.0 - clamp(dot(-cameraToFrag, worldNormal), 0.0, 1.0), 5.0); outgoingLight += envColor.xyz * reflectivity * (0.3 + 0.7*frEnv);')); };
  return m;
}

export class CarReflections {
  constructor(renderer, scene, prof) { this.renderer = renderer; this.scene = scene; this.face = 0; this.tick = 0; this.every = prof.peds <= 150 ? 5 : 3; this.skip = null; }   // skip() : petits objets masqués pendant la photo
  rebind(scene) { this.scene = scene; this.glows = null; }
  /** une face par appel (toutes les `every` images) ; la voiture du joueur est cachée pendant la photo */
  update(player) {
    if (!player || ++this.tick % this.every) return; const r = this.renderer, car = player.car && player.car.root;
    if (cube.coordinateSystem !== r.coordinateSystem) { cube.coordinateSystem = r.coordinateSystem; cube.updateCoordinateSystem(); }
    cube.position.set(player.x, (player.y || 0) + 1.7, player.z); cube.updateMatrixWorld();
    const cam = cube.children[this.face], prevTarget = r.getRenderTarget(), prevAuto = r.shadowMap.autoUpdate, vis = car ? car.visible : true;
    if (!this.glows || this.tick % 240 < this.every) { this.glows = []; this.scene.traverse(o => { if (o.isPoints || o.isSprite) this.glows.push(o); }); }   // halos des phares et feux (éblouiraient le reflet)
    const hid = (this.skip ? this.skip() : []).concat(this.glows).filter(o => o && o.visible); for (const o of hid) o.visible = false;   // piétons, étals, panneaux, halos : hors de la photo
    if (car) car.visible = false; r.shadowMap.autoUpdate = false;                       // pas de nouvelle carte d'ombres pour la photo
    back.texture.generateMipmaps = this.face === 5;                                       // flou (mipmaps) calculé une fois le cube complet
    r.setRenderTarget(back, this.face); r.render(this.scene, cam);
    r.setRenderTarget(prevTarget); r.shadowMap.autoUpdate = prevAuto; if (car) car.visible = vis; for (const o of hid) o.visible = true;
    this.face = (this.face + 1) % 6;
    if (this.face === 0) { const t = front; front = back; back = t; cube.renderTarget = back; for (const m of mats) m.envMap = front.texture; }   // les 6 faces sont prêtes : échange
  }
}
