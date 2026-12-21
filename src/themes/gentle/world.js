import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { blobs, canvasTex, heartPath, rr } from "./canvas.js";

export const FZ = -4.2; // z of the shop's front face
export const FIRE_Y = 1.25; // top of the ash bed in the brazier
const DX = -1.95; // door centre
const WX = 1.95; // display-window centre

const UP = new THREE.Vector3(0, 1, 0);
const dummy = new THREE.Object3D();

export function rrShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// Flat rounded rectangle with 0..1 texture coordinates.
function rrPlane(w, h, r) {
  const g = new THREE.ShapeGeometry(rrShape(w, h, r), 6);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
}

function archShape(w, h) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2, h - w / 2);
  s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true);
  s.lineTo(w / 2, 0);
  s.closePath();
  return s;
}

const extrude = (shape, depth, bevel) =>
  new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 20 });

export function heartShape() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.bezierCurveTo(-0.95, 0.05, -0.55, 0.8, 0, 0.3);
  s.bezierCurveTo(0.55, 0.8, 0.95, 0.05, 0, -0.5);
  return s;
}

function add(parent, geo, material, x = 0, y = 0, z = 0, cast = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
const rbox = (parent, w, h, d, r, material, x, y, z, cast = true) => add(parent, new RoundedBoxGeometry(w, h, d, 4, r), material, x, y, z, cast);
const ball = (parent, r, material, x, y, z, cast = true) => add(parent, new THREE.SphereGeometry(r, 18, 14), material, x, y, z, cast);
function rod(parent, a, b, r, material) {
  const d = b.clone().sub(a);
  const m = add(parent, new THREE.CylinderGeometry(r, r, d.length(), 10), material);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}

const clay = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0, ...o });
// Velvety sheen gives the hero pieces a soft-toy warmth at grazing angles.
const plush = (color, sheenColor, o = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: 0.9, sheen: 1, sheenRoughness: 0.55, sheenColor: new THREE.Color(sheenColor), ...o });
export { clay };

