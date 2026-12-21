"""Procedural textures generated with numpy (seeded, tileable, nothing downloaded).

Arrays are (height, width, channels) float32 in 0..1 with row 0 at the bottom
(V = 0), which is the row order Blender uses for ``Image.pixels``. Colour maps
are authored directly in sRGB values; data maps (normal, roughness) are stored
as Non-Color images.
"""

import bpy
import numpy as np


def rng(seed):
    return np.random.default_rng(seed)


def value_noise(h, w, cy, cx, r):
    """Periodic value noise with ``cy x cx`` lattice cells, smooth interpolation."""
    g = r.random((cy, cx)).astype(np.float32)
    ys = np.arange(h, dtype=np.float32) * cy / h
    xs = np.arange(w, dtype=np.float32) * cx / w
    y0 = np.floor(ys).astype(int)
    x0 = np.floor(xs).astype(int)
    fy = ys - y0
    fx = xs - x0
    fy = fy * fy * (3 - 2 * fy)
    fx = fx * fx * (3 - 2 * fx)
    y1 = (y0 + 1) % cy
    x1 = (x0 + 1) % cx
    y0 %= cy
    x0 %= cx
    a = g[y0][:, x0]
    b = g[y0][:, x1]
    c = g[y1][:, x0]
    d = g[y1][:, x1]
    fx = fx[None, :]
    fy = fy[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(h, w, cy, cx, r, octaves=5, gain=0.5):
    total = np.zeros((h, w), np.float32)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        my, mx = cy * 2 ** o, cx * 2 ** o
        if my > h or mx > w:
            break
        total += amp * value_noise(h, w, my, mx, r)
        norm += amp
        amp *= gain
    return total / norm


def normalize01(a):
    lo, hi = float(a.min()), float(a.max())
    return (a - lo) / (hi - lo + 1e-8)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t, dtype=np.float32)
    if t.ndim == 2 and (np.ndim(a) in (1, 3) or np.ndim(b) in (1, 3)):  # colour operands
        t = t[..., None]
    return a * (1 - t) + b * t


def color(rgb, shape):
    return np.broadcast_to(np.array(rgb, np.float32), shape + (3,)).copy()


def normal_from_height(hgt, strength):
    """Tangent-space normal map (OpenGL convention, +Y along +V)."""
    dx = (np.roll(hgt, -1, axis=1) - np.roll(hgt, 1, axis=1)) * 0.5
    dy = (np.roll(hgt, -1, axis=0) - np.roll(hgt, 1, axis=0)) * 0.5
    n = np.stack([-dx * strength, -dy * strength, np.ones_like(hgt)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def blur(a, passes=1):
    """Cheap periodic 3x3 box blur."""
    for _ in range(passes):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0)) / 3.0
        a = (a + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 3.0
    return a


def to_image(name, arr, data=False):
    """Create (or replace) a Blender image from an array."""
    arr = np.clip(arr, 0.0, 1.0).astype(np.float32)
    if arr.ndim == 2:
        arr = np.repeat(arr[..., None], 3, axis=-1)
    h, w, c = arr.shape
    has_alpha = c == 4
    if not has_alpha:
        arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], axis=-1)
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name, w, h, alpha=has_alpha)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    img.alpha_mode = "STRAIGHT"
    img.pixels.foreach_set(arr.ravel())
    img.pack()
    return img


# ------------------------------------------------------------------ recipes


