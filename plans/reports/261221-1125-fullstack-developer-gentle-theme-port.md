# Gentle theme port ("Nhẹ nhàng")

Status: done. `src/themes/gentle.js` exports `createScene(canvas, { onProgress, onUserCamera })` with the same returned interface as `createNightScene`.

## Files (all mine)
- `src/themes/gentle.js`: renderer, composer, lights, ritual state, `setPhase` / `setBurn` / `update` / `render`, quality, `dispose`.
- `src/themes/gentle/`: `logic.js` (pure: `wrapText`, `fitBlock`, `burnStages`, `widePose`, `fovFor`), `world.js` (shop, props, ground, brazier, fairy lights), `sky.js`, `sheet.js` (sheet and sign textures, burn shader), `effects.js` (flames, embers, smoke, mist, drizzle, glints), `shower.js`, `camera.js`, `canvas.js`, `glsl.js`, `dispose.js`.
- `src/themes/gentle.test.js`: 6 tests for the pure helpers. `npm test`: 62 pass. `npm run build`: passes, no warnings.
- Harness files (`harness-gentle.html/.js`) were created and deleted; the Vite server on :5177 is stopped.

## Mapping decisions
- Burn: ignition at progress 0.113, the sheet burns over 0.145..1.0 (paper hidden at the end), as `burnStages`. Flash, glow and shower start in `setPhase("result")`, like src/scene.js starts its fortune, so they line up with the shell's result sound.
- Fire level: `burn` phase 0.25 then 1; `result` 0.5; `start` 0.
- Quality (reusing `createQuality` and `TIERS` from src/quality.js): high = everything; medium = no fire shadow, 80% of the falling pieces, drizzle kept; low = pixel ratio 1, 60% of the pieces, no drizzle. Pixel ratio comes from `TIERS`. Shadow map size and MSAA samples are chosen once from the starting tier. `?tier=` works in dev builds.
- Camera: local rig (`gentle/camera.js`) reusing `paperCloseUp`. `createCameraRig` was not usable because it hardcodes the wide pose. Same `goTo(name, { region, seconds, instant })` contract; user input cancels a glide and calls `onUserCamera`; reduced motion gives instant poses. The idle wide view is re-posed on resize when untouched.
- Portrait fixes: the wide pose backs off by aspect (fov 60) so the bench and plants fit; the bench, the right bush and the right leafy plant moved about 0.2-0.35 units inward. Result state: fog density 0.005, hemisphere 0.7, key light 1.55, environment 0.62, brighter and larger fairy-light bulbs and halos.
- Sign: a long shop name wraps to two lines instead of being cut.
- Fonts: the sheet and sign redraw on `document.fonts` `loadingdone` and `ready`. The module loads no fonts. Family stacks: `'Baloo 2', Quicksand, 'Be Vietnam Pro', system-ui`.
- `dispose()`: frees geometries, materials, textures (including uniform textures), instanced buffers, light shadow maps, the PMREM target, composer passes and targets, and the controls. It then calls `forceContextLoss()` and restores the context a tick later. Without the restore, a new `WebGLRenderer` on the same canvas fails. `createScene` waits up to 3 s for a lost context to come back.

## Verified
- Harness at 390x844 (dpr 2) and 1440x900: start, paper close-up, mid-burn (0.45, 0.7) and result all match the prototype screenshots. The portrait result is clearer and the fairy lights read.
- No console errors. The only failing request is `/favicon.ico` from the harness page.
- Camera does not move when idle (identical positions 2.5 s apart). A drag cancels a glide and fires `onUserCamera`. Reduced motion makes `goToView` instant.
- After `dispose()`: `renderer.info.memory` goes from 265 geometries / 32 textures to 0 / 0. A new scene on the same canvas renders fine. This was checked with and without reduced motion.
- All three tiers render without errors.

## Could not verify
- Desktop fps of about 60. The machine was saturated (load average about 75, over 80 Chrome processes), so measured fps was 35-45, and the stepper dropped tiers in the headless runs. GPU time per frame with `gl.finish` was about 11-17 ms at 1440x900 under that contention. Re-measure on a quiet machine.
- Real phones, the shell's own theme picker and the real sound cues. Only my harness drove the scene.
- The shell integration. The build already bundles `gentle`, so a shell import exists, but I did not run the app through it.

## Requests for shared files
None required.

## Unresolved
- The medium tier's 0.8 share and the "keep drizzle in medium" choice are mine. The prototype only had a 0.66 share in its first degrade step. Adjust in `PROFILES` in gentle.js if you want strict parity.
