import * as THREE from 'three';
import { chainCompile, addWorldPos, GFX } from '../engine/GfxShared';

// Grass without image files (trees and shrubs: Trees.js):
//  - grass material: alpha-tested crossed quads with a painted blade-clump texture, swaying in the wind

function grassTexture() {
  const W = 128, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  let seed = 777;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 46; i++) {
    const bx = 8 + rnd() * (W - 16);
    const h = H * (0.45 + rnd() * 0.55);
    const lean = (rnd() - 0.5) * 34;
    const w = 2.2 + rnd() * 3.2;
    const v = 0.55 + rnd() * 0.45;
    const grad = g.createLinearGradient(0, H, 0, H - h);
    grad.addColorStop(0, `rgb(${Math.floor(60 * v)},${Math.floor(110 * v)},${Math.floor(38 * v)})`);
    grad.addColorStop(0.6, `rgb(${Math.floor(120 * v)},${Math.floor(178 * v)},${Math.floor(62 * v)})`);
    grad.addColorStop(1, `rgb(${Math.floor(190 * v)},${Math.floor(220 * v)},${Math.floor(110 * v)})`);
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(bx - w, H);
    g.quadraticCurveTo(bx - w * 0.4 + lean * 0.3, H - h * 0.55, bx + lean, H - h);
    g.quadraticCurveTo(bx + w * 0.4 + lean * 0.3, H - h * 0.55, bx + w, H);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function createFoliageMaterials() {
  // ---------------- grass tufts ----------------
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTexture(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, metalness: 0.0,
  });
  chainCompile(grassMat, 'grassTex1', (shader) => {
    addWorldPos(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uGTime; uniform float uGWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 wp0 = (modelMatrix * vec4(position, 1.0)).xyz;
          float amt = uv.y;               // 0 at the root .. 1 at the tip
          float ph = wp0.x * 0.7 + wp0.z * 0.6;
          float s = sin(uGTime * 2.1 + ph) * 0.5 + sin(uGTime * 3.7 + ph * 1.9) * 0.3;
          transformed.x += s * amt * amt * (0.10 + uGWind * 0.22);
          transformed.z += cos(uGTime * 1.7 + ph) * amt * amt * (0.07 + uGWind * 0.15);
        }`
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
      // light the tufts like the ground they grow from (no dark back faces)
      normal = normalize((viewMatrix * vec4(normalize(vec3(0.0, 1.0, 0.0) + normal * 0.0 + vec3(0.0)), 0.0)).xyz);`
    ).replace(
      '#include <alphatest_fragment>',
      `// dither the tufts away with distance instead of popping
      float gsFade = 1.0 - smoothstep(38.0, 70.0, distance(gWP, cameraPosition));
      float gsDither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      if (gsFade < gsDither) discard;
      #include <alphatest_fragment>`
    );
  });
  return { grassMat };
}

// crossed-quad tuft: two quads at 90 degrees, uv.y = 0 at the root
let _tuft = null;
export function tuftGeometry() {
  if (_tuft) return _tuft;
  const g = new THREE.BufferGeometry();
  const pos = [], uv = [], nor = [], idx = [];
  const quad = (ang) => {
    const base = pos.length / 3;
    const dx = Math.cos(ang) * 0.5, dz = Math.sin(ang) * 0.5;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, 1, dz, -dx, 1, -dz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let i = 0; i < 4; i++) nor.push(0, 1, 0); // shade like the ground: no dark undersides
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  quad(0.2); quad(0.2 + Math.PI / 3); quad(0.2 + (2 * Math.PI) / 3);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  _tuft = g;
  return g;
}
