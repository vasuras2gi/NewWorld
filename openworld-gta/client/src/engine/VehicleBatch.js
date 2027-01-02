// =====================================================================================
//  VehicleBatch: every car, bike and aircraft in two multi-draw calls (solid parts, then glass).
//
//  The models are built offline by tools/vehgen (one shared vertex buffer, four levels of detail, each vertex knows its
//  material). A vehicle is a row in a data texture: up to 16 moving parts as 3x4 matrices, then paint, lamps, dirt, damage.
//  So one draw call shows cars of any type and colour, and a lamp or a new paint job is only a number.
//
//  Paint is built like the real thing: a coloured base with metal flakes under a clear lacquer that mirrors the city
//  (ReflectionCube) and the sun. Nothing is registered or released: whoever updateSceneMatrices() reaches gets a row.
// =====================================================================================
import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { chainCompile } from "./GfxShared.js";
import { GLSL_NZ } from "./NoiseTex.js";
import { REFL, GLSL_REFL } from "./ReflectionCube.js";
import { sceneHooks } from "./RigidBatcher.js";
import { inflate } from "./HumanBatch.js";
import { vehicleDecals } from "./VehicleDecals.js";

const NP = 16, CAR = NP * 3, W = CAR + 16, F = W * 4; // texels per vehicle
const LOD_D = [10, 26, 68]; // metres (at 60 degrees field of view) where the next level starts
export const DENTS = 6;

// ---- loading ------------------------------------------------------------------------------------------------------
/** The vehicle models, or a rejected promise (the caller then keeps the simple built-in ones). */
export async function loadVehicles({ base = "/vehicles/", decalSize = 2048, onProgress = () => {} } = {}) {
  const [info, buf] = await Promise.all([
    fetch(base + "vehicles.json").then((r) => { if (!r.ok) throw new Error("vehicles.json " + r.status); return r.json(); }),
    inflate(base + "vehicles.bin"),
    MeshoptDecoder.ready,
  ]);
  onProgress(0.7);
  const vb = new ArrayBuffer(info.verts * 16), ib = new ArrayBuffer(info.idx * 4);
  MeshoptDecoder.decodeVertexBuffer(new Uint8Array(vb), info.verts, 16, new Uint8Array(buf, 0, info.bytes[0]));
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(ib), info.idx, 4, new Uint8Array(buf, info.bytes[0], info.bytes[1]));
  const V = new Int16Array(vb), I = new Uint32Array(ib), il = new THREE.InterleavedBuffer(V, 8), geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.InterleavedBufferAttribute(il, 3, 0, false));
  geo.setAttribute("aW", new THREE.InterleavedBufferAttribute(il, 1, 3, false));
  geo.setAttribute("aOct", new THREE.InterleavedBufferAttribute(il, 2, 4, true));
  geo.setAttribute("uv", new THREE.InterleavedBufferAttribute(il, 2, 6, true));
  geo.setIndex(new THREE.BufferAttribute(I, 1));
  smoothNormals(V, I, 20, (v) => info.mats[V[v * 8 + 3] >> 8]?.[6] === 1);
  const types = new Map();
  for (const [name, t] of Object.entries(info.types)) {
    t.name = name;
    t.k = t.s / 32767;
    t.part = Object.fromEntries(t.parts.map((p, i) => [p.n, i]));
    t.radius = Math.hypot(Math.max(-t.box[0], t.box[3]), t.box[4], Math.max(-t.box[2], t.box[5]));
    t.hull = hull(t, V, I, info.mats);
    t.lamps = t.rig && !t.ride ? [] : headlamps(t, V, I, info.mats); // not for aircraft
    types.set(name, t);
  }
  onProgress(1);
  return { info, geo, types, mats: info.mats, decals: vehicleDecals(decalSize) };
}

