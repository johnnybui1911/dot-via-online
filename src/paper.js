import * as THREE from "three";
import { bakeNode } from "./assets.js";
import { noiseGLSL, planeVertexGLSL } from "./util.js";

// Matches the 0.95 x 1.48 Paper plane from props.glb so the drawing is not stretched.
const PAPER_W = 768;
const PAPER_H = 1196;
const RED = "#a3201a";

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
  ctx.font = '700 64px "Lora", serif';
  ctx.fillText("TỜ GIẢI VÍA", PAPER_W / 2, 150);
  rule(ctx, 210, 180);

  const name = shopName || "Tiệm Nhà Mây";
  const maxWidth = PAPER_W - 150;
  let nameSize = fitFont(ctx, name, maxWidth, 78, 40, '"Be Vietnam Pro", sans-serif', 800);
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
  rule(ctx, ruleY, 170);

  ctx.fillStyle = "#9a2218";
  ctx.font = '600 54px "Lora", serif';
  ctx.fillText("Vía lành thì ở", PAPER_W / 2, ruleY + 110);
  ctx.fillText("vía dữ thì đi", PAPER_W / 2, ruleY + 185);

  if (situation) {
    ctx.fillStyle = "#7a3a1a";
    fitFont(ctx, situation, maxWidth, 40, 28, '"Be Vietnam Pro", sans-serif', 600);
    ctx.fillText(situation, PAPER_W / 2, ruleY + 290);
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
