import * as THREE from "three";

export const noiseGLSL = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s; }`;

// Procedural 2D painting helpers, bound to one random stream so the world looks the same on every
// visit. Textures whose drawing contains text register themselves in `textTextures`, so they can be
// redrawn once the web fonts have arrived.
export function createCanvasKit(rnd) {
  const textTextures = [];

  function canvasTex(w, h, draw, { repeat, srgb = true, aniso = 8, text = false } = {}) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    draw(ctx, w, h);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = aniso;
    if (repeat) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(repeat[0], repeat[1]);
    }
    if (text) {
      textTextures.push(() => {
        ctx.clearRect(0, 0, w, h);
        draw(ctx, w, h);
        texture.needsUpdate = true;
      });
    }
    return texture;
  }

  function speckle(ctx, w, h, n, colors, minR, maxR, alpha) {
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = alpha * (0.4 + rnd() * 0.6);
      ctx.fillStyle = colors[(rnd() * colors.length) | 0];
      ctx.beginPath();
      ctx.ellipse(rnd() * w, rnd() * h, minR + rnd() * (maxR - minR), minR + rnd() * (maxR - minR), rnd() * 3, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Soft radial blobs, wrapped so repeating textures stay seamless.
  function blobs(ctx, w, h, n, rMin, rMax, rgb, alpha) {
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

  return { canvasTex, speckle, blobs, redrawText: () => textTextures.forEach((redraw) => redraw()) };
}

// Textures several parts of the scene share.
export function createSharedTextures({ canvasTex, blobs, speckle }) {
  const softDot = canvasTex(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.3, "rgba(255,255,255,.5)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const smoke = canvasTex(128, 128, (ctx) => {
    blobs(ctx, 128, 128, 26, 14, 40, "255,255,255", 0.22);
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,1)");
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const mist = canvasTex(256, 128, (ctx) => {
    blobs(ctx, 256, 128, 22, 30, 70, "255,255,255", 0.18);
    const g = ctx.createRadialGradient(128, 64, 10, 128, 64, 128);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,1)");
    ctx.globalCompositeOperation = "destination-out";
    ctx.save();
    ctx.scale(1, 0.5);
    ctx.translate(0, 64);
    ctx.fillStyle = g;
    ctx.fillRect(0, -64, 256, 256);
    ctx.restore();
  });
  const goldRough = canvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "rgb(80,80,80)";
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, w, h, 40, 10, 50, "170,170,170", 0.6);
      blobs(ctx, w, h, 30, 6, 30, "20,20,20", 0.5);
      speckle(ctx, w, h, 600, ["#d0d0d0", "#202020"], 0.5, 2.4, 0.5);
    },
    { srgb: false, repeat: [2, 2] },
  );
  return { softDot, smoke, mist, goldRough };
}
