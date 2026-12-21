import * as THREE from "three";

// Canvas drawing helpers shared by the procedural textures of the gentle theme.

export function canvasTex(w, h, draw, { repeat, srgb = true, aniso = 8 } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

// Soft radial blobs, wrapped so repeating textures stay seamless.
export function blobs(ctx, rnd, w, h, n, rMin, rMax, rgb, alpha) {
  for (let i = 0; i < n; i++) {
    const r = rMin + rnd() * (rMax - rMin);
    const x = rnd() * w;
    const y = rnd() * h;
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        if (x + ox < -r || x + ox > w + r || y + oy < -r || y + oy > h + r) continue;
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        const a = alpha * (0.4 + rnd() * 0.6);
        g.addColorStop(0, `rgba(${rgb},${a})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
}

export function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function heartPath(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.5);
  ctx.bezierCurveTo(x - s * 0.95, y - s * 0.05, x - s * 0.55, y - s * 0.8, x, y - s * 0.3);
  ctx.bezierCurveTo(x + s * 0.55, y - s * 0.8, x + s * 0.95, y - s * 0.05, x, y + s * 0.5);
  ctx.closePath();
}

export function createSoftTextures(rnd) {
  const softDot = canvasTex(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.3, "rgba(255,255,255,.5)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const fadeOut = (ctx, cx, cy, inner, outer, x, y, w, h) => {
    const g = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,1)");
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  };
  const smokeTex = canvasTex(128, 128, (ctx) => {
    blobs(ctx, rnd, 128, 128, 26, 14, 40, "255,255,255", 0.22);
    fadeOut(ctx, 64, 64, 8, 64, 0, 0, 128, 128);
  });
  const mistTex = canvasTex(256, 128, (ctx) => {
    blobs(ctx, rnd, 256, 128, 22, 30, 70, "255,255,255", 0.18);
    ctx.save();
    ctx.scale(1, 0.5);
    ctx.translate(0, 64);
    fadeOut(ctx, 128, 64, 10, 128, 0, -64, 256, 256);
    ctx.restore();
  });
  return { softDot, smokeTex, mistTex };
}
