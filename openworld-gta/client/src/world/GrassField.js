// Real blades of grass around the camera. The lawns of the city are a painted ground; within ~17 m a ring of instanced
// tufts stands on it. The tufts sit in a grid that wraps around: when the camera moves on, the row left behind is put down
// again in front. Nothing is allocated while playing, and only a few tufts are placed per frame.
import * as THREE from 'three';
import { chainCompile } from '../engine/GfxShared.js';
import { GLSL_NZ } from '../engine/NoiseTex.js';

export const STEP = 0.36, N = 96, RADIUS = (N * STEP) / 2; // 96 x 96 tufts
const BUDGET = 170; // tufts placed per frame
const hash = (x, z, k) => { let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(k, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** The world cell that slot i of a wrapping row holds while the camera is in cell c. */
export const wrapCell = (i, c) => { const lo = c - N / 2; return lo + ((((i - lo) % N) + N) % N); };
export const isGrass = (r, g, b) => g > r * 1.08 && g > b * 1.15;

function tuft() { // blades as single tapering triangles: no transparent texture, no overdraw
  const pos = [], bend = [], n = 12;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, r = 0.04 + 0.17 * Math.sqrt((i + 0.5) / n), x = Math.cos(a) * r, z = Math.sin(a) * r;
    const t = a * 1.7 + i, wx = Math.cos(t) * 0.0085, wz = Math.sin(t) * 0.0085, h = 0.55 + 0.45 * hash(i, 3, 1), lean = 0.10 + 0.22 * hash(i, 5, 2);
    pos.push(x - wx, 0, z - wz, x + wx, 0, z + wz, x + Math.cos(t + 1.4) * lean * h * 0.5, h, z + Math.sin(t + 1.4) * lean * h * 0.5);
    bend.push(-wx, -wz, wx, wz, 0, 0);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aWide', new THREE.Float32BufferAttribute(bend, 2)); // from the middle of the blade to this corner
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

export class GrassField {
  constructor(scene, cm) {
    this.cm = cm;
    const geo = tuft(), count = N * N;
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage); // x y z height (0 = none)
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage); // ground colour, turn
    geo.setAttribute('aPlace', this.place); geo.setAttribute('aTint', this.tint);
    geo.instanceCount = count;
    this.cell = new Int32Array(count * 2).fill(0x7fffffff); // which world cell every slot shows
    this.todo = []; this.cx = this.cz = NaN; this.retry = 0;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.8 });
    this.fade = { value: RADIUS };
    chainCompile(mat, 'grassField1', (sh) => {
      sh.uniforms.uGrassR = this.fade;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 aPlace, aTint; attribute vec2 aWide;
          uniform float uGTime, uGWind, uGrassR;
          varying vec4 vGr; varying vec2 vRoot;`)
        .replace('#include <begin_vertex>', `
          float gD = distance(aPlace.xyz, cameraPosition);
          float gK = aPlace.w * (1.0 - smoothstep(uGrassR * 0.62, uGrassR * 0.97, gD)); // sinks into the lawn with distance
          float gT = position.y, cT = cos(aTint.w), sT = sin(aTint.w);
          vec2 gP = position.xz + aWide * min(gD * 0.22, 2.4); // never thinner than a pixel
          gP = vec2(gP.x * cT - gP.y * sT, gP.x * sT + gP.y * cT);
          float gS = uGTime * 1.9 + aPlace.x * 0.55 + aPlace.z * 0.43;
          vec2 gW = vec2(sin(gS) + 0.4 * sin(gS * 2.3 + gT), cos(gS * 0.8)) * gT * gT * (0.03 + 0.14 * uGWind);
          vec3 transformed = vec3(aPlace.x + gP.x + gW.x * gK * 3.0, aPlace.y - 0.015 + gT * gK, aPlace.z + gP.y + gW.y * gK * 3.0);
          if (gK < 0.012) transformed = vec3(aPlace.x, -900.0, aPlace.z);
          vGr = vec4(aTint.rgb, gT); vRoot = aPlace.xz;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec4 vGr; varying vec2 vRoot;\n${GLSL_NZ}`)
        .replace('#include <color_fragment>', `
          // the same pigments as the painted lawn below (ChunkManager: groundDetail), so the edge of the field is not seen
          vec3 gC = vGr.rgb;
          float gL = dot(gC, vec3(0.2126, 0.7152, 0.0722));
          gC = mix(vec3(gL), gC, 0.66) * vec3(0.76, 0.79, 0.68);
          vec4 g0 = nz(vRoot * 0.05), g1 = nz(vRoot * 1.1);
          float straw = smoothstep(0.48, 0.73, 0.55 * g0.g + 0.45 * g1.b);
          gC *= mix(vec3(0.84, 0.88, 0.82), vec3(1.12, 1.07, 0.96), g0.b) * mix(vec3(0.73, 0.86, 0.82), vec3(1.42, 1.10, 0.81), straw);
          diffuseColor.rgb = gC * mix(0.34, 1.30, vGr.a * vGr.a * 0.45 + vGr.a * 0.55);`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); // lit like the lawn, no dark backs`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float gB = pow(max(dot(-normalize(vViewPosition), uGSunV), 0.0), 4.0); // low sun through the blades
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.1, 1.15, 0.5) * uGSunCol * (gB * 0.5 * vGr.a * uGSunI * uGDay);`);
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.name = 'grassField'; this.mesh.matrixAutoUpdate = false;
    scene.add(this.mesh);
  }

  /** Puts one tuft down; false when its piece of the world is not loaded yet. */
  _put(s, ix, iz) {
    const P = this.place.array, T = this.tint.array, o = s * 4, cm = this.cm;
    this.cell[s * 2] = ix; this.cell[s * 2 + 1] = iz;
    P[o + 3] = 0;
    const x = (ix + hash(ix, iz, 1)) * STEP, z = (iz + hash(ix, iz, 2)) * STEP;
    const y = cm.ground.lawn(x, z, T, o);
    if (y === undefined) return false;
    if (y === null || !isGrass(T[o], T[o + 1], T[o + 2])) return true;
    const rn = cm.roadNetwork;
    if (rn.getSurfaceHeight(x, z, y + 0.6) > y + 0.012 || cm.resolveCollision(x, z, 0.12, y + 0.3).hit) return true;
    P[o] = x; P[o + 1] = y; P[o + 2] = z;
    P[o + 3] = 0.10 + 0.13 * hash(ix, iz, 3) + 0.10 * hash(ix >> 3, iz >> 3, 4);
    T[o + 3] = hash(ix, iz, 5) * 6.283;
    return true;
  }

  update(camera, dt, on) {
    this.mesh.visible = on;
    if (!on) return;
    const cx = Math.floor(camera.x / STEP), cz = Math.floor(camera.z / STEP), C = this.cell;
    this.retry -= dt;
    if (cx !== this.cx || cz !== this.cz || this.retry <= 0) {
      this.cx = cx; this.cz = cz; this.todo.length = 0;
      if (this.retry <= 0) this.retry = 1.5;
      for (let j = 0; j < N; j++) { const iz = wrapCell(j, cz); for (let i = 0; i < N; i++) { const s = j * N + i; if (C[s * 2] !== wrapCell(i, cx) || C[s * 2 + 1] !== iz) this.todo.push(s); } }
    }
    if (!this.todo.length) return;
    for (let k = Math.min(BUDGET, this.todo.length); k > 0; k--) {
      const s = this.todo.pop();
      if (!this._put(s, wrapCell(s % N, cx), wrapCell((s / N) | 0, cz))) C[s * 2] = 0x7fffffff; // asked again later
    }
    this.place.needsUpdate = this.tint.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