def floor_tiles(size=1024, tiles=8, seed=11):
    """Square terracotta courtyard tiles (gạch bát), worn and rain-wet."""
    r = rng(seed)
    n = size
    t = n // tiles
    yy, xx = np.mgrid[0:n, 0:n]
    tx, ty = xx // t, yy // t
    fx, fy = (xx % t) / t, (yy % t) / t
    edge = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy))
    mortar = 1.0 - smoothstep(0.022, 0.045, edge)
    tile_rand = r.random((tiles, tiles, 6)).astype(np.float32)
    tr = tile_rand[ty, tx]
    fine = fbm(n, n, 32, 32, r, 5)
    blotch = fbm(n, n, 6, 6, r, 4)
    puddle = fbm(n, n, 3, 3, r, 4)
    chips = smoothstep(0.62, 0.7, fbm(n, n, 24, 24, r, 3)) * smoothstep(0.16, 0.05, edge)

    base = np.stack([0.30 + 0.1 * tr[..., 0], 0.17 + 0.05 * tr[..., 0] + 0.02 * tr[..., 1], 0.12 + 0.03 * tr[..., 1]], -1)
    dark = tr[..., 2] > 0.75
    base[dark] *= 0.65
    grey = tr[..., 3] > 0.82
    base[grey] = base[grey] * 0.45 + np.array([0.2, 0.19, 0.17], np.float32) * 0.55
    alb = base * (0.78 + 0.35 * fine[..., None]) * (0.85 + 0.25 * blotch[..., None])
    grime = smoothstep(0.12, 0.02, edge) * 0.35
    alb = mix(alb, np.array([0.09, 0.08, 0.06], np.float32), grime)
    moss = smoothstep(0.55, 0.75, blotch) * smoothstep(0.1, 0.0, edge)
    alb = mix(alb, np.array([0.12, 0.16, 0.08], np.float32), moss * 0.7)
    mortar_col = np.array([0.13, 0.13, 0.11], np.float32) * (0.8 + 0.4 * fine[..., None])
    alb = mix(alb, mortar_col, mortar)
    alb = mix(alb, alb * 0.55, chips * 0.6)
    wet = smoothstep(0.52, 0.68, puddle)
    alb = alb * (1 - 0.25 * wet[..., None])

    tilt_x = (tr[..., 4] - 0.5) * 0.12
    tilt_y = (tr[..., 5] - 0.5) * 0.12
    height = smoothstep(0.02, 0.09, edge) * 0.9 + tilt_x * (fx - 0.5) + tilt_y * (fy - 0.5)
    height += (fine - 0.5) * 0.08 - chips * 0.25
    nrm = normal_from_height(height, 6.0)

    rough = 0.42 + 0.22 * fine + 0.1 * tr[..., 1]
    rough = mix(rough, 0.1, wet * 0.9)
    rough = mix(rough, 0.85, mortar)
    return alb, nrm, rough


def plaster(size=1024, seed=21):
    """Weathered lime-washed plaster; texture spans 4 m (U) by 8 m (V)."""
    r = rng(seed)
    n = size
    v = (np.arange(n, dtype=np.float32) / n)[:, None] * np.ones((1, n), np.float32)
    fine = fbm(n, n, 48, 24, r, 5)
    mid = fbm(n, n, 8, 4, r, 5)
    streak = fbm(n, n, 3, 20, r, 4)
    patch_n = fbm(n, n, 12, 6, r, 5)
    patches = smoothstep(0.735, 0.75, patch_n)
    patch_rim = smoothstep(0.7, 0.735, patch_n) * (1 - patches)
    pits = blur((r.random((n, n)) > 0.996).astype(np.float32), 1)

    alb = color((0.58, 0.52, 0.38), (n, n)) * (0.8 + 0.3 * mid[..., None]) * (0.93 + 0.1 * fine[..., None])
    stain = smoothstep(0.5, 0.8, streak) * (0.4 + 0.6 * mid)
    alb = mix(alb, alb * np.array([0.6, 0.6, 0.55], np.float32), stain * 0.55)
    alb = mix(alb, alb * 0.55, np.clip(patch_rim * 0.8 + pits * 2.0, 0, 1))
    damp = smoothstep(0.13, 0.02, v) * (0.65 + 0.35 * mid)
    alb = mix(alb, np.array([0.17, 0.19, 0.12], np.float32), damp * 0.8)
    moss = smoothstep(0.08, 0.0, v) * smoothstep(0.45, 0.6, fine)
    alb = mix(alb, np.array([0.10, 0.14, 0.06], np.float32), moss)

    # spalled patches show the brick under the plaster
    bx = (np.arange(n)[None, :] * 4 * 4.0 / n) % 1.0  # 0.25 m bricks horizontally
    by = (np.arange(n)[:, None] * 8 * 16.0 / n) % 1.0  # 0.06 m courses vertically
    brick_line = (smoothstep(0.06, 0.0, by) + smoothstep(0.94, 1.0, by)) > 0.5
    brick = color((0.30, 0.19, 0.15), (n, n)) * (0.75 + 0.4 * fine[..., None])
    brick[np.broadcast_to(brick_line, (n, n))] = (0.16, 0.14, 0.12)
    alb = mix(alb, brick, patches)

    height = fine * 0.5 + mid * 0.6 - patches * 0.8 - pits * 0.5
    nrm = normal_from_height(height, 4.0)
    rough = 0.82 + 0.15 * fine - 0.25 * damp
    return alb, nrm, rough


