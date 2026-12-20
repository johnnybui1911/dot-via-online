import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { createEmbers, createFlameCluster, updateFlameCluster } from "./fire.js";
import { createPaperMesh, setPaperTexture } from "./paper.js";

function canvasTexture(width, height, draw, { repeat } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
  }
  return texture;
}

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoise(x * freq, y * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

function roofGeometry(radius, topRadius, height, droop = 0.22, flare = 0.2) {
  const rings = 16;
  const segments = 8;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= rings; i += 1) {
    const t = i / rings;
    const rad = topRadius + (radius - topRadius) * t;
    for (let j = 0; j <= segments * 6; j += 1) {
      const angle = (j / (segments * 6)) * Math.PI * 2 + Math.PI / 8;
      const local = (angle - Math.PI / 8) % (Math.PI / 4);
      const corner = Math.abs(Math.cos(local * 4)) ** 6;
      const facet = 1 / Math.cos(local - Math.PI / 8);
      const rr = rad * facet * (1 + flare * corner * t * t);
      const y = height * (1 - t) - droop * t * t * 0.55 + corner * t ** 5 * 0.62;
      positions.push(Math.cos(angle) * rr, y, Math.sin(angle) * rr);
      uvs.push((j / (segments * 6)) * 3, 1 - t);
    }
  }
  const cols = segments * 6 + 1;
  for (let i = 0; i < rings; i += 1) {
    for (let j = 0; j < cols - 1; j += 1) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeEnv(renderer) {
  const envScene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(40, 24, 16),
    new THREE.MeshBasicMaterial({
      side: THREE.BackSide,
      map: canvasTexture(8, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, "#1a2248");
        g.addColorStop(0.45, "#3a2a28");
        g.addColorStop(1, "#2a1408");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }),
    }),
  );
  envScene.add(sky);
  [
    [8, 16, 8, 12, "#fff1c8"],
    [-16, 4, -8, 14, "#ffb15a"],
    [0, -8, 16, 16, "#ff8a32"],
  ].forEach(([x, y, z, size, color]) => {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ color }),
    );
    plane.position.set(x, y, z);
    plane.lookAt(0, 0, 0);
    envScene.add(plane);
  });
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
  return texture;
}

function ingotGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.22);
  shape.quadraticCurveTo(-0.62, 0, -0.45, 0.2);
  shape.lineTo(0.45, 0.2);
  shape.quadraticCurveTo(0.62, 0, 0.5, -0.22);
  shape.quadraticCurveTo(0, -0.34, -0.5, -0.22);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geometry.center();
  return geometry;
}

function noteTexture(label, bg, ink) {
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#b8862b";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = ink;
    ctx.font = '800 42px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, w / 2, h / 2 + 2);
  });
}

