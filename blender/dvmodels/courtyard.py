"""courtyard.glb: tam quan gate, enclosure walls, brick floor, stone lanterns,
trees and the burner pedestal.

Positions follow the approved prototype (variant "Chính diện đêm rằm"); the
prototype's Three.js coordinates are converted with ``g2b``.
"""

import math
import random
import time

import bpy
from mathutils import Vector

from . import bake
from . import materials as mt
from . import meshkit as mk
from . import texgen as tg
from .meshkit import MeshBuilder, g2b

GATE_Z = -9.5  # Three.js z of the gate centre
PLASTER_UV = (1 / 4.0, 1 / 8.0)  # plaster texture spans 4 m x 8 m
STONE_UV = (1 / 1.2, 1 / 1.2)
WOOD_UV = (1.0, 1.0)
RIB_PITCH = 0.25  # metres between barrel-tile ribs (texture holds 4 per metre)
COURSE = 1.2  # metres of slope per roof texture repeat (4 courses)

LANTERN_ROWS_Z = (-5.0, -1.0, 3.0)
LANTERN_X = 4.2
TREES = [(-12, -15, 1.5), (10, -16, 1.8), (-24, -4, 1.6), (25, 0, 1.4), (-25, 10, 1.3), (24, 12, 1.7), (-4, -19, 1.3)]


# ----------------------------------------------------------------- materials


class Palette:
    """Shared texture images; per-object material copies get their own AO."""

    def __init__(self):
        alb, nrm, rgh = tg.floor_tiles()
        # MR at half size: the exporter would otherwise pack the floor AO (UV1,
        # clamped) into the same image as roughness (UV0, repeating) and both
        # slots would share one sampler.
        self.floor = (tg.to_image("T_Floor_Albedo", alb), tg.to_image("T_Floor_Normal", nrm, True),
                      mt.mr_image("T_Floor_MR", rgh[::2, ::2]))
        alb, nrm, rgh = tg.plaster()
        self.plaster = (tg.to_image("T_Plaster_Albedo", alb), tg.to_image("T_Plaster_Normal", nrm[::2, ::2], True),
                        mt.mr_image("T_Plaster_MR", rgh[::2, ::2]))
        alb, nrm, rgh = tg.roof_tiles()
        self.roof = (tg.to_image("T_Roof_Albedo", alb), tg.to_image("T_Roof_Normal", nrm, True),
                     mt.mr_image("T_Roof_MR", rgh))
        alb, nrm, rgh = tg.stone()
        self.stone = (tg.to_image("T_Stone_Albedo", alb), tg.to_image("T_Stone_Normal", nrm, True),
                      mt.mr_image("T_Stone_MR", rgh))
        alb, nrm, rgh = tg.wood()
        self.wood = (tg.to_image("T_Wood_Albedo", alb), tg.to_image("T_Wood_Normal", nrm, True),
                     mt.mr_image("T_Wood_MR", rgh))
        alb, nrm = tg.bark()
        self.bark = (tg.to_image("T_Bark_Albedo", alb[::2, ::2]), tg.to_image("T_Bark_Normal", nrm[::2, ::2], True))
        self.leaves = tg.to_image("T_Leaves", tg.leaves())

    def _mat(self, name, tex, strength=1.0, **kw):
        alb, nrm, mr = tex
        return mt.pbr(name, albedo=alb, normal=nrm, mr=mr, normal_strength=strength, **kw)

    def plaster_mat(self, name):
        return self._mat(name, self.plaster, 0.8)

    def stone_mat(self, name):
        return self._mat(name, self.stone, 1.0)

    def roof_mat(self, name):
        return self._mat(name, self.roof, 1.0)

    def wood_mat(self, name):
        return self._mat(name, self.wood, 0.6)

    def floor_mat(self, name):
        return self._mat(name, self.floor, 1.0)


# ---------------------------------------------------------------------- roof


