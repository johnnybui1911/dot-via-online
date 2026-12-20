import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { loadAssets, requireMaterials, requireNode } from "./assets.js";
import { createAtmosphere, NIGHT } from "./atmosphere.js";
import { createCameraRig } from "./camera-rig.js";
import { createFire } from "./fire.js";
import { createPaperMesh, setPaperTexture } from "./paper.js";
import { createQuality, pickInitialTier } from "./quality.js";
import { createFortune } from "./shower.js";
import { clamp01, createRandom, lerp, smooth } from "./util.js";

const PAPER_HEIGHT_ABOVE_FIRE = 1.28;
const PAPER_IN_FRONT_OF_FIRE = 0.35; // keeps the sheet ahead of the flame billboards, so it reads
const SHOWER_TOWARD_CAMERA = 0.35; // share of the target-to-camera distance the rain centre moves
const MAX_LAMPS = 32;

function worldBox(node) {
  return new THREE.Box3().setFromObject(node);
}

function stoneLampPositions(courtyard) {
  const positions = [];
  for (let n = 1; n <= MAX_LAMPS; n++) {
    const glass = courtyard.getObjectByName(`LampGlass_${n}`);
    if (glass) positions.push(worldBox(glass).getCenter(new THREE.Vector3()));
  }
  if (!positions.length) throw new Error('Asset "courtyard" has no LampGlass_n nodes');
  return positions;
}

function average(points) {
  const sum = new THREE.Vector3();
  points.forEach((p) => sum.add(p));
  return points.length ? sum.divideScalar(points.length) : null;
}

