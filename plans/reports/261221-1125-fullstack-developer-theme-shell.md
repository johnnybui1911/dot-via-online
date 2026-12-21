# Theme shell report

Status: done with concerns (see "Needed from theme modules" and "Not verified").

## What was built
- `src/themes.js` (registry, lazy loaders, preview paths, canvas fonts per theme) and `src/theme-ids.js` (ids, default, `?theme=` parsing, unit tested). Default is `lacquer`; card order Sơn Mài, Sân Đình, Nhẹ Nhàng. The glob in `themes.js` lists `lacquer.js` and `gentle.js` explicitly, so a missing file fails at load time, not at build time.
- `src/scene.js`: `createScene` alias, `dispose()` (rig, composer, reflection, environments, all geometries, materials and textures, shadow maps, renderer and context loss). It is a lazy chunk, so its GLBs, Draco decoder and code load only when Sân Đình is picked.
- `src/main.js`: intro with the hero title, the three-card radio group and `BẮT ĐẦU`. A theme change loads the module and fonts first, freezes the last frame as a backdrop, disposes the old scene, swaps in a fresh `<canvas>`, rebuilds capture, and then applies the skin and the audio profile. Changes are serialised (the latest pick wins). A failed module or scene build shows a Vietnamese toast and rebuilds the previous theme. Boot falls through the other themes if the wanted one cannot load. `?theme=` wins, then sessionStorage, then lacquer; an invalid value gives lacquer. The result screen has `Đổi mẫu`.
- `src/styles.css`: one custom-property block per theme (`:root[data-theme=...]`) drives fonts, colours, radii, buttons, inputs, chips, the form panel (gentle uses a cream sheet), toast, sound button, cards, hero and result text. Hero and result text use stacked outline and fill layers in one grid cell. The outline is thin and the glow has zero offset. Gradient fills sit in `@supports` with a solid fallback and padded spans for descenders.
- Result text: shop name first, as typed, sized from its measured range width (`fitShopName`, re-fit on resize, `fonts.ready` and `loadingdone`), one line up to 24 characters, wrapping beyond. Below it come two blessing lines at about 0.52 of the name size, then one small line. No panel.
- `src/capture.js`: the saved PNG and video read the same custom properties (fonts, colours, glow, case) and draw the same hierarchy with `fitName`. No offset shadow. Unit tested.
- `src/audio.js`: per-theme profiles. Courtyard and lacquer share the deep bell. Gentle has a light bell, a music-box run, soft chimes and quieter ambience. `setProfile` does not retrigger cues. Tested.
- Courtyard paper: upright and square to the camera until the burn (sway only while burning); mesh widened 1.45x with the canvas aspect to match, text margins narrowed, larger type. Two-line names split front-heavy ("Khang Nguyên" / "Store"; test added). Burn close-up: `fill` option in `camera-rig` (courtyard only, 0.66) plus exposure and bloom easing when the camera is close to a burning flame.
- Fonts: `@fontsource` Latin and Vietnamese woff2 for Be Vietnam Pro (400-800), Lora (600, 700, italic 500), Playfair Display (900), Baloo 2 (700, 800) and Quicksand (600, 700). The old TTFs were removed. No third-party requests.
- `public/themes/*.jpg`: regenerated as clean 480 px squares of each golden result state (46, 54 and 44 KB). README updated (themes, `?theme=`, adding a theme).

## Download sizes (production build, measured in Chrome)
| Load | Raw | Gzip approx. |
| --- | --- | --- |
| First load, default lacquer (no GLB, no Draco) | 1.08 MB | 0.50 MB |
| Extra when choosing Sân Đình | +3.79 MB | +3.47 MB |
| Extra when choosing Nhẹ Nhàng | +0.14 MB | +0.11 MB |
| `?theme=courtyard` straight away | 4.80 MB | 3.95 MB |
| `?theme=gentle` straight away | 0.98 MB | 0.41 MB |

All are under the 5 MB budget. Gzip is estimated with zlib for js, css and wasm; images, fonts and GLBs count raw.

## Verification (screenshots looked at)
- `npm test`: 65 pass. `npm run build`: no warnings.
- 390x844 and 1280x800, all three themes: intro (cards, hero, button), form with a readable paper, burn, result (name largest, one line, clean text), save image (PNG produced, themed text), restart, `Đổi mẫu`. No console errors. 320x640 intro checked for lacquer and gentle.
- Intro geometry at 390x844, 320x640, 360x560 and 1280x800: hero never overlaps the cards. It is centred exactly on the screen at 390x844 and 1280x800, and sits a little higher on shorter screens. Touch targets are at least 87x108 px. `prefers-reduced-motion` turns the hero animation off.
- Ten back-and-forth switches plus a keyboard arrow: always one `#stage` canvas and one live WebGL context; JS heap stays between 20 and 70 MB. Blocked chunk and blocked GLB both give the toast, stay on the previous theme and leave one canvas.
- Contrast for form text, chips, inputs, placeholders, buttons and notes is at least 4.5:1 in all three themes (computed, worst case over a white scene). The lightest gradient stops of the lacquer and gentle buttons were darkened to pass.
- Courtyard: paper upright, nearly square, "Khang Nguyên" / "Store"; burn close-up shows paper and flame at 390x844 and 1280x800.

## Needed from theme modules
- `src/themes/gentle.js` `dispose()` loses the WebGL context and then calls `restoreContext()` so the canvas can be reused. The shell always gives a fresh canvas, so this leaves one live context on a discarded canvas per switch (confirmed: live contexts grew by one every time gentle was left). The shell now loses the context again after any restore, so nothing leaks, but gentle should stop restoring it. `waitForContext` can then go as well.
- `src/themes/lacquer/sheet.js` draws the paper heading in "Phudu", which is not self-hosted, so it falls back to Be Vietnam Pro. Switch to Playfair Display or add Phudu.
- Neither module uses the new `fill` option of `goToView`. It is only passed for the courtyard.

## Decisions
- Blessing copy is "Vía dữ đã đi" / "Tài lộc đầy nhà" with the small line "Buôn may bán đắt, tiền vào như nước" (prototype lines plus the existing wish). "Lộc tới!" was dropped.
- Switching disposes the old scene before building the new one, with a frozen frame of the old one behind, so two full scenes never share GPU memory on a phone.
- Lacquer reuses the courtyard's deep-bell audio profile.

## Not verified
- Real phones (iOS Safari gradient-text descenders, video recording, audio). Audio was checked only by unit tests with a fake context.
- Whether the preview cards look right on a slow connection (images are 44-54 KB each).
- `navigator.share` in headless Chrome never settled, so the save-image check disabled `canShare` and used the download path.
- No `--yagni` flag was passed; full scope delivered.

Status: DONE_WITH_CONCERNS
Summary: Three-theme shell, per-theme skin, sound profiles, new result text, courtyard paper and burn framing are built and verified in Chrome at phone and desktop sizes; tests and build pass.
Concerns/Blockers: gentle's `dispose()` restores its WebGL context (worked around in the shell); the lacquer paper uses an unhosted Phudu font; real-device checks were not possible.
