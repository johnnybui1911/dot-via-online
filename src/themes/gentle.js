import * as THREE from "three";
import { createSanitizePass } from "../sanitize-pass.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { createQuality, pickInitialTier, TIERS, tiersFrom } from "../quality.js";
import { clamp01, createRandom, lerp, smooth } from "../util.js";
import { createGentleCamera } from "./gentle/camera.js";
import { createSoftTextures } from "./gentle/canvas.js";
import { disposeScene } from "./gentle/dispose.js";
import { createEffects } from "./gentle/effects.js";
import { burnStages, fovFor, widePose } from "./gentle/logic.js";
import { createPaperMesh, createSheet } from "./gentle/sheet.js";
import { createShowers } from "./gentle/shower.js";
import { buildEnvironment, buildSky } from "./gentle/sky.js";
import { buildWorld, FIRE_Y } from "./gentle/world.js";

// What each render tier changes. The tiers map onto the stepwise degrade of the original
// diorama: high is everything on, medium drops the fire's shadow and a fifth of the falling
// pieces, low also renders at pixel ratio 1 and drops the drizzle. The tier table of the shell
// supplies the pixel ratio.
const PROFILES = {
  high: { fireShadow: true, drizzle: true, share: 1 },
  medium: { fireShadow: false, drizzle: true, share: 0.8 },
  low: { fireShadow: false, drizzle: false, share: 0.6 },
};
const FIRE_SHADOW_SIZE = 512;

const COUNTS = {
  full: { coins: 460, ingots: 90, notes: 150, hearts: 54, stars: 54, petals: 130, rain: 460, embers: 200, glints: 340 },
  light: { coins: 300, ingots: 56, notes: 100, hearts: 34, stars: 34, petals: 80, rain: 280, embers: 120, glints: 200 },
};

const CONTEXT_RESTORE_TIMEOUT_MS = 3000;

// A canvas whose previous scene was disposed gets its WebGL context restored a moment later;
// wait for that instead of failing on a lost context.
function waitForContext(canvas) {
  const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
  if (!gl?.isContextLost()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      canvas.removeEventListener("webglcontextrestored", onRestored);
      reject(new Error("The WebGL context of the canvas was lost and did not come back"));
    }, CONTEXT_RESTORE_TIMEOUT_MS);
    const onRestored = () => {
      window.clearTimeout(timer);
      resolve();
    };
    canvas.addEventListener("webglcontextrestored", onRestored, { once: true });
  });
}