// The panels were reduced from finer models and their normals kept small jitters, which glossy paint shows as facets.
// Every normal is averaged with its neighbours on the same panel; folds and edges (more than ~26 degrees) stay sharp.
export function smoothNormals(V, I, rounds = 3, only = null) {
  const n = V.length / 8, A = new Float32Array(n * 3), B = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let x = V[i * 8 + 4] / 32767, y = V[i * 8 + 5] / 32767; const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0);
    x += x >= 0 ? -t : t; y += y >= 0 ? -t : t;
    const l = Math.hypot(x, y, z) || 1; A[i * 3] = x / l; A[i * 3 + 1] = y / l; A[i * 3 + 2] = z / l;
  }
  const pick = new Uint8Array(n), E = [];
  for (let i = 0; i < n; i++) pick[i] = !only || only(i) ? 1 : 0;
  for (let i = 0; i < I.length; i += 3) if (pick[I[i]]) for (let e = 0; e < 3; e++) {
    const a = I[i + e], b = I[i + ((e + 1) % 3)];
    if (a < b && pick[a] && pick[b]) E.push(a * 3, b * 3); // an inner edge comes twice, once each way round
  }
  for (let r = 0; r < rounds; r++) {
    B.set(A);
    for (let i = 0; i < E.length; i += 2) {
      const a = E[i], b = E[i + 1];
      if (A[a] * A[b] + A[a + 1] * A[b + 1] + A[a + 2] * A[b + 2] < 0.9) continue;
      for (let k = 0; k < 3; k++) { B[a + k] += A[b + k]; B[b + k] += A[a + k]; }
    }
    for (let i = 0; i < n * 3; i += 3) { if (!pick[i / 3]) continue; const l = Math.sqrt(B[i] * B[i] + B[i + 1] * B[i + 1] + B[i + 2] * B[i + 2]) || 1; A[i] = B[i] / l; A[i + 1] = B[i + 1] / l; A[i + 2] = B[i + 2] / l; }
  }
  for (let i = 0; i < n; i++) {
    if (!pick[i]) continue;
    const x = A[i * 3], y = A[i * 3 + 1], z = A[i * 3 + 2], s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / s, v = y / s;
    if (z < 0) { const q = u; u = (1 - Math.abs(v)) * (q >= 0 ? 1 : -1); v = (1 - Math.abs(q)) * (v >= 0 ? 1 : -1); }
    V[i * 8 + 4] = Math.round(u * 32767); V[i * 8 + 5] = Math.round(v * 32767);
  }
}

// Where the headlights sit: [[x, y, z], ...], two for a car, one in the middle for a bike.
function headlamps(t, V, I, mats) {
  const side = [[], []];
  for (const r of t.lods[0].o) for (let i = r[0]; i < r[0] + r[1]; i++) {
    const v = I[i] * 8;
    if (mats[V[v + 3] >> 8][6] === 3) side[V[v] < 0 ? 0 : 1].push([V[v] * t.k, V[v + 1] * t.k, V[v + 2] * t.k]);
  }
  const mid = (L) => [0, 1, 2].map((a) => (a === 2 ? L.reduce((m, p) => Math.min(m, p[2]), 9) : L.reduce((s, p) => s + p[a], 0) / L.length));
  const all = [...side[0], ...side[1]];
  if (!all.length) return [];
  if (t.ride) return [mid(all)];
  const [x, y, z] = mid(all.map((p) => [Math.abs(p[0]), p[1], p[2]]));
  return [[-x, y, z], [x, y, z]];
}

// Closed low-detail shell of a type on the CPU: what bullets hit.
function hull(t, V, I, mats) {
  // the windows are drawn in their own pass, so they are listed apart: without them no bullet ever met glass.
  // They come first, so a pane wins over bodywork at the very same distance.
  const lod = t.lods[Math.min(1, t.lods.length - 1)], panes = lod.g || [];
  const L = [...panes, ...lod.o.filter((r) => r[2] === 0)], n = L.reduce((a, r) => a + r[1], 0), P = new Float32Array(n * 3), glass = new Uint8Array(n / 3);
  let o = 0;
  for (let k = 0; k < L.length; k++) for (let i = L[k][0]; i < L[k][0] + L[k][1]; i++) {
    const v = I[i] * 8;
    P[o * 3] = V[v] * t.k; P[o * 3 + 1] = V[v + 1] * t.k; P[o * 3 + 2] = V[v + 2] * t.k;
    if (o % 3 === 0) { const kind = mats[V[v + 3] >> 8][6]; glass[o / 3] = k < panes.length || kind === 16 || kind === 8 ? 1 : 0; }
    o++;
  }
  return { P, glass };
}

