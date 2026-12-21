import * as THREE from "three";

// Night air for every fog-enabled material: the usual distance fog, a ground-hugging height fog
// with drifting mist patches, and light scattered by the fog around the fire and the lamps.
// The built-in fog chunks are replaced once; each material receives the shared uniforms through
// onBeforeCompile (see `hook`). A material that is never hooked sees zero uniforms and falls back
// to plain distance fog.

export const FOG_LIGHTS = 4;

// In-scattering of a point light through homogeneous fog along a view ray, integrated
// analytically: the integral of 1 / (h^2 + (t - b)^2) dt over the ray from 0 to len.
export const scatterGLSL = /* glsl */ `
uniform vec4 fogLightPos[${FOG_LIGHTS}];
uniform vec3 fogLightColor[${FOG_LIGHTS}];
vec3 fogScatter(vec3 origin, vec3 dir, float len) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < ${FOG_LIGHTS}; i++) {
    vec3 s = fogLightPos[i].xyz - origin;
    float b = dot(s, dir);
    float r2 = fogLightPos[i].w * fogLightPos[i].w;
    float h = sqrt(max(dot(s, s) - b * b, 0.) + r2);
    sum += fogLightColor[i] * (atan((len - b) / h) + atan(b / h)) / h;
  }
  return sum;
}`;

const parsVertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogView;
#endif`;

const vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogView = mvPosition.xyz;
#endif`;

const parsFragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogView;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  uniform vec3 fogHeight; // x: density at the ground, y: falloff height in metres, z: mist contrast
  uniform vec3 fogMistColor; // the colour of moonlit mist, lighter than the distance haze
  uniform vec2 fogDrift;
  uniform float fogScatterGain;
  ${scatterGLSL}
  float fogHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float fogNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(fogHash(i), fogHash(i + vec2(1, 0)), f.x), mix(fogHash(i + vec2(0, 1)), fogHash(i + vec2(1, 1)), f.x), f.y);
  }
#endif`;

const fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  // World-space ray from the camera to this fragment (the view matrix is a pure rotation here).
  vec3 fogRay = transpose( mat3( viewMatrix ) ) * vFogView;
  float fogLen = length( fogRay );
  vec3 fogDir = fogRay / max( fogLen, 1e-4 );
  // A mirrored reflection camera sits below the floor; its fog follows the real path above it.
  vec3 fogEye = vec3( cameraPosition.x, abs( cameraPosition.y ), cameraPosition.z );
  float fogEnd = cameraPosition.y + fogRay.y;
  if ( fogHeight.x > 0. ) {
    float k = 1. / fogHeight.y;
    float dy = fogEnd - fogEye.y;
    float e0 = exp( - k * max( fogEye.y, 0. ) );
    float e1 = exp( - k * max( fogEnd, 0. ) );
    float column = abs( dy ) > 1e-3 ? ( e0 - e1 ) / ( k * dy ) : e0;
    vec2 mp = ( cameraPosition.xz + fogRay.xz ) * 0.16 + fogDrift;
    float mist = fogNoise( mp ) * 0.6 + fogNoise( mp * 2.7 - fogDrift * 1.7 ) * 0.4;
    float patchy = mix( 1., 0.3 + 1.4 * mist, fogHeight.z );
    float heightFog = 1. - exp( - fogHeight.x * max( column, 0. ) * fogLen * patchy );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogMistColor, heightFog );
  }
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  gl_FragColor.rgb += fogScatter( cameraPosition, fogDir, fogLen ) * fogScatterGain;
#endif`;

THREE.ShaderChunk.fog_pars_vertex = parsVertex;
THREE.ShaderChunk.fog_vertex = vertex;
THREE.ShaderChunk.fog_pars_fragment = parsFragment;
THREE.ShaderChunk.fog_fragment = fragment;

export function createFogUniforms() {
  return {
    fogHeight: { value: new THREE.Vector3(0.12, 1.4, 0.8) },
    fogMistColor: { value: new THREE.Color("#2b3558") },
    fogDrift: { value: new THREE.Vector2() },
    fogScatterGain: { value: 1 },
    fogLightPos: { value: Array.from({ length: FOG_LIGHTS }, () => new THREE.Vector4(0, -100, 0, 1)) },
    fogLightColor: { value: Array.from({ length: FOG_LIGHTS }, () => new THREE.Color(0, 0, 0)) },
  };
}

// Gives every fog-enabled material under `root` the shared fog uniforms.
export function hookFog(root, uniforms) {
  root.traverse((obj) => {
    if (!obj.material) return;
    for (const m of [].concat(obj.material)) hookMaterial(m, uniforms);
  });
}

// `extra(shader, renderer)` patches the shader further; `variant` names that patch so materials with
// different patches never share a compiled program.
export function hookMaterial(material, uniforms, extra, variant = "") {
  if (!material.fog && !extra) return;
  if (material.userData.fogHooked && !extra) return;
  material.userData.fogHooked = true;
  material.onBeforeCompile = (shader, renderer) => {
    Object.assign(shader.uniforms, uniforms);
    extra?.(shader, renderer);
  };
  // Hooked materials share one program per variant; the key keeps them apart from plain ones.
  material.customProgramCacheKey = () => (extra ? `dv-fog-${variant}` : "dv-fog");
  material.needsUpdate = true;
}
