import bpy, numpy as np, json, gzip, os, struct
TILE = 250.0; TX0 = -2400.0; TZ0 = -2800.0; NX = 20; NZ = 22; QS = 0.02
OUT = "C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/data/tiles/"; os.makedirs(OUT, exist_ok=True)
cols = bpy.app.driver_namespace["game_cols"]; tiles = bpy.app.driver_namespace["game_tiles"]; trees = bpy.app.driver_namespace["game_trees"]; lamps = bpy.app.driver_namespace["game_lamps"]; G = bpy.app.driver_namespace["game_grids"]
h0, h1, solid = G["h0"], G["h1"], G["solid"]
def tile_of(x, z): return np.floor((x - TX0)/TILE).astype(np.int32), np.floor((z - TZ0)/TILE).astype(np.int32)
tix, tiz = tile_of(trees[:, 0], trees[:, 2]); tree_by = {}
for i in range(len(trees)): tree_by.setdefault((int(tix[i]), int(tiz[i])), []).append(i)
cix, ciz = tile_of(cols[:, 0], cols[:, 1]); col_by = {}
for i in range(len(cols)): col_by.setdefault((int(cix[i]), int(ciz[i])), []).append(i)
lix, liz = tile_of(lamps[:, 0], lamps[:, 2]); lamp_by = {}
for i in range(len(lamps)): lamp_by.setdefault((int(lix[i]), int(liz[i])), []).append(i)
def align(b, n=4): return b + b"\0"*((-len(b)) % n)
# ---- maj bornes (2026-12-25) : lignes des bornes rouge/blanc (objet Bornes_RB_ligne = sommets + arêtes seulement, 20 cm à l'extérieur du goudron).
# On lit le maillage de BASE (o.data), jamais les instances du modificateur « Bornes » (filtre d'affichage autour de Zone_Bornes_Vue).
# Arêtes enchaînées en polylignes (coupées aux sommets de degré != 2, comme Mesh to Curve), puis coupées aux bords des dalles (point de coupe dupliqué).
# Par morceau : nombre de points (kln, uint16), distance de départ depuis le début de la ligne (kld, float32) -> l'écart de 0,90 m et l'alternance continuent d'une dalle à l'autre ;
# points (kl, int16 x 3) : x, z relatifs à la dalle et y au pas QS (comme pos).
def borne_lines():
    o = bpy.data.objects.get("Bornes_RB_ligne")
    if o is None or o.type != 'MESH' or not len(o.data.edges): return {}
    me = o.data; nv = len(me.vertices); co = np.empty(nv*3, np.float64); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    M = np.array(o.matrix_world); co = co @ M[:3, :3].T + M[:3, 3]; P3 = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)    # -> three
    ev = np.empty(len(me.edges)*2, np.int64); me.edges.foreach_get("vertices", ev); ev = ev.reshape(-1, 2)
    adj = [[] for _ in range(nv)]
    for ei, (a, b) in enumerate(ev): adj[a].append((b, ei)); adj[b].append((a, ei))
    used = np.zeros(len(ev), bool); chains = []
    def walk(v0, e0, v1):
        ch = [v0, v1]; used[e0] = True; prev = v1
        while len(adj[prev]) == 2:
            nxt = [(w, e) for w, e in adj[prev] if not used[e]]
            if not nxt: break
            w, e = nxt[0]; used[e] = True; ch.append(w); prev = w
        return ch
    for v in range(nv):
        if len(adj[v]) != 2:
            for w, e in adj[v]:
                if not used[e]: chains.append(walk(v, e, w))
    for v in range(nv):                                   # boucles fermées restantes
        for w, e in adj[v]:
            if not used[e]: chains.append(walk(v, e, w))
    out = {}; npieces = 0; tot_len = 0.0
    for ch in chains:
        Q = P3[ch]; seg = np.linalg.norm(np.diff(Q[:, [0, 2]], axis=0), axis=1); s = np.concatenate([[0.0], np.cumsum(seg)]); tot_len += s[-1]
        pts = [Q[0]]; ss = [0.0]
        for i in range(len(Q) - 1):                       # points de coupe aux bords des dalles
            a, b = Q[i], Q[i + 1]; ts = []
            for ax, o0 in ((0, TX0), (2, TZ0)):
                ga, gb = (a[ax] - o0)/TILE, (b[ax] - o0)/TILE
                for g in range(int(np.floor(min(ga, gb))) + 1, int(np.floor(max(ga, gb))) + 1):
                    if gb != ga: ts.append((g - ga)/(gb - ga))
            for t in sorted(ts):
                if 1e-6 < t < 1 - 1e-6: pts.append(a + (b - a)*t); ss.append(s[i] + seg[i]*t)
            pts.append(b); ss.append(s[i + 1])
        pts = np.array(pts); ss = np.array(ss); mid = (pts[:-1] + pts[1:])/2
        tx = np.floor((mid[:, 0] - TX0)/TILE).astype(np.int32); tz = np.floor((mid[:, 2] - TZ0)/TILE).astype(np.int32)
        i0 = 0
        for i in range(1, len(mid) + 1):
            if i == len(mid) or tx[i] != tx[i0] or tz[i] != tz[i0]:
                k = (int(tx[i0]), int(tz[i0])); piece = pts[i0:i + 1]
                if 2 <= len(piece) <= 65535:
                    out.setdefault(k, []).append((ss[i0], piece)); npieces += 1
                i0 = i
    print("bornes : lignes", len(chains), "| morceaux", npieces, "| longueur", round(tot_len/1000, 1), "km")
    return out
