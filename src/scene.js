import * as THREE from "three";
import { createSanitizePass } from "./sanitize-pass.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { loadAssets, requireMaterials, requireNode } from "./assets.js";
import { createAtmosphere, NIGHT } from "./atmosphere.js";
import { createCameraRig } from "./camera-rig.js";
import { buildEnvironments } from "./environment.js";
import { createFilmPass } from "./film-pass.js";
import { createFire, fireFlicker } from "./fire.js";
import { createFogUniforms, FOG_LIGHTS, hookFog, hookMaterial } from "./fog.js";
import { createPaperMesh, setPaperTexture } from "./paper.js";
import { createQuality, pickInitialTier, TIERS, tiersFrom } from "./quality.js";
import { createPlanarReflection, patchFloorShader } from "./reflection.js";
import { createFortune } from "./shower.js";
import { clamp01, createRandom, lerp, smooth } from "./util.js";

const PAPER_HEIGHT_ABOVE_FIRE = 1.28;
const PAPER_IN_FRONT_OF_FIRE = 0.35; // keeps the sheet in front of the flame volume, so it reads
const FIRE_LIGHT_HEIGHT = 1.2; // above the ash bed, over the burner rim, so the bowl does not shade it
const LOW_TIER_SCATTER = 0.5; // the low tier fogs in display space, where the same glow reads brighter
const FIRE_SCATTER = 0.1;
const LAMP_SCATTER = 0.03;
const SHOWER_TOWARD_CAMERA = 0.35; // share of the target-to-camera distance the rain centre moves
const MAX_LAMPS = 32;
const CLOSE_FLAME_NEAR = 4; // camera distance to the fire at which the close-up easing is fully on
const CLOSE_FLAME_RANGE = 4; // and the extra distance over which it fades out
const CLOSE_FLAME_EXPOSURE = 0.55;
const CLOSE_FLAME_BLOOM = 0.4;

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

// World-space centres of every mesh that uses the named material (a glTF node per lantern).
function materialCentres(root, name) {
  const centres = [];
  root.traverse((obj) => {
    if (obj.isMesh && obj.material.name === name) centres.push(worldBox(obj).getCenter(new THREE.Vector3()));
  });
  return centres;
}

function average(points) {
  const sum = new THREE.Vector3();
  points.forEach((p) => sum.add(p));
  return points.length ? sum.divideScalar(points.length) : null;
}

