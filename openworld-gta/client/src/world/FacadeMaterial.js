import * as THREE from 'three';
import { chainCompile } from '../engine/GfxShared';

// Procedural building facades for the instanced city blocks.
// One material, one draw call per chunk, but every building gets its own architecture:
// windows are laid out in real metres (no stretching on tall / thin towers), and a per-building
// style picks between punched-window concrete, glass curtain wall, ribbon windows, brick
// residential and vertical-fin offices. A ground-floor shopfront band, roof parapet line,
// per-window light-on/off pattern at night and subtle weathering come from the same shader.
//
// Per instance attribute `aFacade` (vec2):
//   x = style seed 0..1 (picked per building)
//   y = metres from the box bottom to the street level (5 for normal slots whose box
//       starts below ground, negative for walk-in buildings whose box starts at the first floor)

export function createFacadeMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: false,
    color: 0xffffff,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0,
    roughness: 0.9,
    metalness: 0.1,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aFacade;
        varying vec2 vFac;       // metres along the face (u) and above street level (v)
        varying vec3 vFacN;      // object-space face normal
        varying vec3 vFacInfo;   // style seed, face width, building height
        varying vec2 vFacSeed;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 sc = vec3(1.0);
          vec2 seed2 = vec2(0.0);
          #ifdef USE_INSTANCING
            sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
            seed2 = instanceMatrix[3].xz;
          #endif
          vec3 n = normal;
          float u = abs(n.x) > 0.5 ? (position.z + 0.5) * sc.z : (position.x + 0.5) * sc.x;
          float w = abs(n.x) > 0.5 ? sc.z : sc.x;
          vFac = vec2(u, position.y * sc.y - aFacade.y);
          vFacN = n;
          vFacInfo = vec3(aFacade.x, w, sc.y - aFacade.y);
          vFacSeed = seed2;
        }`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vFac;
        varying vec3 vFacN;
        varying vec3 vFacInfo;
        varying vec2 vFacSeed;
        float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float fBox(vec2 p, vec2 lo, vec2 hi, float soft) {
          vec2 a = smoothstep(lo - soft, lo + soft, p) * (1.0 - smoothstep(hi - soft, hi + soft, p));
          return a.x * a.y;
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float fGlass = 0.0;   // 1 = glass pane
        float fLit = 0.0;     // window light at night
        float fFrame = 0.0;
        vec3 fGlassCol = vec3(0.16, 0.22, 0.30);
        {
          float style = vFacInfo.x;
          float faceW = vFacInfo.y;
          float topY = vFacInfo.z;
          vec2 p = vFac;
          float bseed = fHash(vFacSeed * 0.137);
          float aa = fwidth(p.x) + fwidth(p.y);          // soften lines with distance (no shimmer)
          float soft = clamp(aa * 0.6, 0.015, 0.35);

          if (abs(vFacN.y) > 0.5) {
            // roof: plain concrete with gravel-like breakup
            // roof: neutral weathered concrete (not the facade tint: dark towers had near-black roofs)
            float g = fHash(floor(p * 2.3) + vFacSeed);
            diffuseColor.rgb = vec3(0.27, 0.28, 0.30) * (0.92 + g * 0.12); // faces the sun fully: keep the albedo low
          } else if (p.y < -0.2) {
            // foundation below the street
            diffuseColor.rgb *= 0.55;
          } else {
            float floorH = style < 0.2 ? 3.3 : style < 0.4 ? 3.6 : style < 0.6 ? 3.4 : style < 0.8 ? 3.0 : 3.8;
            bool ground = p.y < 4.4 && topY > 7.0;
            float fy = ground ? 0.0 : floor((p.y - 4.4) / floorH);
            float ly = ground ? p.y : mod(p.y - 4.4, floorH);

            if (ground) {
              // shopfront: big dark glass bays between stone piers, a sign band above
              float bay = 4.2;
              float lx = mod(p.x, bay);
              float pane = fBox(vec2(lx, ly), vec2(0.45, 0.35), vec2(bay - 0.45, 3.35), soft);
              fGlass = pane;
              fGlassCol = vec3(0.07, 0.09, 0.11);
              fLit = pane * step(0.35, fHash(vec2(floor(p.x / bay), 7.0) + vFacSeed)) * 1.2;
              float band = smoothstep(3.55, 3.6, ly) * (1.0 - smoothstep(4.25, 4.3, ly));
              diffuseColor.rgb *= 1.0 - band * 0.55;
            } else if (style < 0.2) {
              // punched windows in concrete
              float bay = 2.8;
              vec2 c = vec2(mod(p.x, bay), ly);
              fGlass = fBox(c, vec2(0.55, 0.85), vec2(bay - 0.55, floorH - 0.55), soft);
              float sill = fBox(c, vec2(0.45, 0.7), vec2(bay - 0.45, 0.85), soft);
              diffuseColor.rgb *= 1.0 + sill * 0.18;
            } else if (style < 0.4) {
              // glass curtain wall: full-height glazing, thin mullions, spandrel bands
              float bay = 1.6;
              float mull = 1.0 - fBox(vec2(mod(p.x, bay), ly), vec2(0.06, 0.0), vec2(bay - 0.06, floorH), soft);
              float spandrel = 1.0 - smoothstep(0.55, 0.6, ly);
              fGlass = (1.0 - mull) * (1.0 - spandrel);
              fFrame = mull;
              fGlassCol = mix(vec3(0.20, 0.32, 0.42), vec3(0.18, 0.30, 0.30), bseed);
            } else if (style < 0.6) {
              // ribbon windows: one continuous glass band per floor
              fGlass = fBox(vec2(1.0, ly), vec2(0.0, 1.0), vec2(2.0, floorH - 0.75), soft);
              float post = 1.0 - fBox(vec2(mod(p.x, 3.0), 1.0), vec2(0.05, 0.0), vec2(2.95, 2.0), soft);
              fGlass *= 1.0 - post * 0.9;
              fFrame = post * fGlass;
              fGlassCol = vec3(0.14, 0.20, 0.26);
            } else if (style < 0.8) {
              // brick residential: small windows, brick courses
              float bay = 3.0;
              vec2 c = vec2(mod(p.x, bay), ly);
              fGlass = fBox(c, vec2(0.95, 0.9), vec2(bay - 0.95, floorH - 0.7), soft);
              float course = step(0.82, fract(p.y * 3.3)) * 0.06 + step(0.9, fract(p.x * 1.6 + floor(p.y * 3.3) * 0.5)) * 0.04;
              diffuseColor.rgb *= 1.0 - course;
              float lintel = fBox(c, vec2(0.85, floorH - 0.7), vec2(bay - 0.85, floorH - 0.55), soft);
              diffuseColor.rgb *= 1.0 + lintel * 0.15;
            } else {
              // vertical fins: tall narrow glazing between deep concrete fins
              float bay = 1.9;
              vec2 c = vec2(mod(p.x, bay), ly);
              fGlass = fBox(c, vec2(0.42, 0.25), vec2(bay - 0.42, floorH - 0.25), soft);
              float fin = 1.0 - fBox(c, vec2(0.18, -1.0), vec2(bay - 0.18, floorH + 1.0), soft);
              diffuseColor.rgb *= 1.0 + fin * 0.12;
              fGlassCol = vec3(0.12, 0.17, 0.22);
            }

            // keep a solid margin at the corners and a parapet line at the top
            float edge = smoothstep(0.35, 0.6, p.x) * (1.0 - smoothstep(faceW - 0.6, faceW - 0.35, p.x));
            float cap = 1.0 - smoothstep(topY - 1.1, topY - 0.9, p.y);
            fGlass *= edge * cap;
            diffuseColor.rgb *= 1.0 + (1.0 - cap) * 0.06; // slightly lighter parapet band

            if (!ground) {
              // individual windows on / off at night, a few with curtains (warmer, dimmer)
              float cell = fHash(vec2(floor(p.x / 2.2), fy) + vFacSeed * 0.31);
              fLit = fGlass * step(0.64, cell) * (0.35 + 0.65 * fract(cell * 7.0));
            }
            // vertical rain streaks / dirt toward the bottom
            float dirt = fHash(vec2(floor(p.x * 1.7), 3.0) + vFacSeed) * 0.07 * (1.0 - clamp(p.y / max(topY, 1.0), 0.0, 1.0));
            diffuseColor.rgb *= 1.0 - dirt;
          }
          // sky-ish reflection gradient on glass (brighter toward the top of each pane), slight per-building tint
          vec3 glass = fGlassCol * (0.85 + 0.3 * bseed);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, fGlass);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.22, 0.25), fFrame * 0.8);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.22, fGlass);`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.3, fGlass);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= fLit * vec3(1.0, 0.8, 0.52) * 0.5;`
      );
  };
  mat.customProgramCacheKey = () => 'facade-v1';
  // window panes sit back from the wall, mullions / frames stand proud: relief from the existing masks
  chainCompile(mat, 'facadeNormals1', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        float kf = (1.0 - smoothstep(35.0, 110.0, length(vViewPosition))) * uGDetail;
        if (kf > 0.01) normal = gBump(-vViewPosition, normal, fFrame * 0.03 - fGlass * 0.05, kf);
      }`
    );
  });
  return mat;
}