def roof_tiles(size=512, seed=31):
    """Barrel ('ống') tiles over flat tiles: 4 rib columns (1 m) by 4 courses (1.2 m)."""
    r = rng(seed)
    n = size
    yy, xx = np.mgrid[0:n, 0:n]
    u = xx / n * 4.0
    v = yy / n * 4.0
    cu, cv = u % 1.0, v % 1.0
    col, row = u.astype(int), v.astype(int)
    d = (cu - 0.5) / 0.36
    rib = np.sqrt(np.clip(1 - d * d, 0, 1))
    overlap = 0.25 * (1 - cv)
    height = rib * 0.9 + overlap
    fine = fbm(n, n, 32, 32, r, 4)
    blotch = fbm(n, n, 4, 4, r, 4)
    per = r.random((4, 4)).astype(np.float32)[row % 4, col % 4]
    alb = color((0.33, 0.15, 0.10), (n, n)) * (0.75 + 0.35 * per[..., None]) * (0.85 + 0.3 * fine[..., None])
    valley = 1 - smoothstep(0.0, 0.5, rib)
    alb = mix(alb, np.array([0.08, 0.1, 0.06], np.float32), valley * (0.4 + 0.5 * blotch))
    lichen = smoothstep(0.62, 0.72, fbm(n, n, 16, 16, r, 3)) * rib
    alb = mix(alb, np.array([0.42, 0.42, 0.34], np.float32), lichen * 0.6)
    soot = smoothstep(0.2, 0.0, cv) * 0.45
    alb = alb * (1 - soot[..., None])
    height = height + (fine - 0.5) * 0.06
    nrm = normal_from_height(height, 7.0)
    rough = 0.7 + 0.2 * fine
    return alb, nrm, rough


def stone(size=1024, seed=41):
    """Blue-grey granite: grit, pits, hairline cracks and lichen; 1 texture per 1.2 m."""
    r = rng(seed)
    n = size
    fine = fbm(n, n, 64, 64, r, 4)
    grit = fbm(n, n, 256, 256, r, 2)
    mid = fbm(n, n, 8, 8, r, 5)
    speck = blur((r.random((n, n)) > 0.93).astype(np.float32), 1)
    # Pits: small dark hollows where the surface has weathered away.
    pits = smoothstep(0.6, 0.7, fbm(n, n, 48, 48, r, 3))
    # Hairline cracks: the thin ridge where a low-frequency noise crosses its midline.
    crack_field = 1.0 - np.abs(2.0 * fbm(n, n, 6, 6, r, 4) - 1.0)
    cracks = smoothstep(0.965, 0.995, crack_field)
    alb = color((0.34, 0.35, 0.36), (n, n)) * (0.72 + 0.4 * mid[..., None]) * (0.86 + 0.28 * fine[..., None])
    alb = alb * (0.9 + 0.2 * grit[..., None])
    alb = mix(alb, np.array([0.12, 0.12, 0.13], np.float32), np.clip(speck * 2.0, 0, 1) * 0.5)
    alb = mix(alb, np.array([0.07, 0.07, 0.08], np.float32), pits * 0.65)
    alb = mix(alb, np.array([0.05, 0.05, 0.055], np.float32), cracks * 0.8)
    lichen = smoothstep(0.66, 0.78, fbm(n, n, 12, 12, r, 4))
    alb = mix(alb, np.array([0.40, 0.42, 0.33], np.float32), lichen * 0.45)
    alb = mix(alb, np.array([0.1, 0.13, 0.07], np.float32), smoothstep(0.7, 0.85, mid) * 0.35)
    height = fine * 0.5 + mid * 0.5 + grit * 0.3 - pits * 0.35 - cracks * 0.5
    nrm = normal_from_height(height, 5.0)
    rough = 0.72 + 0.15 * fine + 0.12 * pits
    return alb, nrm, rough


