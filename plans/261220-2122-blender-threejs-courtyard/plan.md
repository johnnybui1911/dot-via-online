# Blender + Three.js temple courtyard

Status: in progress. Tracking issue: https://github.com/johnnybui1911/dot-via-online/issues/1

## Outcome

Rebuild the visuals of Đốt vía online as the "Sân đình · Chính diện đêm rằm" courtyard: Blender-built
models, a Three.js scene the viewer can orbit, a dark and empty courtyard before the burn and a bright
fortune shower after it, a matching UI, and a deployment at https://dotviaonline.jblabs.me.

## Acceptance criteria

1. One command rebuilds compressed GLBs for: tam quan gate, enclosure walls, brick courtyard, bronze
   burner, stone lanterns, trees, paper petition, coin, gold ingot, red envelope.
2. The scene uses those GLBs; the old code-built roof geometry in `src/scene.js` is deleted.
3. Drag rotates the camera, scroll or pinch zooms, preset angle buttons exist, and the camera drifts
   slowly when untouched.
4. Before the burn: dark, empty, moon, mist, incense smoke. After: lamps on, coins, ingots and
   envelopes fill the frame with sparkles. The paper carries the shop name.
5. Three screens restyled; flow, copy, Save image and Save video unchanged and working.
6. Adaptive quality: about 60 fps on desktop, at least 30 fps under 4x CPU throttling during the burn
   and the shower.
7. First load at most 5 MB; `npm run build` clean; no console errors.
8. The custom domain serves the new build over HTTPS.
9. Pull request passed an independent review; README updated.

## Non-goals

New interaction steps beyond camera control, sound, copy changes, a backend, analytics, externally
downloaded assets.

## Constraints

Vite + Three.js stay. Mobile first. No login, no server. Models come from Blender scripts in the repo.
Deploy on Cloudflare Workers static assets with a custom domain.

## Asset contract (shared by both phases)

Units are metres, Y up in glTF, the burner stands at the origin, the gate stands at z = -9.5 and faces
+Z toward the default camera. All files live in `public/models/`, Draco-compressed, textures at most
1024 px, all three files together at most 3 MB.

| File | Named nodes |
|---|---|
| `courtyard.glb` | `Floor`, `Gate`, `Walls`, `Sign`, `GateGlow` (plane behind the arches), `GateLantern_L`, `GateLantern_R`, `StoneLantern_1..6` (each with a child mesh `LampGlass_n`), `Tree_1..n`, `Pedestal` |
| `burner.glb` | `Burner` (bronze, rim at y = 2.0), empty `FireOrigin` at the ash surface |
| `props.glb` | `Coin`, `Ingot`, `Envelope`, each centred at the origin for instancing; `Paper`, a 0.95 x 1.48 plane with 0..1 UVs |

Material names the runtime animates: `LampEmissive` (stone lantern glass), `RedLampEmissive` (gate
lanterns), `GateGlow`, `SignGold`. They ship with emissive colour set and are dimmed and raised by code.
Ambient occlusion is baked (texture or vertex colour); direct lighting stays real time because the scene
has two lighting states.

## Phases

| Phase | Owns | Depends on |
|---|---|---|
| A. Blender asset pipeline | `blender/**`, `public/models/**`, the `build:models` script line in `package.json` | none |
| B. Scene, controls, effects, UI | `src/**`, `index.html`, `public/draco/**`, other `package.json` lines | the asset contract; the real GLBs for final verification |
| C. Deploy and docs (orchestrator) | `wrangler.jsonc`, `README.md` | A and B integrated |
| D. Independent review, fixes, pull request | whole diff | C |

Reference material for look and behaviour: the approved prototype at
`/private/tmp/claude-501/s/259320624821/scratchpad/proto/scene.js` and the UI sketch at
`/private/tmp/claude-501/s/259320624821/scratchpad/canvas/project/Main.dc.html`.
