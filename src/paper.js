import * as THREE from "three";
import { bakeNode } from "./assets.js";
import { noiseGLSL, planeVertexGLSL } from "./util.js";

// The Paper plane from props.glb is 0.95 x 1.48; the mesh is widened by PAPER_SCALE_X so the sheet
// is larger and its text gets more room, and the drawing keeps the widened aspect (1.38 : 1.48).
export const PAPER_SCALE_X = 1.45;
const PAPER_W = 1112;
const PAPER_H = 1196;
const TEXT_MARGIN = 55; // each side, inside the double border
const RED = "#a3201a";

const DEFAULT_SHOP = "Khang Nguyên Store";

// Splits text into lines no wider than maxWidth at the context's current font. A word that is
// wider than a whole line on its own is broken between characters.
function wrapWords(ctx, text, maxWidth) {
  const fits = (value) => ctx.measureText(value).width <= maxWidth;
  const lines = [];
  let current = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = current ? `${current} ${word}` : word;
    if (fits(next)) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = "";
    for (const char of Array.from(word)) {
      if (current && !fits(current + char)) {
        lines.push(current);
        current = "";
      }
      current += char;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Two lines at spaces where the first line holds at least as many words as the second, so a name
// reads "Khang Nguyên" / "Store" and never "Khang" / "Nguyên Store". The first line takes as much
// as fits. Returns null when no such split fits.
function frontHeavySplit(ctx, words, maxWidth) {
  const fits = (value) => ctx.measureText(value).width <= maxWidth;
  for (let k = words.length - 1; k >= Math.ceil(words.length / 2); k--) {
    const first = words.slice(0, k).join(" ");
    const second = words.slice(k).join(" ");
    if (fits(first) && fits(second)) return [first, second];
  }
  return null;
}

// Largest font size (stepping down by 2 px) at which the text wraps into at most maxLines lines.
// With two lines allowed, a multi-word text splits front-heavy (see frontHeavySplit) or shrinks.
// At the minimum size any overflow is cut and marked with an ellipsis. Leaves ctx.font set.
export function fitLines(ctx, text, { maxWidth, maxLines, start, min, family, weight }) {
  let size = start;
  let lines = [];
  for (; size >= min; size -= 2) {
    ctx.font = `${weight} ${size}px ${family}`;
    lines = wrapWords(ctx, text, maxWidth);
    if (lines.length <= 1) return { size, lines };
    const words = text.split(/\s+/).filter(Boolean);
    if (maxLines === 2 && words.length > 1) {
      const split = frontHeavySplit(ctx, words, maxWidth);
      if (split) return { size, lines: split };
      continue;
    }
    if (lines.length <= maxLines) return { size, lines };
  }
  size = min;
  ctx.font = `${weight} ${size}px ${family}`;
  lines = wrapWords(ctx, text, maxWidth).slice(0, maxLines);
  let last = lines[maxLines - 1];
  while (last && ctx.measureText(`${last}…`).width > maxWidth) last = Array.from(last).slice(0, -1).join("");
  lines[maxLines - 1] = `${(last || "").trimEnd()}…`;
  return { size, lines };
}

function rule(ctx, y, inset) {
  ctx.strokeStyle = RED;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(inset, y);
  ctx.lineTo(PAPER_W - inset, y);
  ctx.stroke();
}

let blank = null;
// Paper grain, wash and double border do not depend on the text, so they are drawn once.
function blankPaper() {
  if (blank) return blank;
  blank = document.createElement("canvas");
  blank.width = PAPER_W;
  blank.height = PAPER_H;
  const ctx = blank.getContext("2d");
  ctx.fillStyle = "#f0cc62";
  ctx.fillRect(0, 0, PAPER_W, PAPER_H);
  for (let i = 0; i < 9000; i += 1) {
    ctx.fillStyle = `rgba(140, 84, 16, ${Math.random() * 0.07})`;
    ctx.fillRect(Math.random() * PAPER_W, Math.random() * PAPER_H, 2, 2);
  }
  const wash = ctx.createRadialGradient(PAPER_W / 2, PAPER_H * 0.42, 40, PAPER_W / 2, PAPER_H * 0.5, 620);
  wash.addColorStop(0, "rgba(255, 236, 170, 0.28)");
  wash.addColorStop(1, "rgba(176, 112, 28, 0.16)");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, PAPER_W, PAPER_H);
  ctx.strokeStyle = RED;
  ctx.lineWidth = 16;
  ctx.strokeRect(28, 28, PAPER_W - 56, PAPER_H - 56);
  ctx.lineWidth = 4;
  ctx.strokeRect(52, 52, PAPER_W - 104, PAPER_H - 104);
  return blank;
}

export function drawPaperCanvas(shopName, situation) {
  const canvas = document.createElement("canvas");
  canvas.width = PAPER_W;
  canvas.height = PAPER_H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(blankPaper(), 0, 0);

  ctx.fillStyle = RED;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '700 76px "Lora", serif';
  ctx.fillText("SỚ ĐỐT VÍA", PAPER_W / 2, 150);
  rule(ctx, 215, 200);

  const maxWidth = PAPER_W - 2 * (52 + TEXT_MARGIN);
  const name = fitLines(ctx, shopName || DEFAULT_SHOP, {
    maxWidth,
    maxLines: 2,
    start: 92,
    min: 44,
    family: '"Be Vietnam Pro", sans-serif',
    weight: 800,
  });
  ctx.fillStyle = "#7d160f";
  const nameGap = name.size + 12;
  const nameTop = 365 - ((name.lines.length - 1) * nameGap) / 2;
  name.lines.forEach((line, index) => {
    ctx.fillText(line, PAPER_W / 2, nameTop + index * nameGap);
  });

  const ruleY = 500;
  rule(ctx, ruleY, 190);

  ctx.fillStyle = "#9a2218";
  ctx.font = '600 62px "Lora", serif';
  ctx.fillText("Vía lành thì ở", PAPER_W / 2, ruleY + 110);
  ctx.fillText("vía dữ thì đi", PAPER_W / 2, ruleY + 190);

  if (situation) {
    ctx.fillStyle = "#7a3a1a";
    const day = fitLines(ctx, situation, {
      maxWidth,
      maxLines: 2,
      start: 58,
      min: 32,
      family: '"Be Vietnam Pro", sans-serif',
      weight: 600,
    });
    const lineHeight = day.size + 10;
    const dayTop = ruleY + 305 - ((day.lines.length - 1) * lineHeight) / 2;
    day.lines.forEach((line, index) => ctx.fillText(line, PAPER_W / 2, dayTop + index * lineHeight));
  }

  const sealY = 930;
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

// Burns from the bottom up along a noisy front: a charred band, then a hot glowing rim.
// `lit` tints the paper so it sits dim in the moonlight and warms when the fire rises.
const paperFrag = /* glsl */ `${noiseGLSL}
varying vec2 vUv;
uniform sampler2D map;
uniform float burn;
uniform vec3 lit;
void main(){
  float edge = vUv.y + (fbm(vUv*vec2(5.,4.))-.5)*.45;
  float front = burn*1.55 - .3;
  if (burn > 0. && edge < front) discard;
  vec3 c = texture2D(map, vUv).rgb * lit;
  float d = edge - front;
  float burning = step(.0001, burn);
  c = mix(c, vec3(.03,.015,.01), smoothstep(.16,.03,d) * burning);
  c += vec3(3.2,1.1,.15) * smoothstep(.05,.0,d) * burning;
  gl_FragColor = vec4(c, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Stands a plane upright in XY, centred, facing +Z, with u running left to right and v bottom
// to top, whatever way it was authored. The burn front and the text both rely on this.
export function uprightPaperGeometry(geometry) {
  geometry.center();
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  if (size.y <= size.x && size.y <= size.z) geometry.rotateX(-Math.PI / 2);
  else if (size.x <= size.y && size.x <= size.z) geometry.rotateY(Math.PI / 2);

  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  if (!uv) throw new Error("Paper mesh has no UVs");
  const extreme = (axis, sign = 1) => {
    let best = 0;
    for (let i = 1; i < pos.count; i++) if (sign * (pos.getComponent(i, axis) - pos.getComponent(best, axis)) > 0) best = i;
    return best;
  };
  const vSpan = (axis) => Math.abs(uv.getY(extreme(axis)) - uv.getY(extreme(axis, -1)));
  if (vSpan(0) > vSpan(1)) geometry.rotateZ(Math.PI / 2);
  if (uv.getY(extreme(1)) < 0.5) geometry.rotateZ(Math.PI);
  if (uv.getX(extreme(0)) < 0.5) geometry.rotateY(Math.PI);
  geometry.computeVertexNormals();
  return geometry;
}

// Takes the Paper plane from props.glb and gives it the burn material.
export function createPaperMesh(node) {
  const geometry = uprightPaperGeometry(bakeNode(node).geometry);
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      map: { value: null },
      burn: { value: 0 },
      lit: { value: new THREE.Color(0.2, 0.24, 0.36) },
    },
    vertexShader: planeVertexGLSL,
    fragmentShader: paperFrag,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "Paper";
  mesh.scale.x = PAPER_SCALE_X;
  mesh.renderOrder = 4;
  return mesh;
}

export function setPaperTexture(mesh, shopName, situation) {
  const texture = new THREE.CanvasTexture(drawPaperCanvas(shopName, situation));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const previous = mesh.material.uniforms.map.value;
  mesh.material.uniforms.map.value = texture;
  if (previous) previous.dispose();
}
