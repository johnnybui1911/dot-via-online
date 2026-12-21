import * as THREE from "three";
import { FIRE_Y } from "./world.js";
import { PAPER_H, PAPER_Y0 } from "./sheet.js";
import { noiseGLSL } from "./glsl.js";
import { clamp01, lerp } from "../../util.js";

const FLAME_VERTEX = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }";

// Plump layered flames in peach, apricot and butter.
const FLAME_FRAGMENT = `${noiseGLSL} varying vec2 vUv; uniform float time, intensity, seed;
  void main(){
    float h = vUv.y, x = (vUv.x - .5) * 2.;
    vec2 q = vec2(x*1.1 + seed, h*1.5 - time*1.05);
    float n1 = fbm(q*1.2);
    float n2 = fbm(q*2.4 + vec2(n1*2.2, -time*.8));
    x += (n1-.5)*.7*h + (n2-.5)*.2*h + sin(time*1.9 + seed*3.)*.1*h;
    // teardrop: a round belly that tapers into a soft tip
    float width = 1.3 * pow(max(h, 0.) + .02, .36) * pow(max(1.-h, 0.), .9);
    float core = 1. - pow(abs(x)/max(width,.001), 1.6);
    float dens = clamp(core - h*(n2*.9+.1)*.3 - (1.-n1)*.1*h, 0., 1.);
    dens = pow(dens,.7);
    float t = dens * (1. - .3*h);
    vec3 c = mix(vec3(1.,.36,.22), vec3(1.12,.52,.16), smoothstep(0.,.3,t));    // coral edge -> apricot
    c = mix(c, vec3(1.25,.8,.2), smoothstep(.25,.6,t));                          // warm amber
    c = mix(c, vec3(1.45,1.22,.62), smoothstep(.58,.95,t));                      // butter core, never white-hot
    float a = smoothstep(.0,.55,dens) * intensity * .92;
    gl_FragColor = vec4(c * a, a);   // premultiplied, so the soft edge glows instead of darkening
  }`;

