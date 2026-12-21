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

    this.sceneRT = new THREE.WebGLRenderTarget(w, h, rtOpts);
    this.bloomRT1 = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), rtOpts);
    this.bloomRT2 = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), rtOpts);

    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const baseVert = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;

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
      },
      vertexShader: baseVert,
      fragmentShader: `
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
          col += bloom * (uBloomStrength + uNight * 0.32);

          // Exposure + ACES Filmic Tone Mapping
          col = acesFilm(col * uExposure);

          // Cinematic S-Curve Contrast & Vibrance (eliminates washed-out grey!)
          col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(luma), col, 1.18);

          // Warm Golden Highlights / Cool Urban Shadows (GTA V Split-Tone)
          vec3 shadowTint = mix(vec3(0.95, 0.98, 1.05), vec3(0.88, 0.94, 1.10), uNight);
          vec3 highTint = mix(vec3(1.04, 1.01, 0.95), vec3(1.02, 0.98, 0.92), uNight);
          col *= mix(shadowTint, highTint, smoothstep(0.15, 0.85, luma));

          // Soft Cinematic Vignette
          float vig = smoothstep(0.92, 0.32, dist);
          col *= mix(0.76, 1.0, vig);

          // fine film grain (strongest in the dark) + gentle shadow lift for a filmic look
          float gr = fract(sin(dot(vUv * 1000.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          col += gr * (0.018 + uNight * 0.012);
          col = max(col, vec3(0.012, 0.014, 0.02));

          // sRGB Gamma Encode
          col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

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
  }

  render({ damageFlash = 0, speedRatio = 0, nightFactor = 0 } = {}) {
    const r = this.renderer;
    const prevTM = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;

    // 1. Render 3D World to HDR Buffer
    r.setRenderTarget(this.sceneRT);
    r.render(this.scene, this.camera);

    // 2. Half-Res Bloom Pass H & V
    r.setRenderTarget(this.bloomRT1);
    r.render(this.bloomHScene, this.orthoCam);
    r.setRenderTarget(this.bloomRT2);
    r.render(this.bloomVScene, this.orthoCam);

    // 3. Final Graded Output to Screen
    this.finalMat.uniforms.uChroma.value = damageFlash * 0.018 + Math.max(0, speedRatio - 0.75) * 0.004;
    this.finalMat.uniforms.uNight.value = nightFactor;
    this.finalMat.uniforms.uSpeed.value = Math.max(0, speedRatio - 0.7) * 0.9;
    this.finalMat.uniforms.uTime.value = (performance.now() % 10000) * 0.001;

    r.setRenderTarget(null);
    r.render(this.finalScene, this.orthoCam);
    r.toneMapping = prevTM;
  }

  destroy() {
    this.sceneRT.dispose();
    this.bloomRT1.dispose();
    this.bloomRT2.dispose();
    this.quadGeo.dispose();
    this.bloomHMat.dispose();
    this.bloomVMat.dispose();
    this.finalMat.dispose();
  }
}