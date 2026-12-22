// Sens interdit : avertit le joueur qui roule à contresens d'une rue à SENS UNIQUE ou dans le mauvais sens d'un rond-point (circulation à droite : anneau tourné dans le sens inverse des aiguilles
// d'une montre). Les sens uniques viennent d'OpenStreetMap (data/graph.json, voir tools/apply_osm_traffic.mjs) : une voie du graphe sans voie jumelle de sens contraire sur la même route est à
// sens unique. Ne bloque JAMAIS le joueur : un badge discret « Sens interdit » (français / bambara, comme le reste du HUD) apparaît après 0,8 s de contresens franc, et le score de conduite
// perd 3 points si on persiste 3 s (puis au plus une fois toutes les 10 s). Pas d'avertissement : à pied, en marche arrière, à moins de 11 km/h (parking, manœuvre, carrefour), à l'arrêt,
// ni sur une route à double sens (rouler du mauvais côté d'une route à double sens n'est pas un sens interdit).
// Là où le graphe n'a PAS de voie (RN5/RN6, Route de Ségou, rond-points hors graphe : ~90 km de sens uniques OSM), le contrôle se fait directement sur les tracés OpenStreetMap
// de data/sens_osm.json (tools/export_sens_osm.mjs) : voie OSM à sens unique parallèle la plus proche tournée à l'opposé de la vitesse du joueur.
import { trText } from './missions/bambara.js';

const MSG = 'Sens interdit';
const CSS = `#wrongWay{position:absolute;left:50%;top:calc(8% + var(--safe-t,0px));transform:translate(-50%,-8px);display:flex;align-items:center;gap:9px;padding:5px 15px 5px 6px;border-radius:999px;background:#F8F3EA;color:#55415D;border:3px solid #3b2c42;box-shadow:0 4px 0 #3b2c42;font:700 15px/1 var(--toon-font,system-ui,sans-serif);letter-spacing:.04em;text-transform:uppercase;opacity:0;pointer-events:none;transition:opacity .22s,transform .22s;z-index:6;white-space:nowrap}
#wrongWay.on{opacity:1;transform:translate(-50%,0);animation:wwPulse 1.1s ease-in-out infinite}
#wrongWay i{display:block;width:26px;height:26px;border-radius:50%;background:#E0262D;border:2px solid #fff;box-shadow:0 0 0 2px #3b2c42;position:relative;flex:none}
#wrongWay i::after{content:"";position:absolute;left:5px;right:5px;top:50%;height:4px;margin-top:-2px;background:#fff;border-radius:2px}
body.flat #wrongWay{border:0;box-shadow:none}
@keyframes wwPulse{50%{box-shadow:0 4px 0 #3b2c42,0 0 0 6px rgba(224,38,45,.28)}}
@media (hover:none) and (pointer:coarse){#wrongWay{top:auto;bottom:calc(16px + var(--safe-b,0px));font-size:13px}}`;

