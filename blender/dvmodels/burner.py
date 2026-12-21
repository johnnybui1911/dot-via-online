"""burner.glb: three-legged bronze incense burner (đỉnh đồng) and FireOrigin.

The burner stands on the courtyard pedestal (top at 0.5 m); its rim is at
2.0 m and the ash surface (FireOrigin) just below it. The bronze surface uses
one unique UV layout: AO plus two baked 3D noise layers drive tarnish,
verdigris in crevices and polished edges, so the patina follows the form.
"""

import math

import bpy
import numpy as np
from mathutils import Vector

from . import bake
from . import materials as mt
from . import meshkit as mk
from . import texgen as tg
from .meshkit import MeshBuilder

RIM_Z = 2.0
ASH_Z = 1.9
LEG_ANGLES = [math.pi / 2 + k * mk.TAU / 3 for k in range(3)]


def _body_radius(z, prof):
    for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
        if z0 <= z <= z1 and z1 > z0:
            return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
    return prof[-1][0]


def build_geometry(bronze, ash_mat):
    mb = MeshBuilder()
    outer = [(0.0, 0.93), (0.3, 0.93), (0.5, 0.97), (0.65, 1.06), (0.76, 1.19), (0.83, 1.33), (0.85, 1.45),
             (0.83, 1.56), (0.78, 1.67), (0.7, 1.77), (0.64, 1.84), (0.635, 1.88), (0.68, 1.93), (0.78, 1.97),
             (0.85, 1.985), (0.86, RIM_Z)]
    inner = [(0.77, RIM_Z), (0.72, 1.985), (0.62, 1.95), (0.585, ASH_Z - 0.02)]
    prof = outer + inner

    def lobes(th, z, i):
        # lotus-petal lobes on the lower belly
        if 1 <= i <= 4:
            return 1.0 + 0.035 * abs(math.cos(6 * th)) ** 0.8
        return 1.0

    mb.add(mk.lathe(prof, 72, radial=lobes), bronze)

    # raised relief bands and a ring of studs between them
    for z, rr in ((1.36, 0.024), (1.6, 0.02), (1.9, 0.016), (RIM_Z - 0.014, 0.018)):
        r = _body_radius(z, outer) + rr * 0.4
        ring = [Vector((r * math.cos(a), r * math.sin(a), z)) for a in (k * mk.TAU / 72 for k in range(72))]
        mb.add(mk.sweep(ring, mk.circle_profile(rr, 8), closed_path=True), bronze)
    stud = mk.lathe([(0.0, -0.01), (0.03, -0.01), (0.028, 0.008), (0.018, 0.022), (0.0, 0.028)], 10)
    for k in range(24):
        a = k * mk.TAU / 24 + mk.TAU / 48
        r = _body_radius(1.48, outer)
        m = mk.rot_z(a) @ mk.translate(r - 0.006, 0, 1.48) @ mk.rot_y(math.pi / 2)
        mb.add(mk.transform_piece(stud, m), bronze)

    # three curved legs with a mask boss at the top and a paw foot
    for a in LEG_ANGLES:
        pts, sc = [], []
        for k in range(9):
            t = k / 8
            r = 0.55 + 0.15 * t + 0.07 * math.sin(math.pi * t)
            z = 1.1 - 0.53 * t
            pts.append(Vector((r * math.cos(a), r * math.sin(a), z)))
            sc.append(0.105 - 0.035 * math.sin(math.pi * t * 0.8) + 0.012 * t)
        mb.add(mk.sweep(pts, mk.circle_profile(1.0, 10), scales=sc), bronze)
        boss = mk.lathe([(0.0, -0.11), (0.08, -0.09), (0.12, -0.02), (0.11, 0.05), (0.06, 0.1), (0.0, 0.11)], 12)
        mb.add(boss, bronze, matrix=mk.rot_z(a) @ mk.translate(0.66, 0, 1.1) @ mk.scale3(0.75, 1.2, 1.1))
        paw = mk.lathe([(0.0, 0.0), (0.1, 0.0), (0.12, 0.03), (0.1, 0.07), (0.05, 0.1), (0.0, 0.1)], 12)
        foot = pts[-1]
        mb.add(paw, bronze, matrix=mk.translate(foot.x, foot.y, 0.5) @ mk.rot_z(a) @ mk.scale3(1.45, 1.2, 1.1))

    # two upright loop handles on the rim (left and right)
    for sx in (-1, 1):
        x = sx * 0.81
        loop = []
        for k in range(13):
            t = k / 12
            ang = math.pi * t
            loop.append(Vector((x + sx * 0.03 * math.sin(ang), -0.17 * math.cos(ang), RIM_Z - 0.03 + 0.3 * math.sin(ang) ** 0.6)))
        mb.add(mk.sweep(loop, mk.rect_profile(0.06, 0.045, 0.012), up=(sx, 0, 0)), bronze)

    # ash bed, slightly heaped and lumpy
    rings = 6
    prof_ash = []
    for k in range(rings + 1):
        rr = 0.6 * (1 - k / rings)
        prof_ash.append((rr, ASH_Z - 0.03 + 0.05 * (1 - (rr / 0.6) ** 2)))

    def lumps(th, z, i):
        return 1.0 + 0.03 * math.sin(5 * th + i) * (i > 0)

    ash_v, ash_f, _ = mk.lathe(prof_ash, 40, radial=lumps)  # inward-climbing profile faces up
    mb.add((ash_v, ash_f, None), ash_mat, uv_box=(1.6, 1.6))  # planar UVs avoid a pinched centre
    return mb.to_object("Burner", sharp_angle=60)


