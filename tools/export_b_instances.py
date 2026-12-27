import bpy, numpy as np, collections
TILE = 250.0; TX0 = -2400.0; TZ0 = -2800.0; NX = 20; NZ = 22
# ---- filtre des objets cachés (inspection 2026-12-24) : même règle que export_a_meshes.py
HIDDEN_COLS = {"Echangeurs_anciens", "Ponts_Niger_anciens", "Inspection_retires"}
NEW_STRUCT_COLS = {"Echangeurs_refaits", "Ponts_Niger"}
def hidden_collections():
    out = set(HIDDEN_COLS)
    def walk(lc, up):
        h = up or lc.exclude or lc.hide_viewport or lc.collection.hide_viewport
        if h: out.add(lc.collection.name)
        for ch in lc.children: walk(ch, h)
    walk(bpy.context.view_layer.layer_collection, False)
    return out
HIDDEN = hidden_collections()
def is_hidden_or_backup(o):
    cs = o.users_collection
    if any(c.name in HIDDEN_COLS for c in cs) or (cs and all(c.name in HIDDEN for c in cs)): return True
    n = o.name; dn = o.data.name if o.data is not None else ""
    return "_avant_" in n or "_avant_" in dn or "_ancien" in n or n.startswith("Ancien_") or "_v1_barreaux" in n or "_v2_coupures" in n
def is_new_struct(o): return any(c.name in NEW_STRUCT_COLS for c in o.users_collection)
def visible_mesh(o): return o is not None and o.type == 'MESH' and not o.hide_viewport and not o.hide_get() and not is_hidden_or_backup(o)
# lampadaires : objet Lampadaires + lampadaires des ponts du Niger (Pont_*_Lampadaires, collection Ponts_Niger)
LAMP_OBJS = ["Lampadaires"] + sorted(o.name for o in bpy.data.objects if "_Lampadaires" in o.name and is_new_struct(o) and visible_mesh(o))   # maj 2412 : aussi Pont_Fahd_Lampadaires_Photo / _Raccord_Nord (mâts bleus de la photo)
def islands(me):
    n = len(me.vertices); parent = np.arange(n)
    ev = np.empty(len(me.edges)*2, np.int64); me.edges.foreach_get("vertices", ev); ev = ev.reshape(-1, 2)
    def find(a):
        while parent[a] != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for a, b in ev:
        ra, rb = find(a), find(b)
        if ra != rb: parent[rb] = ra
    roots = np.array([find(i) for i in range(n)]); order = np.argsort(roots, kind="stable"); cuts = np.nonzero(np.diff(roots[order]))[0] + 1
    return np.split(order, cuts)
