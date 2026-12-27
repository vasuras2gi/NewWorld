// =====================================================================================
//  ShaderPatch — global edits to three's shader chunks. Import this before any material compiles.
//
//  1. Light pools (street lamps, headlights, police beams, muzzle flash) keep a CONSTANT number of lights so shaders
//     never recompile mid-game. The price was that every pixel ran the full BRDF for all of them, also at noon when each
//     one is switched off. Here a light that is off (colour 0: a uniform, so the whole draw takes the same branch) or
//     that does not reach the pixel (outside the cone / range, or in shadow) skips its BRDF. The image is the same.
//
//  2. Far shadows: the sun's shadow map covers ~42 m around the player. Beyond it the same light samples a second depth
//     map that covers the whole visible city, redrawn only about twice a second with nothing but buildings and flyovers.
// =====================================================================================
import * as THREE from "three";
import { noiseTextures } from "./NoiseTex.js";

export const FAR_LAYER = 3; // big static casters carry this layer next to layer 0

export const FAR = {
  uFarOn: { value: 0 },
  uFarMat: { value: new THREE.Matrix4() },
  tFarShadow: { value: null },
  uFarTexel: { value: 1 / 2048 },
  ...noiseTextures(), // tNz, tNzG: any shader that includes GLSL_NZ can read them
};

const CALL = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";

function guardLoop(src, fetch, name) {
  const a = src.indexOf(fetch);
  const b = a < 0 ? -1 : src.indexOf(CALL, a);
  if (b < 0) { console.warn("ShaderPatch: light loop not found", name); return src; }
  const from = a + fetch.length;
  return (
    src.slice(0, from) +
    `\n\t\tif ( ${name}.color.r + ${name}.color.g + ${name}.color.b > 0.0 ) {` +
    src.slice(from, b) +
    `if ( directLight.visible && directLight.color.r + directLight.color.g + directLight.color.b > 0.0 ) {\n\t\t\t${CALL}\n\t\t}\n\t\t}` +
    src.slice(b + CALL.length)
  );
}

