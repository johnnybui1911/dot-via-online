import * as THREE from "three";
import { lerp } from "../../util.js";
import { noiseGLSL } from "./canvas-kit.js";
import { PAPER_H, PAPER_Y0 } from "./sheet.js";
import { FIRE_Y } from "./world.js";

const flameFrag = `${noiseGLSL} varying vec2 vUv; uniform float time, intensity, seed;
  void main(){
    float h = vUv.y, x = (vUv.x - .5) * 2.;
    vec2 q = vec2(x*1.2 + seed, h*1.8 - time*1.25);
    float n1 = fbm(q*1.3);
    float n2 = fbm(q*2.9 + vec2(n1*2.5, -time*.9));
    x += (n1-.5)*1.1*h + (n2-.5)*.5*h + sin(time*2.1 + seed*3.)*.1*h;
    float width = (1. - pow(max(h, 0.),.8)) * (.85 - .15*h) * smoothstep(0.,.06,h);
    float core = 1. - abs(x)/max(width,.001);
    float dens = clamp(core - h*1.15*(n2*.9+.1)*.55 - (1.-n1)*.18*h, 0., 1.);
    dens = pow(dens,.85);
    float t = dens * (1. - .35*h);
    vec3 c = mix(vec3(.28,.012,0.), vec3(1.7,.2,.02), smoothstep(0.,.3,t));
    c = mix(c, vec3(3.,1.2,.18), smoothstep(.28,.62,t));
    c = mix(c, vec3(4.6,3.5,1.9), smoothstep(.62,.95,t));
    float a = smoothstep(.01,.2,dens) * intensity;
    gl_FragColor = vec4(c * .62, a*.8);
  }`;

function geometryOfCoin() {
  const s = new THREE.Shape();
  s.absarc(0, 0, 1, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.moveTo(-0.26, -0.26);
  hole.lineTo(-0.26, 0.26);
  hole.lineTo(0.26, 0.26);
  hole.lineTo(0.26, -0.26);
  hole.closePath();
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2, curveSegments: 14 });
  g.center();
  g.scale(0.19, 0.19, 0.19);
  return g;
}

function geometryOfIngot() {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.2);
  s.quadraticCurveTo(-0.66, 0.02, -0.46, 0.22);
  s.quadraticCurveTo(0, 0.02, 0.46, 0.22);
  s.quadraticCurveTo(0.66, 0.02, 0.5, -0.2);
  s.quadraticCurveTo(0, -0.34, -0.5, -0.2);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 3 });
  g.center();
  g.scale(0.5, 0.5, 0.5);
  return g;
}

