# Lacquer prototype (proto-b) revision report

Folder: `/private/tmp/claude-501/s/259320624821/scratchpad/proto-b/` (exactly `index.html` and `scene.js`; originals backed up as `index.orig.html` and `scene.orig.js` in `proto-b-shots/`). The git repo was not touched.

## Delivered (owner requests 1-8)
1. Default shop name is "Shop Khang Nguyên" (input default and paper).
2. No camera-angle buttons. Buttons in the DOM: sound, BẮT ĐẦU, two chips, ĐỐT VÍA, ĐỐT LẠI LẦN NỮA.
3. No auto-rotate, drift or sway. The camera moves only on drag/zoom (OrbitControls, damping inertia after release only) or on a step change. A drag or wheel cancels a glide. Reduced-motion makes glides instant.
4. First screen shows the full scene with one primary button, "BẮT ĐẦU". After it, the camera glides to a close-up. The paper is computed to fill the band above the measured form height, so it is large, centred and not covered. The paper is a 1024x1536 canvas texture (cream fibre paper, red double border, "SỚ ĐỐT VÍA", shop name auto-fit to 1-3 lines, story, date in Asia/Singapore, seal). It redraws live while typing.
5. The form has a shop name input, two chips, and one empty story input (maxlength 40). Typing deselects the chips and picking a chip clears the input. All user text goes through `value`, `textContent` or canvas.
6. Burn: the paper burns from the bottom with noise-eroded edges, char, glowing rim and a flame strip on the burn front. Then the camera glides back to the wide pose and the scene turns golden. The blessing sits directly on the scene with no card: Playfair Display 900, a gold gradient fill, a 12-direction dark-red outline, and a layered drop and glow shadow (Google Fonts link updated). "ĐỐT LẠI LẦN NỮA" returns to the form step.
7. Web Audio only, no files: wind and cricket ambience, fire whoomph, crackle and fire bed, a deep multi-partial gong with a generated-impulse reverb, and coin and chime tinkles. Everything goes through a master gain and compressor, with enveloped, click-free starts. Audio starts from the BẮT ĐẦU click, suspends when the tab is hidden, and the 48 px toggle has an `aria-label`.
8. Realism pass:
   - Materials: MeshPhysical lacquer with clearcoat plus grain, wear and roughness maps; gold leaf with roughness and bump variation; aged tile roofs; bronze urn with verdigris, metalness and roughness maps; stone and plaster with moss and stains.
   - Gate detail: curved hip roofs with corner horns, brackets, rafter ends, gilded fascia trim, lotus-bud pillar tops, a signboard and ribbed paper lanterns.
   - Scenery: tapered-limb frangipani trees with instanced leaf cards, and stone lanterns with fireboxes.
   - Floor: wet lacquered stone (PBR slabs) plus a custom Reflector shader that adds blur growing with distance, wave distortion, Fresnel, wet-patch masking and distance fade.
   - Fire: turbulent layered shader with a hot-core-to-dark-red ramp, embers, smoke, a flickering shadow-casting point light, and a moving glow on the coals.
   - Lighting and post: moon key light, vermilion backlight rim, custom PMREM environment, depth fog, ACES tone mapping, restrained bloom (threshold 1.0).
   - Shower: cash coins with square holes, ingots, and metal-and-paper red envelopes.

## Verification (Playwright, Chrome with Metal GPU, 390x844 @2x and 1440x900)
- `node --check scene.js` passes. Zero console errors or warnings at both sizes. The only warning seen was an oscillator frequency above range, which I fixed. A favicon 404 was also removed.
- Scripts: `proto-b-shots/verify.mjs`, `drag.mjs`, `shot.mjs`, `cam.mjs`.
- Camera static for 3 s on the intro, form and done steps. A drag during a glide cancels it, and the wheel zooms.
- The glide runs only on start (2.4 s), on burn (1.1 s), and on the return to wide (3 s). With reduced motion the glides are instant (`gliding` false right after click).
- Pointer events: `elementFromPoint` over the paper and over empty areas returns the canvas.
- Audio: the context was `running` after start. Cue counts after a full burn were `{ambience:1, ignite:1, crackle:1, gong:1, tinkle:16-18}`. The toggle sets gain 0.9 -> 0 -> 0.9 and flips the label. A simulated hidden tab gave `suspended`, then `running` again on visible.
- Touch targets: sound 48x48, chips and inputs 46, CTA 56.
- Chip, input and paper logic checked through DOM state.
- Desktop frame rate measured about 54 fps in headless (the sampling window caps near 60).

