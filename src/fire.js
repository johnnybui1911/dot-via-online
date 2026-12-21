import * as THREE from "three";
import { canvasTexture, createRandom } from "./util.js";

const EMBERS = 320;
const SMOKE = 26;
const MAX_STEPS = 48;
const FLAME_WIDTH = 1.1;
const FLAME_HEIGHT = 2.5;

// Flicker shared by the flame shader and the fire light, so the light breathes with the flame:
// a sum of incommensurate sines reads as irregular without per-frame randomness.
export function fireFlicker(t) {
  const slow = Math.sin(t * 1.7) * 0.5 + Math.sin(t * 2.9 + 1.3) * 0.5;
  const fast = Math.sin(t * 11.3) * Math.sin(t * 7.1 + 0.4) + Math.sin(t * 17.9 + 2.1) * 0.35;
  return {
    intensity: 0.86 + slow * 0.07 + fast * 0.07,
    dx: Math.sin(t * 2.3) * 0.05 + Math.sin(t * 6.7 + 1) * 0.025,
    dz: Math.cos(t * 1.9 + 0.5) * 0.05 + Math.sin(t * 5.3) * 0.025,
    dy: slow * 0.06,
  };
}

const noise3GLSL = /* glsl */ `
float fHash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3. - 2. * f);
  return mix(mix(mix(fHash(i), fHash(i + vec3(1, 0, 0)), f.x), mix(fHash(i + vec3(0, 1, 0)), fHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(fHash(i + vec3(0, 0, 1)), fHash(i + vec3(1, 0, 1)), f.x), mix(fHash(i + vec3(0, 1, 1)), fHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Black-body-like ramp: smouldering red, orange body, yellow-white core.
vec3 fireRamp(float t) {
  vec3 c = mix(vec3(.22, .015, 0.), vec3(.95, .16, .015), smoothstep(0., .3, t));
  c = mix(c, vec3(1., .42, .06), smoothstep(.28, .55, t));
  c = mix(c, vec3(1., .72, .3), smoothstep(.55, .8, t));
  return mix(c, vec3(1., .93, .78), smoothstep(.82, 1., t));
}`;

