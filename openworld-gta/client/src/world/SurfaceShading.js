// World-space shading for roads, pavements and cast concrete: real-world albedo, aggregate, stains and wear on top of
// the (tiling) canvas textures, so long streets stop looking like one repeated strip.
import { chainCompile, addWorldPos } from '../engine/GfxShared';
import { GLSL_NZ } from '../engine/NoiseTex.js';

// kind: 'road' | 'pave' | 'concrete'
export function applySurface(mat, kind, crossings = false) {
  chainCompile(mat, 'surf-' + kind + (crossings ? '-avenue' : ''), (shader) => {
    addWorldPos(shader);
    const body = {
      road: `
        // the canvas asphalt is much darker than the real thing (~0.10-0.14 in sunlight); painted lines stay as they are
        float sl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float paint = smoothstep(0.10, 0.30, sl);
        vec3 tar = vec3(0.045 + sl * 2.3) * vec3(1.03, 1.0, 0.96);
        vec4 n0 = nz(gWP.xz * 0.16), n1 = nz(gWP.xz * 4.3);
        float worn = n1.r * 0.6 + n1.b * 0.4;
        vec3 ln = mix(vec3(sl), diffuseColor.rgb, 0.8) * 0.78;
        sfWear = paint * smoothstep(0.58, 0.72, worn);                 // paint chips off in places
        vec3 rc = mix(tar, ln, paint * (1.0 - 0.75 * sfWear));
        rc *= 0.80 + 0.40 * n0.b;                     // old / new surface, slow colour drift
        rc *= 1.0 - 0.22 * smoothstep(0.55, 0.85, n0.r);
        rc *= mix(1.0, 0.74 + 0.36 * n1.a + 0.16 * n1.g, sfNear); // aggregate: filtered white noise, no squares up close
        // Worn aggregate and tar vary together. Rain pools in the smoother patches.
        sfWet = uRoadWet * smoothstep(0.13, 0.62, n0.g * 0.77 + n1.b * 0.23);
        rc *= mix(vec3(1.0), vec3(0.52, 0.56, 0.61), sfWet * (1.0 - paint * 0.6));
        sfRough = n0.r;
        ${crossings ? `
        // The central avenues meet on a 120 m grid. Keep paint on the approaches,
        // beyond the junction slab, and filter the stripes out at the horizon.
        vec2 roadPos = gWP.xz;
        vec2 junction = clamp(floor(roadPos / 120.0 + 0.5), vec2(-2.0,-1.0), vec2(2.0)) * 120.0;
        vec2 offsetJ = abs(roadPos - junction);
        float across = min(offsetJ.x, offsetJ.y), along = max(offsetJ.x, offsetJ.y);
        // Wheel paths polish the tar and leave a dusty strip near the kerb.
        float lane = abs(fract(across / 3.4) - 0.5) * 3.4;
        float track = 1.0 - smoothstep(0.05, 0.43, abs(lane - 0.82 + 0.12 * (n0.g - 0.5)));
        track *= smoothstep(9.0, 14.0, along) * (1.0 - paint) * (1.0 - smoothstep(18.0, 58.0, sfDist));
        rc *= 1.0 - track * (0.09 + 0.15 * n0.b);
        sfRough -= track * 0.48;
        rc *= mix(vec3(1.0), vec3(1.22, 1.13, 1.04), smoothstep(5.84, 6.84, across) * n0.r * sfNear);
        vec2 fw = clamp(fwidth(vec2(across, along)), vec2(0.012), vec2(0.48));
        float stripe = 1.0 - smoothstep(0.22 - fw.x, 0.22 + fw.x, abs(fract(across) - 0.5));
        float band = 1.0 - smoothstep(1.25 - fw.y, 1.25 + fw.y, abs(along - 9.75));
        float stopLine = 1.0 - smoothstep(0.13 - fw.y, 0.13 + fw.y, abs(along - 11.85));
        float cover = max(band * stripe, stopLine) * (1.0 - smoothstep(6.3, 6.6, across));
        cover *= 1.0 - smoothstep(54.0, 98.0, sfDist);
        rc = mix(rc, vec3(0.68, 0.66, 0.58), cover * (0.92 - 0.45 * smoothstep(0.52, 0.75, worn)));
        ` : ''}
        diffuseColor.rgb = rc;`,
      pave: `
        vec3 rc = diffuseColor.rgb * vec3(1.02, 1.0, 0.955);
        vec4 n0 = nz(gWP.xz * 0.40), n1 = nz(gWP.xz * 4.7);
        rc *= 0.78 + 0.42 * n0.b;
        rc *= 1.0 - 0.30 * smoothstep(0.62, 0.86, n0.r * 0.7 + n1.b * 0.3); // spills, damp
        rc *= mix(1.0, 0.87 + 0.18 * n1.a + 0.08 * n1.g, sfNear);
        sfWet = uRoadWet * smoothstep(0.24, 0.78, n0.g);
        rc *= 1.0 - 0.35 * sfWet;
        sfRough = n0.r;
        diffuseColor.rgb = rc;`,
      concrete: `
        vec3 rc = diffuseColor.rgb;
        float sl = dot(rc, vec3(0.2126, 0.7152, 0.0722));
        rc = mix(rc, vec3(sl) * vec3(1.05, 1.0, 0.92), 0.6);
        vec3 fn = abs(normalize(cross(dFdx(gWP), dFdy(gWP))));
        vec2 q = fn.y > 0.6 ? gWP.xz : vec2(gWP.x + gWP.z, gWP.y);
        vec4 n0 = nz(q * vec2(0.6, 0.8));
        rc *= 0.78 + 0.42 * n0.b;
        if (fn.y <= 0.6) rc *= 1.0 - 0.34 * smoothstep(0.52, 0.86, nz(vec2(q.x * 2.2, q.y * 0.2)).r); // water stains
        vec4 n2 = nz(q * 4.4);
        // Formwork seams on bridge spans and pier faces, filtered at oblique angles.
        vec2 panel = q / vec2(2.4, 1.2);
        vec2 edge = abs(fract(panel + 0.5) - 0.5);
        vec2 aa = max(fwidth(panel), vec2(0.001));
        vec2 seam = 1.0 - smoothstep(vec2(0.0), aa + vec2(0.006, 0.012), edge);
        rc *= 1.0 - 0.32 * max(seam.x, seam.y) * (1.0 - smoothstep(0.015, 0.09, max(aa.x, aa.y))) * uGDetail;
        rc *= mix(1.0, 0.86 + 0.18 * n2.a + 0.10 * n2.g, sfNear);
        sfRough = n0.g;
        diffuseColor.rgb = rc;`,
    }[kind];
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uCarOrigin;
        uniform vec4 uCarFootprint;
        uniform float uRoadWet;
        ${GLSL_NZ}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float sfWear = 0.0, sfRough = 0.5, sfWet = 0.0;
        float sfDist = distance(gWP, cameraPosition);
        float sfNear = 1.0 - smoothstep(6.0, 26.0, sfDist);
        {${body}
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(mix(roughnessFactor + (sfRough - 0.5) * 0.22, 0.2, sfWet), 0.2, 1.0);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        kind === 'concrete' ? '#include <normal_fragment_maps>' :
        `#include <normal_fragment_maps>
        if (uGQ > 1.5 && uGDetail > 0.01 && sfNear > 0.01) {
          vec2 grain = nzGrad(gWP.xz * 4.3).xy;
          vec3 nw = inverseTransformDirection(normal, viewMatrix);
          nw = gTiltUp(nw, grain, sfNear * uGDetail * (0.064 - 0.052 * sfWet));
          normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
        }`
      );
    if (kind !== 'concrete') {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 deltaCar = gWP - uCarOrigin;
        if (uCarFootprint.z > 0.0 && dot(deltaCar, deltaCar) < 25.0) {
          vec2 axis = uCarFootprint.xy;
          vec2 localCar = abs(vec2(dot(deltaCar.xz, vec2(axis.x, -axis.y)), dot(deltaCar.xz, axis.yx)));
          vec2 edgeCar = localCar - uCarFootprint.zw;
          float occ = 1.0 - smoothstep(-0.33, 0.51, max(edgeCar.x, edgeCar.y));
          float heightFade = 1.0 - smoothstep(0.15, 1.04, abs(deltaCar.y));
          outgoingLight *= 1.0 - 0.69 * occ * heightFade;
        }
        #include <opaque_fragment>
        // The HDR target stores wetness above 1.0, separate from baked AO in [0,1].
        if (uGQ > 1.5) gl_FragColor.a += sfWet * ${kind === 'road' ? '1.0' : '0.36'};
      `);
    }
  });
  return mat;
}
