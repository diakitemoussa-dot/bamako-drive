"""Remplace dans landmarks.glb (ancien) le monument Cite_Administrative_bk par les nœuds Cite_Aile_NN_bk du glb re-cuit.
Les autres monuments gardent leurs octets d'origine. usage : python -I glb_replace_nodes.py ANCIEN.glb NOUVEAU.glb SORTIE.glb"""
import json, struct, sys, copy, hashlib

def read_glb(path):
    b = open(path, "rb").read()
    magic, ver, length = struct.unpack("<4sII", b[:12]); assert magic == b"glTF"
    off = 12; js = None; binc = b""
    while off < length:
        clen, ctype = struct.unpack("<II", b[off:off + 8]); data = b[off + 8: off + 8 + clen]; off += 8 + clen
        if ctype == 0x4E4F534A: js = json.loads(data.decode("utf-8"))
        elif ctype == 0x004E4942: binc = data
    return js, binc

def write_glb(path, js, binc):
    jb = json.dumps(js, separators=(",", ":")).encode("utf-8"); jb += b" " * ((4 - len(jb) % 4) % 4)
    binc += b"\x00" * ((4 - len(binc) % 4) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(jb) + 8 + len(binc)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A)); f.write(jb)
        f.write(struct.pack("<II", len(binc), 0x004E4942)); f.write(binc)

old_p, new_p, out_p = sys.argv[1:4]
oj, ob = read_glb(old_p); nj, nb = read_glb(new_p)

def base(n): return n.split(".")[0] if n.endswith((".001", ".002")) else n
old_nodes = [i for i, n in enumerate(oj["nodes"]) if base(n.get("name", "")) != "Cite_Administrative_bk"]
new_nodes = [i for i, n in enumerate(nj["nodes"]) if n.get("name", "").startswith("Cite_Aile_")]
assert len(old_nodes) == len(oj["nodes"]) - 1 and len(new_nodes) == 12, (len(old_nodes), len(new_nodes))

# ---- assemblage : on part de toutes les entités de l'ancien puis on ajoute celles des 12 ailes ----
G = {k: [] for k in ("nodes", "meshes", "materials", "textures", "images", "samplers", "accessors", "bufferViews")}
blobs = []   # octets des bufferViews (indexés comme G["bufferViews"])
def add_source(js, binc, node_ids):
    """copie récursivement les entités nécessaires aux noeuds node_ids ; renvoie les nouveaux indices des noeuds"""
    maps = {k: {} for k in ("meshes", "materials", "textures", "images", "samplers", "accessors", "bufferViews")}
    def bv(i):
        if i in maps["bufferViews"]: return maps["bufferViews"][i]
        v = js["bufferViews"][i]; s = v.get("byteOffset", 0); data = binc[s:s + v["byteLength"]]
        nv = {k: val for k, val in v.items() if k not in ("byteOffset", "buffer")}; nv["buffer"] = 0
        G["bufferViews"].append(nv); blobs.append(data); maps["bufferViews"][i] = len(G["bufferViews"]) - 1; return maps["bufferViews"][i]
    def acc(i):
        if i in maps["accessors"]: return maps["accessors"][i]
        a = copy.deepcopy(js["accessors"][i]); a["bufferView"] = bv(a["bufferView"]); G["accessors"].append(a); maps["accessors"][i] = len(G["accessors"]) - 1; return maps["accessors"][i]
    def img(i):
        if i in maps["images"]: return maps["images"][i]
        im = copy.deepcopy(js["images"][i]); im["bufferView"] = bv(im["bufferView"]); G["images"].append(im); maps["images"][i] = len(G["images"]) - 1; return maps["images"][i]
    def smp(i):
        if i in maps["samplers"]: return maps["samplers"][i]
        G["samplers"].append(copy.deepcopy(js["samplers"][i])); maps["samplers"][i] = len(G["samplers"]) - 1; return maps["samplers"][i]
    def tex(i):
        if i in maps["textures"]: return maps["textures"][i]
        t = copy.deepcopy(js["textures"][i]); t["source"] = img(t["source"])
        if "sampler" in t: t["sampler"] = smp(t["sampler"])
        G["textures"].append(t); maps["textures"][i] = len(G["textures"]) - 1; return maps["textures"][i]
    def mat(i):
        if i in maps["materials"]: return maps["materials"][i]
        m = copy.deepcopy(js["materials"][i]); pbr = m.get("pbrMetallicRoughness", {})
        if "baseColorTexture" in pbr: pbr["baseColorTexture"]["index"] = tex(pbr["baseColorTexture"]["index"])
        G["materials"].append(m); maps["materials"][i] = len(G["materials"]) - 1; return maps["materials"][i]
    def mesh(i):
        if i in maps["meshes"]: return maps["meshes"][i]
        m = copy.deepcopy(js["meshes"][i])
        for pr in m["primitives"]:
            pr["attributes"] = {k: acc(v) for k, v in pr["attributes"].items()}
            if "indices" in pr: pr["indices"] = acc(pr["indices"])
            if "material" in pr: pr["material"] = mat(pr["material"])
        G["meshes"].append(m); maps["meshes"][i] = len(G["meshes"]) - 1; return maps["meshes"][i]
    out = []
    for ni in node_ids:
        n = copy.deepcopy(js["nodes"][ni])
        if "mesh" in n: n["mesh"] = mesh(n["mesh"])
        G["nodes"].append(n); out.append(len(G["nodes"]) - 1)
    return out
