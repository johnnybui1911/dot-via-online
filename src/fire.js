import * as THREE from "three";
import { noiseGLSL, planeVertexGLSL, softDotTexture } from "./util.js";

const EMBERS = 260;
const SMOKE = 16;

// Fire in the burner: billboard flame tongues, rising embers, incense smoke, a glowing ash bed
// and the warm light shaft that stands over the burner after the burn.
export function createFire(scene, { origin, rnd }) {
  const dot = softDotTexture();
  const uniforms = {
    time: { value: 0 },
    intensity: { value: 0 },
    origin: { value: origin.clone() },
    px: { value: 1 },
  };

  const flames = [
    [1.9, 2.4, 0.0, 0, 0],
    [1.5, 1.9, 3.7, -0.25, 0.1],
    [1.4, 1.6, 8.1, 0.27, -0.08],
    [1.2, 1.3, 5.3, 0.05, 0.22],
  ].map(([w, h, seed, x, z]) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: { time: uniforms.time, intensity: uniforms.intensity, seed: { value: seed } },
        vertexShader: planeVertexGLSL,
        fragmentShader: `${noiseGLSL} varying vec2 vUv; uniform float time, intensity, seed;
          void main(){
            vec2 uv = vUv;
            float n = fbm(vec2(uv.x*3.2+seed, uv.y*2.6 - time*2.1));
            float n2 = fbm(vec2(uv.x*7.+seed*2., uv.y*5. - time*3.4));
            float x = (uv.x-.5)*2. + (n-.5)*.9*uv.y;
            float radius = .95 * sqrt(clamp(uv.y*7.,0.,1.)) * pow(1.-uv.y, .85);
            float f = clamp(1. - abs(x)/max(radius,.001), 0., 1.);
            f = smoothstep(.12, .95, f*(.6+.8*n) + (n2-.5)*.35);
            vec3 c = mix(vec3(1.,.2,.02), vec3(1.,.62,.12), smoothstep(0.,.45,f));
            c = mix(c, vec3(1.,.9,.6), smoothstep(.6,1.,f));
            gl_FragColor = vec4(c * f * intensity * 1.5, f * intensity);
          }`,
      }),
    );
    mesh.position.set(origin.x + x, origin.y + h / 2 - 0.08, origin.z + z);
    mesh.userData = { h, x, z };
    mesh.renderOrder = 8;
    scene.add(mesh);
    return mesh;
  });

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
      vertexShader: `attribute vec4 sd; uniform float time, px; uniform vec3 origin; varying float vA;
        void main(){
          float life = fract(time*(.12+sd.x*.18) + sd.y);
          float ang = sd.z*6.283 + time*(sd.x-.5)*1.5;
          float rad = .15 + life*(.6+sd.w*1.8);
          vec3 p = origin + vec3(cos(ang)*rad + sin(time*1.3+sd.y*9.)*.25*life, life*(3.5+sd.w*5.), sin(ang)*rad);
          vA = (1.-life) * smoothstep(0.,.08,life);
          vec4 mv = modelViewMatrix * vec4(p,1.);
          gl_PointSize = px * (10.+sd.x*16.) / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float intensity; varying float vA;
        void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,.0,d) * vA * intensity;
          gl_FragColor = vec4(vec3(1.,.55,.14)*a*3., a); }`,
    });
    const points = new THREE.Points(g, material);
    points.frustumCulled = false;
    points.renderOrder = 9;
    scene.add(points);
    return points;
  })();

  const smoke = Array.from({ length: SMOKE }, (_, i) => {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: dot, color: "#8a90a8", transparent: true, opacity: 0, depthWrite: false }),
    );
    s.userData = { ph: i / SMOKE, dx: rnd() - 0.5, dz: rnd() - 0.5 };
    scene.add(s);
    return s;
  });

  // Glowing ash bed: an additive disc lying on the ash surface, brighter as the fire grows.
  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.5),
    new THREE.MeshBasicMaterial({ map: dot, color: "#ff5a14", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  bed.rotation.x = -Math.PI / 2;
  bed.position.copy(origin).y += 0.02;
  scene.add(bed);

  const beam = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: dot, color: "#ffc86a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  beam.position.set(origin.x, origin.y + 5, origin.z);
  beam.scale.set(9, 20, 1);
  scene.add(beam);

  let smokeCount = SMOKE;

  return {
    // fire: 0 = cold ash, 1 = full blaze. glow: after-burn golden mood. burning: paper is on fire.
    update({ t, fire, glow, burning, camera }) {
      uniforms.time.value = t;
      uniforms.intensity.value = fire;
      const s = 0.35 + fire * 0.85 + (burning ? 0.25 : 0);
      for (const f of flames) {
        f.visible = fire > 0.002;
        f.rotation.y = Math.atan2(camera.position.x - f.position.x, camera.position.z - f.position.z);
        f.scale.set(0.7 + fire * 0.4, s, 1);
        f.position.y = origin.y + (f.userData.h * s) / 2 - 0.08;
      }
      embers.visible = fire > 0.002;
      bed.material.color.setRGB(1, 0.35, 0.08).multiplyScalar(0.12 + fire * 0.9);

      const amount = 0.05 + fire * 0.16;
      smoke.forEach((sprite, i) => {
        sprite.visible = i < smokeCount;
        const u = sprite.userData;
        const life = (t * 0.09 + u.ph) % 1;
        sprite.position.set(
          origin.x + u.dx * life * 2.4 + Math.sin(t * 0.5 + u.ph * 9) * 0.3 * life,
          origin.y + 0.6 + life * 8,
          origin.z + u.dz * life * 2.4,
        );
        sprite.scale.setScalar(0.5 + life * 4.5);
        sprite.material.opacity = amount * Math.sin(life * Math.PI);
      });
      beam.material.opacity = glow * 0.16 * (0.9 + 0.1 * Math.sin(t * 2));
      beam.visible = glow > 0.002;
    },
    setDensity(scale) {
      embers.geometry.setDrawRange(0, Math.round(EMBERS * scale));
      smokeCount = Math.max(6, Math.round(SMOKE * scale));
    },
    setPixelRatio(px) {
      uniforms.px.value = px;
    },
  };
}
