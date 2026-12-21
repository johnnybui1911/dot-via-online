import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { noiseGLSL } from "./canvas-kit.js";
import { lerp } from "../../util.js";

export const FIRE_Y = 2.02; // top of the coals, where the flames start

// Image-based light for gold, lacquer and bronze: a dim night sky with a few soft boxes.
function buildEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const s = new THREE.Scene();
  s.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(60, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: "varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }",
        fragmentShader: `varying vec3 p; void main(){
          vec3 top = vec3(.02,.025,.06), hor = vec3(.09,.035,.025), bot = vec3(.012,.006,.005);
          vec3 c = p.y > 0. ? mix(hor, top, pow(max(p.y, 0.),.6)) : mix(hor, bot, pow(max(-p.y, 0.),.5));
          gl_FragColor = vec4(c,1.); }`,
      }),
    ),
  );
  const panel = (w, h, pos, rgb) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }));
    m.material.color.setRGB(...rgb);
    m.position.set(...pos);
    m.lookAt(0, 1.5, 0);
    s.add(m);
  };
  panel(16, 10, [-22, 34, 24], [5, 6.5, 10]); // cool moon softbox
  panel(8, 8, [-34, 5, 2], [4.5, 2, 0.6]); // warm lamp left
  panel(8, 8, [34, 5, 2], [4.5, 2, 0.6]); // warm lamp right
  panel(26, 18, [0, 14, -48], [2.6, 0.5, 0.15]); // vermilion sun glow behind the gate
  panel(34, 34, [0, 52, 0], [1.6, 1.15, 0.8]); // dim warm overhead
  panel(6, 3, [6, 3, 40], [3, 2.2, 1.4]); // faint fill from the viewer side
  const target = pmrem.fromScene(s, 0.03);
  s.traverse((obj) => {
    obj.geometry?.dispose();
    obj.material?.dispose();
  });
  pmrem.dispose();
  return target;
}

