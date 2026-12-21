import * as THREE from "three";
import { createSanitizePass } from "../sanitize-pass.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { paperCloseUp } from "../camera-rig.js";
import { createQuality, pickInitialTier, TIERS, tiersFrom } from "../quality.js";
import { createRandom, lerp, smooth } from "../util.js";
import { createCanvasKit, createSharedTextures } from "./lacquer/canvas-kit.js";
import { createEffects } from "./lacquer/effects.js";
import { createProfile, easeInOut, QUALITY_STEPS, ritualTargets } from "./lacquer/helpers.js";
import { createSheet, PAPER_H, PAPER_W, PAPER_Y0 } from "./lacquer/sheet.js";
import { createWorld } from "./lacquer/world.js";

const BURN_PAPER_SHRINK = 0.7; // while burning, the sheet takes less of the free band so the fire shows
const DEFAULT_GLIDE_SECONDS = 1.4;
const MAX_DT = 0.05;

// A glide target: where the camera sits and what it looks at.
function widePose(aspect) {
  return aspect < 1
    ? { position: new THREE.Vector3(0, 3.8, 13.8), target: new THREE.Vector3(0, 3.2, -3) }
    : { position: new THREE.Vector3(0, 4.0, 15.5), target: new THREE.Vector3(0, 3.4, -3) };
}

// Frees everything a mesh, light or sprite holds on the GPU.
function disposeObject(obj) {
  obj.geometry?.dispose();
  if (obj.isInstancedMesh) obj.dispose();
  if (obj.isLight) {
    obj.shadow?.map?.dispose();
    obj.dispose?.();
  }
  for (const material of [].concat(obj.material ?? [])) disposeMaterial(material);
}

function disposeMaterial(material) {
  const textures = new Set();
  for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
  for (const uniform of Object.values(material.uniforms ?? {})) if (uniform?.value?.isTexture) textures.add(uniform.value);
  // Render-target textures belong to their target, which is disposed with its owner.
  textures.forEach((texture) => !texture.isRenderTargetTexture && texture.dispose());
  material.dispose();
}

// The lacquer courtyard: black lacquer, vermilion and gold leaf. It has three moods that the shell
// drives: start (dusk, the sheet floats over the burner), burn (fire) and result (golden light and
// the fortune rain).
// A canvas whose context this theme has force-lost on dispose. The lost context stays attached to
// the canvas, so the next scene has to ask for it back before it can draw.
const retired = new WeakMap();

async function reviveCanvas(canvas) {
  const loseContext = retired.get(canvas);
  if (!loseContext) return;
  retired.delete(canvas);
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000);
    canvas.addEventListener("webglcontextrestored", () => (clearTimeout(timer), resolve()), { once: true });
    loseContext.restoreContext();
  });
}

export async function createScene(canvas, { onProgress = () => {}, onUserCamera = () => {} } = {}) {
  await reviveCanvas(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  try {
    return await build(renderer, canvas, onProgress, onUserCamera);
  } catch (error) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw error;
  }
}

