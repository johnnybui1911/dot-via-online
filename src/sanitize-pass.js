import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

// Some mobile GPUs produce NaN or infinite pixels from perfectly ordinary shader maths (a pow of a
// slightly negative base, a normalize of a zero vector). One such pixel is harmless on its own, but
// the bloom blur spreads it over the whole frame, which then shows as a black screen. This pass runs
// right after the scene render and replaces those pixels before any blur reads them.
const SanitizeShader = {
  name: "SanitizeShader",
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // NaN fails every comparison, so it falls through to zero; infinity is capped.
      vec3 rgb = vec3(c.r >= 0.0 ? c.r : 0.0, c.g >= 0.0 ? c.g : 0.0, c.b >= 0.0 ? c.b : 0.0);
      gl_FragColor = vec4(min(rgb, vec3(64.0)), c.a >= 0.0 ? min(c.a, 1.0) : 1.0);
    }`,
};

export function createSanitizePass() {
  return new ShaderPass(SanitizeShader);
}