def hip_roof(mb, top_mat, under_mat, ridge_mat, cx, cy, base, w, d, h, ridge, lift,
             ribs=True, thick=0.14, nt=14, ornaments=True, crown=False, rafters=True, ridge_size=1.0):
    """Curved hip roof with upturned corners (mái đao cong).

    The surface is a function of the plan position, so the four panels meet
    without cracks. Barrel-tile ribs are real geometry on the top surface;
    the underside is a plain soffit closed to the top by an eave strip.
    """
    hw, hd = w / 2, d / 2
    flare = 0.3 * lift

    def shape(u, v):
        au, av = abs(u), abs(v)
        ru = max(0.0, (au - ridge) / (1 - ridge)) if ridge < 1 else 0.0
        r = max(av, ru)
        corner = min(ru, av) ** 1.5 * r ** 3
        q = 1 - r
        z = h * (0.28 * q + 0.72 * q ** 1.6) + lift * corner
        x = u * hw + math.copysign(flare * corner, u)
        y = v * hd + math.copysign(flare * corner, v)
        return Vector((cx + x, cy + y, base + z))

    def span(t):
        return ridge + (1 - ridge) * (1 - t)

    panels = [
        (lambda s, t: ((2 * s - 1) * span(t), -(1 - t)), w, False),
        (lambda s, t: ((1 - 2 * s) * span(t), (1 - t)), w, False),
        (lambda s, t: (-span(t), (1 - 2 * s) * (1 - t)), d, True),
        (lambda s, t: (span(t), (2 * s - 1) * (1 - t)), d, True),
    ]
    slope_len = math.hypot(hd, h)
    up = Vector((0, 0, 1))
    for uv_fn, eave_len, is_hip in panels:
        ncols = max(2, round(eave_len / RIB_PITCH))
        ns = ncols * 4 if ribs else max(6, ncols)

        def rib(s, t, ncols=ncols, is_hip=is_hip):
            if not ribs:
                return 0.0
            x = (s * ncols) % 1.0
            dd = (x - 0.5) / 0.36
            prof = math.sqrt(max(0.0, 1 - dd * dd))
            edge = min(s, 1 - s) * ncols
            fade = mk.smoothstep(0.4, 1.2, edge)
            if is_hip:
                fade *= min(1.0, (1 - t) * 2.5)
            return 0.055 * prof * fade

        def top(s, t, uv_fn=uv_fn, rib=rib):
            u, v = uv_fn(s, t)
            return shape(u, v) + up * rib(s, t)

        def bottom(s, t, uv_fn=uv_fn):
            u, v = uv_fn(s, t)
            return shape(u, v) - up * thick

        mb.add(mk.grid(top, ns, nt, u_scale=ncols / 4.0, v_scale=slope_len / COURSE), top_mat)
        nb = max(6, ncols)
        mb.add(mk.flip(mk.grid(bottom, nb, 3, u_scale=eave_len, v_scale=slope_len)), under_mat)
        sv, sf, su = [], [], []
        for i in range(ns + 1):
            s = i / ns
            sv.append(tuple(top(s, 0.0)))
            sv.append(tuple(bottom(s, 0.0)))
        for i in range(ns):
            a, b, c, e = 2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2
            sf.append((a, b, c, e))
            u0, u1 = i / ns * ncols / 4.0, (i + 1) / ns * ncols / 4.0
            su.append([(u0, 0.1), (u0, 0.0), (u1, 0.0), (u1, 0.1)])
        mb.add((sv, sf, su), top_mat)

    if rafters:
        n_r = max(2, int(w * ridge * 2 / 0.4))
        for side in (-1, 1):
            for k in range(n_r + 1):
                u = -ridge + 2 * ridge * k / n_r
                p_out = shape(u, side * 0.97)
                p_in = shape(u, side * 0.72)
                zc = min(p_out.z, p_in.z) - thick - 0.035
                yc = (p_out.y + p_in.y) / 2
                ln = abs(p_out.y - p_in.y)
                mb.add(mk.box(0.07, ln, 0.07, p_out.x, yc, zc), under_mat, uv_box=WOOD_UV)

    if not ornaments:
        return shape
    s = ridge_size
    zr = base + h + 0.06 * s
    if ridge > 0.05:
        x0, x1 = cx - ridge * hw - 0.12, cx + ridge * hw + 0.12
        path = [Vector((x0 + (x1 - x0) * k / 8, cy, zr + 0.1 * s)) for k in range(9)]
        mb.add(mk.sweep(path, mk.rect_profile(0.3 * s, 0.26 * s, 0.05 * s)), ridge_mat, uv_box=STONE_UV)
        for sign in (-1, 1):
            xe = cx + sign * (ridge * hw + 0.12)
            mb.add(curl(Vector((xe, cy, zr + 0.1 * s)), sign, 0.32 * s, 0.12 * s), ridge_mat, uv_box=STONE_UV)
    for su_, sv_ in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        pts = []
        for k in range(11):
            t = 1 - k / 10
            pts.append(shape(su_ * span(t), sv_ * (1 - t)) + up * 0.07)
        dh = pts[-1] - pts[-3]
        dh.z = 0
        dh.normalize()
        p0 = pts[-1]
        scales = [1.0] * len(pts)
        for k in range(1, 6):
            e = k / 5
            pts.append(p0 + dh * (0.42 * e * s) + up * (0.32 * e * e * s))
            scales.append(1.0 - 0.3 * e)
        pts.append(pts[-1] + up * 0.14 * s - dh * 0.06 * s)
        scales.append(0.55)
        pts.append(pts[-1] + up * 0.06 * s - dh * 0.1 * s)
        scales.append(0.35)
        mb.add(mk.sweep(pts, mk.rect_profile(0.14 * s, 0.17 * s, 0.03 * s), scales=scales), ridge_mat, uv_box=STONE_UV)
    if crown:
        crown_ornament(mb, ridge_mat, Vector((cx, cy, zr + 0.22 * s)), s)
    return shape


def curl(p0, sign, r0, thick):
    """Scroll-shaped ridge-end ornament rising from ``p0``, curling outward."""
    pts, scales = [], []
    n = 20
    for k in range(n + 1):
        th = -math.pi / 2 + 1.75 * math.pi * k / n
        r = r0 * (1 - 0.42 * k / n)
        cx, cz = p0.x, p0.z + r0
        pts.append(Vector((cx + sign * r * math.cos(th), p0.y, cz + r * math.sin(th))))
        scales.append(1.0 - 0.55 * k / n)
    return mk.sweep(pts, mk.circle_profile(thick, 8), scales=scales, up=(0, 1, 0))


