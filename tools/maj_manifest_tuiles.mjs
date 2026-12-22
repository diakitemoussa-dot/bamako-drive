// Recalcule dans data/manifest.json le nombre d'arbres (nt, ntn : nouveaux arbres « tn ») et la taille (bytes) de chaque dalle, et change `v` (paramètre ?v= de chargement : sans lui le navigateur garde les anciennes dalles 24 h).
// Usage : node tools/maj_manifest_tuiles.mjs
import fs from 'fs'; import { fileURLToPath } from 'url';
import { man, readTile, tileFile, D } from './lib_tuiles_arbres.mjs';
let n = 0; for (const m of man.tiles) { const f = tileFile(m.ix, m.iz); if (!fs.existsSync(f)) continue; const t = readTile(m.ix, m.iz); const nt = t.head.nt || 0, ntn = t.head.ntn || 0, bytes = fs.statSync(f).size; if (m.nt !== nt || m.ntn !== ntn || m.bytes !== bytes || m.n !== t.head.n) { m.n = t.head.n; m.nt = nt; if (ntn) m.ntn = ntn; else delete m.ntn; m.bytes = bytes; n++; } }
man.v = Math.max((man.v || 0) + 1, Math.floor(Date.now()/1000)); fs.writeFileSync(fileURLToPath(new URL('manifest.json', D)), JSON.stringify(man));
console.log('dalles mises à jour :', n, '| v =', man.v);