async function build(renderer, canvas, onProgress, onUserCamera) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  onProgress(0);

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches || Math.min(window.innerWidth, window.innerHeight) < 600;
  const profile = createProfile(coarse);
  const rnd = createRandom(11);
  const kit = createCanvasKit(rnd);
  const shared = createSharedTextures(kit);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.autoRotate = false;
  controls.minDistance = 1.2;
  controls.maxDistance = 26;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.rotateSpeed = 0.7;

  const world = createWorld({ scene, renderer, rnd, kit, shared, profile });
  onProgress(0.15);
  const sheet = createSheet(kit);
  scene.add(sheet.mesh);
  const effects = createEffects({ scene, rnd, kit, shared, profile, camera, pixelRatio: 1 });
  onProgress(0.3);

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight("#6c7cc0", "#2a1210", 0.18);
  scene.add(hemi);
  const moonLight = new THREE.DirectionalLight("#8fa4ff", 1.1);
  moonLight.position.set(-16, 28, 22);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(profile.shadowMap, profile.shadowMap);
  Object.assign(moonLight.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90 });
  moonLight.shadow.bias = -0.0004;
  moonLight.shadow.normalBias = 0.03;
  moonLight.shadow.radius = 3;
  // The courtyard and the moon never move: the moon shadow is drawn once.
  moonLight.shadow.autoUpdate = false;
  moonLight.shadow.needsUpdate = true;
  scene.add(moonLight);
  // vermilion backlight from the sun disc: a rim around the urn and the gate
  const rimLight = new THREE.DirectionalLight("#ff5a2a", 0.3);
  rimLight.position.set(0, 14, -30);
  scene.add(rimLight);
  const goldLight = new THREE.DirectionalLight("#ffc77a", 0);
  goldLight.position.set(5, 16, 14);
  scene.add(goldLight);
  const fireLight = new THREE.PointLight("#ff7a22", 0, 34, 2);
  fireLight.position.set(0, 2.7, 0.15);
  fireLight.castShadow = true;
  fireLight.shadow.mapSize.set(profile.fireShadow, profile.fireShadow);
  fireLight.shadow.camera.near = 0.25;
  fireLight.shadow.camera.far = 30;
  fireLight.shadow.bias = -0.002;
  fireLight.shadow.normalBias = 0.02;
  fireLight.shadow.radius = 4;
  fireLight.shadow.autoUpdate = false;
  scene.add(fireLight);

  // ---------- post ----------
  const composerTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: profile.msaa });
  const composer = new EffectComposer(renderer, composerTarget);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(createSanitizePass());
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.55, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------- camera ----------
  let glide = null;
  controls.addEventListener("start", () => {
    glide = null;
    onUserCamera();
  });

  function setPose(pose) {
    camera.position.copy(pose.position);
    controls.target.copy(pose.target);
    controls.update();
  }

  // Free screen band as fractions of the height; CSS pixels are accepted too.
  function bandFractions(region) {
    const height = canvas.clientHeight || window.innerHeight || 1;
    const scale = (region.top > 1 || region.bottom > 1) ? 1 / height : 1;
    return { top: region.top * scale, bottom: region.bottom * scale };
  }

  function paperPose(region) {
    let { top, bottom } = bandFractions(region);
    if (state.phase === "burn") {
      const centre = (top + bottom) / 2;
      const half = ((bottom - top) * BURN_PAPER_SHRINK) / 2;
      top = centre - half;
      bottom = centre + half;
    }
    const view = paperCloseUp({
      anchor: { x: 0, y: PAPER_Y0 + PAPER_H / 2, z: 0 },
      size: { width: PAPER_W, height: PAPER_H },
      fov: camera.fov,
      aspect: camera.aspect,
      region: { top, bottom },
    });
    return { position: new THREE.Vector3().fromArray(view.position), target: new THREE.Vector3().fromArray(view.target) };
  }

  // name: "wide" or "paper". options.region (paper only): the free screen band that the sheet
  // should fill. options.seconds: glide length; options.instant skips the glide.
  function goToView(name, { region = { top: 0, bottom: 1 }, seconds = DEFAULT_GLIDE_SECONDS, instant = false } = {}) {
    const pose = name === "paper" ? paperPose(region) : widePose(camera.aspect);
    if (reduceMotion || instant || seconds <= 0) {
      glide = null;
      setPose(pose);
      return;
    }
    glide = { from: { position: camera.position.clone(), target: controls.target.clone() }, to: pose, k: 0, seconds };
  }

  // ---------- size and quality ----------
  let step = null;
  function resize() {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    // The pixel density changes when the window moves between screens or the page is zoomed.
    const pixelRatio = Math.min(window.devicePixelRatio || 1, step ? step.pixelRatio : 1);
    if (renderer.getPixelRatio() !== pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      composer.setPixelRatio(pixelRatio);
      effects.setPixelRatio(pixelRatio);
    }
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = width < height ? 58 : 46;
    camera.updateProjectionMatrix();
    effects.setFill(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect, widePose(camera.aspect).position.z);
  }

  let fireShadowDrawn = false;
  function applyTier(next) {
    step = QUALITY_STEPS[next.name];
    world.setReflection(step.reflection);
    resize();
  }
  // Development builds accept ?tier=high|medium|low to inspect a tier directly.
  const forcedTier = import.meta.env?.DEV ? new URLSearchParams(window.location.search).get("tier") : null;
  const startName = forcedTier || (pickInitialTier(renderer) === "low" ? "low" : "high");
  const quality = createQuality(startName, applyTier);
  setPose(widePose(camera.aspect));

  // ---------- ritual state ----------
  const state = { phase: "start", burn: 0, fire: 0, glow: 0, flash: 0 };
  const sheetMaterialLit = sheet.uniforms.lit.value;

  function setPaper(shopName, story) {
    sheet.setText(shopName, story);
  }

  function setBurn(progress) {
    state.burn = Math.max(0, Number.isFinite(progress) ? progress : 0);
    const { paperBurn } = ritualTargets(state.phase, state.burn);
    sheet.uniforms.burn.value = paperBurn;
    if (paperBurn >= 0.995) sheet.mesh.visible = false;
  }

  function setPhase(phase) {
    const previous = state.phase;
    state.phase = phase;
    if (phase === "result") {
      sheet.mesh.visible = false;
      if (!effects.showerActive) effects.startShower();
      if (previous !== "result") state.flash = 1;
      return;
    }
    // start and burn both begin from a whole sheet and an empty courtyard.
    effects.clearShower();
    effects.hideFrontFlames();
    sheet.mesh.visible = true;
    state.flash = 0;
    setBurn(0);
  }

  // ---------- frame ----------
  let frames = 0;
  const cNight = new THREE.Color("#8fa4ff");
  const cGold = new THREE.Color("#ffd9a0");
  const tmp = new THREE.Color();
  let disposed = false;

  function update(time, dt = 1 / 60) {
    if (disposed) return;
    dt = Math.min(Math.max(dt, 0), MAX_DT);
    const t = time;
    frames += 1;
    const targets = ritualTargets(state.phase, state.burn);
    state.fire += (targets.fire - state.fire) * Math.min(1, dt * (targets.fire > state.fire ? 3 : 1.2));
    state.glow += (targets.glow - state.glow) * Math.min(1, dt * (targets.glow ? 0.75 : 1.6));
    state.flash = Math.max(0, state.flash - dt * 0.7);
    const g = smooth(state.glow);
    const fire = state.fire;
    const flash = state.flash;
    const flick = 0.8 + 0.2 * Math.sin(t * 13.1) * Math.sin(t * 7.3) + 0.1 * Math.sin(t * 31.7) + 0.06 * Math.sin(t * 53.3);

    // The camera moves only when the viewer drags or the shell asks for a glide.
    if (glide) {
      glide.k = Math.min(1, glide.k + dt / glide.seconds);
      const e = easeInOut(glide.k);
      camera.position.lerpVectors(glide.from.position, glide.to.position, e);
      controls.target.lerpVectors(glide.from.target, glide.to.target, e);
      if (glide.k >= 1) glide = null;
    }
    controls.update();

    sheet.uniforms.time.value = t;
    sheet.uniforms.warm.value = fire;
    sheetMaterialLit.setRGB(lerp(0.75, 1.1, fire), lerp(0.74, 0.85, fire), lerp(0.8, 0.55, fire));

    const fl = fire * (flick + (Math.random() - 0.5) * 0.12);
    fireLight.intensity = fl * lerp(75, 42, g);
    fireLight.position.set(Math.sin(t * 9.1) * 0.08, 2.75 + Math.sin(t * 6.3) * 0.12, 0.2 + Math.cos(t * 7.7) * 0.08);
    // The fire's cube shadow redraws the whole scene six times, so it refreshes on a tier-dependent
    // cadence; on the low tier it is drawn once when the fire catches and then left alone.
    if (fire > 0.03) {
      const every = step.fireShadowEvery;
      if (every ? frames % every === 0 : !fireShadowDrawn) fireLight.shadow.needsUpdate = true;
      fireShadowDrawn = true;
    } else {
      fireShadowDrawn = false;
    }
    hemi.intensity = lerp(0.35, 0.6, g);
    hemi.color.copy(cNight).lerp(cGold, g);
    moonLight.intensity = lerp(1.7, 0.8, g);
    moonLight.color.copy(cNight).lerp(tmp.set("#ffe0b0"), g);
    rimLight.intensity = lerp(0.3, 1.2, g);
    goldLight.intensity = g * 3.2;
    scene.environmentIntensity = lerp(0.45, 1.5, g) + flash * 0.3;
    renderer.toneMappingExposure = lerp(0.95, 1.02, g) + flash * 0.25;
    bloom.strength = lerp(0.3, 0.42, g) + flash * 0.25;

    world.update({ g, t, flash, fire, flick, reflection: step.reflection });
    effects.update({ t, dt, fire, g, flick, paperBurn: sheet.uniforms.burn.value, burning: state.phase === "burn" });
    if (frames === 2) moonLight.shadow.needsUpdate = true;
    quality.frame();
  }

  function render() {
    if (disposed) return;
    composer.render();
  }

  // ---------- fonts ----------
  // Text drawn into canvases falls back until the shell's web fonts arrive, then is drawn again.
  const onFonts = () => {
    if (disposed) return;
    kit.redrawText();
    sheet.redraw();
  };
  document.fonts?.addEventListener?.("loadingdone", onFonts);
  document.fonts?.ready?.then(onFonts, () => {});

  // ---------- warm-up ----------
  // Compile every shader variant the quality stepper can reach before the first frame, so a tier
  // change never stalls mid-scene.
  const tierNames = tiersFrom(startName);
  const total = tierNames.length * 2;
  let done = 0;
  for (const name of tierNames) {
    applyTier(TIERS[name]);
    renderer.setRenderTarget(composer.readBuffer);
    await renderer.compileAsync(scene, camera);
    onProgress(0.3 + (0.7 * ++done) / total);
    renderer.setRenderTarget(null);
    await renderer.compileAsync(scene, camera);
    onProgress(0.3 + (0.7 * ++done) / total);
  }
  applyTier(TIERS[quality.tier]);
  onProgress(1);

  function dispose() {
    if (disposed) return;
    disposed = true;
    glide = null;
    document.fonts?.removeEventListener?.("loadingdone", onFonts);
    controls.dispose();
    world.mirror.dispose();
    scene.traverse(disposeObject);
    scene.environment = null;
    world.envTarget.dispose();
    sheet.texture.dispose();
    composer.dispose();
    composerTarget.dispose();
    renderer.dispose();
    const loseContext = renderer.getContext().getExtension("WEBGL_lose_context");
    if (loseContext) {
      // A lost context can only be restored when the loss event was cancelled.
      canvas.addEventListener("webglcontextlost", (event) => event.preventDefault(), { once: true });
      retired.set(canvas, loseContext);
    }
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
    goToView,
    quality,
    getPhase: () => state.phase,
    getMood: () => smooth(state.glow),
    dispose,
  };
}