roots_old = add_source(oj, ob, old_nodes)
roots_new = add_source(nj, nb, new_nodes)
out = {"asset": oj["asset"], "scene": 0, "scenes": [{"nodes": roots_old + roots_new}]}
for k in ("nodes", "meshes", "materials", "textures", "images", "samplers", "accessors", "bufferViews"):
    if G[k]: out[k] = G[k]
# bin : chaque bufferView garde ses octets
pieces = []; off = 0
for i, data in enumerate(blobs):
    out["bufferViews"][i]["byteOffset"] = off; out["bufferViews"][i]["byteLength"] = len(data)
    pad = (4 - len(data) % 4) % 4; pieces.append(data + b"\x00" * pad); off += len(data) + pad
binc = b"".join(pieces); out["buffers"] = [{"byteLength": len(binc)}]
write_glb(out_p, out, binc)

# ---- contrôle : les 24 autres monuments sont identiques octet pour octet ----
chk, cb = read_glb(out_p)
def sig(js, binc, ni):
    n = js["nodes"][ni]; m = js["meshes"][n["mesh"]]; h = hashlib.md5()
    for pr in m["primitives"]:
        for k in sorted(pr["attributes"]): a = js["accessors"][pr["attributes"][k]]; v = js["bufferViews"][a["bufferView"]]; h.update(binc[v.get("byteOffset", 0): v.get("byteOffset", 0) + v["byteLength"]])
        a = js["accessors"][pr["indices"]]; v = js["bufferViews"][a["bufferView"]]; h.update(binc[v.get("byteOffset", 0): v.get("byteOffset", 0) + v["byteLength"]])
        t = js["materials"][pr["material"]]["pbrMetallicRoughness"]["baseColorTexture"]["index"]; im = js["images"][js["textures"][t]["source"]]; v = js["bufferViews"][im["bufferView"]]
        h.update(binc[v.get("byteOffset", 0): v.get("byteOffset", 0) + v["byteLength"]])
    return h.hexdigest()
same = 0
for k, oi in enumerate(old_nodes):
    if sig(oj, ob, oi) == sig(chk, cb, k): same += 1
    else: print("ERREUR monument modifié :", oj["nodes"][oi].get("name"))
print("monuments identiques à l'ancien :", same, "/", len(old_nodes), "| ailes ajoutées :", len(new_nodes), "| nœuds :", len(chk["nodes"]), "| bin", len(binc), "octets")
