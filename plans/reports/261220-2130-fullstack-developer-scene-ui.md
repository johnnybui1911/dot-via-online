# Phase B report: scene, camera controls, effects, UI

Status: DONE. Verified against the real GLBs from `public/models/` (built 22:22).

## File layout

| File | Role |
|---|---|
| `src/scene.js` | Orchestrator. Loads the assets, sets up lights and post-processing, and drives the start, burn and result moods. Keeps the public API (`setPaper`, `setPhase`, `setBurn`, `update`, `render`, `resize`, `renderer`, `camera`, `getPhase`, `getMood`) and adds `goToView` and `quality`. |
| `src/assets.js` | Loads the GLBs with GLTFLoader and DRACOLoader, using the decoder in `/draco/`. Looks up the contract's nodes and materials by name and fails loudly if one is missing. `bakeNode` turns a node into one geometry for instancing. |
| `src/atmosphere.js` | Sky shader, stars, moon and halo, mountain ring, mist and fog (prototype variant 1). |
| `src/fire.js` | Flame billboards, embers, incense smoke, the glowing ash bed and the light shaft that appears after the burn. |
| `src/shower.js` | Coins, ingots and envelopes as `InstancedMesh`es (gravity, tumbling, about 2 in 5 pile on the ground), plus sparkles. |
| `src/paper.js` | Canvas drawing reused, with the situation line added. Burn shader from the prototype. `uprightPaperGeometry` normalises the GLB `Paper` plane. |
| `src/camera-rig.js` | OrbitControls with prototype limits, five presets tweened in spherical coordinates, and an idle drift. |
| `src/quality.js` | Quality tiers, initial pick and step-down monitor. |
| `src/util.js` | Shared helpers: lerp/smooth, seeded random, canvas texture, soft-dot sprite, GLSL noise. |
| `src/main.js`, `index.html`, `src/styles.css`, `src/capture.js` | Loading state, preset row, restyle, cover-cropped recorder. |
| `src/quality.test.js`, `src/paper.test.js` | 18 unit tests, run with `npm test` (`node --test`, no new dependency). |
| `public/draco/` | Decoder copied from `three/examples/jsm/libs/draco/gltf` (plus the JS fallback, which is fetched only without WebAssembly). |
| `package.json` | Adds `build:models` and `test`. |

The old hand-built temple is gone: `grep -n "roofGeometry\|ingotGeometry" -r src` returns nothing, and there is no procedural fallback scene.

## How quality tiers decide

| Tier | Pixel ratio cap | Shadow map | Bloom | Particle and shower density |
|---|---|---|---|---|
| high | 2 | 2048 | on | 1.0 (620 coins, 110 ingots, 240 envelopes, 260 embers, 420 sparkles) |
| medium | 1.5 | 1024 | on | 0.6 |
| low | 1 | off | off (direct render) | 0.35 |

- **Initial tier.** A software GPU (SwiftShader, llvmpipe and similar) starts low. On touch devices: 4 or more cores and at least 3 GB memory (missing `deviceMemory`, as on Safari, counts as 4) start medium; otherwise low. Desktops with 8 or more cores and 8 GB (or no memory hint) start high; 4 to 7 cores start medium.
- **Monitor.** After a 1.5 s warm-up, frames are judged in 2 s windows by their average frame rate. Frames longer than 250 ms, and hidden tabs, are ignored. Two consecutive windows under 45 fps step down one tier, followed by a 1 s cooldown.
- **No oscillation.** The tier never steps up, so it cannot oscillate.
- **Why average and two windows.** The median would miss slow frames interleaved with fast ones, and stepping on a single window let a one-off encoder-start hitch drop a 60 fps desktop to medium. Both cases are covered by tests.
- **Readout.** `window.__dotVia.tier` and `window.__dotVia.fps` (rolling 1 s) are live getters.
- **Cheap moon shadow.** The moon light's shadow renders once per tier change (`shadowMap.autoUpdate = false`), since the courtyard is static.

## Decisions