if (!THREE.ShaderChunk.__patched) {
  THREE.ShaderChunk.__patched = "";
  let s = THREE.ShaderChunk.lights_fragment_begin;
  s = guardLoop(s, "pointLight = pointLights[ i ];", "pointLight");
  s = guardLoop(s, "spotLight = spotLights[ i ];", "spotLight");
  s = guardLoop(s, "directionalLight = directionalLights[ i ];", "directionalLight");
  const m = s.match(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap\[ i \][^;]*?\)) : 1\.0;/);
  if (m) {
    s = s.replace(m[0], `{
			float gSh = 1.0;
			if ( receiveShadow ) {
				gSh = ${m[1]};
				#if UNROLLED_LOOP_INDEX == 0
				if ( uFarOn > 0.5 ) gSh = gFarShadow( gSh, vDirectionalShadowCoord[ i ], geometryPosition, geometryNormal );
				#endif
			}
			directLight.color *= gSh;
		}`);
    THREE.ShaderChunk.shadowmap_pars_fragment += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	uniform float uFarOn, uFarTexel;
	uniform mat4 uFarMat;
	uniform highp sampler2DShadow tFarShadow;
	float gFarShadow( float nearSh, vec4 nearCoord, vec3 viewPos, vec3 viewN ) {
		vec2 e = abs( nearCoord.xy / nearCoord.w - 0.5 ) * 2.0;
		float w = smoothstep( 0.80, 0.97, max( e.x, e.y ) );   // hand over to the far map before the near one ends
		if ( w <= 0.0 ) return nearSh;
		mat3 rv = mat3( viewMatrix );
		vec3 wp = cameraPosition + viewPos * rv + ( viewN * rv ) * 0.55;
		vec3 c = ( uFarMat * vec4( wp, 1.0 ) ).xyz;
		vec2 fe = abs( c.xy - 0.5 ) * 2.0;
		float o = max( fe.x, fe.y );
		if ( o >= 1.0 || c.z >= 1.0 ) return mix( nearSh, 1.0, w );
		float t = uFarTexel * 0.6;
		float f = texture( tFarShadow, vec3( c.xy + vec2( -t, -t ), c.z ) ) + texture( tFarShadow, vec3( c.xy + vec2( t, t ), c.z ) );
		return mix( nearSh, mix( f * 0.5, 1.0, smoothstep( 0.85, 1.0, o ) ), w );
	}
#endif
`;
  } else console.warn("ShaderPatch: directional shadow lookup not found, far shadows are off");
  THREE.ShaderChunk.lights_fragment_begin = s;

  // Every material gets the far-shadow uniforms (shared objects: one update feeds all of them), whatever
  // onBeforeCompile hook it has.
  const base = THREE.Material.prototype.onBeforeCompile;
  const wrap = (f) => {
    const w = function (shader, renderer) { f.call(this, shader, renderer); Object.assign(shader.uniforms, FAR); };
    w.toString = () => f.toString(); // the default program cache key is this text
    return w;
  };
  const plain = wrap(base);
  Object.defineProperty(THREE.Material.prototype, "onBeforeCompile", {
    configurable: true,
    get() { return this._obc || plain; },
    set(f) { Object.defineProperty(this, "_obc", { value: f._far ? f : Object.assign(wrap(f), { _far: true }), writable: true, configurable: true, enumerable: false }); },
  });
}

/** The far shadow map: one orthographic depth render of the static city, refreshed at a low rate. */
export class FarShadow {
  constructor(renderer, scene, { size = 2048, half = 230 } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.half = half;
    this.size = size;
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.rt = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 900);
    this.cam.layers.set(FAR_LAYER);
    this.mat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5 - 0.0012, 0, 0, 0, 1);
    this.dir = new THREE.Vector3();
    this.at = new THREE.Vector3(1e9, 0, 0);
    this.tick = 0;
    FAR.tFarShadow.value = depth;
    FAR.uFarTexel.value = 1 / size;
  }

  // dir: from the scene toward the sun / moon
  update(center, dir, on, force = false) {
    if (!on) { FAR.uFarOn.value = 0; this.tick = 0; return; }
    const d = this._d || (this._d = new THREE.Vector3());
    d.copy(dir).normalize();
    const moved = Math.hypot(center.x - this.at.x, center.z - this.at.z);
    this.tick--;
    const turned = d.dot(this.dir) < 0.999998;
    if (!force && FAR.uFarOn.value && !(moved > 60 || (this.tick <= 0 && (turned || moved > 12 || this.tick < -240)))) return;
    this.tick = 30;
    this.dir.copy(d);
    this.at.copy(center);
    const cam = this.cam, r = this.renderer;
    cam.position.set(center.x + d.x * 450, d.y * 450, center.z + d.z * 450);
    cam.up.set(0, 1, 0);
    cam.lookAt(center.x, 0, center.z);
    cam.updateMatrixWorld(true);
    // snap to whole texels so edges do not crawl when the map follows the player
    const v = (this._v || (this._v = new THREE.Vector3())).set(0, 0, 0).applyMatrix4(cam.matrixWorldInverse);
    const tx = (this.half * 2) / this.size;
    const dx = v.x - Math.round(v.x / tx) * tx, dy = v.y - Math.round(v.y / tx) * tx;
    cam.translateX(dx); cam.translateY(dy);
    cam.updateMatrixWorld(true);
    FAR.uFarMat.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).premultiply(this.bias);

    // same lights as the main view: with another count three would re-check the shader of every material afterwards (~15 ms)
    if ((this._lit = (this._lit || 0) + 1) < 4) this.scene.traverse((o) => { if (o.isLight) o.layers.enable(FAR_LAYER); });
    const prevRT = r.getRenderTarget(), prevOv = this.scene.overrideMaterial, prevBg = this.scene.background, prevFog = this.scene.fog;
    const needs = r.shadowMap.needsUpdate;
    r.shadowMap.needsUpdate = false;
    this.scene.overrideMaterial = this.mat;
    this.scene.background = null;
    this.scene.fog = null;
    r.setRenderTarget(this.rt);
    r.render(this.scene, cam);
    r.setRenderTarget(prevRT);
    this.scene.overrideMaterial = prevOv;
    this.scene.background = prevBg;
    this.scene.fog = prevFog;
    r.shadowMap.needsUpdate = needs;
    FAR.uFarOn.value = 1;
  }

  dispose() { this.rt.depthTexture.dispose(); this.rt.dispose(); this.mat.dispose(); }
}