trees = []     # x, y(base), z, trunkH, crownH, crownR  (three coords)
for o in bpy.data.objects:
    if o.type != 'MESH' or o.hide_viewport or not o.name.startswith(("Arbres_", "Foret_", "CICB_Arbres", "Memorial_Palmiers")) or not len(o.data.vertices): continue
    if is_hidden_or_backup(o): continue
    me = o.data; T = np.array(o.matrix_world.translation)
    co = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3) + T
    gs = islands(me); crowns = []; trunks = []
    for g in gs:
        P = co[g]
        if len(g) == 6 and (P[:, 2].max() - P[:, 2].min()) < 4.0 and np.ptp(P[:, 0]) < 0.8: trunks.append((P[:, 0].mean(), P[:, 1].mean(), P[:, 2].min(), P[:, 2].max()))
        elif len(g) >= 6: crowns.append((P[:, 0].mean(), P[:, 1].mean(), P[:, 2].min(), P[:, 2].max(), max(np.ptp(P[:, 0]), np.ptp(P[:, 1]))/2))
    if not crowns: continue
    from collections import defaultdict
    grid = defaultdict(list)
    for t in trunks: grid[(int(t[0]//2), int(t[1]//2))].append(t)
    for c in crowns:
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for t in grid.get((int(c[0]//2) + dx, int(c[1]//2) + dy), ()):
                    d = (t[0] - c[0])**2 + (t[1] - c[1])**2
                    if d < 0.5 and (best is None or d < best[0]): best = (d, t)
        base = best[1][2] if best else c[2] - 2.1
        trees.append((c[0], base - 0.05, -c[1], max(0.8, c[2] + 0.5 - base), max(1.5, c[3] - c[2]), max(0.8, c[4])))
trees = np.array(trees, np.float32)
print("trees:", len(trees), "| mean trunk", round(float(trees[:, 3].mean()), 2), "crown h", round(float(trees[:, 4].mean()), 2), "r", round(float(trees[:, 5].mean()), 2))
# ---- lamp heads (emissive faces of the street lamps)
lamps = []
for nm in LAMP_OBJS:
    o = bpy.data.objects.get(nm)
    if not visible_mesh(o): continue
    me = o.data; idx = [i for i, m in enumerate(me.materials) if m is not None and m.name == "NIGHT_Lampadaire"]
    if not idx: continue
    mi = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("material_index", mi); sel = np.nonzero(np.isin(mi, idx))[0]
    cen = np.empty(len(me.polygons)*3, np.float32); me.polygons.foreach_get("center", cen); cen = cen.reshape(-1, 3)[sel]
    seen = set()
    for c in cen:
        k = (int(c[0]/1.6), int(c[1]/1.6), int(c[2]/1.0))
        if k in seen: continue
        seen.add(k); lamps.append((c[0], c[2], -c[1]))
lamps = np.array(lamps, np.float32); print("lamp heads:", len(lamps))
bpy.app.driver_namespace["game_trees"] = trees; bpy.app.driver_namespace["game_lamps"] = lamps

# ---- colliders: thin vertical poles (street lamps, bridge lamps) -> circles [x, z, r, y0, y1] in three coordinates
cols = []
for nm in LAMP_OBJS:
    o = bpy.data.objects.get(nm)
    if not visible_mesh(o) or not len(o.data.vertices): continue
    me = o.data; T = np.array(o.matrix_world.translation); co = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3) + T
    for g in islands(me):
        P = co[g]; sx, sy, sz = np.ptp(P[:, 0]), np.ptp(P[:, 1]), np.ptp(P[:, 2])
        if sz > 6.0 and sx < 0.9 and sy < 0.9: cols.append((float(P[:, 0].mean()), float(-P[:, 1].mean()), float(max(sx, sy)*0.5 + 0.1), float(P[:, 2].min()), float(P[:, 2].max())))
cols = np.array(cols, np.float32); bpy.app.driver_namespace["game_cols"] = cols; NPOLE = len(cols)   # nombre de mâts (avant : 447 écrit en dur plus bas)
print("pole colliders:", len(cols))

# ---- bridge railings: steel rails -> rows of circles (r 0.5) every 1.4 m, so the car stays on the bridge
rails = []; seen_r = set()
for nm in ("Ponts", "Ponts_Rampes"):
    o = bpy.data.objects.get(nm)
    if not visible_mesh(o) or not len(o.data.vertices): continue
    me = o.data; mats = [m.name if m else "" for m in me.materials]; wi = [i for i, n in enumerate(mats) if n == "Pont_Acier"]
    if not wi: continue
    T = np.array(o.matrix_world.translation); co = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3) + T
    mi = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("material_index", mi); keepv = set()
    for p, m in zip(me.polygons, mi):
        if m in wi: keepv.update(p.vertices)
    for g in islands(me):
        if not keepv.intersection(g.tolist()[:3]): continue
        P = co[g]; xy = P[:, :2]; c = xy.mean(0); u, s, vt = np.linalg.svd(xy - c, full_matrices=False); ax = vt[0]; ext = (xy - c) @ ax; L = ext.max() - ext.min()
        if L < 1.5 or np.ptp(P[:, 2]) > 0.2: continue
        n = max(2, int(L/1.4) + 1)
        for k in range(n):
            q = c + ax*(ext.min() + (ext.max() - ext.min())*k/(n - 1)); key = (round(float(q[0])/0.7), round(float(q[1])/0.7))
            if key in seen_r: continue
            seen_r.add(key); rails.append((float(q[0]), float(-q[1]), 0.5, float(P[:, 2].min()) - 1.2, float(P[:, 2].max())))
# garde-corps neufs (Echangeur_*_GardeCorps, Pont_*_GardeCorps : tubes galva GardeCorps_Galva) : courbes et en pente, donc un cercle par case de 1,4 m
# et par tranche de 3 m de hauteur (un garde-corps de tablier ne bloque pas la route qui passe dessous)
nr0 = len(rails)
for o in bpy.data.objects:
    if not (o.name.endswith("_GardeCorps") and is_new_struct(o) and visible_mesh(o)): continue
    me = o.data; wi = [i for i, m in enumerate(me.materials) if m is not None and m.name == "GardeCorps_Galva"]
    if not wi: continue
    mi = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("material_index", mi)
    pv = np.empty(len(me.loops), np.int32); me.loops.foreach_get("vertex_index", pv)
    ls = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("loop_start", ls); lt = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("loop_total", lt)
    keep = np.isin(mi, wi); vid = np.unique(np.concatenate([pv[s:s + t] for s, t in zip(ls[keep], lt[keep])])) if keep.any() else np.zeros(0, np.int64)
    co = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)[vid]
    M = np.array(o.matrix_world); co = co @ M[:3, :3].T + M[:3, 3]
    buck = {}
    for p in co: buck.setdefault((round(float(p[0])/1.4), round(float(p[1])/1.4), int(p[2]//3.0)), []).append(p)
    for k, ps in buck.items():
        P = np.array(ps); key = (round(float(P[:, 0].mean())/0.7), round(float(P[:, 1].mean())/0.7), k[2])
        if key in seen_r: continue
        seen_r.add(key); rails.append((float(P[:, 0].mean()), float(-P[:, 1].mean()), 0.5, float(P[:, 2].min()) - 1.2, float(P[:, 2].max())))
print("new railing circles (Echangeurs_refaits / Ponts_Niger):", len(rails) - nr0)
rails = np.array(rails, np.float32).reshape(-1, 5); cols = bpy.app.driver_namespace["game_cols"][:NPOLE]
cols = np.concatenate([cols, rails]) if len(rails) else cols; bpy.app.driver_namespace["game_cols"] = cols
print("bridge railing circles:", len(rails), "| total colliders:", len(cols))
