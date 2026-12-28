// =====================================================================================
//  WaterSurface — one shader for the sea, rivers and the lake.
//   * depth: the terrain height is baked once into a 256x256 half-float texture, so every water pixel
//     knows how deep it is -> shallows turn turquoise and see-through, deep water goes navy, foam lines
//     run along every shore, caustics only play over shallow beds
//   * waves: three octaves of analytic-derivative noise give the normal (normal mapping with no texture),
//     scaled down with distance (no shimmer) and up with wind / rain
//   * fresnel: Schlick; reflectance rises toward the horizon, you see the bed when looking straight down
//   * reflection: a procedural sky (gradient + sun) everywhere, plus a real planar reflection (mirrored
//     camera into a small half-float target, oblique near-plane clip) on HIGH when water is nearby
//   * sun glitter, tone mapping, colour space and fog use the standard three chunks
// =====================================================================================
import * as THREE from "three";
import { getTerrainHeight, WORLD_BOUNDS } from "./Terrain";
import { GFX, GLSL_NOISE, GLSL_UNIFORMS } from "../engine/GfxShared";

const HALF = WORLD_BOUNDS.halfSize + 100; // the height texture covers -HALF..+HALF
const TEX_N = 256;

// ------------------------------------------------------------------ terrain height field
class WaterField {
  constructor() {
    const n = TEX_N;
    this.n = n;
    this.heights = new Float32Array(n * n);
    const half = new Uint16Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = -HALF + ((i + 0.5) / n) * 2 * HALF;
        const z = -HALF + ((j + 0.5) / n) * 2 * HALF;
        const h = getTerrainHeight(x, z);
        this.heights[j * n + i] = h;
        half[j * n + i] = THREE.DataUtils.toHalfFloat(h);
      }
    }
    this.tex = new THREE.DataTexture(half, n, n, THREE.RedFormat, THREE.HalfFloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.needsUpdate = true;
  }
  heightAt(x, z) {
    const n = this.n;
    const i = Math.floor(((x + HALF) / (2 * HALF)) * n), j = Math.floor(((z + HALF) / (2 * HALF)) * n);
    if (i < 0 || j < 0 || i >= n || j >= n) return -50;
    return this.heights[j * n + i];
  }
  // is there sea (terrain below `level`) within `r` metres of (x,z)? Cheap ring scan on the baked grid.
  seaNear(x, z, level, r) {
    const cell = (2 * HALF) / this.n;
    const k = Math.ceil(r / cell);
    const ci = Math.floor(((x + HALF) / (2 * HALF)) * this.n), cj = Math.floor(((z + HALF) / (2 * HALF)) * this.n);
    for (let dj = -k; dj <= k; dj += 2) for (let di = -k; di <= k; di += 2) {
      const i = ci + di, j = cj + dj;
      if (i < 0 || j < 0 || i >= this.n || j >= this.n) return true; // beyond the island is open sea
      if (this.heights[j * this.n + i] < level) return true;
    }
    return false;
  }
}

let _field = null;
export function getWaterField() {
  return _field || (_field = new WaterField());
}

// ------------------------------------------------------------------ shared uniforms (every water material points at these)
const SHARED = {
  tHeight: { value: null },
  uHalf: { value: HALF },
  tRefl: { value: null },
  uTexMat: { value: new THREE.Matrix4() },
};
const registry = []; // { mat, level }

