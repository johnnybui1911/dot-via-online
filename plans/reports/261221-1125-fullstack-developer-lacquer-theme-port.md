# Lacquer theme port

Status: done, with one unverified item (desktop fps, see below).

## Files (all new, all under src/themes/)
- `src/themes/lacquer.js`: entry, `createScene(canvas, { onProgress, onUserCamera })`. Renderer, lights, composer (bloom), camera and glides, state machine, quality, fonts, dispose.
- `src/themes/lacquer/world.js`: environment map, sky, sun, hills, floor and planar mirror, gate, walls, trees, stone lanterns, burner, per-frame mood.
- `src/themes/lacquer/effects.js`: flames, burn-front flames, embers, smoke, mist, light shaft, coin/ingot/envelope shower, glints.
- `src/themes/lacquer/sheet.js`: the petition mesh, canvas drawing, burn shader.
- `src/themes/lacquer/canvas-kit.js`: procedural canvas helpers and shared textures.
- `src/themes/lacquer/helpers.js`: pure helpers (text wrap and fit, sheet date, progress-to-stage mapping, quality steps).
- `src/themes/lacquer.test.js`: 11 tests for those helpers.

Imported unchanged from the shell: `paperCloseUp` (camera-rig), `createQuality`/`pickInitialTier`/`TIERS`/`tiersFrom` (quality), `createRandom`/`lerp`/`smooth` (util). `createCameraRig` does not fit (its wide pose and polar limits are hard-coded for the courtyard), so the glide and OrbitControls setup are local.

## Behaviour
- Burn progress mapping (shell drives 0..1.08 over 6.2 s): fire catches at 0.08, sheet burns 0.12 to 0.80, sky and lamps start to warm at 0.90 (the wide glide, which starts at 0.5 and lasts 2.8 s, has nearly settled). `setPhase("result")` starts the shower and a one-off flash, so both land with the shell's result bell. The prototype fired its gong, flash and shower at one moment during the burn; here the glow leads slightly and the flash and shower follow the shell's result cue.
- `setPhase("start" | "burn")` resets to a whole sheet and an empty yard. `setPhase("result")` hides the sheet.
- `goToView("paper", { region, instant })`: `region` as fractions of the height (what main.js passes); values above 1 are read as CSS px. While the phase is "burn" the sheet takes 70% of the band so the fire stays visible (the prototype framed the burn smaller). `goToView("wide", { seconds })` uses the prototype's portrait and landscape wide poses.
- Reduced motion gives instant poses. A drag, wheel or pinch cancels a glide and calls `onUserCamera()`. The camera does not move otherwise.
- Quality: `high` is the full look; `medium` turns the planar mirror off and gives the floor a glossier coat; `low` also drops the pixel ratio to 1. Start tier is `low` when `pickInitialTier` says low, otherwise `high`, so phones keep the reflection as in the prototype. Dev builds accept `?tier=`.
- Fonts: sheet and sign draw with `Phudu` and `Lora`, with `Be Vietnam Pro` and generic fallbacks. Canvases are redrawn on `document.fonts` `loadingdone` and `ready`. No fonts are loaded by the theme. `Playfair Display` is not used in the 3D scene (the prototype used it only for DOM text).
- Seal speckle fix: the prototype punched transparent holes into the sheet beside the stamp; the port paints paper-coloured specks inside the stamp instead.
- `dispose()`: after it, `update` and `render` are no-ops. Measured in the harness: `renderer.info.memory` went from 470 geometries and 56 textures to 0 and 0.

## Canvas reuse after dispose (for the shell)
`forceContextLoss()` leaves a lost context attached to the canvas, so a new `WebGLRenderer` on the same canvas fails. `dispose()` cancels the loss event and records the extension. The next `createScene` on that canvas restores the context first. Verified: dispose, then a second `createScene` on the same canvas, rendered. The courtyard scene has no such handling, so if the shell swaps lacquer for courtyard on one canvas, the shell should use a fresh canvas or the same revive step.

## Verification
- `npm test`: 62 pass (11 new).
- `npm run build` (through `ak host gate`): passes, no warnings. It failed once earlier on a half-written `gentle.js`, then passed on retry.
- Harness (temporary, deleted): 390x844 and 1280x800 screenshots of start, form close-up, mid-burn and result match the prototype shots in look. No console errors or page errors. Camera stayed bit-identical over 1.5 s with no input. Drag and wheel called `onUserCamera` and stopped the glide. Reduced motion jumped instantly. Dispose and second scene on the same canvas worked. `onProgress` reported 0, 0.15, 0.3 up to 1; boot took 3.8 to 6.7 s (compiling shaders for all reachable tiers, under heavy host load).
- `git status --short` shows nothing of mine outside `src/themes/`. The vite server on 5175 was stopped.

## Not verified
- Desktop 60 fps. The machine's load average was 90 to 115 throughout, and headless Chrome measured 25 to 40 fps even at the low tier, which says nothing about a free machine. Measured cost per frame at the low tier: about 5.5 ms (form) and 13 ms (result). At the high tier under that load: about 12 ms (form) and 30 ms (result), with about 1300 draw calls in the result state. The prototype has the same cost structure (the fire casts a six-face shadow every frame, plus the mirror pass). If it proves heavy on a real device, the first lever is the fire shadow in the result state.
- The real shell flow (picker, sound, capture): the shell was mid-change, so I only drove the scene through a harness that mimics main.js.
- Real-device touch input and Safari.

## Requests for shared files
None.

Status: DONE_WITH_CONCERNS
Summary: Lacquer theme ported to `src/themes/lacquer.js` plus `src/themes/lacquer/`; tests and build pass, visuals match the prototype shots, dispose frees all GPU memory and the canvas can be reused.
Concerns/Blockers: Desktop 60 fps is unmeasured because the host load average was about 100. The courtyard scene cannot reuse a canvas after its own `forceContextLoss`, so a theme swap on one canvas should use a fresh canvas.
