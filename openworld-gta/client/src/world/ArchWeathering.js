// Procedural surface detail for every merged "architecture" part (houses, slums, castles, towns, trim).
// The parts only carry a flat vertex colour, so this injects a world-space masonry / plaster / grime pattern
// into the material instead of shipping textures: block courses with mortar, per-block tone, large-scale
// mottling, vertical rain streaks and fine roof speckle. Everything fades out with distance (no moire).
import * as THREE from 'three';
import { chainCompile } from '../engine/GfxShared';

export function applyArchWeathering(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 wp4 = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp4 = instanceMatrix * wp4;
          #endif
          vWP = (modelMatrix * wp4).xyz;
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWP;
        float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float aNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(aHash(i), aHash(i + vec2(1.0, 0.0)), f.x), mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float aH = 0.0;   // surface relief in metres (mortar grooves, rain streaks) for the normal below
        float aHk = 0.0;  // how much of it to apply (distance fade)
        {
          vec3 wn = normalize(cross(dFdx(vWP), dFdy(vWP)));
          vec3 aw = abs(wn);
          float camD = distance(vWP, cameraPosition);
          float near = 1.0 - smoothstep(40.0, 110.0, camD);
          bool top = aw.y > 0.6;
          vec2 q = top ? vWP.xz : (aw.x > aw.z ? vec2(vWP.z, vWP.y) : vec2(vWP.x, vWP.y));

          // large soft mottling (plaster patches, sun bleaching, dirt)
          float mott = aNoise(q * 0.32) * 0.6 + aNoise(q * 1.3 + 7.0) * 0.4;
          float tone = 0.86 + 0.28 * mott;
          float mortar = 0.0;

          if (!top) {
            // running-bond block courses
            float bw = 1.25, bh = 0.52;
            float row = floor(q.y / bh);
            float cx = q.x / bw + mod(row, 2.0) * 0.5;
            vec2 cell = vec2(floor(cx), row);
            vec2 f = vec2(fract(cx), fract(q.y / bh));
            float dm = min(min(f.x, 1.0 - f.x) * bw, min(f.y, 1.0 - f.y) * bh);
            float aa = fwidth(q.x) + fwidth(q.y);
            mortar = 1.0 - smoothstep(0.012, 0.030 + aa, dm);
            tone *= 0.93 + 0.14 * aHash(cell);
            // rain streaks running down the wall + darker footing
            float streak = aNoise(vec2(q.x * 2.6, q.y * 0.18));
            tone *= 1.0 - 0.16 * smoothstep(0.55, 0.95, streak);
          } else {
            tone *= 0.94 + 0.12 * aNoise(q * 6.0);
          }
          float k = near * 0.95;
          aH = -mortar * 0.020 + (top ? 0.0 : (tone - 1.0) * 0.008);
          aHk = k;
          diffuseColor.rgb *= mix(1.0, tone * (1.0 - 0.20 * mortar), k);
          // slightly warm the lit mortar / dust so surfaces stop reading as flat paint
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.03, 1.0, 0.95), k * 0.5);
        }`
      );
  };
  mat.customProgramCacheKey = () => 'archWeather2';
  // real relief from the same masks: mortar reads as grooves under the sun (normal mapping from a height function)
  chainCompile(mat, 'archNormals1', (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.96, clamp(-aH * 40.0, 0.0, 1.0) * aHk);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (aHk > 0.01 && uGDetail > 0.01) normal = gBump(-vViewPosition, normal, aH, aHk * uGDetail);`
      );
  });
  return mat;
}
