# Realism pass: report

Result: the scene reads much closer to a real night courtyard with a real fire. The one honest "still artificial" list is at the end.

## Audit of the interrupted work

| Piece | State found | Decision |
|---|---|---|
| `fire.js` ray-marched flame, embers, smoke, ash bed | Written, tuned wrong: base of the flame missing (pinched cone, over-eroded), core blown to white | Kept, re-tuned (below) |
| `atmosphere.js` (moon, clouds, stars, height-fog hookup) | Written, but `scene.js` never passed it the fog uniforms, so the page would have thrown on the first frame | Kept, wired |
| `fog.js` (height fog, mist, light scattering) | Not wired | Kept, wired, fixed (scatter needed a density scale, mist needed its own lighter colour, shader-program cache key collided with other patched materials) |
| `environment.js` (night-sky and lamp-lit environment maps) | Not wired | Kept, wired; the lit capture was far too dark, so floor, wall and sky glow were raised |
| `film-pass.js` | Not wired; grain read as a screen-door pattern in the dark | Kept as a vignette-only pass, grain dropped |
| `reflection.js` (planar floor mirror) | Not wired | Kept, wired (high tier only) |
| `quality.js` tiers + `tiersFrom` | Fine | Kept |
| Draco in `assets.js` | The 719 kB `draco_decoder` JS, two wrappers and two wasm files are emitted by three's own loader, not by the dev-only line (identical output without it) | Dev line kept (dev needs it). In production only the gltf wasm decoder (286 kB) and its wrapper (59 kB) are requested; the 719 kB JS fallback is emitted but never fetched. No chunk-size warning. |

## What changed

- `src/scene.js`: wires fog, environments, planar reflection, film pass and the fire light. The fire light is a flickering, wandering point light (`fireFlicker`) with a cube shadow on the high tier, so shadows visibly move. Moon is a cool key behind the gate with a static shadow map, the result state is lit by lamps, fire and the lit environment rather than a global lift, exposure and bloom threshold lowered. Gate-arch glow now has height falloff and wisps. Every tier the stepper can reach is precompiled before the first frame. The scene API used by `main.js` and `camera-rig.js` is unchanged, and `createCameraRig(..., { paper, pivot: fireOrigin })` is kept.
- `src/fire.js`: flame volume reshaped (wide base, hot yellow core, orange body, dark-red edges, domain-warped tongues that detach near the tip), lit-from-below smoke with ragged noise puffs and a wind drift, embers that cool as they climb.
- `src/atmosphere.js`, `src/fog.js`: moonlit ground mist in its own colour, drifting patches, fire and lamp light scattered through the air, sky scatter damped.
- `src/environment.js`: two environment captures (night, lit yard) built from the real sky, hills and lamp positions; coins, ingots and bronze reflect them. They cross-fade through zero, so the swap is invisible.
- `src/shower.js`: per-instance tint for coins and ingots (brassy, redder, dulled), smaller sparkles.
- `src/quality.js`: new per-tier switches (`fireShadowSize`, `reflection`, `fireSteps`, `film`).
- `blender/dvmodels/texgen.py`, `courtyard.py`: stone is 1024 px with grit, pits, hairline cracks and lichen, stronger normals; the pedestal is box-mapped (its lathe UVs smeared the texture radially across the flat caps and made it look like wood).
- New `src/fire.test.js`; `quality.test.js` extended.

Tier behaviour: high = fire cube shadow, moon shadow, planar floor mirror, 28 flame steps, bloom, vignette. Medium = moon shadow, 16 steps, bloom, vignette; the floor keeps wet GGX speculars from the fire and lamp lights and the environment. Low = no shadows, bloom or vignette, 10 steps, moon dimmed by half to compensate for the missing shadows.

## Decisions worth knowing