kl_by = borne_lines()
index = []; total = 0; tot_raw = 0
for ix in range(NX):
    for iz in range(NZ):
        key = (ix, iz); d = tiles.get(key); tr = tree_by.get(key, []); lp = lamp_by.get(key, []); cl = col_by.get(key, [])
        sub = h0[ix*100:ix*100 + 101, iz*100:iz*100 + 101]
        if d is None and not tr: continue
        ox, oz = TX0 + ix*TILE, TZ0 + iz*TILE; blobs = []; sec = {}
        def put(name, arr):
            b = align(np.ascontiguousarray(arr).tobytes()); off = sum(len(x) for x in blobs); blobs.append(b); sec[name] = off
        n = 0
        if d and d["pos"]:
            P = np.concatenate(d["pos"]).reshape(-1, 3).copy(); C = np.concatenate(d["col"]).reshape(-1, 4)
            q = np.empty((len(P), 3), np.int16); q[:, 0] = np.round((P[:, 0] - ox)/QS); q[:, 1] = np.round(P[:, 1]/QS); q[:, 2] = np.round((P[:, 2] - oz)/QS)
            put("pos", q); put("col", (C*255 + 0.5).astype(np.uint8)); n = len(P)
        nrl = 0
        if d and d.get("rl"):   # traits blancs (2026-12-26) : par sommet des triangles à traits, rl = int16 x4 (d cm, w cm, s 2 cm, pas cm), rf = uint8 x4 (mode, bord G, bord D, style) ; lu par js/world.js
            RL = np.concatenate(d["rl"]).reshape(-1, 8); put("rl", np.round(RL[:, :4]).astype(np.int16)); put("rf", np.round(RL[:, 4:]).astype(np.uint8)); nrl = len(RL)//3
        nk = 0
        if d and d["kpos"]:
            P = np.concatenate(d["kpos"]).reshape(-1, 3); C = np.concatenate(d["kcol"]); V = np.concatenate(d["kv"]).reshape(-1)
            q = np.empty((len(P), 3), np.int16); q[:, 0] = np.round((P[:, 0] - ox)/QS); q[:, 1] = np.round(P[:, 1]/QS); q[:, 2] = np.round((P[:, 2] - oz)/QS)
            put("kpos", q); put("kcol", np.repeat((C*255 + 0.5).astype(np.uint8), 3, axis=0)[:, :3].copy() if False else (np.repeat(C, 3, axis=0)*255 + 0.5).astype(np.uint8)); put("kv", V.astype(np.float32)); nk = len(P)
        nkl = 0; nklp = 0; kl = kl_by.get(key, [])
        if kl and (n or nk):
            put("kl", np.concatenate([np.stack([np.round((p[:, 0] - ox)/QS), np.round(p[:, 1]/QS), np.round((p[:, 2] - oz)/QS)], 1) for _, p in kl]).astype(np.int16))
            put("kln", np.array([len(p) for _, p in kl], np.uint16)); put("kld", np.array([s0 for s0, _ in kl], np.float32)); nkl = len(kl); nklp = sum(len(p) for _, p in kl)
        if tr:
            T = trees[tr].copy(); T[:, 0] -= ox; T[:, 2] -= oz; put("trees", T.astype(np.float32))
        if lp:
            L = lamps[lp].copy(); L[:, 0] -= ox; L[:, 2] -= oz; put("lamps", L.astype(np.float32))
        if cl:
            C = cols[cl].copy(); C[:, 0] -= ox; C[:, 1] -= oz; put("cols", C.astype(np.float32))
        put("h0", np.round(np.clip(sub, -600, 600)*50).astype(np.int16).T)                          # rows = z, cols = x
        sub1 = h1[ix*100:ix*100 + 101, iz*100:iz*100 + 101]; has1 = bool((sub1 > -1e8).any())
        if has1: put("h1", np.where(sub1 > -1e8, np.round(np.clip(sub1, -600, 600)*50), -32768).astype(np.int16).T)
        so = solid[ix*125:(ix + 1)*125, iz*125:(iz + 1)*125]
        put("solid", np.packbits(so.T.astype(np.uint8), axis=1))                                    # rows = z, bits along x
        head = {"ix": ix, "iz": iz, "ox": ox, "oz": oz, "qs": QS, "n": n, "nk": nk, "nrl": nrl, "nkl": nkl, "nklp": nklp, "nt": len(tr), "nl": len(lp), "nc": len(cl), "h1": has1, "off": sec}
        hb = align(json.dumps(head, separators=(",", ":")).encode()); body = b"BKT1" + struct.pack("<I", len(hb)) + hb + b"".join(blobs); raw = len(body)
        gz = gzip.compress(body, 9); open(OUT + f"t_{ix}_{iz}.bin.gz", "wb").write(gz); total += len(gz); tot_raw += raw
        index.append({"ix": ix, "iz": iz, "n": n, "nk": nk, "nrl": nrl, "nkl": nkl, "nt": len(tr), "bytes": len(gz)})
import time as _t
man = {"v": int(_t.time()), "tile": TILE, "tx0": TX0, "tz0": TZ0, "nx": NX, "nz": NZ, "qs": QS, "gh": 2.5, "gs": 2.0, "tiles": index}
json.dump(man, open(OUT + "../manifest.json", "w"), separators=(",", ":"))
print("tiles written:", len(index), "| total", round(total/1e6, 1), "MB gz (raw", round(tot_raw/1e6, 1), "MB) | largest tile", max(t["bytes"] for t in index)//1000, "KB | trees", len(trees), "lamps", len(lamps))
