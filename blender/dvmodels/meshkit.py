"""Geometry helpers: a mesh builder plus lathe, sweep, grid and box generators.

Generators return plain ``(verts, faces, uvs)`` lists in local coordinates so
they stay deterministic and easy to transform; :class:`MeshBuilder` merges the
pieces into one bmesh with per-face materials and a UV0 layer.
"""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

TAU = math.tau


def g2b(x, y, z):
    """Convert a Three.js/glTF position (Y up, +Z toward camera) to Blender."""
    return Vector((x, -z, y))


def smoothstep(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def translate(x, y, z):
    return Matrix.Translation((x, y, z))


def rot_z(a):
    return Matrix.Rotation(a, 4, "Z")


def rot_x(a):
    return Matrix.Rotation(a, 4, "X")


def rot_y(a):
    return Matrix.Rotation(a, 4, "Y")


def scale3(sx, sy, sz):
    return Matrix.Diagonal((sx, sy, sz, 1.0))


class MeshBuilder:
    """Accumulates geometry pieces into one bmesh with material slots and UV0."""

    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.materials = []

    def mat_index(self, mat):
        if mat not in self.materials:
            self.materials.append(mat)
        return self.materials.index(mat)

    def add(self, piece, mat, matrix=None, uv_box=None, smooth=True, weld=True):
        """Add a ``(verts, faces, uvs)`` piece.

        ``uvs`` may be None, in which case box mapping is used with
        ``uv_box = (horizontal_scale, vertical_scale)`` in UV units per metre.
        With ``weld`` coincident vertices inside the piece are merged and the
        faces that collapse are reduced or dropped.
        """
        verts, faces, uvs = piece
        bm = self.bm
        mi = self.mat_index(mat)
        if matrix is not None:
            verts = [matrix @ Vector(v) for v in verts]
        else:
            verts = [Vector(v) for v in verts]
        remap = list(range(len(verts)))
        if weld:
            seen = {}
            for i, v in enumerate(verts):
                key = (round(v.x, 5), round(v.y, 5), round(v.z, 5))
                remap[i] = seen.setdefault(key, i)
        bverts = {}
        out = []
        for fi, f in enumerate(faces):
            idx, fuv = [], []
            for k, vi in enumerate(f):
                r = remap[vi]
                if idx and idx[-1] == r:
                    continue
                idx.append(r)
                if uvs is not None:
                    fuv.append(uvs[fi][k])
            if len(idx) > 1 and idx[0] == idx[-1]:
                idx.pop()
                if fuv:
                    fuv.pop()
            if len(set(idx)) < 3 or len(set(idx)) != len(idx):
                continue
            for r in idx:
                if r not in bverts:
                    bverts[r] = bm.verts.new(verts[r])
            try:
                face = bm.faces.new([bverts[r] for r in idx])
            except ValueError:
                continue  # an identical face already exists in this mesh
            face.material_index = mi
            face.smooth = smooth
            if uvs is not None:
                for loop, uv in zip(face.loops, fuv):
                    loop[self.uv].uv = uv
            out.append(face)
        if uvs is None:
            su, sv = uv_box if uv_box else (1.0, 1.0)
            for face in out:
                face.normal_update()
                box_uv_face(face, self.uv, su, sv)
        return out

    def to_object(self, name, sharp_angle=40.0, collection=None):
        """Create a mesh object, marking edges sharper than ``sharp_angle``."""
        bm = self.bm
        bm.normal_update()
        limit = math.radians(sharp_angle)
        for e in bm.edges:
            if len(e.link_faces) == 2:
                try:
                    ang = e.calc_face_angle()
                except ValueError:
                    ang = math.pi
                e.smooth = ang < limit
            else:
                e.smooth = True
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for m in self.materials:
            me.materials.append(m)
        obj = bpy.data.objects.new(name, me)
        (collection or bpy.context.scene.collection).objects.link(obj)
        return obj


def box_uv_face(face, layer, su, sv):
    """Planar box mapping; vertical faces map height to V so stains run downward."""
    n = face.normal
    ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
    for loop in face.loops:
        co = loop.vert.co
        if az >= ax and az >= ay:
            loop[layer].uv = (co.x * su, co.y * su)
        elif ax >= ay:
            loop[layer].uv = (co.y * su, co.z * sv)
        else:
            loop[layer].uv = (co.x * su, co.z * sv)


# ---------------------------------------------------------------- primitives


def box(sx, sy, sz, cx=0.0, cy=0.0, cz=0.0):
    """Axis-aligned box centred on (cx, cy, cz) with outward faces."""
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    v = [(cx + x * hx, cy + y * hy, cz + z * hz) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)]
    f = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    return v, f, None


