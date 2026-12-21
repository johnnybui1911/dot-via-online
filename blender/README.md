# Blender model pipeline

Scripts that build the three runtime models in `public/models/` from code. Nothing is downloaded:
geometry, textures and ambient occlusion are all generated, with fixed seeds, so a rebuild with
the same Blender version produces byte-identical files.

```sh
bash blender/build.sh                  # all three GLBs (about 2 minutes)
bash blender/build.sh --only burner    # one file
BLENDER=/path/to/blender bash blender/build.sh
```

`build.sh` uses `$BLENDER`, then `blender` on `PATH`, then
`/Applications/Blender.app/Contents/MacOS/Blender`. It was written against Blender 5.3. After
export, every file is re-read and checked against the asset contract (node and material names,
gate and lantern positions, pedestal height, burner rim, prop sizes, Draco, textures at most
1024 px, 3 MB total); any violation makes the build fail.

| File | Contents |
|---|---|
| `build_models.py` | Entry point and contract checks |
| `dvmodels/courtyard.py` | Gate, sign, gate lanterns, glow plane, walls, floor, stone lanterns, pedestal, trees |
| `dvmodels/burner.py` | Bronze burner and `FireOrigin` |
| `dvmodels/props.py` | Coin, ingot, envelope, paper |
| `dvmodels/meshkit.py` | Mesh builder, lathe, sweep, grid and box generators |
| `dvmodels/texgen.py` | Numpy texture recipes (tiles, plaster, roof tiles, stone, wood, bark, leaves, ash, envelope) |
| `dvmodels/materials.py` | Principled BSDF materials wired for the glTF exporter, occlusion hookup |
| `dvmodels/bake.py` | Cycles AO bakes to a UV1 texture or to vertex colours |
| `dvmodels/gltf_io.py` | Export settings and the GLB checker (`python3 blender/dvmodels/gltf_io.py public/models/*.glb`) |
| `render_previews.py` | Eevee look-dev renders of the shipped GLBs |

Look-dev previews:

```sh
blender -b --factory-startup -P blender/render_previews.py -- --out /tmp/previews
```

## Notes for the runtime

- Ambient occlusion is in the glTF occlusion slot on `TEXCOORD_1` (three.js `aoMap`, channel 1)
  for the gate, walls, floor, stone lanterns, pedestal, burner, coin and ingot. Trees carry it in
  vertex colours (`COLOR_0`), which GLTFLoader multiplies into the base colour.
- Emissive materials ship at emissive strength 1: `LampEmissive`, `RedLampEmissive`, `GateGlow`
  (opaque, black base colour) and `SignGold`. The runtime dims and raises them.
- Instancing orientation (three.js axes): `Coin` lies flat with its axis on +Y, `Ingot` opens
  toward +Y with its length on X, `Envelope` and `Paper` stand in the XY plane facing +Z.
- `LampGlass_n` is a child of `StoneLantern_n`; the six lanterns share one mesh.