// ---- shader -------------------------------------------------------------------------------------------------------
// kinds: 1 paint 2 second paint 3 head 4 tail 5 reverse 6 indicator 7 day light 8 glass 9 lamp cover 10 printed 11 screen
//        12 red beacon 13 blue beacon 14 glowing sign 15 tail lens 16 dark window 17 far wheel 18 cabin
const VERT = (n) => /* glsl */ `
	attribute float aW; attribute vec2 aOct;
	uniform highp sampler2D uVeh;
	uniform vec4 uVMat[ ${n * 2} ];
	#define VT( i ) texelFetch( uVeh, ivec2( i, vRow ), 0 )
	#ifdef VEH_LOOK
		uniform float uGTime;
		varying vec2 vVUv; varying vec4 vVC, vVS, vVE, vVP, vVX;
	#endif
`;
const PLACE = /* glsl */ `
	int vId = int( getIndirectIndex( gl_DrawID ) + 0.5 ), vRow = vId >> 4, vPart = vId & 15;
	vec4 vR0 = VT( vPart * 3 ), vR1 = VT( vPart * 3 + 1 ), vR2 = VT( vPart * 3 + 2 );
	mat4 batchingMatrix = mat4( vec4( vR0.x, vR1.x, vR2.x, 0.0 ), vec4( vR0.y, vR1.y, vR2.y, 0.0 ), vec4( vR0.z, vR1.z, vR2.z, 0.0 ), vec4( vR0.w, vR1.w, vR2.w, 1.0 ) );
`;
const NORMAL = /* glsl */ `
	vec3 objectNormal = vec3( aOct, 1.0 - abs( aOct.x ) - abs( aOct.y ) );
	{ float t = max( - objectNormal.z, 0.0 ); objectNormal.x += objectNormal.x >= 0.0 ? - t : t; objectNormal.y += objectNormal.y >= 0.0 ? - t : t; objectNormal = normalize( objectNormal ); }
`;
// a dent pushes the skin towards the middle of the car
const DENT = /* glsl */ `
	vec4 vC4 = VT( ${CAR + 4} ), vC5 = VT( ${CAR + 5} );
	float vDent = 0.0;
	if ( vC5.w > 0.5 && vPart < 3 ) {
		vec3 p = position * vC4.w;
		for ( int i = 0; i < ${DENTS}; i ++ ) {
			vec4 d = VT( ${CAR + 6} + i );
			if ( d.w <= 0.0 ) continue;
			vec3 q = ( p - d.xyz ) / d.w;
			float k = max( 0.0, 1.0 - dot( q, q ) );
			k *= k;
			vDent = max( vDent, k );
			transformed -= ( normalize( vec3( d.x, 0.12, d.z * 0.45 ) ) + 0.35 * sin( p.zxy * 23.0 + d.xyz * 40.0 ) ) * k * d.w * 0.34 / vC4.w;
		}
	}
`;
const LOOK_VERT = /* glsl */ `
	{
		int code = int( aW + 0.5 ), m = code >> 8;
		vec4 a = uVMat[ m * 2 ], b = uVMat[ m * 2 + 1 ], C2 = VT( ${CAR + 2} ), C3 = VT( ${CAR + 3} );
		int k = int( b.z + 0.5 );
		vec3 col = a.rgb, em = vec3( 0.0 );
		vVC = vec4( 0.0 );
		if ( k == 1 ) { vec4 C = VT( ${CAR} ); col *= C.rgb; vVC.a = C.a; }
		else if ( k == 2 ) { vec4 C = VT( ${CAR + 1} ); col *= C.rgb; vVC.a = 0.3; }
		else if ( k == 3 ) em = vec3( 1.0, 0.95, 0.86 ) * C2.x * 11.0;
		else if ( k == 4 ) em = vec3( 1.0, 0.035, 0.02 ) * ( C2.y * 5.5 );
		else if ( k == 5 ) em = vec3( 1.0, 0.98, 0.92 ) * C3.x * 6.0;
		else if ( k == 6 ) em = vec3( 1.0, 0.34, 0.02 ) * ( position.x < 0.0 ? C2.z : C2.w ) * 7.0;
		else if ( k == 7 ) em = vec3( 0.88, 0.95, 1.0 ) * vC4.x * 4.0;
		else if ( k == 14 ) em = col * vC4.z * 2.2;
		else if ( k == 10 ) em = vec3( vC4.z * 1.6 );
		else if ( k == 15 ) em = vec3( 1.0, 0.02, 0.015 ) * C2.y * 0.28;
		else if ( ( k == 12 || k == 13 ) && C3.y >= 0.0 ) {
			float t = fract( uGTime * 1.9 + C3.y + ( k == 12 ? 0.0 : 0.5 ) );
			em = ( k == 12 ? vec3( 1.0, 0.05, 0.02 ) : vec3( 0.04, 0.16, 1.0 ) ) * ( t < 0.5 && fract( t * 6.0 ) < 0.55 ? 26.0 : 0.6 );
		}
		vVC.rgb = col;
		vVS = vec4( a.a, b.x, b.y, float( k ) );
		vVE = vec4( em, float( code & 255 ) / 252.0 );
		vVP = vec4( position * vC4.w, vDent );
		vVX = vec4( VT( ${CAR + 1} ).a, C3.z, C3.w, k == 8 || k == 9 ? b.w * ( vC5.z > 0.5 ? 0.16 : 1.0 ) : vC5.x + vC4.y * 0.5 ); // dirt, burnt, seed, opacity | livery + live screen
		vVUv = uv;
	}
`;
const PARS = /* glsl */ `
	varying vec2 vVUv; varying vec4 vVC, vVS, vVE, vVP, vVX;
	uniform sampler2D uVDecal, uVLive;
	float vSunSh = 1.0;
	float vHash( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
	vec3 vHash3( vec3 p ) { return vec3( vHash( p ), vHash( p + 17.3 ), vHash( p + 41.7 ) ); }
	// lacquer or glass highlight of the sun: small and very bright
	float vGlint( const in vec3 N, const in vec3 V, const in float a ) {
		vec3 L = normalize( uGSunV ), H = normalize( L + V );
		float nh = clamp( dot( N, H ), 0.0, 1.0 ), d = nh * nh * ( a * a - 1.0 ) + 1.0;
		return min( a * a / ( 3.1416 * d * d ), 260.0 ) * clamp( dot( N, L ), 0.0, 1.0 ) * 0.25;
	}
`;
// colour, print, dirt, soot
const LOOK_FRAG = /* glsl */ `
	int vK = int( vVS.w + 0.5 );
	float vRough = vVS.x, vMetal = vVS.y, vCoat = vVS.z, vAo = vVE.a, vDist = length( vViewPosition ), vDull = 0.0;
	vec3 vP = vVP.xyz, vEm = vVE.rgb;
	diffuseColor.rgb = vVC.rgb;
	if ( vK == 1 && vVX.w > 0.9 ) { // livery, printed over the paint seen from the side
		float lv = floor( vVX.w + 0.01 );
		if ( abs( vP.x ) > 0.60 && vP.y < 1.03 ) {
			vec2 q = vec2( 0.5 - sign( vP.x ) * ( vP.z - 0.24 ) / 4.8, clamp( ( vP.y - 0.15 ) / 1.2, 0.0, 1.0 ) );
			vec4 t = texture2D( uVDecal, vec2( q.x, 0.25 * ( 2.0 - lv ) + q.y * 0.25 ) );
			diffuseColor.rgb = mix( diffuseColor.rgb, t.rgb, t.a );
		}
	} else if ( vK == 10 ) {
		vec2 q = vVUv;
		if ( q.y > 0.94 ) { float n = floor( vVX.z * 15.99 ); q += vec2( mod( n, 4.0 ) * 0.25, - floor( n * 0.25 ) * 0.06 ); } // one of sixteen plates
		vec4 t = texture2D( uVDecal, q );
		diffuseColor.rgb = mix( vVC.rgb, t.rgb, t.a );
		vEm *= vVUv.y > 0.57 && vVUv.y < 0.64 ? t.rgb * t.a : vec3( 0.0 );
	} else if ( vK == 11 ) {
		vec3 t = fract( vVX.w ) > 0.25 ? texture2D( uVLive, ( vVUv - vec2( 0.0, 0.64 ) ) / vec2( 0.5, 0.12 ) ).rgb : texture2D( uVDecal, vVUv ).rgb * 0.7;
		diffuseColor.rgb = t * 0.05;
		vEm = t * mix( 0.45, 1.0, uGDay );
	} else if ( vK == 17 && abs( vP.x ) < 0.6 ) { // far wheel: spokes as a pattern
		float r = length( vP.yz ), a = atan( vP.z, vP.y ) * 5.0 / 6.2832;
		diffuseColor.rgb *= mix( 0.12, 1.15, smoothstep( 0.30, 0.18, abs( fract( a ) - 0.5 ) * ( 0.6 + r * 2.0 ) ) );
	}
	{
		vec4 n0 = nz( vP.zy * vec2( 5.0, 7.0 ) + vP.x * 3.0 + vVX.z * 31.0 );
		float d = vVX.x * ( smoothstep( 0.95, 0.22, vP.y ) * 0.85 + 0.12 ) * ( 0.35 + 1.1 * n0.b );
		if ( vK == 11 || vK == 3 || vK == 4 || vK == 12 || vK == 13 ) d *= 0.25;
		if ( vK == 18 ) d *= 0.06;
		d = clamp( d, 0.0, 0.85 ) * ( vAo * 0.5 + 0.5 );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.165, 0.135, 0.100 ), d );
		vDull = d;
		if ( vVP.w > 0.02 && ( vK == 1 || vK == 2 ) ) { // crumpled paint shows bare metal along its edges
			float s = smoothstep( 0.62, 0.78, nz( vec2( vP.z + vP.x, vP.y ) * 34.0 ).r * 0.55 + n0.r * 0.2 + vVP.w * 0.42 );
			diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - 0.35 * vVP.w ), vec3( 0.33, 0.33, 0.34 ), s * 0.8 );
			vDull = max( vDull, s * 0.8 );
		}
		if ( vVX.y > 0.0 ) { // burnt out
			float s = clamp( vVX.y * ( 0.9 + 0.5 * n0.r ), 0.0, 1.0 );
			vec3 rust = mix( vec3( 0.022, 0.021, 0.020 ), vec3( 0.135, 0.062, 0.030 ), smoothstep( 0.45, 0.80, n0.b ) );
			diffuseColor.rgb = mix( diffuseColor.rgb, mix( rust, vec3( 0.16 ), smoothstep( 0.74, 0.86, n0.g ) * 0.5 ), s * ( vK == 8 ? 0.5 : 1.0 ) );
			vEm *= 1.0 - s;
			vDull = max( vDull, s );
		}
	}
	vRough = mix( vRough, 0.93, vDull ); vMetal *= 1.0 - 0.8 * vDull; vCoat *= 1.0 - vDull;
`;
const NORMALS = /* glsl */ `
	vec3 vN = normal; // the lacquer; the paint below it sparkles
	if ( vVP.w > 0.02 ) {
		vec4 g = nzGrad( vec2( vP.z + vP.x * 0.7, vP.y + vP.x * 0.3 ) * 17.0 ), g2 = nzGrad( vec2( vP.z - vP.x, vP.y ) * 6.0 );
		vec3 up = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ), sd = normalize( cross( up, vN ) + 1e-4 );
		vN = normalize( vN - ( sd * ( g.x * 0.30 + g2.x * 0.5 ) + up * ( g.y * 0.30 + g2.y * 0.5 ) ) * min( 1.0, vVP.w * 1.6 ) );
		normal = vN;
	}
	if ( vK == 1 && vVC.a > 0.0 && vDist < 9.0 ) normal = normalize( normal + ( vHash3( floor( vP * 640.0 ) ) - 0.5 ) * vVC.a * 0.24 * ( 1.0 - smoothstep( 2.5, 9.0, vDist ) ) );
`;
// reflections of the city instead of the fixed studio map
const ENV = /* glsl */ `
	#include <lights_fragment_maps>
	vec3 vVw = geometryViewDir;
	#if defined( RE_IndirectSpecular )
		radiance = gRefl( inverseTransformDirection( reflect( - vVw, normal ), viewMatrix ), material.roughness );
	#endif
`;
const OUT = /* glsl */ `
	{
		float ndv = clamp( abs( dot( vN, vVw ) ), 0.0, 1.0 ), f5 = pow( 1.0 - ndv, 5.0 );
		vec3 sunC = uGSunCol * ( uGSunI * vSunSh * 2.2 );
		#ifdef VEH_GLASS
			float F = ( 0.045 + 0.955 * f5 ) * vCoat, a = diffuseColor.a;
			vec3 R = gRefl( inverseTransformDirection( reflect( - vVw, vN ), viewMatrix ), 0.02 );
			outgoingLight = ( totalDiffuse + diffuseColor.rgb * 0.02 ) * a + ( R + sunC * vGlint( vN, vVw, 0.02 ) ) * F;
			diffuseColor.a = a + F * ( 1.0 - a );
		#else
			if ( vCoat > 0.01 ) {
				float F = ( 0.04 + 0.96 * f5 ) * vCoat, oc = clamp( vAo * 1.35 - 0.12, 0.0, 1.0 );
				vec3 Rw = inverseTransformDirection( reflect( - vVw, vN ), viewMatrix );
				outgoingLight = outgoingLight * ( 1.0 - F ) + gRefl( Rw, 0.03 + vDull * 0.4 ) * F * oc + sunC * vGlint( vN, vVw, 0.016 ) * F * oc;
			}
		#endif
	}
	#include <opaque_fragment>
	#ifndef VEH_GLASS
		gl_FragColor.a = 0.3; // has its own baked occlusion (see PostFX)
	#endif
`;

