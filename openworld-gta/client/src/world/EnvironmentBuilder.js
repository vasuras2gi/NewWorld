import * as THREE from 'three';

export function buildCityEnvironmentMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Gradient sky dome + warm sun highlight + dark city horizon band for realistic car/glass reflections
  const skyGeo = new THREE.SphereGeometry(40, 16, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      void main() {
        float y = vPos.y;
        vec3 col = y > 0.0
          ? mix(vec3(0.86, 0.87, 0.87), vec3(0.41, 0.49, 0.60), pow(y, 0.6))
          : mix(vec3(0.38, 0.35, 0.31), vec3(0.20, 0.18, 0.155), pow(-y, 0.5));
        float sun = pow(max(dot(vPos, normalize(vec3(0.5, 0.65, 0.4))), 0.0), 24.0);
        col += vec3(2.2, 2.0, 1.7) * sun;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  envScene.add(skyMesh);

  // Bright overhead bounce cards so car hoods & roofs get sleek studio-like specular streaks!
  const cardGeo = new THREE.PlaneGeometry(18, 8);
  const cardMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const c1 = new THREE.Mesh(cardGeo, cardMat);
  c1.position.set(16, 18, 12);
  c1.lookAt(0, 0, 0);
  const c2 = new THREE.Mesh(cardGeo, cardMat);
  c2.position.set(-18, 14, -14);
  c2.lookAt(0, 0, 0);
  envScene.add(c1, c2);

  const envRT = pmrem.fromScene(envScene, 0.04);
  skyGeo.dispose();
  skyMat.dispose();
  cardGeo.dispose();
  cardMat.dispose();
  pmrem.dispose();

  return envRT;
}