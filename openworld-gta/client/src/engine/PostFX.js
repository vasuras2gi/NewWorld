import * as THREE from 'three';

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const size = new THREE.Vector2();
    renderer.getDrawingBufferSize(size);
    const w = Math.max(1, size.x);
    const h = Math.max(1, size.y);

    const rtOpts = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    };

    // MSAA + depth texture: canvas antialias does not apply to render targets, so without
    // `samples` every edge is jagged on HIGH. Depth feeds the screen-space AO below.
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { ...rtOpts, samples: 2 });
    this.sceneRT.depthTexture = new THREE.DepthTexture(w, h);
    this.sceneRT.depthTexture.type = THREE.UnsignedIntType;
    this.bloomRT1 = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), rtOpts);
    this.bloomRT2 = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), rtOpts);

    // eye adaptation: scene log-luminance at 64x64 (mipmapped down to 1x1 on the GPU), smoothed over time in a
    // 1x1 ping-pong pair. No CPU readback, a few hundred pixels of work per frame.
    this.lumRT = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false });
    this.lumRT.texture.generateMipmaps = true;
    this.adaptRT = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }));
    this.adaptIdx = 0;
    this._lastT = performance.now();

    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const baseVert = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;

    // log luminance (centre-weighted: what you look at matters most; the sky is down-weighted so a bright sky
    // does not plunge the street into darkness)
    this.lumMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.sceneRT.texture }, tDepth: { value: this.sceneRT.depthTexture } },
      vertexShader: baseVert,
      fragmentShader: `
        uniform sampler2D tDiffuse, tDepth;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float sky = step(0.99999, texture2D(tDepth, vUv).r);
          float w = mix(1.0, 0.35, sky) * (1.0 - 0.6 * smoothstep(0.25, 0.75, length(vUv - 0.5)));
          gl_FragColor = vec4(log(l + 1e-3) * w, w, 0.0, 1.0);
        }
      `,
    });
    this.adaptMat = new THREE.ShaderMaterial({
      uniforms: { tLum: { value: this.lumRT.texture }, tPrev: { value: null }, uK: { value: 0.05 } },
      vertexShader: baseVert,
      fragmentShader: `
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
      `,
    });

    // Pass 1: Bright-Pass Extraction + Horizontal Blur
    this.bloomHMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.sceneRT.texture },
        uTexel: { value: new THREE.Vector2(1 / (w >> 1), 1 / (h >> 1)) },
        uThreshold: { value: 0.92 },
      },
      vertexShader: baseVert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        uniform float uThreshold;
        varying vec2 vUv;

        vec3 sampleBright(vec2 uv) {
          vec3 c = texture2D(tDiffuse, uv).rgb;
          float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float knee = smoothstep(uThreshold * 0.75, uThreshold * 1.45, lum);
          return c * knee;
        }

        void main() {
          vec3 sum = sampleBright(vUv) * 0.28;
          sum += (sampleBright(vUv + vec2(uTexel.x * 2.0, 0.0)) + sampleBright(vUv - vec2(uTexel.x * 2.0, 0.0))) * 0.22;
          sum += (sampleBright(vUv + vec2(uTexel.x * 4.5, 0.0)) + sampleBright(vUv - vec2(uTexel.x * 4.5, 0.0))) * 0.14;
          gl_FragColor = vec4(sum, 1.0);
        }
      `,
    });

    // Pass 2: Vertical Bloom Blur
    this.bloomVMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.bloomRT1.texture },
        uTexel: { value: new THREE.Vector2(1 / (w >> 1), 1 / (h >> 1)) },
      },
      vertexShader: baseVert,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        varying vec2 vUv;

        void main() {
          vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.28;
          sum += (texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y * 2.0)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y * 2.0)).rgb) * 0.22;
          sum += (texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y * 4.5)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y * 4.5)).rgb) * 0.14;
          gl_FragColor = vec4(sum, 1.0);
        }
      `,
    });

    // Pass 3: Final Composite (Micro-Sharpen + Selective Bloom + ACES Filmic + GTA Split-Tone Grading + Vignette)
    this.finalMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.sceneRT.texture },
        tBloom: { value: this.bloomRT2.texture },
        uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
        uBloomStrength: { value: 0.52 },
        uExposure: { value: 1.14 },
        uChroma: { value: 0.0 },
        uNight: { value: 0.0 },
        uSpeed: { value: 0.0 },
        uTime: { value: 0.0 },
        tDepth: { value: this.sceneRT.depthTexture },
        uNear: { value: 0.08 },
        uFar: { value: 420.0 },
        uAspect: { value: w / h },
        uAO: { value: 0.75 },
        uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
        uSunAmt: { value: 0.0 },
        uSunTint: { value: new THREE.Color(1.0, 0.86, 0.6) },
        uHazeColor: { value: new THREE.Color(0.6, 0.75, 0.9) },
        uHaze: { value: 0.0022 },
        uGlare: { value: 0.0 },
        // volumetric fog + god rays (depth-reconstructed world position)
        uInvProj: { value: new THREE.Matrix4() },
        uCamMat: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uSunW: { value: new THREE.Vector3(0, 1, 0) },
        uSunStr: { value: 0.0 },
        uVol: { value: 0.0 },
        uVolDens: { value: 0.0032 },
        uVolH: { value: 0.042 },
        uRays: { value: 0.0 },
        uSat: { value: 1.18 },
        uContrast: { value: 0.22 },
        uWarm: { value: 0.0 },
        uGamma: { value: 1.0 },
        uFogStart: { value: 0.0 },
        uShafts: { value: 1.0 },
        tAdapt: { value: null },
        uAdaptKey: { value: 0.15 },
        uAdaptAmt: { value: 0.55 },
        uAdaptMin: { value: 0.72 },
        uAdaptMax: { value: 2.0 },
      },
      vertexShader: baseVert,
      fragmentShader: `
        uniform sampler2D tDepth;
        uniform float uNear, uFar, uAspect, uAO, uSunAmt;
        uniform vec2 uSunScreen;
        uniform vec3 uSunTint;
        uniform vec3 uHazeColor;
        uniform float uHaze, uGlare;
        uniform mat4 uInvProj, uCamMat;
        uniform vec3 uCamPos, uSunW;
        uniform float uSunStr, uVol, uVolDens, uVolH, uRays;
        uniform float uSat, uContrast, uWarm, uGamma, uFogStart, uShafts;
        uniform sampler2D tAdapt;
        uniform float uAdaptKey, uAdaptAmt, uAdaptMin, uAdaptMax;
        uniform sampler2D tScene;
        uniform sampler2D tBloom;
        uniform vec2 uTexel;
        uniform float uBloomStrength;
        uniform float uExposure;
        uniform float uChroma;
        uniform float uNight;
        uniform float uSpeed;
        uniform float uTime;
        varying vec2 vUv;

        vec3 acesFilm(vec3 x) {
          float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        float luma0(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        float gIGN(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        vec3 wpFromDepth(vec2 uv, float d) {
          vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
          vec4 v = uInvProj * ndc;
          v.xyz /= v.w;
          return (uCamMat * vec4(v.xyz, 1.0)).xyz;
        }
        float linZ(float d) { return uNear * uFar / (uFar - d * (uFar - uNear)); }

        // depth-only SSAO: 8 spiral taps, radius shrinks with distance, range-checked against halos
        float ssao(vec2 uv) {
          float d0 = texture2D(tDepth, uv).r;
          if (d0 > 0.99999) return 1.0;
          float z0 = linZ(d0);
          if (z0 > 48.0) return 1.0;
          float rad = clamp(0.75 / z0, 0.003, 0.035);
          float ang = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831;
          float occ = 0.0;
          // depth slope per pixel: oblique flat surfaces (roofs, roads seen from above) must not self-occlude
          vec2 gz = vec2(dFdx(z0), dFdy(z0));
          if (length(gz) > 0.3 + 0.03 * z0) return 1.0; // silhouette / steep edge: no AO here
          vec2 pxs = vec2(abs(dFdx(uv.x)), abs(dFdy(uv.y)));
          for (int i = 0; i < 6; i++) {
            float fi = float(i);
            float a = ang + fi * 2.399;
            vec2 o = vec2(cos(a), sin(a)) * ((fi + 1.0) / 6.0) * rad;
            o.x /= uAspect;
            float zs = linZ(texture2D(tDepth, uv + o).r);
            float diff = z0 + dot(gz, o / pxs) - zs;
            occ += step(0.05 + z0 * 0.004, diff) * smoothstep(1.8, 0.5, diff);
          }
          float fade = smoothstep(48.0, 18.0, z0);
          return 1.0 - (occ / 6.0) * uAO * fade;
        }

        void main() {
          vec2 dir = vUv - 0.5;
          float dist = length(dir);

          // Subtle Chromatic Aberration on high speed or taking damage
          vec3 col;
          if (uChroma > 0.0005) {
            vec2 off = dir * uChroma;
            col.r = texture2D(tScene, vUv + off).r;
            col.g = texture2D(tScene, vUv).g;
            col.b = texture2D(tScene, vUv - off).b;
          } else {
            col = texture2D(tScene, vUv).rgb;
          }

          // Radial speed blur toward the screen edges when driving fast
          if (uSpeed > 0.01) {
            vec2 sd = dir * uSpeed * 0.028 * smoothstep(0.25, 0.7, dist);
            vec3 acc = col;
            acc += texture2D(tScene, vUv - sd).rgb;
            acc += texture2D(tScene, vUv - sd * 2.0).rgb;
            acc += texture2D(tScene, vUv - sd * 3.0).rgb;
            col = acc * 0.25;
          }

          // aerial perspective: distant geometry sinks into warm, sun-lit haze (depth + height cue)
          {
            float dH = texture2D(tDepth, vUv).r;
            if (dH < 0.99999) {
              float zH = linZ(dH);
              float amt = 1.0 - exp(-zH * zH * uHaze * uHaze * 6.0 - zH * uHaze * 0.35);
              float sunD = length((vUv - uSunScreen) * vec2(uAspect, 1.0));
              vec3 hz = uHazeColor + uSunTint * uSunAmt * exp(-sunD * 3.2) * 0.55;
              col = mix(col, hz * (0.55 + 0.45 * smoothstep(0.0, 1.0, luma0(col))), clamp(amt, 0.0, 0.85) * 0.55);
            }
          }

          // contact shadows in corners / under cars / where walls meet the ground
          if (uAO > 0.01) col *= ssao(vUv);

          // volumetric fog: exponential height fog integrated in closed form along the view ray (thick in
          // streets and low ground, thinning above rooftops), tinted by the sky and lit by the sun through
          // a forward-scattering phase lobe (the haze glows toward the sun)
          if (uVol > 0.01) {
            float dV = texture2D(tDepth, vUv).r;
            if (dV < 0.99999) {
              vec3 wp = wpFromDepth(vUv, dV);
              vec3 rayv = wp - uCamPos;
              float tt = length(rayv);
              vec3 rd = rayv / max(tt, 1e-3);
              float b = uVolH;
              float dens0 = uVolDens * exp(-b * max(uCamPos.y, 0.0));
              float tf = max(tt - uFogStart, 0.0); // clear air around the camera, fog builds with distance
              float kk = b * rd.y * tf;
              float od = abs(kk) < 1e-3 ? dens0 * tf : dens0 * (1.0 - exp(-kk)) / (b * rd.y);
              float fa = 1.0 - exp(-max(od, 0.0));
              float cosS = max(dot(rd, uSunW), 0.0);
              float phase = pow(cosS, 6.0) * 0.9 + 0.12;
              vec3 fc = uHazeColor * 0.85 + uSunTint * uSunStr * phase * 0.75;
              col = mix(col, fc, min(fa, 0.8) * uVol);
            }
          }

          // Subtle Unsharp Mask for crisp road/building textures
          vec3 blur = (
            texture2D(tScene, vUv + vec2(uTexel.x, 0.0)).rgb +
            texture2D(tScene, vUv - vec2(uTexel.x, 0.0)).rgb +
            texture2D(tScene, vUv + vec2(0.0, uTexel.y)).rgb +
            texture2D(tScene, vUv - vec2(0.0, uTexel.y)).rgb
          ) * 0.25;
          col = max(vec3(0.0), col + (col - blur) * 0.22);

          // Add HDR Selective Bloom (Sirens, Neon, Headlights, Muzzle Flashes!)
          vec3 bloom = texture2D(tBloom, vUv).rgb;
          col += bloom * (uBloomStrength + uNight * 0.62) * mix(vec3(1.0), vec3(1.12, 1.0, 0.86), uNight * 0.6); // night: lights bloom into warm halos

          // Sun shafts: march the bright-pass buffer toward the sun (buildings / trees cut rays)
          if (uSunAmt > 0.01) {
            vec2 stp = (uSunScreen - vUv) * (0.9 / 8.0);
            vec2 p = vUv;
            vec3 acc = vec3(0.0);
            float w = 1.0;
            for (int i = 0; i < 8; i++) {
              p += stp;
              acc += texture2D(tBloom, p).rgb * w;
              w *= 0.9;
            }
            col += acc * (1.0 / 8.0) * uSunAmt * 0.9 * uSunTint * 0.45 * uShafts;
          }

          // crepuscular rays: march toward the sun through the DEPTH buffer - sky passes light, buildings and
          // trees block it - so shafts stream through gaps between towers; stronger in thicker air
          if (uRays > 0.01 && uSunAmt > 0.01) {
            vec2 toSun = uSunScreen - vUv;
            vec2 stp = toSun * (0.85 / 14.0);
            vec2 pp = vUv + stp * gIGN(gl_FragCoord.xy);
            float acc = 0.0, wgt = 1.0;
            for (int i = 0; i < 14; i++) {
              pp += stp;
              float inside = step(0.0, pp.x) * step(pp.x, 1.0) * step(0.0, pp.y) * step(pp.y, 1.0);
              acc += step(0.99999, texture2D(tDepth, pp).r) * wgt * inside;
              wgt *= 0.94;
            }
            acc *= 1.0 / 14.0;
            float lenS = length(toSun * vec2(uAspect, 1.0));
            col += uSunTint * acc * uSunAmt * uRays * (0.14 + uVolDens * 40.0) * (1.0 - smoothstep(0.0, 1.6, lenS) * 0.55);
          }

          // soft sun glare / veiling flare when looking toward the sun
          if (uSunAmt > 0.01) {
            vec2 sd2 = (vUv - uSunScreen) * vec2(uAspect, 1.0);
            float sdl = length(sd2);
            float core = exp(-sdl * 9.0) * 0.42 + exp(-sdl * 2.6) * 0.16;
            vec2 gh = (0.5 - uSunScreen) * 0.55;   // mirrored ghost across the screen centre
            float ghost = exp(-length((vUv - (0.5 + gh)) * vec2(uAspect, 1.0)) * 11.0) * 0.12;
            col += uSunTint * (core + ghost) * uSunAmt * uGlare;
          }

          // Exposure + ACES Filmic Tone Mapping
          // eye adaptation: partial (uAdaptAmt) so bright and dark scenes still feel bright and dark
          float avgL = exp(texture2D(tAdapt, vec2(0.5)).r);
          float eye = clamp(pow(uAdaptKey / max(avgL, 1e-3), uAdaptAmt), uAdaptMin, uAdaptMax);
          col = acesFilm(col * uExposure * eye);

          // Cinematic S-Curve Contrast & Vibrance (eliminates washed-out grey!)
          col = pow(max(col, vec3(0.0)), vec3(uGamma));
          col = mix(col, col * col * (3.0 - 2.0 * col), uContrast);
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(luma), col, uSat);
          // cinematic split-tone: warm (amber) highlights, cool (teal) shadows, by luminance
          vec3 warmHi = vec3(1.06, 1.0, 0.90), tealLo = vec3(0.92, 1.0, 1.05);
          col *= mix(vec3(1.0), mix(tealLo, warmHi, smoothstep(0.1, 0.8, luma)), uWarm);

          // Warm Golden Highlights / Cool Urban Shadows (GTA V Split-Tone)
          vec3 shadowTint = mix(vec3(0.95, 0.98, 1.05), vec3(0.80, 0.93, 1.14), uNight);
          vec3 highTint = mix(vec3(1.04, 1.01, 0.95), vec3(1.12, 1.01, 0.84), uNight); // teal shadows, tungsten highlights
          col *= mix(shadowTint, highTint, smoothstep(0.15, 0.85, luma));

          // Soft Cinematic Vignette
          float vig = smoothstep(0.92, 0.32, dist);
          col *= mix(mix(0.76, 0.58, uNight), 1.0, vig);

          // fine film grain (strongest in the dark) + gentle shadow lift for a filmic look
          float gr = fract(sin(dot(vUv * 1000.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          col += gr * (0.011 + uNight * 0.004);
          // night: lift deep shadows with a cool moonlit floor so streets read instead of crushing to black
          col = max(col, mix(vec3(0.012, 0.014, 0.02), vec3(0.016, 0.020, 0.036), uNight));

          // sRGB Gamma Encode
          col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.lumScene = new THREE.Scene();
    this.lumScene.add(new THREE.Mesh(this.quadGeo, this.lumMat));
    this.adaptScene = new THREE.Scene();
    this.adaptScene.add(new THREE.Mesh(this.quadGeo, this.adaptMat));
    this.bloomHScene = new THREE.Scene();
    this.bloomHScene.add(new THREE.Mesh(this.quadGeo, this.bloomHMat));
    this.bloomVScene = new THREE.Scene();
    this.bloomVScene.add(new THREE.Mesh(this.quadGeo, this.bloomVMat));
    this.finalScene = new THREE.Scene();
    this.finalScene.add(new THREE.Mesh(this.quadGeo, this.finalMat));
  }

  resize(w, h) {
    const dpr = this.renderer.getPixelRatio();
    const rw = Math.max(1, Math.floor(w * dpr));
    const rh = Math.max(1, Math.floor(h * dpr));
    const bw = Math.max(1, rw >> 1);
    const bh = Math.max(1, rh >> 1);

    this.sceneRT.setSize(rw, rh);
    this.bloomRT1.setSize(bw, bh);
    this.bloomRT2.setSize(bw, bh);

    this.bloomHMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
    this.bloomVMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
    this.finalMat.uniforms.uTexel.value.set(1 / rw, 1 / rh);
    this.finalMat.uniforms.uAspect.value = rw / rh;
  }

  render({ damageFlash = 0, speedRatio = 0, nightFactor = 0, sunDir = null, sunStrength = 0, vol = null } = {}) {
    const r = this.renderer;
    const prevTM = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;

    // 1. Render 3D World to HDR Buffer
    r.setRenderTarget(this.sceneRT);
    r.render(this.scene, this.camera);

    // 1b. eye adaptation: luminance -> mip chain -> time-smoothed 1x1
    {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - this._lastT) / 1000));
      this._lastT = now;
      r.setRenderTarget(this.lumRT);
      r.render(this.lumScene, this.orthoCam);
      const src = this.adaptRT[this.adaptIdx], dst = this.adaptRT[1 - this.adaptIdx];
      this.adaptMat.uniforms.tPrev.value = src.texture;
      this.adaptMat.uniforms.uK.value = 1 - Math.exp(-dt * 1.6); // ~0.6 s to adapt, like the eye leaving a tunnel
      r.setRenderTarget(dst);
      r.render(this.adaptScene, this.orthoCam);
      this.adaptIdx = 1 - this.adaptIdx;
      this.finalMat.uniforms.tAdapt.value = dst.texture;
    }

    // 2. Half-Res Bloom Pass H & V
    r.setRenderTarget(this.bloomRT1);
    r.render(this.bloomHScene, this.orthoCam);
    r.setRenderTarget(this.bloomRT2);
    r.render(this.bloomVScene, this.orthoCam);

    // 3. Final Graded Output to Screen
    this.finalMat.uniforms.uChroma.value = damageFlash * 0.018 + Math.max(0, speedRatio - 0.75) * 0.004;
    this.finalMat.uniforms.uNight.value = nightFactor;
    this.finalMat.uniforms.uSpeed.value = Math.max(0, speedRatio - 0.7) * 0.9;
    const U = this.finalMat.uniforms;
    U.uNear.value = this.camera.near;
    U.uFar.value = this.camera.far;
    let sunAmt = 0;
    if (sunDir && sunStrength > 0.02) {
      this._sv = this._sv || new THREE.Vector3();
      this._sv.copy(sunDir).normalize().multiplyScalar(500).add(this.camera.position).project(this.camera);
      // behind the camera -> project() flips; reject via view-space dot
      this._cd = this._cd || new THREE.Vector3();
      this.camera.getWorldDirection(this._cd);
      const facing = this._cd.dot(sunDir) / sunDir.length();
      if (facing > 0.05) {
        const off = Math.max(Math.abs(this._sv.x), Math.abs(this._sv.y));
        sunAmt = sunStrength * Math.min(1, facing * 3) * (1 - THREE.MathUtils.smoothstep(off, 1.0, 1.8));
        U.uSunScreen.value.set(this._sv.x * 0.5 + 0.5, this._sv.y * 0.5 + 0.5);
      }
    }
    U.uSunAmt.value = sunAmt;
    U.uGlare.value = this.look ? this.look.glare : 1.0;
    U.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    U.uCamMat.value.copy(this.camera.matrixWorld);
    U.uCamPos.value.setFromMatrixPosition(this.camera.matrixWorld);
    if (sunDir) U.uSunW.value.copy(sunDir).normalize();
    U.uSunStr.value = sunStrength;
    U.uVol.value = vol ? vol.k : 0;
    U.uVolDens.value = vol ? vol.dens : 0.0032;
    U.uRays.value = vol ? vol.rays : 0;
    const L = this.look;
    if (L) {
      U.uExposure.value = L.exposure;
      U.uSat.value = L.sat;
      U.uContrast.value = L.contrast;
      U.uBloomStrength.value = L.bloom;
      U.uHaze.value = 0.0022 * L.haze;
      U.uAO.value = L.ao;
      U.uWarm.value = L.warm * (1 - nightFactor * 0.6);
      // night: let the eye open up and soften the contrast curve so streets read instead of crushing to black
      U.uGamma.value = L.gamma + (1.0 - L.gamma) * nightFactor;
      U.uContrast.value = L.contrast * (1 + 0.12 * nightFactor); // night keeps its punch: deep shadows, bright lights
      U.uSat.value = L.sat * (1 + 0.14 * nightFactor);
      U.uAdaptMax.value = 1.7 + 0.45 * nightFactor;
      U.uFogStart.value = L.fogStart;
      U.uShafts.value = L.shafts;
    }
    if (this.scene.fog) U.uHazeColor.value.copy(this.scene.fog.color).multiplyScalar(0.92);
    this.finalMat.uniforms.uTime.value = (performance.now() % 10000) * 0.001;

    r.setRenderTarget(null);
    r.render(this.finalScene, this.orthoCam);
    r.toneMapping = prevTM;
  }

  destroy() {
    this.sceneRT.dispose();
    this.bloomRT1.dispose();
    this.bloomRT2.dispose();
    this.lumRT.dispose();
    this.adaptRT.forEach((t) => t.dispose());
    this.lumMat.dispose();
    this.adaptMat.dispose();
    this.quadGeo.dispose();
    this.bloomHMat.dispose();
    this.bloomVMat.dispose();
    this.finalMat.dispose();
  }
}