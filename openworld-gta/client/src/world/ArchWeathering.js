// Procedural surface detail for every merged "architecture" part (houses, slums, castles, towns, trim).
// The parts only carry a flat vertex colour, so this injects world-space masonry into the material instead of shipping
// textures. The finish is chosen from the paint colour: reddish parts are brick (real 23 x 7.5 cm bricks), greys are
// cast concrete or block work, everything else is painted plaster that has cracked and peeled off the bricks behind it.
// Paint colours are pulled back to sun-faded pigments. All of it fades out with distance (no moire).
import * as THREE from 'three';
import { chainCompile } from '../engine/GfxShared';
import { GLSL_NZ } from '../engine/NoiseTex.js';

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
        float aHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        ${GLSL_NZ}
        // x = mortar mask, y = per-brick tone
        vec2 aBrick(vec2 q, vec2 size, float joint, float aa) {
          float row = floor(q.y / size.y);
          float cx = q.x / size.x + mod(row, 2.0) * 0.5;
          vec2 f = vec2(fract(cx), fract(q.y / size.y)) * size;
          float dm = min(min(f.x, size.x - f.x), min(f.y, size.y - f.y));
          float vis = 1.0 - smoothstep(size.y * 0.25, size.y * 0.9, aa);
          return vec2((1.0 - smoothstep(joint * 0.5, joint + aa * 0.6, dm)) * vis, mix(1.0, 0.76 + 0.48 * aHash(vec2(floor(cx), row)), vis));
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float aH = 0.0;   // surface relief in metres for the normal below
        float aHk = 0.0;  // how much of it to apply (distance fade)
        {
          vec3 wn = normalize(cross(dFdx(vWP), dFdy(vWP)));
          vec3 aw = abs(wn);
          float camD = distance(vWP, cameraPosition);
          float k = 1.0 - smoothstep(60.0, 150.0, camD);
          bool top = aw.y > 0.6;
          vec2 q = top ? vWP.xz : (aw.x > aw.z ? vec2(vWP.z, vWP.y) : vec2(vWP.x, vWP.y));
          float aa = fwidth(q.x) + fwidth(q.y);

          // pigments: saturated paint has faded, pure white is never 100 % white
          float code = floor(diffuseColor.r * 0.5 + 0.01); // 0 wall, 1 fitting, 2 sheet metal (GeometryMerger.wallCode)
          diffuseColor.r = max(diffuseColor.r - code * 2.0, 0.0);
          vec3 base = diffuseColor.rgb;
          float L = dot(base, vec3(0.2126, 0.7152, 0.0722));
          float mx = max(base.r, max(base.g, base.b)), mn = min(base.r, min(base.g, base.b));
          float sat = (mx - mn) / max(mx, 1e-3);
          base = mix(vec3(L), base, mix(1.0, 0.56, smoothstep(0.25, 0.95, sat)));
          base *= mix(1.0, 0.74, smoothstep(0.45, 0.95, L));
          base *= mix(vec3(1.0), vec3(1.0, 0.965, 0.90), (1.0 - smoothstep(0.08, 0.3, sat)) * smoothstep(0.15, 0.5, L)); // no cold paper white
          base = max(base, vec3(0.020, 0.019, 0.018));
          float id = aHash(floor(diffuseColor.rg * 61.0) + floor(diffuseColor.b * 61.0) * 7.0);

          if (k > 0.002) {
            vec4 n0 = nz(q * 0.45);                                               // patches, bleaching, dirt (b = fbm)
            vec4 n1 = nz(q * 7.0);                                                // fine grain
            float big = clamp((n0.b - 0.5) * 1.5 + 0.5, 0.0, 1.0);
            float tone = 0.84 + 0.30 * big;
            vec3 c = base;
            float h = 0.0;
            if (top) {
              tone *= 0.90 + 0.18 * n1.r;
              c = mix(c, vec3(dot(c, vec3(0.333))) * vec3(1.02, 1.0, 0.95), 0.25);
              if (code < 0.5 && wn.y > 0.6 && uGDetail > 0.01) {
                // Dust and water collect in low patches of exposed roof slabs.
                float basin = smoothstep(0.44, 0.72, n0.g * 0.74 + n1.b * 0.26);
                float dust = smoothstep(0.38, 0.72, big) * (1.0 - basin);
                c *= mix(vec3(1.0), vec3(1.16, 1.08, 0.95), uGDetail * dust);
                tone *= 1.0 - basin * (0.24 + 0.28 * uGRain) * uGDetail;
                h = 0.003 * n1.r - basin * 0.012;
              }
            } else {
              bool reddish = code < 0.5 && L > 0.05 && base.r > base.g * 1.45 && base.r > base.b * 1.5 && L < 0.30;
              bool grey = sat < 0.22;
              vec2 br = aBrick(q, vec2(0.235, 0.075), 0.009, aa);
              vec3 bc = vec3(0.30, 0.145, 0.095) * br.y * (0.85 + 0.3 * big);
              bc = mix(bc, vec3(0.36, 0.34, 0.31), br.x * 0.8);
              if (reddish) {
                c = mix(bc, base * br.y, 0.35);
                c = mix(c, vec3(0.36, 0.34, 0.31), br.x * 0.7);
                h = -br.x * 0.007;
              } else if (code > 0.5) {
                c = base * (0.96 + 0.08 * n1.r);
              } else if (grey && id > 0.5 && L > 0.05) {
                vec2 bl = aBrick(q, vec2(0.40, 0.20), 0.011, aa);                  // concrete block
                c = base * mix(1.0, bl.y, 0.45) * (1.0 - 0.34 * bl.x);
                h = -bl.x * 0.007;
              } else if (L > 0.05) {
                // plaster: hairline cracks, and where it fell off the brick shows
                vec4 n2 = nz(q * 0.75 + id * 40.0);
                float pn = n2.r * 0.58 + n1.b * 0.42;
                float th = grey ? 0.74 : 0.665;
                float e = 0.012 + aa * 0.25;
                float peel = smoothstep(th - e, th + e, pn);
                float rim = smoothstep(th - 0.05, th - 0.005, pn) * (1.0 - peel);
                c = base * (0.96 + 0.08 * n1.r);
                c = mix(c, base * 0.72 + 0.08, rim * 0.7);                          // bare render around the hole
                c = mix(c, bc, peel);
                float cr = abs(nz(q * vec2(1.9, 1.3) + id * 9.0).b - 0.5);
                float crack = (1.0 - smoothstep(0.001, 0.004 + aa * 0.10, cr)) * (1.0 - smoothstep(0.03, 0.12, aa)) * smoothstep(0.62, 0.72, n0.r);
                c *= 1.0 - 0.5 * crack;
                h = -peel * (0.014 + br.x * 0.006) - crack * 0.004 + 0.0016 * n1.r;
              }
              // rain streaks, soot under ledges
              vec4 n3 = nz(vec2(q.x * 3.2, q.y * 0.16));
              float streak = n3.r * 0.55 + n3.b * 0.45;
              tone *= 1.0 - 0.26 * smoothstep(0.52, 0.80, streak);
              // Rangpur (IndianCity.js): decades of monsoon, black runs from every ledge, mould and damp rising from the street
              float old = code < 0.5 ? step(abs(vWP.x + 792.0), 360.0) * step(abs(vWP.z - 612.0), 180.0) : 0.0;
              if (old > 0.5) {
                vec4 n4 = nz(vec2(q.x * 1.25 + id * 13.0, q.y * 0.075 + id * 5.0));
                float run = smoothstep(0.44, 0.74, n4.r * 0.55 + n4.b * 0.45), blot = smoothstep(0.46, 0.70, n0.b * 0.7 + n1.b * 0.3);
                c = mix(c, vec3(dot(c, vec3(0.34))) * vec3(0.98, 0.93, 0.84), 0.24);
                c = mix(c, c * vec3(0.40, 0.37, 0.33), run * 0.62);
                c = mix(c, c * vec3(0.58, 0.54, 0.45), blot * 0.55);
                float damp = 1.0 - smoothstep(0.35, 2.3, vWP.y - 0.55 + (n0.r - 0.5) * 2.4);
                c = mix(c, c * vec3(0.40, 0.39, 0.31), damp * 0.8);
              }
            }
            aH = h;
            aHk = k;
            c = mix(c, c * vec3(0.98, 0.94, 0.86), smoothstep(0.5, 0.9, big) * 0.5); // dust
            base = mix(base, c * tone, k);
          }
          diffuseColor.rgb = base;
        }`
      );
  };
  mat.customProgramCacheKey = () => 'archWeather7';
  // real relief from the same masks: mortar reads as grooves under the sun (normal mapping from a height function)
  chainCompile(mat, 'archNormals2', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
        if (aHk > 0.01 && uGDetail > 0.01) normal = gBump(-vViewPosition, normal, aH, aHk * uGDetail);`
    );
  });
  return mat;
}