// ---- drawing ------------------------------------------------------------------------------------------------------
const _m = new THREE.Matrix4(), _fr = new THREE.Frustum(), _sp = new THREE.Sphere();

class VehicleMesh extends THREE.BatchedMesh {
  constructor(owner, glass, capacity) {
    super(capacity, 1, 1, glass ? owner.glassMat : owner.bodyMat);
    this.owner = owner;
    this.pass = glass ? "g" : "o";
    this.geometry = owner.data.geo;
    this._geometryInitialized = true;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
    this.receiveShadow = true;
    this.castShadow = !glass;
    this.renderOrder = glass ? 2 : 0;
    this.name = owner.name + (glass ? "Glass" : "");
    if (!glass) this.customDepthMaterial = owner.depthMat;
  }
  fill(camera, shadow) {
    _fr.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    const ids = this._indirectTexture.image.data, st = this._multiDrawStarts, ct = this._multiDrawCounts, max = this._maxInstanceCount, L = this.owner.list, g = this.pass === "g";
    let n = 0;
    for (let j = 0; j < L.length; j++) {
      const v = L[g ? L.length - 1 - j : j]; // solid parts front to back, glass back to front
      if (v.row < 0 || (shadow && v.dist > 95) || (g && v.glassGone)) continue;
      _sp.center.set(v.x, v.y + 0.7, v.z);
      _sp.radius = v.type.radius * v.scale;
      if (!_fr.intersectsSphere(_sp)) continue;
      let lod = v.lod;
      if (shadow) lod = Math.max(v.open ? 1 : 2, Math.min(3, lod + 1));
      for (const r of v.type.lods[lod][this.pass]) {
        if (n >= max) break;
        if (v.hidden & (1 << r[2])) continue;
        st[n] = r[0] * 4;
        ct[n] = r[1];
        ids[n++] = v.row * 16 + r[2];
      }
    }
    this._multiDrawCount = n;
    this._multiDrawBytesPerElement = 4;
    this._indirectTexture.needsUpdate = true;
  }
  onBeforeRender(renderer, scene, camera) { this.fill(camera, false); }
  onBeforeShadow(renderer, object, camera, shadowCamera) { this.fill(shadowCamera, true); }
  raycast() {}
}

