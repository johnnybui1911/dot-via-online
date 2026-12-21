"""Look-dev previews of the built GLBs (Eevee, neutral light, small PNGs).

    Blender -b --factory-startup --python-exit-code 1 -P blender/render_previews.py -- --out DIR [--models DIR]

Re-imports each GLB exactly as shipped, so the previews show what the
runtime receives (Draco geometry, WebP textures, baked AO).
"""

import argparse
import math
import os
import sys

sys.dont_write_bytecode = True  # keep bytecode caches out of the repo

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_MODELS = os.path.join(os.path.dirname(HERE), "public", "models")


def b(x, y, z):
    """Three.js coordinates to Blender."""
    return Vector((x, -z, y))


def setup_scene(res=(960, 540)):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    if hasattr(sc.eevee, "taa_render_samples"):
        sc.eevee.taa_render_samples = 16
    world = bpy.data.worlds.new("Preview")
    sc.world = world
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.35, 0.37, 0.42, 1)
    bg.inputs["Strength"].default_value = 0.6
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 3.0
    so = bpy.data.objects.new("Sun", sun)
    so.rotation_euler = (math.radians(50), math.radians(10), math.radians(-35))
    sc.collection.objects.link(so)
    cam = bpy.data.cameras.new("Cam")
    co = bpy.data.objects.new("Cam", cam)
    sc.collection.objects.link(co)
    sc.camera = co
    return co


def shoot(cam, pos, target, path, fov=50.0):
    cam.location = pos
    cam.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle = math.radians(fov)
    cam.data.clip_end = 400
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f"[preview] {path}")


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    preview_occlusion()


def preview_occlusion():
    """Multiply each imported occlusion map into the base colour.

    Blender's importer keeps glTF occlusion in an inert node group, so without
    this the previews would not show the baked AO at all. Three.js applies it
    to indirect light only; multiplying is a close enough look-dev stand-in.
    """
    for mat in bpy.data.materials:
        nt = mat.node_tree
        if nt is None:
            continue
        grp = next((n for n in nt.nodes if n.type == "GROUP" and n.node_tree
                    and "Occlusion" in n.inputs and n.inputs["Occlusion"].is_linked), None)
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if grp is None or bsdf is None:
            continue
        ao_src = grp.inputs["Occlusion"].links[0].from_socket
        base = bsdf.inputs["Base Color"]
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs[0].default_value = 1.0
        if base.is_linked:
            nt.links.new(base.links[0].from_socket, mul.inputs[6])
        else:
            mul.inputs[6].default_value = base.default_value
        nt.links.new(ao_src, mul.inputs[7])
        nt.links.new(mul.outputs[2], base)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="render_previews.py")
    ap.add_argument("--out", required=True)
    ap.add_argument("--models", default=DEFAULT_MODELS)
    ap.add_argument("--only", action="append")
    args = ap.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    want = set(args.only or ["courtyard", "burner", "props"])

    if "courtyard" in want:
        load(os.path.join(args.models, "courtyard.glb"))
        cam = setup_scene()
        shots = {
            "courtyard-front": (b(0, 3.1, 14), b(0, 2.1, 0), 50),
            "courtyard-gate": (b(3.5, 3.2, -1.5), b(0, 4.0, -9.5), 55),
            "courtyard-high": (b(-10.5, 8.5, 13), b(0, 1.5, -2), 50),
            "courtyard-lantern": (b(-2.6, 1.4, -2.2), b(-4.2, 1.1, -5), 45),
            "courtyard-from-gate": (b(1.5, 3.4, -7), b(0, 1.2, 6), 60),
        }
        for name, (pos, tgt, fov) in shots.items():
            shoot(cam, pos, tgt, os.path.join(args.out, f"{name}.png"), fov)

    if "burner" in want:
        load(os.path.join(args.models, "burner.glb"))
        cam = setup_scene((800, 800))
        shoot(cam, b(2.0, 2.3, 2.6), b(0, 1.35, 0), os.path.join(args.out, "burner.png"), 45)
        shoot(cam, b(0.2, 3.2, 1.2), b(0, 1.9, 0), os.path.join(args.out, "burner-top.png"), 45)

    if "props" in want:
        load(os.path.join(args.models, "props.glb"))
        for name, x in (("Coin", -0.75), ("Ingot", -0.3), ("Envelope", 0.25), ("Paper", 1.15)):
            bpy.data.objects[name].location = b(x, 0, 0)
        bpy.data.objects["Coin"].rotation_euler = (math.radians(60), 0, 0)
        cam = setup_scene()
        shoot(cam, b(0.2, 0.5, 2.4), b(0.2, 0.0, 0), os.path.join(args.out, "props.png"), 45)
        shoot(cam, b(-0.55, 0.35, 0.55), b(-0.55, 0.0, 0), os.path.join(args.out, "props-closeup.png"), 40)


if __name__ == "__main__":
    main()