def bevel_box(sx, sy, sz, cx=0.0, cy=0.0, cz=0.0, bevel=0.02, segments=1):
    """Box with chamfered edges so silhouettes catch light."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx + cx, v.co.y * sy + cy, v.co.z * sz + cz))
    b = min(bevel, 0.45 * min(sx, sy, sz))
    if b > 1e-4:
        bmesh.ops.bevel(
            bm, geom=list(bm.edges) + list(bm.verts), offset=b, offset_type="OFFSET",
            segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True,
        )
    return bm_to_piece(bm)


def bm_to_piece(bm, uv_layer=None):
    bm.verts.index_update()
    verts = [tuple(v.co) for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    uvs = None
    if uv_layer is not None:
        uvs = [[tuple(l[uv_layer].uv) for l in f.loops] for f in bm.faces]
    bm.free()
    return verts, faces, uvs


def lathe(profile, segs, radial=None, phase=0.0, u_scale=1.0, v_scale=1.0, arc=TAU):
    """Revolve ``profile`` [(r, z), ...] around Z.

    The profile winding decides the facing: a profile climbing upward faces
    outward. ``radial(theta, z, i)`` may return a radius multiplier for
    petals, ribs or flutes.
    """
    verts, faces, uvs = [], [], []
    lengths = [0.0]
    for i in range(1, len(profile)):
        (r0, z0), (r1, z1) = profile[i - 1], profile[i]
        lengths.append(lengths[-1] + math.hypot(r1 - r0, z1 - z0))
    cols = segs + 1
    for i, (r, z) in enumerate(profile):
        for j in range(cols):
            th = phase + arc * j / segs
            m = radial(th, z, i) if radial else 1.0
            verts.append((r * m * math.cos(th), r * m * math.sin(th), z))
    for i in range(len(profile) - 1):
        for j in range(segs):
            a, b = i * cols + j, i * cols + j + 1
            c, d = (i + 1) * cols + j + 1, (i + 1) * cols + j
            faces.append((a, b, c, d))
            uvs.append([
                (j / segs * u_scale, lengths[i] * v_scale),
                ((j + 1) / segs * u_scale, lengths[i] * v_scale),
                ((j + 1) / segs * u_scale, lengths[i + 1] * v_scale),
                (j / segs * u_scale, lengths[i + 1] * v_scale),
            ])
    # A full revolution duplicates the seam column; MeshBuilder.add welds the
    # positions while the per-loop UVs keep their seam.
    return verts, faces, uvs


def _frames(path, up):
    n = len(path)
    tangents = []
    for i in range(n):
        a = path[max(i - 1, 0)]
        b = path[min(i + 1, n - 1)]
        t = (b - a)
        if t.length < 1e-9:
            t = Vector((0, 0, 1))
        tangents.append(t.normalized())
    up = Vector(up)
    t0 = tangents[0]
    nrm = up - t0 * up.dot(t0)
    if nrm.length < 1e-6:
        alt = Vector((1, 0, 0)) if abs(t0.x) < 0.9 else Vector((0, 1, 0))
        nrm = alt - t0 * alt.dot(t0)
    nrm.normalize()
    normals = [nrm]
    for i in range(1, n):
        q = tangents[i - 1].rotation_difference(tangents[i])
        nn = q @ normals[-1]
        nn = nn - tangents[i] * nn.dot(tangents[i])
        normals.append(nn.normalized())
    return tangents, normals


def sweep(path, profile, scales=None, up=(0, 0, 1), caps=True, closed_path=False, u_scale=1.0, v_scale=1.0):
    """Sweep a closed 2D ``profile`` (counter-clockwise in the normal/binormal
    plane) along ``path`` with parallel-transport frames. Faces point outward.
    """
    path = [Vector(p) for p in path]
    if closed_path:
        path = path + [path[0]]
    tangents, normals = _frames(path, up)
    if closed_path:
        tangents[0] = tangents[-1] = ((path[1] - path[-2]).normalized())
    np_ = len(profile)
    cols = np_ + 1
    perim = [0.0]
    for k in range(np_):
        a, b = profile[k], profile[(k + 1) % np_]
        perim.append(perim[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    total = perim[-1] or 1.0
    arc = [0.0]
    for i in range(1, len(path)):
        arc.append(arc[-1] + (path[i] - path[i - 1]).length)
    verts, faces, uvs = [], [], []
    for i, p in enumerate(path):
        t, nn = tangents[i], normals[i]
        bn = t.cross(nn)
        s = scales[i] if scales else 1.0
        sx, sy = (s if isinstance(s, tuple) else (s, s))
        for k in range(cols):
            px, py = profile[k % np_]
            verts.append(tuple(p + nn * (px * sx) + bn * (py * sy)))
    for i in range(len(path) - 1):
        for k in range(np_):
            a, b = i * cols + k, i * cols + k + 1
            c, d = (i + 1) * cols + k + 1, (i + 1) * cols + k
            faces.append((a, b, c, d))
            uvs.append([
                (perim[k] / total * u_scale, arc[i] * v_scale),
                (perim[k + 1] / total * u_scale, arc[i] * v_scale),
                (perim[k + 1] / total * u_scale, arc[i + 1] * v_scale),
                (perim[k] / total * u_scale, arc[i + 1] * v_scale),
            ])
    if caps and not closed_path:
        last = (len(path) - 1) * cols
        faces.append(tuple(range(np_ - 1, -1, -1)))
        uvs.append([(0.5 + 0.5 * profile[k][0], 0.5 + 0.5 * profile[k][1]) for k in range(np_ - 1, -1, -1)])
        faces.append(tuple(last + k for k in range(np_)))
        uvs.append([(0.5 + 0.5 * profile[k][0], 0.5 + 0.5 * profile[k][1]) for k in range(np_)])
    return verts, faces, uvs


def circle_profile(r, n, rx=None):
    rx = r if rx is None else rx
    return [(rx * math.cos(TAU * k / n), r * math.sin(TAU * k / n)) for k in range(n)]


def rect_profile(w, h, chamfer=0.0):
    """Rectangle (width along the frame normal, height along the binormal)."""
    hw, hh, c = w / 2, h / 2, min(chamfer, w / 2 * 0.9, h / 2 * 0.9)
    if c <= 0:
        return [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]
    return [(-hw + c, -hh), (hw - c, -hh), (hw, -hh + c), (hw, hh - c),
            (hw - c, hh), (-hw + c, hh), (-hw, hh - c), (-hw, -hh + c)]


def grid(fn, nu, nv, u_scale=1.0, v_scale=1.0):
    """Surface from ``fn(s, t) -> (x, y, z)`` on [0,1]^2; faces follow
    (+s, +t) winding, so the normal is ds x dt."""
    verts, faces, uvs = [], [], []
    for j in range(nv + 1):
        for i in range(nu + 1):
            verts.append(tuple(fn(i / nu, j / nv)))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + nu + 2, a + nu + 1))
            uvs.append([
                (i / nu * u_scale, j / nv * v_scale), ((i + 1) / nu * u_scale, j / nv * v_scale),
                ((i + 1) / nu * u_scale, (j + 1) / nv * v_scale), (i / nu * u_scale, (j + 1) / nv * v_scale),
            ])
    return verts, faces, uvs


def merge(*pieces):
    """Concatenate pieces that share one material and UV strategy."""
    verts, faces, uvs = [], [], []
    has_uv = all(p[2] is not None for p in pieces)
    for v, f, u in pieces:
        off = len(verts)
        verts.extend(v)
        faces.extend(tuple(i + off for i in face) for face in f)
        if has_uv:
            uvs.extend(u)
    return verts, faces, (uvs if has_uv else None)


def transform_piece(piece, matrix):
    v, f, u = piece
    return [tuple(matrix @ Vector(p)) for p in v], f, u


def flip(piece):
    v, f, u = piece
    nf = [tuple(reversed(face)) for face in f]
    nu = [list(reversed(x)) for x in u] if u is not None else None
    return v, nf, nu


def triangle_count(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)
