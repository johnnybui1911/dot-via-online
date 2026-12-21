// Three render tiers. `density` scales embers, smoke, sparkles and the fortune shower.
// `fireShadowSize` > 0 gives the fire light a per-frame cube shadow; `reflection` is the planar
// floor mirror's resolution as a fraction of the screen (0 = off, the floor keeps its wet speculars);
// `fireSteps` is the flame ray-march step count; `film` adds the vignette pass.
export const TIERS = {
  high: { name: "high", pixelRatio: 2, shadowSize: 2048, fireShadowSize: 512, reflection: 0.5, fireSteps: 28, bloom: true, film: true, density: 1 },
  medium: { name: "medium", pixelRatio: 1.5, shadowSize: 1024, fireShadowSize: 0, reflection: 0, fireSteps: 16, bloom: true, film: true, density: 0.6 },
  low: { name: "low", pixelRatio: 1, shadowSize: 0, fireShadowSize: 0, reflection: 0, fireSteps: 10, bloom: false, film: false, density: 0.35 },
};
const ORDER = ["high", "medium", "low"];

function startIndex(name) {
  const index = ORDER.indexOf(name);
  return index < 0 ? ORDER.indexOf("medium") : index;
}

// The tiers a session starting at `name` can pass through, in stepping order, so the scene can
// compile every shader variant it may need before the first frame.
export function tiersFrom(name) {
  return ORDER.slice(startIndex(name));
}

const WARMUP_SECONDS = 1.5; // ignore shader compilation and first texture uploads
const WINDOW_SECONDS = 2;
const COOLDOWN_SECONDS = 1; // let a new tier settle before judging it
const STEP_DOWN_BELOW_FPS = 45;
const SLOW_WINDOWS_TO_STEP = 2; // one hitch (encoder start, GC) must not cost a tier
const STALL_SECONDS = 1; // tab switches and long stalls are not render cost; slow frames are
const FRAME_COST_CAP_SECONDS = 0.1; // one hitch counts as a 10 fps frame, not as its whole gap

function gpuName(renderer) {
  const gl = renderer.getContext();
  const plain = String(gl.getParameter(gl.RENDERER) || "");
  if (plain && !/^webkit webgl$/i.test(plain)) return plain;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || "") : plain;
}

// Starting tier from device hints: software rasterisers and weak phones start low, other phones
// start medium (their screens are dense, so 1.5x already looks sharp), desktops with many cores
// start high. Safari exposes no deviceMemory, so a missing value counts as adequate.
export function pickInitialTier(renderer) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpuName(renderer))) return "low";
  const cores = navigator.hardwareConcurrency || 4;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  if (coarse) {
    const memory = navigator.deviceMemory ?? 4;
    return cores >= 4 && memory >= 3 ? "medium" : "low";
  }
  const memory = navigator.deviceMemory ?? 8;
  if (cores >= 8 && memory >= 8) return "high";
  return cores >= 4 ? "medium" : "low";
}

// Watches real frame times and steps the tier down when the average frame rate stays under
// the threshold for two consecutive two-second windows. It never steps up, so it cannot oscillate.
export function createQuality(initialName, apply) {
  let index = startIndex(initialName);
  let last = 0;
  let wait = WARMUP_SECONDS;
  let windowFrames = 0;
  let windowTime = 0;
  let slowWindows = 0;
  const recent = [];
  let fps = 0;

  apply(TIERS[ORDER[index]]);

  function frame(now = performance.now()) {
    const dt = last ? (now - last) / 1000 : 0;
    last = now;
    if (dt <= 0 || dt > STALL_SECONDS || document.hidden) return;

    recent.push(now);
    while (recent.length && now - recent[0] > 1000) recent.shift();
    if (recent.length > 1) fps = ((recent.length - 1) * 1000) / (now - recent[0]);

    if (index === ORDER.length - 1) return;
    if (wait > 0) {
      wait -= dt;
      return;
    }
    windowFrames += 1;
    windowTime += Math.min(dt, FRAME_COST_CAP_SECONDS);
    if (windowTime < WINDOW_SECONDS) return;
    const windowFps = windowFrames / windowTime;
    windowFrames = 0;
    windowTime = 0;
    slowWindows = windowFps < STEP_DOWN_BELOW_FPS ? slowWindows + 1 : 0;
    if (slowWindows >= SLOW_WINDOWS_TO_STEP) {
      slowWindows = 0;
      index += 1;
      apply(TIERS[ORDER[index]]);
      wait = COOLDOWN_SECONDS;
    }
  }

  return {
    frame,
    get tier() {
      return ORDER[index];
    },
    get fps() {
      return Math.round(fps * 10) / 10;
    },
  };
}
