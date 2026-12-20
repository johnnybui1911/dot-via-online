import * as THREE from "three";
import { canvasTexture, lerp, softDotTexture } from "./util.js";

// "Chính diện đêm rằm": full moon behind the gate, blue night fog that warms to gold after the burn.
export const NIGHT = {
  moonDirection: new THREE.Vector3(14, 30, -80).normalize(),
  moonSize: 7,
  skyTop: "#04060f",
  skyBottom: "#1b2450",
  fog: "#0a1024",
  fogGold: "#24150a",
  fogDensity: 0.02,
  moonLight: "#8fa8ff",
};

function speckle(ctx, rnd, w, h, n, colors, minR, maxR, alpha) {
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = alpha * (0.4 + rnd() * 0.6);
    ctx.fillStyle = colors[(rnd() * colors.length) | 0];
    ctx.beginPath();
    const r = () => minR + rnd() * (maxR - minR);
    ctx.ellipse(rnd() * w, rnd() * h, r(), r(), rnd() * 3, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function createAtmosphere(scene, rnd) {
  const dot = softDotTexture();
  scene.fog = new THREE.FogExp2(NIGHT.fog, NIGHT.fogDensity);
  const fogNight = new THREE.Color(NIGHT.fog);
  const fogGold = new THREE.Color(NIGHT.fogGold);

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(NIGHT.skyTop) },
      bottom: { value: new THREE.Color(NIGHT.skyBottom) },
      gold: { value: new THREE.Color("#7a4a16") },
      glow: { value: 0 },
    },
    vertexShader: "varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `varying vec3 vp; uniform vec3 top, bottom, gold; uniform float glow;
      void main(){ float h = normalize(vp).y; float t = pow(clamp(h*1.4+0.08,0.,1.), 0.55);
        vec3 c = mix(bottom, top, t);
        c += gold * glow * (1.-clamp(h*1.6,0.,1.)) * 1.1;
        gl_FragColor = vec4(c, 1.); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), skyMat));

  {
    const n = 900;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const e = Math.asin(0.08 + rnd() * 0.9);
      pos.set([Math.cos(a) * Math.cos(e) * 280, Math.sin(e) * 280, Math.sin(a) * Math.cos(e) * 280], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(
      g,
      new THREE.PointsMaterial({ color: "#dfe6ff", size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }),
    );
    scene.add(stars);
  }

  const moonPos = NIGHT.moonDirection.clone().multiplyScalar(240);
  {
    const tex = canvasTexture(256, 256, (ctx) => {
      const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0, "#fffbe8");
      g.addColorStop(1, "#ead9a8");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(128, 128, 126, 0, 7);
      ctx.fill();
      speckle(ctx, rnd, 256, 256, 26, ["#c9b98c", "#d8c89a"], 6, 26, 0.35);
    });
    const moon = new THREE.Mesh(
      new THREE.CircleGeometry(NIGHT.moonSize * 2.4, 48),
      new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: false, transparent: true }),
    );
    moon.position.copy(moonPos);
    moon.lookAt(0, 0, 0);
    scene.add(moon);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: dot, color: "#cdd6ff", transparent: true, opacity: 0.28, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    halo.position.copy(moonPos);
    halo.scale.setScalar(NIGHT.moonSize * 24);
    scene.add(halo);
  }

  {
    // Distant mountain ring, unlit silhouette against the sky.
    const seg = 96;
    const pos = [];
    const idx = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const h = 14 + Math.sin(a * 5) * 6 + Math.sin(a * 11 + 1) * 4 + Math.sin(a * 23 + 2) * 2 + rnd() * 2;
      pos.push(Math.cos(a) * 200, -2, Math.sin(a) * 200, Math.cos(a) * 200, h, Math.sin(a) * 200);
      if (i < seg) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const color = new THREE.Color(NIGHT.skyBottom).multiplyScalar(0.35);
    scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false })));
  }

  const mist = Array.from({ length: 12 }, () => {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: dot, color: NIGHT.moonLight, transparent: true, opacity: 0.07, depthWrite: false }),
    );
    s.userData = { x: (rnd() - 0.5) * 34, z: (rnd() - 0.5) * 26, sp: 0.15 + rnd() * 0.3, ph: rnd() * 6 };
    s.scale.set(14 + rnd() * 8, 3 + rnd() * 2, 1);
    scene.add(s);
    return s;
  });

  return {
    moonPosition: moonPos,
    // g: 0 = moonlit night, 1 = after-burn golden glow.
    update(t, g) {
      skyMat.uniforms.glow.value = g;
      scene.fog.color.copy(fogNight).lerp(fogGold, g);
      scene.fog.density = lerp(NIGHT.fogDensity, NIGHT.fogDensity * 0.45, g);
      const mistOpacity = lerp(0.075, 0.02, g);
      for (const s of mist) {
        const u = s.userData;
        s.position.set(((u.x + t * u.sp + 20) % 40) - 20, 0.7 + Math.sin(t * 0.2 + u.ph) * 0.3, u.z);
        s.material.opacity = mistOpacity;
      }
    },
  };
}