def wood(size=256, seed=51):
    """Worn dark-red lacquered timber; grain runs along U."""
    r = rng(seed)
    n = size
    grain = fbm(n, n, 48, 3, r, 4)
    mid = fbm(n, n, 6, 6, r, 4)
    alb = color((0.30, 0.085, 0.055), (n, n)) * (0.7 + 0.45 * grain[..., None])
    wear = smoothstep(0.62, 0.8, mid)
    alb = mix(alb, np.array([0.2, 0.13, 0.08], np.float32) * (0.7 + 0.5 * grain[..., None]), wear * 0.7)
    nrm = normal_from_height(grain * 0.6, 2.5)
    rough = 0.5 + 0.3 * wear
    return alb, nrm, rough


def bark(size=512, seed=61):
    """Grey-brown bark with vertical fissures (V runs along the branch)."""
    r = rng(seed)
    n = size
    ridges = fbm(n, n, 4, 28, r, 4)
    fine = fbm(n, n, 48, 48, r, 3)
    fiss = smoothstep(0.35, 0.6, ridges)
    alb = color((0.22, 0.19, 0.16), (n, n)) * (0.45 + 0.6 * fiss[..., None]) * (0.85 + 0.3 * fine[..., None])
    moss = smoothstep(0.6, 0.75, fbm(n, n, 6, 6, r, 4))
    alb = mix(alb, np.array([0.12, 0.15, 0.08], np.float32), moss * 0.5)
    height = fiss + fine * 0.2
    nrm = normal_from_height(height, 6.0)
    return alb, nrm


