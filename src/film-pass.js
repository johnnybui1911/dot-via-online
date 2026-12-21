import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

// Final display-space finish: a gentle optical vignette, the way a fast lens darkens the corners
// of a night scene. Runs after the tone-mapping OutputPass. (Film grain was tried and dropped: at
// device pixel size it reads as a screen-door pattern in the dark areas rather than as sensor noise.)
export function createFilmPass() {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      vignette: { value: 0.32 },
    },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float vignette;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        vec2 d = vUv - .5;
        c.rgb *= 1. - vignette * smoothstep(.2, .85, dot(d, d) * 2.2);
        gl_FragColor = c;
      }`,
  });
}
