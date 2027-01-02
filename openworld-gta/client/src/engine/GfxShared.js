// =====================================================================================
//  GfxShared — one place for the lighting / quality state every enhanced shader reads, plus the
//  GLSL building blocks (procedural noise with analytic derivatives, bump from a height function).
//
//  Design rules (this game recompiles every material if a shader key changes at runtime, which froze
//  it for seconds):
//   * every effect is UNIFORM-driven: quality / A-B flags change a number, never the program;
//   * all materials share the same uniform objects, so one update per frame feeds them all;
//   * effects fade with distance and branch on a coherent uniform, so far / low-quality pixels
//     skip the work instead of paying for it.
// =====================================================================================
import * as THREE from "three";

export const GFX = {
  // A/B switches (window.__GFX__.flags.x = false in the console). Read by the update below.
  flags: { normals: true, sss: true, caustics: true, reflection: true, volFog: true, rays: true, noise: true },
  quality: 2,
  reflectionBudget: true,
  get localReflections() {
    return this.quality >= 2 && this.flags.reflection && this.reflectionBudget;
  },
  detail: 1, // LoadGovernor: how far small things (props, plants) stay visible
  // the overall "look" (daytime light balance + grade). Tunable live: __GFX__.look.sat = 1.3
  // Tuned against the old defaults (sun 1, hemi 1, env 1, exposure 1.14, sat 1.18, contrast 0.22, bloom 0.52):
  // less flat ambient + stronger sun = real shadows and depth; richer grade; haze / fog only at distance.
  look: {
    sun: 2.08, // direct sun multiplier (day)
    hemi: 0.51, // sky/ground ambient multiplier (day)
    env: 0.44, // image-based ambient multiplier (day)
    exposure: 1.0,
    sat: 1.01,
    contrast: 0.24,
    bloom: 0.10,
    haze: 0.62, // aerial perspective multiplier
    fog: 0.36, // volumetric fog density multiplier
    fogStart: 45, // metres of clear air before the volumetric fog starts
    hazeGrey: 0.6, // 0..1 how far distance haze is pulled from sky blue toward grey
    sharp: 0.38,
    ao: 1.32,
    local: 0.16, // local exposure: shadows open up and bright skies calm down without losing contrast
    neon: 0.3, // how much colour very bright lights keep by day (night uses more)
    grade: 1.0, // 0..1 strength of the colour grading (ColorGrade.js)
    gamma: 1.0, // mid-tone density (>1 = richer, deeper mids)
    glare: 0.17, // veiling glare around the sun
    shafts: 0.4, // bloom-buffer sun shafts (the depth-based god rays are separate)
  },
  u: {
    uCarOrigin: { value: new THREE.Vector3() },
    uCarFootprint: { value: new THREE.Vector4(1, 0, 0, 0) },
    uRoadWet: { value: 0 },
    uGTime: { value: 0 },
    uGQ: { value: 2 }, // 0 lite / 1 medium / 2 high: gates the per-pixel detail in material shaders
    uGDetail: { value: 1 }, // 0..1 procedural noise / normals strength (flags + quality)
    uGSss: { value: 1 },
    uGCaustic: { value: 1 },
    uGSunW: { value: new THREE.Vector3(0.3, 0.9, 0.2) }, // world-space direction TO the sun
    uGSunV: { value: new THREE.Vector3(0, 1, 0) }, // same, in view space
    uGSunCol: { value: new THREE.Color(1, 1, 1) },
    uGSunI: { value: 1 }, // 0..1 how much direct sun there is (night / overcast -> 0)
    uGDay: { value: 1 }, // 0 night .. 1 day
    uGSkyHor: { value: new THREE.Color(0.6, 0.75, 0.9) },
    uGSkyTop: { value: new THREE.Color(0.25, 0.5, 0.85) },
    uGWind: { value: 0.3 },
    uGRain: { value: 0 },
  },

  setQuality(q) {
    this.quality = q;
    this.u.uGQ.value = q;
  },

  // called once per frame by the engine after the day/night + weather update
  update({ time, camera, sunDir, sunColor, sunStrength, nightFactor, skyColor, zenithColor, wind = 0.3, rain = 0 }) {
    const u = this.u;
    u.uGTime.value = time;
    if (sunDir) {
      u.uGSunW.value.copy(sunDir).normalize();
      if (camera) u.uGSunV.value.copy(u.uGSunW.value).transformDirection(camera.matrixWorldInverse);
    }
    if (sunColor) u.uGSunCol.value.copy(sunColor);
    u.uGSunI.value = Math.max(0, Math.min(1, sunStrength ?? 1));
    u.uGDay.value = 1 - (nightFactor ?? 0);
    if (skyColor) u.uGSkyHor.value.copy(skyColor);
    if (zenithColor) u.uGSkyTop.value.copy(zenithColor);
    else if (skyColor) u.uGSkyTop.value.setRGB(skyColor.r * 0.55, skyColor.g * 0.72, Math.min(1, skyColor.b * 0.95 + 0.04));
    u.uGWind.value = wind;
    u.uGRain.value = rain;
    const f = this.flags;
    const q = this.quality;
    u.uGDetail.value = f.noise || f.normals ? (q >= 2 ? 1 : q === 1 ? 0.6 : 0) : 0;
    u.uGSss.value = f.sss ? (q >= 1 ? 1 : 0) : 0;
    u.uGCaustic.value = f.caustics ? (q >= 1 ? 1 : 0) : 0;
  },
};

