import * as THREE from "three";
import { scatterGLSL } from "./fog.js";
import { lerp } from "./util.js";

// "Chính diện đêm rằm": full moon behind the gate, thin moonlit clouds, blue night air that
// warms a little near the ground once the lamps are lit.
export const NIGHT = {
  moonDirection: new THREE.Vector3(14, 30, -80).normalize(),
  moonRadius: 0.032, // radians; larger than the real moon, as a long lens would show it
  skyTop: "#02040b",
  skyHorizon: "#121a36",
  fog: "#0b1226",
  fogGold: "#1a120c",
  mist: "#2b3558",
  mistGold: "#5a4128",
  fogDensity: 0.016,
  moonLight: "#9fb4ff",
};

const skyNoiseGLSL = /* glsl */ `
float skHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float skNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(skHash(i), skHash(i + vec2(1, 0)), f.x), mix(skHash(i + vec2(0, 1)), skHash(i + vec2(1, 1)), f.x), f.y);
}
float skFbm(vec2 p) {
  float s = 0., a = .5;
  for (int i = 0; i < 5; i++) { s += a * skNoise(p); p = p * 2.07 + vec2(3.1, 1.7); a *= .5; }
  return s;
}
uniform float skyTime;
// Thin altocumulus layer: 0 = clear, 1 = opaque cloud.
float cloudCover(vec3 d) {
  if (d.y <= 0.) return 0.;
  vec2 uv = d.xz / (d.y + .18) * 1.3 + vec2(skyTime * .012, skyTime * .004);
  float base = skFbm(uv);
  float wisps = skFbm(uv * 3.1 + vec2(-skyTime * .02, 0.));
  float c = smoothstep(.48, .78, base * .75 + wisps * .35);
  return c * smoothstep(.02, .25, d.y) * .85;
}`;