def _bake_noise(obj, img):
    """Bake object-space noise (R fine, G broad) and edge pointiness (B)."""
    tmp = bpy.data.materials.new("NoiseBake")
    nt = tmp.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 18.0
    n1.inputs["Detail"].default_value = 6.0
    n2 = nt.nodes.new("ShaderNodeTexNoise")
    n2.inputs["Scale"].default_value = 3.0
    n2.inputs["Detail"].default_value = 4.0
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    comb = nt.nodes.new("ShaderNodeCombineColor")
    for n in (n1, n2):
        nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    nt.links.new(n1.outputs["Fac"], comb.inputs["Red"])
    nt.links.new(n2.outputs["Fac"], comb.inputs["Green"])
    nt.links.new(geo.outputs["Pointiness"], comb.inputs["Blue"])
    nt.links.new(comb.outputs["Color"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "UV1"
    nt.nodes.active = node
    saved = list(obj.data.materials)
    for i in range(len(obj.data.materials)):
        obj.data.materials[i] = tmp
    bake.setup_cycles(samples=4)
    bpy.ops.object.bake(type="EMIT", target="IMAGE_TEXTURES", uv_layer="UV1", margin=6, use_clear=True)
    for i, m in enumerate(saved):
        obj.data.materials[i] = m
    bpy.data.materials.remove(tmp)


def _pixels(img):
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)


def build():
    bronze = bpy.data.materials.new("Bronze")
    alb, nrm = tg.ash()
    ash_mat = mt.pbr("Ash", albedo=tg.to_image("T_Ash_Albedo", alb), normal=tg.to_image("T_Ash_Normal", nrm, True),
                     rough=1.0, normal_strength=0.8)
    burner = build_geometry(bronze, ash_mat)
    bake.ensure_lightmap_uv(burner, margin=0.006)

    size = 1024
    noise = bake.new_bake_image("BurnerNoise", size)
    _bake_noise(burner, noise)
    nz = _pixels(noise)

    # AO must be baked with the final material so the node layout is in place
    ao_img = bake.new_bake_image("AO_Burner", 512)
    bronze_tmp = mt.pbr("BronzeTmp", base="#8a5a26", metal=1.0, rough=0.4)
    burner.data.materials[0] = bronze_tmp
    mt.attach_ao(bronze_tmp, ao_img)
    mt.attach_ao(ash_mat, ao_img)
    bake.setup_cycles(samples=64, distance=0.35)
    bake.select_only(burner)
    bpy.ops.object.bake(type="AO", target="IMAGE_TEXTURES", uv_layer="UV1", margin=6, use_clear=True)
    bake.cleanup_ao(ao_img, power=1.0, floor=0.0, blur_passes=1)
    ao = _pixels(ao_img)[..., 0]
    ao_full = np.kron(ao, np.ones((2, 2), np.float32))

    fine, broad, point = nz[..., 0], nz[..., 1], nz[..., 2]
    pmid = float(np.median(point[nz[..., 3] > 0.5])) if (nz[..., 3] > 0.5).any() else 0.5
    edge = tg.smoothstep(pmid + 0.015, pmid + 0.08, point)
    crev = np.clip(1 - ao_full, 0, 1)
    bronze_col = np.array([0.50, 0.33, 0.16], np.float32)
    tarnish = np.array([0.22, 0.13, 0.07], np.float32)
    verdigris = np.array([0.26, 0.42, 0.35], np.float32)
    polished = np.array([0.78, 0.55, 0.28], np.float32)
    t_mask = tg.smoothstep(0.35, 0.7, broad) * 0.8 + 0.2 * fine
    col = tg.mix(bronze_col, tarnish, t_mask)
    v_mask = np.clip(tg.smoothstep(0.08, 0.45, crev) * tg.smoothstep(0.35, 0.65, fine * 0.6 + broad * 0.6), 0, 1)
    col = tg.mix(col, verdigris * (0.8 + 0.4 * fine[..., None]), v_mask)
    col = tg.mix(col, polished, edge * (1 - v_mask) * 0.8)
    rough = 0.32 + 0.25 * t_mask + 0.35 * v_mask - 0.15 * edge
    metal = 1.0 - 0.85 * v_mask
    albedo_img = tg.to_image("T_Bronze_Albedo", col)
    mr = mt.mr_image("T_Bronze_MR", rough[::2, ::2], metal[::2, ::2])
    bpy.data.images.remove(noise)

    final = mt.pbr("Bronze_Final", albedo=albedo_img, mr=mr, uv_name="UV1")
    mt.attach_ao(final, ao_img)
    burner.data.materials[0] = final
    bpy.data.materials.remove(bronze_tmp)
    bpy.data.materials.remove(bronze)
    final.name = "Bronze"

    fire = bpy.data.objects.new("FireOrigin", None)
    fire.empty_display_type = "PLAIN_AXES"
    fire.empty_display_size = 0.2
    fire.location = (0.0, 0.0, ASH_Z + 0.02)
    bpy.context.scene.collection.objects.link(fire)
    return {"nodes": ["Burner", "FireOrigin"], "materials": ["Bronze", "Ash"], "objects": [burner, fire],
            "rim_z": RIM_Z, "fire_z": ASH_Z + 0.02}
