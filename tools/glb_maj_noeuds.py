"""(maj 2712, généralisation de glb_remplacer_noeud.py) Recolle dans landmarks.glb plusieurs monuments re-cuits : tous les nœuds des petits glb
(export_g avec driver_namespace["lm_only"]) remplacent les nœuds du même nom ou s'ajoutent ; les noms passés après --retirer sont enlevés.
Les autres monuments (dont le Monument de l'Indépendance téléchargé) gardent leurs octets et leurs positions.
usage : python -I glb_maj_noeuds.py ANCIEN.glb SORTIE.glb NOUVEAU1.glb [NOUVEAU2.glb ...] [--retirer NOM_bk ...]"""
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

args = sys.argv[1:]; RET = set(args[args.index("--retirer") + 1:]) if "--retirer" in args else set(); args = args[:args.index("--retirer")] if "--retirer" in args else args
old_p, out_p, news = args[0], args[1], args[2:]
oj, ob = read_glb(old_p); NJ = [read_glb(p) for p in news]
def base(n): return n.split(".")[0] if n.endswith((".001", ".002")) else n
NEWN = set(base(n.get("name", "")) for nj, _ in NJ for n in nj["nodes"])
old_nodes = [i for i, n in enumerate(oj["nodes"]) if base(n.get("name", "")) not in NEWN | RET]
print("remplacés :", sorted(NEWN & set(base(n.get("name", "")) for n in oj["nodes"]))); print("ajoutés :", sorted(NEWN - set(base(n.get("name", "")) for n in oj["nodes"]))); print("retirés :", sorted(RET & set(base(n.get("name", "")) for n in oj["nodes"])))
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
        for k in ("metallicRoughnessTexture",):
            if k in pbr: pbr[k]["index"] = tex(pbr[k]["index"])
        for k in ("normalTexture", "occlusionTexture", "emissiveTexture"):
            if k in m: m[k]["index"] = tex(m[k]["index"])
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
roots_new = []
for nj, nb in NJ: roots_new += add_source(nj, nb, list(range(len(nj["nodes"]))))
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

# ---- contrôle : les autres monuments sont identiques octet pour octet ----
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
print("monuments identiques à l'ancien :", same, "/", len(old_nodes), "| nœuds :", len(chk["nodes"]), "| bin", len(binc), "octets")
