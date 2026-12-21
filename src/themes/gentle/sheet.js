import * as THREE from "three";
import { blobs, heartPath, rr } from "./canvas.js";
import { fitBlock } from "./logic.js";
import { noiseGLSL } from "./glsl.js";

export const PAPER_W = 1.4;
export const PAPER_H = 2.1;
export const PAPER_Y0 = 1.8; // bottom edge of the sheet, just above the flames

const W = 1024;
const H = 1536;
const SIGN_W = 1024;
const SIGN_H = 240;
const DISPLAY = "'Baloo 2', Quicksand, 'Be Vietnam Pro', system-ui, sans-serif";
const BODY = "Quicksand, 'Baloo 2', 'Be Vietnam Pro', system-ui, sans-serif";
const display = (s) => `800 ${s}px ${DISPLAY}`;
const bold = (s) => `700 ${s}px ${DISPLAY}`;
const body = (s) => `600 ${s}px ${BODY}`;

const measureWith = (ctx, fontFor) => (size, text) => {
  ctx.font = fontFor(size);
  return ctx.measureText(text).width;
};

function fit(ctx, text, fontFor, maxWidth, tiers, options) {
  const result = fitBlock(measureWith(ctx, fontFor), text, maxWidth, tiers, options);
  ctx.font = fontFor(result.size);
  return result;
}

function dateText() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Singapore", day: "numeric", month: "numeric", year: "numeric" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return `Ngày ${parts.day} tháng ${parts.month} năm ${parts.year}`;
}

// The petition sheet and the shop signboard: two canvas textures that redraw when the text or the
// fonts change. Drawing is deferred to flush() so typing never redraws more than once per frame.
export function createSheet(rnd) {
  const paperCanvas = document.createElement("canvas");
  paperCanvas.width = W;
  paperCanvas.height = H;
  const paperTex = new THREE.CanvasTexture(paperCanvas);
  paperTex.colorSpace = THREE.SRGBColorSpace;
  paperTex.anisotropy = 8;
  const signCanvas = document.createElement("canvas");
  signCanvas.width = SIGN_W;
  signCanvas.height = SIGN_H;
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  signTex.anisotropy = 8;

  const data = { shop: "Khang Nguyên Store", story: "Hôm nay ế khách" };
  let dirty = true;

  // Everything that does not depend on the text, drawn once.
  const base = document.createElement("canvas");
  base.width = W;
  base.height = H;
  {
    const ctx = base.getContext("2d");
    ctx.fillStyle = "#fff5e3";
    ctx.fillRect(0, 0, W, H);
    blobs(ctx, rnd, W, H, 36, 60, 220, "250,208,180", 0.2);
    blobs(ctx, rnd, W, H, 30, 40, 180, "255,255,244", 0.4);
    for (let i = 0; i < 600; i++) {
      // paper fibres
      ctx.strokeStyle = rnd() < 0.5 ? "rgba(214,160,130,.14)" : "rgba(255,255,245,.4)";
      ctx.lineWidth = 0.7 + rnd();
      const x = rnd() * W;
      const y = rnd() * H;
      const a = rnd() * 6.28;
      const l = 6 + rnd() * 22;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
    ctx.strokeStyle = "#e2766a";
    ctx.lineWidth = 12;
    rr(ctx, 32, 32, W - 64, H - 64, 54);
    ctx.stroke();
    ctx.strokeStyle = "#f2ad94";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.setLineDash([1, 22]);
    rr(ctx, 58, 58, W - 116, H - 116, 38);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [cx, cy] of [[66, 66], [W - 66, 66], [66, H - 66], [W - 66, H - 66]]) {
      // little blossoms on the corners
      ctx.fillStyle = "#fff5e3";
      ctx.beginPath();
      ctx.arc(cx, cy, 44, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#f4a3b4";
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * 6.283 - 1.57;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * 19, cy + Math.sin(a) * 19, 14, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = "#ffd872";
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, 7);
      ctx.fill();
    }
  }

  function drawPaper() {
    const ctx = paperCanvas.getContext("2d");
    ctx.save();
    ctx.drawImage(base, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    const heading = fit(ctx, "SỚ ĐỐT VÍA", display, W - 200, [[1, 148, 60]]);
    ctx.fillStyle = "#c2413b";
    ctx.fillText(heading.lines[0], W / 2, 262);
    const divider = (y) => {
      ctx.strokeStyle = "#eea291";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(W / 2 - 300, y);
      ctx.lineTo(W / 2 - 44, y);
      ctx.moveTo(W / 2 + 44, y);
      ctx.lineTo(W / 2 + 300, y);
      ctx.stroke();
      ctx.fillStyle = "#ef8f8a";
      heartPath(ctx, W / 2, y + 2, 26);
      ctx.fill();
    };
    divider(320);
    ctx.fillStyle = "#8a564a";
    ctx.font = body(54);
    ctx.fillText("Tín chủ kính lễ", W / 2, 424);
    // the shop name wraps top-heavy: "Khang Nguyên" over "Store"
    const shop = fit(ctx, data.shop || "…", bold, W - 150, [[1, 150, 108], [2, 136, 72], [3, 84, 50]], { topHeavy: true });
    const lh = shop.size * 1.05;
    const sy = 632 - ((shop.lines.length - 1) * lh) / 2 + shop.size * 0.36;
    ctx.fillStyle = "#4a2a26";
    shop.lines.forEach((l, i) => ctx.fillText(l, W / 2, sy + i * lh));
    divider(846);
    ctx.fillStyle = "#8a564a";
    ctx.font = body(54);
    ctx.fillText("Xin gửi vía xấu hôm nay vào lửa", W / 2, 946);
    const st = data.story.trim();
    const story = fit(ctx, st || "…", bold, W - 150, [[1, 104, 72], [2, 92, 58], [3, 62, 42]]);
    const slh = story.size * 1.1;
    const sty = 1086 - ((story.lines.length - 1) * slh) / 2 + story.size * 0.36;
    ctx.fillStyle = st ? "#c2413b" : "rgba(194,65,59,.35)";
    story.lines.forEach((l, i) => ctx.fillText(l, W / 2, sty + i * slh));
    ctx.fillStyle = "#7a4a40";
    ctx.font = body(44);
    ctx.textAlign = "left";
    ctx.fillText(dateText(), 112, 1376);
    // round coral seal
    ctx.save();
    ctx.translate(W - 180, 1306);
    ctx.rotate(-0.12);
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(226,104,94,.94)";
    ctx.beginPath();
    ctx.arc(0, 0, 78, 0, 7);
    ctx.fill();
    ctx.strokeStyle = "#fff5e3";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 65, 0, 7);
    ctx.stroke();
    ctx.fillStyle = "#fff5e3";
    ctx.font = display(60);
    ctx.fillText("VÍA", 0, 23);
    ctx.restore();
    ctx.restore();
    paperTex.needsUpdate = true;
  }

  function drawSign() {
    const ctx = signCanvas.getContext("2d");
    ctx.fillStyle = "#fff5e4";
    ctx.fillRect(0, 0, SIGN_W, SIGN_H);
    ctx.strokeStyle = "#f2b79a";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.setLineDash([1, 20]);
    rr(ctx, 22, 22, SIGN_W - 44, SIGN_H - 44, 30);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#ef8f8a";
    heartPath(ctx, 84, SIGN_H / 2, 34);
    ctx.fill();
    heartPath(ctx, SIGN_W - 84, SIGN_H / 2, 34);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const name = data.shop.trim() || "Tiệm nhỏ";
    // one big line when it fits, otherwise two smaller ones
    const fitted = fit(ctx, name, (s) => `800 ${s}px ${DISPLAY}`, SIGN_W - 290, [[1, 128, 52], [2, 76, 40]]);
    const lh = fitted.size * 1.0;
    ctx.fillStyle = "#b8473f";
    fitted.lines.forEach((l, i) => ctx.fillText(l, SIGN_W / 2, SIGN_H / 2 + fitted.size * 0.06 + (i - (fitted.lines.length - 1) / 2) * lh));
    signTex.needsUpdate = true;
  }

  return {
    paperTex,
    signTex,
    set(shop, story) {
      const next = { shop: String(shop ?? ""), story: String(story ?? "") };
      if (next.shop === data.shop && next.story === data.story) return;
      Object.assign(data, next);
      dirty = true;
    },
    // Marks both textures stale, for example after the web fonts finished loading.
    invalidate() {
      dirty = true;
    },
    flush() {
      if (!dirty) return;
      dirty = false;
      drawPaper();
      drawSign();
    },
  };
}

