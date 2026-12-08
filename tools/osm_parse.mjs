// Lit les extraits OSM de Bamako (blosm_data/osm) : voies (tags + nœuds), nœuds étiquetés, relations de restriction.
import fs from 'fs';
const B = 'C:/Users/Kabakoo Apprenant.e/Documents/blosm_data/osm/';
export function readOsm() {
  const nodes = new Map(), ways = new Map(), rels = new Map(), tagged = new Map();
  for (const f of ['map.osm', 'map_extra.osm', 'big/q_00.osm', 'big/q_01.osm']) {
    const lines = fs.readFileSync(B + f, 'utf8').split('\n'); let cur = null;
    for (const L of lines) {
      let m;
      if (/^\s*<node /.test(L)) { const id = /id="(\d+)"/.exec(L)[1], la = /lat="([-\d.]+)"/.exec(L), lo = /lon="([-\d.]+)"/.exec(L); if (la && lo) nodes.set(id, [+la[1], +lo[1]]); cur = /\/>\s*$/.test(L) ? null : { t: 'n', id, tags: {} }; continue; }
      if ((m = /^\s*<way id="(\d+)"/.exec(L))) { cur = { t: 'w', id: m[1], nds: [], tags: {} }; continue; }
      if ((m = /^\s*<relation id="(\d+)"/.exec(L))) { cur = { t: 'r', id: m[1], mem: [], tags: {} }; continue; }
      if (!cur) continue;
      if ((m = /<nd ref="(\d+)"/.exec(L))) { cur.nds.push(m[1]); continue; }
      if ((m = /<member type="(\w+)" ref="(\d+)" role="([^"]*)"/.exec(L))) { cur.mem.push({ type: m[1], ref: m[2], role: m[3] }); continue; }
      if ((m = /<tag k="([^"]*)" v="([^"]*)"/.exec(L))) { cur.tags[m[1]] = m[2]; continue; }
      if (/<\/(node|way|relation)>/.test(L)) { if (cur.t === 'w') ways.set(cur.id, cur); else if (cur.t === 'r') rels.set(cur.id, cur); else if (Object.keys(cur.tags).length) tagged.set(cur.id, cur.tags); cur = null; }
    }
  }
  return { nodes, ways, rels, tagged };
}
