import * as THREE from "three";

const PAPER_W = 768;
const PAPER_H = 1280;

function fitFont(ctx, text, maxWidth, start, min, family, weight) {
  let size = start;
  while (size > min) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  ctx.font = `${weight} ${min}px ${family}`;
  return min;
}

function wrapLines(ctx, text, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) current = next;
    else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines.slice(0, 2);
}

export function drawPaperCanvas(shopName, situation) {
  const canvas = document.createElement("canvas");
  canvas.width = PAPER_W;
  canvas.height = PAPER_H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#f0cc62";
  ctx.fillRect(0, 0, PAPER_W, PAPER_H);

  for (let i = 0; i < 9000; i += 1) {
    const x = Math.random() * PAPER_W;
    const y = Math.random() * PAPER_H;
    ctx.fillStyle = `rgba(140, 84, 16, ${Math.random() * 0.07})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const wash = ctx.createRadialGradient(PAPER_W / 2, PAPER_H * 0.42, 40, PAPER_W / 2, PAPER_H * 0.5, 620);
  wash.addColorStop(0, "rgba(255, 236, 170, 0.28)");
  wash.addColorStop(1, "rgba(176, 112, 28, 0.16)");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, PAPER_W, PAPER_H);

  ctx.strokeStyle = "#a3201a";
  ctx.lineWidth = 16;
  ctx.strokeRect(28, 28, PAPER_W - 56, PAPER_H - 56);
  ctx.lineWidth = 4;
  ctx.strokeRect(52, 52, PAPER_W - 104, PAPER_H - 104);

  ctx.fillStyle = "#a3201a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '700 64px "Lora", serif';
  ctx.fillText("TỜ GIẢI VÍA", PAPER_W / 2, 150);

  ctx.strokeStyle = "#a3201a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(180, 210);
  ctx.lineTo(PAPER_W - 180, 210);
  ctx.stroke();

  const name = shopName || "Tiệm Nhà Mây";
  const maxWidth = PAPER_W - 150;
  let nameSize = fitFont(ctx, name, maxWidth, 78, 40, '"Be Vietnam Pro", sans-serif', 800);
  ctx.font = `800 ${nameSize}px "Be Vietnam Pro", sans-serif`;
  let lines = [name];
  if (ctx.measureText(name).width > maxWidth) {
    nameSize = Math.min(nameSize, 58);
    ctx.font = `800 ${nameSize}px "Be Vietnam Pro", sans-serif`;
    lines = wrapLines(ctx, name, maxWidth);
  }
  ctx.fillStyle = "#7d160f";
  const nameTop = lines.length > 1 ? 340 : 390;
  lines.forEach((line, index) => {
    ctx.fillText(line, PAPER_W / 2, nameTop + index * (nameSize + 12));
  });

  const ruleY = lines.length > 1 ? 500 : 490;
  ctx.strokeStyle = "#a3201a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(170, ruleY);
  ctx.lineTo(PAPER_W - 170, ruleY);
  ctx.stroke();

  ctx.fillStyle = "#9a2218";
  ctx.font = '600 54px "Lora", serif';
  ctx.fillText("Vía lành thì ở", PAPER_W / 2, ruleY + 110);
  ctx.fillText("vía dữ thì đi", PAPER_W / 2, ruleY + 185);

  const sealY = 980;
  ctx.fillStyle = "#b3241c";
  ctx.fillRect(PAPER_W / 2 - 52, sealY, 104, 104);
  ctx.strokeStyle = "#f6d98a";
  ctx.lineWidth = 4;
  ctx.strokeRect(PAPER_W / 2 - 42, sealY + 10, 84, 84);
  ctx.fillStyle = "#f6d98a";
  ctx.font = '800 48px "Be Vietnam Pro", sans-serif';
  ctx.fillText("Lộc", PAPER_W / 2, sealY + 54);

  return canvas;
}

const paperVert = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const paperFrag = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform float uBurn;
uniform float uTime;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return s;
}

void main() {
  vec4 tex = texture2D(uMap, vUv);
  float n = fbm(vec2(vUv.x * 7.5, vUv.y * 5.0 + uTime * 0.15));
  float n2 = fbm(vec2(vUv.x * 18.0, 2.7));
  float edge = uBurn * 1.02 + (n - 0.5) * 0.07 + (n2 - 0.5) * 0.025;
  float d = vUv.y - edge;
  if (uBurn > 0.001 && d < 0.0) discard;

  vec3 color = tex.rgb;
  if (uBurn > 0.001 && d < 0.075) {
    float t = 1.0 - d / 0.075;
    vec3 charred = vec3(0.08, 0.04, 0.02);
    color = mix(color, charred, smoothstep(0.15, 0.85, t));
    float ember = smoothstep(0.55, 0.92, t) * (0.55 + 0.45 * sin(uTime * 14.0 + vUv.x * 30.0));
    color = mix(color, vec3(1.0, 0.42, 0.08), ember * 0.85);
  }
  gl_FragColor = vec4(color, 1.0);
}
`;

export function createPaperMesh() {
  const geometry = new THREE.PlaneGeometry(1.38, 2.22, 12, 20);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    position.setZ(i, Math.sin(x * 1.8) * 0.035 + Math.sin(y * 1.1) * 0.02);
  }
  geometry.computeVertexNormals();

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: null },
      uBurn: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: paperVert,
    fragmentShader: paperFrag,
    side: THREE.DoubleSide,
    fog: false,
    transparent: false,
    depthWrite: true,
    depthTest: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  return mesh;
}

export function setPaperTexture(mesh, shopName, situation) {
  const canvas = drawPaperCanvas(shopName, situation);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  const previous = mesh.material.uniforms.uMap.value;
  mesh.material.uniforms.uMap.value = texture;
  if (previous) previous.dispose();
}