const VERT = `
  varying vec3 vWP;
  #include <common>
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWP = wp.xyz;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAG = `
  uniform sampler2D tHeight, tRefl;
  uniform float uHalf, uWaterY, uReflOn;
  uniform vec2 uFlow;
  uniform vec3 uDeepCol, uShallowCol;
  uniform mat4 uTexMat;
  ${GLSL_UNIFORMS}
  varying vec3 vWP;
  #include <common>
  #include <fog_pars_fragment>
  ${GLSL_NOISE}

  // ridged, domain-warped noise: the bright network of light a rippled surface focuses on the bed
  float caustic(vec2 p, float t) {
    vec2 q = p * 0.55;
    float a = 0.0;
    for (int i = 0; i < 2; i++) {
      float s = float(i) * 2.0 - 1.0;
      vec2 w = vec2(gNoise(q * 1.7 + t * 0.25 * s), gNoise(q * 1.7 + 5.2 - t * 0.2));
      vec2 uv = q * (1.0 + 0.6 * float(i)) + w * 1.4 + vec2(t * 0.12 * s, 0.0);
      float n = gNoise(uv * 2.3);
      a += pow(1.0 - abs(n * 2.0 - 1.0), 7.0);
    }
    return a * 0.9;
  }

  vec3 skyCol(vec3 r) {
    float up = clamp(r.y, 0.0, 1.0);
    vec3 c = mix(uGSkyHor, uGSkyTop, pow(up, 0.55));
    float sd = clamp(dot(r, uGSunW), 0.0, 1.0);
    c += uGSunCol * (pow(sd, 6.0) * 0.12 + pow(sd, 220.0) * 6.0) * uGSunI;
    return c * (0.25 + 0.75 * uGDay);
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWP);
    float camD = distance(cameraPosition, vWP);
    vec2 hUv = (vWP.xz + uHalf) / (2.0 * uHalf);
    float bed = (hUv.x < 0.0 || hUv.y < 0.0 || hUv.x > 1.0 || hUv.y > 1.0) ? -50.0 : texture2D(tHeight, hUv).r;
    float depth = max(uWaterY - bed, 0.0);
    float t = uGTime;
    vec2 p = vWP.xz;

    // --- wave normal: 3 octaves, slopes from the noise derivatives
    float farFade = 1.0 - smoothstep(60.0, 300.0, camD) * 0.85;
    float amp = (0.26 + uGWind * 0.26 + uGRain * 0.28) * farFade;
    vec3 n1 = gNoiseD(p * 0.21 + uFlow * t * 0.40 + vec2(t * 0.03, 0.0));
    vec3 n2 = gNoiseD(p * 0.58 - uFlow * t * 0.55 + vec2(0.0, t * 0.05) + 7.3);
    vec3 n3 = gNoiseD(p * 1.70 + uFlow * t * 0.85 + 3.1);
    vec2 g = n1.yz * 0.21 + n2.yz * 0.27 + n3.yz * 0.22 * step(0.5, uGQ);
    vec3 N = normalize(vec3(-g.x * amp, 1.0, -g.y * amp));

    // --- fresnel (Schlick), floor so even a top-down view keeps a little sheen
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

    // --- reflection: procedural sky, or the real planar reflection when available
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 refl = skyCol(R);
    if (uReflOn > 0.5) {
      vec4 rc = uTexMat * vec4(vWP, 1.0);
      vec2 ruv = clamp(rc.xy / rc.w + N.xz * 0.016, 0.003, 0.997);
      refl = mix(refl, texture2D(tRefl, ruv).rgb, 0.92);
    }
    vec3 spec = uGSunCol * pow(clamp(dot(R, uGSunW), 0.0, 1.0), 700.0) * 12.0 * uGSunI;

    // --- body colour and opacity from depth
    float k = 1.0 - exp(-depth * 0.32);
    vec3 body = mix(uShallowCol, uDeepCol, k);
    float lit = 0.14 + 0.86 * uGDay * (0.55 + 0.45 * uGSunI);
    body *= lit;
    float alpha = mix(0.30, 0.94, 1.0 - exp(-depth * 0.85));
    alpha *= smoothstep(-0.02, 0.22, depth + 0.02);

    // --- caustics: light focused onto the bed, seen through shallow water
    float shallowW = smoothstep(4.5, 0.2, depth) * smoothstep(0.0, 0.25, depth);
    float cau = caustic(p, t) * shallowW * uGSunI * uGCaustic;
    vec3 col = body + cau * uGSunCol * 0.85 / max(alpha, 0.2);

    col = mix(col, refl, F);
    col += spec;

    // --- foam: shoreline bands drifting in, plus whitecaps in wind / rain
    float nse = gNoise(p * 0.9 + t * 0.2);
    float shore = smoothstep(0.30, 0.0, depth + (nse - 0.5) * 0.35);
    float bands = 0.5 + 0.5 * sin(depth * 9.0 - t * 1.4 + nse * 5.0);
    float foam = shore * (0.25 + 0.75 * bands) * 0.85;
    foam += smoothstep(0.78, 1.0, gNoise(p * 0.45 + t * 0.35)) * (uGWind * 0.18 + uGRain * 0.2) * step(1.0, depth);
    foam *= 1.0 - smoothstep(60.0, 180.0, camD) * 0.75;
    col = mix(col, vec3(0.93, 0.97, 1.0) * (0.3 + 0.7 * lit), clamp(foam, 0.0, 1.0));

    gl_FragColor = vec4(col, clamp(alpha + F * 0.55 + foam * 0.85, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/**
 * level: world Y of this body of water; flow: drift direction of the ripples (rivers run along an axis).
 * The material is registered so the planar-reflection pass can switch it off while it renders.
 */
export function createWaterMaterial({ level, flow = [0, 0], deep = 0x07304f, shallow = 0x2fa6a0 }) {
  const field = getWaterField();
  SHARED.tHeight.value = field.tex;
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
  Object.assign(uniforms, GFX.u, SHARED, {
    uWaterY: { value: level },
    uFlow: { value: new THREE.Vector2(flow[0], flow[1]) },
    uDeepCol: { value: new THREE.Color(deep) },
    uShallowCol: { value: new THREE.Color(shallow) },
    uReflOn: { value: 0 },
  });
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  mat.customProgramCacheKey = () => "waterSurface1";
  registry.push({ mat, level });
  return mat;
}

// ------------------------------------------------------------------ planar reflection
// Mirrors the camera in the water plane and renders the scene into a small half-float target.
// Cost control: HIGH only, only when water is within reach of the camera, every 2nd frame, a short far plane,
// 40% of the screen resolution (the wave normals blur it anyway), no shadow-map redraw.
export class WaterReflection {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.cam = new THREE.PerspectiveCamera();
    this.rt = null;
    this.frame = 0;
    this.activeLevel = null;
    this.sources = []; // { near(x,z) -> distance to this water, level }
    this._tmp = { n: new THREE.Vector3(0, 1, 0), plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4(), look: new THREE.Vector3(), tgt: new THREE.Vector3(), rot: new THREE.Matrix4() };
    this._seaCheckT = 0;
    this._seaNear = false;
    this.stats = { renders: 0, skipped: 0 };
  }

  ensureTarget(w, h) {
    const tw = Math.max(256, Math.min(1024, Math.round(w * 0.4))), th = Math.max(144, Math.min(576, Math.round(h * 0.4)));
    if (!this.rt || this.rt.width !== tw || this.rt.height !== th) {
      this.rt?.dispose();
      this.rt = new THREE.WebGLRenderTarget(tw, th, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
      this.rt.texture.generateMipmaps = false;
      SHARED.tRefl.value = this.rt.texture;
    }
  }

  // which water level (if any) is worth reflecting for a camera at (x,y,z)
  pickLevel(x, y, z) {
    let best = null, bd = 150;
    for (const s of this.sources) {
      const d = s.distance(x, z);
      if (d < bd && y > s.level + 0.3) { bd = d; best = s.level; }
    }
    return best;
  }

  setActive(level) {
    this.activeLevel = level;
    for (const r of registry) r.mat.uniforms.uReflOn.value = level !== null && Math.abs(r.level - level) < 0.01 ? 1 : 0;
  }

  /** @returns true when the reflection texture was refreshed this frame */
  render(camera, enabled, fps = 60, every = 0) {
    if (!enabled) { if (this.activeLevel !== null) this.setActive(null); return false; }
    const p = camera.position;
    let level = this.pickLevel(p.x, p.y, p.z);
    // looking above the horizon by more than half the field of view: the water plane is not on screen at all
    if (level !== null) {
      camera.getWorldDirection(this._dir || (this._dir = new THREE.Vector3()));
      if (this._dir.y > Math.sin(THREE.MathUtils.degToRad(camera.fov * 0.5))) level = null;
    }
    if (level === null) { if (this.activeLevel !== null) this.setActive(null); this.stats.skipped++; return false; }
    if (level !== this.activeLevel) this.setActive(level);
    // refresh every 2nd frame, every 3rd when the frame rate is already struggling (the texture matrix is kept)
    if (this.rt && (this.frame++ % (every || (fps < 45 ? 3 : 2))) !== 0) return false;

    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    this.ensureTarget(size.x, size.y);
    const T = this._tmp, cam = this.cam;

    // mirrored camera
    cam.fov = camera.fov;
    cam.aspect = camera.aspect;
    cam.near = camera.near;
    cam.far = Math.min(camera.far, 170);
    cam.position.set(p.x, 2 * level - p.y, p.z);
    T.rot.extractRotation(camera.matrixWorld);
    T.look.set(0, 0, -1).applyMatrix4(T.rot).add(p);
    T.tgt.set(T.look.x, 2 * level - T.look.y, T.look.z);
    cam.up.set(0, 1, 0).applyMatrix4(T.rot);
    cam.up.y = -cam.up.y;
    cam.lookAt(T.tgt);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    // texture matrix (before the oblique clip modifies the projection)
    const tm = SHARED.uTexMat.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(cam.projectionMatrix);
    tm.multiply(cam.matrixWorldInverse);

    // oblique near-plane: everything below the water plane is clipped without touching any shader
    T.plane.setFromNormalAndCoplanarPoint(T.n, new THREE.Vector3(0, level, 0));
    T.plane.applyMatrix4(cam.matrixWorldInverse);
    T.clip.set(T.plane.normal.x, T.plane.normal.y, T.plane.normal.z, T.plane.constant);
    const pm = cam.projectionMatrix;
    T.q.x = (Math.sign(T.clip.x) + pm.elements[8]) / pm.elements[0];
    T.q.y = (Math.sign(T.clip.y) + pm.elements[9]) / pm.elements[5];
    T.q.z = -1.0;
    T.q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    T.clip.multiplyScalar(2.0 / T.clip.dot(T.q));
    pm.elements[2] = T.clip.x;
    pm.elements[6] = T.clip.y;
    pm.elements[10] = T.clip.z + 1.0 - 0.003;
    pm.elements[14] = T.clip.w;

    // render without the water itself, without re-drawing shadows
    const prevRT = r.getRenderTarget();
    const prevShadow = r.shadowMap.autoUpdate;
    const prevTM = r.toneMapping;
    r.shadowMap.autoUpdate = false;
    r.toneMapping = THREE.NoToneMapping;
    for (const e of registry) e.mat.visible = false;
    r.setRenderTarget(this.rt);
    r.state.buffers.depth.setMask(true);
    r.clear();
    r.render(this.scene, cam);
    for (const e of registry) e.mat.visible = true;
    r.setRenderTarget(prevRT);
    r.shadowMap.autoUpdate = prevShadow;
    r.toneMapping = prevTM;
    this.stats.renders++;
    return true;
  }

  dispose() {
    this.rt?.dispose();
  }
}

export function disposeWater() {
  registry.length = 0;
  _field?.tex.dispose();
  _field = null;
}