// The lacquered temple courtyard: sky, floor and mirror, gate, walls, trees, stone lanterns and the
// bronze burner. Returns the handles the per-frame mood needs.
export function createWorld({ scene, renderer, rnd, kit, shared, profile }) {
  const { canvasTex, speckle, blobs } = kit;
  const { softDot, goldRough } = shared;
  const dummy = new THREE.Object3D();

  scene.fog = new THREE.FogExp2("#0d0606", 0.017);
  const fogNight = new THREE.Color("#10090d");
  const fogGold = new THREE.Color("#8a4a1a");

  const envTarget = buildEnvironment(renderer);
  const envTex = envTarget.texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.3;

  // ---------- sky, stars, sun disc, hills ----------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { glow: { value: 0 } },
    vertexShader: "varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `varying vec3 vp; uniform float glow;
      void main(){ float h = normalize(vp).y;
        vec3 top = mix(vec3(.012,.012,.03), vec3(.16,.05,.03), glow);
        vec3 mid = mix(vec3(.05,.022,.03), vec3(.62,.2,.06), glow);
        vec3 hor = mix(vec3(.11,.03,.025), vec3(1.05,.46,.12), glow);
        float t = clamp(h,0.,1.);
        vec3 c = mix(hor, mid, smoothstep(0.,.22,t)); c = mix(c, top, smoothstep(.12,.8,t));
        gl_FragColor = vec4(c,1.); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), skyMat));

  const stars = (() => {
    const n = 700;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const e = Math.asin(0.12 + rnd() * 0.88);
      pos.set([Math.cos(a) * Math.cos(e) * 300, Math.sin(e) * 300, Math.sin(a) * Math.cos(e) * 300], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(
      g,
      new THREE.PointsMaterial({ color: "#f3dca8", size: 1.5, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    scene.add(points);
    return points;
  })();

  const sunPos = new THREE.Vector3(0, 74, -222);
  const sunMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { bright: { value: 0.4 }, glow: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `${noiseGLSL} varying vec2 vUv; uniform float bright, glow;
      void main(){
        vec2 p = (vUv-.5)*2.; float d = length(p);
        float disc = smoothstep(1., .985, d);
        float limb = pow(max(1.-d*d, 0.), .35);
        float mott = fbm(p*3.2+3.) * .5 + fbm(p*9.) * .22;
        vec3 verm = vec3(.9,.13,.05), gold = vec3(1.,.55,.14);
        vec3 col = mix(verm, gold, glow*.75) * (.55 + .5*limb) * (.8 + mott*.5);
        float halo = exp(-max(d-.9,0.)*3.2) * (1.-disc) * .2;
        vec3 outc = col*disc*bright + mix(vec3(.8,.12,.05), vec3(1.,.5,.15), glow)*halo*bright;
        float a = clamp(disc + halo, 0., 1.);
        gl_FragColor = vec4(outc, a);
      }`,
  });
  const sun = new THREE.Mesh(new THREE.PlaneGeometry(96, 96), sunMat);
  sun.position.copy(sunPos);
  sun.lookAt(0, 3, 0);
  scene.add(sun);
  const sunHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: softDot, color: "#ff4a1a", transparent: true, opacity: 0.05, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  sunHalo.position.copy(sunPos).multiplyScalar(0.99);
  sunHalo.scale.setScalar(300);
  scene.add(sunHalo);

  const hills = [];
  function hillRing(radius, base, amp, f, tint, ph) {
    const seg = 120;
    const pos = [];
    const col = [];
    const idx = [];
    const top = new THREE.Color(tint);
    const bot = new THREE.Color("#150808");
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const hh = base + amp * (0.55 * Math.sin(a * f + ph) + 0.3 * Math.sin(a * f * 2.3 + ph * 2) + 0.15 * Math.sin(a * f * 5.1)) + rnd() * 1.2;
      pos.push(Math.cos(a) * radius, -4, Math.sin(a) * radius, Math.cos(a) * radius, hh, Math.sin(a) * radius);
      col.push(bot.r, bot.g, bot.b, top.r, top.g, top.b);
      if (i < seg) {
        const k = i * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
    scene.add(m);
    hills.push(m);
  }
  hillRing(250, 20, 12, 4, "#2a1216", 1);
  hillRing(215, 14, 9, 6, "#1b0c0e", 3);
  hillRing(185, 9, 6, 9, "#100607", 5);

  // gold cloud scrolls (lacquer motif), faint at night
  const cloudTex = canvasTex(256, 128, (ctx) => {
    ctx.strokeStyle = "#f2c14e";
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    const swirl = (x, y, r, dir) => {
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 3.2; a += 0.08) {
        const rr = r * (1 - a / (Math.PI * 3.6));
        const px = x + Math.cos(a * dir) * rr;
        const py = y + Math.sin(a * dir) * rr;
        if (a) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.stroke();
    };
    swirl(72, 60, 44, 1);
    swirl(176, 66, 36, -1);
    ctx.beginPath();
    ctx.moveTo(24, 110);
    ctx.bezierCurveTo(80, 96, 150, 120, 232, 106);
    ctx.stroke();
  });
  const clouds = [
    [-90, 52, -190, 60],
    [96, 70, -185, 68],
    [-185, 80, -50, 56],
    [188, 50, -40, 50],
    [-40, 112, -190, 76],
    [150, 96, 90, 62],
  ].map(([x, y, z, sc]) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.05, fog: false, depthWrite: false }));
    sp.position.set(x, y, z);
    sp.scale.set(sc, sc / 2, 1);
    scene.add(sp);
    return sp;
  });

  // ---------- procedural material textures ----------
  function woodSet(w, h, base, hi, lo, wearBottom) {
    const map = canvasTex(w, h, (ctx) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, w, h, 14, 60, 200, "30,4,2", 0.3);
      for (let i = 0; i < 320; i++) {
        const x = rnd() * w;
        const a = 0.05 + rnd() * 0.16;
        ctx.strokeStyle = rnd() < 0.55 ? `rgba(${lo},${a})` : `rgba(${hi},${a * 0.8})`;
        ctx.lineWidth = 0.6 + rnd() * 2.4;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        for (let y = 0; y <= h; y += 48) ctx.lineTo(x + Math.sin(y * 0.011 + i) * 3 + (rnd() - 0.5) * 1.2, y);
        ctx.stroke();
      }
      for (let i = 0; i < 6; i++) { // hairline cracks
        let x = rnd() * w;
        let y = rnd() * h;
        ctx.strokeStyle = "rgba(20,3,1,.55)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 10; k++) {
          x += (rnd() - 0.5) * 6;
          y += 8 + rnd() * 18;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      if (wearBottom) {
        const g = ctx.createLinearGradient(0, h, 0, h * 0.78);
        g.addColorStop(0, "rgba(42,18,10,.85)");
        g.addColorStop(1, "rgba(42,18,10,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, h * 0.78, w, h * 0.22);
        blobs(ctx, w, h, 22, 14, 46, "60,28,16", 0.5);
      }
      blobs(ctx, w, h, 16, 8, 30, "255,140,90", 0.07); // sheen variation
    });
    const rough = canvasTex(
      w,
      h,
      (ctx) => {
        ctx.fillStyle = "rgb(70,70,70)";
        ctx.fillRect(0, 0, w, h);
        blobs(ctx, w, h, 26, 20, 90, "180,180,180", 0.45);
        if (wearBottom) {
          const g = ctx.createLinearGradient(0, h, 0, h * 0.75);
          g.addColorStop(0, "rgba(235,235,235,.95)");
          g.addColorStop(1, "rgba(235,235,235,0)");
          ctx.fillStyle = g;
          ctx.fillRect(0, h * 0.75, w, h * 0.25);
        }
      },
      { srgb: false },
    );
    const bump = canvasTex(
      w,
      h,
      (ctx) => {
        ctx.fillStyle = "rgb(128,128,128)";
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 240; i++) {
          const x = rnd() * w;
          ctx.strokeStyle = rnd() < 0.5 ? "rgba(60,60,60,.5)" : "rgba(210,210,210,.4)";
          ctx.lineWidth = 0.8 + rnd() * 1.8;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          for (let y = 0; y <= h; y += 48) ctx.lineTo(x + Math.sin(y * 0.011 + i) * 3, y);
          ctx.stroke();
        }
      },
      { srgb: false },
    );
    return { map, rough, bump };
  }
  const pillarTex = woodSet(512, 1024, "#a3261a", "232,92,60", "40,5,2", true);
  const beamTex = woodSet(512, 512, "#8e1f15", "232,92,60", "40,5,2", false);

  function tileSet() {
    const draw = (ctx, w, h, mode) => {
      const cols = 4;
      const rows = 4;
      const cw = w / cols;
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw;
          const y = r * rh;
          const tone = rnd();
          for (let i = 0; i < cw; i++) {
            const u = i / cw;
            const bulge = Math.sin(u * Math.PI);
            if (mode === "map") {
              const l = 7 + bulge * 34 + tone * 8;
              ctx.fillStyle = `hsl(${8 + tone * 16}, ${26 + tone * 14}%, ${l}%)`;
            } else ctx.fillStyle = `rgb(${Math.round(40 + bulge * 190)},0,0)`;
            ctx.fillRect(x + i, y, 1.2, rh);
          }
          const g = ctx.createLinearGradient(0, y, 0, y + rh); // overlap shadow at the row's lower edge
          g.addColorStop(0, "rgba(0,0,0,0)");
          g.addColorStop(0.7, "rgba(0,0,0,.05)");
          g.addColorStop(1, mode === "map" ? "rgba(0,0,0,.55)" : "rgba(0,0,0,.65)");
          ctx.fillStyle = g;
          ctx.fillRect(x, y, cw, rh);
        }
      }
    };
    const map = canvasTex(
      256,
      256,
      (ctx, w, h) => {
        draw(ctx, w, h, "map");
        blobs(ctx, w, h, 30, 6, 22, "52,70,40", 0.28); // moss
        blobs(ctx, w, h, 16, 10, 40, "200,190,170", 0.08); // lime wash
        speckle(ctx, w, h, 160, ["#0c0605", "#5a3a30"], 0.8, 4, 0.4);
      },
      { repeat: [1, 1] },
    );
    const bump = canvasTex(
      256,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
        draw(ctx, w, h, "bump");
      },
      { srgb: false, repeat: [1, 1] },
    );
    return { map, bump };
  }
  const tileTex = tileSet();

  const plasterTex = canvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = "#5a2418";
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, w, h, 34, 40, 140, "30,10,6", 0.35);
      blobs(ctx, w, h, 28, 30, 110, "150,90,60", 0.14);
      speckle(ctx, w, h, 900, ["#3a1008", "#7a3a28", "#2a0a06"], 0.6, 3, 0.35);
      for (let i = 0; i < 5; i++) {
        let x = rnd() * w;
        let y = rnd() * h;
        ctx.strokeStyle = "rgba(15,5,3,.5)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 14; k++) {
          x += (rnd() - 0.5) * 22;
          y += (rnd() - 0.2) * 20;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    },
    { repeat: [0.33, 0.33] },
  );
  const plasterBump = canvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, 1200, ["#303030", "#d0d0d0"], 0.6, 3, 0.45);
      blobs(ctx, w, h, 20, 20, 60, "40,40,40", 0.3);
    },
    { srgb: false, repeat: [1.1, 1.1] },
  );

  const stoneTex = canvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = "#6b6358";
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, w, h, 40, 30, 120, "40,36,30", 0.35);
      blobs(ctx, w, h, 22, 20, 70, "130,120,100", 0.22);
      blobs(ctx, w, h, 26, 10, 40, "52,78,40", 0.34); // moss
      speckle(ctx, w, h, 1400, ["#2a2620", "#8a8070", "#4a463e"], 0.5, 2.8, 0.45);
    },
    { repeat: [1, 1] },
  );
  const stoneBump = canvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, 1500, ["#303030", "#d8d8d8"], 0.6, 3.5, 0.5);
      blobs(ctx, w, h, 30, 14, 50, "50,50,50", 0.3);
    },
    { srgb: false },
  );

  const floorRepeat = [160 / 3, 160 / 3];
  const floorSet = (() => {
    // two by two slabs of 1.5 m: one tile = 3 m
    const slab = (ctx, x, y, s, mode) => {
      const t = rnd();
      ctx.fillStyle = mode === "map" ? `hsl(${8 + t * 14}, ${14 + t * 14}%, ${6.5 + t * 5}%)` : `rgb(${Math.round(70 + t * 80)},0,0)`;
      ctx.fillRect(x, y, s, s);
    };
    const map = canvasTex(
      1024,
      1024,
      (ctx, w, h) => {
        ctx.fillStyle = "#050202";
        ctx.fillRect(0, 0, w, h);
        const s = w / 2;
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) slab(ctx, i * s + 4, j * s + 4, s - 8, "map");
        blobs(ctx, w, h, 30, 40, 160, "60,28,20", 0.22); // lacquer colour drift
        blobs(ctx, w, h, 20, 20, 80, "0,0,0", 0.4);
        speckle(ctx, w, h, 500, ["#7a5a1c", "#c79a3a"], 0.5, 1.4, 0.55); // gold flecks sunk in the lacquer
        for (let i = 0; i < 40; i++) {
          ctx.strokeStyle = "rgba(200,150,70,.12)";
          ctx.lineWidth = 1;
          const x = rnd() * w;
          const y = rnd() * h;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + (rnd() - 0.5) * 70, y + (rnd() - 0.5) * 70);
          ctx.stroke();
        }
      },
      { repeat: floorRepeat },
    );
    const rough = canvasTex(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = "rgb(120,120,120)";
        ctx.fillRect(0, 0, w, h);
        blobs(ctx, w, h, 14, 40, 140, "30,30,30", 0.7); // wet patches
        blobs(ctx, w, h, 30, 10, 50, "235,235,235", 0.35); // dry scuffs
        ctx.fillStyle = "rgb(240,240,240)";
        ctx.fillRect(0, 0, w, 3);
        ctx.fillRect(0, 0, 3, h);
        ctx.fillRect(w / 2 - 2, 0, 3, h);
        ctx.fillRect(0, h / 2 - 2, w, 3);
      },
      { srgb: false, repeat: floorRepeat },
    );
    const bump = canvasTex(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = "rgb(150,150,150)";
        ctx.fillRect(0, 0, w, h);
        blobs(ctx, w, h, 30, 30, 120, "90,90,90", 0.5);
        blobs(ctx, w, h, 30, 30, 120, "220,220,220", 0.35);
        ctx.fillStyle = "rgb(20,20,20)";
        ctx.fillRect(0, 0, w, 4);
        ctx.fillRect(0, 0, 4, h);
        ctx.fillRect(w / 2 - 2, 0, 4, h);
        ctx.fillRect(0, h / 2 - 2, w, 4);
        speckle(ctx, w, h, 600, ["#606060", "#b0b0b0"], 0.5, 2, 0.4);
      },
      { srgb: false, repeat: floorRepeat },
    );
    return { map, rough, bump };
  })();

  const goldBump = canvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "rgb(128,128,128)";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 90; i++) {
        ctx.strokeStyle = rnd() < 0.5 ? "rgba(40,40,40,.5)" : "rgba(220,220,220,.4)";
        ctx.lineWidth = 1;
        const x = rnd() * w;
        const y = rnd() * h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 50, y + (rnd() - 0.5) * 50);
        ctx.stroke();
      }
      blobs(ctx, w, h, 30, 10, 40, "90,90,90", 0.4);
    },
    { srgb: false, repeat: [2, 2] },
  );

  const bronzeSet = (() => {
    const map = canvasTex(
      512,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "#6e4a1e";
        ctx.fillRect(0, 0, w, h);
        blobs(ctx, w, h, 40, 20, 80, "30,16,6", 0.45);
        blobs(ctx, w, h, 36, 10, 46, "170,120,50", 0.3);
        blobs(ctx, w, h, 34, 8, 40, "50,120,98", 0.5); // verdigris
        blobs(ctx, w, h, 20, 14, 60, "40,90,80", 0.35);
        speckle(ctx, w, h, 700, ["#2a5a4a", "#3a2a14", "#b8884a"], 0.6, 2.6, 0.5);
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, "rgba(60,130,110,.0)");
        g.addColorStop(0.6, "rgba(60,130,110,.0)");
        g.addColorStop(1, "rgba(70,140,120,.35)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      },
      { repeat: [1, 1] },
    );
    const rough = canvasTex(
      512,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "rgb(95,95,95)";
        ctx.fillRect(0, 0, w, h);
        blobs(ctx, w, h, 40, 10, 50, "200,200,200", 0.55);
        blobs(ctx, w, h, 30, 8, 30, "30,30,30", 0.4);
      },
      { srgb: false },
    );
    const metal = canvasTex(
      512,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "rgb(235,235,235)";
        ctx.fillRect(0, 0, w, h);
        blobs(ctx, w, h, 34, 8, 40, "60,60,60", 0.8);
      },
      { srgb: false },
    );
    const bump = canvasTex(
      512,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "rgb(128,128,128)";
        ctx.fillRect(0, 0, w, h);
        speckle(ctx, w, h, 900, ["#404040", "#d0d0d0"], 0.6, 3, 0.5);
        blobs(ctx, w, h, 30, 10, 50, "70,70,70", 0.4);
      },
      { srgb: false },
    );
    return { map, rough, metal, bump };
  })();

  // ---------- materials ----------
  const M = {
    pillar: new THREE.MeshPhysicalMaterial({ color: "#ffffff", map: pillarTex.map, roughnessMap: pillarTex.rough, roughness: 1, bumpMap: pillarTex.bump, bumpScale: 0.6, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1 }),
    beam: new THREE.MeshPhysicalMaterial({ color: "#ffffff", map: beamTex.map, roughnessMap: beamTex.rough, roughness: 1, bumpMap: beamTex.bump, bumpScale: 0.5, clearcoat: 1, clearcoatRoughness: 0.15 }),
    plaster: new THREE.MeshStandardMaterial({ color: "#ffffff", map: plasterTex, bumpMap: plasterBump, bumpScale: 1.2, roughness: 0.92 }),
    roof: new THREE.MeshStandardMaterial({ color: "#ffffff", map: tileTex.map, bumpMap: tileTex.bump, bumpScale: 7, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide }),
    stone: new THREE.MeshStandardMaterial({ color: "#ffffff", map: stoneTex, bumpMap: stoneBump, bumpScale: 1.5, roughness: 0.88 }),
    gold: new THREE.MeshStandardMaterial({ color: "#e0aa3c", metalness: 1, roughness: 1, roughnessMap: goldRough, bumpMap: goldBump, bumpScale: 0.1, envMapIntensity: 1.5 }),
    bronze: new THREE.MeshStandardMaterial({ color: "#ffffff", map: bronzeSet.map, roughnessMap: bronzeSet.rough, metalnessMap: bronzeSet.metal, bumpMap: bronzeSet.bump, bumpScale: 1.2, metalness: 1, roughness: 1, envMapIntensity: 1.3, side: THREE.DoubleSide }),
    lampStone: new THREE.MeshStandardMaterial({ color: "#2a1a0c", emissive: "#ffb04a", emissiveIntensity: 0.05, roughness: 0.8 }),
  };
  const shadowed = (m, cast = true) => {
    m.castShadow = cast;
    m.receiveShadow = true;
    return m;
  };
  const box = (parent, w, h, d, mat, x, y, z) => {
    const m = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // ---------- floor: wet lacquered stone ----------
  const floorMat = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    map: floorSet.map,
    roughnessMap: floorSet.rough,
    roughness: 0.9,
    bumpMap: floorSet.bump,
    bumpScale: 0.8,
    metalness: 0.0,
    clearcoat: 0.5,
    clearcoatRoughness: 0.3,
    envMap: envTex,
    envMapIntensity: 0.5,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const mirrorShader = {
    name: "LacquerFloorReflector",
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 }, strength: { value: 1 } },
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
      void main(){ vUv = textureMatrix * vec4(position,1.); vW = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `${noiseGLSL}
      uniform vec3 color; uniform sampler2D tDiffuse; uniform float time, strength; varying vec4 vUv; varying vec3 vW;
      void main(){
        vec3 V = cameraPosition - vW; float dist = length(V); vec3 Vn = V/dist;
        float fres = pow(1. - clamp(Vn.y,0.,1.), 3.);
        float F = mix(.05, 1., fres);
        float wet = smoothstep(.42,.7, fbm(vW.xz*.16+3.));
        vec2 g = fract((vW.xz+100.)/1.5); vec2 e = min(g,1.-g); float joint = smoothstep(.0,.014,e.x)*smoothstep(.0,.014,e.y);
        vec2 wave = vec2(fbm(vW.xz*1.1+time*.015), fbm(vW.xz*1.1+9.1)) - .5;
        vec2 uv = vUv.xy / vUv.w + wave * (.006 + .01*wet);
        float r = (.0012 + .004*(1.-wet)) * (1. + dist*.06);
        vec3 acc = vec3(0.);
        for(int i=0;i<8;i++){ float a = float(i)*2.39996; float rr = sqrt((float(i)+.5)/8.)*r; acc += texture2D(tDiffuse, clamp(uv + vec2(cos(a),sin(a))*rr*vec2(.6,1.), .002, .998)).rgb; }
        acc /= 8.;
        float fade = exp(-dist*.045) * (.12 + .88*wet);
        vec3 refl = acc * color * F * fade * joint * strength;
        gl_FragColor = vec4(refl, 1.);
      }`,
  };
  const mirror = new Reflector(new THREE.PlaneGeometry(200, 200), {
    textureWidth: profile.reflect,
    textureHeight: profile.reflect,
    color: 0xffffff,
    clipBias: 0.003,
    multisample: profile.msaa ? 2 : 0,
    shader: mirrorShader,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = 0.006;
  Object.assign(mirror.material, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  mirror.renderOrder = -1;
  scene.add(mirror);
  const mirrorUniforms = mirror.material.uniforms;

  // ---------- roofs, brackets, gate ----------
  function hipRoof(w, d, h, ridge, lift, uvs = [1, 1]) {
    const nu = 40;
    const nv = 20;
    const pos = [];
    const uv = [];
    const idx = [];
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const u = -1 + (2 * i) / nu;
        const v = -1 + (2 * j) / nv;
        const ru = Math.max(0, (Math.abs(u) - ridge) / (1 - ridge));
        const r = Math.max(Math.abs(v), ru);
        const corner = Math.pow(Math.min(ru, Math.abs(v)), 1.5) * r * r * r;
        pos.push((u * w) / 2, h * Math.pow(1 - r, 1.45) + lift * corner, (v * d) / 2);
        uv.push((i / nu) * uvs[0], (j / nv) * uvs[1]);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        const b = a + 1;
        const c = a + nu + 1;
        const e = c + 1;
        idx.push(a, c, b, b, c, e);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  // A horn that curls up from a hip corner, built from tapered segments.
  function horn(parent, x, y, z, sx, sz, scale = 1) {
    const pts = [[0, 0, 0], [0.1, 0.16, 0.1], [0.26, 0.44, 0.26], [0.5, 0.66, 0.5], [0.78, 0.74, 0.78]].map(
      ([a, b, c]) => new THREE.Vector3(sx * a * scale, b * scale, sz * c * scale),
    );
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = a.distanceTo(b);
      const seg = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.055 * (1 - (i + 1) / 5.5) * scale + 0.01, 0.07 * (1 - i / 5.5) * scale + 0.01, len, 8), M.gold));
      seg.position.copy(a).add(b).multiplyScalar(0.5).add(new THREE.Vector3(x, y, z));
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      parent.add(seg);
    }
  }
  function roof(parent, x, y, z, w, d, h, ridge, lift) {
    const m = shadowed(new THREE.Mesh(hipRoof(w, d, h, ridge, lift, [w * 1.1, d * 1.1]), M.roof));
    m.position.set(x, y, z);
    parent.add(m);
    box(parent, w * 0.92, 0.2, d * 0.9, M.beam, x, y - 0.12, z); // fascia beam
    box(parent, w * 0.93, 0.045, d * 0.91, M.gold, x, y - 0.015, z); // gilded fascia trim
    const rl = w * ridge;
    box(parent, rl + 0.2, 0.18, 0.26, M.roof, x, y + h + 0.03, z); // ridge capping
    box(parent, rl + 0.26, 0.04, 0.3, M.gold, x, y + h + 0.13, z);
    for (const s of [-1, 1]) { // kìm fishtail finials
      const f = shadowed(new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.62, 8), M.gold));
      f.position.set(x + (s * (rl + 0.2)) / 2, y + h + 0.38, z);
      f.rotation.z = -s * 0.45;
      parent.add(f);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) horn(parent, x + (sx * w) / 2, y + lift, z + (sz * d) / 2, sx, sz, 0.8 + w * 0.04);
    // rafter ends and brackets beneath the front and back eaves
    const n = Math.max(6, Math.round(w / 0.32));
    const rafters = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 0.5), M.beam, n * 2);
    let k = 0;
    for (const sz of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        dummy.position.set(x - (w * 0.88) / 2 + ((i + 0.5) / n) * w * 0.88, y - 0.28, z + sz * (d * 0.45 - 0.05));
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        rafters.setMatrixAt(k++, dummy.matrix);
      }
    }
    rafters.castShadow = rafters.receiveShadow = true;
    parent.add(rafters);
    const nb = Math.max(2, Math.round(w / 1.3));
    for (const sz of [-1, 1]) {
      for (let i = 0; i < nb; i++) {
        const bx = x - (w * 0.8) / 2 + ((i + 0.5) / nb) * w * 0.8;
        const bz = z + sz * (d * 0.45 - 0.2);
        box(parent, 0.26, 0.2, 0.26, M.beam, bx, y - 0.46, bz);
        box(parent, 0.62, 0.1, 0.18, M.pillar, bx, y - 0.34, bz);
        box(parent, 0.3, 0.04, 0.2, M.gold, bx, y - 0.28, bz);
      }
    }
  }

  const gate = new THREE.Group();
  gate.position.set(0, 0, -9.5);
  scene.add(gate);
  const signBoard = () => {
    const draw = (ctx, w, h, glowOnly) => {
      ctx.fillStyle = glowOnly ? "#000" : "#9a1a10";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = glowOnly ? "#e6b450" : "#e0aa3c";
      ctx.lineWidth = 7;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.fillStyle = glowOnly ? "#e6b450" : "#e8bd58";
      ctx.font = '700 72px Lora, "Be Vietnam Pro", serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("CẦU TÀI LỘC", w / 2, h / 2 + 4);
      if (!glowOnly) speckle(ctx, w, h, 400, ["#3a0a05", "#d86a48"], 0.6, 3, 0.15);
    };
    return {
      map: canvasTex(512, 168, (c, w, h) => draw(c, w, h, false), { text: true }),
      glow: canvasTex(512, 168, (c, w, h) => draw(c, w, h, true), { text: true }),
    };
  };
  const signTex = signBoard();
  const signMat = new THREE.MeshPhysicalMaterial({ map: signTex.map, emissiveMap: signTex.glow, emissive: "#ffffff", emissiveIntensity: 0, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.15 });
  const lanternMats = [];
  function hangingLantern(parent, x, y, z) {
    const g = new THREE.Group();
    const tex = canvasTex(256, 128, (ctx, w, h) => {
      ctx.fillStyle = "#b8180d";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = "rgba(60,4,0,.55)";
        ctx.fillRect((i / 16) * w - 1.5, 0, 3, h);
      }
      blobs(ctx, w, h, 12, 10, 30, "255,120,60", 0.14);
    });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: "#ff5a22", emissiveIntensity: 0.05, roughness: 0.55, side: THREE.DoubleSide });
    lanternMats.push(mat);
    const prof = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      prof.push(new THREE.Vector2(0.06 + 0.3 * Math.pow(Math.sin(t * Math.PI), 0.7), (t - 0.5) * 0.74));
    }
    g.add(shadowed(new THREE.Mesh(new THREE.LatheGeometry(prof, 24), mat), false));
    for (const s of [-1, 1]) {
      const cap = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.07, 16), M.gold), false);
      cap.position.y = s * 0.39;
      g.add(cap);
    }
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.07, 0.34, 8), M.pillar);
    tassel.position.y = -0.58;
    g.add(tassel);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 6), M.beam);
    cord.position.y = 0.66;
    g.add(cord);
    g.position.set(x, y, z);
    parent.add(g);
  }
  let gateInner;
  {
    const s = new THREE.Shape();
    [[-6.4, 0], [6.4, 0], [6.4, 4], [2.7, 4], [2.7, 5.5], [-2.7, 5.5], [-2.7, 4], [-6.4, 4]].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    const arch = (x, w, h) => {
      const p = new THREE.Path();
      p.moveTo(x - w / 2, 0.06);
      p.lineTo(x - w / 2, h - w / 2);
      p.absarc(x, h - w / 2, w / 2, Math.PI, 0, true);
      p.lineTo(x + w / 2, 0.06);
      p.closePath();
      s.holes.push(p);
    };
    arch(0, 2.4, 3.7);
    arch(-4.4, 1.6, 2.8);
    arch(4.4, 1.6, 2.8);
    const wall = shadowed(new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 1.3, bevelEnabled: false, curveSegments: 24 }), M.plaster));
    wall.position.z = -0.65;
    gate.add(wall);
    for (const x of [-6.4, -2.7, 2.7, 6.4]) {
      const tall = Math.abs(x) < 3;
      const ph = tall ? 5.9 : 4.5;
      box(gate, 0.75, ph, 1.6, M.pillar, x, ph / 2, 0);
      box(gate, 1.0, 0.3, 1.85, M.stone, x, 0.15, 0); // stone footing
      box(gate, 0.8, 0.07, 1.65, M.gold, x, 0.58, 0); // gilded bands
      box(gate, 0.8, 0.07, 1.65, M.gold, x, ph - 0.5, 0);
      box(gate, 1.0, 0.2, 1.85, M.beam, x, ph + 0.05, 0);
      box(gate, 1.04, 0.05, 1.9, M.gold, x, ph + 0.17, 0);
      const bud = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 14), M.beam)); // lotus bud
      bud.scale.y = 1.5;
      bud.position.set(x, ph + 0.5, 0);
      gate.add(bud);
      const petals = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.2, 0.14, 12), M.gold));
      petals.position.set(x, ph + 0.27, 0);
      gate.add(petals);
    }
    roof(gate, -4.55, 4.15, 0, 4.6, 3.2, 1.2, 0.45, 0.55);
    roof(gate, 4.55, 4.15, 0, 4.6, 3.2, 1.2, 0.45, 0.55);
    roof(gate, 0, 5.75, 0, 7, 3.8, 1.3, 0.5, 0.7);
    box(gate, 3.4, 1.3, 1.5, M.plaster, 0, 7.2, 0);
    box(gate, 3.5, 0.1, 1.6, M.gold, 0, 6.6, 0);
    roof(gate, 0, 7.85, 0, 5.2, 3.2, 1.5, 0.42, 0.75);
    const sign = shadowed(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.8, 0.12), signMat), false);
    sign.position.set(0, 4.65, 0.76);
    gate.add(sign);
    box(gate, 2.52, 0.06, 0.16, M.gold, 0, 5.07, 0.76);
    box(gate, 2.52, 0.06, 0.16, M.gold, 0, 4.23, 0.76);
    gateInner = new THREE.Mesh(new THREE.PlaneGeometry(13, 5), new THREE.MeshBasicMaterial({ color: "#ffb45a", transparent: true, opacity: 0, fog: false, depthWrite: false }));
    gateInner.position.set(0, 2.4, -1.4);
    gate.add(gateInner);
    for (const [x, w] of [[0, 2.8], [-4.4, 2], [4.4, 2]]) box(gate, w, 0.16, 1.5, M.stone, x, 0.08, 0);
    [[14.4, 0.18, 3.4, 0.09, 1.2], [13.6, 0.18, 2.6, 0.27, 0.9], [12.8, 0.18, 2.0, 0.45, 0.8]].forEach(([w, h, d, y, z]) => box(gate, w, h, d, M.stone, 0, y, z));
    for (const x of [-1.9, 1.9]) hangingLantern(gate, x, 3.55, 0.95);
  }
  // enclosure walls with tiled caps
  for (const [x, z, w, d] of [[-13.5, -9.5, 14, 0.7], [13.5, -9.5, 14, 0.7], [-20.4, 2.5, 0.7, 24.5], [20.4, 2.5, 0.7, 24.5]]) {
    box(scene, w, 2.6, d, M.plaster, x, 1.3, z);
    const cap = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.26, d + 0.5), M.roof));
    cap.position.set(x, 2.73, z);
    scene.add(cap);
    box(scene, w + 0.12, 0.08, d + 0.3, M.gold, x, 2.57, z);
  }

  // ---------- trees: frangipani with tapered limbs and instanced leaves ----------
  const barkTex = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#2a1c14";
    ctx.fillRect(0, 0, w, h);
    blobs(ctx, w, h, 30, 20, 60, "70,60,50", 0.25);
    for (let i = 0; i < 120; i++) {
      ctx.strokeStyle = rnd() < 0.5 ? "rgba(10,6,4,.6)" : "rgba(120,100,80,.3)";
      ctx.lineWidth = 1 + rnd() * 3;
      const y = rnd() * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * 4);
      ctx.stroke();
    }
    blobs(ctx, w, h, 16, 10, 30, "70,92,60", 0.22);
  });
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, bumpMap: barkTex, bumpScale: 3, roughness: 0.95, color: "#8f857c" });
  const leafTex = canvasTex(128, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    ctx.moveTo(w / 2, h - 4);
    ctx.bezierCurveTo(w * 1.02, h * 0.7, w * 0.95, h * 0.2, w / 2, 4);
    ctx.bezierCurveTo(w * 0.05, h * 0.2, -w * 0.02, h * 0.7, w / 2, h - 4);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, "#2d4a22");
    g.addColorStop(0.5, "#46682f");
    g.addColorStop(1, "#243e1c");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "rgba(190,210,140,.55)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w / 2, h - 4);
    ctx.lineTo(w / 2, 10);
    ctx.stroke();
    ctx.strokeStyle = "rgba(10,30,8,.35)";
    ctx.lineWidth = 1.2;
    for (let i = 1; i < 14; i++) {
      const y = (i / 14) * h;
      ctx.beginPath();
      ctx.moveTo(w / 2, y);
      ctx.lineTo(w * 0.1, y - 16);
      ctx.moveTo(w / 2, y);
      ctx.lineTo(w * 0.9, y - 16);
      ctx.stroke();
    }
  });
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0, envMapIntensity: 1 });
  function taperedTube(curve, r0, r1, segs, radial) {
    const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
    const p = g.attributes.position;
    for (let i = 0; i <= segs; i++) {
      const c = curve.getPointAt(i / segs);
      const r = lerp(r0, r1, i / segs);
      for (let j = 0; j <= radial; j++) {
        const k = i * (radial + 1) + j;
        const v = new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)).sub(c).setLength(r).add(c);
        p.setXYZ(k, v.x, v.y, v.z);
      }
    }
    g.computeVertexNormals();
    return g;
  }
  function tree(x, z, s, rot) {
    const g = new THREE.Group();
    const trunkPts = [[0, 0, 0], [0.08, 1.1, 0.05], [-0.1, 2.2, 0.0], [0.15, 3.2, 0.1]].map(([a, b, c]) => new THREE.Vector3(a * s, b * s, c * s));
    const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
    const mk = (geo) => {
      const m = shadowed(new THREE.Mesh(geo, barkMat));
      g.add(m);
      return m;
    };
    mk(taperedTube(trunkCurve, 0.5 * s, 0.26 * s, 14, 10));
    const tips = [];
    const top = trunkPts[3];
    const branches = 6;
    for (let i = 0; i < branches; i++) {
      const a = (i / branches) * Math.PI * 2 + rnd() * 0.6;
      const up = 0.9 + rnd() * 0.8;
      const out = 1.5 + rnd() * 1.1;
      const p0 = top.clone().add(new THREE.Vector3(0, -rnd() * 0.5 * s, 0));
      const p1 = p0.clone().add(new THREE.Vector3(Math.cos(a) * out * 0.45 * s, up * 0.5 * s, Math.sin(a) * out * 0.45 * s));
      const p2 = p1.clone().add(new THREE.Vector3(Math.cos(a + 0.4) * out * 0.55 * s, up * 0.55 * s, Math.sin(a + 0.4) * out * 0.55 * s));
      const p3 = p2.clone().add(new THREE.Vector3(Math.cos(a + 0.2) * out * 0.4 * s, up * 0.3 * s, Math.sin(a + 0.2) * out * 0.4 * s));
      mk(taperedTube(new THREE.CatmullRomCurve3([p0, p1, p2, p3]), 0.15 * s, 0.045 * s, 10, 6));
      tips.push(p3, p2);
      const sub = new THREE.CatmullRomCurve3([
        p1,
        p1.clone().add(new THREE.Vector3(Math.cos(a - 0.9) * 0.7 * s, 0.6 * s, Math.sin(a - 0.9) * 0.7 * s)),
        p1.clone().add(new THREE.Vector3(Math.cos(a - 1.1) * 1.3 * s, 1.0 * s, Math.sin(a - 1.1) * 1.3 * s)),
      ]);
      mk(taperedTube(sub, 0.07 * s, 0.03 * s, 6, 5));
      tips.push(sub.getPointAt(1));
    }
    const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24 * s, 0.5 * s).translate(0, 0.25 * s, 0), leafMat, profile.leaves);
    for (let i = 0; i < profile.leaves; i++) {
      const t = tips[(rnd() * tips.length) | 0];
      dummy.position.set(t.x + (rnd() - 0.5) * 1.5 * s, t.y + (rnd() - 0.4) * 0.8 * s, t.z + (rnd() - 0.5) * 1.5 * s);
      dummy.rotation.set((rnd() - 0.5) * 2.2 + 0.8, rnd() * 6.28, (rnd() - 0.5) * 1.2);
      dummy.scale.setScalar(0.8 + rnd() * 0.6);
      dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);
      leaves.setColorAt(i, new THREE.Color().setHSL(0.24 + (rnd() - 0.5) * 0.05, 0.4 + rnd() * 0.2, 0.55 + rnd() * 0.4));
    }
    leaves.castShadow = false;
    leaves.receiveShadow = false;
    g.add(leaves);
    g.position.set(x, 0, z);
    g.rotation.y = rot;
    scene.add(g);
  }
  [[-12, -15, 1.5], [10, -16, 1.8], [-24, -4, 1.6], [25, 0, 1.4], [-25, 10, 1.3], [24, 12, 1.7], [-4, -19, 1.3], [-17, -12, 1.2]].forEach(([x, z, s], i) => tree(x, z, s, i * 1.3));

  // ---------- stone lanterns ----------
  for (let i = 0; i < 3; i++) {
    for (const sx of [-1, 1]) {
      const g = new THREE.Group();
      const add = (geo, mat, y) => {
        const m = shadowed(new THREE.Mesh(geo, mat));
        m.position.y = y;
        g.add(m);
        return m;
      };
      add(new THREE.CylinderGeometry(0.34, 0.4, 0.16, 8), M.stone, 0.08);
      add(new THREE.CylinderGeometry(0.2, 0.26, 0.12, 8), M.stone, 0.22);
      add(new THREE.CylinderGeometry(0.1, 0.13, 0.82, 8), M.stone, 0.69);
      add(new THREE.CylinderGeometry(0.3, 0.24, 0.1, 8), M.stone, 1.15);
      add(new THREE.CylinderGeometry(0.22, 0.22, 0.34, 8), M.stone, 1.37);
      for (let k = 0; k < 4; k++) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.2), M.lampStone);
        const a = (k / 4) * Math.PI * 2;
        w.position.set(Math.sin(a) * 0.222, 1.37, Math.cos(a) * 0.222);
        w.rotation.y = a;
        g.add(w);
      }
      const r = shadowed(new THREE.Mesh(hipRoof(0.95, 0.95, 0.34, 0.05, 0.12, [3, 3]), M.stone));
      r.position.y = 1.52;
      g.add(r);
      add(new THREE.SphereGeometry(0.075, 12, 10), M.stone, 1.9);
      g.position.set(sx * 4.2, 0, -5 + i * 4);
      g.rotation.y = rnd();
      scene.add(g);
    }
  }
  const lampLights = [[-4.2, 1.45, -1], [4.2, 1.45, -1], [0, 3.4, -8.4]].map((p) => {
    const l = new THREE.PointLight("#ffa040", 0, 18, 1.8);
    l.position.set(...p);
    scene.add(l);
    return l;
  });

  // ---------- bronze incense burner ----------
  let ashMaterial;
  {
    const burner = new THREE.Group();
    scene.add(burner);
    const base = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.62, 0.26, 8), M.stone));
    base.position.y = 0.13;
    burner.add(base);
    const mid = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.3, 0.24, 8), M.stone));
    mid.position.y = 0.38;
    burner.add(mid);
    const lotus = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.18, 0.06, 8), M.gold));
    lotus.position.y = 0.53;
    burner.add(lotus);
    const prof = [[0.02, 0.0], [0.4, 0.0], [0.64, 0.1], [0.82, 0.34], [0.88, 0.58], [0.84, 0.8], [0.7, 0.96], [0.62, 1.02], [0.64, 1.06], [0.84, 1.14], [0.86, 1.2], [0.76, 1.2], [0.66, 1.1], [0.52, 1.06]];
    const body = shadowed(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 48), M.bronze));
    body.position.y = 0.95;
    burner.add(body);
    for (const y of [1.28, 1.5]) {
      const band = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.87 - (y - 1.28) * 0.04, 0.025, 8, 48), M.gold));
      band.rotation.x = Math.PI / 2;
      band.position.y = y;
      burner.add(band);
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      const leg = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.07, 0.6, 12), M.bronze));
      leg.position.set(Math.cos(a) * 0.6, 0.82, Math.sin(a) * 0.6);
      leg.rotation.z = Math.cos(a) * 0.3;
      leg.rotation.x = -Math.sin(a) * 0.3;
      burner.add(leg);
    }
    for (const s of [-1, 1]) {
      const h = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 10, 24, Math.PI), M.bronze));
      h.position.set(s * 0.84, 2.14, 0);
      burner.add(h);
    }
    const ashTex = canvasTex(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#1c1612";
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, w, h, 40, 6, 24, "70,60,50", 0.5);
      speckle(ctx, w, h, 300, ["#0a0806", "#4a4038"], 1, 4, 0.5);
    });
    const emTex = canvasTex(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        ctx.strokeStyle = `rgba(255,${(80 + rnd() * 90) | 0},20,${0.4 + rnd() * 0.6})`;
        ctx.lineWidth = 1 + rnd() * 3;
        const x = rnd() * w;
        const y = rnd() * h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 50, y + (rnd() - 0.5) * 50);
        ctx.stroke();
      }
      blobs(ctx, w, h, 20, 6, 20, "255,110,30", 0.7);
    });
    ashMaterial = new THREE.MeshStandardMaterial({ map: ashTex, emissiveMap: emTex, emissive: "#ff6a20", emissiveIntensity: 0.1, roughness: 1 });
    const ash = new THREE.Mesh(new THREE.CircleGeometry(0.64, 32), ashMaterial);
    ash.rotation.x = -Math.PI / 2;
    ash.position.y = 2.0;
    ash.receiveShadow = true;
    burner.add(ash);
  }

  // ---------- per-frame mood ----------
  const tmp = new THREE.Color();
  // g: 0 (moonlit dusk) .. 1 (golden); flash: brief burst at the moment the fortune arrives;
  // reflection: whether the planar mirror is on (otherwise the floor gets a glossier env-lit coat).
  function update({ g, t, flash, fire, flick, reflection }) {
    ashMaterial.emissiveIntensity = 0.1 + fire * (2.2 + flick);
    scene.fog.color.copy(fogNight).lerp(fogGold, g);
    scene.fog.density = lerp(0.017, 0.012, g);
    skyMat.uniforms.glow.value = g;
    sunMat.uniforms.glow.value = g;
    sunMat.uniforms.bright.value = lerp(0.4, 1.25, g) + flash * 0.6;
    sunHalo.material.opacity = lerp(0.05, 0.3, g);
    sunHalo.material.color.set("#ff4a1a").lerp(tmp.set("#ffa43a"), g);
    stars.material.opacity = 0.6 * (1 - g);
    hills.forEach((h, i) => h.material.color.setScalar(lerp(1, 2.6 + i * 0.6, g)));
    clouds.forEach((c) => {
      c.material.opacity = lerp(0.05, 0.4, g);
    });
    floorMat.envMapIntensity = reflection ? lerp(0.5, 1.3, g) + flash * 0.3 : 1.8;
    mirrorUniforms.time.value = t;
    mirrorUniforms.strength.value = lerp(0.42, 1.35, g);
    M.lampStone.emissiveIntensity = lerp(0.05, 2.6, g);
    lanternMats.forEach((m) => {
      m.emissiveIntensity = lerp(0.05, 2.0, g) * (0.94 + 0.06 * Math.sin(t * 6));
    });
    lampLights.forEach((l, i) => {
      l.intensity = g * (i === 2 ? 18 : 10) * (0.93 + 0.07 * Math.sin(t * 5 + i));
    });
    gateInner.material.opacity = g * 0.5;
    signMat.emissiveIntensity = g * 1.2;
  }

  // The floor swaps between a mirror and a glossier coat when the quality steps down.
  function setReflection(on) {
    mirror.visible = on;
    floorMat.clearcoat = on ? 0.5 : 1;
    floorMat.clearcoatRoughness = on ? 0.3 : 0.12;
    floorMat.needsUpdate = true;
  }

  return { update, setReflection, mirror, envTarget };
}