export class VehicleBatch {
  constructor(scene, data, { rows = 112, name = "vehicles" } = {}) {
    this.data = data;
    this.name = name;
    this.rows = rows;
    this.list = [];
    this.lodBias = 1;
    this.night = 0; // 0..1: how far cars with automatic lamps have switched them on
    this.array = new Float32Array(F * rows);
    this.tex = new THREE.DataTexture(this.array, W, rows, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
    const mats = [];
    for (const m of data.mats) mats.push(new THREE.Vector4(m[0], m[1], m[2], m[3]), new THREE.Vector4(m[4], m[5], m[6], m[7]));
    this.uniforms = { uVeh: { value: this.tex }, uVMat: { value: mats }, uVDecal: { value: data.decals }, uVLive: { value: data.decals }, ...REFL };
    this.bodyMat = this._material(false);
    this.glassMat = this._material(true);
    this.depthMat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    this.depthMat.onBeforeCompile = (sh) => this._patchVertex(sh);
    this.depthMat.customProgramCacheKey = () => "vehicleDepth1";
    this.body = new VehicleMesh(this, false, rows * 14);
    this.glass = new VehicleMesh(this, true, rows * 3);
    scene.add(this.body, this.glass);
    sceneHooks.push(this);
  }

  _patchVertex(sh) {
    Object.assign(sh.uniforms, this.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <batching_pars_vertex>", "#include <batching_pars_vertex>\n" + VERT(this.data.mats.length))
      .replace("#include <batching_vertex>", PLACE)
      .replace("#include <beginnormal_vertex>", NORMAL)
      .replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalMatrix * ( mat3( batchingMatrix ) * objectNormal );")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + DENT);
  }

  _material(glass) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: glass ? THREE.DoubleSide : THREE.FrontSide });
    m.name = glass ? "vehicleGlass" : "vehicle";
    m.defines = { ...m.defines, VEH_LOOK: 1, ...(glass ? { VEH_GLASS: 1 } : {}) };
    if (glass) Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, forceSinglePass: true });
    chainCompile(m, m.name + "1", (sh) => {
      this._patchVertex(sh);
      sh.vertexShader = sh.vertexShader.replace(DENT, DENT + LOOK_VERT);
      const lights = THREE.ShaderChunk.lights_fragment_begin.replace("directLight.color *= gSh;", "directLight.color *= gSh;\n\t\t\t#if UNROLLED_LOOP_INDEX == 0\n\t\t\t\tvSunSh = gSh;\n\t\t\t#endif");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <dithering_pars_fragment>", "#include <dithering_pars_fragment>\n" + GLSL_NZ + GLSL_REFL + PARS) // after the shared uniforms
        .replace("#include <map_fragment>", LOOK_FRAG + (glass ? "\ndiffuseColor.a = mix( vVX.w, 0.9, vDull );" : ""))
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRough;")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vMetal;")
        .replace("#include <normal_fragment_maps>", NORMALS)
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = vEm;")
        .replace("#include <lights_fragment_begin>", lights)
        .replace("#include <lights_fragment_maps>", ENV)
        .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= vAo * ( 0.4 + 0.6 * vAo ); reflectedLight.directDiffuse *= ( 0.35 + 0.65 * vAo ) * ( vK == 18 ? mix( 0.10, 1.0, uGDay ) : 1.0 ); reflectedLight.directSpecular *= vAo;")
        .replace("#include <opaque_fragment>", OUT);
    });
    return m;
  }

  begin() { this.list.length = 0; }

  /** After the scene walk: matrices, paint, lamps and level of detail of every vehicle that was reached. */
  finish(camera) {
    const L = this.list, e = camera ? camera.matrixWorld.elements : null;
    const zoom = camera && camera.isPerspectiveCamera ? Math.tan((camera.fov * Math.PI) / 360) / 0.5774 : 1;
    for (const v of L) {
      const m = v.root.matrixWorld.elements;
      v.x = m[12]; v.y = m[13]; v.z = m[14];
      v.dist = e ? Math.hypot(e[12] - v.x, e[13] - v.y, e[14] - v.z) : 0;
    }
    L.sort((a, b) => a.dist - b.dist);
    const n = Math.min(L.length, this.rows), S = this.array;
    for (let i = 0; i < L.length; i++) {
      const v = L[i];
      if (i >= n) { v.row = -1; continue; }
      v.row = i;
      const d = Math.max(0, v.dist - 1.5) * zoom * this.lodBias, was = v.lod;
      let lod = d < LOD_D[0] ? 0 : d < LOD_D[1] ? 1 : d < LOD_D[2] ? 2 : 3;
      if (lod === was + 1 && d < LOD_D[was] * 1.08) lod = was; // do not flicker on the border
      v.lod = lod;
      v.far = lod > 1 && v.closed;
      v.write(S, i * F);
    }
    if (n) this.tex.needsUpdate = true;
  }

  dispose() {
    const k = sceneHooks.indexOf(this);
    if (k >= 0) sceneHooks.splice(k, 1);
    for (const m of [this.body, this.glass]) { m.removeFromParent(); m._matricesTexture?.dispose(); m._indirectTexture?.dispose(); }
    this.tex.dispose(); this.bodyMat.dispose(); this.glassMat.dispose(); this.depthMat.dispose();
  }
}

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _inv = new THREE.Matrix4();
/**
 * One vehicle. root is its scene object; nodes maps part names (hood, door, steer, w0...) to the objects that move them.
 * A part without a node follows the body.
 */