export class WrongWay {
  constructor() { this.osm = null; this.osmLoad = false; this.chk = 0; this.t = 0; this.quiet = 0; this.cool = 0; this.on = false; this.el = null; this.n = 0; this.wrong = false; }
  _build() {
    if (this.el) return this.el; const st = document.createElement('style'); st.id = 'wrongWayCss'; st.textContent = CSS; document.head.appendChild(st);
    const el = document.createElement('div'); el.id = 'wrongWay'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); el.innerHTML = '<i></i><span></span>';
    (document.getElementById('hud') || document.body).appendChild(el); return this.el = el;
  }
  _show(v) { if (v === this.on) return; this.on = v; const el = this._build(); if (v) el.lastChild.textContent = trText(MSG); el.classList.toggle('on', v); }
  /** charge data/sens_osm.json (en silence si absent) et le range dans une grille de segments de 30 m */
  _loadOsm() {
    if (this.osmLoad) return; this.osmLoad = true;
    fetch('data/sens_osm.json').then(r => r.ok ? r.json() : null).then(j => { if (!j || !j.ways) return; const C = 30, grid = new Map();
      for (const w of j.ways) { const p = w.p; for (let i = 2; i < p.length; i += 2) { const s = { ax: p[i - 2], az: p[i - 1], bx: p[i], bz: p[i + 1], u: w.u }; for (let a = Math.floor((Math.min(s.ax, s.bx) - 9)/C); a <= Math.floor((Math.max(s.ax, s.bx) + 9)/C); a++) for (let b = Math.floor((Math.min(s.az, s.bz) - 9)/C); b <= Math.floor((Math.max(s.az, s.bz) + 9)/C); b++) { const k = a + ',' + b; (grid.get(k) || grid.set(k, []).get(k)).push(s); } } }
      this.osm = { grid, C }; }).catch(() => {});
  }
  /** voie OSM à sens unique (même niveau) la plus proche parallèle à la vitesse (|cos| >= 0,6, à moins de 8 m) : 'bad' si elle est opposée et plus proche que toute voie alignée (marge 1 m), 'ok' si une voie alignée est au moins aussi proche, sinon null */
  _osmState(p, sp, lvl) {
    if (!this.osm) return null; const { grid, C } = this.osm, g = grid.get(Math.floor(p.x/C) + ',' + Math.floor(p.z/C)); if (!g) return null; const ux = p.vx/sp, uz = p.vz/sp; let dOpp = 1e9, dAl = 1e9;
    for (const s of g) { if (s.u !== lvl) continue; const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx*dx + dz*dz; if (!L2) continue; const cs = (dx*ux + dz*uz)/Math.sqrt(L2); if (Math.abs(cs) < 0.6) continue;
      let t = ((p.x - s.ax)*dx + (p.z - s.az)*dz)/L2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(s.ax + dx*t - p.x, s.az + dz*t - p.z); if (d > 8) continue; if (cs < 0) dOpp = Math.min(dOpp, d); else dAl = Math.min(dAl, d); }
    return dOpp < 8 && dOpp < dAl - 1 ? 'bad' : dAl < 8 && dAl <= dOpp + 1 ? 'ok' : null;
  }
  /** contresens franc ? voie du graphe la plus proche (même niveau : sol / pont) tournée à l'opposé de la vitesse du joueur, sans voie jumelle de sens contraire sur la même route */
  check(p, graph, world) {
    const sp = Math.hypot(p.vx, p.vz); if (sp < 3 || p.vf < 3) return false;   // pas en marche arrière, pas à l'arrêt, pas en manœuvre
    const gr = world.ground(p.x, p.z, -1e3) ?? 0, lvl = world.hasDeck(p.x, p.z) && p.y > gr + 3 ? 1 : 0; let ok = (e) => e.level === lvl;
    this._loadOsm(); let a = graph.nearest(p.x, p.z, 6, ok);
    if (!a && !graph.nearest(p.x, p.z, 14, ok)) a = graph.nearest(p.x, p.z, 4);   // rampe / pont dont le niveau du graphe ne correspond pas à l'altitude du joueur : voie très proche d'un autre niveau
    if (!a) return graph.nearest(p.x, p.z, 8) ? false : this._osmState(p, sp, lvl) === 'bad';   // pas de voie du graphe : on se fie directement aux sens uniques OSM
    const lv = a.edge.level; ok = (e) => e.level === lv;
    const h = graph.heading(a.edge, a.i); if ((Math.cos(h)*p.vx + Math.sin(h)*p.vz)/sp > -0.6) return false;   // la voie la plus proche va dans le même sens (ou en travers)
    if (graph.nearest(p.x, p.z, 14, e => ok(e) && e.road === a.edge.road && e.dir !== a.edge.dir)) return false;   // route à double sens : pas un sens interdit
    return this._osmState(p, sp, lv) !== 'ok';   // double chaussée dont le graphe n'a qu'un sens : si une voie OSM de même sens est au moins aussi proche, le joueur est sur la bonne chaussée
  }
  /** à appeler à chaque image ; retourne 'penalite' une fois si le contresens persiste, sinon null. actif = false : à pied / hors conduite */
  update(dt, p, graph, world, actif = true) {
    if (!p || !graph || !world || !actif) { this.t = 0; this.wrong = false; if (this.on) this._show(false); return null; }
    this.cool = Math.max(0, this.cool - dt); this.chk -= dt;
    if (this.chk <= 0) { this.chk = 0.2; this.wrong = this.check(p, graph, world); }
    if (this.wrong) { this.t += dt; this.quiet = 0; } else { this.quiet += dt; if (this.quiet > 0.6) this.t = 0; }
    if (this.t > 0.8) this._show(true); else if (this.quiet > 0.6 && this.on) this._show(false);
    if (this.t > 3 && this.cool <= 0) { this.cool = 10; this.n++; return 'penalite'; }
    return null;
  }
}
