# Phase A report: Blender asset pipeline

Status: done. `bash blender/build.sh` rebuilds all three GLBs from a clean state in about 100 s
(exit 0). Rebuilds are byte-identical: md5 matched across two full builds.

## Files

- `blender/build.sh`: finds Blender (`$BLENDER`, then `blender` on PATH, then the /Applications
  path), runs the build, prints sizes, and exits non-zero on any failure. A bad `$BLENDER` was
  tested and returns exit 1.
- `blender/build_models.py`: the entry point (`--only NAME`, `--out DIR`). After export it re-reads
  each GLB and checks it against the contract; any violation makes Blender exit 1.
- `blender/dvmodels/`: `meshkit.py` (builder, lathe, sweep, grid, boxes), `texgen.py` (numpy
  textures), `materials.py`, `bake.py`, `gltf_io.py` (export plus checker; also runs as plain
  `python3 blender/dvmodels/gltf_io.py public/models/*.glb`), `courtyard.py`, `burner.py`, `props.py`.
- `blender/render_previews.py`: Eevee look-dev renders of the shipped GLBs.
- `blender/README.md`: usage and runtime notes.
- `public/models/courtyard.glb`, `burner.glb`, `props.glb`.

## Output

| File | Size | Triangles | Images |
|---|---|---|---|
| courtyard.glb | 1194 KiB | 98,338 (each node counted, including the 6 lantern instances) | 23 |
| burner.glb | 236 KiB | 10,664 | 5 |
| props.glb | 27 KiB | 1,246 (Coin 576, Ingot 656, Envelope 12, Paper 2) | 4 |
| **Total** | **1.42 MiB** (limit 3 MB) | **110,248** (limit about 250k) | |

All three files use `KHR_draco_mesh_compression` and `EXT_texture_webp` (WebP quality 80).
Textures are 1024 px at most.

## Contract names (verified in the GLB JSON)

- **courtyard.glb nodes:**
  - `Floor` is 80 x 80 m at y = 0.
  - `Gate` is at (0, 0, -9.5) and stands 10.5 m tall.
  - `Walls`.
  - `Sign` is at (0, 4.6, -8.78).
  - `GateGlow` is a 13 x 4 m plane at z = -10.9, with y from 0 to 4.
  - `GateLantern_L` and `GateLantern_R` are at (±1.9, 3.35, -8.55).
  - `StoneLantern_1..6` are at x = ±4.2 and z = -5, -1, 3. Odd numbers are on the left. Each has a child `LampGlass_n`.
  - `Tree_1..7`.
  - `Pedestal` is at the origin with its top at y = 0.50.
- **courtyard.glb materials:** `LampEmissive`, `RedLampEmissive`, `GateGlow`, `SignGold`, plus `FloorBrick`, `GatePlaster`,
  `GateStone`, `GateRoof`, `GateWood`, `WallPlaster`, `WallStone`, `WallRoof`, `LanternStone`, `PedestalStone`,
  `SignBoard`, `LanternTrim`, `Bark`, `Leaves`.
- **burner.glb:** `Burner` (materials `Bronze` and `Ash`) spans y = 0.50 to 2.29; the handles rise above the rim. The rim is at
  y = 2.000, checked in Blender. `FireOrigin` is an empty at (0, 1.92, 0), the centre of the ash surface.
- **props.glb:** each prop is centred at the origin.
  - `Coin` has radius 0.13 m, a square hole and raised rims.
  - `Ingot` is 0.36 m long.
  - `Envelope` is 0.42 x 0.21 x 0.006 m, with a gold border and emblem in its texture and metallic map.
  - `Paper` is 0.95 x 1.48 m with 0..1 UVs.
  - Materials: `CoinGold`, `IngotGold`, `EnvelopeRed`, `Paper`.

## How AO was baked

- **Texture AO** covers the gate, walls, floor, stone lantern, pedestal, burner, coin and ingot.
  - Each object gets a second, non-overlapping UV layer (`UV1`, smart project). The floor instead maps the courtyard
    interior (x -22..22, z -12.5..16.5) linearly.
  - Cycles bakes the AO at 24–64 samples with the other objects in place as occluders. A masked blur then cleans up
    the noise.
  - The result goes into the glTF occlusion slot with `texCoord: 1`. The floor AO fades to white at its border and is
    clamped, so the area outside the courtyard is unoccluded.
- **Vertex-colour AO** covers the trees: a point-domain `COLOR_0` with a floor of 0.3, which the material multiplies
  into the base colour.
- **Burner patina:**
  1. Bake AO.
  2. Bake object-space noise and pointiness to the same UV.
  3. In numpy, derive tarnish, verdigris in the occluded crevices and polished edges. These become the albedo and the
     metallic/roughness maps.

  The exporter packed the burner AO into the R channel of its MR texture (ORM), which is valid.

## Deviations and decisions

- The inner pillars rise to 6.45 m and the outer ones to 5.0 m (the prototype has 5.9 and 4.5). At the prototype
  heights the caps and lotus-bud finials were buried inside the roofs.
- The upper step platform now runs through the arches to the back face, and the stone sills sit on top of it. The
  prototype hid them inside the step.
- `GateGlow` is opaque, with black base colour and emissive strength 1. The runtime must make it transparent or
  additive, as the prototype did with opacity 0. The other emissive materials also ship at strength 1 for the
  runtime to scale.
- `Sign`, `GateGlow` and the gate lanterns are top-level nodes, not children of `Gate`, so their positions are world
  positions.
- Prop orientation in three.js axes:
  - `Coin` lies flat with its axis on +Y.
  - `Ingot` opens toward +Y with its length on X.
  - `Envelope` and `Paper` stand in the XY plane facing +Z, like the prototype planes.
- The floor MR texture is 512 px. At 1024 px the exporter packs it with the clamped floor AO into one texture that
  shares a sampler, which breaks roughness tiling. This is documented in the code.

## Previews (Eevee, neutral light, re-imported from the shipped GLBs, AO multiplied in for look-dev)

/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/courtyard-front.png
/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/courtyard-gate.png
/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/courtyard-high.png
/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/courtyard-lantern.png
/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/courtyard-from-gate.png
/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/burner.png
/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/burner-top.png
/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/props.png
/private/tmp/claude-501/s/259320624821/scratchpad/blender-previews/props-closeup.png

The reviews of these renders led to these fixes:

- Plaster streaks looked like planks and the brick spalls looked like red splotches; both were toned down.
- The floor was too saturated.
- Ash UVs were pinched at the centre.
- The burner legs were too thin.
- A floor-reflection band came from the sampler-sharing issue above.

## For Phase B

- Coins have 576 triangles each. With about 600 instances that is roughly 350k triangles while the shower runs, so
  the adaptive-quality code should scale the instance count down on weak devices.
- The `build:models` npm script should call `bash blender/build.sh`.
- `public/draco/` (Phase B) must contain the Draco decoder, because every mesh is Draco-compressed.