export class Vehicle {
  constructor(batch, typeName, root, body, nodes = {}) {
    const t = batch.data.types.get(typeName);
    this.batch = batch; this.type = t; this.root = root; this.body = body;
    this.nodes = t.parts.map((p) => nodes[p.n] || null);
    this.row = -1; this.lod = 0; this.dist = 0; this.x = this.y = this.z = 0; this.scale = 1;
    this.far = false; this.stale = false; this.closed = true; // closed: nobody can be seen inside from far away
    this.hidden = 0; this.open = false; this.glassGone = false;
    this.lights = 0; this.brake = 0; // lights 0 off, 1 on, -1 on in the dark
    this.car = new Float32Array(64);
    this.setPaint(0xffffff); this.setPaint2(0xffffff);
    const c = this.car;
    c[7] = 0.25; c[13] = -1; c[15] = Math.random(); c[16] = 1; c[19] = t.k;
    root._veh = this;
  }
  _rgb(o, hex) { _c.setHex(hex); this.car[o] = _c.r; this.car[o + 1] = _c.g; this.car[o + 2] = _c.b; }
  setPaint(hex, flake = 0.6) { this._rgb(0, hex); this.car[3] = flake; }
  setPaint2(hex) { this._rgb(4, hex); }
  get dirt() { return this.car[7]; } set dirt(v) { this.car[7] = v; }
  indicate(left, right) { this.car[10] = left; this.car[11] = right; }
  set reverse(v) { this.car[12] = v; }
  set siren(phase) { this.car[13] = phase; } // -1: off
  get burnt() { return this.car[14]; } set burnt(v) { this.car[14] = v; }
  set seed(v) { this.car[15] = v; }
  set dayLight(v) { this.car[16] = v; }
  set liveScreen(v) { this.car[17] = v ? 1 : 0; }
  set sign(v) { this.car[18] = v; }
  set livery(v) { this.car[20] = v; }
  set inside(v) { this.car[22] = v ? 1 : 0; } // the camera sits in the car: clear glass
  /** p: car space, r: metres. Reuses the smallest dent when all are taken. */
  dent(p, r) {
    const c = this.car;
    let k = -1, low = 1e9;
    for (let i = 0; i < DENTS; i++) {
      const o = 24 + i * 4;
      if (Math.hypot(c[o] - p.x, c[o + 1] - p.y, c[o + 2] - p.z) < 0.35 && c[o + 3] > 0) { c[o + 3] = Math.min(1.1, Math.max(c[o + 3], r) + r * 0.25); return; }
      if (c[o + 3] < low) { low = c[o + 3]; k = o; }
    }
    c[k] = p.x; c[k + 1] = p.y; c[k + 2] = p.z; c[k + 3] = Math.min(1.1, r);
    c[23] = 1;
  }
  repair() { this.car.fill(0, 23, 48); this.car[14] = 0; this.glassGone = false; this.repairs = (this.repairs || 0) + 1; }

