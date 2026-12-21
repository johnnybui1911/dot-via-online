# "Nhẹ nhàng" (gentle) theme prototype

Status: completed. The temple scene is replaced by a cosy little shop at dusk; the flow, form, camera rules, audio cues and `window.__proto` are unchanged in behaviour.

## Files

- `/private/tmp/claude-501/s/259320624821/scratchpad/proto-c/index.html` (restyled UI, new blessing markup)
- `/private/tmp/claude-501/s/259320624821/scratchpad/proto-c/scene.js` (new scene, one module, no temple code left)
- Scratch: `/private/tmp/claude-501/s/259320624821/scratchpad/proto-c-shots/verify.mjs` (flow check and final screenshots)

Run: `python3 -m http.server 8748 --bind 127.0.0.1` from the proto-c folder. The server I started is stopped.

## What was built

- Scene: rounded cream shop with arched sage door and porthole, display window with goods on shelves, striped scalloped awning, signboard showing the live shop name, flower box, bench with a sleeping cat, stool, potted plants, bicycle with a flower basket, two paper lanterns, fairy lights, picket fence, round trees, pastel neighbour houses, cobbled forecourt, hills, puffy clouds, moon and stars. A terracotta brazier with a heart vent sits on a round step with the petition above it.
- Owner correction applied: the identity comes from the storefront. There is one small box by the bench and no shipping props.
- Before: lavender dusk, drizzle (visual and a faint hiss), dark windows, unlit bulbs, flowers and leaves hanging.
- After: peach-gold sky, window, porthole, sign, lanterns and fairy lights on, plants spring up, shower of chunky coins, plump ingots, rounded red envelopes, hearts, stars and petals, plus sparkles.
- Fire: plump teardrop flames in coral, amber and butter, no white-hot core.
- UI: Baloo 2 and Quicksand, pill buttons, cream form sheet, coral accents. Form text colours were chosen for at least 4.5:1 by calculation, not measured with a tool.
- Result text (owner feedback): shop name first and largest on one line up to 24 characters (`clamp(22px, min(11, 152/len)vw, 92px)`), then "Vía dữ đã đi" / "Tài lộc đầy nhà" at about 0.55 of that, then "Bình an, phát tài phát lộc". No panel.
- Paper (owner feedback): sheet 1.4 x 2.1 (was 1.36 x 2.04), narrower text margins, nothing in front of it, "Khang Nguyên" / "Store" wrapping, rounded coral border, blossom corners, round seal.
- Sound: same cues and cue names; the `gong` cue is now a light bell with a short music-box run, ignition is a soft whoosh, crackle and crickets are quieter.
- Performance: no planar reflector any more, pixel ratio capped at 2, 1024 shadow map on phones. `degrade()` stage 1 drops the fire shadow, drizzle and a third of the falling pieces; stage 2 sets pixel ratio 1.

## Verification (headless Chrome, phone 390x844 and desktop 1440x900)

- `node --check scene.js` passes; no console errors, warnings or failed requests through the whole flow at both sizes and at 800x800.
- Camera unchanged over 3 s on intro, form and result screens; a drag during a glide cancels it.
- Intro shows only "BẮT ĐẦU"; defaults "Khang Nguyên Store", story max 40.
- Chips and custom input are mutually exclusive both ways.
- Audio context running after start; cues after one burn: ambience 1, ignite 1, crackle 1, gong 1, tinkle 19. Toggle takes gain to 0 and back to 0.9.
- "ĐỐT LẠI LẦN NỮA" returns to the form with the blessing hidden.
- Reduced motion: poses are set instantly, no glide.
- `degrade()` twice reports stage 2, pixel ratio 1, fire shadow off.

## Screenshots (all viewed), in `/private/tmp/claude-501/s/259320624821/scratchpad/proto-c-shots/`

- `final-phone-1-intro.jpg`, `final-phone-2-form.jpg` (custom story typed), `final-phone-3-burn.jpg`, `final-phone-4-result.jpg`
- `final-desktop-1-intro.jpg`, `final-desktop-2-form.jpg`, `final-desktop-3-burn.jpg`, `final-desktop-4-result.jpg`
- `final-thumb.jpg` (800x800 result state; the sound button and restart button are hidden by the capture script for a clean thumbnail)

Iteration: four rounds at phone size (overexposed result, crystal-like flames, pink monochrome palette, cut-off props, seal over date were fixed), one desktop pass.

## Not verified, and where it falls short

- Sound was checked only through context state and cue counts; nobody listened to it.
- No real phone was used: frame rate, touch pinch and the automatic low-fps trigger are untested on hardware (only `degrade()` called by hand).
- The result state on a phone is still a little hazy and low in contrast behind the shower; fairy lights read weakly there.
- On a phone the result sub-lines are 19 px for the default name because the name follows the given formula (33 px for 18 characters).
- Bench and the right-hand leafy plant are partly cut off at the edges in portrait.
- Falling pieces pass through props (bench, bicycle) rather than landing on them, as in the lacquer theme.
- The paper stays a rectangle; only its printed border is rounded.

## Unresolved questions

- Should the thumbnail keep the blessing text, or show the bare lit scene?
- Is `gong` acceptable as the cue name now that it sounds like a bell?
