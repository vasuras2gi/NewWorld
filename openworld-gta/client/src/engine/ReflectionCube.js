// =====================================================================================
//  ReflectionCube: what car paint, chrome and glass mirror. A small cube map around the player, drawn from the real
//  city (buildings, flyovers, sky), one side at a time: six short lists instead of one long stall. Anything below the
//  horizon is a flat road colour, computed from the current sun and sky, because roads are not in the short list.
// =====================================================================================
import * as THREE from "three";
import { FAR_LAYER } from "./ShaderPatch.js";

// the sky is mirrored by the cars but must not be on FAR_LAYER: it follows the player and would shade the city under it
const SKY_LAYER = 5;

/** Shared uniforms: bind with Object.assign(shader.uniforms, REFL). */
export const REFL = { uRefl: { value: null }, uReflGround: { value: new THREE.Color(0.08, 0.08, 0.08) } };
// The buildings themselves are in the cube, so unbind this sampler during capture.
export const GLASS = { uCityCube: { value: null }, uCityMix: { value: 0 } };

export const GLSL_REFL = /* glsl */ `
uniform samplerCube uRefl;
uniform vec3 uReflGround;
// d: world direction, rough: 0..1
vec3 gRefl( const in vec3 d, const in float rough ) {
	vec3 c = textureLod( uRefl, d, rough * ( 1.7 - 0.7 * rough ) * 6.0 ).rgb;
	float w = 0.025 + rough * 0.40;
	return mix( uReflGround, c, smoothstep( - w, w, d.y + 0.005 ) );
}
`;

export class ReflectionCube {
  constructor(renderer, scene, { size = 128 } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.rt.texture.mipmapsAutoUpdate = false;
    this.cam = new THREE.CubeCamera(1.2, 700, this.rt);
    this.cam.coordinateSystem = renderer.coordinateSystem;
    this.cam.updateCoordinateSystem();
    this.cam.layers.set(FAR_LAYER);
    this.cam.layers.enable(SKY_LAYER);
    this.face = 0;
    this.wait = 0;
    this.list = [];
    this.listAge = 0;
    REFL.uRefl.value = this.rt.texture;
  }

  /** Big static casters, the sky and the lights (three compares the light set of every render with the last one). */
  _collect() {
    const L = this.list;
    L.length = 0;
    const walk = (o) => {
      if (!o.visible) return;
      if (o.isLight || (o.isMesh && (o.layers.mask & (1 << FAR_LAYER))) || o.userData.inReflections) { o.layers.enable(o.userData.inReflections ? SKY_LAYER : FAR_LAYER); L.push(o); if (!o.isLight) return; }
      for (const c of o.children) walk(c);
    };
    for (const c of this.scene.children) walk(c);
  }

  // the road seen from a car, lit like the scene is right now
  _ground(sun, hemi) {
    const g = REFL.uReflGround.value, k = 0.115 / Math.PI;
    const y = sun ? Math.max(0, sun.position.y - sun.target.position.y) / (sun.position.distanceTo(sun.target.position) || 1) : 0;
    g.setRGB(0, 0, 0);
    if (sun) g.add(_c.copy(sun.color).multiplyScalar(sun.intensity * y * k));
    if (hemi) g.add(_c.copy(hemi.color).multiplyScalar(hemi.intensity * k));
  }

  /** every: frames between two sides. force: all six now (first frame, teleports). */
  update(at, { sun = null, hemi = null, every = 2, force = false } = {}) {
    this._ground(sun, hemi);
    if (!force && --this.wait > 0) return;
    this.wait = every;
    if (force || --this.listAge <= 0) { this._collect(); this.listAge = 24; }
    const r = this.renderer, s = this.scene, cam = this.cam;
    const keep = s.children, fog = s.fog, ov = s.overrideMaterial, rt = r.getRenderTarget(), auto = r.shadowMap.autoUpdate, need = r.shadowMap.needsUpdate;
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = false;
    s.overrideMaterial = null;
    s.children = this.list; // three walks this short list instead of the whole city
    if (this.face === 0 || force) { cam.position.copy(at); cam.updateMatrixWorld(true); }
    const mix = GLASS.uCityMix.value;
    GLASS.uCityMix.value = 0;
    GLASS.uCityCube.value = null;
    try {
      for (let n = force ? 6 : 1; n > 0; n--) {
        this.rt.texture.mipmapsAutoUpdate = this.face === 5;
        r.setRenderTarget(this.rt, this.face);
        r.render(s, cam.children[this.face]);
        this.face = (this.face + 1) % 6;
      }
    } finally {
      s.children = keep;
      s.overrideMaterial = ov;
      s.fog = fog;
      r.shadowMap.autoUpdate = auto;
      r.shadowMap.needsUpdate = need;
      r.setRenderTarget(rt);
      GLASS.uCityCube.value = this.rt.texture;
      GLASS.uCityMix.value = mix;
    }
  }

  dispose() {
    this.rt.dispose();
    if (REFL.uRefl.value === this.rt.texture) REFL.uRefl.value = null;
    if (GLASS.uCityCube.value === this.rt.texture) {
      GLASS.uCityCube.value = null;
      GLASS.uCityMix.value = 0;
    }
  }
}
const _c = new THREE.Color();
