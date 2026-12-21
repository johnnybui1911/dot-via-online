import * as THREE from "three";
import { canvasTex, rr } from "./canvas.js";
import { clay, FZ, heartShape } from "./world.js";
import { lerp } from "../../util.js";

const dummy = new THREE.Object3D();
const FLAT = Math.PI / 2;
const ON_STEP_RADIUS = 1.75; // the brazier's round step

function coinGeo() {
  // a chunky coin with a raised rim
  const prof = [[0, 0.09], [0.58, 0.09], [0.66, 0.15], [0.9, 0.15], [1, 0.07], [1, -0.07], [0.9, -0.15], [0.66, -0.15], [0.58, -0.09], [0, -0.09]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 20);
  g.rotateX(Math.PI / 2);
  g.scale(0.2, 0.2, 0.2);
  return g;
}
function ingotGeo() {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.2);
  s.quadraticCurveTo(-0.7, 0.04, -0.46, 0.24);
  s.quadraticCurveTo(0, 0.0, 0.46, 0.24);
  s.quadraticCurveTo(0.7, 0.04, 0.5, -0.2);
  s.quadraticCurveTo(0, -0.36, -0.5, -0.2);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 4 });
  g.center();
  g.scale(0.5, 0.5, 0.5);
  return g;
}
function heartGeo() {
  const g = new THREE.ExtrudeGeometry(heartShape(), { depth: 0.16, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.1, bevelSegments: 3, curveSegments: 10 });
  g.center();
  g.scale(0.24, 0.24, 0.24);
  return g;
}
function starGeo() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.5 : 1;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.16, bevelSegments: 3 });
  g.center();
  g.scale(0.17, 0.17, 0.17);
  return g;
}

// One kind of falling piece: instances wait for their turn, fall with a little spin and sway, and
// either rest on the ground for a while or are recycled straight away.
class Shower {
  constructor(scene, fill, geo, mat, n, o) {
    this.fill = fill;
    this.n = n;
    this.live = n;
    this.o = o;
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
      for (let i = 0; i < n; i++) this.mesh.setColorAt(i, new THREE.Color().setHSL(0.115 + Math.random() * 0.025, 0.8 + Math.random() * 0.2, 0.64 + Math.random() * 0.2));
    }
    scene.add(this.mesh);
    this.clear();
  }

  clear() {
    this.state.fill(-1);
    this.active = false;
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  limit(n) {
    this.live = Math.min(this.n, n);
    this.mesh.count = this.live;
  }

  spawn(i, first) {
    const z = lerp(FZ + 0.9, 7.5, Math.random());
    const hw = Math.max(4.5, this.fill.tan * (this.fill.camZ - z) * 1.08);
    this.p.set([(Math.random() * 2 - 1) * hw, 7.5 + Math.random() * 8, z], i * 3);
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
    for (let i = 0; i < this.live; i++) {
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
        const onStep = Math.hypot(this.p[k], this.p[k + 2]) < ON_STEP_RADIUS;
        const floor = (onStep ? 0.17 : 0.09) + (i % 7) * 0.004;
        if (this.p[k + 1] <= floor) {
          if (i % 5 < 3) {
            this.spawn(i, false);
          } else {
            this.p[k + 1] = floor + o.rest;
            this.r[k] = o.flat;
            this.r[k + 2] = 0;
            this.state[i] = 2;
            this.delay[i] = 4 + Math.random() * 7;
          }
        }
        dummy.scale.setScalar(this.sc[i]);
      } else if (s === 2) {
        this.delay[i] -= dt;
        if (this.delay[i] <= 0) this.spawn(i, false);
        dummy.scale.setScalar(this.sc[i]);
      } else {
        dummy.scale.setScalar(0);
      }
      dummy.position.set(this.p[k], this.p[k + 1], this.p[k + 2]);
      dummy.rotation.set(this.r[k], this.r[k + 1], this.r[k + 2]);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Plump coins, ingots, red envelopes, hearts, stars and petals. counts: pieces per kind.
export function createShowers(scene, counts) {
  const fill = { tan: 0.5, camZ: 13 }; // spread of the rain: the visible width at the wide view
  const goldBright = new THREE.MeshStandardMaterial({ color: "#ffcb5c", metalness: 1, roughness: 0.3, envMapIntensity: 1.5, emissive: "#c9781c", emissiveIntensity: 0 });
  const envelopeTex = canvasTex(128, 208, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#e4554b";
    rr(ctx, 2, 2, w - 4, h - 4, 20);
    ctx.fill();
    ctx.save();
    rr(ctx, 2, 2, w - 4, h - 4, 20);
    ctx.clip();
    ctx.fillStyle = "#d1443d";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h * 0.14);
    ctx.quadraticCurveTo(w / 2, h * 0.5, 0, h * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#ffd978";
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.6, 31, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#d1443d";
    ctx.font = "800 25px 'Baloo 2', Quicksand, 'Be Vietnam Pro', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("LỘC", w / 2, h * 0.6 + 2);
  });
  const noteMat = new THREE.MeshStandardMaterial({ map: envelopeTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7, emissive: "#8a1c18", emissiveIntensity: 0 });
  const heartFallMat = clay("#ff9fb4", { roughness: 0.6, emissive: "#ff6f90", emissiveIntensity: 0 });
  const starFallMat = clay("#ffe27a", { roughness: 0.5, emissive: "#ffb72e", emissiveIntensity: 0 });
  const petalFallMat = clay("#ffd3df", { roughness: 0.8, side: THREE.DoubleSide, emissive: "#ff9fb8", emissiveIntensity: 0 });
  const make = (geo, mat, n, o) => new Shower(scene, fill, geo, mat, n, o);
  const showers = [
    make(coinGeo(), goldBright, counts.coins, { spin: 10, terminal: 6.5, rest: 0.03, flat: FLAT, tint: true }),
    make(ingotGeo(), goldBright, counts.ingots, { spin: 5, terminal: 7.5, rest: 0.12, flat: 0, tint: true }),
    make(new THREE.PlaneGeometry(0.31, 0.5), noteMat, counts.notes, { spin: 5, terminal: 1.9, sway: 1.3, rest: 0.012, flat: FLAT }),
    make(heartGeo(), heartFallMat, counts.hearts, { spin: 4, terminal: 3.2, sway: 0.6, rest: 0.07, flat: FLAT }),
    make(starGeo(), starFallMat, counts.stars, { spin: 5, terminal: 3.8, sway: 0.5, rest: 0.07, flat: FLAT }),
    make(new THREE.SphereGeometry(0.09, 8, 6).scale(1, 0.12, 0.7), petalFallMat, counts.petals, { spin: 4, terminal: 1.2, sway: 1.6, rest: 0.012, flat: 0 }),
  ];
  return {
    get active() {
      return showers[0].active;
    },
    start: () => showers.forEach((s) => s.start()),
    clear: () => showers.forEach((s) => s.clear()),
    update: (dt, t) => showers.forEach((s) => s.update(dt, t)),
    // share: fraction of every kind that stays live (the quality steps trim the shower)
    limit: (share) => showers.forEach((s) => s.limit(Math.ceil(s.n * share))),
    setFill: (tan, camZ) => {
      fill.tan = tan;
      fill.camZ = camZ;
    },
    // g: 0..1 glow, lights the falling pieces from within
    setGlow(g) {
      goldBright.emissiveIntensity = g * 0.42;
      noteMat.emissiveIntensity = g * 0.35;
      heartFallMat.emissiveIntensity = g * 0.45;
      starFallMat.emissiveIntensity = g * 0.55;
      petalFallMat.emissiveIntensity = g * 0.3;
    },
  };
}
