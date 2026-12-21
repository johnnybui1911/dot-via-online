import * as THREE from "three";

// Planar mirror of the scene in the floor plane (y = 0), rendered at a fraction of the screen
// resolution into a mip-mapped HDR target. The floor shader samples it at a mip level chosen by
// its own roughness, so wet tiles show crisp reflections and dry tiles a soft glow.
export function createPlanarReflection(renderer, scene, hidden) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const virtualCamera = new THREE.PerspectiveCamera();
  virtualCamera.matrixAutoUpdate = true;
  const textureMatrix = new THREE.Matrix4();
  const normal = new THREE.Vector3(0, 1, 0);
  const plane = new THREE.Plane();
  const clipPlane = new THREE.Vector4();
  const q = new THREE.Vector4();
  const view = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const targetPoint = new THREE.Vector3();
  const rotation = new THREE.Matrix4();
  const cameraPos = new THREE.Vector3();
  const size = new THREE.Vector2();

  const uniforms = {
    planarMap: { value: target.texture },
    planarMatrix: { value: textureMatrix },
    planarStrength: { value: 0 },
  };
  let scale = 0;

  return {
    uniforms,
    // 0 disables the reflection; otherwise the fraction of the drawing-buffer size to render at.
    setScale(next) {
      scale = next;
      uniforms.planarStrength.value = next > 0 ? 1 : 0;
      if (!next) target.setSize(1, 1);
    },
    get enabled() {
      return scale > 0;
    },
    render(camera) {
      if (!scale) return;
      renderer.getDrawingBufferSize(size);
      const w = Math.max(1, Math.round(size.x * scale));
      const h = Math.max(1, Math.round(size.y * scale));
      if (target.width !== w || target.height !== h) target.setSize(w, h);

      // Mirror the camera position and its look-at point through the floor (after three.js Reflector).
      cameraPos.setFromMatrixPosition(camera.matrixWorld);
      if (cameraPos.y <= 0.01) return;
      view.set(cameraPos.x, -cameraPos.y, cameraPos.z);
      rotation.extractRotation(camera.matrixWorld);
      lookAt.set(0, 0, -1).applyMatrix4(rotation).add(cameraPos);
      targetPoint.set(lookAt.x, -lookAt.y, lookAt.z);
      virtualCamera.position.copy(view);
      virtualCamera.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
      virtualCamera.lookAt(targetPoint);
      virtualCamera.near = camera.near;
      virtualCamera.far = camera.far;
      virtualCamera.updateMatrixWorld();
      virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

      textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      textureMatrix.multiply(virtualCamera.projectionMatrix).multiply(virtualCamera.matrixWorldInverse);

      // Oblique near plane: clip everything below the floor out of the mirrored view.
      plane.setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(0, 0, 0));
      plane.applyMatrix4(virtualCamera.matrixWorldInverse);
      clipPlane.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = virtualCamera.projectionMatrix.elements;
      q.x = (Math.sign(clipPlane.x) + p[8]) / p[0];
      q.y = (Math.sign(clipPlane.y) + p[9]) / p[5];
      q.z = -1;
      q.w = (1 + p[10]) / p[14];
      clipPlane.multiplyScalar(2 / clipPlane.dot(q));
      p[2] = clipPlane.x;
      p[6] = clipPlane.y;
      p[10] = clipPlane.z + 1 - 0.003;
      p[14] = clipPlane.w;
      virtualCamera.projectionMatrixInverse.copy(virtualCamera.projectionMatrix).invert();

      const shadowAuto = renderer.shadowMap.autoUpdate;
      const previous = renderer.getRenderTarget();
      renderer.shadowMap.autoUpdate = false; // the shadow maps from the main view are reused
      hidden.forEach((o) => (o.visible = false));
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, virtualCamera);
      hidden.forEach((o) => (o.visible = true));
      renderer.setRenderTarget(previous);
      renderer.shadowMap.autoUpdate = shadowAuto;
    },
    dispose() {
      target.dispose();
    },
  };
}

// Shader patch for the floor's MeshStandardMaterial: blends the planar reflection by Fresnel and
// glossiness, offset by the tile normal map so the mirror ripples across the joints.
export function patchFloorShader(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform mat4 planarMatrix;\nvarying vec4 vPlanar;")
    .replace(
      "#include <fog_vertex>",
      "#include <fog_vertex>\nvPlanar = planarMatrix * modelMatrix * vec4( transformed, 1.0 );",
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      "#include <common>\nuniform sampler2D planarMap;\nuniform float planarStrength;\nvarying vec4 vPlanar;",
    )
    .replace(
      "#include <opaque_fragment>",
      /* glsl */ `if ( planarStrength > 0. ) {
        vec2 puv = vPlanar.xy / vPlanar.w + ( normal - nonPerturbedNormal ).xy * 0.05;
        float lod = roughnessFactor * 7.0;
        vec3 mirror = textureLod( planarMap, puv, lod ).rgb;
        float NoV = saturate( dot( normal, normalize( vViewPosition ) ) );
        float fresnel = 0.04 + 0.96 * pow( 1.0 - NoV, 5.0 );
        float gloss = ( 1.0 - roughnessFactor ) * ( 1.0 - roughnessFactor );
        outgoingLight += mirror * fresnel * gloss * planarStrength * 1.6;
      }
      #include <opaque_fragment>`,
    );
}