def crown_ornament(mb, mat, c, s):
    """'Mặt nguyệt' disc ring on the top ridge with two flame curls."""
    mb.add(mk.bevel_box(0.36 * s, 0.24 * s, 0.2 * s, c.x, c.y, c.z, 0.03), mat, uv_box=STONE_UV)
    rc = c + Vector((0, 0, 0.42 * s))
    ring = [rc + Vector((0.28 * s * math.cos(a), 0, 0.28 * s * math.sin(a)))
            for a in (k * mk.TAU / 24 for k in range(24))]
    mb.add(mk.sweep(ring, mk.circle_profile(0.045 * s, 8), closed_path=True, up=(0, 1, 0)), mat, uv_box=STONE_UV)
    disc = mk.lathe([(0.0, -0.04 * s), (0.22 * s, -0.04 * s), (0.22 * s, 0.04 * s), (0.0, 0.04 * s)], 20)
    mb.add(mk.transform_piece(disc, mk.translate(rc.x, rc.y, rc.z) @ mk.rot_x(math.pi / 2)), mat, uv_box=STONE_UV)
    for sign in (-1, 1):
        mb.add(curl(rc + Vector((sign * 0.3 * s, 0, -0.32 * s)), sign, 0.16 * s, 0.05 * s), mat, uv_box=STONE_UV)


# ---------------------------------------------------------------------- gate


