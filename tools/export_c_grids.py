import bpy, numpy as np, time
TILE = 250.0; TX0 = -2400.0; TZ0 = -2800.0; NX = 20; NZ = 22
GH = 2.5; HX = NX*100 + 1; HZ = NZ*100 + 1          # height grid (2.5 m)
GS = 2.0; SX = NX*125; SZ = NZ*125                   # solid grid (2 m)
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
def new_objs(*suffixes): return sorted(o.name for o in bpy.data.objects if o.type == 'MESH' and o.name.endswith(suffixes) and is_new_struct(o)
                                       and not o.hide_viewport and not o.hide_get() and not is_hidden_or_backup(o))
# échangeurs refaits / ponts du Niger : tabliers, talus, culées, remblais = surfaces roulables comme Ponts / Echangeurs ; piles, garde-corps, lampadaires = pas des murs
PASSERELLE = ("Passerelle_",)   # passerelles piétonnes (maj 2026-12-24) : JAMAIS sol roulable (les voitures de la route du dessous ne doivent pas monter dessus)
NEW_DECK = [n for n in new_objs("_Tablier", "_Talus_Murs", "_Culees", "_Remblais") if not n.startswith(PASSERELLE)]
# objets neufs des ponts du Niger dont la chaussée (Bamako_Route_Marquee / Bamako_Asphalte) ne finit pas par _Tablier : Pont_Fahd_Tablier_Photo, _Raccord_*, _Bretelle_*
# (sans eux, la grille h1 du pont Fahd prenait le dessus du caisson Pont_Fahd_Tablier, 30 cm sous le goudron)
DECK_ROAD_MATS = {"Bamako_Route_Marquee", "Bamako_Asphalte"}
NEW_DECK += [o.name for o in bpy.data.objects if o.type == 'MESH' and is_new_struct(o) and o.name not in NEW_DECK and not o.name.startswith(PASSERELLE)
             and not o.hide_viewport and not o.hide_get() and not is_hidden_or_backup(o) and any(m and m.name in DECK_ROAD_MATS for m in o.data.materials)]
# maj 2512b : descente sud du pont des Martyrs (avenue) : accotements / talus de terre (Bords) et terre-plein = sol roulable comme les _Remblais (faces de bordure exclues par DECK_SKIP_MATS)
NEW_DECK += [n for n in ("Pont_Martyrs_Avenue_Sud_Bords", "Pont_Martyrs_Avenue_Sud_TerrePlein") if n in bpy.data.objects and n not in NEW_DECK and not is_hidden_or_backup(bpy.data.objects[n])]
DECK_SKIP_MATS = ("GardeCorps_", "Bamako_Bordure_RB", "PontNiger_", "NIGHT_")   # dans les objets neufs : garde-corps, bordures, lampadaires ne font pas partie du sol roulable
NEW_NOTSOLID = set(NEW_DECK) | set(n for n in new_objs("_Piles", "_GardeCorps", "_Lampadaires") if not n.startswith(PASSERELLE)) | set(new_objs("Passerelle_Republique_Tablier", "Passerelle_Republique_GardeCorps"))   # garde-corps : cercles de export_b ; passerelle : tablier et garde-corps = décor, piles et escaliers = obstacles
# tous les autres objets neufs (Pont_Fahd_Trottoir_Central, Pont_Fahd_Lampadaires_Photo / _Raccord_Nord…) : pas de mur dans la grille solid (bordures -> kerbmask, mâts -> cercles export_b)
NEW_NOTSOLID |= set(o.name for o in bpy.data.objects if o.type == 'MESH' and is_new_struct(o) and not o.name.startswith(PASSERELLE))
print("NEW_DECK:", NEW_DECK); print("passerelle solide :", sorted(o.name for o in bpy.data.objects if o.name.startswith(PASSERELLE) and o.name not in NEW_NOTSOLID))
def tris_of(o, up=True):
    if is_new_struct(o) and o.name in NEW_DECK and any(m and m.name.startswith(DECK_SKIP_MATS) for m in o.data.materials):
        me = o.data; me.calc_loop_triangles(); nt = len(me.loop_triangles); mi = np.empty(nt, np.int32); me.loop_triangles.foreach_get("material_index", mi)
        bad = np.array([bool(m and m.name.startswith(DECK_SKIP_MATS)) for m in me.materials] or [False]); keep = ~bad[mi] if nt else np.zeros(0, bool)
        T = _tris_all(o, up=False)[keep]
        if up and len(T):
            e1 = T[:, 1] - T[:, 0]; e2 = T[:, 2] - T[:, 0]; ny = e1[:, 2]*e2[:, 0] - e1[:, 0]*e2[:, 2]; T = T[ny > 1e-6]
        return T
    return _tris_all(o, up)