// Builds the temple courtyard from the Blender GLBs and drives its three moods:
// start (moonlit, empty), burn (fire floods the yard) and result (lamps on, fortune shower).
export async function createNightScene(canvas, { onProgress, onUserCamera } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // The courtyard and moon never move, so the moon shadow is rendered once per quality change.
  renderer.shadowMap.autoUpdate = false;

  const { courtyard, burner, props } = await loadAssets(onProgress);

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rnd = createRandom(7);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  const atmosphere = createAtmosphere(scene, rnd);

  // ---------- models ----------
  scene.add(courtyard, burner);
  const floor = requireNode(courtyard, "Floor");
  const gate = requireNode(courtyard, "Gate");
  const gateGlow = requireNode(courtyard, "GateGlow");
  const lampMaterials = requireMaterials(courtyard, "LampEmissive");
  const redLampMaterials = requireMaterials(courtyard, "RedLampEmissive");
  const gateGlowMaterials = requireMaterials(courtyard, "GateGlow");
  const signMaterials = requireMaterials(courtyard, "SignGold");
  const glowing = new Set([...lampMaterials, ...redLampMaterials, ...gateGlowMaterials]);

  for (const m of gateGlowMaterials) {
    // Ships opaque and black: drawn additively, its emissive light fades in through opacity, so the
    // arches stay see-through at night.
    m.color.set(0x000000);
    m.transparent = true;
    m.blending = THREE.AdditiveBlending;
    m.depthWrite = false;
    m.fog = false;
    m.emissiveIntensity = 1;
  }

  for (const root of [courtyard, burner]) {
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const glow = glowing.has(obj.material);
      obj.receiveShadow = !glow;
      obj.castShadow = !glow;
    });
  }
  floor.traverse((obj) => {
    obj.castShadow = false;
  });

  const fireOrigin = requireNode(burner, "FireOrigin").getWorldPosition(new THREE.Vector3());
  const pedestalBox = worldBox(requireNode(courtyard, "Pedestal"));
  const burnerBox = worldBox(requireNode(burner, "Burner"));
  const ground = {
    pedestalTop: pedestalBox.max.y,
    pedestalRadius: Math.max(pedestalBox.max.x - pedestalBox.min.x, pedestalBox.max.z - pedestalBox.min.z) / 2,
    burnerRadius: Math.max(burnerBox.max.x - burnerBox.min.x, burnerBox.max.z - burnerBox.min.z) / 2,
  };

  // ---------- lights ----------
  const moonColor = new THREE.Color(NIGHT.moonLight);
  const warmColor = new THREE.Color("#ffd9a0");
  const hemi = new THREE.HemisphereLight(NIGHT.moonLight, "#1a1410", 0.2);
  scene.add(hemi);
  const moonLight = new THREE.DirectionalLight(NIGHT.moonLight, 1.1);
  moonLight.position.copy(atmosphere.moonPosition).normalize().multiplyScalar(60);
  moonLight.castShadow = true;
  Object.assign(moonLight.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
  moonLight.shadow.bias = -0.0006;
  scene.add(moonLight);
  const fireLight = new THREE.PointLight("#ff8a2e", 0, 40, 1.8);
  fireLight.position.copy(fireOrigin).y += 0.5;
  scene.add(fireLight);
  const goldLight = new THREE.DirectionalLight("#ffd28a", 0);
  goldLight.position.set(6, 18, 12);
  scene.add(goldLight);

  const lamps = stoneLampPositions(courtyard);
  const gateBox = worldBox(gate);
  const glowCentre = worldBox(gateGlow).getCenter(new THREE.Vector3());
  const lampLights = [
    average(lamps.filter((p) => p.x < 0)),
    average(lamps.filter((p) => p.x >= 0)),
    new THREE.Vector3(glowCentre.x, glowCentre.y + 1, gateBox.getCenter(new THREE.Vector3()).z + 1.1),
  ]
    .filter(Boolean)
    .map((p, i, all) => {
      const light = new THREE.PointLight("#ffa040", 0, 16, 1.8);
      light.position.copy(p);
      light.userData.peak = i === all.length - 1 ? 26 : 15;
      scene.add(light);
      return light;
    });

  // ---------- paper, fire, fortune ----------
  const paper = createPaperMesh(requireNode(props, "Paper"));
  const paperBaseY = fireOrigin.y + PAPER_HEIGHT_ABOVE_FIRE;
  paper.position.set(fireOrigin.x, paperBaseY, fireOrigin.z);
  scene.add(paper);
  const fire = createFire(scene, { origin: fireOrigin, rnd });
  const showerFocus = new THREE.Vector3();
  const fortune = createFortune(
    scene,
    { coin: requireNode(props, "Coin"), ingot: requireNode(props, "Ingot"), envelope: requireNode(props, "Envelope") },
    ground,
    showerFocus,
    rnd,
  );

  // ---------- post ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.6, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const rig = createCameraRig(camera, canvas, { reduceMotion, onUserMove: onUserCamera });

  function resize() {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    // The pixel density changes when the window moves between screens or the page is zoomed.
    if (tier) {
      const pixelRatio = Math.min(window.devicePixelRatio || 1, tier.pixelRatio);
      if (renderer.getPixelRatio() !== pixelRatio) {
        renderer.setPixelRatio(pixelRatio);
        composer.setPixelRatio(pixelRatio);
        fire.setPixelRatio(pixelRatio);
        fortune.setPixelRatio(pixelRatio);
      }
    }
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = width < height ? 62 : 50;
    camera.updateProjectionMatrix();
  }

  let tier = null;
  function applyTier(next) {
    tier = next;
    resize();
    const shadows = next.shadowSize > 0;
    if (renderer.shadowMap.enabled !== shadows) {
      renderer.shadowMap.enabled = shadows;
      scene.traverse((obj) => {
        if (obj.material) [].concat(obj.material).forEach((m) => (m.needsUpdate = true));
      });
    }
    if (shadows && moonLight.shadow.mapSize.x !== next.shadowSize) {
      moonLight.shadow.mapSize.set(next.shadowSize, next.shadowSize);
      moonLight.shadow.map?.dispose();
      moonLight.shadow.map = null;
    }
    renderer.shadowMap.needsUpdate = true;
    fire.setDensity(next.density);
    fortune.setDensity(next.density);
  }
  const quality = createQuality(pickInitialTier(renderer), applyTier);

  // ---------- ritual state ----------
  const state = { phase: "start", burn: 0, fire: 0, glow: 0 };

  function setPaper(shopName, situation) {
    setPaperTexture(paper, shopName, situation);
  }

  function setBurn(progress) {
    state.burn = clamp01(progress);
    paper.material.uniforms.burn.value = state.burn;
    if (progress >= 1) paper.visible = false;
  }

  function setPhase(phase) {
    state.phase = phase;
    if (phase === "result") {
      paper.visible = false;
      if (!fortune.active) fortune.start();
      return;
    }
    // start and burn both begin from a whole sheet and an empty courtyard.
    fortune.clear();
    paper.visible = true;
    setBurn(0);
  }

  function update(time, dt = 1 / 60) {
    const t = time;
    const fireTarget = state.phase === "burn" ? 1 : state.phase === "result" ? 0.6 : 0;
    const glowTarget = state.phase === "result" ? 1 : 0;
    state.fire += (fireTarget - state.fire) * Math.min(1, dt * 2.5);
    state.glow += (glowTarget - state.glow) * Math.min(1, dt * (glowTarget ? 0.9 : 2));
    const g = smooth(state.glow);
    const f = state.fire;
    const flick = 0.82 + 0.18 * Math.sin(t * 13) * Math.sin(t * 7.3) + 0.08 * Math.sin(t * 31);

    fire.update({ t, fire: f, glow: g, burning: state.phase === "burn", camera });

    const toCamera = Math.atan2(camera.position.x - fireOrigin.x, camera.position.z - fireOrigin.z);
    paper.position.set(
      fireOrigin.x + Math.sin(toCamera) * PAPER_IN_FRONT_OF_FIRE,
      paperBaseY + Math.sin(t * 1.1) * 0.05 - state.burn * 0.25,
      fireOrigin.z + Math.cos(toCamera) * PAPER_IN_FRONT_OF_FIRE,
    );
    paper.rotation.y = toCamera * 0.6 + Math.sin(t * 0.6) * 0.08;
    paper.rotation.z = Math.sin(t * 0.8) * 0.05;
    // Warm firelight on the sheet, kept under the bloom threshold so the writing stays legible.
    paper.material.uniforms.lit.value.setRGB(lerp(0.2, 1.0, f), lerp(0.24, 0.82, f), lerp(0.36, 0.6, f));

    fireLight.intensity = f * flick * lerp(70, 55, g) + 0.5;
    hemi.intensity = lerp(0.2, 1.15, g);
    hemi.color.copy(moonColor).lerp(warmColor, g);
    moonLight.intensity = lerp(1.1, 0.7, g);
    goldLight.intensity = g * 2.8;
    scene.environmentIntensity = lerp(0.06, 0.8, g);
    // Without bloom the lamps cannot spill light, so the result state gets extra exposure instead.
    renderer.toneMappingExposure = lerp(0.85, tier.bloom ? 1.12 : 1.3, g);
    bloom.strength = lerp(0.45, 0.6, g);

    lampMaterials.forEach((m) => (m.emissiveIntensity = lerp(0.02, 3.2, g)));
    redLampMaterials.forEach((m) => (m.emissiveIntensity = lerp(0.05, 3.4, g)));
    signMaterials.forEach((m) => (m.emissiveIntensity = g * 0.9));
    gateGlowMaterials.forEach((m) => (m.opacity = g * 0.8));
    gateGlow.visible = g > 0.002;
    lampLights.forEach((light, i) => {
      light.intensity = g * light.userData.peak * (0.92 + 0.08 * Math.sin(t * 5 + i));
    });

    atmosphere.update(t, g);
    showerFocus.set(
      lerp(rig.controls.target.x, camera.position.x, SHOWER_TOWARD_CAMERA),
      0,
      lerp(rig.controls.target.z, camera.position.z, SHOWER_TOWARD_CAMERA),
    );
    fortune.update(dt, t, g);
    rig.update(dt);
    quality.frame();
  }

  function render() {
    if (tier.bloom) composer.render();
    else renderer.render(scene, camera);
  }

  // Compile every shader now (shower and sparkles included) so the burn does not stutter. Bloom
  // tiers render into the composer's target, which needs its own program variants (no tone
  // mapping, linear output), so both paths are compiled.
  await renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(composer.readBuffer);
  await renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);

  return {
    renderer,
    camera,
    resize,
    setPaper,
    setPhase,
    setBurn,
    update,
    render,
    goToView: rig.goTo,
    quality,
    getPhase: () => state.phase,
    getMood: () => smooth(state.glow),
  };
}