  write(S, o) {
    const P = this.type.parts, k = this.type.k, body = this.body.matrixWorld.elements, far = this.far, root = this.root.matrixWorld.elements;
    let open = false;
    for (let i = 0; i < P.length; i++) {
      const node = this.nodes[i], w = P[i].inv, wheel = this.type.wheels && P[i].n.charCodeAt(0) !== 104 && /^[wb]\d/.test(P[i].n);
      let m = node && !far ? node.matrixWorld.elements : body, x = w[3], y = w[7], z = w[11];
      if (far) { m = root; if (wheel) { const p = this.type.wheels[+P[i].n.slice(1)]; x = p[0]; y = p[1]; z = p[2]; } else if (i) { x = y = z = 0; } }
      else if (node && i && !wheel && !open) { const a = m[8] * body[8] + m[9] * body[9] + m[10] * body[10], s = body[8] * body[8] + body[9] * body[9] + body[10] * body[10]; if ((P[i].n === "hood" || P[i].n === "door") && a < s * 0.995) open = true; }
      const q = o + i * 12;
      for (let r = 0; r < 3; r++) {
        const a = m[r], b = m[r + 4], c = m[r + 8];
        if (far && i && !wheel) { S[q + r * 4] = a * k; S[q + r * 4 + 1] = b * k; S[q + r * 4 + 2] = c * k; S[q + r * 4 + 3] = m[r + 12]; continue; }
        S[q + r * 4] = (a * w[0] + b * w[4] + c * w[8]) * k;
        S[q + r * 4 + 1] = (a * w[1] + b * w[5] + c * w[9]) * k;
        S[q + r * 4 + 2] = (a * w[2] + b * w[6] + c * w[10]) * k;
        S[q + r * 4 + 3] = a * x + b * y + c * z + m[r + 12];
      }
    }
    this.open = open;
    const on = (this.lit = this.lights < 0 ? this.batch.night : this.lights);
    this.car[8] = on;
    this.car[9] = Math.max(this.brake, on * 0.2);
    S.set(this.car, o + CAR * 4);
  }