// Fire, embers, smoke, ground mist, a light beam, the dusk drizzle and the sparkles of the result.
// counts: { embers, glints, rain } sizes the particle systems.
export function createEffects(scene, rnd, { softDot, smokeTex, mistTex }, { px, counts }) {
  const fireU = { time: { value: 0 }, intensity: { value: 0 } };
  const paperFireU = { time: fireU.time, intensity: { value: 0 } };

  function makeFlame(w, h, sd, x, y, z, uniforms) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { time: uniforms.time, intensity: uniforms.intensity, seed: { value: sd } },
        vertexShader: FLAME_VERTEX,
        fragmentShader: FLAME_FRAGMENT,
      }),
    );
    m.userData = { w, h, x, y, z, ph: sd };
    m.renderOrder = 3;
    scene.add(m);
    return m;
  }
  const flames = [
    makeFlame(1.45, 2.1, 0, 0, FIRE_Y, 0, fireU),
    makeFlame(1.1, 1.65, 3.7, -0.24, FIRE_Y, 0.1, fireU),
    makeFlame(1.05, 1.5, 8.1, 0.26, FIRE_Y, -0.08, fireU),
    makeFlame(0.85, 1.15, 5.3, 0.05, FIRE_Y, 0.22, fireU),
  ];
  // small flames riding the burn front of the paper
  const frontFlames = [-0.4, 0, 0.4].map((dx, i) => makeFlame(0.64, 0.8, 11 + i * 2.7, dx, 0, 0.05, paperFireU));
  frontFlames.forEach((f) => (f.visible = false));
  const coalGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot, color: "#ff8a4a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  coalGlow.position.set(0, FIRE_Y + 0.2, 0);
  coalGlow.scale.set(2.0, 1.1, 1);
  scene.add(coalGlow);

  const emberMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { time: fireU.time, intensity: fireU.intensity, px },
    vertexShader: `attribute vec4 sd; uniform float time, px; varying float vA;
    void main(){
      float life = fract(time*(.08+sd.x*.12) + sd.y);
      float ang = sd.z*6.283 + time*(sd.x-.5)*1.5;
      float rad = .1 + life*(.4+sd.w*1.4);
      vec3 p = vec3(cos(ang)*rad + sin(time*1.3+sd.y*9.)*.3*life, ${FIRE_Y.toFixed(2)} + life*(2.6+sd.w*4.5), sin(ang)*rad + cos(time*1.1+sd.x*7.)*.2*life);
      vA = (1.-life) * smoothstep(0.,.05,life) * (.6 + .4*sin(time*9.+sd.y*30.));
      vec4 mv = modelViewMatrix * vec4(p,1.);
      gl_PointSize = px * (5. + sd.x*8.) / -mv.z * 2.2;
      gl_Position = projectionMatrix * mv;
    }`,
    fragmentShader: `uniform float intensity; varying float vA;
    void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,.0,d) * vA * intensity;
      gl_FragColor = vec4(vec3(2.,1.05,.45), a); }`,
  });
  {
    const n = counts.embers;
    const sd = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) sd[i] = rnd();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("sd", new THREE.BufferAttribute(sd, 4));
    const pts = new THREE.Points(g, emberMat);
    pts.frustumCulled = false;
    scene.add(pts);
  }
  const smoke = Array.from({ length: 16 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: "#d8cfe6", transparent: true, opacity: 0, depthWrite: false }));
    s.userData = { ph: i / 16, dx: rnd() - 0.5, dz: rnd() - 0.5, rot: rnd() * 6 };
    scene.add(s);
    return s;
  });
  const mist = Array.from({ length: 8 }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, color: "#a9a6e0", transparent: true, opacity: 0.1, depthWrite: false }));
    s.userData = { x: (rnd() - 0.5) * 40, z: -3 + rnd() * 9, sp: 0.1 + rnd() * 0.2, ph: rnd() * 6 };
    s.scale.set(14 + rnd() * 8, 2.6 + rnd() * 1.2, 1);
    scene.add(s);
    return s;
  });
  const mistDusk = new THREE.Color("#a9a6e0");
  const mistGold = new THREE.Color("#ffd9a8");
  const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot, color: "#ffdc9a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  beam.position.set(0, 7, -1);
  beam.scale.set(11, 22, 1);
  scene.add(beam);

  // light drizzle for the slow, unlucky evening
  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { time: fireU.time, amount: { value: 1 }, px },
    vertexShader: `attribute float ph; uniform float time, px; varying float vA;
    void main(){ vec3 p = position; p.y = mod(p.y - time*(6.+ph*3.), 13.); p.x += (p.y-6.)*.05;
      vA = .45+.55*ph; vec4 mv = modelViewMatrix*vec4(p,1.); gl_PointSize = px*(46.+ph*26.)/-mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float amount; varying float vA;
    void main(){ vec2 q = gl_PointCoord-.5; float a = smoothstep(.06,0.,abs(q.x - q.y*.05)) * smoothstep(.5,.1,abs(q.y)) * vA * amount;
      gl_FragColor = vec4(.82,.86,1., a*.8); }`,
  });
  const rain = (() => {
    const n = counts.rain;
    const pos = new Float32Array(n * 3);
    const ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(rnd() - 0.5) * 30, rnd() * 13, -4 + rnd() * 15], i * 3);
      ph[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("ph", new THREE.BufferAttribute(ph, 1));
    const pts = new THREE.Points(g, rainMat);
    pts.frustumCulled = false;
    scene.add(pts);
    return pts;
  })();

  // sparkles that drift through the lit shop once the luck has arrived
  const glintMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { time: fireU.time, glow: { value: 0 }, px },
    vertexShader: `attribute float ph; uniform float time, px; varying float vA;
    void main(){ vec3 p = position; p.y += sin(time*.4+ph*6.)*.4; p.x += sin(time*.3+ph*11.)*.3;
      vA = pow(max(.5+.5*sin(time*(1.5+ph*3.)+ph*40.), 0.), 6.);
      vec4 mv = modelViewMatrix * vec4(p,1.); gl_PointSize = px*(54.+ph*70.)/-mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float glow; varying float vA;
    void main(){ vec2 q = abs(gl_PointCoord-.5); float d = length(q);
      float a = (smoothstep(.18,0.,d)*.7 + smoothstep(.035,0.,min(q.x,q.y))*smoothstep(.5,.04,d)) * vA * glow;
      gl_FragColor = vec4(vec3(1.9,1.6,1.)*a, a); }`,
  });
  {
    const n = counts.glints;
    const pos = new Float32Array(n * 3);
    const ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(rnd() - 0.5) * 20, 0.2 + rnd() * 9, -3.5 + rnd() * 13], i * 3);
      ph[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("ph", new THREE.BufferAttribute(ph, 1));
    const pts = new THREE.Points(g, glintMat);
    pts.frustumCulled = false;
    scene.add(pts);
  }

  let drizzleAllowed = true;
  return {
    // Returns the fire light and brazier intensity the caller needs: the flicker is shared.
    // s: { t, fire, g, burn (paper burn 0..1), burning, camera, paperLit }
    update({ t, fire, g, burn, burning, camera }) {
      fireU.time.value = t;
      fireU.intensity.value = fire;
      // flames follow the camera as cylindrical billboards
      for (const f of flames) {
        const u = f.userData;
        const s = 0.25 + fire * 0.42 + Math.sin(t * 2.6 + u.ph) * 0.035 * fire;
        f.scale.set(0.62 + fire * 0.22, s, 1);
        f.position.set(u.x + Math.sin(t * 1.5 + u.ph) * 0.03, u.y + (u.h * s) / 2 - 0.08, u.z);
        f.rotation.y = Math.atan2(camera.position.x - f.position.x, camera.position.z - f.position.z);
        f.visible = fire > 0.01;
      }
      // flames riding the paper's burn front
      const frontV = burn * 1.45 - 0.25;
      const frontOn = burning && burn > 0.01 && burn < 0.995 && frontV < 0.97;
      paperFireU.intensity.value = frontOn ? 1 : 0;
      const frontY = PAPER_Y0 + clamp01(frontV + 0.02) * PAPER_H;
      frontFlames.forEach((f, i) => {
        f.visible = frontOn;
        const u = f.userData;
        const s = (0.75 + 0.3 * Math.sin(t * 4 + i * 2)) * (1 - burn * 0.3);
        f.scale.set(1, s, 1);
        f.position.set(u.x * (1 - burn * 0.1), frontY + (u.h * s) / 2 - 0.04, 0.05);
        f.rotation.y = Math.atan2(camera.position.x - f.position.x, camera.position.z - f.position.z);
      });
      smoke.forEach((s) => {
        const u = s.userData;
        const life = (t * 0.09 + u.ph) % 1;
        const amt = (0.01 + fire * 0.11) * Math.sin(life * Math.PI);
        s.position.set(u.dx * life * 2.4 + Math.sin(t * 0.5 + u.ph * 9) * 0.3 * life, FIRE_Y + 1.0 + life * 6.5, u.dz * life * 2.4);
        s.scale.setScalar(0.6 + life * 3.6);
        s.material.rotation = u.rot + t * 0.1 * (u.dx > 0 ? 1 : -1);
        s.material.opacity = amt;
      });
      mist.forEach((s) => {
        const u = s.userData;
        s.position.set(((u.x + t * u.sp + 24) % 48) - 24, 0.7 + Math.sin(t * 0.2 + u.ph) * 0.2, u.z);
        s.material.opacity = lerp(0.1, 0.07, g);
        s.material.color.copy(mistDusk).lerp(mistGold, g);
      });
      beam.material.opacity = g * 0.05 * (0.9 + 0.1 * Math.sin(t * 2));
      glintMat.uniforms.glow.value = g;
      rainMat.uniforms.amount.value = 1 - g;
      rain.visible = drizzleAllowed && g < 0.99;
    },
    setCoalGlow(opacity) {
      coalGlow.material.opacity = opacity;
      coalGlow.visible = opacity > 0.002;
    },
    setDrizzle(on) {
      drizzleAllowed = on;
    },
    hideFrontFlames() {
      frontFlames.forEach((f) => (f.visible = false));
    },
  };
}
