import * as THREE from "three";
import { bakeNode } from "./assets.js";

const WAITING = 0;
const FALLING = 1;
const RESTING = 2;
const SPARKLES = 420;

const dummy = new THREE.Object3D();
// Zero-scale matrix: the instance collapses to a point and draws nothing while it waits.
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0).elements;

// One kind of falling fortune (coin, ingot or envelope) drawn as a single InstancedMesh.
// Items fall with gravity up to a terminal speed, tumble, and about two in five settle on
// the ground to build a pile; the rest respawn above the courtyard while the shower runs.
class Shower {
  constructor(scene, node, max, options, ground, focus) {
    const { geometry, material } = bakeNode(node);
    geometry.center();
    geometry.computeBoundingBox();
    this.halfHeight = (geometry.boundingBox.max.y - geometry.boundingBox.min.y) / 2;
    this.max = max;
    this.n = max;
    this.o = options;
    this.ground = ground;
    this.focus = focus;
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.name = `${node.name}Shower`;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.p = new Float32Array(max * 3);
    this.r = new Float32Array(max * 3);
    this.av = new Float32Array(max * 3);
    this.vy = new Float32Array(max);
    this.delay = new Float32Array(max);
    this.state = new Int8Array(max);
    this.sc = new Float32Array(max);
    if (options.tint) {
      // Old coins and ingots differ: some brassy, some redder, some dulled by handling.
      const c = new THREE.Color();
      for (let i = 0; i < max; i++) {
        const k = options.rnd();
        c.setRGB(1, 0.93 + 0.1 * k, 0.82 + 0.22 * options.rnd()).multiplyScalar(0.78 + 0.3 * options.rnd());
        this.mesh.setColorAt(i, c);
      }
    }
    scene.add(this.mesh);
  }

  spawn(i, first) {
    const k = i * 3;
    const a = Math.random() * Math.PI * 2;
    const rad = Math.sqrt(Math.random()) * this.o.radius;
    this.p[k] = this.focus.x + Math.cos(a) * rad;
    this.p[k + 1] = 9 + Math.random() * 9;
    this.p[k + 2] = this.focus.z + Math.sin(a) * rad;
    for (let j = 0; j < 3; j++) {
      this.r[k + j] = Math.random() * Math.PI * 2;
      this.av[k + j] = (Math.random() - 0.5) * this.o.spin;
    }
    this.vy[i] = -Math.random() * 2;
    this.delay[i] = Math.random() * (first ? 3.2 : 1.6);
    this.state[i] = WAITING;
    this.sc[i] = 0.8 + Math.random() * 0.5;
    this.mesh.instanceMatrix.array.set(HIDDEN, i * 16);
  }

  start() {
    this.active = true;
    this.mesh.count = this.n;
    for (let i = 0; i < this.n; i++) this.spawn(i, true);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.active = false;
    this.mesh.count = 0;
  }

  setDensity(scale) {
    this.n = Math.max(1, Math.round(this.max * scale));
    if (this.active) this.mesh.count = this.n;
  }

