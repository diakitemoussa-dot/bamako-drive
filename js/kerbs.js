// Collision avec les bordures (trottoirs, terre-pleins) : masque 0,5 m généré par tools/make_kerbmask.mjs (data/kerbmask.bin.gz).
// hit(x, z) = vrai si la case contient une bordure posée au sol ; player._collides s'en sert pour empêcher la voiture de monter sur une bordure.
import { gunzipSync } from 'fflate';
import { murHit } from './murs.js';
function load(url, set) { fetch(url).then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => {
  const raw = gunzipSync(new Uint8Array(b)), dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  set({ x0: dv.getInt32(0, true), z0: dv.getInt32(4, true), w: dv.getInt32(8, true), h: dv.getInt32(12, true), bits: raw.subarray(16) });
}).catch(() => {}); }
const get = (m, x, z) => { if (!m) return false; const ix = Math.floor((x - m.x0) * 2), iz = Math.floor((z - m.z0) * 2); if (ix < 0 || iz < 0 || ix >= m.w || iz >= m.h) return false; const k = iz*m.w + ix; return ((m.bits[k >> 3] >> (7 - (k & 7))) & 1) === 1; };
export class Kerbs {
  constructor() { this.ready = false; this.m = null; this.o = null; load('data/kerbmask.bin.gz', m => { this.m = m; this.ready = true; }); load('data/objmask.bin.gz', m => { this.o = m; }); }
  hit(x, z) { return get(this.m, x, z); }    // bordure basse (franchissable : la voiture monte dessus)
  big(x, z) { return get(this.o, x, z) || murHit(x, z); }    // gros objet (mur, clôture, pilier : bloque la voiture) ; + murs de clôture de js/murs.js (masque 0,5 m par dalle)
}
