import * as THREE from 'three';
import { chainCompile } from '../engine/GfxShared';
import { GLSL_NZ } from '../engine/NoiseTex.js';
import { GLASS } from '../engine/ReflectionCube.js';

// Procedural building facades for the instanced city blocks.
// One material, one draw call per chunk, but every building gets its own architecture: windows are laid out in real
// metres, and a per-building style picks between punched-window concrete, glass curtain wall, ribbon windows, brick
// residential and vertical-fin offices. On top of that:
//   * natural masonry pigments per building (sandstone, concrete, brick, cream render...), slab lines, panel joints,
//     rain streaks, air-conditioners under some windows
//   * INTERIOR MAPPING: behind the glass there is a real room (floor, ceiling, walls, furniture) found by intersecting
//     the view ray with a box in the shader, so windows have parallax and depth; at night the lit ones glow
//   * the glass mirrors the current sky, a rough skyline and the sun, stronger at grazing angles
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
    roughness: 0.92,
    metalness: 0.0,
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
        varying vec2 vFacSeed;
        varying vec3 vFacT, vFacNw, vFacWP; // world tangent (along u), normal, position`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 sc = vec3(1.0);
          vec2 seed2 = vec2(0.0);
          mat4 im = mat4(1.0);
          #ifdef USE_INSTANCING
            im = instanceMatrix;
            sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
            seed2 = instanceMatrix[3].xz;
          #endif
          vec3 n = normal;
          bool xf = abs(n.x) > 0.5;
          float u = xf ? (position.z + 0.5) * sc.z : (position.x + 0.5) * sc.x;
          float w = xf ? sc.z : sc.x;
          vFac = vec2(u, position.y * sc.y - aFacade.y);
          vFacN = n;
          vFacInfo = vec3(aFacade.x, w, sc.y - aFacade.y);
          vFacSeed = seed2;
          mat3 m3 = mat3(modelMatrix) * mat3(im);
          vFacT = normalize(m3 * (xf ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
          vFacNw = normalize(m3 * n);
          vFacWP = (modelMatrix * im * vec4(position, 1.0)).xyz;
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
        varying vec3 vFacT, vFacNw, vFacWP;
        float fHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        ${GLSL_NZ}
        float fBox(vec2 p, vec2 lo, vec2 hi, float soft) {
          vec2 a = smoothstep(lo - soft, lo + soft, p) * (1.0 - smoothstep(hi - soft, hi + soft, p));
          return a.x * a.y;
        }
        // ray / box: p = where the ray enters the room (metres), d = direction (x along the wall, y up, z into the room)
        vec3 fRoom(vec2 p, vec2 size, float depth, vec3 d, float id, float shop) {
          d.x += d.x >= 0.0 ? 1e-4 : -1e-4; d.y += d.y >= 0.0 ? 1e-4 : -1e-4;
          float tx = ((d.x > 0.0 ? size.x : 0.0) - p.x) / d.x;
          float ty = ((d.y > 0.0 ? size.y : 0.0) - p.y) / d.y;
          float tz = depth / max(d.z, 0.05);
          float t = min(min(tx, ty), tz);
          vec3 h = vec3(p, 0.0) + d * t;
          vec3 wall = mix(vec3(0.62, 0.56, 0.46), vec3(0.48, 0.54, 0.58), step(0.5, fract(id * 7.3)));
          wall = mix(wall, vec3(0.50, 0.33, 0.24), step(0.82, fract(id * 13.7)));
          vec3 c;
          if (t == tz) {
            c = wall * 0.85;
            vec2 q = h.xy;
            if (shop > 0.5) { // shelves of goods
              float row = floor(q.y / 0.55), col2 = floor(q.x / 0.32);
              vec3 goods = 0.18 + 0.62 * vec3(fHash(vec2(col2, row + id * 91.0)), fHash(vec2(col2 + 9.0, row + id * 57.0)), fHash(vec2(col2 + 5.0, row + id * 33.0)));
              c = mix(vec3(0.16, 0.13, 0.10), goods * 0.8, step(0.10, fract(q.y / 0.55)) * step(0.08, fract(q.x / 0.32)) * step(q.y, 2.3));
            } else {
              float px0 = size.x * (0.15 + 0.45 * fract(id * 3.1));
              c = mix(c, vec3(0.13, 0.11, 0.10), fBox(q, vec2(px0, 0.0), vec2(px0 + 0.95, 2.05), 0.03));                // door / cupboard
              c = mix(c, wall * 0.35 + 0.25 * vec3(fract(id * 5.0), fract(id * 9.0), fract(id * 17.0)), fBox(q, vec2(px0 + 1.2, 1.25), vec2(px0 + 1.95, 1.8), 0.02)); // picture
            }
          } else if (t == ty) {
            c = d.y > 0.0 ? vec3(0.72, 0.71, 0.67) : vec3(0.24, 0.17, 0.12);
            if (d.y > 0.0) c += 1.6 * fBox(h.xz, vec2(size.x * 0.5 - 0.5, depth * 0.35), vec2(size.x * 0.5 + 0.5, depth * 0.35 + 0.3), 0.05); // ceiling lamp
          } else {
            c = wall;
          }
          float low = fBox(vec2(h.z, h.y), vec2(depth * 0.45, 0.0), vec2(depth, 0.8), 0.06); // furniture mass along the far half
          c = mix(c, vec3(0.20, 0.15, 0.11), low * step(0.3, fract(id * 23.0)) * 0.8);
          return c * (1.0 - 0.55 * h.z / depth) * (0.75 + 0.25 * h.y / size.y);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float fGlass = 0.0;      // 1 = glass pane
        float fFrame = 0.0;      // window frame / mullion
        float fRel = 0.0;        // extra relief (metres)
        float fMirror = 0.0;     // how mirror-like this building's glass is
        vec3 fEm = vec3(0.0);    // light coming out of windows / signs at night
        {
          float style = vFacInfo.x;
          float faceW = vFacInfo.y;
          float topY = vFacInfo.z;
          vec2 p = vFac;
          float bseed = fHash(floor(vFacSeed * 3.0));
          float bseed2 = fHash(floor(vFacSeed * 3.0) + 17.0);
          float aa = fwidth(p.x) + fwidth(p.y);          // soften lines with distance (no shimmer)
          float soft = clamp(aa * 0.6, 0.012, 0.35);
          float detail = 1.0 - smoothstep(0.05, 0.16, aa); // centimetre-scale features

          // believable masonry instead of the flat block colour (a hint of the original tint survives)
          vec3 pal = bseed < 0.17 ? vec3(0.47, 0.41, 0.32) : bseed < 0.33 ? vec3(0.34, 0.335, 0.32) : bseed < 0.48 ? vec3(0.56, 0.52, 0.44)
                   : bseed < 0.62 ? vec3(0.40, 0.33, 0.27) : bseed < 0.76 ? vec3(0.27, 0.275, 0.285) : bseed < 0.88 ? vec3(0.50, 0.46, 0.42) : vec3(0.43, 0.44, 0.43);
          bool brick = style >= 0.6 && style < 0.8;
          if (brick) pal = bseed2 < 0.4 ? vec3(0.27, 0.125, 0.085) : bseed2 < 0.7 ? vec3(0.33, 0.20, 0.135) : vec3(0.42, 0.33, 0.24);
          float tl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 wallC = mix(pal, mix(vec3(tl), diffuseColor.rgb, 0.5) * 0.6, 0.18);

          if (abs(vFacN.y) > 0.5) {
            // roof: weathered concrete / felt with stains and ponding marks
            float g = nz(p * 0.6 + vFacSeed).b;
            wallC = mix(vec3(0.17, 0.17, 0.175), vec3(0.29, 0.28, 0.265), g) * mix(0.85, 1.05, bseed);
          } else if (p.y < -0.2) {
            wallC *= 0.55; // foundation below the street
          } else {
            float floorH = style < 0.2 ? 3.3 : style < 0.4 ? 3.6 : style < 0.6 ? 3.4 : style < 0.8 ? 3.0 : 3.8;
            bool ground = p.y < 4.4 && topY > 7.0;
            float fy = ground ? 0.0 : floor((p.y - 4.4) / floorH);
            float ly = ground ? p.y : mod(p.y - 4.4, floorH);
            float bay = ground ? 4.2 : style < 0.2 ? 2.8 : style < 0.4 ? 1.6 : style < 0.6 ? 3.0 : style < 0.8 ? 3.0 : 1.9;
            float ci = floor(p.x / bay);
            vec2 c = vec2(p.x - ci * bay, ly);
            float cell = fHash(vec2(ci, fy * 3.0 + 1.0) + floor(vFacSeed));
            vec2 lo = vec2(0.0), hi = vec2(0.0);           // the opening, in cell coordinates
            float sash = 0.0;                              // bars inside the opening
            float cover = 0.0;                             // blinds / curtains

            // ---- wall finish
            vec4 nA = nz(vec2(p.x * 0.45, p.y * 0.16) + vFacSeed);
            float grime = nA.b;
            wallC *= 0.86 + 0.26 * grime;
            if (brick) {
              float row = floor(p.y / 0.076);
              float bx = p.x / 0.235 + mod(row, 2.0) * 0.5;
              vec2 bf = vec2(fract(bx) * 0.235, fract(p.y / 0.076) * 0.076);
              float dm = min(min(bf.x, 0.235 - bf.x), min(bf.y, 0.076 - bf.y));
              float mort = (1.0 - smoothstep(0.004, 0.009 + aa * 0.5, dm)) * detail;
              wallC *= mix(1.0, 0.78 + 0.44 * fHash(vec2(floor(bx), row)), detail);
              wallC = mix(wallC, vec3(0.40, 0.37, 0.33), mort * 0.75);
              fRel -= mort * 0.006;
            } else {
              float joint = min(abs(mod(p.x + 0.7, bay) - bay * 0.5 + bay * 0.5), abs(ly - 0.02)); // panel joints at the bay and slab lines
              float j = (1.0 - smoothstep(0.012, 0.022 + aa, joint)) * (1.0 - smoothstep(0.12, 0.4, aa));
              wallC *= 1.0 - 0.45 * j;
              fRel -= j * 0.012;
              wallC *= mix(1.0, 0.93 + 0.14 * nz(p * 7.0).r, detail);
            }

            if (ground) {
              lo = vec2(0.40, 0.45); hi = vec2(bay - 0.40, 3.30);
              fGlass = fBox(c, lo, hi, soft);
              sash = 1.0 - fBox(vec2(mod(c.x - 0.40, 1.133), 1.0), vec2(0.035, 0.0), vec2(1.098, 2.0), soft);
              cover = step(0.72, cell) * step(0.0, 1.0);   // some shops are shuttered
              // stone piers and a fascia with a sign over each shop
              wallC *= 0.80;
              float band = smoothstep(3.45, 3.48, ly) * (1.0 - smoothstep(4.12, 4.15, ly));
              vec3 sign = 0.10 + 0.42 * vec3(fHash(vec2(ci, 3.0) + floor(vFacSeed)), fHash(vec2(ci, 5.0) + floor(vFacSeed)), fHash(vec2(ci, 8.0) + floor(vFacSeed)));
              sign = mix(vec3(dot(sign, vec3(0.333))), sign, 0.75);
              float sx = floor((c.x - 0.7) / 0.17);
              float letters = fBox(vec2(c.x, ly), vec2(0.7, 3.62), vec2(0.7 + 0.17 * (5.0 + floor(cell * 11.0)), 3.98), soft)
                            * step(0.22, fract((c.x - 0.7) / 0.17)) * step(0.16, fHash(vec2(sx, ci)))
                            * (1.0 - 0.8 * step(0.55, fHash(vec2(sx, ci + 4.0))) * fBox(vec2(fract((c.x - 0.7) / 0.17), ly), vec2(0.42, 3.72), vec2(0.86, 3.88), 0.01));
              wallC = mix(wallC, mix(sign, vec3(0.85), letters), band);
              fEm += band * (sign * 0.25 + letters * vec3(1.0, 0.92, 0.78) * 0.55) * step(0.30, fract(cell * 5.0));
              float shut = cover * fGlass;
              float rib = 0.5 + 0.5 * sin(ly * 62.0);
              wallC = mix(wallC, vec3(0.30, 0.31, 0.32) * (0.75 + 0.35 * mix(0.5, rib, detail)), shut);
              fGlass *= 1.0 - cover;
            } else if (style < 0.2) {
              lo = vec2(0.60, 0.90); hi = vec2(bay - 0.60, floorH - 0.55);
              fGlass = fBox(c, lo, hi, soft);
              sash = 1.0 - fBox(vec2(mod(c.x - lo.x, 0.8), 1.0), vec2(0.03, 0.0), vec2(0.77, 2.0), soft);
            } else if (style < 0.4) {
              lo = vec2(0.045, 0.62); hi = vec2(bay - 0.045, floorH);
              fGlass = fBox(c, lo, hi, soft);
              fFrame = (1.0 - fGlass) * step(0.62, ly + soft);
              wallC = mix(vec3(0.10, 0.12, 0.14), vec3(0.16, 0.17, 0.17), bseed2);   // opaque spandrel glass
              fMirror = 0.34;
            } else if (style < 0.6) {
              lo = vec2(0.0, 1.0); hi = vec2(bay, floorH - 0.75);
              fGlass = fBox(vec2(1.0, ly), vec2(0.0, 1.0), vec2(2.0, floorH - 0.75), soft);
              sash = 1.0 - fBox(vec2(mod(c.x, 1.5), 1.0), vec2(0.03, 0.0), vec2(1.47, 2.0), soft);
              fMirror = 0.18;
            } else if (brick) {
              lo = vec2(0.92, 0.90); hi = vec2(bay - 0.92, floorH - 0.62);
              fGlass = fBox(c, lo, hi, soft);
              sash = max(1.0 - fBox(vec2(mod(c.x - lo.x, 0.58), 1.0), vec2(0.025, 0.0), vec2(0.555, 2.0), soft), fBox(c, vec2(0.0, 1.66), vec2(9.0, 1.71), soft));
              float lintel = fBox(c, vec2(lo.x - 0.12, hi.y), vec2(hi.x + 0.12, hi.y + 0.17), soft);
              wallC = mix(wallC, vec3(0.46, 0.43, 0.37), lintel * 0.85);
              fRel += lintel * 0.03;
            } else {
              lo = vec2(0.42, 0.25); hi = vec2(bay - 0.42, floorH - 0.25);
              fGlass = fBox(c, lo, hi, soft);
              float fin = 1.0 - fBox(c, vec2(0.18, -1.0), vec2(bay - 0.18, floorH + 1.0), soft);
              wallC *= 1.0 + fin * 0.10;
              fRel += fin * 0.05;
              fMirror = 0.14;
            }

            // keep a solid margin at the corners and a parapet at the top
            float edge = smoothstep(0.35, 0.6, p.x) * (1.0 - smoothstep(faceW - 0.6, faceW - 0.35, p.x));
            float cap = 1.0 - smoothstep(topY - 1.1, topY - 0.9, p.y);
            fGlass *= edge * cap;
            fFrame *= edge * cap;
            wallC *= 1.0 + (1.0 - cap) * 0.05;

            if (!ground && style >= 0.0 && (style < 0.2 || brick)) {
              // sill, a dirt fan below it, and here and there an air-conditioner
              float sill = fBox(c, vec2(lo.x - 0.10, lo.y - 0.11), vec2(hi.x + 0.10, lo.y - 0.01), soft) * edge * cap;
              wallC = mix(wallC, vec3(0.48, 0.46, 0.42), sill * 0.8);
              fRel += sill * 0.04;
              float run = fBox(c, vec2(lo.x - 0.05, 0.0), vec2(hi.x + 0.05, lo.y - 0.11), 0.06) * edge;
              wallC *= 1.0 - run * 0.22 * smoothstep(0.35, 0.8, nz(vec2(p.x * 9.0, fy)).r);
              float acOn = step(0.80, fract(cell * 11.0)) * edge * cap * (1.0 - smoothstep(0.10, 0.25, aa));
              float ax = bay * 0.5 - 0.42;
              float ac = fBox(c, vec2(ax, 0.16), vec2(ax + 0.84, 0.70), soft) * acOn;
              float fan = 1.0 - smoothstep(0.17, 0.19 + aa, length(c - vec2(ax + 0.30, 0.43)));
              vec3 acC = vec3(0.58, 0.57, 0.53) * (1.0 - 0.62 * fan) * (0.82 + 0.18 * step(0.68 - 0.05, c.y));
              wallC = mix(wallC, acC, ac);
              wallC *= 1.0 - 0.45 * fBox(c, vec2(ax + 0.05, 0.02), vec2(ax + 0.84, 0.16), 0.05) * acOn; // its shadow
              fRel += ac * 0.05;
            }

            // blinds / curtains drawn to a random height
            if (!ground) {
              float b = fract(cell * 17.0);
              float drop = b < 0.45 ? 0.0 : (b - 0.45) * 1.7;
              cover = smoothstep(hi.y - (hi.y - lo.y) * drop - soft, hi.y - (hi.y - lo.y) * drop + soft, ly) * step(0.001, drop);
            }

            // ---- the room behind the glass
            vec3 V = normalize(vFacWP - cameraPosition);
            vec3 rd = vec3(dot(V, vFacT), V.y, max(-dot(V, vFacNw), 0.02));
            float span = style < 0.4 && style >= 0.2 && !ground ? 3.0 : ground ? 1.0 : style >= 0.8 ? 2.0 : 1.0; // rooms can be several bays wide
            float ri = floor(p.x / (bay * span));
            float rid = fHash(vec2(ri, fy * 7.0 + 2.0) + floor(vFacSeed));
            vec3 room = vec3(0.10, 0.10, 0.10);
            if (fGlass > 0.01 && aa < 0.30) {
              vec3 deep = fRoom(vec2(p.x - ri * bay * span, ly), vec2(bay * span, ground ? 3.45 : floorH), ground ? 6.0 : 4.4, rd, rid, ground ? 1.0 : 0.0);
              room = mix(deep, room, smoothstep(0.18, 0.30, aa));
            }
            float lit = step(ground ? 0.22 : (brick || style < 0.2) ? 0.58 : 0.50, rid);
            vec3 lampC = (brick || style < 0.2 || ground) ? mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.86, 0.66), fract(rid * 9.0)) : mix(vec3(0.86, 0.93, 1.0), vec3(1.0, 0.90, 0.74), fract(rid * 9.0));
            vec3 drape = mix(vec3(0.60, 0.55, 0.46), vec3(0.42, 0.44, 0.47), step(0.5, fract(cell * 31.0))) * (0.85 + 0.15 * sin(p.x * 34.0) * detail);
            vec3 inside = mix(room, drape, cover * 0.92);
            sash *= fGlass * (1.0 - smoothstep(0.10, 0.35, aa));
            fFrame = max(fFrame, sash);
            float barC = brick || style < 0.2 ? 0.50 : 0.12;
            fGlass *= 1.0 - fFrame;
            fEm += fGlass * lit * lampC * mix(room * 1.35, drape * 0.55, cover) * (0.55 + 0.6 * fract(rid * 5.0));
            // daylight only reaches a little way in
            diffuseColor.rgb = mix(wallC, inside * 0.30, fGlass);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(barC), fFrame);

            // rain streaks from the parapet, splash dirt at the pavement
            float st = nz(vec2(p.x * 1.9, 3.0) + vFacSeed).r * smoothstep(topY - 9.0, topY, p.y) * 0.22 + 0.25 * (1.0 - smoothstep(0.0, 1.0, p.y)) ;
            diffuseColor.rgb *= 1.0 - st * (1.0 - fGlass);
          }
          if (abs(vFacN.y) > 0.5 || p.y < -0.2) diffuseColor.rgb = wallC;
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.30, fGlass);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= fEm;`
      );
  };
  mat.customProgramCacheKey = () => 'facade-v2';
  // window panes sit back from the wall, mullions / frames stand proud: relief from the existing masks
  chainCompile(mat, 'facadeGlass3', (shader) => {
    Object.assign(shader.uniforms, GLASS);
    shader.fragmentShader = 'uniform samplerCube uCityCube;\nuniform float uCityMix;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float kf = (1.0 - smoothstep(35.0, 110.0, length(vViewPosition))) * uGDetail;
          if (kf > 0.01) normal = gBump(-vViewPosition, normal, fFrame * 0.03 - fGlass * 0.05 + fRel, kf);
        }`
      )
      .replace(
        '#include <opaque_fragment>',
        `if (fGlass > 0.01) {
          // the pane as a mirror: sky gradient, a rough skyline, the sun
          vec3 Vw = normalize(vFacWP - cameraPosition);
          vec3 Nw = normalize(vFacNw + vec3(0.0, 0.012 * (fHash(floor(vFac / vec2(1.6, 3.3)) + floor(vFacSeed)) - 0.5), 0.0));
          vec3 Rw = reflect(Vw, Nw);
          float cs = clamp(-dot(Vw, Nw), 0.0, 1.0);
          float fr = 0.05 + fMirror + (0.95 - fMirror) * pow(1.0 - cs, 5.0);
          vec3 skyR = mix(uGSkyHor, uGSkyTop, smoothstep(0.02, 0.65, Rw.y));
          float az = atan(Rw.z, Rw.x) * 7.0;
          float ridge = 0.05 + 0.20 * fHash(vec2(floor(az), 4.0)) + 0.05 * fHash(vec2(floor(az * 3.0), 9.0));
          float blg = 1.0 - smoothstep(ridge - 0.01, ridge + 0.01, Rw.y);
          skyR = mix(skyR, mix(vec3(0.05), vec3(0.24, 0.235, 0.225), uGDay) * (0.7 + 0.6 * fHash(vec2(floor(az), 1.0))), blg);
          skyR = mix(skyR, vec3(0.10, 0.10, 0.105) * (0.2 + 0.8 * uGDay), 1.0 - smoothstep(-0.12, 0.0, Rw.y));
          // Reuse the car's city capture for nearby panes; fade to the distant skyline.
          float city = uCityMix * (1.0 - smoothstep(16.0, 52.0, length(vViewPosition)));
          if (city > 0.01 && uGQ > 1.5) {
            vec3 reflected = min(textureLod(uCityCube, Rw, 1.1 + 0.8 * uGRain).rgb, vec3(3.5));
            skyR = mix(skyR, reflected, city * 0.77 * smoothstep(-0.36, 0.04, Rw.y));
            fr += (1.0 - fr) * city * (0.13 + 0.07 * uGRain);
          }
          float glint = pow(max(dot(Rw, uGSunW), 0.0), 700.0) * uGSunI * 5.0;
          outgoingLight = mix(outgoingLight, skyR * mix(0.55, 0.9, uGDay), clamp(fr, 0.0, 1.0) * fGlass) + uGSunCol * glint * fGlass;
        }
        #include <opaque_fragment>`
      );
  });
  return mat;
}
