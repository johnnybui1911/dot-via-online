import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const FILES = ["courtyard", "burner", "props"];

// Loads the three Blender-built GLBs. onProgress receives 0..1 across all files.
export async function loadAssets(onProgress = () => {}) {
  const base = import.meta.env.BASE_URL;
  // DRACOLoader serves its own bundled decoder, which Vite emits next to the app code.
  const draco = new DRACOLoader();
  // The dev server pre-bundles three into node_modules/.vite, which breaks the loader's
  // import.meta.url-relative default, so development points at the package files directly.
  if (import.meta.env.DEV) draco.setDecoderPath(`${base}node_modules/three/examples/jsm/libs/draco/`);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const fractions = FILES.map(() => 0);
  const report = () => onProgress(fractions.reduce((sum, f) => sum + f, 0) / FILES.length);

  try {
    const gltfs = await Promise.all(
      FILES.map((name, i) =>
        loader.loadAsync(`${base}models/${name}.glb`, (event) => {
          if (event.lengthComputable && event.total) fractions[i] = Math.min(0.99, event.loaded / event.total);
          report();
        }).then((gltf) => {
          fractions[i] = 1;
          report();
          gltf.scene.name = name;
          gltf.scene.updateMatrixWorld(true);
          return gltf.scene;
        }),
      ),
    );
    return Object.fromEntries(FILES.map((name, i) => [name, gltfs[i]]));
  } finally {
    draco.dispose();
  }
}

export function requireNode(root, name) {
  const node = root.getObjectByName(name);
  if (!node) throw new Error(`Asset "${root.name}" has no node named "${name}"`);
  return node;
}

// Every material in the tree with the given name (glTF shares one instance per material index).
export function requireMaterials(root, name) {
  const found = new Set();
  root.traverse((obj) => {
    if (obj.isMesh && obj.material.name === name) found.add(obj.material);
  });
  if (!found.size) throw new Error(`Asset "${root.name}" has no material named "${name}"`);
  return [...found];
}

// Bakes a node (single mesh or a group of primitives) into one geometry plus material list,
// expressed in the node's own frame, so it can feed an InstancedMesh or be re-parented.
export function bakeNode(node) {
  node.updateMatrixWorld(true);
  const toNode = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const own = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  node.matrixWorld.decompose(new THREE.Vector3(), quat, scale);
  own.compose(new THREE.Vector3(), quat, scale);

  const geometries = [];
  const materials = [];
  node.traverse((obj) => {
    if (!obj.isMesh) return;
    const local = new THREE.Matrix4().multiplyMatrices(toNode, obj.matrixWorld);
    const geometry = obj.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(own, local));
    geometries.push(geometry);
    materials.push(obj.material);
  });
  if (!geometries.length) throw new Error(`Node "${node.name}" has no mesh`);
  if (geometries.length === 1) return { geometry: geometries[0], material: materials[0] };

  const geometry = mergeGeometries(geometries, true);
  if (!geometry) throw new Error(`Node "${node.name}" has primitives with incompatible attributes`);
  return { geometry, material: materials };
}