// "Nhẹ nhàng": a cosy pastel little shop at dusk, built like a clay diorama. Dim and drizzly
// before the burn; peach-gold, lit up and raining luck after it. Same interface as the courtyard.
export async function createScene(canvas, { onProgress = () => {}, onUserCamera = () => {} } = {}) {
  onProgress(0);
  await waitForContext(canvas);
  const forcedTier = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("tier") : null;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  const firstTier = forcedTier && TIERS[forcedTier] ? forcedTier : pickInitialTier(renderer);
  const counts = firstTier === "high" ? COUNTS.full : COUNTS.light;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps pastels from washing out
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rnd = createRandom(11);
  const scene = new THREE.Scene();
  const fogDusk = new THREE.Color("#5d5c92");
  const fogGold = new THREE.Color("#ffd49a");
  scene.fog = new THREE.FogExp2(fogDusk.getHex(), 0.012);

  const px = { value: 1 }; // pixel ratio, shared by every point-sprite shader
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  const syncCamera = () => {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    camera.aspect = width / height;
    camera.fov = fovFor(camera.aspect);
    camera.updateProjectionMatrix();
    return { width, height };
  };
  syncCamera();

  // ---------- world ----------
  const environment = buildEnvironment(renderer);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.5;
  const soft = createSoftTextures(rnd);
  const sheet = createSheet(rnd);
  const sky = buildSky(scene, rnd, { softDot: soft.softDot, pixelRatio: px.value });
  const world = buildWorld(scene, rnd, { softDot: soft.softDot, signTex: sheet.signTex });
  const { M } = world;
  onProgress(0.25);

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight("#99a4ea", "#5a5486", 1);
  scene.add(hemi);
  const hemiSkyDusk = new THREE.Color("#8f9cf0");
  const hemiSkyGold = new THREE.Color("#fff0d8");
  const hemiGroundDusk = new THREE.Color("#55508a");
  const hemiGroundGold = new THREE.Color("#e8c8a0");
  const shadowSize = firstTier === "high" ? 2048 : 1024;
  const keyLight = new THREE.DirectionalLight("#b4bcff", 1.2);
  keyLight.position.set(-9, 17, 13);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(keyLight.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 60 });
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.04;
  keyLight.shadow.radius = 5;
  keyLight.shadow.autoUpdate = false; // the world never moves except the plants, which ask for an update
  keyLight.shadow.needsUpdate = true;
  scene.add(keyLight);
  const keyDusk = new THREE.Color("#aab4ff");
  const keyGold = new THREE.Color("#fff0cc");
  const warmLight = new THREE.DirectionalLight("#ffd2a0", 0);
  warmLight.position.set(9, 9, 12);
  scene.add(warmLight);
  const fireLight = new THREE.PointLight("#ffb878", 0, 24, 2);
  fireLight.position.set(0, FIRE_Y + 0.7, 0.15);
  fireLight.castShadow = true;
  fireLight.shadow.mapSize.set(FIRE_SHADOW_SIZE, FIRE_SHADOW_SIZE);
  fireLight.shadow.camera.near = 0.25;
  fireLight.shadow.camera.far = 22;
  fireLight.shadow.bias = -0.002;
  fireLight.shadow.normalBias = 0.03;
  fireLight.shadow.radius = 5;
  fireLight.shadow.autoUpdate = false;
  scene.add(fireLight);

  // ---------- paper, fire, fortune ----------
  const paper = createPaperMesh(sheet.paperTex);
  scene.add(paper);
  const effects = createEffects(scene, rnd, soft, { px, counts });
  const fortune = createShowers(scene, counts);
  onProgress(0.4);

  // ---------- post ----------
  const composerTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: firstTier === "high" ? 4 : 2 });
  const composer = new EffectComposer(renderer, composerTarget);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.6, 1.0);
  const outputPass = new OutputPass();
  [renderPass, createSanitizePass(), bloom, outputPass].forEach((pass) => composer.addPass(pass));

  const camRig = createGentleCamera(camera, canvas, { reduceMotion, onUserMove: onUserCamera });

  let tier = null;
  let profile = PROFILES.high;
  let disposed = false;

  function resize() {
    if (disposed) return;
    const { width, height } = syncCamera();
    // The pixel density changes when the window moves between screens or the page is zoomed.
    const pixelRatio = Math.min(window.devicePixelRatio || 1, tier ? tier.pixelRatio : 1);
    if (renderer.getPixelRatio() !== pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      composer.setPixelRatio(pixelRatio);
      px.value = pixelRatio;
      sky.setPixelRatio(pixelRatio);
    }
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    fortune.setFill(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect, widePose(camera.aspect).position[2]);
    camRig.reframeWide();
  }

  function applyTier(next) {
    tier = next;
    profile = PROFILES[next.name];
    renderer.shadowMap.enabled = true;
    const changed = fireLight.castShadow !== profile.fireShadow;
    fireLight.castShadow = profile.fireShadow;
    if (changed) {
      scene.traverse((obj) => {
        if (obj.material) [].concat(obj.material).forEach((m) => (m.needsUpdate = true));
      });
    }
    effects.setDrizzle(profile.drizzle);
    fortune.limit(profile.share);
    resize();
  }
  // Development builds accept ?tier=high|medium|low to inspect a tier directly.
  const quality = createQuality(firstTier, applyTier);

  // ---------- ritual state ----------
  const state = { phase: "start", burn: 0, paperBurn: 0, fire: 0, glow: 0, flash: 0, paperDim: 0.72 };

  function setPaper(shopName, story) {
    sheet.set(shopName, story);
  }

  function setBurn(progress) {
    state.burn = clamp01(progress);
    const { paper: burned } = burnStages(state.burn);
    state.paperBurn = burned;
    paper.material.uniforms.burn.value = burned;
    if (burned >= 0.995) paper.visible = false;
  }

  function setPhase(phase) {
    state.phase = phase;
    if (phase === "result") {
      paper.visible = false;
      if (!fortune.active) {
        fortune.start();
        state.flash = 1;
      }
      return;
    }
    // start and burn both begin from a whole sheet and an empty yard.
    fortune.clear();
    effects.hideFrontFlames();
    state.flash = 0;
    paper.visible = true;
    setBurn(0);
  }

  let frame = 0;
  let perkShown = -1;
  function update(time, dt = 1 / 60) {
    if (disposed) return;
    const t = time;
    frame += 1;
    sheet.flush();
    const stages = burnStages(state.burn);
    const burning = state.phase === "burn";
    const fireTarget = burning ? stages.fire : state.phase === "result" ? 0.5 : 0;
    const glowTarget = state.phase === "result" ? 1 : 0;
    state.fire += (fireTarget - state.fire) * Math.min(1, dt * (fireTarget > state.fire ? 3 : 1.2));
    state.glow += (glowTarget - state.glow) * Math.min(1, dt * (glowTarget ? 0.75 : 1.6));
    state.flash = Math.max(0, state.flash - dt * 0.7);
    const g = smooth(state.glow);
    const fire = state.fire;
    const flick = 0.86 + 0.12 * Math.sin(t * 9.1) * Math.sin(t * 5.3) + 0.06 * Math.sin(t * 21.7);

    effects.update({ t, fire, g, burn: state.paperBurn, burning, camera });
    effects.setCoalGlow(fire * (0.42 + 0.16 * flick));
    paper.material.uniforms.time.value = t;
    // From afar the sheet sits a little dimmer, so it does not glare against the dusk.
    const dimTarget = state.phase === "start" && camRig.view() === "wide" ? 0.72 : 1;
    state.paperDim += (dimTarget - state.paperDim) * Math.min(1, dt * 3);
    // The sheet carries its own light so it reads at dusk, cool before and warm after.
    const heat = Math.max(fire, g);
    const pl = state.paperDim * lerp(0.86, 1.0, heat);
    paper.material.uniforms.lit.value.setRGB(pl * lerp(0.93, 1.04, heat), pl * lerp(0.93, 0.98, fire), pl * lerp(1.04, 0.88, heat));
    paper.material.uniforms.warm.value = fire;

    fireLight.intensity = fire * flick * lerp(20, 10, g);
    fireLight.position.set(Math.sin(t * 6.1) * 0.06, FIRE_Y + 0.7 + Math.sin(t * 4.3) * 0.08, 0.2 + Math.cos(t * 5.7) * 0.06);
    if (fire > 0.03 && fireLight.castShadow && frame % 2 === 0) fireLight.shadow.needsUpdate = true;
    world.ashMaterial.emissiveIntensity = 0.1 + fire * (1.6 + flick);
    world.heartMat.emissiveIntensity = fire * (1.2 + flick);

    // dusk to glow
    hemi.intensity = lerp(0.95, 0.7, g);
    hemi.color.copy(hemiSkyDusk).lerp(hemiSkyGold, g);
    hemi.groundColor.copy(hemiGroundDusk).lerp(hemiGroundGold, g);
    keyLight.intensity = lerp(1.0, 1.55, g);
    keyLight.color.copy(keyDusk).lerp(keyGold, g);
    warmLight.intensity = g * 0.55;
    scene.environmentIntensity = lerp(0.45, 0.62, g) + state.flash * 0.15;
    scene.fog.color.copy(fogDusk).lerp(fogGold, g);
    scene.fog.density = lerp(0.013, 0.005, g);
    sky.update(g, t, camera);
    renderer.toneMappingExposure = lerp(0.92, 0.92, g) + state.flash * 0.1;
    bloom.strength = lerp(0.2, 0.18, g) + state.flash * 0.12;

    // the shop wakes up
    const twinkle = 0.93 + 0.07 * Math.sin(t * 3.1);
    M.pane.emissiveIntensity = g * 1.5;
    world.shopWinMat.emissiveIntensity = g * 0.85;
    world.shopWinMat.color.setRGB(lerp(0.3, 0.6, g), lerp(0.32, 0.55, g), lerp(0.55, 0.45, g));
    world.signMat.emissiveIntensity = g * 0.26;
    world.bulbMat.color.setScalar(lerp(0.3, 3.2 * twinkle, g));
    world.bulbHalo.material.opacity = g * 0.85 * twinkle;
    world.lanternMats.forEach((m, i) => {
      m.emissiveIntensity = lerp(0.04, 1.25, g) * (0.95 + 0.05 * Math.sin(t * 2.3 + i));
    });
    world.windowLight.intensity = g * 11;
    world.lanternLight.intensity = g * 6 * twinkle;
    fortune.setGlow(g);

    // plants hang their heads at dusk and spring up with a little overshoot
    const perk = g + Math.sin(g * Math.PI) * 0.22;
    if (Math.abs(perk - perkShown) > 0.002) {
      perkShown = perk;
      for (const d of world.droopers) d.o.rotation.x = lerp(d.a0, d.a1, perk);
      if (frame > 2 && frame % 2 === 0) keyLight.shadow.needsUpdate = true;
    }
    fortune.update(dt, t);
    camRig.update(dt);
    quality.frame();
  }

  function render() {
    if (disposed) return;
    sheet.flush();
    composer.render();
  }

  // Redraw the sheet and the sign once the self-hosted fonts arrive.
  const onFonts = () => sheet.invalidate();
  document.fonts?.addEventListener?.("loadingdone", onFonts);
  document.fonts?.ready?.then(onFonts, () => {});

  // Compile every shader variant the quality stepper can reach before the first frame, so a tier
  // change never stalls mid-scene. The fire light's shadow changes the lit programs.
  const startTier = tier;
  const steps = tiersFrom(startTier.name);
  for (const [i, name] of steps.entries()) {
    applyTier(TIERS[name]);
    renderer.setRenderTarget(composer.readBuffer);
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    onProgress(0.4 + (0.55 * (i + 1)) / steps.length);
  }
  applyTier(startTier);
  sheet.flush();
  composer.render(); // warms the post passes and the first shadow maps
  onProgress(1);

  function dispose() {
    if (disposed) return;
    disposed = true;
    document.fonts?.removeEventListener?.("loadingdone", onFonts);
    camRig.dispose();
    renderer.setRenderTarget(null);
    disposeScene(scene);
    environment.dispose();
    scene.environment = null;
    [renderPass, bloom, outputPass].forEach((pass) => pass.dispose?.());
    composer.dispose();
    composerTarget.dispose();
    // The shell gives every scene a fresh canvas, so the lost context is simply left behind.
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return {
    renderer,
    camera,
    resize,
    setPaper,
    setPhase,
    setBurn,
    update,
    render,
    goToView: camRig.goTo,
    quality,
    getPhase: () => state.phase,
    getMood: () => smooth(state.glow),
    dispose,
  };
}
