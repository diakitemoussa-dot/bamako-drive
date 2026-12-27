# maj 2712b : panneaux de direction (collection Panneaux_Direction, objets Dir_*) -> data/panneaux.glb
# Seules les faces texturées (matériau Dir_Panneau, image Dir_Panneaux_atlas.png) partent dans le glb, sans cuisson : l'image est gardée telle quelle.
# Les poteaux (Dir_Poteau) restent dans les tuiles (export_a) pour la collision objmask. Le jeu charge le glb dans js/landmarks.js.
# À lancer dans Blender (après export_a … d). Ne modifie pas le modèle : copies temporaires supprimées, sélection rendue.
import bpy, bmesh, os
GAME = "C:/Users/Kabakoo Apprenant.e/Documents/bamako_game/"
OUT_GLB = bpy.app.driver_namespace.pop("pan_out", GAME + "data/panneaux.glb")
ns = {}; exec(open(GAME + "tools/export_a_meshes.py", encoding="utf-8").read().split("tiles = collections.defaultdict")[0], ns)
src = bpy.data.collections["Panneaux_Direction"]
sel0 = [o for o in bpy.context.selected_objects]; act0 = bpy.context.view_layer.objects.active
col = bpy.data.collections.new("_PANNEAUX_EXPORT"); bpy.context.scene.collection.children.link(col)
copies = []
try:
    for o in sorted(src.all_objects, key=lambda o: o.name):
        if o.type != 'MESH' or ns['is_skipped'](o): continue
        me = o.data.copy(); me.name = o.name + "_pnmesh"
        keep = [i for i, m in enumerate(me.materials) if m and m.name == "Dir_Panneau"]
        if not keep: bpy.data.meshes.remove(me); continue
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index not in keep], context='FACES')
        bm.to_mesh(me); bm.free()
        if not len(me.polygons): bpy.data.meshes.remove(me); continue
        c = bpy.data.objects.new(o.name, me) if bpy.data.objects.get(o.name) is None else bpy.data.objects.new(o.name + "_pn", me)
        c.matrix_world = o.matrix_world.copy(); col.objects.link(c); copies.append(c)
    for x in bpy.context.selected_objects: x.select_set(False)
    for c in copies: c.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_image_format='AUTO', export_texcoords=True, export_normals=True, export_materials='EXPORT', export_cameras=False, export_lights=False)
finally:
    for c in copies:
        me = c.data; bpy.data.objects.remove(c)
        if me.users == 0: bpy.data.meshes.remove(me)
    bpy.data.collections.remove(col)
    for x in bpy.context.selected_objects: x.select_set(False)
    for o in sel0:
        try: o.select_set(True)
        except Exception: pass
    bpy.context.view_layer.objects.active = act0
print(OUT_GLB, ":", round(os.path.getsize(OUT_GLB)/1e6, 2), "Mo |", len(copies), "panneaux")
