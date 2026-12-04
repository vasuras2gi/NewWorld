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
        varying vec3 vDir;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uTopColor, pow(h, 0.55));

          // Sun disc & soft atmospheric corona
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          float sunHalo = pow(sunDot, 16.0) * 0.45 * uSunStrength;
          float sunDisc = smoothstep(0.9972, 0.9992, sunDot) * 1.8 * uSunStrength;
          sky += uSunColor * (sunHalo + sunDisc);

          // Procedural crisp night stars above horizon
          if (uStarFactor > 0.05 && d.y > 0.08) {
            vec3 cell = floor(d * 180.0);
            float n = hash(cell);
            if (n > 0.9945) {
              float twinkle = smoothstep(0.9945, 0.9995, n);
              sky += vec3(0.88, 0.93, 1.0) * twinkle * uStarFactor * smoothstep(0.08, 0.3, d.y);
            }
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(260, 20, 14), mat);
    this.mesh.frustumCulled = false;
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
  }

  destroy() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}