def leaves(size=512, seed=71, count=240):
    """RGBA leaf cluster card: many small pointed leaves in a few sprigs."""
    r = rng(seed)
    n = size
    rgb = np.zeros((n, n, 3), np.float32)
    alpha = np.zeros((n, n), np.float32)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    sprigs = [(0.5 + 0.2 * np.cos(a), 0.5 + 0.2 * np.sin(a)) for a in r.random(5) * np.pi * 2] + [(0.5, 0.5)]
    for _ in range(count):
        sx, sy = sprigs[r.integers(len(sprigs))]
        ang = r.random() * np.pi * 2
        rad = np.sqrt(r.random()) * 0.2
        cx, cy = sx + np.cos(ang) * rad, sy + np.sin(ang) * rad
        if (cx - 0.5) ** 2 + (cy - 0.5) ** 2 > 0.43 ** 2:
            continue
        length = 0.04 + r.random() * 0.035
        width = length * (0.32 + r.random() * 0.12)
        rot = ang + (r.random() - 0.5) * 1.4
        ca, sa = np.cos(rot), np.sin(rot)
        x0, x1 = int(max(0, (cx - length) * n)), int(min(n, (cx + length) * n + 1))
        y0, y1 = int(max(0, (cy - length) * n)), int(min(n, (cy + length) * n + 1))
        if x1 <= x0 or y1 <= y0:
            continue
        lx = (xx[y0:y1, x0:x1] - cx) * ca + (yy[y0:y1, x0:x1] - cy) * sa
        ly = -(xx[y0:y1, x0:x1] - cx) * sa + (yy[y0:y1, x0:x1] - cy) * ca
        s = np.clip(lx / length, -1, 1)
        half = width * np.sqrt(np.clip(1 - s * s, 0, 1)) * (1 - 0.35 * np.clip(s, 0, 1))
        m = (np.abs(ly) < half) & (np.abs(lx) < length)
        g = 0.55 + r.random() * 0.5
        base = np.array([0.12 * g, 0.24 * g, 0.09 * g], np.float32)
        shade = 0.75 + 0.35 * (1 - np.abs(ly) / (half + 1e-5))
        vein = np.abs(ly) < width * 0.08
        c = base[None, None, :] * shade[..., None]
        c[vein] *= 1.35
        blk = rgb[y0:y1, x0:x1]
        blk[m] = c[m]
        alpha[y0:y1, x0:x1][m] = 1.0
    # twig through the middle
    tw = (np.abs(yy - 0.5 - (xx - 0.5) * 0.2) < 0.006) & (np.abs(xx - 0.5) < 0.38)
    rgb[tw & (alpha < 1)] = (0.12, 0.09, 0.06)
    alpha[tw] = 1.0
    # bleed leaf colour into transparent texels to avoid dark fringes
    w = blur(alpha, 12)
    fill = blur(rgb * alpha[..., None], 12) / np.maximum(w[..., None], 1e-4)
    mean = rgb[alpha > 0].mean(axis=0) if alpha.any() else np.zeros(3, np.float32)
    fill = np.where(w[..., None] > 1e-3, fill, mean)
    rgb = np.where(alpha[..., None] > 0, rgb, fill)
    return np.concatenate([rgb, alpha[..., None]], -1)


def ash(size=256, seed=81):
    r = rng(seed)
    n = size
    f = fbm(n, n, 16, 16, r, 5)
    fl = (r.random((n, n)) > 0.985).astype(np.float32)
    alb = color((0.16, 0.15, 0.14), (n, n)) * (0.6 + 0.8 * f[..., None])
    alb = mix(alb, np.array([0.55, 0.53, 0.5], np.float32), blur(fl, 1) * 1.5)
    alb = mix(alb, np.array([0.03, 0.025, 0.02], np.float32), smoothstep(0.55, 0.3, f) * 0.6)
    nrm = normal_from_height(f, 5.0)
    return alb, nrm


def envelope(w=512, h=256, seed=91):
    """Red lì xì envelope face with a gold border and a round gold emblem."""
    r = rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h
    fib = fbm(h, w, 32, 64, r, 3)
    alb = color((0.62, 0.05, 0.04), (h, w)) * (0.9 + 0.15 * fib[..., None])
    gold = np.zeros((h, w), np.float32)
    # double border
    du = np.minimum(u, 1 - u) * w
    dv = np.minimum(v, 1 - v) * h
    dd = np.minimum(du, dv)
    gold = np.maximum(gold, ((dd > 10) & (dd < 16)).astype(np.float32))
    gold = np.maximum(gold, ((dd > 21) & (dd < 23)).astype(np.float32))
    # emblem: ring + inner disc with a four-petal cut-out
    px, py = xx - w / 2, yy - h / 2
    rad = np.sqrt(px * px + py * py)
    th = np.arctan2(py, px)
    gold = np.maximum(gold, ((rad > 62) & (rad < 70)).astype(np.float32))
    petal = 50 * np.abs(np.cos(2 * th)) ** 0.6
    inner = (rad < 54) & ~((rad < petal) & (rad > 14))
    gold = np.maximum(gold, inner.astype(np.float32))
    gold = blur(gold, 1)
    gold_col = np.array([0.93, 0.70, 0.30], np.float32) * (0.9 + 0.15 * fib[..., None])
    alb = mix(alb, gold_col, gold)
    rough = mix(np.full((h, w), 0.6, np.float32), 0.28, gold)
    metal = gold
    return alb, rough, metal