export function createNightScene(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = canvasTexture(8, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#070a1c");
    g.addColorStop(0.38, "#121433");
    g.addColorStop(0.62, "#2a1830");
    g.addColorStop(0.82, "#4a2414");
    g.addColorStop(1, "#1a0c08");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.FogExp2(0x1a1224, 0.022);

  const camera = new THREE.PerspectiveCamera(38, 9 / 16, 0.1, 120);
  camera.position.set(0.02, 2.85, 11.8);
  camera.lookAt(0.12, 2.72, 0.35);

  const env = makeEnv(renderer);
  scene.environment = env;

  const roofTex = canvasTexture(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = "#8e3a22";
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 16) {
        const g = ctx.createLinearGradient(x, 0, x + 16, 0);
        g.addColorStop(0, "#4e1c10");
        g.addColorStop(0.35, "#a8482a");
        g.addColorStop(0.6, "#b5532f");
        g.addColorStop(1, "#5a2214");
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, 16, h);
        for (let y = 0; y < h; y += 42) {
          ctx.fillStyle = "rgba(30,8,4,0.5)";
          ctx.fillRect(x, y, 16, 4);
          ctx.fillStyle = "rgba(255,170,110,0.16)";
          ctx.fillRect(x + 3, y + 5, 10, 3);
        }
      }
    },
    { repeat: [3, 1] },
  );
  const stoneTex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#6d655c";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8000; i += 1) {
      const v = Math.random();
      ctx.fillStyle = v < 0.5 ? `rgba(30,25,20,${Math.random() * 0.25})` : `rgba(220,210,195,${Math.random() * 0.16})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  });
  const plasterTex = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#c4a574";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i += 1) {
      ctx.fillStyle = `rgba(60,35,15,${Math.random() * 0.12})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  });

  function mountain(z, color, baseY, amp, seed) {
    const shape = new THREE.Shape();
    shape.moveTo(-36, -8);
    for (let x = -36; x <= 36; x += 0.9) {
      const y = baseY + amp * (fbm(x * 0.06 + seed, seed) * 1.2 - 0.3) + amp * 0.45 * Math.sin(x * 0.11 + seed);
      shape.lineTo(x, y);
    }
    shape.lineTo(36, -8);
    shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, fog: true }));
    mesh.position.z = z;
    scene.add(mesh);
  }
  mountain(-42, 0x242044, 8.4, 4.6, 3.1);
  mountain(-32, 0x1b1834, 6.4, 3.4, 7.7);
  mountain(-24, 0x141228, 4.6, 2.4, 11.3);

  const starCount = 420;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    starPos[i * 3] = (Math.random() - 0.5) * 46;
    starPos[i * 3 + 1] = 6 + Math.random() * 16;
    starPos[i * 3 + 2] = -18 - Math.random() * 16;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: 0xfff4d2, size: 0.07, transparent: true, opacity: 0.95, depthWrite: false, fog: false }),
  );
  scene.add(stars);

  const moonTex = canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createRadialGradient(118, 110, 10, 128, 128, 120);
    g.addColorStop(0, "#fff8e4");
    g.addColorStop(0.7, "#f3ddb0");
    g.addColorStop(1, "#e2c48a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 18; i += 1) {
      ctx.fillStyle = `rgba(180, 140, 80, ${0.08 + Math.random() * 0.1})`;
      ctx.beginPath();
      ctx.arc(40 + Math.random() * 170, 40 + Math.random() * 170, 6 + Math.random() * 16, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(1.15, 48),
    new THREE.MeshBasicMaterial({ map: moonTex, fog: false }),
  );
  moon.position.set(-2.7, 8.15, -16);
  scene.add(moon);
  const moonGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: canvasTexture(128, 128, (ctx) => {
        const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, "rgba(255, 220, 160, 0.9)");
        g.addColorStop(0.35, "rgba(255, 190, 110, 0.28)");
        g.addColorStop(1, "rgba(255, 180, 90, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
      }),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  moonGlow.scale.set(5.4, 5.4, 1);
  moonGlow.position.copy(moon.position);
  moonGlow.position.z += 0.2;
  scene.add(moonGlow);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(40, 48),
    new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x5c564e, roughness: 0.92 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const tower = new THREE.Group();
  tower.position.set(3.55, 0, -5.2);
  scene.add(tower);
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.68, metalness: 0.04, side: THREE.DoubleSide });
  const wallMat = new THREE.MeshStandardMaterial({ map: plasterTex, color: 0xe0c394, roughness: 0.84 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6a3420, roughness: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xd4ae55, metalness: 0.72, roughness: 0.32, envMap: env });

  for (let i = 0; i < 3; i += 1) {
    const step = new THREE.Mesh(
      new THREE.CylinderGeometry(3.15 - i * 0.22, 3.28 - i * 0.22, 0.32, 8),
      new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x9a9084, roughness: 0.9 }),
    );
    step.rotation.y = Math.PI / 8;
    step.position.y = 0.16 + i * 0.32;
    step.receiveShadow = true;
    step.castShadow = true;
    tower.add(step);
  }

  let y = 0.96;
  let radius = 2.2;
  for (let tier = 0; tier < 7; tier += 1) {
    const bodyH = tier === 0 ? 1.42 : 0.98;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.92, radius, bodyH, 8), wallMat);
    body.rotation.y = Math.PI / 8;
    body.position.y = y + bodyH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    tower.add(body);

    for (let k = 0; k < 8; k += 1) {
      const face = k * (Math.PI / 4);
      const dist = radius * 0.965;
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(radius * 0.32, bodyH * 0.48),
        new THREE.MeshStandardMaterial({
          color: 0x3a1a08,
          emissive: 0xffa040,
          emissiveIntensity: 0.85 + (k % 3) * 0.18,
        }),
      );
      win.position.set(Math.sin(face) * dist, y + bodyH * 0.5, Math.cos(face) * dist);
      win.rotation.y = face;
      tower.add(win);

      const corner = face + Math.PI / 8;
      const cornerDist = (radius / Math.cos(Math.PI / 8)) * 0.99;
      const column = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.075, bodyH, 8),
        new THREE.MeshStandardMaterial({ color: 0x8e2a1a, roughness: 0.5 }),
      );
      column.position.set(Math.sin(corner) * cornerDist, y + bodyH / 2, Math.cos(corner) * cornerDist);
      tower.add(column);
    }

    y += bodyH;
    const roofR = radius * 1.48;
    const roof = new THREE.Mesh(roofGeometry(roofR, radius * 0.22, 0.88), roofMat);
    roof.castShadow = true;
    roof.receiveShadow = true;
    roof.position.y = y;
    tower.add(roof);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(roofR * 0.96, roofR * 0.88, 0.1, 8), woodMat);
    band.rotation.y = Math.PI / 8;
    band.position.y = y - 0.16;
    tower.add(band);
    y += 0.38;
    radius *= 0.9;
  }

  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.11, 1.25, 10), trimMat);
  spire.position.y = y + 0.45;
  tower.add(spire);
  for (let i = 0; i < 4; i += 1) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24 - i * 0.04, 0.03, 8, 18), trimMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y + 0.32 + i * 0.2;
    tower.add(ring);
  }
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), trimMat);
  orb.position.y = y + 1.18;
  tower.add(orb);

  function stoneLantern(x, z, scale) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.scale.setScalar(scale);
    const stone = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x8d867c, roughness: 0.95 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.64, 0.32, 6), stone);
    base.position.y = 0.16;
    group.add(base);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.15, 6), stone);
    post.position.y = 0.9;
    group.add(post);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.46, 0.18, 6), stone);
    plate.position.y = 1.56;
    group.add(plate);
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.5, 6),
      new THREE.MeshStandardMaterial({ color: 0x552200, emissive: 0xffa63a, emissiveIntensity: 2.6 }),
    );
    glow.position.y = 1.92;
    group.add(glow);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.86, 0.48, 6), stone);
    roof.position.y = 2.4;
    group.add(roof);
    const light = new THREE.PointLight(0xffa040, 4.5, 6, 2);
    light.position.set(0, 1.92, 0);
    group.add(light);
    group.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    scene.add(group);
  }
  stoneLantern(-3.35, 0.4, 1.05);

  const lanterns = [];
  function hangLantern(x, y, z, scale) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.scale.setScalar(scale);
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.38, 20, 14),
      new THREE.MeshStandardMaterial({ color: 0xd8231a, emissive: 0xff5a1a, emissiveIntensity: 1.15, roughness: 0.55 }),
    );
    body.scale.set(1, 1.18, 1);
    group.add(body);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xd4a640, metalness: 0.75, roughness: 0.32, envMap: env });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.09, 14), capMat);
    cap.position.y = 0.46;
    group.add(cap);
    const capBottom = cap.clone();
    capBottom.position.y = -0.46;
    group.add(capBottom);
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, 0.38, 8), capMat);
    tassel.position.y = -0.7;
    group.add(tassel);
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, 4.2, 4),
      new THREE.MeshBasicMaterial({ color: 0x221108 }),
    );
    cord.position.y = 2.5;
    group.add(cord);
    scene.add(group);
    lanterns.push(group);
  }
  hangLantern(-3.9, 8.7, -2.2, 1.0);
  hangLantern(3.6, 9.3, -3.4, 0.86);
  hangLantern(-2.3, 10.1, -5.2, 0.68);

  const bronze = new THREE.MeshStandardMaterial({ color: 0x8a5a2a, metalness: 0.88, roughness: 0.36, envMap: env });
  const brazier = new THREE.Group();
  brazier.position.set(0, 0, 2.55);
  scene.add(brazier);
  const bowlPoints = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.86, 0.04),
    new THREE.Vector2(1.18, 0.32),
    new THREE.Vector2(1.28, 0.7),
    new THREE.Vector2(1.18, 0.9),
    new THREE.Vector2(1.32, 0.98),
    new THREE.Vector2(1.24, 1.04),
  ];
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPoints, 40), bronze);
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  brazier.add(bowl);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1.26, 0.045, 8, 48),
    new THREE.MeshStandardMaterial({ color: 0xd8a94a, metalness: 1, roughness: 0.25, envMap: env }),
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.68;
  brazier.add(rim);
  for (let k = 0; k < 3; k += 1) {
    const angle = (k * Math.PI * 2) / 3 + 0.5;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.46, 8), bronze);
    leg.position.set(Math.cos(angle) * 0.74, -0.16, Math.sin(angle) * 0.74);
    brazier.add(leg);
  }
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(1.42, 1.58, 0.22, 8),
    new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x8a827a, roughness: 0.9 }),
  );
  pedestal.position.y = -0.28;
  pedestal.rotation.y = Math.PI / 8;
  pedestal.receiveShadow = true;
  brazier.add(pedestal);
  const coals = new THREE.Mesh(
    new THREE.CircleGeometry(1.05, 28),
    new THREE.MeshStandardMaterial({ color: 0x1a0804, emissive: 0xff4a08, emissiveIntensity: 1.1 }),
  );
  coals.rotation.x = -Math.PI / 2;
  coals.position.y = 0.82;
  brazier.add(coals);
  [-1, 1].forEach((side) => {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 8, 18, Math.PI), bronze);
    handle.position.set(side * 1.3, 0.9, 0);
    handle.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    brazier.add(handle);
  });

  const paper = createPaperMesh();
  const paperGroup = new THREE.Group();
  paperGroup.add(paper);
  paperGroup.position.set(-0.28, 3.62, 3.15);
  paperGroup.rotation.set(-0.04, 0.08, 0.03);
  scene.add(paperGroup);
  setPaperTexture(paper, "Tiệm Nhà Mây", "");

  const flame = createFlameCluster({ scale: 1.05 });
  flame.position.set(-0.08, 0.86, 2.7);
  scene.add(flame);

  const edgeFlame = createFlameCluster({ scale: 0.42 });
  edgeFlame.position.set(-0.28, 2.2, 3.28);
  edgeFlame.visible = false;
  scene.add(edgeFlame);

  const embers = createEmbers(70);
  embers.position.set(0, 0.9, 2.6);
  scene.add(embers);

  const fireLight = new THREE.PointLight(0xff8a2a, 16, 16, 1.7);
  fireLight.position.set(0, 1.8, 3.1);
  fireLight.castShadow = true;
  fireLight.shadow.mapSize.set(1024, 1024);
  scene.add(fireLight);

  scene.add(new THREE.HemisphereLight(0x6a74b0, 0x3a1a0a, 0.62));
  const moonLight = new THREE.DirectionalLight(0x9aadd8, 0.85);
  moonLight.position.set(-6, 12, 5);
  scene.add(moonLight);
  const towerLight = new THREE.PointLight(0xffa050, 10, 16, 1.8);
  towerLight.position.set(2.7, 4.2, -3.2);
  scene.add(towerLight);

  const money = new THREE.Group();
  money.visible = false;
  scene.add(money);
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffc23a, metalness: 1, roughness: 0.24, envMap: env });
  const noteMats = [
    new THREE.MeshStandardMaterial({ map: noteTexture("LỘC", "#f3d27a", "#a3261a"), side: THREE.DoubleSide, roughness: 0.55 }),
    new THREE.MeshStandardMaterial({ map: noteTexture("TÀI", "#e2553c", "#ffe08a"), side: THREE.DoubleSide, roughness: 0.55 }),
    new THREE.MeshStandardMaterial({ map: noteTexture("PHÁT", "#f7e3a1", "#b3261a"), side: THREE.DoubleSide, roughness: 0.55 }),
  ];
  const ingot = ingotGeometry();
  const coin = new THREE.CylinderGeometry(0.22, 0.22, 0.045, 24);
  const noteGeo = new THREE.PlaneGeometry(0.72, 0.36);
  const moneyItems = [];
  for (let i = 0; i < 42; i += 1) {
    const roll = i % 5;
    let mesh;
    if (roll < 3) mesh = new THREE.Mesh(noteGeo, noteMats[i % noteMats.length]);
    else if (roll === 3) mesh = new THREE.Mesh(ingot, goldMat);
    else mesh = new THREE.Mesh(coin, goldMat);
    mesh.castShadow = false;
    const holder = new THREE.Group();
    holder.add(mesh);
    money.add(holder);
    moneyItems.push({
      holder,
      speed: 0.55 + (i % 7) * 0.08,
      spin: 0.6 + (i % 5) * 0.25,
      phase: i * 0.7,
      x: ((i * 47) % 100) / 100 * 6.4 - 3.2,
      z: -1.4 + ((i * 13) % 10) * 0.22,
    });
  }

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(540, 960), 0.16, 0.42, 0.94);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const state = {
    phase: "start",
    burn: 0,
    flamePower: 0.42,
    paperY: 3.62,
  };

  function resize() {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function setPaper(shopName, situation) {
    setPaperTexture(paper, shopName, situation);
  }

  function setPhase(phase) {
    state.phase = phase;
    if (phase === "start") {
      state.burn = 0;
      state.flamePower = 0.42;
      state.paperY = 3.62;
      paper.visible = true;
      paper.material.uniforms.uBurn.value = 0;
      edgeFlame.visible = false;
      money.visible = false;
      coals.material.emissiveIntensity = 0.8;
    } else if (phase === "burn") {
      state.burn = 0;
      money.visible = false;
      paper.visible = true;
      edgeFlame.visible = true;
      coals.material.emissiveIntensity = 1.6;
    } else if (phase === "result") {
      state.burn = 1.15;
      paper.visible = false;
      edgeFlame.visible = false;
      money.visible = true;
      state.flamePower = 0.7;
      coals.material.emissiveIntensity = 1.25;
      moneyItems.forEach((item, index) => {
        item.holder.position.set(item.x, 1.2 + (index % 9) * 0.62, item.z);
        item.holder.scale.setScalar(0.52);
      });
    }
  }

  function setBurn(progress) {
    state.burn = progress;
    paper.material.uniforms.uBurn.value = Math.min(progress, 1.05);
    const lower = THREE.MathUtils.smoothstep(progress, 0, 0.22);
    state.paperY = THREE.MathUtils.lerp(3.62, 2.78, lower);
    state.flamePower = THREE.MathUtils.lerp(0.72, 1.28, Math.min(progress * 1.5, 1));
    if (progress >= 1.02) paper.visible = false;
  }

  function update(time, dt = 1 / 60) {
    const flicker = 0.92 + Math.sin(time * 9.0) * 0.05 + Math.sin(time * 17.0) * 0.03;
    updateFlameCluster(flame, time, state.flamePower * flicker * 0.82, 0.62 + state.flamePower * 0.78);
    embers.material.uniforms.uTime.value = time;
    embers.material.uniforms.uRise.value = 0.7 + state.flamePower * 0.5;
    fireLight.intensity = 10 + state.flamePower * 22 * flicker;
    fireLight.position.y = 1.5 + state.flamePower * 0.6;

    paperGroup.position.y = state.paperY + Math.sin(time * 1.4) * 0.015;
    paperGroup.rotation.z = 0.03 + Math.sin(time * 0.8) * 0.012;
    paper.material.uniforms.uTime.value = time;

    if (edgeFlame.visible && paper.visible) {
      const burnY = state.paperY - 1.11 + Math.min(state.burn, 1) * 2.22;
      edgeFlame.position.set(paperGroup.position.x, burnY - 0.02, paperGroup.position.z + 0.08);
      updateFlameCluster(edgeFlame, time + 1.7, 0.95 + state.flamePower * 0.2, 0.7 + state.burn * 0.25);
    }

    lanterns.forEach((lantern, index) => {
      lantern.rotation.z = Math.sin(time * 0.7 + index) * 0.05;
      lantern.position.y += 0;
    });

    if (money.visible) {
      moneyItems.forEach((item) => {
        item.holder.position.y -= item.speed * dt * 1.7;
        item.holder.position.x = item.x + Math.sin(time * 0.8 + item.phase) * 0.25;
        item.holder.rotation.x += item.spin * dt * 1.4;
        item.holder.rotation.y += item.spin * dt * 1.1;
        if (item.holder.position.y < -0.2) item.holder.position.y = 7.4 + Math.random() * 1.2;
      });
    }
  }

  function render() {
    composer.render();
  }

  resize();

  return {
    renderer,
    camera,
    resize,
    setPaper,
    setPhase,
    setBurn,
    update,
    render,
    getPhase: () => state.phase,
  };
}