Screenshots, all in `/private/tmp/claude-501/s/259320624821/scratchpad/proto-b-shots/`:
- Phone (390x844):
  - `fp-1-intro.jpg`: first screen, only BẮT ĐẦU.
  - `fp-2-form.jpg`: form step with paper large and a typed story.
  - `fp-3-burn.jpg`: mid-burn close-up.
  - `fp-4-result.jpg`: result wide shot, text directly on the scene.
- Desktop (1440x900): `fd-1-intro.jpg`, `fd-2-form.jpg`, `fd-3-burn.jpg`, `fd-4-result.jpg`.
- Detail close-ups: `c-gate3.jpg` and `c-urn.jpg`.
- Earlier iteration rounds: `r1p` through `r6d`, and `orig-*.jpg` for the starting look.

## Iteration notes (look rounds)
- Round 1 fixes:
  - Wide shot too bright and orange. The sun disc was 4x too large, and the halo, env panels and backlight washed the floor and sky. All were dimmed.
  - Flames were a blown-out white wall. Scale and HDR output were cut.
  - Paper shop name overlapped its label. Fitting now prefers fewer, larger lines.
  - Paper burned away before the burn finished. Front mapping was retuned.
  - Falling items were small and sparse, and resting items never recycled. They are now larger, more numerous and recycled.
  - Gold items read black from dark reflections. Emissive and env intensity were raised.
- Round 2 fixes:
  - Roof tiles were not visible because the texture clamped instead of repeating. Fixed.
  - Floor reflection was too uniform and read as terracotta. Strength was reduced, with wet patches and distance fade.
  - Bark and gold bump were too coarse, and embers looked like large bokeh. All were reduced.

## Where it still looks artificial (honest)
- Geometry is procedural boxes, lathes and tubes. Roofs, brackets and horns read as a game asset, not a photo. Horns look like bent rods.
- The sun disc is a flat vermilion graphic, intentional for the lacquer identity, but not realistic. In the result state it washes to pale cream.
- The floor reflection is a single planar reflection. At night it is a smooth orange streak under the sun. Its slab joints are only subtly visible, and it still leans orange rather than near-black lacquer.
- Leaves are large, uniform cards. Trees and walls are plain silhouettes with little surface detail.
- The paper is a flat plane with a gentle bow, so it looks like a card hanging in the air. It has no physical support and does not curl as it burns.
- Flames are camera-facing billboards, so they can look flat when the camera orbits to a high or side angle. The result-phase fire is a white column.
- Coins, ingots and envelopes fall with random tumble and no collision, and they stack and overlap on the floor.
- The audio is synthesised and plausible, but I could not listen to it.

## Could not verify
- Real phone performance. Only desktop GPU headless Chrome was tested, with no throttling. The adaptive path (Reflector off, glossier fallback floor, then pixel ratio 1) is implemented in `degrade()`, which is exposed on `__proto`, but it was never triggered by real low fps. The Reflector-off look was seen once, in the broken first frame (before a NaN fix), not after.
- Whether the audio is audible or well balanced, and whether there are any clicks. This was checked from code and state only.
- The on-screen keyboard resize behaviour. The camera re-frames the paper on a viewport resize if the user has not moved it. That is a layout-driven jump, not auto-motion.
- Safari and Firefox. `ctx.letterSpacing` is not used, but `background-clip:text` and MSAA half-float render targets are untested there.
- Damping inertia after a drag release keeps micro-moving the camera for about 1 s. This is user-input inertia and is expected.

## Unresolved questions
- Should the paper be lit physically (a real lantern light) instead of the shader brightness uniform?
- Is the large vermilion disc wanted at the result stage, or should it become a gold sunburst?