def curve_extrude(outline, holes, depth, arch_segments=20):
    """Extrude a 2D outline with holes (x, height) through ``depth`` along Y."""
    cu = bpy.data.curves.new("tmp_outline", "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = depth / 2
    cu.resolution_u = arch_segments
    for loop in [outline] + holes:
        sp = cu.splines.new("POLY")
        sp.points.add(len(loop) - 1)
        for p, (x, y) in zip(sp.points, loop):
            p.co = (x, y, 0.0, 1.0)
        sp.use_cyclic_u = True
    obj = bpy.data.objects.new("tmp_outline", cu)
    bpy.context.scene.collection.objects.link(obj)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    verts = [(v.co.x, -v.co.z, v.co.y) for v in me.vertices]
    faces = [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(obj)
    bpy.data.curves.remove(cu)
    bpy.data.meshes.remove(me)
    return verts, faces, None


def arch_loop(x, w, h, y0=0.06, n=20):
    """Opening outline: straight jambs and a semicircular head."""
    r = w / 2
    pts = [(x - r, y0), (x + r, y0)]
    for k in range(n + 1):
        a = math.pi * k / n
        pts.append((x + r * math.cos(a), h - r + r * math.sin(a)))
    return pts


def arch_path(x, w, h, yface, inset, z0, n=20):
    """Path following an arch surround on a wall face (Blender XZ plane)."""
    r = w / 2 + inset
    pts = [Vector((x + r, yface, z0)), Vector((x + r, yface, h - w / 2))]
    for k in range(1, n):
        a = math.pi * k / n
        pts.append(Vector((x + r * math.cos(a), yface, h - w / 2 + r * math.sin(a))))
    pts += [Vector((x - r, yface, h - w / 2)), Vector((x - r, yface, z0))]
    return pts


def lotus_bud(scale=1.0, segs=32):
    prof = [(0.0, 0.0), (0.2, 0.0), (0.2, 0.06), (0.14, 0.1), (0.16, 0.15), (0.25, 0.26),
            (0.28, 0.38), (0.23, 0.52), (0.13, 0.65), (0.04, 0.74), (0.0, 0.76)]
    prof = [(r * scale, z * scale) for r, z in prof]

    def petals(th, z, i):
        return 1.0 + (0.1 * abs(math.cos(4 * th)) ** 0.7 if i >= 4 else 0.0)

    return mk.lathe(prof, segs, radial=petals, phase=math.pi / 8)


def build_gate(pal):
    mats = dict(
        plaster=pal.plaster_mat("GatePlaster"), stone=pal.stone_mat("GateStone"),
        roof=pal.roof_mat("GateRoof"), wood=pal.wood_mat("GateWood"),
    )
    mb = MeshBuilder()
    P, S, R, W = mats["plaster"], mats["stone"], mats["roof"], mats["wood"]
    depth = 1.3
    hy = depth / 2

    # main wall with three arched openings
    outline = [(-6.4, 0), (6.4, 0), (6.4, 4), (2.7, 4), (2.7, 5.5), (-2.7, 5.5), (-2.7, 4), (-6.4, 4)]
    arches = [(0.0, 2.4, 3.7), (-4.4, 1.6, 2.8), (4.4, 1.6, 2.8)]
    holes = [arch_loop(x, w, h) for x, w, h in arches]
    mb.add(curve_extrude(outline, holes, depth), P, uv_box=PLASTER_UV, smooth=False)

    # arch surrounds (front and back) and stone sills
    for x, w, h in arches:
        for yf, upv in ((-hy - 0.035, (0, -1, 0)), (hy + 0.035, (0, 1, 0))):
            prof = [(p[0], p[1]) for p in mk.rect_profile(0.07, 0.2, 0.015)]
            mb.add(mk.sweep(arch_path(x, w, h, yf, 0.1, 0.45), prof, up=upv), P, uv_box=PLASTER_UV)
        mb.add(mk.bevel_box(w + 0.2, depth + 0.3, 0.12, x, 0, 0.42, 0.03), S, uv_box=STONE_UV)
        # keystone
        mb.add(mk.bevel_box(0.22, depth + 0.12, 0.3, x, 0, h + 0.08, 0.03), S, uv_box=STONE_UV)

    # stone plinth between the openings
    for x0, x1 in ((-6.4, -5.2), (-3.6, -1.2), (1.2, 3.6), (5.2, 6.4)):
        mb.add(mk.bevel_box(x1 - x0, depth + 0.12, 0.5, (x0 + x1) / 2, 0, 0.25, 0.03), S, uv_box=STONE_UV)

    # cornice bands
    for x0, x1, z in ((-6.4, -2.7, 3.88), (2.7, 6.4, 3.88), (-2.7, 2.7, 5.4), (-2.7, 2.7, 3.98)):
        mb.add(mk.bevel_box(x1 - x0, depth + 0.16, 0.16, (x0 + x1) / 2, 0, z, 0.03), P, uv_box=PLASTER_UV)
        mb.add(mk.bevel_box(x1 - x0, depth + 0.08, 0.06, (x0 + x1) / 2, 0, z - 0.11, 0.015), P, uv_box=PLASTER_UV)

    # four pillars with plinths, panels, caps and lotus-bud finials
    for x in (-6.4, -2.7, 2.7, 6.4):
        tall = abs(x) < 3
        top = 6.45 if tall else 5.0
        mb.add(mk.bevel_box(0.98, 1.84, 0.5, x, 0, 0.25, 0.04), S, uv_box=STONE_UV)
        mb.add(mk.bevel_box(0.75, 1.6, top - 0.5, x, 0, (top + 0.5) / 2, 0.035), P, uv_box=PLASTER_UV)
        for z in (top - 0.55, 2.2):
            mb.add(mk.bevel_box(0.85, 1.7, 0.1, x, 0, z, 0.02), P, uv_box=PLASTER_UV)
        for yf, upv in ((-0.81, (0, -1, 0)), (0.81, (0, 1, 0))):
            z0, z1 = 0.75, top - 0.85
            frame = [Vector((x - 0.24, yf, z0)), Vector((x + 0.24, yf, z0)),
                     Vector((x + 0.24, yf, z1)), Vector((x - 0.24, yf, z1))]
            mb.add(mk.sweep(frame, mk.rect_profile(0.03, 0.05), closed_path=True, up=upv), P, uv_box=PLASTER_UV)
        mb.add(mk.bevel_box(0.95, 1.8, 0.13, x, 0, top + 0.065, 0.03), S, uv_box=STONE_UV)
        mb.add(mk.bevel_box(1.06, 1.92, 0.1, x, 0, top + 0.18, 0.03), S, uv_box=STONE_UV)
        mb.add(lotus_bud(1.1 if tall else 1.0), S, matrix=mk.translate(x, 0, top + 0.23), uv_box=STONE_UV)

    # timber frames between wall tops and roofs
    for cx_, w_, d_, z0, z1 in ((-4.55, 3.6, 1.5, 3.95, 4.22), (4.55, 3.6, 1.5, 3.95, 4.22),
                                (0, 5.5, 1.6, 5.47, 5.82), (0, 3.6, 1.7, 7.75, 7.92)):
        mb.add(mk.bevel_box(w_, d_, z1 - z0, cx_, 0, (z0 + z1) / 2, 0.02), W, uv_box=WOOD_UV)
        for sgn in (-1, 1):
            for bx in (cx_ - w_ * 0.38, cx_ + w_ * 0.38):
                br = [Vector((bx, sgn * (d_ / 2 - 0.1), z0 - 0.42)), Vector((bx, sgn * (d_ / 2 + 0.12), z0 - 0.3)),
                      Vector((bx, sgn * (d_ / 2 + 0.3), z0 - 0.08)), Vector((bx, sgn * (d_ / 2 + 0.42), z1 - 0.02))]
                mb.add(mk.sweep(br, mk.rect_profile(0.09, 0.08, 0.015)), W, uv_box=WOOD_UV)

    # roofs (prototype dimensions), upper tier drum with round windows
    hip_roof(mb, R, W, S, -4.55, 0, 4.15, 4.6, 3.2, 1.2, 0.45, 0.55, ridge_size=0.85)
    hip_roof(mb, R, W, S, 4.55, 0, 4.15, 4.6, 3.2, 1.2, 0.45, 0.55, ridge_size=0.85)
    hip_roof(mb, R, W, S, 0, 0, 5.75, 7.0, 3.8, 1.3, 0.5, 0.7, ridge_size=1.0)
    mb.add(mk.bevel_box(3.4, 1.5, 1.3, 0, 0, 7.2, 0.03), P, uv_box=PLASTER_UV)
    mb.add(mk.bevel_box(3.56, 1.64, 0.12, 0, 0, 7.66, 0.025), P, uv_box=PLASTER_UV)
    for sgn in (-1, 1):
        yf = sgn * 0.77
        ring = [Vector((0.3 * math.cos(a), yf, 7.17 + 0.3 * math.sin(a))) for a in (k * mk.TAU / 24 for k in range(24))]
        mb.add(mk.sweep(ring, mk.circle_profile(0.045, 8), closed_path=True, up=(0, sgn, 0)), S, uv_box=STONE_UV)
        disc = mk.lathe([(0.0, 0.0), (0.29, 0.0)], 24)
        rot = mk.rot_x(-math.pi / 2) if sgn < 0 else mk.rot_x(math.pi / 2)
        mb.add(mk.transform_piece(disc, mk.translate(0, sgn * 0.755, 7.17) @ rot), W, uv_box=WOOD_UV)
        for a in (math.pi / 4, -math.pi / 4):
            bar = mk.box(0.58, 0.03, 0.035)
            mb.add(mk.transform_piece(bar, mk.translate(0, sgn * 0.765, 7.17) @ mk.rot_y(a)), W, uv_box=WOOD_UV)
    hip_roof(mb, R, W, S, 0, 0, 7.85, 5.2, 3.2, 1.5, 0.42, 0.75, crown=True, ridge_size=1.1)

    # steps and platform in front (Three.js +z is Blender -y)
    mb.add(mk.bevel_box(14.4, 3.4, 0.18, 0, -1.2, 0.09, 0.03), S, uv_box=STONE_UV)
    mb.add(mk.bevel_box(13.6, 3.1, 0.18, 0, -0.65, 0.27, 0.03), S, uv_box=STONE_UV)

    gate = mb.to_object("Gate")
    gate.location = g2b(0, 0, GATE_Z)
    return gate


def build_sign():
    board = mt.pbr("SignBoard", base="#5a130d", rough=0.45)
    gold = mt.pbr("SignGold", base="#d9a441", rough=0.3, metal=1.0, emission="#e6a23a", emission_strength=1.0)
    mb = MeshBuilder()
    mb.add(mk.bevel_box(2.2, 0.1, 0.72, bevel=0.015), board, uv_box=(1 / 2.2, 1 / 0.72))
    frame = [Vector((-1.04, -0.06, -0.3)), Vector((1.04, -0.06, -0.3)), Vector((1.04, -0.06, 0.3)), Vector((-1.04, -0.06, 0.3))]
    mb.add(mk.sweep(frame, mk.circle_profile(0.025, 8), closed_path=True, up=(0, -1, 0)), gold, uv_box=(1, 1))
    mb.add(mk.bevel_box(2.32, 0.14, 0.06, 0, 0, 0.39, 0.02), gold, uv_box=(1, 1))
    mb.add(mk.bevel_box(2.32, 0.14, 0.06, 0, 0, -0.39, 0.02), gold, uv_box=(1, 1))
    for sx in (-1, 1):
        scroll = mk.lathe([(0.0, -0.05), (0.11, -0.05), (0.13, 0.0), (0.11, 0.05), (0.0, 0.05)], 16)
        mb.add(mk.transform_piece(scroll, mk.translate(sx * 1.16, 0, 0) @ mk.rot_x(math.pi / 2)), gold, uv_box=(1, 1))
    obj = mb.to_object("Sign")
    obj.location = g2b(0, 4.6, GATE_Z + 0.72)
    return obj


def build_gate_lanterns():
    body = mt.pbr("RedLampEmissive", base="#5a0f0a", rough=0.55, emission="#ff3a14", emission_strength=1.0)
    trim = mt.pbr("LanternTrim", base="#3a2010", rough=0.4, metal=0.6)
    out = []
    for name, x in (("GateLantern_L", -1.9), ("GateLantern_R", 1.9)):
        mb = MeshBuilder()
        prof = [(0.0, -0.4)] + [(0.34 * math.sin(math.pi * k / 14) + 0.12 * (1 - math.sin(math.pi * k / 14)),
                                 -0.4 + 0.8 * k / 14) for k in range(15)] + [(0.0, 0.4)]

        def ribs(th, z, i):
            return 1.0 - 0.035 * (1 - abs(math.cos(8 * th)))

        mb.add(mk.lathe(prof, 32, radial=ribs), body)
        cap = [(0.0, 0.0), (0.15, 0.0), (0.17, 0.03), (0.15, 0.07), (0.0, 0.07)]
        mb.add(mk.lathe(cap, 16), trim, matrix=mk.translate(0, 0, 0.38))
        mb.add(mk.lathe(cap, 16), trim, matrix=mk.translate(0, 0, -0.45))
        tassel = [(0.0, 0.0), (0.035, 0.0), (0.05, -0.05), (0.07, -0.32), (0.0, -0.34)]
        mb.add(mk.flip(mk.lathe(tassel, 12)), body, matrix=mk.translate(0, 0, -0.45))
        mb.add(mk.lathe([(0.012, 0.0), (0.012, 0.55)], 6), trim, matrix=mk.translate(0, 0, 0.45))
        # bracket arm from the wall face (wall is 0.3 m behind the lantern)
        mb.add(mk.bevel_box(0.06, 0.4, 0.06, 0, 0.2, 1.02, 0.01), trim)
        obj = mb.to_object(name)
        obj.location = g2b(x, 3.35, GATE_Z + 0.95)
        out.append(obj)
    return out


def build_gate_glow():
    mat = mt.pbr("GateGlow", base="#000000", rough=1.0, emission="#ffb45a", emission_strength=1.0)
    mb = MeshBuilder()
    v = [(-6.5, 0, -2.0), (6.5, 0, -2.0), (6.5, 0, 2.0), (-6.5, 0, 2.0)]
    mb.add((v, [(0, 1, 2, 3)], [[(0, 0), (1, 0), (1, 1), (0, 1)]]), mat, smooth=False)
    obj = mb.to_object("GateGlow")
    obj.location = g2b(0, 2.0, GATE_Z - 1.4)
    return obj


# --------------------------------------------------------------------- walls


def build_walls(pal):
    P = pal.plaster_mat("WallPlaster")
    R = pal.roof_mat("WallRoof")
    S = pal.stone_mat("WallStone")
    mb = MeshBuilder()
    t = 0.7
    segments = [  # (x0, z0, x1, z1) in Three.js coordinates along the wall centreline
        (-20.75, GATE_Z, -6.6, GATE_Z), (6.6, GATE_Z, 20.75, GATE_Z),
        (-20.4, GATE_Z - 0.35, -20.4, 14.75), (20.4, GATE_Z - 0.35, 20.4, 14.75),
    ]
    cap_prof = [(-0.66, 0.0), (0.66, 0.0), (0.66, 0.07), (0.0, 0.36), (-0.66, 0.07)]
    perim = sum(math.dist(cap_prof[i], cap_prof[(i + 1) % 5]) for i in range(5))
    for x0, z0, x1, z1 in segments:
        a, b = g2b(x0, 0, z0), g2b(x1, 0, z1)
        length = (b - a).length
        along = (b - a).normalized()
        across = Vector((-along.y, along.x, 0))
        mid = (a + b) / 2
        rot = mk.rot_z(math.atan2(along.y, along.x))

        def place(piece, mat, uvb, cx=0.0, cz=0.0):
            mb.add(piece, mat, matrix=mk.translate(mid.x, mid.y, 0) @ rot, uv_box=uvb)

        place(mk.bevel_box(length, t, 2.5, 0, 0, 1.25, 0.03), P, PLASTER_UV)
        place(mk.bevel_box(length, t + 0.08, 0.4, 0, 0, 0.2, 0.03), S, STONE_UV)
        place(mk.bevel_box(length, t + 0.14, 0.12, 0, 0, 2.42, 0.025), P, PLASTER_UV)
        # gabled tile cap swept along the wall; U runs along the wall, V down the slope
        path = [a + Vector((0, 0, 2.48)), b + Vector((0, 0, 2.48))]
        prof = [(p[1], p[0]) for p in reversed(cap_prof)]  # swapping axes mirrors, so reverse to stay CCW
        v_, f_, u_ = mk.sweep(path, prof, up=(0, 0, 1), u_scale=perim / COURSE, v_scale=1.0)
        u_ = [[(uv[1], uv[0]) for uv in face] for face in u_]
        mb.add((v_, f_, u_), R)
        # pilasters with caps and small lotus buds
        n_p = max(2, round(length / 3.6))
        for k in range(n_p + 1):
            off = -length / 2 + 0.3 + (length - 0.6) * k / n_p
            place(mk.bevel_box(0.5, t + 0.26, 2.85, off, 0, 1.425, 0.03), P, PLASTER_UV)
            place(mk.bevel_box(0.62, t + 0.38, 0.12, off, 0, 2.91, 0.025), S, STONE_UV)
            mb.add(lotus_bud(0.55, 16), S, matrix=mk.translate(mid.x, mid.y, 2.97) @ rot @ mk.translate(off, 0, 0),
                   uv_box=STONE_UV)
    return mb.to_object("Walls")


# --------------------------------------------------------------------- floor


def build_floor(pal):
    mat = pal.floor_mat("FloorBrick")
    xs = [-40.0, -22.0, 22.0, 40.0]
    zs = [-40.0, -12.5, 16.5, 40.0]
    tile = 3.2  # metres per texture repeat (8 x 8 tiles of 0.4 m)
    verts, faces, uvs = [], [], []
    for j in range(3):
        for i in range(3):
            quad = [(xs[i], zs[j + 1]), (xs[i + 1], zs[j + 1]), (xs[i + 1], zs[j]), (xs[i], zs[j])]
            base = len(verts)
            for x, z in quad:
                verts.append(tuple(g2b(x, 0, z)))
            faces.append((base, base + 1, base + 2, base + 3))
            uvs.append([(x / tile, -z / tile) for x, z in quad])
    mb = MeshBuilder()
    mb.add((verts, faces, uvs), mat, smooth=False, weld=True)
    obj = mb.to_object("Floor")
    # UV1: the courtyard interior (x -22..22, z -12.5..16.5) maps to 0..1; outside clamps.
    me = obj.data
    uv1 = me.uv_layers.new(name="UV1")
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            x, z = co.x, -co.y
            uv1.data[li].uv = ((x + 22.0) / 44.0, (16.5 - z) / 29.0)
    me.uv_layers.active = me.uv_layers[0]
    me.uv_layers[0].active_render = True
    return obj


# ------------------------------------------------------------ stone lanterns


def lantern_meshes(stone, glass):
    mb = MeshBuilder()
    base = [(0.0, 0.0), (0.36, 0.0), (0.36, 0.06), (0.32, 0.09), (0.3, 0.16), (0.24, 0.19), (0.0, 0.19)]
    mb.add(mk.lathe(base, 8, phase=math.pi / 8), stone, uv_box=STONE_UV)

    def petals(th, z, i):
        return 1.0 + 0.16 * abs(math.cos(4 * th)) ** 0.6 if 1 <= i <= 3 else 1.0

    lotus = [(0.0, 0.19), (0.2, 0.19), (0.24, 0.24), (0.21, 0.3), (0.15, 0.33), (0.0, 0.33)]
    mb.add(mk.lathe(lotus, 32, radial=petals), stone, uv_box=STONE_UV)
    col = [(0.13, 0.32), (0.12, 0.6), (0.14, 0.62), (0.14, 0.66), (0.12, 0.68), (0.11, 1.0), (0.0, 1.0)]
    mb.add(mk.lathe(col, 8, phase=math.pi / 8), stone, uv_box=STONE_UV)
    mb.add(mk.lathe([(0.0, 0.98), (0.2, 0.98), (0.26, 1.04), (0.0, 1.04)], 8, phase=math.pi / 8), stone, uv_box=STONE_UV)
    mb.add(mk.bevel_box(0.52, 0.52, 0.09, 0, 0, 1.085, 0.02), stone, uv_box=STONE_UV)
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.add(mk.bevel_box(0.07, 0.07, 0.36, sx * 0.165, sy * 0.165, 1.31, 0.012), stone, uv_box=STONE_UV)
    mb.add(mk.bevel_box(0.44, 0.44, 0.06, 0, 0, 1.51, 0.015), stone, uv_box=STONE_UV)
    hip_roof(mb, stone, stone, stone, 0, 0, 1.54, 0.8, 0.8, 0.3, 0.06, 0.12, ribs=False, thick=0.06,
             nt=8, ornaments=False, rafters=False)
    mb.add(lotus_bud(0.4, 16), stone, matrix=mk.translate(0, 0, 1.8), uv_box=STONE_UV)
    lantern = mb.to_object("StoneLanternMesh")
    gb = MeshBuilder()
    gb.add(mk.box(0.27, 0.27, 0.3, 0, 0, 1.31), glass, uv_box=(1, 1), smooth=False)
    glass_obj = gb.to_object("LampGlassMesh")
    return lantern.data, glass_obj.data, (lantern, glass_obj)


# ---------------------------------------------------------------- pedestal


def unwrapped(piece):
    """Drop a piece's own UVs so the builder box-maps it. A lathe's polar UVs smear a stone texture
    radially across flat caps, which reads as wood grain."""
    verts, faces, _ = piece
    return verts, faces, None


def build_pedestal(pal):
    mat = pal.stone_mat("PedestalStone")
    prof = [(0.0, 0.0), (1.62, 0.0), (1.62, 0.05), (1.55, 0.09), (1.52, 0.21), (1.44, 0.25), (1.27, 0.25),
            (1.27, 0.29), (1.2, 0.32), (1.17, 0.44), (1.22, 0.46), (1.24, 0.5), (0.0, 0.5)]
    mb = MeshBuilder()
    mb.add(unwrapped(mk.lathe(prof, 8, phase=math.pi / 8)), mat, uv_box=STONE_UV)
    # carved recessed panels on the lower tier faces
    for k in range(8):
        a = math.pi / 8 + k * mk.TAU / 8 + mk.TAU / 16
        apothem = 1.52 * math.cos(math.pi / 8)
        panel = mk.bevel_box(0.62, 0.03, 0.08, 0, 0, 0, 0.01)
        m = mk.rot_z(a) @ mk.translate(apothem + 0.005, 0, 0.15) @ mk.rot_z(math.pi / 2)
        mb.add(mk.transform_piece(panel, m), mat, uv_box=STONE_UV)
    obj = mb.to_object("Pedestal")
    return obj


# --------------------------------------------------------------------- trees


def tree_pieces(seed, s):
    rnd = random.Random(seed)
    bark, cards = [], []
    up = Vector((0, 0, 1))

    def leaf_cluster(c, n, radius):
        for _ in range(n):
            off = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.7, 0.8)))
            if off.length > 1:
                off.normalize()
            p = c + Vector((off.x * radius, off.y * radius, off.z * radius * 0.7))
            size = rnd.uniform(0.6, 0.95) * s ** 0.6
            nrm = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.2, 1))).normalized()
            t1 = nrm.cross(up)
            if t1.length < 1e-3:
                t1 = Vector((1, 0, 0))
            t1.normalize()
            t2 = nrm.cross(t1).normalized()
            spin = rnd.uniform(0, mk.TAU)
            a1 = t1 * math.cos(spin) + t2 * math.sin(spin)
            a2 = nrm.cross(a1)
            h = size / 2
            cards.append([p - a1 * h - a2 * h, p + a1 * h - a2 * h, p + a1 * h + a2 * h, p - a1 * h + a2 * h])

    def branch(p0, d, length, radius, depth):
        nseg = max(3, int(length / (0.45 * s)) + 1)
        pts, radii = [], []
        p = p0.copy()
        d = d.normalized()
        for i in range(nseg + 1):
            pts.append(p.copy())
            radii.append(radius * (1 - 0.7 * i / nseg) * (1.6 if depth == 0 and i == 0 else 1.0))
            jit = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.4, 0.7))) * 0.16
            d = (d + jit + up * (0.06 if depth else 0.02)).normalized()
            p = p + d * (length / nseg)
        sides = (8, 6, 5, 4)[depth]
        bark.append(mk.sweep(pts, mk.circle_profile(1.0, sides), scales=radii, u_scale=1.0, v_scale=0.6))
        if depth == 0:
            n_main = rnd.randint(5, 6)
            for k in range(n_main):
                idx = rnd.randint(int(nseg * 0.55), nseg - 1) if k else nseg - 1
                az = k * mk.TAU / n_main + rnd.uniform(-0.4, 0.4)
                el = rnd.uniform(0.35, 0.9) if k else 1.2
                dd = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
                branch(pts[idx], dd, rnd.uniform(2.2, 3.2) * s, radii[idx] * 0.62, 1)
        elif depth < 3:
            n_sub = rnd.randint(2, 3) if depth == 1 else rnd.randint(1, 2)
            for _ in range(n_sub):
                idx = rnd.randint(max(1, nseg // 3), nseg)
                az = rnd.uniform(0, mk.TAU)
                side = Vector((math.cos(az), math.sin(az), rnd.uniform(-0.1, 0.5)))
                dd = (d * 0.8 + side * 0.7).normalized()
                branch(pts[idx], dd, length * rnd.uniform(0.45, 0.65), radii[min(idx, nseg)] * 0.7, depth + 1)
            if depth >= 1:
                leaf_cluster(pts[-1], 8 if depth == 1 else 14, 0.75 * s)
        else:
            leaf_cluster(pts[-1], 18, 0.8 * s)

    lean = Vector((rnd.uniform(-0.12, 0.12), rnd.uniform(-0.12, 0.12), 1.0))
    branch(Vector((0, 0, -0.1)), lean, 3.4 * s, 0.3 * s, 0)
    verts, faces, uvs = [], [], []
    for quad in cards:
        b = len(verts)
        verts.extend(tuple(q) for q in quad)
        faces.append((b, b + 1, b + 2, b + 3))
        uvs.append([(0, 0), (1, 0), (1, 1), (0, 1)])
    return mk.merge(*bark), (verts, faces, uvs)


def build_trees(pal):
    bark = mt.pbr("Bark", albedo=pal.bark[0], normal=pal.bark[1], rough=0.95, vertex_color=True)
    leaves = mt.pbr("Leaves", albedo=pal.leaves, rough=0.75, alpha_clip=True, vertex_color=True, double_sided=True)
    out = []
    for i, (x, z, s) in enumerate(TREES, start=1):
        bark_piece, leaf_piece = tree_pieces(1000 + i * 17, s)
        mb = MeshBuilder()
        mb.add(bark_piece, bark)
        mb.add(leaf_piece, leaves, smooth=False, weld=False)
        obj = mb.to_object(f"Tree_{i}", sharp_angle=180)
        obj.location = g2b(x, 0, z)
        out.append(obj)
    return out


# --------------------------------------------------------------------- build


def build():
    """Create every courtyard object, bake AO and return the contract names."""
    t0 = time.time()
    pal = Palette()
    floor = build_floor(pal)
    gate = build_gate(pal)
    sign = build_sign()
    lamps = build_gate_lanterns()
    glow = build_gate_glow()
    walls = build_walls(pal)
    pedestal = build_pedestal(pal)

    stone_mat = pal.stone_mat("LanternStone")
    glass_mat = mt.pbr("LampEmissive", base="#2a1a0c", rough=0.6, emission="#ffb04a", emission_strength=1.0)
    lantern_me, glass_me, temps = lantern_meshes(stone_mat, glass_mat)
    lanterns = []
    n = 1
    for z in LANTERN_ROWS_Z:
        for sx in (-1, 1):
            lo = bpy.data.objects.new(f"StoneLantern_{n}", lantern_me)
            bpy.context.scene.collection.objects.link(lo)
            lo.location = g2b(sx * LANTERN_X, 0, z)
            go = bpy.data.objects.new(f"LampGlass_{n}", glass_me)
            bpy.context.scene.collection.objects.link(go)
            go.parent = lo
            lanterns.append(lo)
            n += 1
    for t in temps:
        bpy.data.objects.remove(t)
    lantern_me.name = "StoneLantern"
    glass_me.name = "LampGlass"
    trees = build_trees(pal)

    print(f"[courtyard] geometry and textures ready in {time.time() - t0:.1f}s")
    # Ambient occlusion: each object is occluded by everything else present.
    bake.bake_ao_texture(gate, "AO_Gate", 1024, samples=32, distance=1.4, blur_passes=1)
    bake.bake_ao_texture(walls, "AO_Walls", 1024, samples=24, distance=1.0, blur_passes=1)
    bake.bake_ao_texture(lanterns[0], "AO_StoneLantern", 256, samples=48, distance=0.5, blur_passes=1)
    bake.bake_ao_texture(pedestal, "AO_Pedestal", 256, samples=48, distance=0.6, blur_passes=1)
    bake.bake_ao_texture(floor, "AO_Floor", 1024, samples=24, distance=1.6, blur_passes=2, make_uv=False,
                         power=0.9, white_border=24)
    t1 = time.time()
    for tr in trees:
        bake.bake_ao_vertex(tr, samples=16, distance=1.6, floor=0.3)
    print(f"[bake] tree vertex AO in {time.time() - t1:.1f}s")
    return {
        "nodes": ["Floor", "Gate", "Walls", "Sign", "GateGlow", "GateLantern_L", "GateLantern_R", "Pedestal"]
        + [f"StoneLantern_{i}" for i in range(1, 7)] + [f"LampGlass_{i}" for i in range(1, 7)]
        + [t.name for t in trees],
        "materials": ["LampEmissive", "RedLampEmissive", "GateGlow", "SignGold"],
        "objects": [floor, gate, sign, glow, walls, pedestal] + lamps + lanterns + trees,
    }
