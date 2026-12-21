"""Principled BSDF materials wired the way the glTF exporter understands them."""

import bpy
import numpy as np

from . import texgen as tg

GLTF_GROUP = "glTF Material Output"


def srgb(c):
    """sRGB triple (0..1) to the linear RGBA Blender sockets expect."""
    def lin(x):
        return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4
    return (lin(c[0]), lin(c[1]), lin(c[2]), 1.0)


def hex_srgb(h):
    h = h.lstrip("#")
    return srgb(tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)))


def _tex(nt, img, uv_name=None, extension="REPEAT", x=-700, y=0):
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    node.extension = extension
    node.location = (x, y)
    if uv_name:
        uvn = nt.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = uv_name
        uvn.location = (x - 250, y)
        nt.links.new(uvn.outputs["UV"], node.inputs["Vector"])
    return node


def pbr(name, base="#cccccc", rough=0.5, metal=0.0, albedo=None, normal=None, normal_strength=1.0,
        mr=None, emission=None, emission_strength=1.0, alpha_clip=False, vertex_color=False,
        double_sided=False, uv_name=None):
    """Create a material.

    ``albedo``/``normal``/``mr`` are images; ``mr`` follows glTF packing
    (G = roughness, B = metallic). ``base`` and ``emission`` are sRGB hex
    strings. ``uv_name`` selects the UV map for the textures (default: first).
    """
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_srgb(base)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    color_out = None
    if albedo is not None:
        t = _tex(nt, albedo, uv_name, y=300)
        color_out = t.outputs["Color"]
        if alpha_clip:
            cmp = nt.nodes.new("ShaderNodeMath")
            cmp.operation = "GREATER_THAN"
            cmp.inputs[1].default_value = 0.5
            nt.links.new(t.outputs["Alpha"], cmp.inputs[0])
            nt.links.new(cmp.outputs[0], bsdf.inputs["Alpha"])
    if vertex_color:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Color"
        vc.location = (-700, 600)
        if color_out is None:
            color_out = vc.outputs["Color"]
            bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
        else:
            mixn = nt.nodes.new("ShaderNodeMix")
            mixn.data_type = "RGBA"
            mixn.blend_type = "MULTIPLY"
            mixn.inputs[0].default_value = 1.0
            nt.links.new(color_out, mixn.inputs[6])
            nt.links.new(vc.outputs["Color"], mixn.inputs[7])
            color_out = mixn.outputs[2]
    if color_out is not None:
        nt.links.new(color_out, bsdf.inputs["Base Color"])
    if mr is not None:
        t = _tex(nt, mr, uv_name, y=0)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.location = (-400, 0)
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    if normal is not None:
        t = _tex(nt, normal, uv_name, y=-300)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.location = (-300, -300)
        nm.inputs["Strength"].default_value = normal_strength
        if uv_name:
            nm.uv_map = uv_name
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = hex_srgb(emission)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    mat.use_backface_culling = not double_sided
    if alpha_clip:
        mat.surface_render_method = "DITHERED"
    return mat


def mr_image(name, rough, metal=None):
    """Pack roughness (G) and metallic (B) into a glTF metallicRoughness image."""
    r = np.asarray(rough, np.float32)
    m = np.zeros_like(r) if metal is None else np.asarray(metal, np.float32)
    arr = np.stack([np.ones_like(r), r, m], -1)
    return tg.to_image(name, arr, data=True)


def _gltf_group():
    grp = bpy.data.node_groups.get(GLTF_GROUP)
    if grp is None:
        grp = bpy.data.node_groups.new(GLTF_GROUP, "ShaderNodeTree")
        grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return grp


def attach_ao(mat, img, uv_name="UV1"):
    """Route ``img`` (red channel) into the glTF occlusion slot on ``uv_name``.

    The image node is made active so a Cycles bake writes into it.
    """
    nt = mat.node_tree
    node = nt.nodes.get("AO_BAKE")
    if node is None:
        node = _tex(nt, img, uv_name, extension="EXTEND", x=-700, y=-650)
        node.name = "AO_BAKE"
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.location = (-400, -650)
        grp = nt.nodes.new("ShaderNodeGroup")
        grp.node_tree = _gltf_group()
        grp.location = (-150, -650)
        nt.links.new(node.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Red"], grp.inputs["Occlusion"])
    node.image = img
    nt.nodes.active = node
    return node