// The light spilling through the gate arches: strongest near the ground and thinning upward, with
// slow wisps, instead of one flat sheet of colour.
const gateGlowTime = { value: 0 };
function shapeGateGlow(shader) {
  shader.uniforms.glowTime = gateGlowTime;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vGlowPos;")
    .replace("#include <project_vertex>", "#include <project_vertex>\nvGlowPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      /* glsl */ `#include <common>
      varying vec3 vGlowPos;
      uniform float glowTime;
      float gHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      float gNoise( vec2 p ) {
        vec2 i = floor( p ), f = fract( p );
        f = f * f * ( 3. - 2. * f );
        return mix( mix( gHash( i ), gHash( i + vec2( 1, 0 ) ), f.x ), mix( gHash( i + vec2( 0, 1 ) ), gHash( i + vec2( 1, 1 ) ), f.x ), f.y );
      }`,
    )
    .replace(
      "#include <emissivemap_fragment>",
      /* glsl */ `#include <emissivemap_fragment>
      float gMist = gNoise( vec2( vGlowPos.x * 1.7 + glowTime * .07, vGlowPos.y * 1.2 - glowTime * .05 ) ) * .6 + gNoise( vec2( vGlowPos.x * 4.1 - glowTime * .1, vGlowPos.y * 2.7 ) ) * .4;
      totalEmissiveRadiance *= ( 1. - smoothstep( .2, 3.8, vGlowPos.y ) * .7 ) * ( .55 + .9 * gMist );`,
    );
}

function disposeMaterial(material) {
  for (const value of Object.values(material)) if (value && value.isTexture) value.dispose();
  for (const uniform of Object.values(material.uniforms ?? {})) if (uniform.value?.isTexture) uniform.value.dispose();
  material.dispose();
}

// Builds the temple courtyard from the Blender GLBs and drives its three moods:
// start (moonlit, empty), burn (fire floods the yard) and result (lamps on, fortune shower).
// The canvas is used for this scene only: dispose() releases the WebGL context.
export async function createNightScene(canvas, { onProgress, onUserCamera } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  let assets;
  try {
    assets = await loadAssets(onProgress);
  } catch (error) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw error;
  }
  const { courtyard, burner, props } = assets;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rnd = createRandom(7);
  const scene = new THREE.Scene();
  const fogUniforms = createFogUniforms();

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  const atmosphere = createAtmosphere(scene, rnd, fogUniforms);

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
  // The moon is a cool rim light from behind the gate, the fire is the key light of the burn, and
  // the lamps carry the result state; the hemisphere only keeps shadows from going dead black.
  const moonColor = new THREE.Color(NIGHT.moonLight);
  const warmColor = new THREE.Color("#ffd9a0");
  const hemi = new THREE.HemisphereLight(NIGHT.moonLight, "#1a1410", 0.55);
  scene.add(hemi);
  const moonLight = new THREE.DirectionalLight(NIGHT.moonLight, 1.1);
  moonLight.position.copy(atmosphere.moonPosition).normalize().multiplyScalar(60);
  moonLight.castShadow = true;
  Object.assign(moonLight.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
  moonLight.shadow.bias = -0.0006;
  // The courtyard and moon never move: the moon shadow is rendered once per quality change.
  moonLight.shadow.autoUpdate = false;
  scene.add(moonLight);
  const fireColor = new THREE.Color("#ff8a2e");
  const fireLight = new THREE.PointLight(fireColor, 0, 40, 2);
  fireLight.position.copy(fireOrigin).y += FIRE_LIGHT_HEIGHT;
  fireLight.shadow.camera.near = 0.15;
  fireLight.shadow.camera.far = 40;
  fireLight.shadow.bias = -0.002;
  fireLight.shadow.radius = 4;
  fireLight.shadow.intensity = 0.75;
  scene.add(fireLight);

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

  // Image-based light for metals, captured from this very night sky and these lamps.
  const environments = buildEnvironments(renderer, atmosphere, {
    lamps,
    redLamps: materialCentres(courtyard, "RedLampEmissive"),
    gateGlow: glowCentre,
    fire: fireOrigin,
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
  paper.castShadow = false;

  // Fog, with its extra scattering and mist uniforms, reaches every material that is lit by it.
  hookFog(scene, fogUniforms);
  for (const m of gateGlowMaterials) hookMaterial(m, fogUniforms, shapeGateGlow, "gate-glow");
  const reflection = createPlanarReflection(renderer, scene, [floor]);
  const floorMaterials = [].concat(floor.material ?? []);
  floor.traverse((obj) => obj.isMesh && floorMaterials.push(...[].concat(obj.material)));
  for (const m of new Set(floorMaterials)) {
    hookMaterial(m, fogUniforms, (shader) => patchFloorShader(shader, reflection.uniforms), "floor");
  }

  // ---------- post ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(createSanitizePass());
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.5, 1.3);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const film = createFilmPass();
  composer.addPass(film);

  const rig = createCameraRig(camera, canvas, { reduceMotion, onUserMove: onUserCamera, paper, pivot: fireOrigin });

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
        atmosphere.setPixelRatio(pixelRatio);
      }
    }
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = width < height ? 62 : 50;
    camera.updateProjectionMatrix();
  }

  let tier = null;
  let moonShadowScale = 1; // without shadow maps the moon would light the shaded floor too, so it is dimmed
  function applyTier(next) {
    tier = next;
    resize();
    const shadows = next.shadowSize > 0;
    moonShadowScale = shadows ? 1 : 0.5;
    const fireShadows = shadows && next.fireShadowSize > 0;
    const changed = renderer.shadowMap.enabled !== shadows || fireLight.castShadow !== fireShadows;
    renderer.shadowMap.enabled = shadows;
    fireLight.castShadow = fireShadows;
    if (changed) {
      scene.traverse((obj) => {
        if (obj.material) [].concat(obj.material).forEach((m) => (m.needsUpdate = true));
      });
    }
    if (shadows && moonLight.shadow.mapSize.x !== next.shadowSize) {
      moonLight.shadow.mapSize.set(next.shadowSize, next.shadowSize);
      moonLight.shadow.map?.dispose();
      moonLight.shadow.map = null;
    }
    if (fireShadows && fireLight.shadow.mapSize.x !== next.fireShadowSize) {
      fireLight.shadow.mapSize.set(next.fireShadowSize, next.fireShadowSize);
      fireLight.shadow.map?.dispose();
      fireLight.shadow.map = null;
    }
    moonLight.shadow.needsUpdate = true;
    film.enabled = next.film;
    reflection.setScale(next.reflection);
    fogUniforms.fogScatterGain.value = next.bloom ? 1 : LOW_TIER_SCATTER;
    fire.setSteps(next.fireSteps);
    fire.setDensity(next.density);
    fortune.setDensity(next.density);
  }
  // Development builds accept ?tier=high|medium|low to inspect a tier directly.
  const forcedTier = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("tier") : null;
  const quality = createQuality(forcedTier || pickInitialTier(renderer), applyTier);

  // ---------- ritual state ----------
  const state = { phase: "start", burn: 0, fire: 0, glow: 0, sway: 0 };
  let disposed = false;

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
    if (disposed) return;
    const t = time;
    const fireTarget = state.phase === "burn" ? 1 : state.phase === "result" ? 0.6 : 0;
    const glowTarget = state.phase === "result" ? 1 : 0;
    state.fire += (fireTarget - state.fire) * Math.min(1, dt * 2.5);
    state.glow += (glowTarget - state.glow) * Math.min(1, dt * (glowTarget ? 0.9 : 2));
    const g = smooth(state.glow);
    const f = state.fire;
    const flicker = fireFlicker(t);

    fire.update({ t, fire: f, burning: state.phase === "burn" });

    const toCamera = Math.atan2(camera.position.x - fireOrigin.x, camera.position.z - fireOrigin.z);
    paper.position.set(
      fireOrigin.x + Math.sin(toCamera) * PAPER_IN_FRONT_OF_FIRE,
      paperBaseY + Math.sin(t * 1.1) * 0.05 - state.burn * 0.25,
      fireOrigin.z + Math.cos(toCamera) * PAPER_IN_FRONT_OF_FIRE,
    );
    // The sheet faces the camera squarely and stands upright while the viewer reads and writes on
    // it; it only sways once it is burning.
    state.sway += ((state.phase === "burn" ? 1 : 0) - state.sway) * Math.min(1, dt * 3);
    paper.rotation.y = toCamera + Math.sin(t * 0.6) * 0.08 * state.sway;
    paper.rotation.z = Math.sin(t * 0.8) * 0.05 * state.sway;
    // Warm firelight on the sheet, kept under the bloom threshold so the writing stays legible.
    paper.material.uniforms.lit.value.setRGB(lerp(0.2, 1.0, f), lerp(0.24, 0.82, f), lerp(0.36, 0.6, f));

    // The light wanders and breathes with the flame, so the shadows it casts visibly move.
    fireLight.position.set(fireOrigin.x + flicker.dx * 2.5, fireOrigin.y + FIRE_LIGHT_HEIGHT + flicker.dy * 2, fireOrigin.z + flicker.dz * 2.5);
    fireLight.intensity = f * flicker.intensity * lerp(95, 70, g) + 0.5;
    hemi.intensity = lerp(0.8, 0.5, g);
    hemi.color.copy(moonColor).lerp(warmColor, g);
    moonLight.intensity = lerp(2.4, 1.2, g) * moonShadowScale;
    // Two captures of the real surroundings: the moonlit night, and the yard once the lamps are lit.
    // Each fades out through zero before the swap, so the swap itself is invisible.
    const golden = g > 0.5;
    scene.environment = golden ? environments.gold : environments.night;
    scene.environmentIntensity = golden ? lerp(0, 1.5, (g - 0.5) * 2) : lerp(2.2, 0, g * 2);
    // Without bloom the lamps cannot spill light, so the result state gets extra exposure instead.
    renderer.toneMappingExposure = lerp(1.1, tier.bloom ? 1.0 : 1.2, g);
    bloom.strength = lerp(0.4, 0.5, g);
    // Close to a burning flame (the form-to-burn close-up) the fire would wash out the frame, so the
    // exposure and bloom ease off with the camera's closeness to it.
    const flameClose = f * (1 - smooth((camera.position.distanceTo(fireOrigin) - CLOSE_FLAME_NEAR) / CLOSE_FLAME_RANGE));
    renderer.toneMappingExposure *= lerp(1, CLOSE_FLAME_EXPOSURE, flameClose);
    bloom.strength *= lerp(1, CLOSE_FLAME_BLOOM, flameClose);

    lampMaterials.forEach((m) => (m.emissiveIntensity = lerp(0.02, 3.2, g)));
    redLampMaterials.forEach((m) => (m.emissiveIntensity = lerp(0.05, 3.4, g)));
    signMaterials.forEach((m) => (m.emissiveIntensity = g * 0.9));
    gateGlowMaterials.forEach((m) => (m.opacity = g * 0.5));
    gateGlow.visible = g > 0.002;
    lampLights.forEach((light, i) => {
      light.intensity = g * light.userData.peak * (0.92 + 0.08 * Math.sin(t * 5 + i));
    });

    atmosphere.update(t, g);
    gateGlowTime.value = t;
    // Fog scatters the fire and the lamps into visible halos; slot 0 is the fire, the rest are lamps.
    const fireGlow = f * flicker.intensity;
    fogUniforms.fogLightPos.value[0].set(fireLight.position.x, fireLight.position.y, fireLight.position.z, 0.9);
    fogUniforms.fogLightColor.value[0].copy(fireColor).multiplyScalar(fireGlow * FIRE_SCATTER);
    for (let i = 0; i < FOG_LIGHTS - 1; i++) {
      const light = lampLights[i];
      const pos = fogUniforms.fogLightPos.value[i + 1];
      const color = fogUniforms.fogLightColor.value[i + 1];
      if (!light) {
        color.setRGB(0, 0, 0);
        continue;
      }
      pos.set(light.position.x, light.position.y, light.position.z, 1.2);
      color.set("#ffa040").multiplyScalar(g * LAMP_SCATTER);
    }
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
    if (disposed) return;
    reflection.render(camera);
    if (tier.bloom) composer.render();
    else renderer.render(scene, camera);
  }

  // Compile every shader variant the quality stepper can reach before the first frame, so a tier
  // change never stalls mid-scene. Bloom tiers render into the composer's float target (no tone
  // mapping), the low tier straight to the screen, and shadows change the lit programs.
  const startTier = tier;
  for (const name of tiersFrom(startTier.name)) {
    applyTier(TIERS[name]);
    renderer.setRenderTarget(composer.readBuffer);
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await renderer.compileAsync(scene, camera);
  }
  applyTier(startTier);

  if (import.meta.env.DEV) {
    // Development-only hook for look-dev screenshots from fixed viewpoints.
    window.__dotViaDebug = {
      scene,
      camera,
      renderer,
      setView(position, target) {
        rig.controls.dispatchEvent({ type: "start" });
        rig.controls.dispatchEvent({ type: "end" });
        rig.controls.target.fromArray(target);
        camera.position.fromArray(position);
        rig.controls.update();
      },
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    rig.dispose();
    composer.dispose();
    reflection.dispose();
    environments.night.dispose();
    environments.gold.dispose();
    scene.environment = null;
    scene.traverse((obj) => {
      obj.geometry?.dispose();
      if (obj.material) [].concat(obj.material).forEach(disposeMaterial);
    });
    moonLight.shadow.map?.dispose();
    fireLight.shadow.map?.dispose();
    scene.clear();
    if (import.meta.env.DEV) delete window.__dotViaDebug;
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return {
    renderer,
    camera,
    dispose,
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

export { createNightScene as createScene };
