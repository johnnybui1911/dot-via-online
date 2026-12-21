import * as THREE from "three";
import { createRandom } from "../../util.js";
import { noiseGLSL } from "./canvas-kit.js";
import { fitBlock, formatSheetDate } from "./helpers.js";

export const PAPER_W = 1.36;
export const PAPER_H = 2.04;
export const PAPER_Y0 = 2.42; // bottom edge of the sheet, just above the coals
const CANVAS_W = 1024;
const CANVAS_H = 1536;
const RED = "#a3221a";
const PAPER_COLOR = "#f2e0b0";

// The families the shell self-hosts for this theme, each with a safe fallback.
const FONT_HEADING = "Phudu, 'Be Vietnam Pro', sans-serif";
const FONT_BODY = "Lora, 'Be Vietnam Pro', serif";

// The floating petition: a canvas-textured sheet whose lower edge burns away in a shader.
// setText redraws immediately; redraw() lets the caller refresh after web fonts arrive.
export function createSheet(kit) {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  // Paper grain and fibres never change, so they are painted once and copied for every redraw.
  const ground = document.createElement("canvas");
  ground.width = CANVAS_W;
  ground.height = CANVAS_H;
  {
    const g = ground.getContext("2d");
    const w = CANVAS_W;
    const h = CANVAS_H;
    const rnd = createRandom(23);
    g.fillStyle = PAPER_COLOR;
    g.fillRect(0, 0, w, h);
    kit.blobs(g, w, h, 40, 60, 220, "205,160,90", 0.22);
    kit.blobs(g, w, h, 30, 40, 180, "255,246,214", 0.3);
    for (let i = 0; i < 900; i++) {
      g.strokeStyle = rnd() < 0.5 ? "rgba(150,110,60,.13)" : "rgba(255,250,225,.3)";
      g.lineWidth = 0.7 + rnd();
      const x = rnd() * w;
      const y = rnd() * h;
      const a = rnd() * 6.28;
      const l = 6 + rnd() * 22;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    const ed = g.createLinearGradient(0, 0, w, 0);
    ed.addColorStop(0, "rgba(120,80,30,.35)");
    ed.addColorStop(0.05, "rgba(120,80,30,0)");
    ed.addColorStop(0.95, "rgba(120,80,30,0)");
    ed.addColorStop(1, "rgba(120,80,30,.35)");
    g.fillStyle = ed;
    g.fillRect(0, 0, w, h);
  }

  const data = { shop: "Khang Nguyên Store", story: "" };

  function divider(y) {
    const w = CANVAS_W;
    ctx.strokeStyle = RED;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 260, y);
    ctx.lineTo(w / 2 - 28, y);
    ctx.moveTo(w / 2 + 28, y);
    ctx.lineTo(w / 2 + 260, y);
    ctx.stroke();
    ctx.save();
    ctx.translate(w / 2, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#c79a3a";
    ctx.fillRect(-10, -10, 20, 20);
    ctx.strokeRect(-10, -10, 20, 20);
    ctx.restore();
  }

  function seal() {
    const rnd = createRandom(5);
    ctx.save();
    ctx.translate(CANVAS_W - 250, 1250);
    ctx.rotate(-0.1);
    ctx.fillStyle = "rgba(176,36,26,.92)";
    ctx.fillRect(-62, -62, 124, 124);
    ctx.fillStyle = PAPER_COLOR;
    ctx.font = `700 62px ${FONT_HEADING}`;
    ctx.textAlign = "center";
    ctx.fillText("VÍA", 0, 22);
    ctx.strokeStyle = PAPER_COLOR;
    ctx.lineWidth = 3;
    ctx.strokeRect(-52, -52, 104, 104);
    // worn ink: paper-coloured specks inside the stamp
    ctx.beginPath();
    ctx.rect(-62, -62, 124, 124);
    ctx.clip();
    ctx.fillStyle = PAPER_COLOR;
    for (let i = 0; i < 40; i++) {
      ctx.globalAlpha = 0.2 + rnd() * 0.3;
      ctx.beginPath();
      ctx.ellipse(-62 + rnd() * 124, -62 + rnd() * 124, 1 + rnd() * 4, 1 + rnd() * 4, rnd() * 3, 0, 7);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw() {
    const w = CANVAS_W;
    const h = CANVAS_H;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(ground, 0, 0);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 12;
    ctx.strokeRect(52, 52, w - 104, h - 104);
    ctx.lineWidth = 3.5;
    ctx.strokeRect(78, 78, w - 156, h - 156);
    ctx.fillStyle = RED;
    for (const [cx, cy] of [[78, 78], [w - 78, 78], [78, h - 78], [w - 78, h - 78]]) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-13, -13, 26, 26);
      ctx.restore();
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    const heading = fitBlock(ctx, "SỚ ĐỐT VÍA", (s) => `700 ${s}px ${FONT_HEADING}`, w - 260, [[1, 120, 60]]);
    ctx.fillStyle = RED;
    ctx.fillText(heading.lines[0], w / 2, 262);
    divider(322);
    ctx.fillStyle = "#7a3a1a";
    ctx.font = `italic 500 52px ${FONT_BODY}`;
    ctx.fillText("Tín chủ kính lễ", w / 2, 428);
    // The shop name wraps top-heavy ("Khang Nguyên" over "Store") and shrinks as it grows.
    const shop = fitBlock(ctx, data.shop || "…", (s) => `700 ${s}px ${FONT_BODY}`, w - 230, [[1, 128, 96], [2, 120, 68], [3, 76, 48]], true);
    const lh = shop.size * 1.12;
    const sy = 640 - ((shop.lines.length - 1) * lh) / 2 + shop.size * 0.34;
    ctx.fillStyle = "#2a1008";
    ctx.font = `700 ${shop.size}px ${FONT_BODY}`;
    shop.lines.forEach((line, i) => ctx.fillText(line, w / 2, sy + i * lh));
    divider(850);
    ctx.fillStyle = "#7a3a1a";
    ctx.font = `italic 500 52px ${FONT_BODY}`;
    ctx.fillText("Xin gửi vía xấu hôm nay vào lửa", w / 2, 946);
    const text = data.story.trim();
    const story = fitBlock(ctx, text || "…", (s) => `700 ${s}px ${FONT_BODY}`, w - 230, [[1, 92, 66], [2, 84, 54], [3, 56, 40]]);
    const slh = story.size * 1.18;
    const sty = 1088 - ((story.lines.length - 1) * slh) / 2 + story.size * 0.34;
    ctx.fillStyle = text ? RED : "rgba(163,34,26,.35)";
    ctx.font = `700 ${story.size}px ${FONT_BODY}`;
    story.lines.forEach((line, i) => ctx.fillText(line, w / 2, sty + i * slh));
    ctx.fillStyle = "#5a2a14";
    ctx.font = `italic 500 46px ${FONT_BODY}`;
    ctx.fillText(formatSheetDate(), w / 2, 1352);
    seal();
    ctx.restore();
    texture.needsUpdate = true;
  }

  const uniforms = {
    map: { value: texture },
    burn: { value: 0 },
    lit: { value: new THREE.Color(0.7, 0.7, 0.8) },
    time: { value: 0 },
    warm: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    uniforms,
    vertexShader: `uniform float time, burn; varying vec2 vUv; varying float vShade;
      void main(){ vUv = uv; vec3 p = position;
        float bow = pow(abs(p.x)/${(PAPER_W / 2).toFixed(2)}, 2.);
        p.z += bow*.05 - .02 + sin(time*1.3 + p.y*2.6)*.01*(.4+burn*2.) + smoothstep(.0,1.,uv.y)*.03*burn;
        vShade = .93 + .07*cos((uv.x-.5)*3.14);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }`,
    fragmentShader: `${noiseGLSL} varying vec2 vUv; varying float vShade; uniform sampler2D map; uniform float burn, warm, time; uniform vec3 lit;
      void main(){
        float edge = vUv.y + (fbm(vUv*vec2(6.,5.)) - .5) * .42 + (fbm(vUv*23.) - .5) * .05;
        float front = burn * 1.45 - .25;
        float d = edge - front;
        if (d < 0.) discard;
        vec3 c = texture2D(map, vUv).rgb * lit * vShade;
        // scorching ahead of the front: browning, then char, then glowing rim
        c = mix(c, c * vec3(.55,.32,.16), smoothstep(.3,.08,d) * step(.001,burn));
        c = mix(c, vec3(.02,.01,.008), smoothstep(.1,.03,d) * step(.001,burn));
        float rim = smoothstep(.05,.0,d) * step(.001,burn);
        float flick = .75 + .5*fbm(vUv*40. + vec2(0., -time*6.));
        c += vec3(3.4,1.15,.18) * rim * flick;
        c += vec3(.9,.3,.05) * smoothstep(.12,.04,d) * (1.-rim) * flick * step(.001,burn);
        c += vec3(.18,.06,.01) * warm;
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PAPER_W, PAPER_H, 20, 30), material);
  mesh.position.set(0, PAPER_Y0 + PAPER_H / 2, 0);

  draw();
  return {
    mesh,
    uniforms,
    texture,
    setText(shop, story) {
      data.shop = String(shop ?? "");
      data.story = String(story ?? "");
      draw();
    },
    redraw: draw,
  };
}
