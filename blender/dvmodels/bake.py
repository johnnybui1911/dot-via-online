"""Ambient-occlusion baking with Cycles: to a UV1 texture or to vertex colours."""

import math
import time

import bpy
import numpy as np

from . import materials as mt


def setup_cycles(samples=32, distance=1.2):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.seed = 0
    scene.cycles.use_denoising = False
    if scene.world is None:
        scene.world = bpy.data.worlds.new("BakeWorld")
    scene.world.light_settings.distance = distance


def select_only(obj):
    bpy.context.view_layer.update()
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def ensure_lightmap_uv(obj, margin=0.004, angle=80.0):
    """Add a non-overlapping ``UV1`` layer (smart project) for baked maps."""
    me = obj.data
    uv = me.uv_layers.get("UV1") or me.uv_layers.new(name="UV1")
    me.uv_layers.active = uv
    select_only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    me.uv_layers.active = me.uv_layers[0]
    me.uv_layers[0].active_render = True
    return uv


def new_bake_image(name, size):
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old)
    w, h = (size, size) if isinstance(size, int) else size
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.generated_color = (0, 0, 0, 0)
    return img


def cleanup_ao(img, power, floor, blur_passes, white_border=0):
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    ao = px[..., 0]
    mask = (px[..., 3] > 0.5).astype(np.float32)
    if not mask.any():
        raise RuntimeError(f"AO bake wrote no texels into {img.name}")
    for _ in range(blur_passes):
        num = ao * mask
        den = mask.copy()
        for axis in (0, 1):
            num = num + np.roll(num, 1, axis) + np.roll(num, -1, axis)
            den = den + np.roll(den, 1, axis) + np.roll(den, -1, axis)
        ao = np.where(mask > 0, num / np.maximum(den, 1e-6), ao)
    ao = floor + (1 - floor) * np.clip(ao, 0, 1) ** power
    fill = float(ao[mask > 0].mean())
    ao = np.where(mask > 0, ao, fill)
    if white_border:
        # fade to unoccluded at the edges so clamp-to-edge sampling outside
        # the baked region does not smear border values across the floor
        ys = np.minimum(np.arange(h), np.arange(h)[::-1])[:, None]
        xs = np.minimum(np.arange(w), np.arange(w)[::-1])[None, :]
        k = np.clip(np.minimum(ys, xs) / float(white_border), 0, 1)
        ao = ao * k + (1 - k)
    ao = ao.astype(np.float32)
    out = np.stack([ao, ao, ao, np.ones_like(ao)], -1)
    img.pixels.foreach_set(out.ravel())
    img.alpha_mode = "NONE"
    img.pack()


def bake_ao_texture(obj, name, size, samples=32, distance=1.2, power=1.0, floor=0.0,
                    blur_passes=1, make_uv=True, margin=0.004, white_border=0):
    """Bake AO of ``obj`` (occluded by everything visible) into a UV1 image
    hooked to the glTF occlusion slot of each of its materials."""
    t0 = time.time()
    if make_uv:
        ensure_lightmap_uv(obj, margin=margin)
    setup_cycles(samples, distance)
    img = new_bake_image(name, size)
    for mat in obj.data.materials:
        mt.attach_ao(mat, img)
    select_only(obj)
    bpy.ops.object.bake(type="AO", target="IMAGE_TEXTURES", uv_layer="UV1", margin=6, use_clear=True)
    cleanup_ao(img, power, floor, blur_passes, white_border)
    print(f"[bake] {name} {img.size[0]}px {samples} spp in {time.time() - t0:.1f}s")
    return img


def bake_ao_vertex(obj, samples=32, distance=1.0, power=1.0, floor=0.0):
    """Bake AO into a point-domain colour attribute named ``Color``."""
    me = obj.data
    attr = me.color_attributes.get("Color") or me.color_attributes.new("Color", "BYTE_COLOR", "POINT")
    me.color_attributes.active_color = attr
    setup_cycles(samples, distance)
    select_only(obj)
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    vals = np.empty(len(attr.data) * 4, np.float32)
    attr.data.foreach_get("color", vals)
    vals = vals.reshape(-1, 4)
    ao = floor + (1 - floor) * np.clip(vals[:, 0], 0, 1) ** power
    vals[:, 0] = vals[:, 1] = vals[:, 2] = ao
    vals[:, 3] = 1.0
    attr.data.foreach_set("color", vals.ravel())
    return attr
