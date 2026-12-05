"""Remplace dans landmarks.glb (ancien) UNIQUEMENT le monument Cite_Administrative par celui du glb re-cuit ; les 24 autres restent identiques octet pour octet.
usage : python -I glb_splice.py ANCIEN.glb NOUVEAU.glb SORTIE.glb [NomDuNoeud]"""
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
    total = 12 + 8 + len(jb) + 8 + len(binc)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A)); f.write(jb)
        f.write(struct.pack("<II", len(binc), 0x004E4942)); f.write(binc)

old_p, new_p, out_p = sys.argv[1:4]
name = sys.argv[4] if len(sys.argv) > 4 else "Cite_Administrative_bk"
oj, ob = read_glb(old_p); nj, nb = read_glb(new_p)

def find_node(js):
    return next(i for i, n in enumerate(js["nodes"]) if n.get("name") == name)
on, nn = find_node(oj), find_node(nj)
om, nm = oj["nodes"][on]["mesh"], nj["nodes"][nn]["mesh"]
assert len(oj["nodes"]) == len(nj["nodes"]) and om == nm, "structures différentes"

def entities(js, mesh_i):
    """-> (accessor indices, bufferView indices, material, texture, image)"""
    acc = set(); mats = set()
    for pr in js["meshes"][mesh_i]["primitives"]:
        acc.update(pr["attributes"].values());
        if "indices" in pr: acc.add(pr["indices"])
        mats.add(pr["material"])
    bvs = {js["accessors"][a]["bufferView"] for a in acc}
    texs = set(); imgs = set()
    for m in mats:
        pbr = js["materials"][m].get("pbrMetallicRoughness", {})
        t = pbr.get("baseColorTexture", {}).get("index")
        if t is not None: texs.add(t); imgs.add(js["textures"][t]["source"])
    for i in imgs: bvs.add(js["images"][i]["bufferView"])
    return acc, bvs, mats, texs, imgs
oa, obv, omat, otex, oimg = entities(oj, om)
na, nbv, nmat, ntex, nimg = entities(nj, nm)
assert (oa, obv, omat, otex, oimg) == (na, nbv, nmat, ntex, nimg), ("indices différents", (oa, obv, omat, otex, oimg), (na, nbv, nmat, ntex, nimg))
print("noeud", name, "| accessors", sorted(na), "| bufferViews", sorted(nbv), "| matériaux", sorted(nmat), "| images", sorted(nimg))

out = copy.deepcopy(oj)
out["meshes"][om] = copy.deepcopy(nj["meshes"][nm])
for a in na: out["accessors"][a] = copy.deepcopy(nj["accessors"][a])
for m in nmat: out["materials"][m] = copy.deepcopy(nj["materials"][m])
for t in ntex: out["textures"][t] = copy.deepcopy(nj["textures"][t])
for i in nimg: out["images"][i] = copy.deepcopy(nj["images"][i])
for k in ("translation", "rotation", "scale", "matrix"):
    out["nodes"][on].pop(k, None)
    if k in nj["nodes"][nn]: out["nodes"][on][k] = nj["nodes"][nn][k]

# reconstruit le BIN : chaque bufferView garde ses octets d'origine, sauf ceux du monument (pris dans le nouveau)
pieces = []; off = 0
for i, bv in enumerate(oj["bufferViews"]):
    src_js, src_b = (nj, nb) if i in nbv else (oj, ob)
    v = src_js["bufferViews"][i]; start = v.get("byteOffset", 0); data = src_b[start:start + v["byteLength"]]
    nv = {k: val for k, val in v.items() if k != "byteOffset"}; nv["buffer"] = 0; nv["byteOffset"] = off; nv["byteLength"] = len(data)
    out["bufferViews"][i] = nv; pieces.append(data)
    pad = (4 - len(data) % 4) % 4; pieces.append(b"\x00" * pad); off += len(data) + pad
binc = b"".join(pieces); out["buffers"] = [{"byteLength": len(binc)}]
write_glb(out_p, out, binc)

# contrôle : les autres monuments sont identiques octet pour octet
chk, cb = read_glb(out_p)
same = diff = 0
for i, bv in enumerate(oj["bufferViews"]):
    a = ob[bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]
    b2 = chk["bufferViews"][i]; b = cb[b2["byteOffset"]: b2["byteOffset"] + b2["byteLength"]]
    if i in nbv: diff += 1
    elif hashlib.md5(a).digest() == hashlib.md5(b).digest(): same += 1
    else: print("ERREUR bufferView", i, "modifié")
print("bufferViews identiques à l'ancien :", same, "| remplacés (Cité) :", diff, "| taille sortie", len(binc), "octets")
