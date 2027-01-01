// Carnet de Bamako : découverte libre des monuments (data/monuments.json).
// Le joueur roule où il veut ; en passant près d'un monument (à pied, ou en voiture à moins de 30 km/h), il le découvre :
// message, +500 F, petite fiche (non bloquante) et tampon dans le carnet (localStorage « bd_carnet »). Pas de mission, pas de touche nouvelle.
// Texte d'une fiche affiché seulement si statut = "valide" (ou avec ?brouillon) : les textes doivent être relus avant publication.
import { readPad } from './input.js';

const KEY = 'bd_carnet', REWARD = 500, SLOW = 30/3.6, CHECK = 0.25;
const BROUILLON = new URLSearchParams(location.search).has('brouillon');
const fmtF = v => Math.round(v).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ') + ' F';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const CSS = `
#dcCard { position:fixed; left:50%; top:calc(88px + var(--safe-t, 0px)); transform:translateX(-50%) translateY(-14px); z-index:9; width:min(92vw, 460px); background:var(--panel); border:2px solid var(--gold); border-radius:20px; padding:12px 14px 12px; box-shadow:0 10px 30px rgba(0,0,0,.45); color:var(--cream); opacity:0; pointer-events:none; transition:opacity .25s, transform .25s; }
#dcCard.on { opacity:1; pointer-events:auto; transform:translateX(-50%); }
#dcCard .k { font-family:Rubik, Lato, sans-serif; font-weight:700; font-size:12px; color:var(--gold); letter-spacing:.04em; text-transform:uppercase; }
#dcCard h3 { margin:2px 0 6px; font-family:Rubik, Lato, sans-serif; font-size:19px; color:var(--cream); }
#dcCard p { margin:0 0 6px; font-size:14px; line-height:1.35; } #dcCard p.dim, #dcBook p.dim { color:var(--lilac); font-size:12px; }
#dcCard .row { display:flex; gap:8px; align-items:center; justify-content:space-between; }
#dcCard button, #dcBook button { background:rgba(248,243,234,.12); border:2px solid var(--lilac); border-radius:14px; color:var(--cream); padding:7px 14px; font-family:Rubik, Lato, sans-serif; font-weight:700; font-size:14px; cursor:pointer; touch-action:manipulation; }
#dcBook { display:none; max-width:min(94vw, 560px); max-height:86vh; overflow:auto; touch-action:pan-y; background:var(--panel); border:2px solid var(--gold); border-radius:22px; padding:16px 18px; color:var(--cream); }
#pause.dcOpen .panel { display:none; } #pause.dcOpen #dcBook { display:block; }
#pause #dcBook h2 { margin:0 0 4px; font-family:Rubik, Lato, sans-serif; color:var(--gold) !important; -webkit-text-stroke:0; font-size:24px; }
#dcBook .it { border-top:1px solid rgba(195,165,199,.35); padding:8px 0; } #dcBook .it b { font-family:Rubik, Lato, sans-serif; }
#dcBook .it.no b { color:var(--lilac); } #dcBook .it p { margin:4px 0 0; font-size:14px; line-height:1.35; }
#dcBook .tag { display:inline-block; margin-left:6px; padding:1px 8px; border-radius:10px; background:rgba(249,213,139,.18); color:var(--gold); font-size:11px; font-weight:700; }
@media (max-height:520px) { #dcCard { top:calc(62px + var(--safe-t, 0px)); padding:8px 12px; } #dcCard h3 { font-size:16px; margin:0 0 4px; } #dcCard p { font-size:13px; } }
`;

export class Decouverte {
  /** deps : { toast(msg, kind, t), getCash() -> MissionUI|null (argent partagé « bd_cash »), getAudio() -> AudioContext|null } */
  constructor(deps) {
    this.d = deps; this.list = []; this.found = {}; this.t = 0; this.cardT = 0; this._pp = false;
    try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); if (s && s.v === 1 && s.m) this.found = s.m; } catch { /* carnet illisible : on repart de zéro */ }
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.card = document.createElement('div'); this.card.id = 'dcCard'; document.body.appendChild(this.card);
    this.card.addEventListener('click', e => { if (e.target.closest('[data-close]')) this.hideCard(); });
    this.ready = fetch('data/monuments.json').then(r => r.json()).then(j => { this.list = (j.monuments || []).filter(m => Number.isFinite(m.x) && Number.isFinite(m.z)); this._mountPause(); })
      .catch(e => { console.warn('Carnet de Bamako : data/monuments.json indisponible', e); });
    addEventListener('keydown', e => { if (this.card.classList.contains('on') && e.code === 'Enter') this.hideCard(); });
    this._padLoop();
  }
  get count() { return this.list.filter(m => this.found[m.id]).length; }
  _save() { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, m: this.found })); } catch { /* stockage plein ou interdit */ } }
  _showText(m) { return !!m.texte && (m.statut === 'valide' || BROUILLON); }

  /** appelé à chaque image pendant la partie : x, z = joueur (ou piéton), speed en m/s, onFoot = à pied */
  update(dt, x, z, speed, onFoot) {
    if (this.cardT > 0 && (this.cardT -= dt) <= 0) this.hideCard();
    if ((this.t -= dt) > 0 || !this.list.length) return; this.t = CHECK;
    if (!onFoot && Math.abs(speed) > SLOW) return;
    for (const m of this.list) { if (this.found[m.id]) continue; const r = m.rayon || 45; if ((m.x - x)**2 + (m.z - z)**2 < r*r) { this.discover(m); break; } }
  }
  discover(m) {
    this.found[m.id] = Math.floor(Date.now()/1000); this._save();
    const cash = this.d.getCash && this.d.getCash(); if (cash) cash.setCash(cash.cash + REWARD);
    this._ding(); this._updatePauseBtn();   // pas de toast en plus : la fiche dit déjà tout (et le toast la chevauchait)
    // cinématique (js/cinematique.js, branchée par main.js) : la fiche s'affiche pendant le tour de caméra, en bas de l'écran, puis remonte à sa place
    // la balade dure tant que la fiche est ouverte : OK (ou Entrée / ✕ manette) ferme la fiche et arrête la caméra
    const stop = this.d.cinema ? this.d.cinema(m, () => this.card.classList.remove('cine')) : null;
    this.showCard(m); if (stop) { this.card.classList.add('cine'); this.cardT = 1e9; this._cineStop = stop; }
  }
  showCard(m) {
    const n = this.count, tot = this.list.length;
    this.card.innerHTML = `<div class="k">📖 Carnet de Bamako · ${n} / ${tot}${m.theme ? ' · ' + esc(m.theme) : ''}</div><h3>${esc(m.nom)}</h3>`
      + (this._showText(m) ? `<p>${esc(m.texte)}</p>` + (m.texte_bm ? `<p><i>${esc(m.texte_bm)}</i></p>` : '') + (m.source ? `<p class="dim">Source : ${esc(m.source)}${m.statut !== 'valide' ? ' · brouillon, à vérifier' : ''}</p>` : '')
        : `<p class="dim">L'histoire de ce lieu arrive bientôt dans le carnet (texte en cours de vérification).</p>`)
      + `<div class="row"><p class="dim">+${fmtF(REWARD)} · relis ton carnet dans le menu Pause</p><button data-close>OK</button></div>`;
    this.card.classList.add('on'); this.cardT = this._showText(m) ? 16 : 7;
  }
  hideCard() { this.card.classList.remove('on', 'cine'); this.cardT = 0; const f = this._cineStop; this._cineStop = null; if (f) f(); }
  /** manette : ✕ (A) ferme la fiche */
  _padLoop() {
    requestAnimationFrame(() => this._padLoop());
    const gp = this.card.classList.contains('on') ? readPad() : null, b = !!(gp && gp.buttons[0] && gp.buttons[0].pressed);
    if (b && !this._pp) this.hideCard(); this._pp = b;
  }
  _ding() {
    const c = this.d.getAudio && this.d.getAudio(); if (!c) return;
    try { const t0 = c.currentTime; [[660, 0], [990, 0.12]].forEach(([f, dt]) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.18, t0 + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.35); o.connect(g).connect(c.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.4); }); } catch { /* son facultatif */ }
  }

  // ---------- carnet (dans le menu Pause) ----------
  _mountPause() {
    const pause = document.getElementById('pause'), panel = pause && pause.querySelector('.panel'); if (!panel || this.btn) return;
    this.btn = document.createElement('button'); this.btn.id = 'dcOpen'; panel.insertBefore(this.btn, document.getElementById('resume').nextSibling); this._updatePauseBtn();
    this.book = document.createElement('div'); this.book.id = 'dcBook'; pause.appendChild(this.book);
    this.btn.onclick = () => this.openBook();
    this.book.addEventListener('click', e => { if (e.target.closest('[data-back]')) this.closeBook(); });
    new MutationObserver(() => { if (pause.classList.contains('hidden')) this.closeBook(); }).observe(pause, { attributes: true, attributeFilter: ['class'] });
  }
  _updatePauseBtn() { if (this.btn) this.btn.textContent = `📖 Carnet de Bamako (${this.count} / ${this.list.length})`; }
  openBook() {
    const items = this.list.map(m => { const f = this.found[m.id];
      return f ? `<div class="it"><b>✓ ${esc(m.nom)}</b>${m.theme ? `<span class="tag">${esc(m.theme)}</span>` : ''}` + (this._showText(m) ? `<p>${esc(m.texte)}</p>` : `<p class="dim">Texte en cours de vérification.</p>`) + `</div>`
        : `<div class="it no"><b>？ Monument à découvrir</b>${m.theme ? `<span class="tag">${esc(m.theme)}</span>` : ''}<p class="dim">Roule dans Bamako : il est marqué « ? » sur la carte.</p></div>`; }).join('');
    this.book.innerHTML = `<h2>📖 Carnet de Bamako</h2><p class="dim">${this.count} / ${this.list.length} monuments découverts. Approche-toi d'un « ? » de la carte, doucement ou à pied.</p>${items}<p><button data-back class="back">← Retour</button></p>`;
    document.getElementById('pause').classList.add('dcOpen'); this.book.scrollTop = 0;
  }
  closeBook() { const p = document.getElementById('pause'); if (p) p.classList.remove('dcOpen'); }
  get bookOpen() { const p = document.getElementById('pause'); return !!p && p.classList.contains('dcOpen'); }

  // ---------- cartes ----------
  _mark(g, sx, sy, r, done) {
    g.beginPath(); g.arc(sx, sy, r, 0, 7); g.fillStyle = done ? '#7BC47F' : '#F9D58B'; g.fill(); g.lineWidth = Math.max(1.5, r*0.28); g.strokeStyle = '#55415D'; g.stroke();
    g.fillStyle = '#55415D'; g.font = `900 ${Math.round(r*1.35)}px Lato, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(done ? '✓' : '?', sx, sy + r*0.08); g.textAlign = 'left';
  }
  /** mini-carte : le repère est déjà centré sur le joueur (même convention que Missions.drawMini) */
  drawMini(g, sc, px, pz, yaw) {   // yaw : la mini-carte tourne avec le joueur ; on contre-tourne le repère pour garder « ? » lisible
    for (const m of this.list) { const dx = (m.x - px)/sc, dz = (m.z - pz)/sc; if (dx*dx + dz*dz > 260*260) continue; g.save(); g.translate(dx, dz); g.rotate(yaw + Math.PI/2); this._mark(g, 0, 0, 7, !!this.found[m.id]); g.restore(); }
  }
  /** grande carte : S(x, z) -> pixels, d = densité de pixels */
  drawBig(g, S, d) { for (const m of this.list) { const [sx, sy] = S(m.x, m.z); this._mark(g, sx, sy, 8*d, !!this.found[m.id]); } }
}
