import * as THREE from 'three';
import { GLSL_GRADE } from './ColorGrade';
import { GFX } from './GfxShared';

// =====================================================================================
//  PostFX
//
//    scene (HDR, internal resolution)                      renderScale x canvas size
//      -> eye adaptation        64x64 -> 1x1
//      -> bloom                 1/4 .. 1/32 pyramid (soft, wide, cheap)
//      -> AO + god rays         1/2 resolution, upsampled with depth-aware weights
//      -> grade                 internal resolution: haze, fog, AO, bloom, exposure, filmic curve
//      -> output                canvas resolution: anti-aliasing + upscale + contrast-adaptive sharpening
//
//  Only the scene and the grade run per internal pixel, so `renderScale` (driven by the measured GPU time, see
//  GameEngine) moves the real cost while edges and textures stay sharp on screen. There is no MSAA: it cost ~5 ms
//  on an integrated GPU and did nothing for texture / specular aliasing; the output pass handles all edges.
// =====================================================================================

const VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Test the solar disc at the quad's vertices instead of at every screen pixel.
const GRADE_VERT = `
  varying vec2 vUv;
  varying float sunVisible;
  uniform sampler2D tDepth;
  uniform vec2 uSunScreen;
  uniform float uAspect, uSunAmt;
  void main() {
    vUv = uv;
    sunVisible = 1.0;
    if (uSunAmt > 0.01 && all(lessThan(abs(uSunScreen - 0.5), vec2(0.5)))) {
      vec2 a = vec2(0.004 / uAspect, 0.004), b = vec2(a.x, -a.y);
      sunVisible = 0.25 * (step(0.99999, texture2D(tDepth, uSunScreen + a).r)
                         + step(0.99999, texture2D(tDepth, uSunScreen - a).r)
                         + step(0.99999, texture2D(tDepth, uSunScreen + b).r)
                         + step(0.99999, texture2D(tDepth, uSunScreen - b).r));
    }
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const px = (n) => Math.max(1, Math.floor(n));

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.renderScale = 1;
    this.lite = false; // true: no AO / rays (LITE + MED presets)

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this._cw = px(size.x);
    this._ch = px(size.y);

    const hdr = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.sceneRT = new THREE.WebGLRenderTarget(4, 4, { ...hdr, depthBuffer: true });
    this.sceneRT.depthTexture = new THREE.DepthTexture(4, 4);
    this.sceneRT.depthTexture.type = THREE.UnsignedIntType;
    this.fxRT = new THREE.WebGLRenderTarget(4, 4, hdr); // r AO, g rays, b sun shafts, a linear depth
    this.fxRT2 = new THREE.WebGLRenderTarget(4, 4, hdr);
    this.ldrRT = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }); // rgb display colour, a luma
    this.down = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, hdr)); // 1/4 1/8 1/16 1/32
    this.up = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(4, 4, hdr)); // 1/4 1/8 1/16

    // eye adaptation: log luminance at 64x64 (mipmapped to 1x1 on the GPU), smoothed over time in a 1x1 ping-pong pair
    this.lumRT = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false });
    this.lumRT.texture.generateMipmaps = true;
    this.adaptRT = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }));
    this.adaptIdx = 0;
    this._lastT = performance.now();

    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._passes = [];

    // log luminance (centre-weighted; the sky is down-weighted so a bright sky does not plunge the street into darkness)
    this.lumPass = this._pass({ tDiffuse: { value: this.sceneRT.texture }, tDepth: { value: this.sceneRT.depthTexture } }, `
      uniform sampler2D tDiffuse, tDepth;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        float sky = step(0.99999, texture2D(tDepth, vUv).r);
        float w = mix(1.0, 0.35, sky) * (1.0 - 0.6 * smoothstep(0.25, 0.75, length(vUv - 0.5)));
        gl_FragColor = vec4(log(l + 1e-3) * w, w, 0.0, 1.0);
      }
    `);
    this.adaptPass = this._pass({ tLum: { value: this.lumRT.texture }, tPrev: { value: null }, uK: { value: 0.05 } }, `
      uniform sampler2D tLum, tPrev;
      uniform float uK;
      varying vec2 vUv;
      void main() {
        vec2 s = textureLod(tLum, vec2(0.5), 7.0).rg;
        float cur = s.x / max(s.y, 1e-3);
        float prev = texture2D(tPrev, vec2(0.5)).r;
        if (prev == 0.0) prev = cur;
        gl_FragColor = vec4(mix(prev, cur, uK), 0.0, 0.0, 1.0);
      }
    `);

    // ---- bloom pyramid. The first step weighs its samples by 1/(1+luma) so a single white-hot pixel does not flicker.
    this.brightPass = this._pass({ tSrc: { value: this.sceneRT.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0.85 } }, `
      uniform sampler2D tSrc;
      uniform vec2 uTexel;
      uniform float uThreshold;
      varying vec2 vUv;
      vec4 tap(vec2 o) {
        vec3 c = min(texture2D(tSrc, vUv + o * uTexel).rgb, vec3(24.0));
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c *= smoothstep(uThreshold * 0.7, uThreshold * 1.8, l);
        float w = 1.0 / (1.0 + l);
        return vec4(c * w, w);
      }
      void main() {
        vec4 s = tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
        gl_FragColor = vec4(s.rgb / s.w, 1.0);
      }
    `);
    this.downPass = this._pass({ tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, `
      uniform sampler2D tSrc;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
        s += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
        s += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
        s += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
        s += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
        gl_FragColor = vec4(s / 8.0, 1.0);
      }
    `);
    this.upPass = this._pass({ tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() }, uSpread: { value: 1.0 } }, `
      uniform sampler2D tSrc, tAdd;
      uniform vec2 uTexel;
      uniform float uSpread;
      varying vec2 vUv;
      void main() {
        vec3 s = vec3(0.0);
        s += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb;
        s += texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;
        s += (texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb
            + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb) * 2.0;
        gl_FragColor = vec4(texture2D(tAdd, vUv).rgb + s / 12.0 * uSpread, 1.0);
      }
    `);

    // ---- half resolution: ambient obscurance (McGuire's SAO estimator) + crepuscular rays + bloom shafts
    this.fxPass = this._pass({
      tDepth: { value: this.sceneRT.depthTexture },
      tBloom: { value: this.up[0].texture },
      uNear: { value: 0.35 }, uFar: { value: 420 },
      uTan: { value: new THREE.Vector2(1, 1) }, // tan(half fov) x, y
      uTexel: { value: new THREE.Vector2() }, // of the depth buffer
      uAspect: { value: 1 },
      uAO: { value: 1 }, uRays: { value: 0 }, uShafts: { value: 0 }, uSunAmt: { value: 0 },
      uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    }, `
      uniform sampler2D tDepth, tBloom;
      uniform float uNear, uFar, uAspect, uAO, uRays, uShafts, uSunAmt;
      uniform vec2 uTan, uTexel, uSunScreen;
      varying vec2 vUv;
      float linZ(float d) { return uNear * uFar / (uFar - d * (uFar - uNear)); }
      // 4x4 ordered pattern: the blur pass averages exactly one full tile, so no dither survives
      float ign(vec2 p) {
        vec2 q = floor(mod(p, 4.0));
        vec2 a = mod(q, 2.0), b = floor(q * 0.5);
        float lo = mod(a.x * 2.0 + a.y * 3.0, 4.0), hi = mod(b.x * 2.0 + b.y * 3.0, 4.0);
        return (lo * 4.0 + hi + 0.5) / 16.0;
      }
      vec3 vpos(vec2 uv) { float z = linZ(texture2D(tDepth, uv).r); return vec3((uv * 2.0 - 1.0) * uTan * z, z); }
      void main() {
        float d = texture2D(tDepth, vUv).r;
        float z = linZ(d);
        float ao = 1.0;
        float n0 = ign(gl_FragCoord.xy);
        if (uAO > 0.01 && d < 0.99999 && z < 70.0) {
          // Half-res fragment centres lie between depth texels. Reconstruct at the
          // actual sample centre so flat paving doesn't self-occlude at grazing angles.
          vec2 uv = (floor(vUv / uTexel) + 0.5) * uTexel;
          vec3 C = vpos(uv);
          // surface normal from the nearer neighbour on each axis (no halos along silhouettes)
          vec3 l = C - vpos(uv - vec2(uTexel.x, 0.0)), r = vpos(uv + vec2(uTexel.x, 0.0)) - C;
          vec3 b = C - vpos(uv - vec2(0.0, uTexel.y)), t = vpos(uv + vec2(0.0, uTexel.y)) - C;
          vec3 ddx = abs(l.z) < abs(r.z) ? l : r;
          vec3 ddy = abs(b.z) < abs(t.z) ? b : t;
          vec3 N = normalize(cross(ddy, ddx));      // faces the camera (view space here has +z away from it)
          if (N.z > 0.0) N = -N;
          const float R = 1.35;                       // metres
          float rs = clamp(R / (z * uTan.y) * 0.5, 0.004, 0.16);
          float sum = 0.0;
          for (int i = 0; i < 7; i++) {
            float a = (float(i) + 0.5) / 7.0;
            float ang = (n0 + float(i) * 0.7182818) * 6.2831853 ;
            vec2 o = vec2(cos(ang) / uAspect, sin(ang)) * a * (0.60 + 0.40 * a) * rs;
            vec3 v = vpos(uv + floor(o / uTexel + 0.5) * uTexel) - C;
            float vv = dot(v, v), vn = dot(v, N) - (0.012 + z * 0.0016);
            float f = max(R * R - vv, 0.0);
            sum += f * f * f * max(vn / (0.012 + vv), 0.0);
          }
          // a soft curve with a floor: corners get darker, they never turn black (daylight finds its way everywhere)
          ao = 0.24 + 0.76 * exp(-sum * 1.8 / (R * R * R * R * R * R) * 5.0 / 7.0 * R * uAO);
          ao = mix(ao, 1.0, smoothstep(40.0, 70.0, z));
        }
        float rays = 0.0, sh = 0.0;
        if (uSunAmt > 0.01) {
          vec2 toSun = uSunScreen - vUv;
          vec2 stp = toSun * (0.88 / 10.0);
          vec2 p = vUv + stp * n0;
          float w = 1.0;
          for (int i = 0; i < 10; i++) {
            p += stp;
            float inside = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);
            rays += step(0.99999, texture2D(tDepth, p).r) * w * inside;
            if (uShafts > 0.01) sh += dot(texture2D(tBloom, p).rgb, vec3(0.3333)) * w * inside;
            w *= 0.92;
          }
          rays *= 0.1 * uRays * (1.0 - smoothstep(0.0, 1.6, length(toSun * vec2(uAspect, 1.0))) * 0.55);
          sh *= 0.1 * uShafts;
        }
        gl_FragColor = vec4(ao, rays, sh, z);
      }
    `);

    this.fxBlur = this._pass({ tFx: { value: this.fxRT.texture }, uTexel: { value: new THREE.Vector2() } }, `
      uniform sampler2D tFx;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        float z = texture2D(tFx, vUv).a;
        vec4 a = texture2D(tFx, vUv + uTexel * vec2(-1.5, -1.5)), b = texture2D(tFx, vUv + uTexel * vec2(0.5, -1.5));
        vec4 c = texture2D(tFx, vUv + uTexel * vec2(-1.5, 0.5)), d = texture2D(tFx, vUv + uTexel * vec2(0.5, 0.5));
        vec4 w = 1.0 / (0.02 + abs(vec4(a.a, b.a, c.a, d.a) - z) / z);
        w /= dot(w, vec4(1.0));
        gl_FragColor = vec4(a.rgb * w.x + b.rgb * w.y + c.rgb * w.z + d.rgb * w.w, z);
      }
    `);

    // ---- grade
    this.finalPass = this._pass({
      tScene: { value: this.sceneRT.texture },
      tDepth: { value: this.sceneRT.depthTexture },
      tFx: { value: this.fxRT2.texture },
      tBloom: { value: this.up[0].texture },
      tAdapt: { value: null },
      tLum: { value: this.lumRT.texture },
      uLocal: { value: 0.2 }, // local exposure: how far bright and dark parts of the picture are brought together
      uNeon: { value: 0.3 }, // how much of its colour a very bright light keeps
      uFxTexel: { value: new THREE.Vector2() },
      uFx: { value: 1 },
      uBloomStrength: { value: 0.2 },
      uExposure: { value: 1.0 },
      uChroma: { value: 0.0 },
      uNight: { value: 0.0 },
      uSpeed: { value: 0.0 },
      uTime: { value: 0.0 },
      uNear: { value: 0.08 },
      uFar: { value: 420.0 },
      uAspect: { value: 1 },
      uTan: { value: new THREE.Vector2(1, 1) },
      uCamRot: { value: new THREE.Matrix3() },
      uCamY: { value: 0 },
      uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
      uSunAmt: { value: 0.0 },
      uSunTint: { value: new THREE.Color(1.0, 0.86, 0.6) },
      uHazeColor: { value: new THREE.Color(0.6, 0.75, 0.9) },
      uHaze: { value: 0.0022 },
      uGlare: { value: 0.0 },
      uSunW: { value: new THREE.Vector3(0, 1, 0) },
      uSunStr: { value: 0.0 },
      uVol: { value: 0.0 },
      uVolDens: { value: 0.0032 },
      uVolH: { value: 0.042 },
      uSat: { value: 1.0 },
      uContrast: { value: 0.2 },
      uWarm: { value: 0.0 },
      uGamma: { value: 1.0 },
      uLift: { value: new THREE.Vector3() },
      uMid: { value: new THREE.Vector3(1, 1, 1) },
      uGain: { value: new THREE.Vector3(1, 1, 1) },
      uSel: { value: new THREE.Vector3(0, 0, 1) },
      uFogStart: { value: 0.0 },
      uAdaptKey: { value: 0.15 },
      uAdaptAmt: { value: 0.55 },
      uAdaptMin: { value: 0.72 },
      uAdaptMax: { value: 2.0 },
      uWetRoads: { value: false },
    }, `
      uniform sampler2D tScene, tDepth, tFx, tBloom, tAdapt, tLum;
      uniform float uLocal, uNeon;
      uniform bool uWetRoads;
      varying float sunVisible;
      uniform vec2 uFxTexel, uTan, uSunScreen;
      uniform mat3 uCamRot;
      uniform vec3 uSunTint, uHazeColor, uSunW;
      uniform float uFx, uBloomStrength, uExposure, uChroma, uNight, uSpeed, uTime, uNear, uFar, uAspect, uCamY;
      uniform float uSunAmt, uHaze, uGlare, uSunStr, uVol, uVolDens, uVolH, uSat, uContrast, uWarm, uGamma, uFogStart;
      uniform float uAdaptKey, uAdaptAmt, uAdaptMin, uAdaptMax;
      varying vec2 vUv;

      ${GLSL_GRADE}
      float luma0(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      float linZ(float d) { return uNear * uFar / (uFar - d * (uFar - uNear)); }

      // Follow a reflected ray on wet paving. The scene and depth already exist,
      // so no reflection camera or extra render targets are needed. Reject hits
      // behind silhouettes and fade to the material's own specular at the edges.
      vec3 wetReflection(vec3 base, vec3 rd, float z, float wet) {
        vec3 origin = vec3((vUv * 2.0 - 1.0) * uTan, -1.0) * z;
        vec3 ray = vec3(rd.x, -rd.y, rd.z) * uCamRot;
        float travel = max(0.22, z * 0.046);
        float last = 0.0;
        for (int i = 0; i < 9; ++i) {
          vec3 p = origin + ray * travel;
          if (p.z >= -uNear) break;
          vec2 uv = 0.5 - 0.5 * p.xy / (p.z * uTan);
          vec2 edge = min(uv, 1.0 - uv);
          float border = min(edge.x, edge.y);
          if (border <= 0.0) break;
          float sceneZ = linZ(texture2D(tDepth, uv).r);
          if (-p.z > sceneZ) {
            // Reproject to the estimated intersection, then verify depth again.
            float t = clamp((origin.z + sceneZ) / max(-ray.z, 0.01), last, travel);
            p = origin + ray * t;
            uv = 0.5 - 0.5 * p.xy / (p.z * uTan);
            float errorZ = abs(linZ(texture2D(tDepth, uv).r) + p.z);
            float valid = (1.0 - smoothstep(0.16, 0.65 + travel * 0.065, errorZ))
                        * smoothstep(0.0, 0.06, border) * smoothstep(0.02, 0.32, t);
            float fresnel = pow(clamp(1.0 + rd.y, 0.0, 1.0), 4.0);
            vec3 light = min(texture2D(tScene, uv).rgb, vec3(3.0));
            return mix(base, light, valid * wet * (0.13 + 0.56 * fresnel));
          }
          last = travel;
          travel *= 1.72;
        }
        return base;
      }
      float avgLog(sampler2D t) { return texture2D(t, vec2(0.5)).r; }
      // ACES filmic, fitted RRT + ODT (Stephen Hill): highlights lose saturation the way film does, instead of
      // turning into flat neon like the per-channel approximation
      vec3 acesFitted(vec3 c) {
        c = vec3(dot(vec3(0.59719, 0.35458, 0.04823), c), dot(vec3(0.07600, 0.90834, 0.01566), c), dot(vec3(0.02840, 0.13383, 0.83777), c));
        vec3 a = c * (c + 0.0245786) - 0.000090537;
        vec3 b = c * (0.983729 * c + 0.4329510) + 0.238081;
        c = a / b;
        return clamp(vec3(dot(vec3(1.60475, -0.53108, -0.07367), c), dot(vec3(-0.10208, 1.10813, -0.00605), c), dot(vec3(-0.00327, -0.07276, 1.07602), c)), 0.0, 1.0);
      }

      void main() {
        vec2 dir = vUv - 0.5;
        float dist = length(dir);

        vec3 col;
        if (uChroma > 0.0005) { // damage / slow motion
          vec2 off = dir * uChroma;
          col = vec3(texture2D(tScene, vUv + off).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - off).b);
        } else {
          col = texture2D(tScene, vUv).rgb;
        }
        if (uSpeed > 0.01) { // radial blur toward the screen edges when driving fast
          vec2 sd = dir * uSpeed * 0.028 * smoothstep(0.25, 0.7, dist);
          col = (col + texture2D(tScene, vUv - sd).rgb + texture2D(tScene, vUv - sd * 2.0).rgb + texture2D(tScene, vUv - sd * 3.0).rgb) * 0.25;
        }

        float d = texture2D(tDepth, vUv).r;
        float z = linZ(d);
        bool sky = d > 0.99999;

        // half-resolution AO / rays: 4 bilinear taps weighted by depth similarity (keeps edges, removes the dither)
        vec3 fx = vec3(1.0, 0.0, 0.0);
        if (uFx > 0.5) {
          vec4 s0 = texture2D(tFx, vUv + uFxTexel * vec2(-0.5, -0.5)), s1 = texture2D(tFx, vUv + uFxTexel * vec2(0.5, -0.5));
          vec4 s2 = texture2D(tFx, vUv + uFxTexel * vec2(-0.5, 0.5)), s3 = texture2D(tFx, vUv + uFxTexel * vec2(0.5, 0.5));
          vec4 w = 1.0 / (0.004 + abs(vec4(s0.a, s1.a, s2.a, s3.a) - z) / z);
          w /= dot(w, vec4(1.0));
          fx.r = dot(w, vec4(s0.r, s1.r, s2.r, s3.r));
          fx.g = (s0.g + s1.g + s2.g + s3.g) * 0.25;
          fx.b = (s0.b + s1.b + s2.b + s3.b) * 0.25;
        }
        if (!sky) {
          // occlusion keeps a little of the surface colour (light bounces between coloured walls, it is not pure black)
          // (alpha < 1: the surface carries its own baked occlusion, so it takes only that share of this one; what the
          // sun reaches is lit by the sun and not by the sky, so it takes less as well)
          float surface = texture2D(tScene, vUv).a;
          float ao = mix(1.0, fx.r, clamp(surface, 0.0, 1.0) * (1.0 - 0.45 * smoothstep(0.35, 1.1, luma0(col))));
          vec3 alb = clamp(col / (luma0(col) + 0.05), 0.0, 1.6);
          col *= mix(vec3(ao), vec3(1.0), (1.0 - ao) * 0.22 * alb);

          vec3 rd = uCamRot * normalize(vec3((vUv * 2.0 - 1.0) * uTan, -1.0));
          if (uWetRoads && surface > 1.035 && z < 34.0 && rd.y < -0.025) {
            float wet = smoothstep(1.03, 1.96, surface) * (1.0 - smoothstep(18.0, 34.0, z));
            col = wetReflection(col, rd, z, wet);
          }
          float tt = z / max(dot(rd, uCamRot * vec3(0.0, 0.0, -1.0)), 1e-3);

          // aerial perspective: distance washes out contrast first, colour second
          float amt = 1.0 - exp(-z * z * uHaze * uHaze * 6.0 - z * uHaze * 0.35);
          float sunD = length((vUv - uSunScreen) * vec2(uAspect, 1.0));
          vec3 hz = uHazeColor + uSunTint * uSunAmt * exp(-sunD * 3.2) * 0.55;
          col = mix(col, hz * (0.55 + 0.45 * smoothstep(0.0, 1.0, luma0(col))), clamp(amt, 0.0, 0.85) * 0.55);

          // exponential height fog, integrated in closed form along the view ray and lit by the sun
          if (uVol > 0.01) {
            float dens0 = uVolDens * exp(-uVolH * max(uCamY, 0.0));
            float tf = max(tt - uFogStart, 0.0);
            float kk = uVolH * rd.y * tf;
            float od = abs(kk) < 1e-3 ? dens0 * tf : dens0 * (1.0 - exp(-kk)) / (uVolH * rd.y);
            float fa = 1.0 - exp(-max(od, 0.0));
            float phase = pow(max(dot(rd, uSunW), 0.0), 6.0) * 0.45 + 0.10;
            vec3 fc = uHazeColor * 0.85 + uSunTint * uSunStr * phase * 0.75;
            col = mix(col, fc, min(fa, 0.8) * uVol);
          }
        }

        // bloom: night lights glow into warm halos
        col += texture2D(tBloom, vUv).rgb * (uBloomStrength * (1.0 + uNight * 1.6)) * mix(vec3(1.0), vec3(1.10, 1.0, 0.88), uNight * 0.6);

        // sun: shafts through gaps, veiling glare, one soft lens ghost
        if (uSunAmt > 0.01) {
          col += uSunTint * (fx.b * uSunAmt * 0.9 + fx.g * uSunAmt * (0.14 + uVolDens * 40.0));
          float sdl = length((vUv - uSunScreen) * vec2(uAspect, 1.0));
          float core = exp(-sdl * 9.0) * 0.42 + exp(-sdl * 2.6) * 0.16;
          vec2 gh = (0.5 - uSunScreen) * 0.55;
          float ghost = exp(-length((vUv - (0.5 + gh)) * vec2(uAspect, 1.0)) * 11.0) * 0.10;
          // A building over the sun blocks lens glare. Retain shafts around its silhouette.
          col += uSunTint * (core + ghost) * uSunAmt * uGlare * sunVisible;
        }

        // eye adaptation is partial, so dark places still feel dark
        float avgL = exp(texture2D(tAdapt, vec2(0.5)).r);
        float eye = clamp(pow(uAdaptKey / max(avgL, 1e-3), uAdaptAmt), uAdaptMin, uAdaptMax);
        // local exposure, like dodging and burning a print: a wide blur of the brightness tells what surrounds this pixel
        if (uLocal > 0.001) {
          vec2 ls = textureLod(tLum, vUv, 2.0).rg * 0.45 + textureLod(tLum, vUv, 3.0).rg * 0.35 + textureLod(tLum, vUv, 4.0).rg * 0.2;
          float around = ls.x / max(ls.y, 1e-3);
          eye *= exp(clamp((avgLog(tAdapt) - around) * uLocal, -0.42, 0.34));
        }
        vec3 lin = col * uExposure * eye * 1.55;
        col = acesFitted(lin);
        // the film curve turns every strong light white; signs and lamps keep part of their own colour
        float pk = max(lin.r, max(lin.g, lin.b));
        vec3 hue = lin / max(pk, 1e-4);
        col = mix(col, mix(hue, vec3(1.0), 0.10) * max(col.r, max(col.g, col.b)), uNeon * smoothstep(0.7, 2.6, pk) * (1.0 - min(hue.r, min(hue.g, hue.b))));

        col = pow(col, vec3(uGamma));
        col = mix(col, col * col * (3.0 - 2.0 * col), uContrast);
        float l = luma0(col);
        // vibrance: strong colours are pulled back (toy-like primaries), muted ones keep their richness
        float mx = max(col.r, max(col.g, col.b)), mn = min(col.r, min(col.g, col.b));
        float satN = (mx - mn) / max(mx, 1e-3);
        col = mix(vec3(l), col, uSat * mix(1.06, 0.80, smoothstep(0.35, 0.95, satN) * (1.0 - uNight * 0.6)));

        col = gradeFilm(col, uWarm); // the film look of this hour, weather and place (ColorGrade.js)

        col *= 1.0 - 0.20 * uSel.z * smoothstep(0.34, 0.95, dist);
        col = max(col, mix(vec3(0.006, 0.007, 0.009), vec3(0.012, 0.015, 0.026), uNight)); // never crush to pure black

        col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
        gl_FragColor = vec4(col, dot(col, vec3(0.299, 0.587, 0.114)));
      }
    `, GRADE_VERT);

    // ---- output: edge anti-aliasing where there is contrast, contrast-adaptive sharpening everywhere else
    this.outPass = this._pass({ tLdr: { value: this.ldrRT.texture }, uTexel: { value: new THREE.Vector2() }, uSharp: { value: 0.6 }, uTime: { value: 0 }, uGrain: { value: 0.011 } }, `
      uniform sampler2D tLdr;
      uniform vec2 uTexel;
      uniform float uSharp, uTime, uGrain;
      varying vec2 vUv;
      void main() {
        vec4 M = texture2D(tLdr, vUv);
        vec4 N = texture2D(tLdr, vUv + vec2(0.0, uTexel.y)), S = texture2D(tLdr, vUv - vec2(0.0, uTexel.y));
        vec4 E = texture2D(tLdr, vUv + vec2(uTexel.x, 0.0)), W = texture2D(tLdr, vUv - vec2(uTexel.x, 0.0));
        float mn = min(M.a, min(min(N.a, S.a), min(E.a, W.a)));
        float mx = max(M.a, max(max(N.a, S.a), max(E.a, W.a)));
        vec3 col;
        if (mx - mn > max(0.05, mx * 0.13)) {
          float a = texture2D(tLdr, vUv + vec2(-uTexel.x, -uTexel.y)).a, b = texture2D(tLdr, vUv + vec2(uTexel.x, -uTexel.y)).a;
          float c = texture2D(tLdr, vUv + vec2(-uTexel.x, uTexel.y)).a, d = texture2D(tLdr, vUv + vec2(uTexel.x, uTexel.y)).a;
          vec2 dir = vec2(-((a + b) - (c + d)), (a + c) - (b + d));
          float red = max((a + b + c + d) * 0.03125, 0.0078125);
          dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -8.0, 8.0) * uTexel;
          vec3 A = 0.5 * (texture2D(tLdr, vUv + dir * -0.1666667).rgb + texture2D(tLdr, vUv + dir * 0.1666667).rgb);
          vec3 B = A * 0.5 + 0.25 * (texture2D(tLdr, vUv - dir * 0.5).rgb + texture2D(tLdr, vUv + dir * 0.5).rgb);
          float lb = dot(B, vec3(0.299, 0.587, 0.114));
          col = (lb < mn || lb > mx) ? A : B;
        } else {
          float amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-3), 0.0, 1.0));
          float w = -amp * mix(0.05, 0.19, uSharp);
          col = clamp((M.rgb + (N.rgb + S.rgb + E.rgb + W.rgb) * w) / (1.0 + 4.0 * w), 0.0, 1.0);
        }
        float gr = fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        gl_FragColor = vec4(col + gr * uGrain, 1.0);
      }
    `);
    this.finalMat = this.finalPass.mat; // live tuning from the console

    this._resizeTargets();
  }

  _pass(uniforms, fragmentShader, vertexShader = VERT) {
    const mat = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false });
    const scene = new THREE.Scene();
    scene.matrixWorldAutoUpdate = false;
    const mesh = new THREE.Mesh(this.quadGeo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const p = { mat, scene, u: uniforms };
    this._passes.push(p);
    return p;
  }

  _run(pass, target) {
    this.renderer.setRenderTarget(target);
    this.renderer.render(pass.scene, this.orthoCam);
  }

  /** Start compiling every full-screen pass (does not wait). */
  compile() {
    for (const p of this._passes) {
      this.renderer.setRenderTarget(p === this.outPass ? null : this.ldrRT);
      this.renderer.compile(p.scene, this.orthoCam);
    }
    this.renderer.setRenderTarget(null);
  }

  // canvas size in CSS pixels
  resize(w, h) {
    const dpr = this.renderer.getPixelRatio();
    this._cw = px(w * dpr);
    this._ch = px(h * dpr);
    this._resizeTargets();
  }

  // internal resolution as a fraction of the canvas (both axes)
  setRenderScale(s) {
    if (Math.abs(s - this.renderScale) < 0.01) return;
    this.renderScale = s;
    this._resizeTargets();
  }

  _resizeTargets() {
    const w = px(this._cw * this.renderScale), h = px(this._ch * this.renderScale);
    if (w === this._w && h === this._h) return;
    this._w = w; this._h = h;
    this.sceneRT.setSize(w, h);
    this.ldrRT.setSize(w, h);
    this.fxRT.setSize(px(w / 2), px(h / 2));
    this.fxRT2.setSize(px(w / 2), px(h / 2));
    this.fxBlur.u.uTexel.value.set(1 / this.fxRT.width, 1 / this.fxRT.height);
    this.down.forEach((t, i) => t.setSize(px(w / (4 << i)), px(h / (4 << i))));
    this.up.forEach((t, i) => t.setSize(px(w / (4 << i)), px(h / (4 << i))));
    this.brightPass.u.uTexel.value.set(1 / w, 1 / h);
    this.fxPass.u.uTexel.value.set(1 / w, 1 / h);
    this.fxPass.u.uAspect.value = this.finalPass.u.uAspect.value = w / h;
    this.finalPass.u.uFxTexel.value.set(1 / this.fxRT.width, 1 / this.fxRT.height);
    this.outPass.u.uTexel.value.set(1 / w, 1 / h);
  }

  render({ damageFlash = 0, speedRatio = 0, nightFactor = 0, sunDir = null, sunStrength = 0, vol = null } = {}) {
    const r = this.renderer, cam = this.camera;
    const prevTM = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;

    // 1. world -> HDR
    r.setRenderTarget(this.sceneRT);
    r.render(this.scene, cam);

    const autoClear = r.autoClear;
    r.autoClear = false; // every pass below covers its whole target
    const now = performance.now();

    // 2. eye adaptation
    {
      const dt = Math.min(0.1, Math.max(0.001, (now - this._lastT) / 1000));
      this._lastT = now;
      this._run(this.lumPass, this.lumRT);
      const src = this.adaptRT[this.adaptIdx], dst = this.adaptRT[1 - this.adaptIdx];
      this.adaptPass.u.tPrev.value = src.texture;
      this.adaptPass.u.uK.value = 1 - Math.exp(-dt * 1.6); // ~0.6 s, like the eye leaving a tunnel
      this._run(this.adaptPass, dst);
      this.adaptIdx = 1 - this.adaptIdx;
      this.finalPass.u.tAdapt.value = dst.texture;
    }

    // 3. bloom pyramid
    this._run(this.brightPass, this.down[0]);
    for (let i = 1; i < 4; i++) {
      const s = this.down[i - 1];
      this.downPass.u.tSrc.value = s.texture;
      this.downPass.u.uTexel.value.set(1 / s.width, 1 / s.height);
      this._run(this.downPass, this.down[i]);
    }
    for (let i = 2; i >= 0; i--) {
      const s = i === 2 ? this.down[3] : this.up[i + 1];
      this.upPass.u.tSrc.value = s.texture;
      this.upPass.u.tAdd.value = this.down[i].texture;
      this.upPass.u.uTexel.value.set(1 / s.width, 1 / s.height);
      this._run(this.upPass, this.up[i]);
    }

    // 4. where is the sun on screen
    let sunAmt = 0;
    const U = this.finalPass.u, F = this.fxPass.u;
    if (sunDir && sunStrength > 0.02) {
      this._sv = this._sv || new THREE.Vector3();
      this._cd = this._cd || new THREE.Vector3();
      this._sv.copy(sunDir).normalize().multiplyScalar(500).add(cam.position).project(cam);
      cam.getWorldDirection(this._cd); // behind the camera -> project() flips, so reject by angle
      const facing = this._cd.dot(sunDir) / sunDir.length();
      if (facing > 0.05) {
        const off = Math.max(Math.abs(this._sv.x), Math.abs(this._sv.y));
        sunAmt = sunStrength * Math.min(1, facing * 3) * (1 - THREE.MathUtils.smoothstep(off, 1.0, 1.8));
        U.uSunScreen.value.set(this._sv.x * 0.5 + 0.5, this._sv.y * 0.5 + 0.5);
        F.uSunScreen.value.copy(U.uSunScreen.value);
      }
    }
    const L = this.look;
    const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5) / (cam.zoom || 1);
    const aspect = this._w / this._h;

    // 5. half-resolution AO + rays
    const fxOn = !this.lite && (!L || L.ao > 0.01 || sunAmt > 0.01);
    U.uFx.value = fxOn ? 1 : 0;
    U.uWetRoads.value = !this.lite && GFX.localReflections && GFX.u.uRoadWet.value > 0.035;
    if (fxOn) {
      F.uNear.value = cam.near;
      F.uFar.value = cam.far;
      F.uTan.value.set(ty * aspect, ty);
      F.uAO.value = L ? L.ao : 1;
      F.uRays.value = vol ? vol.rays : 0;
      F.uShafts.value = L ? L.shafts : 1;
      F.uSunAmt.value = sunAmt;
      this._run(this.fxPass, this.fxRT);
      this._run(this.fxBlur, this.fxRT2);
    }

    // 6. grade
    U.uChroma.value = Math.min(0.004, damageFlash * 0.003 + Math.max(0, speedRatio - 0.75) * 0.0015);
    U.uNight.value = nightFactor;
    U.uSpeed.value = Math.max(0, speedRatio - 0.7) * 0.9;
    U.uNear.value = cam.near;
    U.uFar.value = cam.far;
    U.uSunAmt.value = sunAmt;
    U.uTan.value.set(ty * aspect, ty);
    U.uCamRot.value.setFromMatrix4(cam.matrixWorld);
    U.uCamY.value = cam.matrixWorld.elements[13];
    if (sunDir) U.uSunW.value.copy(sunDir).normalize();
    U.uSunStr.value = sunStrength;
    U.uVol.value = vol ? vol.k : 0;
    U.uVolDens.value = vol ? vol.dens : 0.0032;
    if (L) {
      U.uGlare.value = L.glare;
      U.uExposure.value = L.exposure;
      U.uBloomStrength.value = L.bloom;
      U.uHaze.value = 0.0022 * L.haze;
      U.uWarm.value = L.grade;
      U.uGamma.value = L.gamma + (1.0 - L.gamma) * nightFactor;
      U.uContrast.value = L.contrast * (1 + 0.12 * nightFactor); // night keeps its punch: deep shadows, bright lights
      U.uSat.value = L.sat * (1 + 0.06 * nightFactor);
      U.uAdaptMax.value = 1.7 + 0.45 * nightFactor;
      U.uFogStart.value = L.fogStart;
      U.uLocal.value = L.local * (1 + 0.25 * nightFactor);
      U.uNeon.value = L.neon + (0.75 - L.neon) * nightFactor;
    }
    const G = this.grade;
    if (G) {
      U.uLift.value.copy(G.lift); U.uMid.value.copy(G.mid); U.uGain.value.copy(G.gain);
      U.uSel.value.set(G.leaf, G.sky, G.vig);
      const k = L ? L.grade : 1;
      U.uExposure.value *= 1 + (G.exp - 1) * k; U.uSat.value *= 1 + (G.sat - 1) * k; U.uContrast.value *= 1 + (G.con - 1) * k;
    }
    if (this.scene.fog) {
      // real haze is greyer than the sky above it
      const c = U.uHazeColor.value.copy(this.scene.fog.color).multiplyScalar(0.92);
      const g = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722, k = L ? L.hazeGrey ?? 0 : 0;
      c.setRGB(c.r + (g - c.r) * k, c.g + (g - c.g) * k, c.b + (g - c.b) * k);
    }
    U.uTime.value = (now % 10000) * 0.001;
    this._run(this.finalPass, this.ldrRT);

    // 7. anti-alias, upscale, sharpen, grain
    this.outPass.u.uTime.value = (now % 1000) * 0.001;
    this.outPass.u.uGrain.value = 0.010 + nightFactor * 0.004;
    this.outPass.u.uSharp.value = Math.min(1, (L ? L.sharp ?? 0.5 : 0.5) + (1 - this.renderScale) * 0.6);
    this._run(this.outPass, null);
    r.autoClear = autoClear;
    r.toneMapping = prevTM;
  }

  destroy() {
    for (const t of [this.sceneRT, this.fxRT, this.fxRT2, this.ldrRT, this.lumRT, ...this.adaptRT, ...this.down, ...this.up]) t.dispose();
    this.sceneRT.depthTexture?.dispose();
    for (const p of this._passes) p.mat.dispose();
    this.quadGeo.dispose();
  }
}
