// Arêtes du graphe routier sans goudron (bretelles / rampes dont la route manque dans le modèle) : interdites aux voitures (noCar) par js/graph.js,
// qui lit data/arretes_sans_route.json au chargement. Aucune dalle n'est réexportée ; liste vide ou fichier supprimé = comportement d'origine (réversible).
//   node tools/arretes_sans_route.mjs                       affiche la liste actuelle avec les coordonnées (là où il manque de la route)
//   node tools/arretes_sans_route.mjs audit.json [min]      régénère la liste depuis le résultat de l'audit navigateur (captures_echangeurs/audit_echangeurs.js : copie JSON de A.report(1)) ;
//                                                           ne garde que les arêtes de niveau 1 / pont avec au moins `min` points sans goudron (3 par défaut)
//   node tools/arretes_sans_route.mjs --vider               vide la liste (les voitures y roulent de nouveau)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const F = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'arretes_sans_route.json'), a = process.argv.slice(2);
if (a[0] === '--vider') { fs.writeFileSync(F, '[]\n'); console.log('liste vidée'); process.exit(0); }
if (a[0]) { const min = +a[1] || 3, rep = JSON.parse(fs.readFileSync(a[0], 'utf8')), L = rep.filter(r => (r.niv === 1 || r.pont) && r.sansRoute >= min).map(r => ({ id: r.id, niveau: r.niv, sansGoudron: { exemples: r.exemple, points: r.sansRoute + '/' + r.pts }, raison: 'audit navigateur' }));
  fs.writeFileSync(F, JSON.stringify(L, null, 1) + '\n'); console.log(L.length + ' arêtes écrites'); }
for (const q of JSON.parse(fs.readFileSync(F, 'utf8'))) console.log('arête', q.id, 'niveau', q.niveau, 'début', q.debut, 'fin', q.fin, 'sans goudron', JSON.stringify(q.sansGoudron), '-', q.raison);