// Fire, embers, smoke, drifting mist, the fortune rain of coins, ingots and red envelopes, and the
// golden glints of the result. Everything is driven by update(); nothing runs on its own.
export function createEffects({ scene, rnd, kit, shared, profile, camera, pixelRatio }) {
  const { canvasTex, blobs } = kit;
  const { softDot, smoke: smokeTex, mist: mistTex, goldRough } = shared;
  const dummy = new THREE.Object3D();
  const fireU = { time: { value: 0 }, intensity: { value: 0 } };
  const paperFireU = { time: fireU.time, intensity: { value: 0 } };
  const pixelUniforms = [];

  // ---------- flames ----------
  function makeFlame(w, h, sd, x, y, z, uniforms) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: { time: uniforms.time, intensity: uniforms.intensity, seed: { value: sd } },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
        fragmentShader: flameFrag,
      }),
    );
    m.userData = { w, h, x, y, z, ph: sd };
    m.renderOrder = 3;
    scene.add(m);
    return m;
  }
  const flames = [
    makeFlame(1.7, 2.5, 0, 0, FIRE_Y, 0, fireU),
    makeFlame(1.3, 2.0, 3.7, -0.28, FIRE_Y, 0.1, fireU),
    makeFlame(1.25, 1.8, 8.1, 0.3, FIRE_Y, -0.08, fireU),
    makeFlame(1.0, 1.4, 5.3, 0.06, FIRE_Y, 0.25, fireU),
  ];
  // small flames riding the burn front of the paper
  const frontFlames = [-0.38, 0, 0.38].map((dx, i) => makeFlame(0.62, 0.8, 11 + i * 2.7, dx, 0, 0.05, paperFireU));
  frontFlames.forEach((f) => (f.visible = false));
  const coalGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: softDot, color: "#ff5a14", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  coalGlow.position.set(0, FIRE_Y + 0.25, 0);
  coalGlow.scale.set(2.2, 1.2, 1);
  scene.add(coalGlow);

  // ---------- embers ----------
  const emberMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { time: fireU.time, intensity: fireU.intensity, px: { value: pixelRatio } },
    vertexShader: `attribute vec4 sd; uniform float time, px; varying float vA;
      void main(){
        float life = fract(time*(.1+sd.x*.16) + sd.y);
        float ang = sd.z*6.283 + time*(sd.x-.5)*1.5;
        float rad = .12 + life*(.5+sd.w*1.6);
        vec3 p = vec3(cos(ang)*rad + sin(time*1.3+sd.y*9.)*.3*life, ${FIRE_Y.toFixed(2)} + life*(3.2+sd.w*5.5), sin(ang)*rad + cos(time*1.1+sd.x*7.)*.2*life);
        vA = (1.-life) * smoothstep(0.,.05,life) * (.6 + .4*sin(time*14.+sd.y*30.));
        vec4 mv = modelViewMatrix * vec4(p,1.);
        gl_PointSize = px * (4. + sd.x*7.) / -mv.z * 2.2;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float intensity; varying float vA;
      void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,.0,d) * vA * intensity;
        gl_FragColor = vec4(vec3(2.6,.9,.22), a); }`,
  });
  pixelUniforms.push(emberMat.uniforms.px);
  {
    const n = profile.embers;
    const sd = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) sd[i] = rnd();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("sd", new THREE.BufferAttribute(sd, 4));
    const pts = new THREE.Points(g, emberMat);
    pts.frustumCulled = false;
    scene.add(pts);
  }

  // ---------- smoke, mist, light shaft ----------
  const smoke = Array.from({ length: 22 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: "#6a5a54", transparent: true, opacity: 0, depthWrite: false }));
    s.userData = { ph: i / 22, dx: rnd() - 0.5, dz: rnd() - 0.5, rot: rnd() * 6 };
    scene.add(s);
    return s;
  });
  const mist = Array.from({ length: 10 }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, color: "#9a7a70", transparent: true, opacity: 0.1, depthWrite: false }));
    s.userData = { x: (rnd() - 0.5) * 40, z: -10 + rnd() * 24, sp: 0.1 + rnd() * 0.2, ph: rnd() * 6 };
    s.scale.set(16 + rnd() * 10, 3.2 + rnd() * 1.5, 1);
    scene.add(s);
    return s;
  });
  const beam = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: softDot, color: "#ffc86a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  beam.position.set(0, 8, -2);
  beam.scale.set(10, 24, 1);
  scene.add(beam);

  // ---------- fortune rain: cash coins, ingots, red envelopes ----------
  const goldBright = new THREE.MeshStandardMaterial({ color: "#f0b840", metalness: 1, roughness: 0.28, roughnessMap: goldRough, envMapIntensity: 1.7, emissive: "#b86a10", emissiveIntensity: 0 });
  const envelopeTex = canvasTex(
    128,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#c2261a";
      ctx.fillRect(0, 0, w, h);
      blobs(ctx, w, h, 12, 10, 40, "255,110,70", 0.2);
      ctx.fillStyle = "#b01c11";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w, 0);
      ctx.lineTo(w / 2, h * 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#f2c14e";
      ctx.lineWidth = 3;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = "#f6d070";
      ctx.beginPath();
      ctx.arc(w / 2, h * 0.62, 30, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#b01c11";
      ctx.font = '700 26px Lora, "Be Vietnam Pro", serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("LỘC", w / 2, h * 0.62 + 2);
    },
    { text: true },
  );
  const envelopeMetal = canvasTex(
    128,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 3;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(w / 2, h * 0.62, 30, 0, 7);
      ctx.fill();
    },
    { srgb: false },
  );
  const noteMat = new THREE.MeshStandardMaterial({ map: envelopeTex, metalnessMap: envelopeMetal, metalness: 1, roughness: 0.55, emissive: "#6a0a05", emissiveIntensity: 0, envMapIntensity: 1 });

  // The rain covers the visible width: it is sized from the camera, set by setFill.
  const fill = { tan: 0.5, camZ: 13 };
  class Shower {
    constructor(geo, mat, n, o) {
      this.n = n;
      this.o = o;
      this.active = false;
      this.mesh = new THREE.InstancedMesh(geo, mat, n);
      this.mesh.frustumCulled = false;
      this.p = new Float32Array(n * 3);
      this.r = new Float32Array(n * 3);
      this.av = new Float32Array(n * 3);
      this.vy = new Float32Array(n);
      this.delay = new Float32Array(n);
      this.state = new Int8Array(n);
      this.sc = new Float32Array(n);
      if (o.tint) {
        for (let i = 0; i < n; i++) this.mesh.setColorAt(i, new THREE.Color().setHSL(0.11 + Math.random() * 0.025, 0.7 + Math.random() * 0.3, 0.62 + Math.random() * 0.25));
      }
      scene.add(this.mesh);
      this.clear();
    }

    clear() {
      this.state.fill(-1);
      this.active = false;
      dummy.scale.setScalar(0);
      dummy.updateMatrix();
      for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, dummy.matrix);
      this.mesh.instanceMatrix.needsUpdate = true;
    }

    spawn(i, first) {
      const z = lerp(-8, 7.5, Math.random());
      const hw = Math.max(5, fill.tan * (fill.camZ - z) * 1.08);
      this.p.set([(Math.random() * 2 - 1) * hw, 7 + Math.random() * 8, z], i * 3);
      for (let k = 0; k < 3; k++) {
        this.r[i * 3 + k] = Math.random() * 6.283;
        this.av[i * 3 + k] = (Math.random() - 0.5) * this.o.spin;
      }
      this.vy[i] = -Math.random() * 2;
      this.delay[i] = Math.random() * (first ? 3.4 : 1.8);
      this.state[i] = 0;
      this.sc[i] = 0.8 + Math.random() * 0.5;
    }

    start() {
      this.active = true;
      for (let i = 0; i < this.n; i++) this.spawn(i, true);
    }

    update(dt, t) {
      if (!this.active) return;
      const o = this.o;
      for (let i = 0; i < this.n; i++) {
        const s = this.state[i];
        const k = i * 3;
        if (s === 0) {
          this.delay[i] -= dt;
          if (this.delay[i] <= 0) this.state[i] = 1;
          dummy.scale.setScalar(0);
        } else if (s === 1) {
          this.vy[i] = Math.max(this.vy[i] - 9.8 * dt, -o.terminal);
          this.p[k + 1] += this.vy[i] * dt;
          if (o.sway) {
            this.p[k] += Math.sin(t * 2 + i) * o.sway * dt;
            this.p[k + 2] += Math.cos(t * 1.7 + i * 1.3) * o.sway * dt;
          }
          for (let j = 0; j < 3; j++) this.r[k + j] += this.av[k + j] * dt;
          const inBurner = Math.hypot(this.p[k], this.p[k + 2]) < 1.5;
          const ground = (inBurner ? 0.54 : 0.02) + (i % 7) * 0.004;
          if (this.p[k + 1] <= ground) {
            if (i % 5 < 3) this.spawn(i, false);
            else {
              this.p[k + 1] = ground + o.rest;
              this.r[k] = Math.PI / 2;
              this.r[k + 1] = 0;
              this.state[i] = 2;
              this.delay[i] = 4 + Math.random() * 7;
            }
          }
          dummy.scale.setScalar(this.sc[i]);
        } else if (s === 2) {
          this.delay[i] -= dt;
          if (this.delay[i] <= 0) this.spawn(i, false);
          dummy.scale.setScalar(this.sc[i]);
        } else dummy.scale.setScalar(0);
        dummy.position.set(this.p[k], this.p[k + 1], this.p[k + 2]);
        dummy.rotation.set(this.r[k], this.r[k + 1], this.r[k + 2]);
        dummy.updateMatrix();
        this.mesh.setMatrixAt(i, dummy.matrix);
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  const showers = [
    new Shower(geometryOfCoin(), goldBright, profile.coins, { spin: 12, terminal: 7, rest: 0.02, tint: true }),
    new Shower(geometryOfIngot(), goldBright, profile.ingots, { spin: 5, terminal: 8, rest: 0.1, tint: true }),
    new Shower(new THREE.BoxGeometry(0.3, 0.5, 0.008), noteMat, profile.notes, { spin: 6, terminal: 1.9, sway: 1.4, rest: 0.01 }),
  ];

  // ---------- glints ----------
  const glintMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { time: fireU.time, glow: { value: 0 }, px: { value: pixelRatio } },
    vertexShader: `attribute float ph; uniform float time, px; varying float vA;
      void main(){ vec3 p = position; p.y += sin(time*.4+ph*6.)*.4; p.x += sin(time*.3+ph*11.)*.3;
        vA = pow(max(.5+.5*sin(time*(1.5+ph*3.)+ph*40.), 0.), 8.);
        vec4 mv = modelViewMatrix * vec4(p,1.); gl_PointSize = px*(50.+ph*70.)/-mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float glow; varying float vA;
      void main(){ vec2 q = abs(gl_PointCoord-.5); float d = length(q);
        float a = (smoothstep(.16,0.,d)*.7 + smoothstep(.03,0.,min(q.x,q.y))*smoothstep(.5,.04,d)) * vA * glow;
        gl_FragColor = vec4(vec3(2.2,1.6,.7)*a, a); }`,
  });
  pixelUniforms.push(glintMat.uniforms.px);
  {
    const n = profile.glints;
    const pos = new Float32Array(n * 3);
    const ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(rnd() - 0.5) * 20, 0.2 + rnd() * 9, (rnd() - 0.5) * 22], i * 3);
      ph[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("ph", new THREE.BufferAttribute(ph, 1));
    const pts = new THREE.Points(g, glintMat);
    pts.frustumCulled = false;
    scene.add(pts);
  }

  const tmp = new THREE.Color();
  return {
    showers,
    get showerActive() {
      return showers[0].active;
    },
    startShower() {
      showers.forEach((s) => s.start());
    },
    clearShower() {
      showers.forEach((s) => s.clear());
    },
    hideFrontFlames() {
      frontFlames.forEach((f) => (f.visible = false));
    },
    setPixelRatio(value) {
      pixelUniforms.forEach((u) => (u.value = value));
    },
    setFill(tan, camZ) {
      fill.tan = tan;
      fill.camZ = camZ;
    },
    // fire: 0..1 flame level; burnPaper: burn shader value of the sheet; burning: front flames
    // ride the sheet's edge; flick: shared flicker value.
    update({ t, dt, fire, g, flick, paperBurn, burning }) {
      fireU.time.value = t;
      fireU.intensity.value = fire;
      // flames follow the camera as cylindrical billboards
      for (const f of flames) {
        const u = f.userData;
        const s = 0.25 + fire * 0.42 + Math.sin(t * 3.1 + u.ph) * 0.03 * fire;
        f.scale.set(0.62 + fire * 0.22, s, 1);
        f.position.set(u.x + Math.sin(t * 1.7 + u.ph) * 0.03, u.y + (u.h * s) / 2 - 0.1, u.z);
        f.rotation.y = Math.atan2(camera.position.x - f.position.x, camera.position.z - f.position.z);
        f.visible = fire > 0.01;
      }
      // flames riding the paper's burn front
      const frontV = paperBurn * 1.45 - 0.25;
      const frontOn = burning && paperBurn > 0.01 && frontV < 0.97;
      paperFireU.intensity.value = frontOn ? 1 : 0;
      const frontY = PAPER_Y0 + Math.min(1, Math.max(0, frontV + 0.02)) * PAPER_H;
      frontFlames.forEach((f, i) => {
        f.visible = frontOn;
        const u = f.userData;
        const s = (0.75 + 0.35 * Math.sin(t * 5 + i * 2)) * (1 - paperBurn * 0.3);
        f.scale.set(1, s, 1);
        f.position.set(u.x * (1 - paperBurn * 0.1), frontY + (u.h * s) / 2 - 0.04, 0.05);
        f.rotation.y = Math.atan2(camera.position.x - f.position.x, camera.position.z - f.position.z);
      });
      coalGlow.material.opacity = fire * (0.5 + 0.2 * flick);
      coalGlow.visible = fire > 0.01;

      goldBright.emissiveIntensity = g * 0.5;
      noteMat.emissiveIntensity = g * 0.5;
      beam.material.opacity = g * 0.13 * (0.9 + 0.1 * Math.sin(t * 2));
      glintMat.uniforms.glow.value = g;
      smoke.forEach((s) => {
        const u = s.userData;
        const life = (t * 0.1 + u.ph) % 1;
        const amt = (0.015 + fire * 0.2) * Math.sin(life * Math.PI);
        s.position.set(u.dx * life * 2.8 + Math.sin(t * 0.5 + u.ph * 9) * 0.35 * life, FIRE_Y + 0.9 + life * 7.5, u.dz * life * 2.8);
        s.scale.setScalar(0.6 + life * 4.2);
        s.material.rotation = u.rot + t * 0.1 * (u.dx > 0 ? 1 : -1);
        s.material.opacity = amt;
        s.material.color.setRGB(lerp(0.55, 0.28, life), lerp(0.32, 0.25, life), lerp(0.2, 0.24, life));
      });
      mist.forEach((s) => {
        const u = s.userData;
        s.position.set(((u.x + t * u.sp + 24) % 48) - 24, 0.8 + Math.sin(t * 0.2 + u.ph) * 0.25, u.z);
        s.material.opacity = lerp(0.14, 0.11, g);
        s.material.color.set("#8a6a66").lerp(tmp.set("#e0a050"), g);
      });
      showers.forEach((s) => s.update(dt, t));
    },
  };
}