def _tris_all(o, up=True):
    me = o.data; me.calc_loop_triangles(); nt = len(me.loop_triangles)
    if nt == 0: return np.zeros((0, 3, 3), np.float32)
    tv = np.empty(nt*3, np.int32); me.loop_triangles.foreach_get("vertices", tv); tv = tv.reshape(-1, 3)
    co = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    M = np.array(o.matrix_world); co = co @ M[:3, :3].T + M[:3, 3]; P = co[tv]; T = np.stack([P[..., 0], P[..., 2], -P[..., 1]], axis=-1)
    if up:
        e1 = T[:, 1] - T[:, 0]; e2 = T[:, 2] - T[:, 0]; ny = e1[:, 2]*e2[:, 0] - e1[:, 0]*e2[:, 2]
        T = T[ny > 0.05*np.abs(ny).max()] if False else T[np.abs(ny) > 1e-6][ny[np.abs(ny) > 1e-6] > 0]
    return T
def raster(T, x0, z0, cell, nx, nz, fn):
    """call fn(ix, iz, y) for every grid sample covered by each triangle (barycentric y)"""
    for t in T:
        xs = t[:, 0]; zs = t[:, 2]
        i0 = max(int(np.ceil((xs.min() - x0)/cell)), 0); i1 = min(int(np.floor((xs.max() - x0)/cell)), nx - 1)
        j0 = max(int(np.ceil((zs.min() - z0)/cell)), 0); j1 = min(int(np.floor((zs.max() - z0)/cell)), nz - 1)
        if i1 < i0 or j1 < j0: continue
        gx, gz = np.meshgrid(np.arange(i0, i1 + 1), np.arange(j0, j1 + 1), indexing="ij"); px = x0 + gx*cell; pz = z0 + gz*cell
        d = (t[1, 2] - t[2, 2])*(t[0, 0] - t[2, 0]) + (t[2, 0] - t[1, 0])*(t[0, 2] - t[2, 2])
        if abs(d) < 1e-9: continue
        a = ((t[1, 2] - t[2, 2])*(px - t[2, 0]) + (t[2, 0] - t[1, 0])*(pz - t[2, 2]))/d
        b = ((t[2, 2] - t[0, 2])*(px - t[2, 0]) + (t[0, 0] - t[2, 0])*(pz - t[2, 2]))/d; c = 1 - a - b
        m = (a >= -1e-4) & (b >= -1e-4) & (c >= -1e-4)
        if m.any(): fn(gx[m], gz[m], a[m]*t[0, 1] + b[m]*t[1, 1] + c[m]*t[2, 1])
t0 = time.time(); NEG = -1e9
terr = np.full((HX, HZ), NEG, np.float32)
def f_terr(ix, iz, y): terr[ix, iz] = np.maximum(terr[ix, iz], y)
for nm in ("Terrain", "Fleuve_Berges"):
    o = bpy.data.objects.get(nm)
    if o: raster(tris_of(o), TX0, TZ0, GH, HX, HZ, f_terr)
hole = terr < -1e8; print("terrain raster:", round(time.time() - t0, 1), "s | empty samples:", int(hole.sum()))
for _ in range(60):                                # fill the few holes from their neighbours
    if not hole.any(): break
    pad = np.pad(np.where(hole, np.nan, terr), 1, constant_values=np.nan)
    nb = np.stack([pad[:-2, 1:-1], pad[2:, 1:-1], pad[1:-1, :-2], pad[1:-1, 2:]]); avg = np.nanmean(np.where(np.isnan(nb), np.nan, nb), axis=0)
    fill = hole & ~np.isnan(avg); terr[fill] = avg[fill]; hole = terr < -1e8
terr[hole] = 8.0
h0 = terr.copy(); h1 = np.full((HX, HZ), NEG, np.float32)
def f_deck(ix, iz, y):
    low = y <= terr[ix, iz] + 3.2
    if low.any(): h0[ix[low], iz[low]] = np.maximum(h0[ix[low], iz[low]], y[low])
    hi = y > terr[ix, iz] + 0.6                      # ramps are in BOTH layers so the car never loses its deck on the way up
    if hi.any(): h1[ix[hi], iz[hi]] = np.maximum(h1[ix[hi], iz[hi]], y[hi])
