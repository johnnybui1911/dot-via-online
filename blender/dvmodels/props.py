"""props.glb: Coin, Ingot, Envelope (instanced by the runtime) and Paper.

Every prop is centred at the origin. In Three.js terms: the coin lies flat
(axis +Y), the ingot opens upward (+Y) with its length along X, and the
envelope and paper stand upright in the XY plane facing +Z, like the
prototype's PlaneGeometry. Triangle counts stay low because hundreds of
coins and envelopes are drawn at once.
"""

import math

from . import bake
from . import materials as mt
from . import meshkit as mk
from . import texgen as tg
from .meshkit import MeshBuilder

COIN_R = 0.13


def _ring_loft(rings, n):
    """Closed loft through rings given as (kind, size, z); kind 'sq' or 'c'.

    The ring list is a closed cross-section loop, ordered so faces point out.
    """
    verts, faces, uvs = [], [], []
    cols = n + 1
    for kind, size, z in rings:
        for j in range(cols):
            th = mk.TAU * j / n
            c, s = math.cos(th), math.sin(th)
            r = size / max(abs(c), abs(s)) if kind == "sq" else size
            verts.append((r * c, r * s, z))
    m = len(rings)
    for i in range(m):
        i2 = (i + 1) % m
        for j in range(n):
            a, b = i * cols + j, i * cols + j + 1
            cc, d = i2 * cols + j + 1, i2 * cols + j
            faces.append((a, b, cc, d))
            uvs.append([(verts[k][0] / (2 * COIN_R) + 0.5, verts[k][1] / (2 * COIN_R) + 0.5) for k in (a, b, cc, d)])
    return verts, faces, uvs


def build_coin(gold):
    hz, fz = 0.011, 0.0065
    rings = [
        ("sq", 0.032, -hz), ("sq", 0.032, hz),  # hole wall
        ("sq", 0.046, hz), ("sq", 0.046, fz),  # raised square rim
        ("c", 0.112, fz), ("c", 0.112, hz),  # field up to the outer rim
        ("c", COIN_R, hz), ("c", COIN_R, -hz),  # outer rim and edge
        ("c", 0.112, -hz), ("c", 0.112, -fz),  # back face mirrors the front
        ("sq", 0.046, -fz), ("sq", 0.046, -hz),
    ]
    # Walking the cross-section from the hole outward over the top, the
    # (theta x profile) winding points away from the coin body.
    mb = MeshBuilder()
    mb.add(mk.flip(_ring_loft(rings, 24)), gold)
    return mb.to_object("Coin", sharp_angle=50)


def build_ingot(gold):
    L, W, H = 0.36, 0.2, 0.12
    a, b = L / 2, W / 2
    nu, nv = 24, 12
    verts, faces = [], []
    for i in range(nv + 1):
        phi = -math.pi / 2 + math.pi * i / nv
        for j in range(nu + 1):
            th = mk.TAU * j / nu
            cp, sp = math.cos(phi), math.sin(phi)
            ex = 0.7
            x = a * math.copysign(abs(cp * math.cos(th)) ** ex, cp * math.cos(th))
            y = b * math.copysign(abs(cp * math.sin(th)) ** ex, cp * math.sin(th))
            z = (H / 2) * math.copysign(abs(sp) ** 0.8, sp)
            if z > 0:
                k = (x / a) ** 2
                z = z * (0.3 + 2.3 * k ** 2)
                y *= 1.0 + 0.25 * z / H
            else:
                z = max(z, -H * 0.35)
            verts.append((x, y, z))
    for i in range(nv):
        for j in range(nu):
            p = i * (nu + 1) + j
            faces.append((p, p + 1, p + nu + 2, p + nu + 1))
    mb = MeshBuilder()
    mb.add((verts, faces, None), gold, uv_box=(4, 4))
    dome = mk.lathe([(0.0, 0.0), (0.07, 0.0), (0.068, 0.02), (0.05, 0.045), (0.025, 0.058), (0.0, 0.062)], 16)
    mb.add(dome, gold, matrix=mk.translate(0, 0, H * 0.12) @ mk.scale3(1.15, 0.9, 1.0), uv_box=(4, 4))
    obj = mb.to_object("Ingot", sharp_angle=70)
    # centre the bounding box on the origin
    zs = [v.co.z for v in obj.data.vertices]
    off = (max(zs) + min(zs)) / 2
    for v in obj.data.vertices:
        v.co.z -= off
    return obj


def build_envelope():
    alb, rough, metal = tg.envelope()
    mat = mt.pbr("EnvelopeRed", albedo=tg.to_image("T_Envelope_Albedo", alb),
                 mr=mt.mr_image("T_Envelope_MR", rough, metal))
    w, t, h = 0.42, 0.006, 0.21
    hx, hy, hz = w / 2, t / 2, h / 2
    v = [(x, y, z) for z in (-hz, hz) for y in (-hy, hy) for x in (-hx, hx)]
    # indices: 0(-x,-y,-z) 1(+x,-y,-z) 2(-x,+y,-z) 3(+x,+y,-z) 4..7 same at +z
    plain = (0.5, 0.97)  # a plain red texel strip at the top border
    faces = [
        ((0, 1, 5, 4), [(0, 0), (1, 0), (1, 1), (0, 1)]),  # front (-Y) carries the emblem
        ((3, 2, 6, 7), [plain] * 4),  # back
        ((2, 0, 4, 6), [plain] * 4),
        ((1, 3, 7, 5), [plain] * 4),
        ((2, 3, 1, 0), [plain] * 4),
        ((4, 5, 7, 6), [plain] * 4),
    ]
    mb = MeshBuilder()
    mb.add((v, [f for f, _ in faces], [u for _, u in faces]), mat, smooth=False, weld=False)
    return mb.to_object("Envelope")


def build_paper():
    mat = mt.pbr("Paper", base="#f1dc9c", rough=0.9, double_sided=True)
    hx, hz = 0.95 / 2, 1.48 / 2
    v = [(-hx, 0, -hz), (hx, 0, -hz), (hx, 0, hz), (-hx, 0, hz)]
    mb = MeshBuilder()
    mb.add((v, [(0, 1, 2, 3)], [[(0, 0), (1, 0), (1, 1), (0, 1)]]), mat, smooth=False)
    return mb.to_object("Paper")


def build():
    coin = build_coin(mt.pbr("CoinGold", base="#ffc94a", rough=0.25, metal=1.0))
    ingot = build_ingot(mt.pbr("IngotGold", base="#ffc94a", rough=0.22, metal=1.0))
    envelope = build_envelope()
    paper = build_paper()
    # Bake each prop alone so neighbours do not shadow it.
    objs = [coin, ingot, envelope, paper]
    for target, size in ((coin, 128), (ingot, 256)):
        for o in objs:
            o.hide_render = o is not target
        bake.bake_ao_texture(target, f"AO_{target.name}", size, samples=64, distance=0.05, blur_passes=1)
    for o in objs:
        o.hide_render = False
    return {"nodes": ["Coin", "Ingot", "Envelope", "Paper"], "materials": [], "objects": objs}