// ------------------------------------------------------------------ GLSL
export const GLSL_UNIFORMS = `
uniform float uGTime, uGQ, uGDetail, uGSss, uGCaustic, uGSunI, uGDay, uGWind, uGRain;
uniform vec3 uGSunW, uGSunV, uGSunCol, uGSkyHor, uGSkyTop;
`;

// value noise + analytic derivatives (Quilez); fbm; hash without sin() so it is stable on every GPU
export const GLSL_NOISE = `
float gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float gNoise(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// returns (value, d/dx, d/dy)
vec3 gNoiseD(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = gHash(i), b = gHash(i + vec2(1.0, 0.0)), c = gHash(i + vec2(0.0, 1.0)), d = gHash(i + vec2(1.0, 1.0));
  float k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * (vec2(k1, k2) + k4 * u.yx));
}
float gFbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * gNoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
`;

// Bump mapping from a height value h (METRES) using screen-space derivatives of the world position
// (Mikkelsen, "Bump Mapping Unparametrized Surfaces on the GPU"): slopes are physically scaled, so the
// same height function gives the same relief at any distance. pos / N in the same space (view space here).
export const GLSL_BUMP = `
vec3 gBump(vec3 pos, vec3 N, float h, float amount) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * N - grad * amount);
}
// tilt a world-space normal by a 2D height gradient on the xz plane (ground-like surfaces)
vec3 gTiltUp(vec3 Nw, vec2 grad, float amount) {
  return normalize(Nw + vec3(-grad.x, 0.0, -grad.y) * amount);
}
`;

/**
 * Chain an extra onBeforeCompile onto a material WITHOUT disturbing the existing one (several materials
 * already patch their shaders). `patch(shader)` may use the GLSL above and every uG* uniform: they are
 * declared once in the fragment shader and bound to the shared uniform objects.
 */
export function chainCompile(mat, key, patch) {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    Object.assign(shader.uniforms, GFX.u);
    if (!shader.fragmentShader.includes("gHash(")) {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <common>",
        `#include <common>\n${GLSL_UNIFORMS}\n${GLSL_NOISE}\n${GLSL_BUMP}`
      );
    }
    patch(shader);
  };
  mat.customProgramCacheKey = function () {
    return (prevKey ? prevKey.call(this) : "") + "|" + key;
  };
  mat.needsUpdate = true;
  return mat;
}

/** Glowing parts in the colour of a lamp or a lit room are dark glass by day; coloured signs keep shining. */
export function lampsOffByDay(mat) {
  return chainCompile(mat, "lampsOff", (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      float lampK = step(0.7, diffuseColor.r) * step(0.5, diffuseColor.g) * step(0.1, diffuseColor.b) * step(diffuseColor.b, diffuseColor.g);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.05, 0.055) + uGSkyHor * 0.05, lampK * smoothstep(0.35, 0.8, uGDay));`);
  });
}

// the vertex stage of a "world position" varying, for materials that do not have one yet
export function addWorldPos(shader) {
  if (shader.vertexShader.includes("varying vec3 gWP;")) return;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 gWP;")
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      {
        vec4 gp4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          gp4 = instanceMatrix * gp4;
        #endif
        gWP = (modelMatrix * gp4).xyz;
      }`
    );
  shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 gWP;");
}