// Ray-marched flame volume inside a unit box (x, z in -0.5..0.5, y in 0..1). The density is a
// tapering cone eroded by rising 3D noise, so tongues detach and lick upward; the temperature
// falls with height and toward the edges, which gives the white core, orange body and dark-red tips.
function flameMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms,
    vertexShader: /* glsl */ `varying vec3 vLocal; varying vec3 vEye;
      void main() {
        vLocal = position;
        vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `varying vec3 vLocal; varying vec3 vEye;
      uniform float time, intensity, steps, aspect;
      ${noise3GLSL}
      float fbm(vec3 p) {
        float s = 0., a = .5;
        for (int i = 0; i < 3; i++) { s += a * fNoise(p); p = p * 2.13 + vec3(1.7, -3.1, 2.3); a *= .5; }
        return s / .875;
      }
      void main() {
        vec3 ro = vEye;
        vec3 rd = normalize(vLocal - vEye);
        vec3 inv = 1. / rd;
        vec3 a0 = (vec3(-.5, 0., -.5) - ro) * inv, a1 = (vec3(.5, 1., .5) - ro) * inv;
        vec3 tmin = min(a0, a1), tmax = max(a0, a1);
        float t0 = max(max(max(tmin.x, tmin.y), tmin.z), 0.);
        float t1 = min(min(tmax.x, tmax.y), tmax.z);
        if (t1 <= t0) discard;
        float dt = (t1 - t0) / steps;
        float t = t0 + dt * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 col = vec3(0.);
        float trans = 1.;
        float rise = time * 2.3;
        for (int i = 0; i < ${MAX_STEPS}; i++) {
          if (float(i) >= steps || trans < .03) break;
          vec3 p = ro + rd * t;
          t += dt;
          float h = p.y;
          vec2 lean = vec2(sin(time * .9) + sin(time * 2.3) * .4, cos(time * .7) * .8) * .1 * h * h;
          float r = length(p.xz - lean) * 2.;
          float cone = .9 * pow(max(1. - h, 0.), .85) * smoothstep(0., .03, h) + .05;
          if (r > cone + .55) continue;
          vec3 q = vec3(p.x * aspect, h, p.z * aspect) * vec3(4.6, 3.4, 4.6);
          // Domain warp, stronger toward the tip: the flame writhes instead of sliding up as one sheet.
          vec3 wq = q * 1.4 + vec3(0., -rise * .7, 0.);
          vec2 warp = vec2(fNoise(wq), fNoise(wq + vec3(5.2, 1.3, 7.7))) - .5;
          q.xz += warp * (.5 + 1.8 * h);
          float n = clamp((fbm(vec3(q.x, q.y - rise, q.z)) - .5) * 1.6 + .5, 0., 1.);
          // Narrow tongues that stretch upward and detach near the top.
          float lick = clamp((fNoise(vec3(q.x * 2.3, q.y * .75 - rise * 1.5, q.z * 2.3)) - .5) * 2. + .5, 0., 1.);
          float fine = fNoise(vec3(q.x * 5.2, q.y * 3.4 - rise * 2.8, q.z * 5.2));
          float f = 1. - r / cone + (fine - .5) * (.12 + .6 * h) + (n - .5) * (.5 + 1.9 * h) + (lick - .5) * (.25 + .8 * h) - h * .3 - smoothstep(.72, 1., h) * .8;
          float dens = smoothstep(0., .26, f);
          if (dens < .002) continue;
          // Temperature: a hot core at the base, orange body, dark-red cooling edges and tips.
          float temp = clamp(sqrt(smoothstep(0., .9, f)) * (1.12 - .6 * h), 0., 1.);
          float emit = dens * (.1 + 1.2 * temp + 2.5 * temp * temp * temp * temp) * (.6 + .9 * n * lick);
          col += trans * fireRamp(temp) * emit * dt * 1.7;
          trans *= exp(-dens * dt * 2.2);
        }
        gl_FragColor = vec4(col * intensity, (1. - trans) * intensity * .85);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// One puff of smoke: layered value noise under a round falloff, so the edge is ragged and lumpy
// like a real plume instead of a soft disc.
function smokeTexture() {
  const rnd = createRandom(23);
  const size = 128;
  const grid = 9;
  const lattice = Float32Array.from({ length: (grid + 1) * (grid + 1) }, () => rnd());
  const at = (x, y) => lattice[(y % grid) * (grid + 1) + (x % grid)];
  const noise = (u, v) => {
    const x = Math.floor(u);
    const y = Math.floor(v);
    const fx = u - x;
    const fy = v - y;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    return (at(x, y) * (1 - sx) + at(x + 1, y) * sx) * (1 - sy) + (at(x, y + 1) * (1 - sx) + at(x + 1, y + 1) * sx) * sy;
  };
  return canvasTexture(size, size, (ctx) => {
    const image = ctx.createImageData(size, size);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const dx = (px / size - 0.5) * 2;
        const dy = (py / size - 0.5) * 2;
        const d = Math.hypot(dx, dy);
        let n = 0;
        let amp = 0.5;
        let freq = 2;
        for (let o = 0; o < 4; o++) {
          n += amp * noise(((px / size) * freq * 2) % grid, ((py / size) * freq * 2) % grid);
          amp *= 0.5;
          freq *= 2;
        }
        const body = Math.min(1, Math.max(0, 1 - d / (0.55 + n * 0.55)));
        const alpha = body * body * (3 - 2 * body);
        const i = (py * size + px) * 4;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
        image.data[i + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(image, 0, 0);
  });
}

// Fire in the burner: a ray-marched flame, rising embers that cool as they climb, smoke puffs lit
// warm from below, and a glowing ash bed.
export function createFire(scene, { origin, rnd }) {
  const uniforms = {
    time: { value: 0 },
    intensity: { value: 0 },
    steps: { value: 24 },
    aspect: { value: FLAME_WIDTH / FLAME_HEIGHT },
    origin: { value: origin.clone() },
    px: { value: 1 },
  };

  const flame = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), flameMaterial(uniforms));
  flame.position.copy(origin).y -= 0.1;
  flame.renderOrder = 8;
  flame.frustumCulled = false;
  scene.add(flame);

  const embers = (() => {
    const sd = new Float32Array(EMBERS * 4);
    for (let i = 0; i < sd.length; i++) sd[i] = rnd();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(EMBERS * 3), 3));
    g.setAttribute("sd", new THREE.BufferAttribute(sd, 4));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms,
      vertexShader: /* glsl */ `attribute vec4 sd; uniform float time, px, intensity; uniform vec3 origin;
        varying float vA; varying float vHeat;
        void main() {
          float life = fract(time * (.16 + sd.x * .22) + sd.y);
          float ang = sd.z * 6.283;
          float rad = .08 + life * (.25 + sd.w * .9);
          vec3 p = origin + vec3(
            cos(ang) * rad + sin(time * 2.1 + sd.y * 17.) * .28 * life + sin(time * 6.3 + sd.x * 31.) * .05,
            .35 + life * (1.8 + sd.w * 4.2) * (1. - .25 * life),
            sin(ang) * rad + cos(time * 1.7 + sd.z * 13.) * .28 * life + cos(time * 5.1 + sd.w * 23.) * .05);
          vHeat = 1. - life;
          float flick = .55 + .45 * sin(time * (8. + sd.x * 15.) + sd.z * 40.);
          vA = smoothstep(0., .06, life) * pow(max(1. - life, 0.), 1.5) * flick * intensity;
          vec4 mv = modelViewMatrix * vec4(p, 1.);
          gl_PointSize = clamp(px * (14. + sd.x * 18.) / -mv.z, 1., 10.);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `varying float vA; varying float vHeat;
        void main() {
          float d = length(gl_PointCoord - .5);
          float a = smoothstep(.5, .1, d) * vA;
          vec3 c = mix(vec3(.5, .04, .0), vec3(1., .55, .16), vHeat) * (1. + vHeat * 2.);
          gl_FragColor = vec4(c * a, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const points = new THREE.Points(g, material);
    points.frustumCulled = false;
    points.renderOrder = 9;
    scene.add(points);
    return points;
  })();

  const puff = smokeTexture();
  const smokeCool = new THREE.Color("#3c4458");
  const smokeWarm = new THREE.Color("#ff8a3c");
  const smoke = Array.from({ length: SMOKE }, (_, i) => {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: puff, color: smokeCool, transparent: true, opacity: 0, depthWrite: false }),
    );
    s.userData = { ph: i / SMOKE, dx: rnd() - 0.5, dz: rnd() - 0.5, spin: (rnd() - 0.5) * 0.6, rot: rnd() * 6 };
    s.renderOrder = 7;
    scene.add(s);
    return s;
  });

  // Glowing ash bed: cracked embers pulsing under the flame.
  const bedUniforms = { time: uniforms.time, heat: { value: 0 } };
  const bed = new THREE.Mesh(
    new THREE.CircleGeometry(0.72, 40),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: bedUniforms,
      vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: /* glsl */ `varying vec2 vP; uniform float time, heat;
        ${noise3GLSL}
        void main() {
          float n = fNoise(vec3(vP * 9., time * .4)) * .6 + fNoise(vec3(vP * 23., time * .9)) * .4;
          float cracks = smoothstep(.45, .75, n);
          float fall = 1. - smoothstep(.2, .72, length(vP));
          float t = clamp(cracks * heat * fall * 1.2, 0., 1.);
          vec3 c = fireRamp(t * .8) * (t * 2.5);
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  bed.rotation.x = -Math.PI / 2;
  bed.position.copy(origin).y += 0.03;
  scene.add(bed);

  let smokeCount = SMOKE;

  return {
    flame,
    // fire: 0 = cold ash, 1 = full blaze. burning: the paper is on fire.
    update({ t, fire, burning }) {
      uniforms.time.value = t;
      uniforms.intensity.value = Math.min(1, fire * 1.4);
      const k = fireFlicker(t);
      const grow = 0.3 + fire * 0.7 + (burning ? 0.15 : 0);
      flame.visible = fire > 0.01;
      const width = FLAME_WIDTH * (0.75 + 0.25 * fire);
      flame.scale.set(width, FLAME_HEIGHT * grow * (0.94 + 0.08 * k.intensity), width);
      uniforms.aspect.value = flame.scale.x / flame.scale.y;
      embers.visible = fire > 0.01;
      bedUniforms.heat.value = 0.25 + fire * 0.75;

      const amount = 0.3 + fire * 0.4;
      smoke.forEach((sprite, i) => {
        sprite.visible = i < smokeCount;
        const u = sprite.userData;
        const life = (t * 0.07 + u.ph) % 1;
        sprite.position.set(
          origin.x + u.dx * life * 2.2 + Math.sin(t * 0.45 + u.ph * 9) * 0.35 * life + life * life * 2.4,
          origin.y + 0.9 + fire * 1.4 + life * 7.5,
          origin.z + u.dz * life * 2.2 + Math.cos(t * 0.38 + u.ph * 7) * 0.3 * life,
        );
        sprite.scale.setScalar(0.9 + life * 5.2);
        const m = sprite.material;
        m.rotation = u.rot + t * u.spin;
        m.opacity = amount * Math.sin(Math.min(1, life * 1.6) * Math.PI * 0.5) * (1 - life);
        m.color.copy(smokeCool).lerp(smokeWarm, fire * Math.max(0, 1 - life * 2.2) * 0.85);
      });
    },
    setSteps(steps) {
      uniforms.steps.value = Math.min(MAX_STEPS, steps);
    },
    setDensity(scale) {
      embers.geometry.setDrawRange(0, Math.round(EMBERS * scale));
      smokeCount = Math.max(8, Math.round(SMOKE * scale));
    },
    setPixelRatio(px) {
      uniforms.px.value = px;
    },
  };
}