for nm in ["Routes", "Terre_pleins", "Ponts", "Ponts_Rampes", "Ronds_Points", "Echangeurs"] + NEW_DECK:
    o = bpy.data.objects.get(nm)
    if o:
        T = tris_of(o)
        if nm in ("Terre_pleins", "Ronds_Points"):                       # only the paved / walkable parts
            pass
        raster(T, TX0, TZ0, GH, HX, HZ, f_deck); print(nm, len(T), "tris |", round(time.time() - t0, 1), "s")
print("level-1 samples:", int((h1 > -1e8).sum()))
# ---- solid grid
solid = np.zeros((SX, SZ), bool)
def terr_at(ix, iz): return terr[np.minimum((ix*GS/GH + 0.5).astype(np.int32), HX - 1), np.minimum((iz*GS/GH + 0.5).astype(np.int32), HZ - 1)]
def f_solid(ix, iz, y):
    m = y - terr_at(ix, iz) > 2.2
    if m.any(): solid[ix[m], iz[m]] = True
NOTSOLID = {"Icosphere", "Ponts_Marquages", "Terrain", "Routes", "Marquages", "Bordures_RB", "Terre_pleins", "Terre_pleins.001", "Bordures_Milieu", "Parcs", "Ponts", "Ponts_Rampes", "Echangeurs", "Ronds_Points", "Lampadaires", "Ponts_Equipements", "Feux_Structure", "Passages_Pietons", "Panneaux",
            "Fleuve_Niger", "Fleuve_Berges", "Cite_Jardins", "Memorial_Jardins", "Cite_Cloture_Trait", "Batiments_Remplissage_dummy", "Bande_Pietonne", "Bornes_RB_ligne"} | NEW_NOTSOLID   # maj bornes : bande piétonne en goudron + talus = jamais un mur
# maj 2512b : clôtures neuves (Hôtel de l'Amitié, Mémorial Modibo Keïta) et poteaux de la passerelle de l'avenue sud des Martyrs : obstacles sur toute leur emprise
# (même méthode que Cite_Cloture_Trait, plus bas), SAUF les faces des portails (matériau Clot_Portail) qui laissent passer
OBST_FACES = {"Cloture_HotelAmitie": ("Clot_Muret", "Clot_Pilier", "Clot_Grille"), "Cloture_MemorialModiboKeita": ("Clot_Muret", "Clot_Pilier", "Clot_Grille"),
              "Pont_Martyrs_Avenue_Sud_Passerelle": ("Bamako_Poteau",)}
NOTSOLID |= set(OBST_FACES)
nb = 0
for o in bpy.data.objects:
    if o.type != 'MESH' or o.hide_viewport or not len(o.data.polygons): continue
    n = o.name
    if n in NOTSOLID or n.startswith(("V0", "P0", "TL_", "Terrain_envelope", "Arbres_", "Foret_", "CICB_Arbres", "Memorial_Palmiers", "Clo_", "Dir_")) or n.endswith(("_ax", "_leg")): continue   # maj 2712 : murs Clo_* (collection Clotures) jamais dans la grille 2 m ; leur collision = objmask (0,5 m)
    if any(c.name == "Trafic_Anime" for c in o.users_collection): continue
    if o.hide_get() or is_hidden_or_backup(o): continue
    raster(tris_of(o), TX0, TZ0, GS, SX, SZ, f_solid); nb += 1
riv = bpy.data.objects["Fleuve_Niger"]
water = np.zeros((SX, SZ), bool); roadlow = np.zeros((SX, SZ), bool)
def f_water(ix, iz, y): water[ix, iz] = True
raster(tris_of(riv), TX0, TZ0, GS, SX, SZ, f_water)
def f_roadlow(ix, iz, y):
    m = y <= terr_at(ix, iz) + 3.6
    if m.any(): roadlow[ix[m], iz[m]] = True
for nm in ["Routes", "Ponts", "Ponts_Rampes", "Echangeurs"] + NEW_DECK:
    o = bpy.data.objects.get(nm)
    if o: raster(tris_of(o), TX0, TZ0, GS, SX, SZ, f_roadlow)