- Fog scatter needs a density factor; the earlier raw integral flooded the whole frame orange.
- Low tier fogs in display space, where scattered light reads brighter, so its scatter gain is halved.
- Grain removed rather than tuned: at device-pixel size it produced a visible stripe pattern.
- The planar reflection is high-tier only; it doubles draw calls, which is what the medium tier cannot afford on a phone CPU.

## Verification

- `npm test`: 40 pass (34 at handover, +quality and flicker tests, plus the other session's tests). `npm run build`: no warnings.
- `bash blender/build.sh` from the working tree: exit 0, contract checks pass. Sizes: courtyard 1730 KiB, burner 236 KiB, props 27 KiB, total 1.95 MB (limit 3 MB). A second build of the courtyard was byte-identical (deterministic).
- First load (production, phone viewport, measured raw / gzip): 3.91 MB / 2.59 MB, 14 requests (limit 5 MB).
- Console: no errors or warnings through start, burn and result on desktop and phone, in dev and in the production build.
- Frame rate (production build, headless Chrome on an Apple GPU through the full start, burn, result flow):
  - Desktop high, unthrottled: median 60, minimum 41.6 once (at result start), tier stayed high.
  - Desktop high, 4x CPU throttle: median 60, stayed high.
  - Phone viewport (medium), 4x CPU throttle: median 60 in every phase, minimum 51 to 53 around the burn start.
  - Forced stress (20x CPU throttle, high): stepped high to medium to low with no console error, so the precompiled variants switch without a hitch exception. Low tier fps under that load was 39 median.
  - `?tier=` only works in dev, so low was looked at in dev screenshots (phone, 53 fps unthrottled) and not throttle-measured separately.
- After screenshots, same camera positions as the before set (burn captured 3 s after the burn starts, the before set was at 1.2 s, so the flame is more developed): `/private/tmp/claude-501/s/259320624821/scratchpad/realism/after-{start,burn,result}-{desktop,phone}[-close|-low].jpg` (18 files). Extra look-dev shots are in the same folder under `t*`, `ped*`, `mist1`, `gate1`.

## Before and after, in the areas worked on

- Fire: from a smooth white-yellow blob to a tapering flame with a hot base, orange body, red tips and detached licks; moving light and shadows from it; smoke is lumpy and warm underneath; embers fade from yellow to deep red.
- Light: start is moonlit blue with cold mist and moon patches on a wet floor; burn is a warm pool with cool surroundings; result is lamp-lit with warm, localised spill.
- Floor: wet speculars everywhere, plus a real mirror of fire, lamps and sky on the high tier.
- Metals: coins and ingots now show dark and bright reflections of the yard instead of a flat gold.
- Sky: moon with aureole, thin clouds lit near the moon, stars occluded by clouds.

## Still artificial (honest list)

- The flame is a ray-marched approximation: from 2 to 3 m it is convincing, but very close it is smooth compared with video fire, and bloom still softens it. On medium (16 steps) the shape is plausible but stringier.
- Trees are lit as flat leaf cards: good silhouettes, no light transmission or sway, so under firelight they look like orange cut-outs.
- The paper (owned by the other session) is a flat, evenly lit sheet with no fibre or curl shading; it is the least real thing at close range.
- Plaster walls still look smooth and evenly orange under the fire; roof tiles lack depth.
- The sparkle sprites read as sprites up close.
- Medium tier has no shadow from the fire and no mirror, so the burn there is less grounded than on desktop.
- The stone texture is slightly speckly at close range.

## Could not verify

- Real phone GPU and thermal behaviour: all frame rates are from a desktop Apple GPU with CPU throttling only, so GPU-bound slowdowns on phones are untested. The tier stepper is the safety net.
- Safari and Firefox.
- The reduced-motion path was not exercised for the new effects.

## Notes for the owner of `src/util.js`

`softDotTexture` is no longer used anywhere (the sprites it served now use their own textures). I did not touch `util.js`; it can be removed there.

## Unresolved questions

- None blocking. If the owner wants the planar mirror on phones, it needs a measurement on a real mid-range device first.
