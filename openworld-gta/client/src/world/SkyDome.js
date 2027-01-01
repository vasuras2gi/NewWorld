import * as THREE from 'three';

export class SkyDome {
  constructor(scene) {
    this.scene = scene;
    this.uniforms = {
      uTopColor: { value: new THREE.Color(0x2563eb) },
      uHorizonColor: { value: new THREE.Color(0xbce0fd) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4d6) },
      uSunStrength: { value: 1.0 },
      uStarFactor: { value: 0.0 },
      uTime: { value: 0.0 },
      uCloud: { value: 0.35 }, // 0 clear .. 1 overcast
      uDeck: { value: new THREE.Vector3(0, 0, 0) }, // closed grey cloud deck: how closed, how dark (rain, storm), how far up the fog reaches
      uFlash: { value: 0 },
      uStrike: { value: new THREE.Vector3(0, -1, 0) },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunStrength;
        uniform float uStarFactor;
        uniform float uTime;
        uniform float uCloud;
        uniform vec3 uDeck;
        uniform float uFlash;
        uniform vec3 uStrike;
        varying vec3 vDir;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), u.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * n2(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
          return v;
        }

        // Piecewise linear displacement gives a kinked channel that stays
        // fixed in world space throughout a strike, including when turning.
        float zig(float t, float seed) {
          float i = floor(t);
          return mix(h2(vec2(i, seed)), h2(vec2(i + 1.0, seed)), fract(t)) - 0.5;
        }
        float pathX(float h) {
          return 0.118 * zig(h * 9.0, uStrike.z) + 0.038 * zig(h * 41.0, uStrike.z + 3.0)
               + 0.012 * zig(h * 163.0, uStrike.z + 7.0);
        }
        void main() {
          vec3 d = normalize(vDir);
          vec3 sd = normalize(uSunDir);
          float h = clamp(d.y, 0.0, 1.0);
          float day = clamp(sd.y * 3.0 + 0.3, 0.0, 1.0);          // 0 night .. 1 day
          float golden = clamp(1.0 - abs(sd.y) * 4.0, 0.0, 1.0);   // sun close to the horizon

          vec3 sky = mix(uHorizonColor, uTopColor, mix(pow(h, 0.5), 1.0 - exp(-h * 7.0), golden)); // low sun: the glow stays near the horizon, blue above
          // warm band on the horizon on the sun's side at sunrise / sunset
          float toward = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sd.x, 0.0, sd.z) + 1e-4)), 0.0);
          float band = exp(-h * 7.0) * (0.35 + 0.65 * pow(toward, 3.0));
          sky = mix(sky, vec3(1.0, 0.52, 0.26), band * golden * 0.62);
          // below the horizon: dark haze instead of a mirrored sky
          if (d.y < 0.0) sky = mix(uHorizonColor * 0.55, uHorizonColor, exp(d.y * 9.0));

          // sun disc, corona and a wide forward-scatter glow
          float sunDot = max(dot(d, sd), 0.0);
          sky += uSunColor * (pow(sunDot, 16.0) * 0.45 + pow(sunDot, 4.0) * 0.08 * (0.6 + golden)) * uSunStrength;
          sky += uSunColor * smoothstep(0.9972, 0.9992, sunDot) * 1.8 * uSunStrength;

          // moon: opposite the sun, only at night
          vec3 md = normalize(-sd + vec3(0.25, 0.0, 0.15));
          float moonDot = max(dot(d, md), 0.0);
          float night = 1.0 - day;
          sky += vec3(0.85, 0.9, 1.0) * (smoothstep(0.9988, 0.9994, moonDot) * 1.2 + pow(moonDot, 60.0) * 0.18) * night;

          // stars, twinkling, hidden by clouds
          float stars = 0.0;
          if (uStarFactor > 0.05 && d.y > 0.05) {
            vec3 cell = floor(d * 220.0);
            float n = hash(cell);
            if (n > 0.993) {
              float tw = 0.6 + 0.4 * sin(uTime * (2.0 + n * 9.0) + n * 40.0);
              stars = smoothstep(0.993, 0.9995, n) * tw * uStarFactor * smoothstep(0.05, 0.3, d.y);
            }
          }

          // drifting cloud layer (projected on a dome so it converges at the horizon)
          float cov = 0.0;
          if (d.y > 0.01 && uCloud > -1.0) {
            vec2 uv = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
            float c = fbm(uv);
            cov = smoothstep(0.52 - uCloud * 0.25, 0.86, c) * smoothstep(0.01, 0.18, d.y);
            // lit from the side of the sun: compare the thickness here with a step towards it
            vec2 ld = normalize(sd.xz + 1e-4) * 0.22;
            float toSun = n2(uv + ld) * 0.6 + n2((uv + ld) * 2.03 + vec2(1.7, 9.2)) * 0.3, here = n2(uv) * 0.6 + n2(uv * 2.03 + vec2(1.7, 9.2)) * 0.3;
            float shade = clamp(0.62 + (here - toSun) * 1.5 - smoothstep(0.62, 0.95, c) * 0.35 + (n2(uv * 6.3 + 4.0) - 0.5) * 0.22, 0.0, 1.0);
            vec3 lit = mix(vec3(1.0), vec3(1.0, 0.68, 0.45), golden * 0.85) * (0.75 + 0.35 * day);
            vec3 dark = mix(uHorizonColor * 0.75, vec3(0.32, 0.34, 0.42), 0.5) * (0.35 + 0.65 * day);
            vec3 cloudCol = mix(dark, lit, smoothstep(0.3, 0.8, shade) * 0.8 + 0.2);
            cloudCol += uSunColor * pow(sunDot, 8.0) * 0.6 * uSunStrength; // silver lining toward the sun
            cloudCol = mix(cloudCol, vec3(0.06, 0.07, 0.1), night * 0.85);
            sky = mix(sky, cloudCol, cov * 0.85);
          }
          // rain and storm: the sky closes into a heavy grey deck with darker bellies, no blue and no sun left
          if (uDeck.x > 0.01 && d.y > 0.0) {
            vec2 q = d.xz / (d.y + 0.2) * 1.1 + vec2(uTime * 0.011, uTime * 0.004);
            float b = fbm(q + fbm(q * 0.7) * 0.9), belly = smoothstep(0.25, 0.72, b);
            vec3 deck = mix(vec3(0.46, 0.49, 0.53), vec3(0.13, 0.15, 0.175), uDeck.y) * mix(0.62, 1.3, belly) * mix(0.07, 1.0, day);
            deck = mix(deck, vec3(0.34, 0.24, 0.19) * (1.0 - uDeck.y * 0.6), golden * 0.35);
            deck += uFlash * vec3(0.19, 0.22, 0.31) * (0.35 + belly * 0.65);
            sky = mix(sky, mix(uHorizonColor, deck, smoothstep(uDeck.z * 0.35, 0.22 + uDeck.z * 1.6, d.y)), uDeck.x);
          }
          sky += vec3(0.88, 0.93, 1.0) * stars * (1.0 - cov) * (1.0 - uDeck.x);
          if (uFlash > 0.002 && d.y > 0.0 && dot(d.xz, uStrike.xy) > 0.5) {
            float x = dot(d.xz, vec2(-uStrike.y, uStrike.x));
            float halo = exp(-14.0 * (x*x + (h-0.48)*(h-0.48)));
            float bolt = 0.0;
            if (abs(x) < 0.25 && h < 0.68) {
              float dist = abs(x - pathX(h));
              bolt = 3.6 * exp(-550.0 * dist) + 0.68 * exp(-76.0 * dist);
              for (int i = 0; i < 2; i++) {
                float side = i == 0 ? -1.0 : 1.0;
                float joinH = i == 0 ? 0.48 : 0.33;
                float len = joinH - h;
                if (len > 0.0 && len < 0.205) {
                  float branch = pathX(joinH) + len * (side * 0.56 + zig(h * 49.0, uStrike.z) * 0.25);
                  bolt += 1.9 * exp(-720.0 * abs(x - branch)) * (1.0 - len / 0.205);
                }
              }
            }
            float fade = smoothstep(0.01, 0.11, h) * (1.0 - smoothstep(0.46, 0.66, h));
            sky += vec3(0.64, 0.78, 1.0) * (halo * uFlash * 1.3 + bolt * fade * sqrt(uFlash));
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(260, 20, 14), mat);
    this.mesh.frustumCulled = false;
    this.mesh.userData.inReflections = true; // engine/ReflectionCube.js
    this.scene.add(this.mesh);
  }

  update(centerPos, { topColor, horizonColor, sunDir, sunColor, sunStrength, starFactor }) {
    this.mesh.position.set(centerPos.x, centerPos.y, centerPos.z);
    this.uniforms.uTopColor.value.copy(topColor);
    this.uniforms.uHorizonColor.value.copy(horizonColor);
    this.uniforms.uSunDir.value.copy(sunDir).normalize();
    this.uniforms.uSunColor.value.copy(sunColor);
    this.uniforms.uSunStrength.value = sunStrength;
    this.uniforms.uStarFactor.value = starFactor;
    this.uniforms.uTime.value = performance.now() / 1000;
  }

  setCloudCover(v) { this.uniforms.uCloud.value = v; }
  setDeck(closed, dark, fog, flash) { this.uniforms.uDeck.value.set(closed, dark, fog); this.uniforms.uFlash.value = flash; }

  destroy() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
