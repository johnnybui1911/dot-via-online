"""GLB export with the project settings, and a contract check on the result.

The checker only parses the GLB JSON chunk, so it needs neither bpy nor a
Draco decoder: node names, material names, extensions, transforms, accessor
bounds and index counts are all present in the JSON even when Draco is on.
It also runs outside Blender:

    python3 blender/dvmodels/gltf_io.py public/models/*.glb
"""

import json
import os
import struct
import sys

EXPORT_SETTINGS = dict(
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_texcoords=True,
    export_normals=True,
    export_tangents=False,
    export_materials="EXPORT",
    export_vertex_color="MATERIAL",
    export_image_format="WEBP",
    export_image_quality=80,
    export_cameras=False,
    export_lights=False,
    export_animations=False,
    export_extras=False,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=7,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=10,
    export_draco_texcoord_quantization=12,
    export_draco_color_quantization=8,
    use_selection=False,
)


def export_glb(path):
    import bpy  # only available inside Blender

    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp.glb"
    if os.path.exists(tmp):
        os.remove(tmp)
    result = bpy.ops.export_scene.gltf(filepath=tmp, **EXPORT_SETTINGS)
    if "FINISHED" not in result or not os.path.exists(tmp):
        raise RuntimeError(f"glTF export failed for {path}: {result}")
    os.replace(tmp, path)
    return path


def read_glb_json(path):
    with open(path, "rb") as fh:
        data = fh.read()
    if len(data) < 20 or data[:4] != b"glTF":
        raise ValueError(f"{path} is not a GLB file")
    length, ctype = struct.unpack("<II", data[12:20])
    if ctype != 0x4E4F534A:
        raise ValueError(f"{path}: first chunk is not JSON")
    return json.loads(data[20:20 + length].decode("utf-8"))


def _mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def _local_matrix(node):
    if "matrix" in node:
        m = node["matrix"]
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    tx, ty, tz = node.get("translation", [0, 0, 0])
    qx, qy, qz, qw = node.get("rotation", [0, 0, 0, 1])
    sx, sy, sz = node.get("scale", [1, 1, 1])
    rot = [
        [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
        [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
        [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
    ]
    return [
        [rot[0][0] * sx, rot[0][1] * sy, rot[0][2] * sz, tx],
        [rot[1][0] * sx, rot[1][1] * sy, rot[1][2] * sz, ty],
        [rot[2][0] * sx, rot[2][1] * sy, rot[2][2] * sz, tz],
        [0, 0, 0, 1],
    ]


def _apply(m, p):
    return [m[i][0] * p[0] + m[i][1] * p[1] + m[i][2] * p[2] + m[i][3] for i in range(3)]


def summarize(path):
    """Return names, world positions/bounds and triangle counts for a GLB."""
    j = read_glb_json(path)
    nodes = j.get("nodes", [])
    accessors = j.get("accessors", [])
    world = {}

    def walk(idx, parent):
        m = _mat_mul(parent, _local_matrix(nodes[idx]))
        world[idx] = m
        for c in nodes[idx].get("children", []):
            walk(c, m)

    ident = [[1 if i == k else 0 for k in range(4)] for i in range(4)]
    roots = set(range(len(nodes)))
    for n in nodes:
        roots -= set(n.get("children", []))
    for r in sorted(roots):
        walk(r, ident)

    info = {}
    total_tris = 0
    for i, n in enumerate(nodes):
        entry = {"position": _apply(world[i], [0, 0, 0]), "triangles": 0, "bounds": None}
        if "mesh" in n:
            mesh = j["meshes"][n["mesh"]]
            lo, hi = [1e9] * 3, [-1e9] * 3
            for prim in mesh["primitives"]:
                if "indices" in prim:
                    entry["triangles"] += accessors[prim["indices"]]["count"] // 3
                else:
                    entry["triangles"] += accessors[prim["attributes"]["POSITION"]]["count"] // 3
                acc = accessors[prim["attributes"]["POSITION"]]
                for corner in ([acc["min"][0], acc["max"][0]]):
                    for cy in (acc["min"][1], acc["max"][1]):
                        for cz in (acc["min"][2], acc["max"][2]):
                            p = _apply(world[i], [corner, cy, cz])
                            lo = [min(a, b) for a, b in zip(lo, p)]
                            hi = [max(a, b) for a, b in zip(hi, p)]
            entry["bounds"] = (lo, hi)
            total_tris += entry["triangles"]
        info[n.get("name", f"node{i}")] = entry
    return {
        "json": j,
        "nodes": info,
        "materials": [m.get("name") for m in j.get("materials", [])],
        "extensions": j.get("extensionsUsed", []),
        "triangles": total_tris,
        "bytes": os.path.getsize(path),
        "images": [(im.get("name"), im.get("mimeType")) for im in j.get("images", [])],
    }


def check(path, nodes=(), materials=(), extra=None):
    """Raise ``AssertionError`` listing every contract violation found."""
    s = summarize(path)
    errors = []
    for n in nodes:
        if n not in s["nodes"]:
            errors.append(f"missing node {n}")
    for m in materials:
        if m not in s["materials"]:
            errors.append(f"missing material {m}")
    if "KHR_draco_mesh_compression" not in s["extensions"]:
        errors.append("Draco extension not used")
    j = s["json"]
    for im in j.get("images", []):
        bv = j["bufferViews"][im["bufferView"]] if "bufferView" in im else None
        if bv is None:
            errors.append(f"image {im.get('name')} is not embedded")
    if extra:
        errors.extend(extra(s))
    if errors:
        raise AssertionError(f"{os.path.basename(path)}: " + "; ".join(errors))
    return s


def _print_summary(path):
    s = summarize(path)
    print(f"{os.path.basename(path)}: {s['bytes'] / 1024:.0f} KiB, {s['triangles']} triangles, "
          f"extensions {', '.join(s['extensions'])}")
    print("  materials: " + ", ".join(s["materials"]))
    for name, e in s["nodes"].items():
        x, y, z = e["position"]
        line = f"  {name:<16} pos ({x:6.2f}, {y:5.2f}, {z:6.2f})  tris {e['triangles']:6d}"
        if e["bounds"]:
            lo, hi = e["bounds"]
            line += "  bounds y {:.2f}..{:.2f}".format(lo[1], hi[1])
        print(line)


if __name__ == "__main__":
    for p in sys.argv[1:]:
        _print_summary(p)
