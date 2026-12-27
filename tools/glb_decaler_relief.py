"""Relief (maj 2512b) : monte chaque monument de data/landmarks.glb du même décalage vertical que son objet dans Blender
(décalage d'un bloc, calculé par Documents/bamako_relief/landmarks_dz.json), sans re-cuire les textures :
la géométrie et les images restent octet pour octet, seule la translation des nœuds change. Le Monument de l'Indépendance
téléchargé (nœud Monument_Independance_bk) est gardé et monté comme l'objet Blender Monument_Independance.
usage : python -I glb_decaler_relief.py ENTREE.glb SORTIE.glb landmarks_dz.json"""
import json, struct, sys

def read_glb(path):
    b = open(path, "rb").read(); off = 12; js = None; binc = b""
    while off < len(b):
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

inp, outp, dzp = sys.argv[1:4]
js, binc = read_glb(inp); DZ = json.load(open(dzp))
done = []
for n in js["nodes"]:
    nm = n.get("name", "")
    if not nm.endswith("_bk"): continue
    base = nm[:-3]
    if base not in DZ: print("SANS DECALAGE :", nm); continue
    assert "matrix" not in n, nm
    t = n.get("translation", [0.0, 0.0, 0.0]); t = [t[0], t[1] + DZ[base], t[2]]; n["translation"] = t
    done.append((nm, round(DZ[base], 2)))
write_glb(outp, js, binc)
print(len(done), "noeuds montes :", done)