  /** Where a ray meets the bodywork: { point, normal, glass } in world space, or null. */
  hit(origin, dir, max) {
    this.root.updateWorldMatrix(true, false);
    this.body.updateWorldMatrix(false, false);
    _inv.copy(this.body.matrixWorld).invert();
    _o.copy(origin).applyMatrix4(_inv); _d.copy(dir).transformDirection(_inv);
    const { P, glass } = this.type.hull, ox = _o.x, oy = _o.y, oz = _o.z, dx = _d.x, dy = _d.y, dz = _d.z;
    let best = max, hit = -1;
    for (let i = 0, t = 0; i < P.length; i += 9, t++) {
      if (glass[t] && this.glassGone) continue;
      const ax = P[i + 3] - P[i], ay = P[i + 4] - P[i + 1], az = P[i + 5] - P[i + 2], bx = P[i + 6] - P[i], by = P[i + 7] - P[i + 1], bz = P[i + 8] - P[i + 2];
      const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz;
      if (det < 1e-9) continue; // back faces: the ray is leaving
      const tx = ox - P[i], ty = oy - P[i + 1], tz = oz - P[i + 2], u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * az - tz * ay, qy = tz * ax - tx * az, qz = tx * ay - ty * ax, v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const s = (bx * qx + by * qy + bz * qz) / det;
      if (s > 0.01 && s < best) { best = s; hit = i; }
    }
    if (hit < 0) return null;
    const a = new THREE.Vector3(P[hit + 3] - P[hit], P[hit + 4] - P[hit + 1], P[hit + 5] - P[hit + 2]), b = new THREE.Vector3(P[hit + 6] - P[hit], P[hit + 7] - P[hit + 1], P[hit + 8] - P[hit + 2]);
    const local = new THREE.Vector3(ox + dx * best, oy + dy * best, oz + dz * best);
    const n = a.cross(b).normalize(), D = this.car;
    if (D[23] > 0.5) for (let i = 0; i < DENTS; i++) { // the skin is pushed in here (same formula as the shader)
      const o = 24 + i * 4, r = D[o + 3]; if (r <= 0) continue;
      const k = Math.max(0, 1 - ((local.x - D[o]) ** 2 + (local.y - D[o + 1]) ** 2 + (local.z - D[o + 2]) ** 2) / (r * r)) ** 2, l = Math.hypot(D[o], 0.12, D[o + 2] * 0.45) || 1;
      if (k > 0) { local.x -= (D[o] / l) * k * r * 0.34; local.y -= (0.12 / l) * k * r * 0.34; local.z -= ((D[o + 2] * 0.45) / l) * k * r * 0.34; }
    }
    return { local, point: local.clone().applyMatrix4(this.body.matrixWorld), normal: n.transformDirection(this.body.matrixWorld), glass: !!glass[hit / 9] };
  }
}
const _c = new THREE.Color();
