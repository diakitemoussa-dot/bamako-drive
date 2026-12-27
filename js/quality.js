// Quality profiles. Auto = guess from the device (phone / tablet / laptop), then adapt the render resolution live to hold the frame rate.
// snV / snP = nombre de voix partagées des sons des PNJ (moteurs de véhicules / voix de personnes, js/pnj_sons.js) ; téléphone : -30 %
// traffic = nombre de véhicules IA à densité « Dense » (x1) ; « Normal » = x0,7. Circulation dense ET fluide : +27 % / +25 % / 0 % (Élevée déjà à la limite mesurée) par rapport à 150 / 300 / 480 (avant_circulation) grâce aux correctifs de js/traffic.js
export const PROFILES = {
  low:  { name: 'Économe', pixelRatio: 1.0, tileRadius: 480, fogFar: 520, shadows: true, shadowSize: 1024, shadowR: 70, traffic: 190, peds: 100, pedR: 90, maxTrees: 3500, treeNear: 55, treeFar: 470, newTrees: 0.4, suppTrees: 0.3, lights: 18, antialias: false, trafficLights: 12, trafficBeams: 10, snV: 10, snP: 6, bats: 90, lampR: 360, lampCap: 220 },
  med:  { name: 'Moyenne', pixelRatio: 1.25, tileRadius: 700, fogFar: 760, shadows: true, shadowSize: 1536, shadowR: 100, traffic: 375, peds: 240, pedR: 120, maxTrees: 8000, treeNear: 65, treeFar: 680, newTrees: 0.75, suppTrees: 0.65, lights: 40, antialias: false, trafficLights: 16, trafficBeams: 18, snV: 16, snP: 10, bats: 180, lampR: 520, lampCap: 520 },
  high: { name: 'Élevée', pixelRatio: 1.75, tileRadius: 1000, fogFar: 1100, shadows: true, shadowSize: 2048, shadowR: 130, traffic: 480, peds: 420, pedR: 150, maxTrees: 16000, treeNear: 80, treeFar: 990, newTrees: 1, suppTrees: 1, lights: 90, antialias: true, trafficLights: 20, trafficBeams: 28, snV: 24, snP: 14, bats: 320, lampR: 800, lampCap: 1000 },
};
export function detect() {
  const ua = navigator.userAgent || ''; const touch = matchMedia('(pointer:coarse)').matches;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || touch;
  const mem = navigator.deviceMemory || (mobile ? 3 : 8), cores = navigator.hardwareConcurrency || 4;
  if (mobile) return mem >= 6 && cores >= 8 ? 'med' : 'low';
  return mem >= 8 && cores >= 8 ? 'high' : 'med';
}
export class DynRes {
  constructor(renderer, base) { this.r = renderer; this.base = base; this.cur = base; this.acc = 0; this.frames = 0; this.fps = 60; this.low = 0; this.hold = 0; this.wait = 3; this.calm = 0; }
  // Chaque changement de résolution recrée les cibles de rendu (petit à-coup) : après une baisse on attend 3 s avant de remonter, et deux fois plus longtemps (jusqu'à 24 s)
  // si la remontée provoque une nouvelle baisse (sinon la résolution oscillait toutes les secondes autour du seuil : à-coups et image qui « respire »)
  tick(dt) {
    this.acc += dt; this.frames++; if (this.acc < 1.0) return; this.fps = this.frames/this.acc; this.acc = 0; this.frames = 0;
    const apply = () => { this.r.setPixelRatio(Math.min(devicePixelRatio, this.cur)); this.r.setSize(innerWidth, innerHeight, false); };
    if (this.fps < 40 && this.cur > 0.6) { this.cur = Math.max(0.6, this.cur - 0.15); this.wait = this.calm < 30 ? Math.min(24, this.wait*2) : 3; this.hold = this.wait; this.calm = 0; apply(); }
    else if (this.fps > 57 && this.cur < this.base) { this.calm++; if (this.hold > 0) this.hold--; else { this.cur = Math.min(this.base, this.cur + 0.1); apply(); } }
    else this.calm++;
    return this.fps;
  }
}
