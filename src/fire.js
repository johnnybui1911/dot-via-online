import * as THREE from "three";

const fireVert = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fireFrag = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uSeed;
uniform float uIntensity;
uniform float uWidth;
uniform float uCore;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z
  );
}
float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p = p * 2.11 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}

void main() {
  float y = vUv.y;
  float x = (vUv.x - 0.5) * 2.0;
  float t = uTime;

  vec3 p = vec3(x * 1.7, y * 2.6 - t * 1.55, uSeed);
  float n = fbm(p);
  float n2 = fbm(p * 2.3 + vec3(2.4, -t * 0.35, uSeed + 1.7));
  float n3 = fbm(vec3(x * 4.2, y * 5.0 - t * 2.4, uSeed + 5.0));

  float sway = (n - 0.5) * (0.18 + y * 0.95);
  float xx = x + sway;

  float w = max(0.18, uWidth);
  float tongueA = exp(-pow((xx + 0.26 + 0.07 * sin(t * 2.3 + uSeed)) / (0.32 * w), 2.0));
  float tongueB = exp(-pow((xx - 0.22 + 0.08 * sin(t * 1.7 + uSeed * 1.4)) / (0.26 * w), 2.0));
  float tongueC = exp(-pow((xx + 0.02 * sin(t * 3.1 + uSeed)) / (0.20 * w), 2.0));
  float body = max(tongueC, max(tongueA * 0.9, tongueB * 0.86));

  float tip = 0.58 + 0.28 * n2;
  float heightMask = smoothstep(0.0, 0.06, y) * (1.0 - smoothstep(tip, 1.02, y + (n - 0.5) * 0.16));
  float taper = mix(1.05, 0.12, pow(clamp(y, 0.0, 1.0), 1.05));
  float density = body * taper * heightMask;
  density += (n2 - 0.42) * 0.62 * heightMask * max(0.0, 1.0 - abs(xx) * 1.15);
  density -= (1.0 - n3) * 0.42 * y;
  density = clamp(density, 0.0, 1.0);

  float core = pow(density, 1.25) * (1.0 - y * 0.62) * uCore;
  vec3 col = vec3(0.42, 0.03, 0.0);
  col = mix(col, vec3(0.95, 0.18, 0.02), smoothstep(0.10, 0.36, density));
  col = mix(col, vec3(1.0, 0.48, 0.06), smoothstep(0.32, 0.62, density));
  col = mix(col, vec3(1.0, 0.78, 0.22), smoothstep(0.55, 0.82, density + core * 0.2));
  col = mix(col, vec3(1.0, 0.95, 0.72), smoothstep(0.72, 1.0, core + density * 0.15));
  col *= uIntensity * (0.55 + 0.85 * density);

  float alpha = smoothstep(0.07, 0.34, density) * (0.42 + 0.58 * density);
  alpha *= smoothstep(0.0, 0.04, y);
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

function makeTongue({ width, height, seed, intensity, core, additive }) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uIntensity: { value: intensity },
      uWidth: { value: width },
      uCore: { value: core },
    },
    vertexShader: fireVert,
    fragmentShader: fireFrag,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.position.y = height / 2;
  mesh.renderOrder = 8;
  mesh.frustumCulled = false;
  return mesh;
}

export function createFlameCluster({ scale = 1 } = {}) {
  const group = new THREE.Group();
  const tongues = [];
  const specs = [
    { x: 0.0, z: 0.0, w: 1.15, h: 1.7, seed: 0.4, intensity: 1.05, core: 1.0, rot: 0.0, additive: false },
    { x: -0.22, z: 0.04, w: 0.72, h: 1.35, seed: 2.2, intensity: 1.0, core: 0.8, rot: 0.7, additive: true },
    { x: 0.24, z: 0.02, w: 0.68, h: 1.48, seed: 4.8, intensity: 1.05, core: 0.85, rot: -0.55, additive: true },
    { x: -0.08, z: 0.08, w: 0.46, h: 1.15, seed: 7.1, intensity: 1.2, core: 1.25, rot: 1.15, additive: true },
    { x: 0.1, z: -0.05, w: 0.4, h: 0.95, seed: 9.4, intensity: 1.15, core: 1.3, rot: -1.2, additive: true },
  ];

  specs.forEach((spec) => {
    const tongue = makeTongue({
      width: spec.w * scale,
      height: spec.h * scale,
      seed: spec.seed,
      intensity: spec.additive ? spec.intensity * 0.72 : spec.intensity,
      core: spec.core,
      additive: spec.additive,
    });
    tongue.position.x = spec.x * scale;
    tongue.position.z = spec.z * scale;
    tongue.rotation.y = spec.rot;
    tongue.userData.baseHeight = spec.h * scale;
    group.add(tongue);
    tongues.push(tongue);
  });

  group.userData.tongues = tongues;
  group.userData.scale = scale;
  return group;
}

export function updateFlameCluster(group, time, intensity, heightScale) {
  const tongues = group.userData.tongues || [];
  tongues.forEach((tongue, index) => {
    tongue.material.uniforms.uTime.value = time * (1.0 + index * 0.07) + index;
    tongue.material.uniforms.uIntensity.value = intensity * (0.9 + (index % 3) * 0.06);
    const flicker = 0.92 + Math.sin(time * (7.5 + index) + index) * 0.08;
    const h = tongue.userData.baseHeight * heightScale * flicker;
    tongue.scale.y = h / tongue.userData.baseHeight;
    tongue.position.y = h / 2;
  });
}

export function createEmbers(count = 180) {
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() - 0.5) * 1.6;
    positions[i * 3 + 1] = Math.random() * 3.2;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 1.1;
    phases[i] = Math.random() * Math.PI * 2;
    speeds[i] = 0.35 + Math.random() * 0.8;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uRise: { value: 1 },
    },
    vertexShader: `
      attribute float aPhase;
      attribute float aSpeed;
      uniform float uTime;
      uniform float uRise;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float life = fract(p.y / 3.2 + uTime * aSpeed * 0.18 * uRise);
        p.y = life * 3.4 * uRise;
        p.x += sin(uTime * 1.7 + aPhase) * 0.18 * life;
        p.z += cos(uTime * 1.3 + aPhase) * 0.1;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (3.0 + 4.5 * (1.0 - life)) * (16.0 / -mv.z);
        vAlpha = (1.0 - life) * smoothstep(0.0, 0.08, life);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.0, d);
        vec3 col = mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.86, 0.4), glow);
        gl_FragColor = vec4(col, glow * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 9;
  return points;
}
