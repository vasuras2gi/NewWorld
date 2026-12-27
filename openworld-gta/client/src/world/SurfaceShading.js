// World-space shading for roads, pavements and cast concrete: real-world albedo, aggregate, stains and wear on top of
// the (tiling) canvas textures, so long streets stop looking like one repeated strip.
import { chainCompile, addWorldPos } from '../engine/GfxShared';
import { GLSL_NZ } from '../engine/NoiseTex.js';

// kind: 'road' | 'pave' | 'concrete'
export function applySurface(mat, kind) {
  chainCompile(mat, 'surf-' + kind, (shader) => {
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
        sfRough = n0.g;
        diffuseColor.rgb = rc;`,
      pave: `
        vec3 rc = diffuseColor.rgb * vec3(1.02, 1.0, 0.955);
        vec4 n0 = nz(gWP.xz * 0.40), n1 = nz(gWP.xz * 4.7);
        rc *= 0.78 + 0.42 * n0.b;
        rc *= 1.0 - 0.30 * smoothstep(0.62, 0.86, n0.r * 0.7 + n1.b * 0.3); // spills, damp
        rc *= mix(1.0, 0.87 + 0.18 * n1.a + 0.08 * n1.g, sfNear);
        sfRough = n0.g;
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
        rc *= mix(1.0, 0.86 + 0.18 * n2.a + 0.10 * n2.g, sfNear);
        sfRough = n0.g;
        diffuseColor.rgb = rc;`,
    }[kind];
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_NZ)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float sfWear = 0.0, sfRough = 0.5;
        float sfDist = distance(gWP, cameraPosition);
        float sfNear = 1.0 - smoothstep(6.0, 26.0, sfDist);
        {${body}
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (sfRough - 0.5) * 0.2, 0.35, 1.0);`
      );
  });
  return mat;
}