  update(dt, t) {
    if (!this.active) return;
    const o = this.o;
    const g = this.ground;
    for (let i = 0; i < this.n; i++) {
      const s = this.state[i];
      if (s === RESTING) continue;
      if (s === WAITING) {
        this.delay[i] -= dt;
        if (this.delay[i] > 0) continue;
        this.state[i] = FALLING;
      }
      const k = i * 3;
      this.vy[i] = Math.max(this.vy[i] - 9.8 * dt, -o.terminal);
      this.p[k + 1] += this.vy[i] * dt;
      if (o.sway) {
        this.p[k] += Math.sin(t * 2 + i) * o.sway * dt;
        this.p[k + 2] += Math.cos(t * 1.7 + i * 1.3) * o.sway * dt;
      }
      for (let j = 0; j < 3; j++) this.r[k + j] += this.av[k + j] * dt;

      const dist = Math.hypot(this.p[k], this.p[k + 2]);
      const floor = dist < g.pedestalRadius ? g.pedestalTop : 0;
      const landing = floor + this.halfHeight * this.sc[i] + (i % 7) * 0.008;
      if (this.p[k + 1] <= landing) {
        // Items that land inside the bronze bowl or bounce off the stack respawn above.
        if (dist < g.burnerRadius || i % 5 < 3) {
          this.spawn(i, false);
          continue;
        }
        this.p[k + 1] = landing;
        this.r[k] = 0;
        this.r[k + 2] = 0;
        this.state[i] = RESTING;
      }
      dummy.position.set(this.p[k], this.p[k + 1], this.p[k + 2]);
      dummy.rotation.set(this.r[k], this.r[k + 1], this.r[k + 2]);
      dummy.scale.setScalar(this.sc[i]);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Coins, gold ingots and red envelopes raining over the courtyard, plus twinkling sparkles.
// ground: { pedestalTop, pedestalRadius, burnerRadius } measured from the loaded models.
// focus: ground point the rain centres on; the scene keeps it between the camera and its target
// so the shower fills the frame from any viewpoint.
export function createFortune(scene, props, ground, focus, rnd) {
  const showers = [
    new Shower(scene, props.coin, 620, { radius: 7, spin: 12, terminal: 7, tint: true, rnd }, ground, focus),
    new Shower(scene, props.ingot, 110, { radius: 6, spin: 5, terminal: 8, tint: true, rnd }, ground, focus),
    new Shower(scene, props.envelope, 240, { radius: 7, spin: 6, terminal: 1.9, sway: 1.4 }, ground, focus),
  ];

  const sparkUniforms = { time: { value: 0 }, glow: { value: 0 }, px: { value: 1 } };
  const sparkles = (() => {
    const pos = new Float32Array(SPARKLES * 3);
    const ph = new Float32Array(SPARKLES);
    for (let i = 0; i < SPARKLES; i++) {
      pos.set([(rnd() - 0.5) * 26, 0.2 + rnd() * 9, (rnd() - 0.5) * 22], i * 3);
      ph[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("ph", new THREE.BufferAttribute(ph, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: sparkUniforms,
      vertexShader: `attribute float ph; uniform float time, px; varying float vA;
        void main(){ vec3 p = position; p.y += sin(time*.4+ph*6.)*.4; p.x += sin(time*.3+ph*11.)*.3;
          vA = pow(max(.5+.5*sin(time*(1.5+ph*3.)+ph*40.), 0.), 6.);
          vec4 mv = modelViewMatrix * vec4(p,1.); gl_PointSize = px*(26.+ph*40.)/-mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform float glow; varying float vA;
        void main(){ vec2 q = abs(gl_PointCoord-.5); float d = length(q);
          float a = (smoothstep(.18,0.,d)*.7 + smoothstep(.035,0.,min(q.x,q.y))*smoothstep(.5,.05,d)) * vA * glow;
          gl_FragColor = vec4(vec3(1.,.84,.5)*a*1.6, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const points = new THREE.Points(g, material);
    points.frustumCulled = false;
    scene.add(points);
    return points;
  })();

  return {
    start() {
      showers.forEach((s) => s.start());
    },
    clear() {
      showers.forEach((s) => s.clear());
    },
    get active() {
      return showers[0].active;
    },
    update(dt, t, glow) {
      sparkUniforms.time.value = t;
      sparkUniforms.glow.value = glow;
      sparkles.visible = glow > 0.002;
      showers.forEach((s) => s.update(dt, t));
    },
    setDensity(scale) {
      showers.forEach((s) => s.setDensity(scale));
      // Sparkles are cheap points, so weak devices keep most of them.
      sparkles.geometry.setDrawRange(0, Math.round(SPARKLES * Math.max(scale, 0.7)));
    },
    setPixelRatio(px) {
      sparkUniforms.px.value = px;
    },
  };
}
