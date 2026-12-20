"""Build the Đốt vía online GLB models headlessly.

    Blender -b --factory-startup --python-exit-code 1 -P blender/build_models.py -- [--only NAME ...] [--out DIR]

Writes courtyard.glb, burner.glb and props.glb to public/models/ (or --out),
then re-reads each file and checks it against the asset contract in
plans/*/plan.md. Any failure raises, so Blender exits non-zero.
"""

import argparse
import os
import sys

sys.dont_write_bytecode = True  # keep bytecode caches out of the repo
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import bpy  # noqa: E402

from dvmodels import burner, courtyard, gltf_io, props  # noqa: E402

REPO = os.path.dirname(HERE)
DEFAULT_OUT = os.path.join(REPO, "public", "models")
MAX_TOTAL_BYTES = 3 * 1024 * 1024
MAX_TEXTURE = 1024


def _near(a, b, tol):
    return abs(a - b) <= tol


def check_courtyard(s):
    errs = []
    n = s["nodes"]
    gate = n.get("Gate")
    if gate and not _near(gate["position"][2], courtyard.GATE_Z, 0.05):
        errs.append(f"Gate z {gate['position'][2]:.2f} != {courtyard.GATE_Z}")
    floor = n.get("Floor")
    if floor:
        lo, hi = floor["bounds"]
        if hi[0] - lo[0] < 60 or hi[2] - lo[2] < 60:
            errs.append("Floor smaller than 60 x 60 m")
        if not _near(hi[1], 0.0, 0.01):
            errs.append("Floor is not at y = 0")
    ped = n.get("Pedestal")
    if ped and not _near(ped["bounds"][1][1], 0.5, 0.01):
        errs.append(f"Pedestal top {ped['bounds'][1][1]:.3f} != 0.5")
    nodes = s["json"]["nodes"]
    by_name = {nd.get("name"): nd for nd in nodes}
    for i in range(1, 7):
        lan = by_name.get(f"StoneLantern_{i}")
        if lan is None:
            continue
        kids = [nodes[c].get("name") for c in lan.get("children", [])]
        if f"LampGlass_{i}" not in kids:
            errs.append(f"LampGlass_{i} is not a child of StoneLantern_{i}")
        x, _, z = n[f"StoneLantern_{i}"]["position"]
        if not _near(abs(x), courtyard.LANTERN_X, 0.01) or not (-5.01 <= z <= 3.01):
            errs.append(f"StoneLantern_{i} at unexpected ({x:.2f}, {z:.2f})")
    return errs


def check_burner(s):
    errs = []
    fire = s["nodes"].get("FireOrigin")
    if fire and not (1.8 <= fire["position"][1] <= 2.0):
        errs.append(f"FireOrigin y {fire['position'][1]:.3f} outside the bowl")
    b = s["nodes"].get("Burner")
    if b:
        lo, hi = b["bounds"]
        if not _near(lo[1], 0.5, 0.01):
            errs.append(f"Burner does not stand on the pedestal (min y {lo[1]:.3f})")
    return errs


def check_props(s):
    errs = []
    expect = {"Coin": (0.26, 0.26), "Ingot": (0.36, None), "Envelope": (0.42, 0.21), "Paper": (0.95, 1.48)}
    for name, (sx, sy) in expect.items():
        e = s["nodes"].get(name)
        if not e:
            continue
        lo, hi = e["bounds"]
        size = [h - l for l, h in zip(lo, hi)]
        centre = [(h + l) / 2 for l, h in zip(lo, hi)]
        if any(abs(c) > 0.01 for c in centre):
            errs.append(f"{name} not centred: {centre}")
        if not _near(size[0], sx, 0.03):
            errs.append(f"{name} width {size[0]:.3f} != {sx}")
        if sy is not None:
            dim = size[2] if name == "Coin" else size[1]
            if not _near(dim, sy, 0.03):
                errs.append(f"{name} size {dim:.3f} != {sy}")
    return errs


def burner_rim_height(obj):
    """Highest bowl vertex away from the handles (Blender Z = glTF Y)."""
    best = 0.0
    for v in obj.data.vertices:
        r = (v.co.x ** 2 + v.co.y ** 2) ** 0.5
        if 0.7 <= r <= 0.9 and abs(v.co.y) > 0.3:
            best = max(best, v.co.z)
    return best


TARGETS = {
    "courtyard": (courtyard, check_courtyard),
    "burner": (burner, check_burner),
    "props": (props, check_props),
}


def build_one(name, out_dir):
    module, extra = TARGETS[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    t0 = time.time()
    result = module.build()
    for img in bpy.data.images:
        if img.users and max(img.size) > MAX_TEXTURE:
            raise AssertionError(f"texture {img.name} is {tuple(img.size)}, above {MAX_TEXTURE}px")
    if name == "burner":
        rim = burner_rim_height(bpy.data.objects["Burner"])
        if abs(rim - 2.0) > 0.02:
            raise AssertionError(f"burner rim at {rim:.3f}, expected 2.0")
    path = os.path.join(out_dir, f"{name}.glb")
    gltf_io.export_glb(path)
    s = gltf_io.check(path, nodes=result["nodes"], materials=result["materials"], extra=extra)
    print(f"[models] {name}.glb  {s['bytes'] / 1024:.0f} KiB  {s['triangles']} triangles  "
          f"{len(s['images'])} images  built in {time.time() - t0:.1f}s")
    return s


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="build_models.py")
    ap.add_argument("--only", action="append", choices=sorted(TARGETS))
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args(argv)
    names = args.only or list(TARGETS)
    total_bytes, total_tris = 0, 0
    for name in names:
        s = build_one(name, args.out)
        total_bytes += s["bytes"]
        total_tris += s["triangles"]
    print(f"[models] total {total_bytes / 1024:.0f} KiB, {total_tris} triangles")
    if not args.only and total_bytes > MAX_TOTAL_BYTES:
        raise AssertionError(f"models total {total_bytes} bytes exceeds {MAX_TOTAL_BYTES}")


if __name__ == "__main__":
    main()
