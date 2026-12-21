import * as THREE from "three";
import { canvasTex } from "./canvas.js";
import { lerp } from "../../util.js";

// Soft studio reflections for the gold and the glazes, as a prefiltered render target.
export function buildEnvironment(renderer) {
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
      vec3 top = vec3(.34,.34,.52), hor = vec3(.62,.5,.5), bot = vec3(.3,.25,.24);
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
  panel(18, 12, [-22, 34, 24], [3.2, 3.4, 4.6]); // cool sky softbox
  panel(10, 10, [-34, 6, 4], [3.6, 2.5, 1.5]); // warm lamps either side
  panel(10, 10, [34, 6, 4], [3.6, 2.5, 1.5]);
  panel(34, 34, [0, 52, 0], [1.7, 1.45, 1.25]); // gentle overhead
  panel(10, 5, [4, 4, 40], [2.4, 2.0, 1.7]); // fill from the viewer side
  const target = pmrem.fromScene(s, 0.04);
  pmrem.dispose();
  s.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return target; // the caller owns the render target and disposes it
}

// Sky, stars, moon, clouds and hills. Returns the handles the mood update drives.
export function buildSky(scene, rnd, { softDot, pixelRatio }) {
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { glow: { value: 0 } },
    vertexShader: "varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `varying vec3 vp; uniform float glow;
    void main(){ float h = normalize(vp).y;
      vec3 top = mix(vec3(.055,.065,.2), vec3(.34,.35,.66), glow);      // indigo dusk -> soft lavender
      vec3 mid = mix(vec3(.13,.13,.3), vec3(.9,.6,.42), glow);        // blue-lavender -> peach
      vec3 hor = mix(vec3(.3,.25,.4), vec3(1.,.8,.4), glow);      // dusty mauve -> butter gold
      float t = clamp(h,0.,1.);
      vec3 c = mix(hor, mid, smoothstep(0.,.2,t)); c = mix(c, top, smoothstep(.14,.75,t));
      gl_FragColor = vec4(c,1.); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), skyMat));

  const n = 150;
  const starPos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (1.05 + rnd() * 0.9);
    const e = Math.asin(0.16 + rnd() * 0.7); // only the half of the sky the camera faces
    starPos.set([Math.cos(a) * Math.cos(e) * 300, Math.sin(e) * 300, Math.sin(a) * Math.cos(e) * 300], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ map: softDot, color: "#fff3cf", size: 5 * pixelRatio, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8, depthWrite: false }),
  );
  scene.add(stars);

  const moonPos = new THREE.Vector3(7.5, 25, -52);
  const moon = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 7),
    new THREE.MeshBasicMaterial({
      transparent: true,
      fog: false,
      depthWrite: false,
      map: canvasTex(256, 256, (ctx) => {
        const g = ctx.createRadialGradient(108, 100, 10, 128, 128, 120);
        g.addColorStop(0, "#fffdf0");
        g.addColorStop(0.8, "#fff0cc");
        g.addColorStop(0.97, "#ffe6bb");
        g.addColorStop(1, "rgba(255,230,187,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(128, 128, 122, 0, 7);
        ctx.fill();
        ctx.fillStyle = "rgba(244,190,170,.4)";
        for (const [x, y, r] of [[88, 96, 20], [150, 76, 12], [160, 150, 26], [100, 166, 13], [186, 112, 9]]) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, 7);
          ctx.fill();
        }
      }),
    }),
  );
  moon.position.copy(moonPos);
  scene.add(moon);
  const moonHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: softDot, color: "#cfc8ff", transparent: true, opacity: 0.3, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  moonHalo.position.copy(moonPos).multiplyScalar(1.02);
  moonHalo.scale.setScalar(30);
  scene.add(moonHalo);

  // Fluffy clouds: clusters of matte spheres, lit like everything else.
  const cloudMat = new THREE.MeshStandardMaterial({ color: "#f3effa", roughness: 1, emissive: "#6f73b4", emissiveIntensity: 0.5, fog: false });
  const cloudDusk = new THREE.Color("#6f73b4");
  const cloudGold = new THREE.Color("#ffb690");
  const puffGeos = new Map();
  const puff = (r) => {
    if (!puffGeos.has(r)) puffGeos.set(r, new THREE.SphereGeometry(r, 16, 12));
    return puffGeos.get(r);
  };
  const clouds = [[-10, 20, -50, 1.5], [14, 16, -56, 1.9], [-22, 28, -70, 2.4], [3, 31, -76, 2.2], [27, 27, -64, 2], [-36, 18, -58, 1.9], [40, 15, -52, 1.6]].map(([x, y, z, s], i) => {
    const g = new THREE.Group();
    [[0, 0, 0, 2], [1.9, -0.2, 0.2, 1.5], [-1.9, -0.3, 0.1, 1.4], [0.9, 0.8, -0.2, 1.3], [-0.9, 0.6, 0.3, 1.2], [3.2, -0.6, 0, 0.9], [-3.1, -0.7, 0, 0.9]].forEach(([a, b, c, r]) => {
      const m = new THREE.Mesh(puff(r), cloudMat);
      m.position.set(a, b, c);
      m.scale.y = 0.8;
      g.add(m);
    });
    g.position.set(x, y, z);
    g.scale.setScalar(s);
    g.userData = { x, sp: 0.12 + (i % 3) * 0.05 };
    scene.add(g);
    return g;
  });

  const hillMats = ["#a9c6a4", "#b9cfa8", "#9dbba6"].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
  const hillGeo = new THREE.SphereGeometry(1, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  [[-30, -44, 30, 12, 0], [26, -50, 34, 15, 1], [-4, -66, 44, 13, 2], [58, -34, 26, 10, 0], [-62, -30, 28, 11, 1], [-48, -70, 40, 17, 2], [50, -78, 44, 18, 0]].forEach(([x, z, r, h, k]) => {
    const m = new THREE.Mesh(hillGeo, hillMats[k]);
    m.scale.set(r, h, r * 0.8);
    m.position.set(x, -0.6, z);
    scene.add(m);
  });

  const colors = { cloudDusk, cloudGold };
  return {
    stars,
    moon,
    moonHalo,
    // g: 0 (dusk) .. 1 (golden), t: seconds, camera: the moon always faces it.
    update(g, t, camera) {
      skyMat.uniforms.glow.value = g;
      stars.material.opacity = lerp(0.8, 0.3, g) * (0.9 + 0.1 * Math.sin(t * 1.7));
      moon.material.color.setRGB(lerp(0.86, 1.25, g), lerp(0.88, 1.15, g), lerp(1.0, 0.95, g));
      moon.lookAt(camera.position);
      moonHalo.material.opacity = lerp(0.28, 0.5, g);
      moonHalo.material.color.setRGB(lerp(0.8, 1, g), lerp(0.78, 0.85, g), lerp(1, 0.6, g));
      cloudMat.emissive.copy(colors.cloudDusk).lerp(colors.cloudGold, g);
      cloudMat.emissiveIntensity = lerp(0.5, 0.62, g);
      for (const c of clouds) c.position.x = c.userData.x + Math.sin(t * 0.05 * c.userData.sp * 8 + c.userData.x) * 1.2;
    },
    setPixelRatio(pr) {
      stars.material.size = 5 * pr;
    },
  };
}