// The sheet: a gently bowed plane whose fragment shader burns it upwards from the bottom edge.
export function createPaperMesh(paperTex) {
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { map: { value: paperTex }, burn: { value: 0 }, lit: { value: new THREE.Color(0.7, 0.7, 0.8) }, time: { value: 0 }, warm: { value: 0 } },
    vertexShader: `uniform float time, burn; varying vec2 vUv; varying float vShade;
    void main(){ vUv = uv; vec3 p = position;
      float bow = pow(abs(p.x)/${(PAPER_W / 2).toFixed(2)}, 2.);
      p.z += bow*.05 - .02 + sin(time*1.3 + p.y*2.6)*.01*(.4+burn*2.) + smoothstep(.0,1.,uv.y)*.03*burn;
      vShade = .94 + .06*cos((uv.x-.5)*3.14);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }`,
    fragmentShader: `${noiseGLSL} varying vec2 vUv; varying float vShade; uniform sampler2D map; uniform float burn, warm, time; uniform vec3 lit;
    void main(){
      float edge = vUv.y + (fbm(vUv*vec2(6.,5.)) - .5) * .42 + (fbm(vUv*23.) - .5) * .05;
      float front = burn * 1.45 - .25;
      float d = edge - front;
      if (d < 0.) discard;
      vec3 c = texture2D(map, vUv).rgb * lit * vShade;
      // scorching ahead of the front: toasting, then a soft brown char, then a glowing rim
      float on = step(.001,burn);
      c = mix(c, c * vec3(.74,.5,.34), smoothstep(.3,.08,d) * on);
      c = mix(c, vec3(.2,.1,.08), smoothstep(.1,.03,d) * on);
      float rim = smoothstep(.05,.0,d) * on;
      float flick = .75 + .5*fbm(vUv*40. + vec2(0., -time*6.));
      c += vec3(2.2,1.05,.3) * rim * flick;
      c += vec3(.8,.34,.1) * smoothstep(.12,.04,d) * (1.-rim) * flick * on;
      c += vec3(.1,.04,.0) * warm;
      gl_FragColor = vec4(c, 1.);
    }`,
  });
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(PAPER_W, PAPER_H, 20, 30), material);
  paper.position.set(0, PAPER_Y0 + PAPER_H / 2, 0);
  return paper;
}
