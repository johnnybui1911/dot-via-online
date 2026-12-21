
// Frees every GPU resource reachable from a scene: geometries, materials, the textures they hold
// (as material properties or as shader uniforms), instanced buffers and light shadow maps.
export function disposeScene(scene) {
  const textures = new Set();
  const materials = new Set();
  const geometries = new Set();
  const collect = (material) => {
    materials.add(material);
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    for (const uniform of Object.values(material.uniforms ?? {})) if (uniform.value?.isTexture) textures.add(uniform.value);
  };
  scene.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) [].concat(obj.material).forEach(collect);
    if (obj.isInstancedMesh) obj.dispose();
    if (obj.isLight) obj.dispose();
  });
  if (scene.environment?.isTexture) textures.add(scene.environment);
  if (scene.background?.isTexture) textures.add(scene.background);
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}