// The little shop, its plants and props, the cobbled forecourt and the clay brazier.
// Returns the handles the mood update drives.
export function buildWorld(scene, rnd, { softDot, signTex }) {
  const pick = (arr) => arr[(rnd() * arr.length) | 0];
  const grainTex = canvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, rnd, w, h, 22, 40, 110, "240,220,210", 0.22);
    },
    { repeat: [0.5, 0.5] },
  );
  const M = {
    wall: plush("#f8e4d0", "#ffc9a8", { map: grainTex }),
    cream: clay("#fff5e6"),
    blush: clay("#eeada6"),
    roof: plush("#e8958a", "#ffd0b8"),
    sage: clay("#9cbd9b"),
    sageDark: clay("#79a585"),
    leaf: clay("#8fbb8c", { roughness: 0.7 }),
    wood: clay("#c99a78"),
    woodDark: clay("#a7775e"),
    terracotta: plush("#dc8762", "#ffc49a"),
    terracottaLight: clay("#eda482"),
    stone: clay("#eaddd2", { map: grainTex }),
    butter: clay("#ffe08a"),
    pink: clay("#f6a9bb"),
    lavender: clay("#c6b4ea"),
    mint: clay("#9ad3c2"),
    tyre: clay("#75647a"),
    wicker: clay("#dcb482"),
    soil: clay("#8a6456"),
    dark: clay("#5b4660"),
    gold: new THREE.MeshStandardMaterial({ color: "#f2c260", metalness: 1, roughness: 0.35 }),
    catFur: plush("#fdf1e2", "#ffd6c0"),
    catPatch: plush("#f3b48e", "#ffd6c0"),
    // Plain window pane: dark slate at dusk, glowing butter once lit.
    pane: new THREE.MeshStandardMaterial({ color: "#454b7c", roughness: 0.3, emissive: "#ffcf86", emissiveIntensity: 0 }),
  };

  const droopers = []; // stems and leaves that hang at dusk and perk up afterwards
  const lanternMats = [];
  const bulbs = []; // fairy-light bulb positions

  // ---------- ground: soft lawn, a sandy forecourt and chunky cobbles ----------
  const ground = new THREE.Mesh(new THREE.CircleGeometry(150, 48), clay("#b7cfa6", { roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const court = new THREE.Mesh(
    new THREE.CircleGeometry(10.5, 48),
    clay("#efe0c8", { roughness: 1, map: grainTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  );
  court.rotation.x = -Math.PI / 2;
  court.position.set(0, 0.004, 0.5);
  court.receiveShadow = true;
  scene.add(court);
  {
    const spots = [];
    for (let j = -12; j <= 12; j++) {
      for (let i = -12; i <= 12; i++) {
        const x = (i + (j & 1) * 0.5) * 0.9 + (rnd() - 0.5) * 0.14;
        const z = 0.5 + j * 0.78 + (rnd() - 0.5) * 0.14;
        if (Math.hypot(x, z - 0.5) > 9.9 || (Math.abs(x) < 4.75 && z < FZ + 0.4) || Math.hypot(x, z) < 1.95) continue;
        spots.push([x, z]);
      }
    }
    const stones = new THREE.InstancedMesh(new THREE.SphereGeometry(0.41, 10, 6), clay("#ffffff", { roughness: 0.95 }), spots.length);
    const tints = ["#f6ead8", "#efe0c8", "#dccfe6", "#f3e2c4", "#e6dfd2", "#d6e2d0", "#f2d2c2"];
    const c = new THREE.Color();
    spots.forEach(([x, z], i) => {
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, rnd() * 6.28, 0);
      dummy.scale.set(0.86 + rnd() * 0.24, 0.24 + rnd() * 0.06, 0.8 + rnd() * 0.24);
      dummy.updateMatrix();
      stones.setMatrixAt(i, dummy.matrix);
      stones.setColorAt(i, c.set(pick(tints)));
    });
    stones.receiveShadow = true;
    scene.add(stones);
  }

  // ---------- the shop: window goods, signboard ----------
  const shopWinTex = canvasTex(512, 344, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#fff0bd");
    g.addColorStop(1, "#ffcf92");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const shelf = (y) => {
      ctx.fillStyle = "#c98660";
      rr(ctx, 22, y, w - 44, 14, 7);
      ctx.fill();
    };
    const jar = (x, y, bw, bh, col, lid) => {
      ctx.fillStyle = col;
      rr(ctx, x - bw / 2, y - bh, bw, bh, bw * 0.3);
      ctx.fill();
      ctx.fillStyle = lid;
      rr(ctx, x - bw * 0.36, y - bh - 9, bw * 0.72, 13, 5);
      ctx.fill();
    };
    const gift = (x, y, s, col, rib) => {
      ctx.fillStyle = col;
      rr(ctx, x - s / 2, y - s, s, s, 8);
      ctx.fill();
      ctx.fillStyle = rib;
      ctx.fillRect(x - 4, y - s, 8, s);
      ctx.fillRect(x - s / 2, y - s / 2 - 4, s, 8);
      ctx.beginPath();
      ctx.arc(x - 8, y - s - 5, 8, 0, 7);
      ctx.arc(x + 8, y - s - 5, 8, 0, 7);
      ctx.fill();
    };
    const pot = (x, y, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(x, y - 24, 34, 24, 0, 0, 7);
      ctx.fill();
      ctx.fillRect(x - 16, y - 54, 32, 10);
      ctx.beginPath();
      ctx.arc(x, y - 58, 7, 0, 7);
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.arc(x + 36, y - 26, 13, -1.4, 1.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 30, y - 30);
      ctx.lineTo(x - 52, y - 46);
      ctx.stroke();
    };
    const cake = (x, y) => {
      ctx.fillStyle = "#f7b9c4";
      rr(ctx, x - 44, y - 44, 88, 44, 10);
      ctx.fill();
      ctx.fillStyle = "#fff6ea";
      rr(ctx, x - 44, y - 52, 88, 18, 9);
      ctx.fill();
      ctx.fillStyle = "#e2564c";
      ctx.beginPath();
      ctx.arc(x, y - 58, 9, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#c98660";
      rr(ctx, x - 54, y - 6, 108, 8, 4);
      ctx.fill();
    };
    shelf(150);
    shelf(300);
    jar(64, 150, 46, 62, "#f29a86", "#b96a54");
    jar(124, 150, 40, 48, "#a9cfa2", "#6f9c78");
    gift(196, 150, 56, "#c6b4ea", "#fff6ea");
    cake(300, 150);
    jar(396, 150, 44, 70, "#f6c66a", "#c98660");
    jar(452, 150, 38, 44, "#f7b9c4", "#c9788a");
    pot(92, 300, "#8fbfd0");
    gift(196, 300, 66, "#f29a86", "#fff0bd");
    jar(272, 300, 42, 58, "#c6b4ea", "#8a76b8");
    gift(350, 300, 50, "#a9cfa2", "#fff6ea");
    pot(436, 300, "#f2a98f");
    for (let i = 0; i < 9; i++) {
      // pelmet
      ctx.fillStyle = i % 2 ? "#f7b9c4" : "#fff6ea";
      ctx.beginPath();
      ctx.arc(i * 64, 0, 34, 0, Math.PI);
      ctx.fill();
    }
    for (const x of [150, 256, 362]) {
      ctx.strokeStyle = "#b98060";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, 30);
      ctx.lineTo(x, 58);
      ctx.stroke();
      ctx.fillStyle = "#fffbe6";
      ctx.beginPath();
      ctx.arc(x, 68, 12, 0, 7);
      ctx.fill();
    }
  });
  const shopWinMat = new THREE.MeshStandardMaterial({ map: shopWinTex, color: "#5a6096", emissiveMap: shopWinTex, emissive: "#ffd9a8", emissiveIntensity: 0, roughness: 0.35 });
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: "#ffffff", emissiveIntensity: 0, roughness: 0.7 });

  // ---------- builders ----------
  function lightString(a, b, sag, n) {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y -= sag * 2;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.02, 5), M.dark));
    for (let i = 0; i < n; i++) {
      const p = curve.getPoint((i + 0.5) / n);
      p.y -= 0.11;
      bulbs.push(p);
    }
  }
  function paperLantern(x, y, z, color, r = 0.4) {
    const g = new THREE.Group();
    const tex = canvasTex(128, 64, (ctx, w, h) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = "rgba(170,90,80,.22)";
        ctx.fillRect(0, (i + 0.5) * (h / 9) - 1, w, 2);
      }
    });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: "#ffd0a0", emissiveIntensity: 0.04, roughness: 0.8 });
    lanternMats.push(mat);
    const body = add(g, new THREE.SphereGeometry(r, 24, 16), mat, 0, 0, 0, false);
    body.scale.y = 0.86;
    for (const s of [-1, 1]) add(g, new THREE.CylinderGeometry(r * 0.36, r * 0.36, 0.07, 16), M.woodDark, 0, s * r * 0.84, 0, false);
    add(g, new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6), M.dark, 0, r * 0.84 + 0.3, 0, false);
    add(g, new THREE.CylinderGeometry(0.02, 0.05, 0.26, 8), M.blush, 0, -r * 0.84 - 0.16, 0, false);
    g.position.set(x, y, z);
    scene.add(g);
    return g;
  }

  const potGeo = new THREE.LatheGeometry([[0.02, 0], [0.3, 0], [0.35, 0.05], [0.45, 0.5], [0.52, 0.53], [0.52, 0.63], [0.43, 0.63], [0.41, 0.56]].map(([r, y]) => new THREE.Vector2(r, y)), 24);
  const leafGeo = new THREE.SphereGeometry(1, 12, 8).scale(0.17, 0.44, 0.05).translate(0, 0.44, 0);
  const petalGeo = new THREE.SphereGeometry(0.085, 10, 8).scale(1, 1, 0.5);
  function pot(parent, x, y, z, s, material = M.terracotta) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(s);
    parent.add(g);
    add(g, potGeo, material);
    add(g, new THREE.CylinderGeometry(0.42, 0.42, 0.04, 20), M.soil, 0, 0.55, 0, false);
    return g;
  }
  // One flower on a stem; it nods forward at dusk and straightens once the luck arrives.
  function flower(parent, x, y, z, color, s = 1, yaw = 0) {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    p.rotation.order = "YXZ";
    p.rotation.y = yaw;
    p.scale.setScalar(s);
    parent.add(p);
    add(p, new THREE.CylinderGeometry(0.026, 0.03, 0.56, 6), M.sageDark, 0, 0.28, 0, false);
    const lf = add(p, leafGeo, M.leaf, 0, 0.12, 0, false);
    lf.scale.setScalar(0.5);
    lf.rotation.set(0.3, 0, 0.9);
    const head = new THREE.Group();
    head.position.y = 0.58;
    head.rotation.x = 0.5;
    p.add(head);
    ball(head, 0.07, color === M.butter ? M.cream : M.butter, 0, 0, 0.03, false);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(head, petalGeo, color, Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0, false);
    }
    droopers.push({ o: p, a0: 1.0 + rnd() * 0.35, a1: 0.05 + rnd() * 0.2 });
    return p;
  }
  function leafyPlant(x, z, s) {
    const g = pot(scene, x, 0, z, s);
    for (let i = 0; i < 9; i++) {
      const inner = i >= 6;
      const p = new THREE.Group();
      p.position.y = 0.55;
      p.rotation.order = "YXZ";
      p.rotation.y = (i / (inner ? 3 : 6)) * Math.PI * 2 + (inner ? 0.5 : 0);
      g.add(p);
      const lf = add(p, leafGeo, i % 2 ? M.leaf : M.sage, 0, 0, 0);
      lf.scale.setScalar(inner ? 1.7 : 1.5);
      droopers.push({ o: p, a0: inner ? 0.75 : 1.85 + rnd() * 0.2, a1: inner ? 0.12 : 0.62 + rnd() * 0.15 });
    }
  }
  function flowerPot(x, z, s, colors, material) {
    const g = pot(scene, x, 0, z, s, material);
    colors.forEach((c, i) => {
      const a = (i / colors.length) * Math.PI * 2 + 0.4;
      flower(g, Math.cos(a) * 0.2, 0.55, Math.sin(a) * 0.2, c, 1.15, (rnd() - 0.5) * 1.2);
    });
    return g;
  }
  function bush(parent, x, y, z, s, dots = true) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(s);
    parent.add(g);
    [[0, 0.45, 0, 0.55], [0.38, 0.3, 0.1, 0.4], [-0.38, 0.32, 0.05, 0.42], [0.1, 0.78, -0.05, 0.36], [-0.12, 0.3, 0.3, 0.34]].forEach(([a, b, c, r], i) =>
      ball(g, r, i % 2 ? M.sage : M.leaf, a, b, c),
    );
    if (dots) {
      [[0.2, 0.8, 0.3], [-0.35, 0.6, 0.36], [0.5, 0.45, 0.4], [-0.05, 0.45, 0.6], [0.05, 1.1, 0.1], [-0.5, 0.3, 0.42]].forEach(([a, b, c], i) =>
        ball(g, 0.075, [M.pink, M.butter, M.cream][i % 3], a, b, c, false),
      );
    }
    return g;
  }
  function tree(x, z, s) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(s);
    scene.add(g);
    add(g, new THREE.CylinderGeometry(0.2, 0.3, 2.4, 10), M.woodDark, 0, 1.2, 0);
    [[0, 3.3, 0, 1.5], [1.0, 2.7, 0.3, 1.0], [-1.05, 2.8, 0.1, 1.05], [0.2, 4.3, -0.1, 1.0], [-0.2, 2.6, 0.9, 0.9]].forEach(([a, b, c, r], i) =>
      ball(g, r, [M.sage, M.leaf, M.sageDark][i % 3], a, b, c),
    );
  }
  function house(x, z, w, h, body, cap, rot) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rot;
    scene.add(g);
    rbox(g, w, h, 3, 0.3, body, 0, h / 2, 0);
    rbox(g, w + 0.5, 0.5, 3.5, 0.22, cap, 0, h + 0.1, 0);
    add(g, extrude(archShape(1, 1.8), 0.1, 0.03), M.cream, -w * 0.22, 0, 1.5);
    add(g, rrPlane(1.0, 1.0, 0.25), M.pane, w * 0.2, h * 0.5, 1.52, false);
    add(g, rrPlane(0.8, 0.8, 0.4), M.pane, -w * 0.22, h * 0.78, 1.52, false);
  }
  function sleepingCat(parent, x, y, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    parent.add(g);
    ball(g, 0.42, M.catFur, 0, 0.25, 0).scale.set(1.15, 0.6, 0.82);
    ball(g, 0.25, M.catFur, 0.36, 0.3, 0.16).scale.set(1, 0.88, 0.95);
    [[0.25, 0.52, 0.16, 0.22, M.catPatch], [0.47, 0.51, 0.15, -0.22, M.catFur]].forEach(([a, b, c, tilt, mat]) => {
      const e = add(g, new THREE.ConeGeometry(0.085, 0.15, 10), mat, a, b, c);
      e.rotation.z = tilt;
    });
    ball(g, 0.2, M.catPatch, -0.14, 0.45, 0.02).scale.set(1.1, 0.4, 0.9);
    ball(g, 0.13, M.catPatch, -0.4, 0.3, 0.14).scale.set(1, 0.6, 0.9);
    const tail = add(g, new THREE.TorusGeometry(0.34, 0.06, 8, 20, Math.PI * 1.05), M.catPatch, -0.08, 0.08, 0.16);
    tail.rotation.set(Math.PI / 2, 0, 0.5);
    for (const [a, c] of [[0.29, 0.385], [0.44, 0.365]]) {
      const eye = add(g, new THREE.TorusGeometry(0.036, 0.011, 6, 10, Math.PI), M.dark, a, 0.33, c, false);
      eye.rotation.z = Math.PI;
    }
    ball(g, 0.022, M.pink, 0.37, 0.27, 0.405, false);
  }
  function bench(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    scene.add(g);
    rbox(g, 1.5, 0.16, 0.7, 0.07, M.wood, 0, 0.74, 0);
    for (const s of [-1, 1]) rbox(g, 0.18, 0.7, 0.6, 0.07, M.woodDark, s * 0.55, 0.35, 0);
    rbox(g, 1.5, 0.5, 0.12, 0.06, M.wood, 0, 1.32, -0.32);
    rbox(g, 1.5, 0.16, 0.1, 0.05, M.wood, 0, 0.98, -0.32);
    for (const s of [-1, 1]) rbox(g, 0.14, 0.9, 0.14, 0.05, M.woodDark, s * 0.62, 1.15, -0.34);
    rbox(g, 1.1, 0.14, 0.58, 0.07, M.blush, 0, 0.88, 0.02); // cushion
    sleepingCat(g, -0.06, 0.93, 0.04, 0.1);
  }
  function stool(x, z) {
    add(scene, new THREE.CylinderGeometry(0.46, 0.46, 0.12, 24), M.wood, x, 0.66, z);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      rod(scene, new THREE.Vector3(x + Math.cos(a) * 0.22, 0.62, z + Math.sin(a) * 0.22), new THREE.Vector3(x + Math.cos(a) * 0.38, 0, z + Math.sin(a) * 0.38), 0.05, M.woodDark);
    }
  }
  function bicycle(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.set(0.1, rotY, 0, "YXZ");
    scene.add(g);
    const P = (a, b, c = 0) => new THREE.Vector3(a, b, c);
    const R = P(-0.78, 0.58);
    const F = P(0.78, 0.58);
    const B = P(-0.08, 0.56);
    const S = P(-0.3, 1.2);
    const H = P(0.5, 1.24);
    const T = P(0.44, 1.52);
    for (const c of [R, F]) {
      add(g, new THREE.TorusGeometry(0.52, 0.065, 10, 32), M.tyre, c.x, c.y, 0);
      add(g, new THREE.TorusGeometry(0.44, 0.022, 6, 32), M.cream, c.x, c.y, 0, false);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI;
        rod(g, P(c.x + Math.cos(a) * 0.44, c.y + Math.sin(a) * 0.44), P(c.x - Math.cos(a) * 0.44, c.y - Math.sin(a) * 0.44), 0.012, M.cream).castShadow = false;
      }
      ball(g, 0.07, M.butter, c.x, c.y, 0, false);
    }
    for (const [a, b] of [[R, B], [B, S], [R, S], [S, H], [B, H], [H, F], [H, T]]) rod(g, a, b, 0.045, M.mint);
    rbox(g, 0.4, 0.12, 0.22, 0.055, M.woodDark, S.x - 0.03, S.y + 0.1, 0);
    rod(g, P(T.x, T.y, -0.36), P(T.x, T.y, 0.36), 0.035, M.cream);
    for (const s of [-1, 1]) ball(g, 0.06, M.blush, T.x, T.y, s * 0.36, false);
    rbox(g, 0.5, 0.36, 0.5, 0.1, M.wicker, 0.92, 1.3, 0);
    bush(g, 0.92, 1.36, 0, 0.42, false);
    [[0.8, 0.1, M.pink], [1.02, -0.12, M.butter], [0.95, 0.14, M.lavender]].forEach(([a, c, col]) => flower(g, a, 1.42, c, col, 0.85, rnd() - 0.5));
    rod(g, B, P(-0.2, 0.02, 0.34), 0.025, M.cream); // kickstand
    return g;
  }

  // ---------- the shop front ----------
  {
    // body, plinth, cap and a rounded pediment
    rbox(scene, 8.6, 6.2, 4.6, 0.4, M.wall, 0, 3.1, FZ - 2.3);
    rbox(scene, 8.9, 0.8, 4.9, 0.22, M.lavender, 0, 0.4, FZ - 2.3);
    rbox(scene, 9.3, 0.6, 5.3, 0.27, M.roof, 0, 6.35, FZ - 2.3);
    add(scene, extrude(archShape(3.4, 2.0), 0.5, 0.08), M.wall, 0, 6.6, FZ - 0.35);
    add(scene, new THREE.CircleGeometry(0.5, 28), M.pane, 0, 7.55, FZ + 0.25, false);
    add(scene, new THREE.TorusGeometry(0.52, 0.09, 10, 32), M.roof, 0, 7.55, FZ + 0.25);
    rbox(scene, 0.9, 1.3, 0.9, 0.18, M.wall, 2.9, 7.1, FZ - 3);
    rbox(scene, 1.1, 0.26, 1.1, 0.12, M.roof, 2.9, 7.8, FZ - 3); // chimney

    // round-topped door with a porthole
    add(scene, extrude(archShape(2.3, 3.5), 0.22, 0.06), M.cream, DX, 0, FZ - 0.05);
    add(scene, extrude(archShape(1.8, 3.2), 0.12, 0.05), M.sage, DX, 0.02, FZ + 0.18);
    add(scene, new THREE.CircleGeometry(0.38, 28), M.pane, DX, 2.3, FZ + 0.36, false);
    add(scene, new THREE.TorusGeometry(0.4, 0.07, 10, 32), M.cream, DX, 2.3, FZ + 0.36);
    ball(scene, 0.1, M.gold, DX + 0.62, 1.5, FZ + 0.42);
    rbox(scene, 0.6, 0.12, 0.05, 0.025, M.sageDark, DX, 1.15, FZ + 0.37, false); // letter slot
    rbox(scene, 2.7, 0.2, 1.0, 0.09, M.stone, DX, 0.1, FZ + 0.5); // door step
    add(scene, rrPlane(1.5, 0.75, 0.2), clay("#e58f84"), DX, 0.215, FZ + 0.55, false).rotation.x = -Math.PI / 2; // doormat

    // display window with goods on shelves, and a flower box below
    rbox(scene, 3.5, 2.5, 0.3, 0.3, M.cream, WX, 2.55, FZ + 0.05);
    add(scene, rrPlane(3.05, 2.05, 0.22), shopWinMat, WX, 2.55, FZ + 0.215, false);
    rbox(scene, 0.09, 2.05, 0.07, 0.03, M.cream, WX, 2.55, FZ + 0.24, false);
    rbox(scene, 3.05, 0.09, 0.07, 0.03, M.cream, WX, 3.0, FZ + 0.24, false);
    rbox(scene, 3.0, 0.4, 0.5, 0.12, M.mint, WX, 1.12, FZ + 0.4);
    add(scene, new THREE.BoxGeometry(2.8, 0.04, 0.34), M.soil, WX, 1.31, FZ + 0.4, false);
    [M.pink, M.butter, M.lavender, M.pink, M.cream, M.butter, M.pink].forEach((c, i) =>
      flower(scene, WX - 1.2 + i * 0.4, 1.3, FZ + 0.42 + (i % 2) * 0.08, c, 0.95, (rnd() - 0.5) * 0.9),
    );

    // striped awning with a scalloped valance
    const stripes = canvasTex(
      64,
      16,
      (ctx, w, h) => {
        ctx.fillStyle = "#fff4e4";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#f5a48e";
        ctx.fillRect(0, 0, w / 2, h);
      },
      { repeat: [5.5, 1] },
    );
    const awning = rbox(scene, 8.9, 0.14, 1.75, 0.06, clay("#ffffff", { map: stripes }), 0, 4.2, FZ + 0.78);
    awning.rotation.x = 0.36;
    const awnPink = clay("#f5a48e");
    const awnCream = clay("#fff4e4");
    const scallop = new THREE.CylinderGeometry(0.405, 0.405, 0.1, 20, 1, false, -Math.PI / 2, Math.PI);
    for (let i = 0; i < 11; i++) {
      const sc = add(scene, scallop, i % 2 ? awnCream : awnPink, -4.045 + i * 0.809, 3.9, FZ + 1.6);
      sc.rotation.x = Math.PI / 2;
    }

    // signboard
    rbox(scene, 5.0, 1.22, 0.22, 0.2, M.butter, 0, 5.3, FZ + 0.08);
    add(scene, rrPlane(4.72, 0.96, 0.14), signMat, 0, 5.3, FZ + 0.2, false);

    // fairy lights: two swags under the cap, the pediment arch, and lines out to two posts
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    lightString(V(-4.4, 6.02, FZ + 0.12), V(-2.55, 5.5, FZ + 0.3), 0.18, 5);
    lightString(V(4.4, 6.02, FZ + 0.12), V(2.55, 5.5, FZ + 0.3), 0.18, 5);
    for (let i = 0; i < 11; i++) {
      const a = (i / 10) * Math.PI;
      bulbs.push(V(Math.cos(a) * 1.82, 6.98 + Math.sin(a) * 1.75, FZ + 0.3));
    }
    for (const s of [-1, 1]) {
      add(scene, new THREE.CylinderGeometry(0.09, 0.11, 4.6, 10), M.wood, s * 5.5, 2.3, -0.4);
      ball(scene, 0.17, M.blush, s * 5.5, 4.68, -0.4);
      lightString(V(s * 4.55, 6.1, FZ + 0.1), V(s * 5.5, 4.55, -0.4), 0.42, 9);
    }
    paperLantern(-3.75, 3.2, FZ + 1.45, "#ffc7a2");
    paperLantern(3.85, 3.3, FZ + 1.45, "#f9b3c2", 0.36);

    // seating and plants, kept inside the narrow phone frame
    bench(-3.4, FZ + 1.1, 0.1);
    rbox(scene, 0.6, 0.5, 0.6, 0.07, clay("#dcae80"), -2.45, 0.25, FZ + 2.0).rotation.y = 0.4; // one small box by the bench
    rbox(scene, 0.62, 0.06, 0.14, 0.02, M.cream, -2.45, 0.5, FZ + 2.0, false).rotation.y = 0.4;
    bush(pot(scene, 3.85, 0, FZ + 0.9, 1.25), 0, 0.5, 0, 0.95);
    flowerPot(-0.55, FZ + 0.75, 0.9, [M.pink, M.butter, M.pink], M.terracottaLight);
    stool(1.95, 2.5);
    flowerPot(1.95, 2.5, 0.62, [M.pink, M.lavender, M.butter, M.pink]).position.y = 0.72;
    leafyPlant(2.5, 1.0, 1.0);
    flowerPot(1.0, 3.4, 0.6, [M.butter, M.pink, M.cream], M.terracottaLight);
    bicycle(-1.75, 2.3, 0.55).scale.setScalar(0.92);
    leafyPlant(-4.7, -1.6, 1.1);

    // the wider neighbourhood, mostly for landscape screens
    [[-7.4, -6, 1.5], [7.6, -6.5, 1.7], [-11.5, -1.5, 1.2], [11.8, -2.5, 1.35], [-16, -9, 1.8], [16.5, -10, 1.6], [-9, 4, 1.0], [9.5, 4.5, 1.1]].forEach(([x, z, s]) => tree(x, z, s));
    house(-12.5, -11, 5, 3.6, M.lavender, M.roof, 0.25);
    house(13, -12, 5.4, 4.0, M.mint, clay("#f0c27c"), -0.3);
    house(-21, -8, 4.6, 3.2, M.butter, M.blush, 0.5);
    house(21.5, -7, 4.4, 3.4, M.pink, M.lavender, -0.55);
    const posts = [];
    for (const s of [-1, 1]) for (let x = 5.2; x < 19; x += 0.62) posts.push([s * x, FZ - 0.4]);
    const fence = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.1, 0.7, 4, 10), M.cream, posts.length);
    posts.forEach(([x, z], i) => {
      dummy.position.set(x, 0.45, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      fence.setMatrixAt(i, dummy.matrix);
    });
    fence.castShadow = fence.receiveShadow = true;
    scene.add(fence);
    for (const s of [-1, 1]) rbox(scene, 14, 0.1, 0.06, 0.03, M.cream, s * 12.1, 0.55, FZ - 0.4, false);
  }

  // ---------- fairy-light bulbs, each with a soft halo that fades in when the lights come on ----------
  const bulbMat = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 10, 8), bulbMat, bulbs.length);
  {
    const tints = ["#ffe08a", "#ffb49a", "#ff9fb8", "#a8e6cf", "#cdb8ff"];
    const c = new THREE.Color();
    bulbs.forEach((p, i) => {
      dummy.position.copy(p);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bulbMesh.setMatrixAt(i, dummy.matrix);
      bulbMesh.setColorAt(i, c.set(tints[i % tints.length]));
    });
    scene.add(bulbMesh);
  }
  const bulbHalo = new THREE.Points(
    new THREE.BufferGeometry().setFromPoints(bulbs),
    new THREE.PointsMaterial({ map: softDot, color: "#ffd9a0", size: 1.6, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  scene.add(bulbHalo);
  const windowLight = new THREE.PointLight("#ffd590", 0, 12, 1.8);
  windowLight.position.set(WX, 2.5, FZ + 1.5);
  scene.add(windowLight);
  const lanternLight = new THREE.PointLight("#ffc08a", 0, 10, 1.8);
  lanternLight.position.set(-3.4, 3.0, FZ + 2.0);
  scene.add(lanternLight);

  // ---------- the clay brazier on its round step ----------
  const burner = new THREE.Group();
  scene.add(burner);
  const heartMat = new THREE.MeshStandardMaterial({ color: "#7a3a2c", emissive: "#ff8a3c", emissiveIntensity: 0, roughness: 0.8 });
  {
    add(burner, new THREE.CylinderGeometry(1.7, 1.78, 0.16, 40), M.stone, 0, 0.08, 0);
    add(burner, new THREE.TorusGeometry(1.7, 0.08, 8, 40), M.stone, 0, 0.08, 0).rotation.x = Math.PI / 2;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      ball(burner, 0.17, M.terracotta, Math.cos(a) * 0.45, 0.3, Math.sin(a) * 0.45).scale.y = 0.9;
    }
    const prof = [[0.02, 0.06], [0.42, 0.0], [0.64, 0.08], [0.78, 0.3], [0.82, 0.52], [0.76, 0.72], [0.67, 0.84], [0.68, 0.9], [0.6, 0.9], [0.56, 0.8]];
    // The pot is seen from inside as well, so it gets its own double-sided material.
    const body = add(burner, new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 40), M.terracotta.clone(), 0, 0.36, 0);
    body.material.side = THREE.DoubleSide;
    add(burner, new THREE.TorusGeometry(0.69, 0.1, 12, 40), M.terracottaLight, 0, 1.26, 0).rotation.x = Math.PI / 2;
    add(burner, new THREE.TorusGeometry(0.825, 0.035, 8, 40), M.terracottaLight, 0, 0.84, 0).rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) {
      const h = add(burner, new THREE.TorusGeometry(0.16, 0.055, 10, 20), M.terracottaLight, s * 0.86, 0.98, 0);
      h.rotation.y = Math.PI / 2;
    }
    const heart = add(burner, extrude(heartShape(), 0.06, 0.02), heartMat, 0, 0.72, 0.775, false);
    heart.scale.setScalar(0.24);
    const ashTex = canvasTex(128, 128, (ctx, w, h) => {
      ctx.fillStyle = "#4a3a38";
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, rnd, w, h, 30, 6, 20, "120,96,90", 0.5);
    });
    const emTex = canvasTex(128, 128, (ctx, w, h) => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, rnd, w, h, 26, 5, 16, "255,130,50", 0.8);
    });
    const ash = new THREE.Mesh(new THREE.CircleGeometry(0.6, 28), new THREE.MeshStandardMaterial({ map: ashTex, emissiveMap: emTex, emissive: "#ff8a40", emissiveIntensity: 0.1, roughness: 1 }));
    ash.rotation.x = -Math.PI / 2;
    ash.position.y = FIRE_Y - 0.03;
    burner.add(ash);
    burner.userData.ash = ash;
  }

  return {
    M,
    droopers,
    lanternMats,
    shopWinMat,
    signMat,
    bulbMat,
    bulbHalo,
    windowLight,
    lanternLight,
    heartMat,
    ashMaterial: burner.userData.ash.material,
  };
}