function skyMaterial(fogUniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      ...fogUniforms,
      top: { value: new THREE.Color(NIGHT.skyTop) },
      horizon: { value: new THREE.Color(NIGHT.skyHorizon) },
      gold: { value: new THREE.Color("#6a3a12") },
      moonDir: { value: NIGHT.moonDirection.clone() },
      moonColor: { value: new THREE.Color("#fff3dc") },
      glow: { value: 0 },
      skyTime: { value: 0 },
    },
    vertexShader: /* glsl */ `varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `varying vec3 vDir;
      uniform vec3 top, horizon, gold, moonDir, moonColor;
      uniform float glow;
      ${skyNoiseGLSL}
      ${scatterGLSL}
      uniform float fogScatterGain;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 c = mix(horizon, top, pow(clamp(h * 1.25 + .03, 0., 1.), .5));
        // Below the horizon the far hills cover the sky; keep it dark there.
        c *= smoothstep(-.2, .0, h) * .7 + .3;
        float cosA = dot(d, moonDir);
        float ang = acos(clamp(cosA, -1., 1.));
        // Moonlight scattered by the air: a tight aureole and a broad haze.
        vec3 aureole = moonColor * (exp(-ang * 26.) * .55 + exp(-ang * 5.) * .08);
        c += aureole * vec3(.75, .82, 1.);
        // The moon disc: maria, a few craters and slight limb darkening.
        float r = ang / ${NIGHT.moonRadius.toFixed(4)};
        if (r < 1.2) {
          vec3 side = normalize(cross(moonDir, vec3(0, 1, 0)));
          vec3 up = cross(side, moonDir);
          vec2 q = vec2(dot(d, side), dot(d, up)) / ${NIGHT.moonRadius.toFixed(4)};
          float maria = smoothstep(.45, .7, skFbm(q * 1.6 + vec2(4.2, 1.3)));
          float craters = skFbm(q * 7. + 9.) * .35;
          float limb = sqrt(max(1. - dot(q, q), 0.));
          vec3 disc = moonColor * (1. - maria * .38 - craters * .25) * (.72 + .28 * limb) * 2.6;
          float edge = 1. - smoothstep(1. - fwidth(r) * 1.5, 1., r);
          c = mix(c, disc, edge);
        }
        // Clouds: dark where away from the moon, silver-edged near it.
        float cover = cloudCover(d);
        vec3 cloudLit = mix(horizon * 1.3, vec3(.32, .36, .48), .4) + moonColor * (exp(-ang * 7.) * .9 + exp(-ang * 2.) * .08);
        c = mix(c, cloudLit * .55, cover);
        // Warm light from the lit courtyard reflected by the low air.
        c += gold * glow * (1. - smoothstep(0., .35, h)) * .35;
        c += fogScatter(cameraPosition, d, 45.) * fogScatterGain * .2;
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function starMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { skyTime: { value: 0 }, px: { value: 1 }, visibility: { value: 1 } },
    vertexShader: /* glsl */ `attribute float mag; uniform float px, visibility; varying float vA;
      ${skyNoiseGLSL}
      void main() {
        vec3 d = normalize(position);
        float twinkle = .75 + .25 * sin(skyTime * (2. + mag * 5.) + mag * 91.);
        vA = mag * twinkle * (1. - cloudCover(d)) * smoothstep(.05, .3, d.y) * visibility;
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        gl_PointSize = px * (1. + mag * 1.6);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `varying float vA;
      void main() {
        float d = length(gl_PointCoord - .5);
        float a = smoothstep(.5, .1, d) * vA;
        gl_FragColor = vec4(vec3(.85, .9, 1.) * a, a);
        #include <colorspace_fragment>
      }`,
  });
}

function hills(rnd, radius, base, amp, color) {
  const seg = 160;
  const pos = [];
  const idx = [];
  const phase = rnd() * 10;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const h =
      base +
      amp * (Math.sin(a * 3 + phase) * 0.5 + Math.sin(a * 7 + 1 + phase) * 0.3 + Math.sin(a * 17 + 2) * 0.15) +
      rnd() * amp * 0.12;
    pos.push(Math.cos(a) * radius, -2, Math.sin(a) * radius, Math.cos(a) * radius, h, Math.sin(a) * radius);
    if (i < seg) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false }));
}

export function createAtmosphere(scene, rnd, fogUniforms) {
  scene.fog = new THREE.FogExp2(NIGHT.fog, NIGHT.fogDensity);
  const fogNight = new THREE.Color(NIGHT.fog);
  const fogGold = new THREE.Color(NIGHT.fogGold);
  const mistNight = new THREE.Color(NIGHT.mist);
  const mistGold = new THREE.Color(NIGHT.mistGold);

  const sky = skyMaterial(fogUniforms);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), sky);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);

  const stars = starMaterial();
  {
    const n = 1400;
    const pos = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const e = Math.asin(0.05 + rnd() * 0.93);
      pos.set([Math.cos(a) * Math.cos(e) * 280, Math.sin(e) * 280, Math.sin(a) * Math.cos(e) * 280], i * 3);
      mag[i] = Math.pow(rnd(), 3.5); // many faint stars, few bright ones
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("mag", new THREE.BufferAttribute(mag, 1));
    const points = new THREE.Points(g, stars);
    points.renderOrder = -9;
    points.frustumCulled = false;
    scene.add(points);
  }

  // Two ridges: the far one paler with haze, the near one almost black.
  const far = hills(rnd, 230, 16, 14, new THREE.Color("#0e1530"));
  const near = hills(rnd, 190, 7, 8, new THREE.Color("#05070f"));
  far.renderOrder = -8;
  near.renderOrder = -7;
  scene.add(far, near);

  const skyUniforms = sky.uniforms;
  return {
    moonPosition: NIGHT.moonDirection.clone().multiplyScalar(240),
    // A copy of the sky for environment-map capture (fits inside the capture camera's far plane).
    createEnvironmentSky() {
      const group = new THREE.Group();
      group.add(new THREE.Mesh(new THREE.SphereGeometry(80, 48, 24), sky));
      const ridge = hills(rnd, 70, 3, 3, new THREE.Color("#070a16"));
      group.add(ridge);
      group.setGlow = (value) => (sky.uniforms.glow.value = value);
      return group;
    },
    setPixelRatio(px) {
      stars.uniforms.px.value = px;
    },
    // g: 0 = moonlit night, 1 = after-burn golden glow.
    update(t, g) {
      skyUniforms.glow.value = g;
      skyUniforms.skyTime.value = t;
      stars.uniforms.skyTime.value = t;
      stars.uniforms.visibility.value = lerp(1, 0.6, g);
      scene.fog.color.copy(fogNight).lerp(fogGold, g * 0.7);
      scene.fog.density = lerp(NIGHT.fogDensity, NIGHT.fogDensity * 0.7, g);
      fogUniforms.fogMistColor.value.copy(mistNight).lerp(mistGold, g);
      fogUniforms.fogDrift.value.set(t * 0.05, t * 0.018);
      fogUniforms.fogHeight.value.x = lerp(0.09, 0.05, g);
    },
  };
}