- **Full-bleed stage, cover-cropped recording.** The stage now fills the viewport (it was a 9:16 letterbox). The 720x1280 recorder cover-crops the centre of the canvas, so on phones almost nothing is cut, while desktop recordings are a tighter, but still correct, view of the same camera. The camera fov is 62 in portrait and 50 in landscape.
- **Paper placement.** The paper sits 0.35 m toward the camera from `FireOrigin`, and its fire tint stays below the bloom threshold. Without this, the additive flames washed it to white and the burn was not readable.
- **Shower centre.** The rain centres on a point 35% of the way from the orbit target to the camera, with a 6 to 7 m radius. This fills the frame from every preset. Items landing inside the burner bowl respawn; items landing on the pedestal ring rest on its top, which is measured from the `Pedestal` bounds.
- **Lamp lights.** Lamp point lights are placed from the `LampGlass_n` positions (left and right averages) plus one in front of the gate.
- **`GateGlow`.** Made additive and transparent, with opacity 0.55 × the result glow, so the arches stay see-through at night.
- **Shader precompile.** Shaders are precompiled for both the direct path and the composer's render target. The composer variants were otherwise compiling mid-transition into the result.
- **`preserveDrawingBuffer` dropped.** Capture draws right after `render()` in the same task.
- **Cheaper recorder paint.** The recorder's text and scrim layer is cached per overlay, and paints are capped at the 30 fps the stream captures.
- **Idle drift.** The camera sways ±0.25 rad of azimuth over a 40 s period rather than rotating continuously, so it never turns its back on the gate. It resumes 4 s after the last touch and is off under `prefers-reduced-motion`, where presets also jump instead of tweening.
- **Preset target for "Sát mặt sân".** This preset targets (0, 1.2, 0) so it can sit near ground level. The polar limit is π/2 + 0.06, with a camera height floor of 0.3 m.
- **Copy.** No new visible copy was added. The loading state shows the existing brand "Đốt vía online" and a progress bar (`role=progressbar`, labelled with the brand). The paper now prints the chosen situation, which the brief asked for.
- **Paper orientation.** The `Paper` orientation normaliser handles any authored orientation (flat, mirrored, rotated). This is covered by 10 unit tests.
- **Build warnings.**
  - Vite also emits three's built-in Draco copies into `dist/assets` because `DRACOLoader` references them via `import.meta.url`. They are never fetched, since `setDecoderPath('/draco/')` wins.
  - The "chunk larger than 500 kB" message is a warning. I left `vite.config.js` untouched.

## Verification

All browser checks used Playwright with system Chrome headless on an Apple M4 (ANGLE Metal). The scripts live in the session scratchpad (`e2e/`), not the repo.

- **Build.** `npm run build` passes (only the chunk-size warning). `npm test` gives 18 of 18 passing.
- **Full flow, real GLBs, 390x844 at 3x mobile and 1440x900.** Start, burn, result, then "Đốt lại lần nữa", with zero console errors or warnings.
  - States match the brief: the start is dark and empty with moon, mist, thin smoke and lamps off. The paper burns from the bottom up in the flame while the courtyard is fire-lit. In the result, lamps and gate glow are on and coins, ingots and envelopes rain, pile up and sparkle. "Again" returns to the dark state with a whole paper.
  - Dragging changes the view. All five presets tween correctly.
  - A grid probe shows every non-control point hits the canvas on all screens.
  - Save image produces an `image/png` blob (PNG magic bytes checked, about 1.3 MB). Video recording starts and yields `video/mp4` (about 2.9 MB).
- **Fallback.** With 404s on the models, `#fallback` shows, and the loading UI and preset row stay hidden.
- **First load** (production build via `vite preview`, network responses before the start screen is usable): **3.22 MB uncompressed, about 2.00 MB gzip**.
  - GLBs: 1.49 MB.
  - JS: 723 KB (186 KB gzip).
  - Fonts: 751 KB (Lora plus Be Vietnam Pro 400/500/600/800).
  - Draco: 251 KB.
  - CSS and HTML: 9 KB.
- **fps and tier** (sampled every 0.5 s, calm host, real GLBs):
  - Desktop 1440x900, unthrottled: high tier, 60 at start. During burn and early result, while MediaRecorder runs, it is 42 to 58 and returns to 60 when recording stops. With MediaRecorder disabled the burn and shower hold 60, so the gap is the recorder's per-frame canvas copy plus encode.
  - Desktop, 4x CPU throttle: high tier, burn minimum 41 (median 47), shower minimum 43.5 (median 47).
  - Phone emulation, 4x CPU throttle: medium tier, burn minimum 48 (median 57), shower minimum 37 (median 52).
- **Measurement caveat.** Early in the session another heavy GPU/CPU load was running on this machine (an Android emulator, a VM, Blender). Under that, even a blank WebGL page dropped and the app read 5 to 12 fps. Those numbers are discarded; the figures above were taken with a blank-page baseline of 60.

## Not verified

- Real phones: iOS Safari recording, Android Chrome. The README already notes iPhone video is untested.
- Firefox.

## Unresolved questions

- Desktop sits at about 45 to 55 fps while a recording is in progress. Is that acceptable as "about 60 on desktop"? If not, the next lever is capturing from a smaller canvas copy.