rl = roadlow.copy()
for dx in (-1, 0, 1):
    for dz in (-1, 0, 1): rl |= np.roll(np.roll(roadlow, dx, 0), dz, 1)
solid |= (water & ~rl)
fence = bpy.data.objects.get("Cite_Cloture_Trait")
if fence:
    me = fence.data; me.calc_loop_triangles(); co = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3); tv = np.empty(len(me.loop_triangles)*3, np.int32); me.loop_triangles.foreach_get("vertices", tv); tv = tv.reshape(-1, 3); nf = 0
    for t in co[tv]:
        for a in np.linspace(0, 1, 6):
            for b in np.linspace(0, 1 - a, max(2, int(6*(1 - a)) + 1)):
                p = t[0] + a*(t[1] - t[0]) + b*(t[2] - t[0]); ix = int((p[0] - TX0)/GS); iz = int((-p[1] - TZ0)/GS)
                if 0 <= ix < SX and 0 <= iz < SZ and not roadlow[ix, iz]: solid[ix, iz] = True; nf += 1
    print("fence solid samples:", nf)
for on_, mats_ in OBST_FACES.items():
    o_ = bpy.data.objects.get(on_)
    if o_ is None or o_.hide_viewport or o_.hide_get() or is_hidden_or_backup(o_): continue
    me = o_.data; me.calc_loop_triangles(); nt_ = len(me.loop_triangles)
    co = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3); M_ = np.array(o_.matrix_world); co = co @ M_[:3, :3].T + M_[:3, 3]
    tv = np.empty(nt_*3, np.int32); me.loop_triangles.foreach_get("vertices", tv); tv = tv.reshape(-1, 3); mi_ = np.empty(nt_, np.int32); me.loop_triangles.foreach_get("material_index", mi_)
    okm = np.array([bool(m and m.name in mats_) for m in me.materials] or [False]); nf = 0
    for t in co[tv[okm[mi_]]]:
        L_ = max(np.linalg.norm(t[1] - t[0]), np.linalg.norm(t[2] - t[0]), 1.0); k_ = int(min(40, np.ceil(L_/0.7)))
        for a in np.linspace(0, 1, k_ + 1):
            for b in np.linspace(0, 1 - a, max(2, int(k_*(1 - a)) + 1)):
                p = t[0] + a*(t[1] - t[0]) + b*(t[2] - t[0]); ix = int((p[0] - TX0)/GS); iz = int((-p[1] - TZ0)/GS)
                if 0 <= ix < SX and 0 <= iz < SZ and not roadlow[ix, iz]: solid[ix, iz] = True; nf += 1
    print("obstacle", on_, "cases:", nf)
# couloir libre le long des voies au sol (réseau du jeu) : jamais de mur invisible à moins de 1 m de l'axe d'une voie
import json, gzip, struct
try:
    G_ = json.load(open("C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/graph.json")); rb_ = gzip.decompress(open("C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/graph_pts.bin.gz", "rb").read())
    np_ = struct.unpack("<I", rb_[:4])[0]; P_ = np.frombuffer(rb_[4:4 + np_*8], np.float32).reshape(-1, 2); carved = 0
    for e_ in G_["edges"]:
        if e_[8] < 1 or e_[9] != 0: continue
        pts_ = P_[e_[13]:e_[13] + e_[14]]
        for a_, b_ in zip(pts_[:-1], pts_[1:]):
            k_ = max(1, int(np.hypot(*(b_ - a_))/1.0))
            for t_ in np.linspace(0, 1, k_ + 1):
                x_, z_ = a_ + (b_ - a_)*t_
                for ox_ in (-1.0, 0.0, 1.0):
                    for oz_ in (-1.0, 0.0, 1.0):
                        ix_ = int((x_ + ox_ - TX0)/GS); iz_ = int((z_ + oz_ - TZ0)/GS)
                        if 0 <= ix_ < SX and 0 <= iz_ < SZ and solid[ix_, iz_]: solid[ix_, iz_] = False; carved += 1
    print("cellules dégagées le long des voies:", carved)
except Exception as ex_: print("couloir des voies non calculé:", ex_)
print("solid objects:", nb, "| solid cells:", int(solid.sum()), "of", solid.size, "|", round(time.time() - t0, 1), "s")
bpy.app.driver_namespace["game_grids"] = {"h0": h0, "h1": h1, "solid": solid}
