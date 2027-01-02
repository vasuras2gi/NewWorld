// =====================================================================================
//  HumanBatch: skinned people, all of them in two multi-draw calls (cloth + skin, hair).
//
//  The game animates a small rig of joints per person (CharacterFactory). This file turns those joints into a full
//  32-bone skeleton every frame and draws real bodies on it:
//    * hips are a little higher and arms a little longer on a real body than on the rig, so legs and arms are solved
//      with two-bone IK from the rig's own ankles and wrists. Feet stay planted, hands stay on the wheel.
//    * shoulders, elbows, hips, knees and the neck get a half-way bone, which keeps sleeves and knees from collapsing.
//    * a person is a handful of modules (head, hair, top, bottom, shoes, extras) picked from one shared vertex buffer,
//      each with four levels of detail. Colours are per person, so one shirt gives a hundred different shirts.
//
//  Nothing is registered or released: whoever is reached by updateSceneMatrices() this frame gets a row in the bone
//  texture, everybody else simply is not drawn.
//  Body shapes, clothes and textures: MakeHuman community assets (CC0), baked offline into public/humans.
// =====================================================================================
import * as THREE from "three";
import { chainCompile } from "./GfxShared.js";
import { sceneHooks } from "./RigidBatcher.js";
import { addAnatomy } from "./Anatomy.js";
import { FACES, lipsAt, lipTrack, NEUTRAL } from "../animation/Faces.js";

const NB = 32;
const NW = 8; // wounds per person
const W = NB * 3 + 8 + NW + NW / 4 + 2; // texels per person: 3 per bone, 8 tints, the wounds, how far each is torn open, the face
const FX = 32 + NW * 5; // where the face starts in Human.tint
const F = W * 4;
export const REGION = { raw: 0, skin: 1, top: 2, bottom: 3, shoes: 4, hair: 5, acc: 6, acc2: 7 };
const LOD_D = [9, 22, 48]; // metres (at 60 degrees field of view) where the next level starts

// ---- loading ------------------------------------------------------------------------------------------------------
export async function inflate(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " " + r.status);
  const b = new Uint8Array(await r.arrayBuffer());
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b.buffer; // the server already unpacked it
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

async function atlas(base, info, size, step) {
  const n = info.layers, S = info.size, half = size >> 1;
  const col = new Uint8Array(size * size * 4 * n), nrm = new Uint8Array(half * half * 2 * n);
  await Promise.all(info.files.map(async ([file, first, count]) => {
    const r = await fetch(base + file);
    if (!r.ok) throw new Error(file + " " + r.status);
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const k = size / S, cw = size * count, ch = size * 2.5;
    const cv = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(cw, ch) : Object.assign(document.createElement("canvas"), { width: cw, height: ch });
    const g = cv.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, 0, 0, S * count * k, S * 2.5 * k);
    bmp.close();
    for (let j = 0; j < count; j++) {
      const c = g.getImageData(j * size, 0, size, size).data, a = g.getImageData(j * size, size, size, size).data;
      let o = (first + j) * size * size * 4;
      for (let i = 0; i < c.length; i += 4, o += 4) { col[o] = c[i]; col[o + 1] = c[i + 1]; col[o + 2] = c[i + 2]; col[o + 3] = a[i]; }
      const x = g.getImageData(j * size, size * 2, half, half).data, y = g.getImageData(j * size + half, size * 2, half, half).data;
      o = (first + j) * half * half * 2;
      for (let i = 0; i < x.length; i += 4, o += 2) { nrm[o] = x[i]; nrm[o + 1] = y[i]; }
    }
    step();
  }));
  const tex = (data, s, format) => {
    const t = new THREE.DataArrayTexture(data, s, s, n);
    t.format = format;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = true;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; // tens of MB, not needed once on the GPU
    return t;
  };
  const color = tex(col, size, THREE.RGBAFormat), normal = tex(nrm, half, THREE.RGFormat);
  color.colorSpace = THREE.SRGBColorSpace;
  color.anisotropy = 4;
  return { color, normal };
}

/** Everything the bodies need, or a rejected promise (the caller then keeps the simple built-in bodies). */
// the shoes were fitted to a bare foot whose heel stands higher than its ball: puts heel and ball on one level
function levelSole(p, v0, n, scale) {
  const k = scale / 32767;
  for (const side of [-1, 1]) {
    let yh = 9, zh = 0, yb = 9, zb = 0;
    for (let i = v0; i < v0 + n; i++) {
      if (p[i * 4] * side <= 0) continue;
      const y = p[i * 4 + 1] * k, z = p[i * 4 + 2] * k;
      if (z > 0 && y < yh) { yh = y; zh = z; }
      if (z < -0.09 && y < yb) { yb = y; zb = z; }
    }
    if (yh > 1 || yb > 1) continue;
    const m = (yh - yb) / (zh - zb);
    for (let i = v0; i < v0 + n; i++) {
      if (p[i * 4] * side <= 0) continue;
      const y = p[i * 4 + 1] * k, z = p[i * 4 + 2] * k, f = Math.min(1, Math.max(0, (0.11 - y) / 0.07));
      if (f > 0) p[i * 4 + 1] = Math.round((y - (yb + m * (Math.max(z, zb) - zb)) * f) / k);
    }
  }
}

export async function loadHumans({ base = "/humans/", name = "humans", size = 512, onProgress = () => {} } = {}) {
  const info = await (await fetch(base + name + ".json")).json();
  let done = 1;
  const step = (v) => { onProgress(++done / (info.atlas.files.length + 2)); return v; };
  const [buf, tex] = await Promise.all([inflate(base + name + ".bin").then(step), atlas(base, info.atlas, size, step)]);
  const n = info.verts;
  let o = 0;
  const take = (T, count) => { const a = new T(buf, o, count); o += a.byteLength; return a; };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(take(Int16Array, n * 4), 4, true));
  geo.setAttribute("normal", new THREE.BufferAttribute(take(Int8Array, n * 4), 4, true));
  geo.setAttribute("uv", new THREE.BufferAttribute(take(Uint16Array, n * 2), 2, true));
  geo.setAttribute("aBi", new THREE.BufferAttribute(take(Uint8Array, n * 4), 4, false));
  geo.setAttribute("aBw", new THREE.BufferAttribute(take(Uint8Array, n * 4), 4, true));
  geo.setAttribute("aMat", new THREE.BufferAttribute(take(Uint8Array, n * 4), 4, false));
  const local = take(Uint16Array, info.idx), index = new Uint32Array(info.idx);
  const mods = new Map();
  for (const m of info.mods) {
    const v0 = m.v[0];
    for (const [s, c] of m.l) for (let i = s; i < s + c; i++) index[i] = local[i] + v0;
    mods.set(m.n, { name: m.n, lods: m.l, hair: m.n.startsWith("hair_"), head: /^(h[mf]\d|hair_|x_)/.test(m.n) });
  }
  for (const m of info.mods) if (m.n.startsWith("shoe_")) levelSole(geo.attributes.position.array, m.v[0], m.v[1], info.scale);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  const data = { info, geo, tex, mods, scale: info.scale };
  try { data.inner = addAnatomy(data, THREE); } catch (e) { console.warn("anatomy", e); }
  return data;
}

// ---- shader -------------------------------------------------------------------------------------------------------
const VERT = /* glsl */ `
	attribute vec4 aBi, aBw, aMat;
	uniform highp sampler2D uSkel;
	#ifdef HUMAN_LOOK
		varying vec2 vHUv; varying vec3 vHP, vHQ, vHB; varying vec4 vHM;
		flat varying vec3 vHR; // row, number of wounds, 1 = the flesh under the skin
		flat varying vec3 vHF; // folds of the face: smile, slant of the brows, snarl
	#endif
	void hBone( const in int b, const in int row, const in float w, inout vec4 r0, inout vec4 r1, inout vec4 r2 ) {
		int x = b * 3;
		r0 += texelFetch( uSkel, ivec2( x, row ), 0 ) * w;
		r1 += texelFetch( uSkel, ivec2( x + 1, row ), 0 ) * w;
		r2 += texelFetch( uSkel, ivec2( x + 2, row ), 0 ) * w;
	}
`;
const skinGLSL = (s) => /* glsl */ `
	int hId = int( getIndirectIndex( gl_DrawID ) + 0.5 ), hRow = hId % 1024;
	vec4 h0 = vec4( 0.0 ), h1 = vec4( 0.0 ), h2 = vec4( 0.0 );
	ivec4 hI = ivec4( aBi + 0.5 );
	hBone( hI.x, hRow, aBw.x, h0, h1, h2 );
	if ( aBw.y > 0.0 ) hBone( hI.y, hRow, aBw.y, h0, h1, h2 );
	if ( aBw.z > 0.0 ) hBone( hI.z, hRow, aBw.z, h0, h1, h2 );
	if ( aBw.w > 0.0 ) hBone( hI.w, hRow, aBw.w, h0, h1, h2 );
	const float hS = ${s.toFixed(4)};
	mat4 batchingMatrix = mat4(
		vec4( h0.x, h1.x, h2.x, 0.0 ) * hS, vec4( h0.y, h1.y, h2.y, 0.0 ) * hS,
		vec4( h0.z, h1.z, h2.z, 0.0 ) * hS, vec4( h0.w, h1.w, h2.w, 1.0 ) );
`;
const LOOK_VERT = /* glsl */ `
	{
		int code = int( aMat.y + 0.5 ), reg = code & 15, kind = code >> 4;
		vec4 tSkin = texelFetch( uSkel, ivec2( ${NB * 3 + 1}, hRow ), 0 ), tHair = texelFetch( uSkel, ivec2( ${NB * 3 + 5}, hRow ), 0 );
		vHP = vec3( 1.0 ); vHQ = vec3( 1.0 );
		if ( reg == 1 ) { vHP = tSkin.rgb * 2.0; vHQ = min( tHair.rgb, tSkin.rgb * 0.8 ) * 2.0; } // brows, stubble, scalp
		else if ( reg == 5 ) vHP = vHQ = tHair.rgb * 2.0;
		float lay = aMat.x > 254.5 ? tSkin.w : aMat.x;
		if ( reg > 1 && reg != 5 ) {
			vec4 tR = texelFetch( uSkel, ivec2( ${NB * 3} + reg, hRow ), 0 ); // colour, and optionally another cloth
			vHQ = tR.rgb * 2.0;
			if ( tR.w > 0.5 && aMat.x < 254.5 ) lay = tR.w - 1.0;
		}
		// layer, ambient occlusion, roughness, kind
		float rough = kind == 0 ? 0.86 : kind == 1 ? 0.55 : kind == 2 ? 0.52 : kind == 3 ? 0.10 : kind == 4 ? 0.46 : 0.30;
		vHM = vec4( lay, kind == 3 ? max( aMat.z / 255.0, 0.72 ) : aMat.z / 255.0, rough, float( kind ) );
		vHUv = uv;
		vHB = position * hS;
		vec3 vHPos = vHB;
		vHF = vec3( 0.0 );
		if ( aBi.x > 2.5 && aBi.x < 3.5 || aBi.x > 29.5 ) { // the face: corners of the mouth, cheeks, brows, lips
			vec4 fA = texelFetch( uSkel, ivec2( ${NB * 3 + 8 + NW + NW / 4}, hRow ), 0 ), fB = texelFetch( uSkel, ivec2( ${NB * 3 + 9 + NW + NW / 4}, hRow ), 0 );
			float fr = smoothstep( 0.05, 0.09, -vHPos.z ), ax = abs( vHPos.x ), sx = clamp( vHPos.x / 0.014, -1.0, 1.0 ), my = vHPos.y - fB.z, ey = vHPos.y - fB.w;
			if ( fr > 0.0 && fB.z > 0.5 && ( dot( abs( fA ), vec4( 1.0 ) ) + abs( fB.x ) ) > 0.01 ) {
				#define G2( a, sa, b, sb ) exp( - ( a ) * ( a ) / ( sa * sa ) - ( b ) * ( b ) / ( sb * sb ) )
				vec3 m = vec3( 0.0 );
				float co = G2( ax - 0.025, 0.017, my, 0.015 ), up = max( fA.x, 0.0 ), lip = G2( ax, 0.030, my, 0.013 );
				m += vec3( sx * 0.0055 * up, 0.0085 * fA.x, 0.0030 * up ) * co;
				m += vec3( sx * 0.0015, 0.0042, -0.0030 ) * up * G2( ax - 0.036, 0.018, my - 0.032, 0.017 );
				float br = smoothstep( 0.004, 0.012, ey ) * exp( - ( ey - 0.018 ) * ( ey - 0.018 ) / 0.00028 );
				m.y += br * ( fA.y * 0.0060 * exp( - ( ax - 0.03 ) * ( ax - 0.03 ) / 0.0009 ) + fA.z * ( -0.0068 * exp( - ( ax - 0.012 ) * ( ax - 0.012 ) / 0.00022 ) + 0.0030 * exp( - ( ax - 0.044 ) * ( ax - 0.044 ) / 0.00026 ) ) );
				m.x -= br * sx * max( fA.z, 0.0 ) * 0.0028 * exp( - ( ax - 0.012 ) * ( ax - 0.012 ) / 0.00025 );
				m += vec3( - vHPos.x * 0.30, 0.0, - 0.0055 ) * fB.x * lip * step( 0.0, fB.x );
				m += vec3( - vHPos.x * 0.16, 0.0, 0.0 ) * fB.x * lip * step( fB.x, 0.0 );
				m += vec3( 0.0, 0.0042, -0.0008 ) * fA.w * G2( ax - 0.010, 0.017, my - 0.009, 0.0065 ) * step( aBi.x, 29.5 );
				m.y += 0.0026 * fA.w * G2( ax - 0.017, 0.010, my - 0.028, 0.012 );
				transformed += m * fr / hS;
				vHF = fA.xzw;
			}
		}
		vHR = vec3( float( hRow ), texelFetch( uSkel, ivec2( ${NB * 3}, hRow ), 0 ).w, float( hId / 1024 ) );
		// the same body once more, a little smaller: the flesh under skin and clothes
		if ( vHR.z > 0.5 ) transformed -= normal * ( aBi.x > 1.5 && aBi.x < 3.5 || aBi.x > 29.5 ? 0.0035 : 0.0075 ) / hS;
	}
`;
const FRAG = /* glsl */ `
	uniform mediump sampler2DArray uHAtlas, uHNrm;
	uniform float uHDetail;
	uniform highp sampler2D uSkel;
	varying vec2 vHUv; varying vec3 vHP, vHQ, vHB; varying vec4 vHM;
	flat varying vec3 vHR, vHF;
	float hNoise( vec3 p ) {
		vec3 i = floor( p ), f = fract( p );
		f = f * f * ( 3.0 - 2.0 * f );
		vec4 a = vec4( 0.0, 57.0, 113.0, 170.0 ) + dot( i, vec3( 1.0, 57.0, 113.0 ) );
		vec4 l = fract( sin( a ) * 43758.5453 ), h = fract( sin( a + 1.0 ) * 43758.5453 );
		vec4 m = mix( l, h, f.x );
		vec2 n = mix( m.xz, m.yw, f.y );
		return mix( n.x, n.y, f.z );
	}
	// b.x: soaked in blood, b.y: the hole of a bullet, b.z: torn flesh around it
	// q: distance from the middle of the nearest torn opening (1 = its rim); y counts big ones only (they break bone)
	void hWounds( const in float n, inout vec3 b, inout vec2 q ) {
		int row = int( vHR.x + 0.5 ), cnt = int( vHR.y + 0.5 );
		for ( int i = 0; i < cnt; i ++ ) {
			vec4 w = texelFetch( uSkel, ivec2( ${NB * 3 + 8} + i, row ), 0 );
			vec3 d = vHB - w.xyz;
			float e = length( d ), o = texelFetch( uSkel, ivec2( ${NB * 3 + 8 + NW} + i / 4, row ), 0 )[ i % 4 ];
			if ( e > w.w * 2.6 && e > o * 1.6 ) continue;
			if ( d.y < 0.0 ) d *= vec3( 1.5, 0.42, 1.5 ); // it runs down
			b.x = max( b.x, 1.0 - smoothstep( 0.62, 0.96, length( d ) / w.w + n ) );
			if ( o > 0.0 ) {
				float r = e / o + n * 0.55;
				q.x = min( q.x, r );
				if ( o > 0.045 ) q.y = min( q.y, r );
			} else {
				float r = e / 0.0075 + n * 1.1;
				b.y = max( b.y, 1.0 - smoothstep( 0.62, 1.0, r ) );
				b.z = max( b.z, 1.0 - smoothstep( 1.3, 2.1, r ) );
			}
		}
	}
	#ifdef HUMAN_GORE
	vec3 hFlesh( const in vec3 p ) { // muscle in strands, wet, with streaks of fat
		float f = hNoise( p * vec3( 210.0, 26.0, 210.0 ) ), m = hNoise( p * 45.0 );
		vec3 c = mix( vec3( 0.075, 0.004, 0.004 ), vec3( 0.36, 0.035, 0.026 ), f * 0.75 + m * 0.25 );
		return mix( c, vec3( 0.52, 0.30, 0.15 ), smoothstep( 0.70, 0.86, hNoise( p * 62.0 + 7.0 ) ) * 0.55 );
	}
	vec3 hOrgan( const in int k, const in vec3 p, inout float rough ) {
		float a = hNoise( p * 40.0 ), f = hNoise( p * 150.0 ), v = 1.0 - smoothstep( 0.0, 0.055, abs( hNoise( p * 75.0 + 3.0 ) - 0.5 ) ); // v: fine vessels
		vec3 c;
		if ( k == 0 ) { rough = 0.5; c = mix( vec3( 0.50, 0.39, 0.25 ), vec3( 0.72, 0.62, 0.46 ), a ) * ( 0.8 + 0.25 * f ); }
		else if ( k == 1 ) { c = mix( vec3( 0.26, 0.012, 0.012 ), vec3( 0.42, 0.035, 0.028 ), a ); c = mix( c, vec3( 0.60, 0.40, 0.17 ), smoothstep( 0.62, 0.80, hNoise( p * 55.0 + 11.0 ) ) * 0.7 ); c = mix( c, vec3( 0.10, 0.008, 0.02 ), v * 0.7 ); }
		else if ( k == 2 ) c = mix( vec3( 0.42, 0.13, 0.12 ), vec3( 0.60, 0.27, 0.24 ), a ) * ( 0.72 + 0.4 * f );
		else if ( k == 3 ) { c = mix( vec3( 0.52, 0.22, 0.17 ), vec3( 0.66, 0.36, 0.27 ), a ); c = mix( c, vec3( 0.32, 0.03, 0.03 ), v * 0.6 ); }
		else if ( k == 4 ) c = mix( vec3( 0.13, 0.014, 0.010 ), vec3( 0.23, 0.032, 0.020 ), a );
		else if ( k == 5 ) { c = mix( vec3( 0.46, 0.22, 0.19 ), vec3( 0.62, 0.38, 0.33 ), a ); c = mix( c, vec3( 0.30, 0.02, 0.02 ), v * 0.75 ); }
		else if ( k == 6 ) { rough = 0.8; c = vec3( 0.020, 0.004, 0.004 ); }
		else if ( k == 7 ) c = vec3( 0.56, 0.50, 0.44 ) * ( 0.8 + 0.3 * f );
		else if ( k == 8 ) { rough = 0.3; c = vec3( 0.70, 0.63, 0.50 ); }
		else if ( k == 9 ) c = mix( vec3( 0.34, 0.03, 0.03 ), vec3( 0.46, 0.09, 0.07 ), a );
		else { c = mix( vec3( 0.46, 0.21, 0.14 ), vec3( 0.58, 0.33, 0.22 ), a ); c = mix( c, vec3( 0.28, 0.03, 0.03 ), v * 0.5 ); }
		// smeared with blood, less on what stands out
		float s = smoothstep( 0.46, 0.72, hNoise( p * 24.0 + 5.0 ) * 0.75 + f * 0.25 );
		return mix( c, vec3( 0.16, 0.007, 0.006 ), s * ( k == 0 || k == 8 ? 0.62 : 0.5 ) );
	}
	#endif
`;
const LOOK_FRAG = /* glsl */ `
	vec3 hCoord = vec3( vHUv, floor( vHM.x + 0.5 ) );
	vec4 hTex = texture( uHAtlas, hCoord );
	float hSkin = step( abs( vHM.w - 1.0 ), 0.3 ), hHair = step( abs( vHM.w - 2.0 ), 0.3 );
	#ifdef HUMAN_HAIR
		float hDz = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
		if ( hTex.a < mix( 0.42, 0.24 + hDz * 0.36, smoothstep( 1.8, 6.0, length( vViewPosition ) ) ) ) discard; // close up the dither showed as black dots
	#endif
	diffuseColor.rgb = hTex.rgb * mix( vHP, vHQ, hTex.a ) * mix( 0.74, 1.0, vHM.y );
	float hBeard = hSkin * hTex.a;
	if ( hSkin > 0.5 && dot( abs( vHF ), vec3( 1.0 ) ) > 0.02 ) { // folds beside the nose, between the brows
		float hAx = abs( vHB.x ), hMy = vHB.y - texelFetch( uSkel, ivec2( ${NB * 3 + 9 + NW + NW / 4}, int( vHR.x + 0.5 ) ), 0 ).z;
		float fold = max( max( vHF.x, 0.0 ), vHF.z * 0.8 ) * exp( - pow( ( hAx - 0.022 - ( 0.030 - hMy ) * 0.42 ) / 0.0032, 2.0 ) ) * smoothstep( 0.002, 0.010, hMy ) * smoothstep( 0.034, 0.024, hMy );
		float frown = max( vHF.y, 0.0 ) * exp( - pow( ( hAx - 0.0062 ) / 0.0020, 2.0 ) ) * smoothstep( 0.066, 0.074, hMy ) * smoothstep( 0.098, 0.086, hMy );
		diffuseColor.rgb *= 1.0 - 0.38 * clamp( fold + frown, 0.0, 1.0 ) * step( vHB.z, -0.07 );
	}
	vec3 hBlood = vec3( 0.0 );
	float hWet = 0.0, hGoreR = 0.25;
	if ( vHR.y > 0.5 ) {
		float hn = ( hNoise( vHB * 38.0 ) - 0.5 ) * 0.55 + ( hNoise( vHB * 130.0 ) - 0.5 ) * 0.30;
		vec2 hq = vec2( 9.0 );
		hWounds( hn, hBlood, hq );
		#ifdef HUMAN_HAIR
			if ( hq.x < 1.0 ) discard;
		#endif
		#ifdef HUMAN_GORE
			bool organ = vHM.w > 5.5;
			int pal = int( vHM.x + 0.5 );
			if ( organ ? ( ( pal == 0 || pal > 6 && pal < 9 ) && hq.y < 0.5 ) : vHR.z > 0.5 ? hq.x < 0.80 || hq.x > 1.2 : hq.x < 1.0 ) discard;
			if ( organ ) {
				diffuseColor.rgb = hOrgan( pal, vHB, hGoreR );
				if ( pal == 0 ) diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.20, 0.012, 0.010 ), ( 1.0 - smoothstep( 0.5, 0.62, hq.y ) ) * 0.85 ); // splintered edge
				hWet = 1.0;
			} else if ( vHR.z > 0.5 || ! gl_FrontFacing ) {
				diffuseColor.rgb = hFlesh( vHB ) * ( gl_FrontFacing ? 1.0 : 0.45 );
				hWet = 1.0;
			} else hBlood.z = max( hBlood.z, 1.0 - smoothstep( 1.02, 1.16, hq.x ) );
		#else
			hBlood.z = max( hBlood.z, 1.0 - smoothstep( 0.95, 1.1, hq.x ) );
			hBlood.y = max( hBlood.y, ( 1.0 - smoothstep( 0.5, 0.95, hq.x ) ) * 0.7 );
		#endif
		if ( hWet < 0.5 ) {
			// old blood is dark and dry at the edge of the stain, fresh and wet near the wound
			vec3 stain = mix( vec3( 0.075, 0.004, 0.003 ), vec3( 0.165, 0.007, 0.006 ), smoothstep( 0.35, 1.0, hBlood.x ) );
			diffuseColor.rgb = mix( diffuseColor.rgb, stain, hBlood.x * 0.93 );
			diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.05, 0.003, 0.003 ), vec3( 0.40, 0.045, 0.035 ), hSkin * 0.8 + 0.2 ), hBlood.z * 0.9 );
			diffuseColor.rgb *= 1.0 - 0.94 * hBlood.y;
		} else { hSkin = 0.0; hBeard = 0.0; hBlood = vec3( 0.0 ); }
	}
`;
const NORMAL_FRAG = /* glsl */ `
	float hDist = length( vViewPosition );
	#ifdef HUMAN_GORE
	if ( hWet > 0.5 ) { // no texture in here: small bumps from the noise itself
		vec3 hp = vHB * 95.0, dq = vec3( hNoise( hp + vec3( 0.12, 0.0, 0.0 ) ), hNoise( hp + vec3( 0.0, 0.12, 0.0 ) ), hNoise( hp + vec3( 0.0, 0.0, 0.12 ) ) ) - hNoise( hp );
		normal = normalize( normal - dq * 2.2 );
	} else
	#endif
	if ( uHDetail > 0.0 && hDist < 26.0 ) {
		vec2 hN = ( texture( uHNrm, hCoord ).xy * 2.0 - 1.0 ) * uHDetail * ( 1.0 - smoothstep( 14.0, 26.0, hDist ) );
		vec3 dp0 = dFdx( vViewPosition ), dp1 = dFdy( vViewPosition );
		vec2 du0 = dFdx( vHUv ), du1 = dFdy( vHUv );
		vec3 c1 = cross( dp1, normal ), c0 = cross( normal, dp0 );
		vec3 hT = c1 * du0.x + c0 * du1.x, hB = c1 * du0.y + c0 * du1.y;
		float hD = max( dot( hT, hT ), dot( hB, hB ) );
		if ( hD > 0.0 ) normal = normalize( normal - ( hT * hN.x - hB * hN.y ) * inversesqrt( hD ) );
	}
`;
// light that travels through skin, a soft rim so people read against a busy street, and a bright band along the hair
const LIGHT_FRAG = /* glsl */ `
	{
		vec3 Nv = normalize( normal ), Vv = normalize( vViewPosition ), Lv = normalize( uGSunV );
		float ndl = dot( Nv, Lv ), ndv = clamp( dot( Nv, Vv ), 0.0, 1.0 );
		float sunK = uGSunI * ( 1.0 - smoothstep( 18.0, 40.0, hDist ) );
		if ( hSkin > 0.5 && sunK > 0.01 && uGSss > 0.01 ) {
			float wrap = clamp( ( ndl + 0.5 ) / 1.5, 0.0, 1.0 );
			float band = wrap * wrap * ( 1.0 - clamp( ndl, 0.0, 1.0 ) );
			float back = pow( clamp( dot( Vv, -Lv ), 0.0, 1.0 ), 2.5 ), thin = ( 1.0 - ndv ) * ( 1.0 - ndv );
			outgoingLight += vec3( 0.95, 0.30, 0.16 ) * ( band * 0.42 + thin * back * 0.8 ) * uGSunCol * diffuseColor.rgb * sunK * uGSss * vHM.y;
		}
		if ( hHair > 0.5 ) { // the sun's shine on dark hair stays dark: a bright patch on the crown reads as a bald spot
			float hl = dot( outgoingLight, vec3( 0.3, 0.6, 0.1 ) ), lim = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) * 1.3 + 0.008;
			lim *= mix( 0.75, 3.2, smoothstep( 0.30, 0.85, hTex.r ) ) ; // single strands may catch the light
			outgoingLight *= lim / ( lim + max( 0.0, hl - lim ) * 0.8 );
		}
		float rimF = pow( 1.0 - ndv, 3.5 ), backlit = clamp( dot( Vv, -Lv ) * 0.6 + 0.4, 0.0, 1.0 );
		vec3 rimCol = mix( uGSkyHor * vec3( 0.85, 0.95, 1.15 ), uGSunCol, backlit * uGSunI * 0.8 );
		outgoingLight += rimCol * rimF * ( 0.035 + 0.13 * backlit * uGSunI + 0.02 * ( 1.0 - uGDay ) ) * vHM.y * ( 1.0 - smoothstep( 30.0, 70.0, hDist ) );
	}
`;

// ---- drawing ------------------------------------------------------------------------------------------------------
const _m = new THREE.Matrix4(), _fr = new THREE.Frustum(), _sp = new THREE.Sphere();

class HumanMesh extends THREE.BatchedMesh {
  constructor(owner, hair, capacity, gore = false) {
    super(capacity, 1, 1, gore ? owner.goreMat : hair ? owner.hairMat : owner.bodyMat);
    this.gore = gore; // people who are torn open somewhere: skin, the flesh under it, and what is inside
    this.owner = owner;
    this.hairPass = hair;
    this.geometry = owner.data.geo;
    this._geometryInitialized = true;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
    this.receiveShadow = true;
    this.castShadow = !hair && !gore;
    this.name = owner.name + (hair ? "Hair" : gore ? "Gore" : "");
    if (!hair) this.customDepthMaterial = owner.depthMat;
  }
  fill(camera, shadow) {
    _fr.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    const ids = this._indirectTexture.image.data, st = this._multiDrawStarts, ct = this._multiDrawCounts, max = this._maxInstanceCount;
    let n = 0;
    for (const h of this.owner.list) {
      if (h.row < 0 || (shadow && (!h.cast || h.dist > 46))) continue;
      _sp.center.set(h.x, h.y, h.z_);
      _sp.radius = 1.25 * h.scale;
      if (!_fr.intersectsSphere(_sp)) continue;
      const lod = shadow ? Math.min(3, h.lod + 1) : h.lod;
      const open = h.inner && (h.owner || h).open > 0 && h.dist < 40;
      if (this.gore ? !open : open && !shadow && !this.hairPass) continue;
      const mods = this.hairPass ? h.hairMods : h.mods;
      for (let i = 0; i < mods.length; i++) {
        const m = mods[i];
        if (m.head && h.noHead) continue;
        const r = m.lods[lod];
        if (!r[1] || n >= max) continue;
        st[n] = r[0] * 4;
        ct[n] = r[1];
        ids[n++] = h.row;
        if (this.gore && n < max) { st[n] = st[n - 1]; ct[n] = ct[n - 1]; ids[n++] = h.row + 1024; }
      }
      if (this.gore) for (const m of h.inner) {
        if (n >= max || (m.head && h.noHead)) continue;
        st[n] = m.lods[0][0] * 4; ct[n] = m.lods[0][1]; ids[n++] = h.row;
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

export class HumanBatch {
  constructor(scene, data, { rows = 160, name = "humans", detail = 1 } = {}) {
    this.data = data;
    this.name = name;
    this.rows = rows;
    this.list = [];
    this.lodBias = 1;
    this.time = performance.now() * 0.001;
    this.dt = 0;
    this.array = new Float32Array(F * rows);
    this.skel = new THREE.DataTexture(this.array, W, rows, THREE.RGBAFormat, THREE.FloatType);
    this.skel.needsUpdate = true;
    this.uniforms = { uSkel: { value: this.skel }, uHAtlas: { value: data.tex.color }, uHNrm: { value: data.tex.normal }, uHDetail: { value: detail } };
    this.bodyMat = this._material(false);
    this.hairMat = this._material(true);
    this.goreMat = this._material(false, true);
    this.depthMat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    this.depthMat.onBeforeCompile = (sh) => this._patchVertex(sh);
    this.depthMat.customProgramCacheKey = () => "humanDepth1";
    this.body = new HumanMesh(this, false, rows * 8);
    this.hair = new HumanMesh(this, true, rows * 3);
    this.goreMesh = new HumanMesh(this, false, 600, true);
    scene.add(this.body, this.hair, this.goreMesh);
    sceneHooks.push(this);
  }

  _patchVertex(sh) {
    sh.uniforms.uSkel = this.uniforms.uSkel;
    sh.vertexShader = sh.vertexShader
      .replace("#include <batching_pars_vertex>", "#include <batching_pars_vertex>\n" + VERT)
      .replace("#include <batching_vertex>", skinGLSL(this.data.scale))
      // bones only turn and scale evenly, so no per-axis correction (it divides by zero where a lost limb is folded away)
      .replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalMatrix * ( mat3( batchingMatrix ) * objectNormal + vec3( 0.0, 1e-5, 0.0 ) );");
  }

  _material(hair, gore = false) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: hair || gore ? THREE.DoubleSide : THREE.FrontSide });
    m.name = hair ? "humanHair" : gore ? "humanGore" : "human";
    m.defines = { ...m.defines, HUMAN_LOOK: 1, ...(hair ? { HUMAN_HAIR: 1 } : {}), ...(gore ? { HUMAN_GORE: 1 } : {}) };
    chainCompile(m, hair ? "humanHair3" : gore ? "humanGore3" : "human3", (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      this._patchVertex(sh);
      sh.vertexShader = sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + LOOK_VERT);
      // what is inside lies a little deeper along the line of sight, so it never pokes through tight clothes
      if (gore) sh.vertexShader = sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n\tgl_Position = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 + ( vHM.w > 5.5 ? 0.016 : vHR.z > 0.5 ? 0.003 : 0.0 ) / max( 0.1, length( mvPosition.xyz ) ) ), 1.0 );");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\n" + FRAG)
        .replace("#include <map_fragment>", LOOK_FRAG)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix( mix( mix( vHM.z, 0.62, hBeard ), 0.28, hBlood.x ), hGoreR, hWet );")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = step( 4.7, vHM.w ) * 0.85 * ( 1.0 - hWet );")
        .replace("#include <normal_fragment_maps>", NORMAL_FRAG)
        .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= vHM.y * mix( 1.30, 1.75, hSkin ); reflectedLight.indirectSpecular *= vHM.y * vHM.y; reflectedLight.directSpecular *= vHM.y;")
        .replace("#include <opaque_fragment>", LIGHT_FRAG + "\n#include <opaque_fragment>");
    });
    return m;
  }

  begin() {
    this.list.length = 0;
    const t = performance.now() * 0.001;
    this.dt = Math.min(0.1, Math.max(0, t - this.time));
    this.time = t;
  }

  /** After the scene walk: bones, tints and level of detail for everybody who was reached. */
  finish(camera) {
    const L = this.list, e = camera ? camera.matrixWorld.elements : null;
    const zoom = camera && camera.isPerspectiveCamera ? Math.tan((camera.fov * Math.PI) / 360) / 0.5774 : 1;
    for (const h of L) {
      if (h.p) { h.x = h.p[0]; h.y = h.p[1]; h.z_ = h.p[2]; }
      else { const p = h.rig.pelvis.matrixWorld.elements; h.x = p[12]; h.y = p[13]; h.z_ = p[14]; }
      h.dist = e ? Math.hypot(e[12] - h.x, e[13] - h.y, e[14] - h.z_) : 0;
    }
    if (L.length > this.rows) L.sort((a, b) => a.dist - b.dist);
    const n = Math.min(L.length, this.rows), S = this.array;
    for (let i = 0; i < L.length; i++) {
      const h = L[i];
      if (i >= n) { h.row = -1; continue; }
      h.row = i;
      const d = h.dist * zoom * this.lodBias;
      h.lod = d < LOD_D[0] ? 0 : d < LOD_D[1] ? 1 : d < LOD_D[2] ? 2 : 3;
      if (h.p) solvePiece(h, S, i * F); else solve(h, S, i * F);
      S.set(h.tint, i * F + NB * 12);
    }
    if (n) this.skel.needsUpdate = true;
  }

  dispose() {
    const k = sceneHooks.indexOf(this);
    if (k >= 0) sceneHooks.splice(k, 1);
    for (const m of [this.body, this.hair, this.goreMesh]) { m.removeFromParent(); m._matricesTexture?.dispose(); m._indirectTexture?.dispose(); }
    this.skel.dispose(); this.bodyMat.dispose(); this.hairMat.dispose(); this.goreMat.dispose(); this.depthMat.dispose();
  }
}

// ---- skeleton -----------------------------------------------------------------------------------------------------
const B = {};
["pelvis", "spine", "neck", "head", "lArmH", "lArm", "lElbowH", "lElbow", "lHand", "lCurlA", "lCurlB", "lThumb",
  "rArmH", "rArm", "rElbowH", "rElbow", "rHand", "rCurlA", "rCurlB", "rThumb", "lLegH", "lLeg", "lKneeH", "lKnee", "lAnkle",
  "rLegH", "rLeg", "rKneeH", "rKnee", "rAnkle", "jaw", "lids"].forEach((n, i) => { B[n] = i * 12; });

let S_ = null, o_ = 0; // output array and the current person's offset
const Q = new Float64Array(NB * 4); // quaternion of every direct bone (bind -> now), index = B/3

// rotation columns x,y,z (already scaled by s) with a bind frame f (row major) and bind origin O; c = where O is now
function put(b, xx, xy, xz, yx, yy, yz, zx, zy, zz, f, O, cx, cy, cz) {
  let m0, m1, m2, m3, m4, m5, m6, m7, m8;
  if (f) {
    m0 = xx * f[0] + yx * f[1] + zx * f[2]; m1 = xx * f[3] + yx * f[4] + zx * f[5]; m2 = xx * f[6] + yx * f[7] + zx * f[8];
    m3 = xy * f[0] + yy * f[1] + zy * f[2]; m4 = xy * f[3] + yy * f[4] + zy * f[5]; m5 = xy * f[6] + yy * f[7] + zy * f[8];
    m6 = xz * f[0] + yz * f[1] + zz * f[2]; m7 = xz * f[3] + yz * f[4] + zz * f[5]; m8 = xz * f[6] + yz * f[7] + zz * f[8];
  } else { m0 = xx; m1 = yx; m2 = zx; m3 = xy; m4 = yy; m5 = zy; m6 = xz; m7 = yz; m8 = zz; }
  const S = S_, i = o_ + b;
  S[i] = m0; S[i + 1] = m1; S[i + 2] = m2; S[i + 3] = cx - m0 * O[0] - m1 * O[1] - m2 * O[2];
  S[i + 4] = m3; S[i + 5] = m4; S[i + 6] = m5; S[i + 7] = cy - m3 * O[0] - m4 * O[1] - m5 * O[2];
  S[i + 8] = m6; S[i + 9] = m7; S[i + 10] = m8; S[i + 11] = cz - m6 * O[0] - m7 * O[1] - m8 * O[2];
}

function quat(b, k) { // k = 1 / scale
  const S = S_, i = o_ + b, q = b / 3;
  const a = S[i] * k, c = S[i + 5] * k, d = S[i + 10] * k, t = a + c + d;
  let x, y, z, w;
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); w = 0.25 / s; x = (S[i + 9] - S[i + 6]) * k * s; y = (S[i + 2] - S[i + 8]) * k * s; z = (S[i + 4] - S[i + 1]) * k * s; }
  else if (a > c && a > d) { const s = 2 * Math.sqrt(Math.max(1e-9, 1 + a - c - d)); w = (S[i + 9] - S[i + 6]) * k / s; x = 0.25 * s; y = (S[i + 1] + S[i + 4]) * k / s; z = (S[i + 2] + S[i + 8]) * k / s; }
  else if (c > d) { const s = 2 * Math.sqrt(Math.max(1e-9, 1 + c - a - d)); w = (S[i + 2] - S[i + 8]) * k / s; x = (S[i + 1] + S[i + 4]) * k / s; y = 0.25 * s; z = (S[i + 6] + S[i + 9]) * k / s; }
  else { const s = 2 * Math.sqrt(Math.max(1e-9, 1 + d - a - c)); w = (S[i + 4] - S[i + 1]) * k / s; x = (S[i + 2] + S[i + 8]) * k / s; y = (S[i + 6] + S[i + 9]) * k / s; z = 0.25 * s; }
  Q[q] = x; Q[q + 1] = y; Q[q + 2] = z; Q[q + 3] = w;
}

// bone half way between parent and child, turning about the child's joint
function half(b, p, c, s, O, cx, cy, cz) {
  const i = p / 3, j = c / 3;
  const d = Q[i] * Q[j] + Q[i + 1] * Q[j + 1] + Q[i + 2] * Q[j + 2] + Q[i + 3] * Q[j + 3] < 0 ? -1 : 1;
  let x = Q[i] + Q[j] * d, y = Q[i + 1] + Q[j + 1] * d, z = Q[i + 2] + Q[j + 2] * d, w = Q[i + 3] + Q[j + 3] * d;
  const l = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
  x *= l; y *= l; z *= l; w *= l;
  const S = S_, k = o_ + b, x2 = x + x, y2 = y + y, z2 = z + z;
  const m0 = (1 - y * y2 - z * z2) * s, m1 = (x * y2 - w * z2) * s, m2 = (x * z2 + w * y2) * s;
  const m3 = (x * y2 + w * z2) * s, m4 = (1 - x * x2 - z * z2) * s, m5 = (y * z2 - w * x2) * s;
  const m6 = (x * z2 - w * y2) * s, m7 = (y * z2 + w * x2) * s, m8 = (1 - x * x2 - y * y2) * s;
  S[k] = m0; S[k + 1] = m1; S[k + 2] = m2; S[k + 3] = cx - m0 * O[0] - m1 * O[1] - m2 * O[2];
  S[k + 4] = m3; S[k + 5] = m4; S[k + 6] = m5; S[k + 7] = cy - m3 * O[0] - m4 * O[1] - m5 * O[2];
  S[k + 8] = m6; S[k + 9] = m7; S[k + 10] = m8; S[k + 11] = cz - m6 * O[0] - m7 * O[1] - m8 * O[2];
}

const _d = new Float64Array(12);
// a turn by `a` about the axis (ax,ay,az) through the point p, in bind space: rows of a 3x4 matrix
function turn(out, ax, ay, az, a, p) {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  out[0] = t * ax * ax + c; out[1] = t * ax * ay - s * az; out[2] = t * ax * az + s * ay;
  out[4] = t * ax * ay + s * az; out[5] = t * ay * ay + c; out[6] = t * ay * az - s * ax;
  out[8] = t * ax * az - s * ay; out[9] = t * ay * az + s * ax; out[10] = t * az * az + c;
  out[3] = p[0] - out[0] * p[0] - out[1] * p[1] - out[2] * p[2];
  out[7] = p[1] - out[4] * p[0] - out[5] * p[1] - out[6] * p[2];
  out[11] = p[2] - out[8] * p[0] - out[9] * p[1] - out[10] * p[2];
}
// child = parent * local (both 3x4, rows)
function mul(b, p, m) {
  const S = S_, i = o_ + p, j = o_ + b;
  for (let r = 0; r < 12; r += 4) {
    const a0 = S[i + r], a1 = S[i + r + 1], a2 = S[i + r + 2], a3 = S[i + r + 3];
    S[j + r] = a0 * m[0] + a1 * m[4] + a2 * m[8]; S[j + r + 1] = a0 * m[1] + a1 * m[5] + a2 * m[9];
    S[j + r + 2] = a0 * m[2] + a1 * m[6] + a2 * m[10]; S[j + r + 3] = a0 * m[3] + a1 * m[7] + a2 * m[11] + a3;
  }
}
function copyBone(b, p) { S_.copyWithin(o_ + b, o_ + p, o_ + p + 12); }
function collapse(bones, x, y, z) {
  for (const b of bones) { const i = o_ + b; S_.fill(0, i, i + 12); S_[i + 3] = x; S_[i + 7] = y; S_[i + 11] = z; }
}

// two-bone limb: root r, target t, lengths a b, hint h (rig elbow / knee) and the direction the joint bends when straight
const _j = new Float64Array(3);
function joint(rx, ry, rz, tx, ty, tz, a, b, hx, hy, hz, fx, fy, fz) {
  let dx = tx - rx, dy = ty - ry, dz = tz - rz;
  const L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, d = Math.min(L, (a + b) * 0.9999);
  dx /= L; dy /= L; dz /= L;
  let px = hx - rx + fx, py = hy - ry + fy, pz = hz - rz + fz;
  let k = px * dx + py * dy + pz * dz;
  px -= dx * k; py -= dy * k; pz -= dz * k;
  let l = Math.sqrt(px * px + py * py + pz * pz);
  if (l < 1e-6) { px = fx; py = fy; pz = fz; k = px * dx + py * dy + pz * dz; px -= dx * k; py -= dy * k; pz -= dz * k; l = Math.sqrt(px * px + py * py + pz * pz) || 1; }
  const u = (a * a - b * b + d * d) / (2 * d), v = Math.sqrt(Math.max(0, a * a - u * u)) / l;
  _j[0] = rx + dx * u + px * v; _j[1] = ry + dy * u + py * v; _j[2] = rz + dz * u + pz * v;
}

// a bone from p to q whose front follows the vector z (rig's +Z column); scaled frame columns are written through put()
function segment(b, px, py, pz, qx, qy, qz, zx, zy, zz, s, f, O) {
  let yx = px - qx, yy = py - qy, yz = pz - qz, l = 1 / (Math.sqrt(yx * yx + yy * yy + yz * yz) || 1);
  yx *= l; yy *= l; yz *= l;
  const k = zx * yx + zy * yy + zz * yz;
  zx -= yx * k; zy -= yy * k; zz -= yz * k;
  l = 1 / (Math.sqrt(zx * zx + zy * zy + zz * zz) || 1);
  zx *= l; zy *= l; zz *= l;
  const xx = yy * zz - yz * zy, xy = yz * zx - yx * zz, xz = yx * zy - yy * zx;
  put(b, xx * s, xy * s, xz * s, yx * s, yy * s, yz * s, zx * s, zy * s, zz * s, f, O, px, py, pz);
}

const LARM = [B.lArmH, B.lArm, B.lElbowH, B.lElbow, B.lHand, B.lCurlA, B.lCurlB, B.lThumb], RARM = [B.rArmH, B.rArm, B.rElbowH, B.rElbow, B.rHand, B.rCurlA, B.rCurlB, B.rThumb];
const LFORE = LARM.slice(2), RFORE = RARM.slice(2);
const LLEG = [B.lLegH, B.lLeg, B.lKneeH, B.lKnee, B.lAnkle], RLEG = [B.rLegH, B.rLeg, B.rKneeH, B.rKnee, B.rAnkle];
const LSHIN = LLEG.slice(2), RSHIN = RLEG.slice(2);

// narrower along the axis (x,y,z) through the point O: the fingers of a fist lie side by side
function squeeze(m, x, y, z, O, q) {
  const c = O[0] * x + O[1] * y + O[2] * z;
  for (let r = 0; r < 12; r += 4) { const e = (m[r] * x + m[r + 1] * y + m[r + 2] * z) * (q - 1); m[r] += e * x; m[r + 1] += e * y; m[r + 2] += e * z; m[r + 3] -= e * c; }
}
// a tight fist: bend of the two finger bones, how much narrower they get, axis and angle of the thumb (right hand frame)
const FIT = { a: 1.5, b: 1.6, qa: 0.88, qb: 0.82, t: [-0.423, 0.899, 0.117, 1.486] };
// closes the fingers of one hand: they are children of the hand bone
function fingers(G, l, lod, g, gun) {
  const bH = l ? B.lHand : B.rHand, cA = l ? B.lCurlA : B.rCurlA, cB = l ? B.lCurlB : B.rCurlB, cT = l ? B.lThumb : B.rThumb;
  if (lod > 1) { copyBone(cA, bH); copyBone(cB, bH); copyBone(cT, bH); return; }
  const f = G.f[l ? "lHand" : "rHand"], o = G.o, w = l ? 1 : -1; // toward the palm
  const k = gun ? 0 : Math.max(0, (g - 0.6) / 0.4), O = o[l ? "lCurlA" : "rCurlA"], P = o[l ? "lCurlB" : "rCurlB"], T = o[l ? "lThumb" : "rThumb"]; // k: a tight fist
  turn(_d, f[2], f[5], f[8], w * (0.30 + g * 1.05 + k * (FIT.a - 1.35)), O);
  if (k > 0) squeeze(_d, f[2], f[5], f[8], O, 1 - (1 - FIT.qa) * k);
  mul(cA, bH, _d);
  turn(_d, f[2], f[5], f[8], w * (0.42 + g * 1.15 + k * (FIT.b - 1.57)), P);
  if (k > 0) squeeze(_d, f[2], f[5], f[8], O, 1 - (1 - FIT.qb) * k);
  mul(cB, cA, _d);
  if (k > 0) { // the thumb lies down across the fingers
    const x = FIT.t[0], y = -w * FIT.t[1], z = -w * FIT.t[2], n = 1 / Math.sqrt(x * x + y * y + z * z);
    turn(_d, (f[0] * x + f[1] * y + f[2] * z) * n, (f[3] * x + f[4] * y + f[5] * z) * n, (f[6] * x + f[7] * y + f[8] * z) * n, FIT.t[3] * k, T);
    mul(cT, bH, _d);
    turn(_d, f[1], f[4], f[7], w * (0.10 + g * 0.55) * (1 - k), T);
    mul(cT, cT, _d);
    return;
  }
  turn(_d, f[1], f[4], f[7], w * (0.10 + g * (gun ? 0.3 : 0.55)), T);
  mul(cT, bH, _d);
  if (!gun) return;
  turn(_d, f[0], f[3], f[6], -0.95 * g, T); // first person: the thumb lies down along the gun
  mul(cT, cT, _d);
}

// where a joint is, from its parent: a hidden joint keeps the matrix of the last frame it was visible in
const _at = new Float64Array(3);
function childAt(P, p) {
  _at[0] = P[12] + P[0] * p.x + P[4] * p.y + P[8] * p.z;
  _at[1] = P[13] + P[1] * p.x + P[5] * p.y + P[9] * p.z;
  _at[2] = P[14] + P[2] * p.x + P[6] * p.y + P[10] * p.z;
}

const _hold = new Float64Array(9);
function arm(h, G, s, C, up, lo, side, all, fore) {
  const l = side < 0, bA = l ? B.lArm : B.rArm, bE = l ? B.lElbow : B.rElbow, bH = l ? B.lHand : B.rHand;
  const u = up.matrixWorld.elements, e = lo.matrixWorld.elements, o = G.o, f = G.f;
  childAt(C, up.position);
  const sx = _at[0], sy = _at[1], sz = _at[2];
  if (!up.visible) return collapse(all, sx, sy, sz);
  if (!lo.visible) {
    childAt(u, lo.position);
    segment(bA, sx, sy, sz, _at[0], _at[1], _at[2], u[8], u[9], u[10], s, f[l ? "lArm" : "rArm"], o[l ? "lArm" : "rArm"]);
    quat(bA, 1 / s);
    half(l ? B.lArmH : B.rArmH, B.spine, bA, s, o[l ? "lArm" : "rArm"], sx, sy, sz);
    return collapse(fore, _at[0], _at[1], _at[2]);
  }
  // a hand that holds something fixed (steering wheel, handlebar) stays there: rig.hold, from SeatPose
  const K = h.rig && h.rig.hold, held = K && h.lod < 2 && lo.rotation.x === K.flex[l ? 0 : 1], i0 = l ? 0 : 12, P = held ? h.rig.pelvis.matrixWorld.elements : null;
  let tx = e[12] - e[4] * 0.21, ty = e[13] - e[5] * 0.21, tz = e[14] - e[6] * 0.21; // the rig's wrist
  if (held) { const m = K.m, x = m[i0 + 9], y = m[i0 + 10], z = m[i0 + 11]; tx = P[12] + P[0] * x + P[4] * y + P[8] * z; ty = P[13] + P[1] * x + P[5] * y + P[9] * z; tz = P[14] + P[2] * x + P[6] * y + P[10] * z; }
  joint(sx, sy, sz, tx, ty, tz, G.len[0] * s, G.len[1] * s, e[12], e[13], e[14], u[8] * 0.05, u[9] * 0.05, u[10] * 0.05);
  const jx = _j[0], jy = _j[1], jz = _j[2];
  segment(bA, sx, sy, sz, jx, jy, jz, u[8], u[9], u[10], s, f[l ? "lArm" : "rArm"], o[l ? "lArm" : "rArm"]);
  const O = o[l ? "lElbow" : "rElbow"], k = 1 / s;
  quat(bA, k);
  half(l ? B.lArmH : B.rArmH, B.spine, bA, s, o[l ? "lArm" : "rArm"], sx, sy, sz);
  // wrists of a recorded fight: the forearm turns with the hand, half of it by the elbow and all of it at the wrist
  const X = !held && h.lod < 2 && h.rig.hands && h.rig.hands.on ? h.rig.hands.v : null, x0 = l ? 6 : 9;
  if (X) {
    const a = X[x0] * 0.55, c = Math.cos(a), n = Math.sin(a);
    segment(bE, jx, jy, jz, tx, ty, tz, e[8] * c + e[0] * n, e[9] * c + e[1] * n, e[10] * c + e[2] * n, s, f[l ? "lElbow" : "rElbow"], O);
  } else segment(bE, jx, jy, jz, tx, ty, tz, e[8], e[9], e[10], s, f[l ? "lElbow" : "rElbow"], O);
  quat(bE, k);
  half(l ? B.lElbowH : B.rElbowH, bA, bE, s, O, jx, jy, jz);
  if (held) {
    const m = K.m, w = _hold;
    for (let c = 0; c < 9; c += 3) for (let r = 0; r < 3; r++) w[c + r] = P[r] * m[i0 + c] + P[4 + r] * m[i0 + c + 1] + P[8 + r] * m[i0 + c + 2];
    put(bH, w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7], w[8], f[l ? "lHand" : "rHand"], o[l ? "lHand" : "rHand"], tx, ty, tz);
  } else if (X) {
    // roll about the forearm, then the bend toward the palm, then sideways
    const q = 1 - 0.7 * X[l ? 12 : 13], fl = X[x0 + 1] * q, sd = X[x0 + 2] * q; // a fist is held in line with the forearm
    const cr = Math.cos(X[x0]), sr = Math.sin(X[x0]), cz = Math.cos(fl), sz_ = Math.sin(fl), cx = Math.cos(sd), sx_ = Math.sin(sd), w = _hold;
    const a0 = cr * cz, a1 = sz_, a2 = -sr * cz, b0 = sr * sx_ - cr * sz_ * cx, b1 = cz * cx, b2 = sr * sz_ * cx + cr * sx_, c0 = cr * sz_ * sx_ + sr * cx, c1 = -cz * sx_, c2 = cr * cx - sr * sz_ * sx_;
    for (let r = 0; r < 3; r++) { w[r] = e[r] * a0 + e[4 + r] * a1 + e[8 + r] * a2; w[3 + r] = e[r] * b0 + e[4 + r] * b1 + e[8 + r] * b2; w[6 + r] = e[r] * c0 + e[4 + r] * c1 + e[8 + r] * c2; }
    put(bH, w[0], w[1], w[2], w[3], w[4], w[5], w[6], w[7], w[8], f[l ? "lHand" : "rHand"], o[l ? "lHand" : "rHand"], tx + e[4] * 0.018, ty + e[5] * 0.018, tz + e[6] * 0.018); // a little into the cuff, so no gap opens under a bent wrist
  } else put(bH, e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], f[l ? "lHand" : "rHand"], o[l ? "lHand" : "rHand"], tx, ty, tz);
  if (h.lod < 2) {
    // a bent arm holds something or guards the face: close the hand quickly, open it slowly (a punch keeps its fist)
    const bend = 1 - (u[4] * e[4] + u[5] * e[5] + u[6] * e[6]) * k * k, i = l ? 0 : 1;
    const want = held ? K.grip : h.dead ? 0.15 : X ? X[l ? 12 : 13] : Math.max(h.grip[i], Math.min(0.92, Math.max(0, (bend - 0.35) * 1.5)));
    h.g[i] += Math.max(-h.batch.dt * (X ? 9 : 1.5), Math.min(h.batch.dt * 9, want - h.g[i]));
  }
  fingers(G, l, h.lod, h.g[l ? 0 : 1]);
}

function leg(G, s, P, th, kn, an, side, all, shin) {
  const l = side < 0, bL = l ? B.lLeg : B.rLeg, bK = l ? B.lKnee : B.rKnee, bA = l ? B.lAnkle : B.rAnkle, o = G.o, f = G.f;
  const hx0 = side * G.len[4], hy0 = G.len[5];
  const rx = P[12] + P[0] * hx0 + P[4] * hy0, ry = P[13] + P[1] * hx0 + P[5] * hy0, rz = P[14] + P[2] * hx0 + P[6] * hy0;
  if (!th.visible) return collapse(all, rx, ry, rz);
  const t = th.matrixWorld.elements, n = kn.matrixWorld.elements, a = an.matrixWorld.elements;
  if (!kn.visible) {
    childAt(t, kn.position);
    segment(bL, rx, ry, rz, _at[0], _at[1], _at[2], t[8], t[9], t[10], s, f[l ? "lLeg" : "rLeg"], o[l ? "lLeg" : "rLeg"]);
    quat(bL, 1 / s);
    half(l ? B.lLegH : B.rLegH, B.pelvis, bL, s, o[l ? "lLeg" : "rLeg"], rx, ry, rz);
    return collapse(shin, _at[0], _at[1], _at[2]);
  }
  joint(rx, ry, rz, a[12], a[13], a[14], G.len[2] * s, G.len[3] * s, n[12], n[13], n[14], -t[8] * 0.03, -t[9] * 0.03, -t[10] * 0.03);
  const jx = _j[0], jy = _j[1], jz = _j[2], k = 1 / s;
  segment(bL, rx, ry, rz, jx, jy, jz, t[8], t[9], t[10], s, f[l ? "lLeg" : "rLeg"], o[l ? "lLeg" : "rLeg"]);
  quat(bL, k);
  half(l ? B.lLegH : B.rLegH, B.pelvis, bL, s, o[l ? "lLeg" : "rLeg"], rx, ry, rz);
  const O = o[l ? "lKnee" : "rKnee"];
  segment(bK, jx, jy, jz, a[12], a[13], a[14], n[8], n[9], n[10], s, f[l ? "lKnee" : "rKnee"], O);
  quat(bK, k);
  half(l ? B.lKneeH : B.rKneeH, bL, bK, s, O, jx, jy, jz);
  put(bA, a[0], a[1], a[2], a[4], a[5], a[6], a[8], a[9], a[10], null, o[l ? "lAnkle" : "rAnkle"], a[12], a[13], a[14]);
}

function rigid(b, m, O) { put(b, m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10], null, O, m[12], m[13], m[14]); }

const HEAD = [B.neck, B.head, B.jaw, B.lids];

// blinking, talking, holding things
function life(h, r) {
  const t = h.batch.time, d = h.batch.dt;
  if (h.dead) { h.tint.fill(0, FX); h.lips = null; h.blink = 0.92; h.jaw += (0.22 - h.jaw) * Math.min(1, d * 3); h.grip[0] = h.grip[1] = 0.12; return; }
  const k = (t + h.seed * 7) % (2.6 + h.seed * 2.8);
  h.blink = k < 0.16 ? Math.sin((k / 0.16) * Math.PI) : 0;
  if (h.feelT > 0 && (h.feelT -= d) <= 0) h.felt = "";
  const want = (FACES[h.felt || h.clipFace || h.mood || h.base] || 0)[1] || NEUTRAL, F = h.face, ease = 1 - Math.exp(-d * (h.felt ? 14 : 7)), T = h.tint;
  for (let i = 0; i < 7; i++) F[i] += (want[i] - F[i]) * ease;
  let round = F[4];
  const L = h.lips && lipsAt(h.lips, d);
  if (!L) h.lips = null; else round = F[4] * 0.4 + L[1] * 0.9;
  T[FX] = F[0]; T[FX + 1] = F[1]; T[FX + 2] = F[2]; T[FX + 3] = F[3]; T[FX + 4] = round; T[FX + 6] = h.G.o.lids[1] - 0.0665; T[FX + 7] = h.G.o.lids[1] - 0.002;
  h.blink = Math.max(h.blink * (1 - Math.max(0, F[6])) + F[6], F[6]);
  if (L) { h.talk = 0; h.jaw += (Math.min(1.1, L[0] * (h.loud ? 1.1 : 0.72) + F[5] * 0.25) - h.jaw) * Math.min(1, d * 26); } else if (F[5] > 0.03 && !(h.talk > 0)) h.jaw += (F[5] - h.jaw) * Math.min(1, d * 12);
  else if (h.talk > 0) {
    h.talk -= d;
    const w = Math.sin(t * 21 + h.seed * 9) * 0.5 + Math.sin(t * 13.3) * 0.35 + 0.35;
    h.jaw += (Math.max(0, w) * (h.loud ? 1.15 : 0.55) - h.jaw) * Math.min(1, d * 22);
  } else if (h.jaw > 0) h.jaw = Math.max(0, h.jaw - d * 5);
  const sock = r.rHandSocket;
  let armed = false;
  if (sock) for (const c of sock.children) if (c.visible) { armed = true; break; }
  h.grip[1] = armed ? 0.8 : 0;
  h.grip[0] = 0;
  if (armed) { // the other hand supports the gun when it is close to it
    const a = r.lElbow.matrixWorld.elements, b = r.rElbow.matrixWorld.elements;
    const x = a[12] - a[4] * 0.28 - b[12] + b[4] * 0.28, y = a[13] - a[5] * 0.28 - b[13] + b[5] * 0.28, z = a[14] - a[6] * 0.28 - b[14] + b[6] * 0.28;
    if (x * x + y * y + z * z < 0.3) h.grip[0] = 0.7;
  }
}

// a single limb or head (see Piece): its own bones follow p, everything else is folded into the root point
const _x = new Float64Array(3), _y = new Float64Array(3), _z = new Float64Array(3);
function frame(p, i, j, hint) { // y from joint j up to joint i, z as close to the hint as possible
  let l = 0;
  for (let k = 0; k < 3; k++) { _y[k] = p[i + k] - p[j + k]; l += _y[k] * _y[k]; }
  l = 1 / (Math.sqrt(l) || 1);
  for (let k = 0; k < 3; k++) _y[k] *= l;
  let d = hint[0] * _y[0] + hint[1] * _y[1] + hint[2] * _y[2];
  l = 0;
  for (let k = 0; k < 3; k++) { _z[k] = hint[k] - _y[k] * d; l += _z[k] * _z[k]; }
  if (l < 1e-6) { d = _y[0]; _z[0] = 1 - d * _y[0]; _z[1] = -d * _y[1]; _z[2] = -d * _y[2]; l = _z[0] * _z[0] + _z[1] * _z[1] + _z[2] * _z[2]; }
  l = 1 / Math.sqrt(l);
  for (let k = 0; k < 3; k++) _z[k] *= l;
  _x[0] = _y[1] * _z[2] - _y[2] * _z[1]; _x[1] = _y[2] * _z[0] - _y[0] * _z[2]; _x[2] = _y[0] * _z[1] - _y[1] * _z[0];
}
function solvePiece(h, S, off) {
  S_ = S; o_ = off;
  const G = h.G, o = G.o, f = G.f, p = h.p, s = h.scale = h.size, k = 1 / s, l = h.zone[0] === "l";
  for (let b = 0; b < NB * 12; b += 12) { S.fill(0, off + b, off + b + 12); S[off + b + 3] = p[0]; S[off + b + 7] = p[1]; S[off + b + 11] = p[2]; }
  if (h.zone === "head") {
    frame(p, 3, 0, h.z); // p: neck, crown
    put(B.head, _x[0] * s, _x[1] * s, _x[2] * s, _y[0] * s, _y[1] * s, _y[2] * s, _z[0] * s, _z[1] * s, _z[2] * s, null, o.head, p[0], p[1], p[2]);
    copyBone(B.neck, B.head); copyBone(B.jaw, B.head);
    if (h.lod < 1) { turn(_d, 1, 0, 0, -0.38, o.lids); mul(B.lids, B.head, _d); } else copyBone(B.lids, B.head);
    return;
  }
  const isArm = h.zone === "lArm" || h.zone === "rArm";
  const a = isArm ? (l ? "lArm" : "rArm") : l ? "lLeg" : "rLeg", b = isArm ? (l ? "lElbow" : "rElbow") : l ? "lKnee" : "rKnee";
  const La = G.len[isArm ? 0 : 2] * s, Lb = G.len[isArm ? 1 : 3] * s;
  frame(p, 0, 3, h.z);
  const mx = p[0] - _y[0] * La, my = p[1] - _y[1] * La, mz = p[2] - _y[2] * La;
  segment(B[a], p[0], p[1], p[2], mx, my, mz, h.z[0], h.z[1], h.z[2], s, f[a], o[a]);
  quat(B[a], k); copyBone(B[a + "H"], B[a]);
  frame(p, 3, 6, h.z);
  const ex = mx - _y[0] * Lb, ey = my - _y[1] * Lb, ez = mz - _y[2] * Lb, zb = h.zb || h.z;
  segment(B[b], mx, my, mz, ex, ey, ez, zb[0], zb[1], zb[2], s, f[b], o[b]);
  quat(B[b], k); half(B[b + "H"], B[a], B[b], s, o[b], mx, my, mz);
  const m = h.end, end = isArm ? (l ? "lHand" : "rHand") : l ? "lAnkle" : "rAnkle";
  if (m) put(B[end], m[0] * s, m[1] * s, m[2] * s, m[4] * s, m[5] * s, m[6] * s, m[8] * s, m[9] * s, m[10] * s, isArm ? f[end] : null, o[end], ex, ey, ez);
  else put(B[end], _x[0] * s, _x[1] * s, _x[2] * s, _y[0] * s, _y[1] * s, _y[2] * s, _z[0] * s, _z[1] * s, _z[2] * s, isArm ? f[end] : null, o[end], ex, ey, ez);
  if (isArm) fingers(G, l, h.lod, h.g[l ? 0 : 1], true);
}

/** 32 bones of one person from the rig's joints. */
function solve(h, S, off) {
  S_ = S; o_ = off;
  const r = h.rig, G = h.G, o = G.o, P = r.pelvis.matrixWorld.elements, C = r.spine.matrixWorld.elements, H = r.head.matrixWorld.elements;
  const s = (h.scale = Math.sqrt(P[0] * P[0] + P[1] * P[1] + P[2] * P[2]) || 1), k = 1 / s;
  rigid(B.pelvis, P, o.pelvis); quat(B.pelvis, k);
  rigid(B.spine, C, o.spine); quat(B.spine, k);
  h.noHead = !r.head.visible;
  if (h.lod < 2) life(h, r);
  if (h.noHead) collapse(HEAD, C[12] + C[4] * 0.49, C[13] + C[5] * 0.49, C[14] + C[6] * 0.49);
  else {
    rigid(B.head, H, o.head); quat(B.head, k);
    half(B.neck, B.spine, B.head, s, o.head, H[12], H[13], H[14]);
    if (h.lod < 2 && h.jaw > 0.01) { turn(_d, 1, 0, 0, -0.30 * h.jaw, o.jaw); mul(B.jaw, B.head, _d); } else copyBone(B.jaw, B.head);
    if (h.lod < 1 && (h.blink > 0.01 || h.blink < -0.01)) { turn(_d, 1, 0, 0, -0.42 * h.blink, o.lids); mul(B.lids, B.head, _d); } else copyBone(B.lids, B.head);
  }
  arm(h, G, s, C, r.leftArm, r.lElbow, -1, LARM, LFORE);
  arm(h, G, s, C, r.rightArm, r.rElbow, 1, RARM, RFORE);
  leg(G, s, P, r.leftLeg, r.lKnee, r.lAnkle, -1, LLEG, LSHIN);
  leg(G, s, P, r.rightLeg, r.rKnee, r.rAnkle, 1, RLEG, RSHIN);
  if (Math.abs(h.fat - 1) > 0.005) girth(G, h.fat);
}

// scale every bone across its own axis (the axis is the bind frame's Y column), keeping its pivot where it is
const UP = [0, 1, 0, 0, 1, 0, 0, 1, 0];
const FAT = [["pelvis", null, 1], ["spine", null, 1], ["neck", null, 0.35], ...["l", "r"].flatMap((l) => [["ArmH", "Arm", 0.55], ["Arm", "Arm", 0.6], ["ElbowH", "Elbow", 0.45], ["Elbow", "Elbow", 0.35], ["LegH", "Leg", 0.7], ["Leg", "Leg", 0.7], ["KneeH", "Knee", 0.5], ["Knee", "Knee", 0.4]].map(([b, d, k]) => [l + b, l + d, k]))]
  .map(([b, d, k]) => ({ b: B[b], d, o: d || (b === "neck" ? "head" : b), k }));
function girth(G, fat) {
  const S = S_;
  for (const e of FAT) {
    const i = o_ + e.b, f = e.d ? G.f[e.d] : UP, O = G.o[e.o], g = 1 + (fat - 1) * e.k;
    const ax = e.d ? f[1] : 0, ay = e.d ? f[4] : 1, az = e.d ? f[7] : 0;
    for (let r = i; r < i + 12; r += 4) {
      const a = S[r], b = S[r + 1], c = S[r + 2], w = (a * ax + b * ay + c * az) * (1 - g);
      const p = a * O[0] + b * O[1] + c * O[2] + S[r + 3];
      const m = a * g + w * ax, n = b * g + w * ay, q = c * g + w * az;
      S[r] = m; S[r + 1] = n; S[r + 2] = q; S[r + 3] = p - m * O[0] - n * O[1] - q * O[2];
    }
  }
}

const _c = new THREE.Color();
/** One person: module names, colours per region ({ top: 0x..., skin: 0x... }) and a face texture. */
export class Human {
  constructor(batch, rig, { sex, mods, tints, skin, cloth, fat = 1 }) {
    const d = batch.data;
    this.batch = batch;
    this.rig = rig;
    this.G = d.info.rig[sex];
    this.mods = [];
    this.hairMods = [];
    for (const n of mods) { const m = d.mods.get(n); if (m) (m.hair ? this.hairMods : this.mods).push(m); else console.warn("no such body part", n); }
    this.tint = new Float32Array(FX + 8).fill(0.5, 0, 32); // 8 colours, the wounds (x, y, z in the bind pose, radius of the stain), their openings
    this.hurt = new Float32Array(NW); // damage taken at each wound
    this.open = 0; // widest opening
    this.inner = d.inner ? Object.values(d.inner[sex]) : null;
    this.parts = d.inner ? d.inner[sex] : null;
    for (let i = 3; i < 32; i += 4) this.tint[i] = 0;
    this.tint[7] = d.info.skins[skin] || 0;
    for (const k in cloth || {}) this.tint[REGION[k] * 4 + 3] = (d.info.cloths[cloth[k]] ?? -1) + 1;
    for (const k in tints) this.setTint(k, tints[k]);
    this.grip = [0, 0]; // least closed: 0 relaxed hand .. 1 fist (left, right); g is what is shown
    this.g = [0, 0];
    this.jaw = 0;
    this.talk = 0; // seconds of speech left
    this.loud = false;
    this.lips = null; // a sentence being spoken (Faces.lipTrack)
    this.face = new Float32Array(7); // the expression as it is shown now
    this.felt = this.clipFace = this.mood = this.base = ""; // names in FACES: for a moment, from an animation, told to, from what he is doing
    this.feelT = 0;
    this.dead = false;
    this.seed = Math.random();
    this.fat = fat; // girth, 1 = as modelled
    this.blink = 0;
    this.cast = true;
    this.row = -1;
    this.lod = 0;
    this.scale = 1;
    this.x = this.y = this.z_ = this.dist = 0;
    this.noHead = false;
  }
  /** A look on his face for a few seconds. */
  feel(name, sec = 1.2) { this.felt = name; this.feelT = sec; }
  /** Lips for a sentence of sec seconds; env: loudness of the recording. */
  speak(text, sec, env = null, delay = 0) { this.lips = lipTrack(text, sec, env); this.lips.t = -delay; }
  /**
   * A joint-local point p was hit: the nearest spot on skin or cloth soaks. Damage adds up where hits land close together;
   * past a point the spot tears open (max: how wide it may get), down to bone and organs.
   */
  wound(jointObj, p, radius, damage = 0, max = 0.11) {
    const r = this.rig, G = this.G;
    const n = jointObj === r.head ? "head" : jointObj === r.spine ? "spine" : jointObj === r.pelvis ? "pelvis" : jointObj === r.leftArm ? "lArm" : jointObj === r.rightArm ? "rArm" : jointObj === r.lElbow ? "lElbow" : jointObj === r.rElbow ? "rElbow" : jointObj === r.leftLeg ? "lLeg" : jointObj === r.rightLeg ? "rLeg" : jointObj === r.lKnee ? "lKnee" : jointObj === r.rKnee ? "rKnee" : null;
    if (!n) return;
    const o = G.o[n], f = G.f[n];
    this.woundBind(o[0] + f[0] * p.x + f[1] * p.y + f[2] * p.z, o[1] + f[3] * p.x + f[4] * p.y + f[5] * p.z, o[2] + f[6] * p.x + f[7] * p.y + f[8] * p.z, radius, damage, max);
  }
  /** The same in the bind pose (metres); open: tear it this wide at once. */
  woundBind(x, y, z, radius, damage = 0, max = 0.11, open = 0) {
    const k = this.batch.data.scale / 32767, P = this.batch.data.geo.attributes.position.array, I = this.batch.data.geo.index.array, T = this.tint;
    x /= k; y /= k; z /= k;
    let best = 1e18, bi = -1;
    for (const m of this.mods) {
      const [s, c] = m.lods[1];
      for (let i = s; i < s + c; i++) {
        const v = I[i] * 4, dx = P[v] - x, dy = P[v + 1] - y, dz = P[v + 2] - z, d = dx * dx + dy * dy + dz * dz;
        if (d < best) { best = d; bi = v; }
      }
    }
    if (bi < 0) return;
    x = P[bi] * k; y = P[bi + 1] * k; z = P[bi + 2] * k;
    const n = T[3], O = 32 + NW * 4;
    let at = -1, bd = 1e9, weak = 0;
    for (let i = 0; i < n; i++) {
      const j = 32 + i * 4, d = Math.hypot(T[j] - x, T[j + 1] - y, T[j + 2] - z);
      if (d < Math.max(0.028, T[O + i]) + (this.hurt[i] > 40 ? 0.03 : 0) && d < bd) { bd = d; at = i; }
      if (T[O + i] + this.hurt[i] * 1e-4 < T[O + weak] + this.hurt[weak] * 1e-4) weak = i;
    }
    if (at < 0) { // a new one; when there are eight, the smallest makes room
      at = n < NW ? n : weak;
      if (n < NW) T[3] = n + 1;
      const j = 32 + at * 4;
      T[j] = x; T[j + 1] = y; T[j + 2] = z; T[j + 3] = radius; T[O + at] = this.hurt[at] = 0;
    } else T[35 + at * 4] = Math.min(0.17, T[35 + at * 4] + radius * 0.16);
    const h = (this.hurt[at] += damage);
    if (open || h > 58) T[O + at] = Math.max(T[O + at], open, Math.min(max, 0.026 + (h - 58) * 0.00055));
    if (T[O + at] > 0) { T[35 + at * 4] = Math.max(T[35 + at * 4], T[O + at] * 1.75); this.open = Math.max(this.open, T[O + at]); }
  }
  /** Something tore a whole region open: "chest", "belly", "skull" or a limb's root ("lArm" ...). */
  tear(what, size) {
    const o = this.G.o, l = { chest: [-0.015, o.head[1] - 0.175, -0.2], belly: [0, 1.0, -0.2], skull: [0.055, o.lids[1] + 0.055, -0.13], neck: [0, o.head[1] - 0.005, -0.09] }[what] || (what.startsWith("open") ? this._midLimb(what.slice(4)) : 0) || [o[what][0], o[what][1] + (what.endsWith("Arm") ? 0 : -0.03), -0.02];
    let d = what === "skull" ? 0.2 : what.startsWith("open") ? 0.3 : 0.13; // where he was shot, if he was shot about there
    for (let i = 0, T = this.tint, x = l[0], y = l[1]; i < T[3]; i++) {
      const j = 32 + i * 4, e = Math.hypot(T[j] - x, T[j + 1] - y);
      if (this.hurt[i] > 0 && e < d && (what !== "skull" || T[j + 1] > o.head[1] + 0.06)) { d = e; l[0] = T[j]; l[1] = T[j + 1]; l[2] = T[j + 2]; }
    }
    this.woundBind(l[0], l[1], l[2], size * 1.7, 0, size, size);
  }
  _midLimb(z) { // half way down the upper arm / thigh, at the front
    const o = this.G.o, a = o[z], b = o[z[0] + (z.endsWith("Arm") ? "Elbow" : "Knee")];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - 0.1];
  }
  clearWounds() { this.tint.fill(0, 32); this.tint[3] = 0; this.hurt.fill(0); this.open = 0; }
  setTint(region, c) {
    const i = REGION[region] * 4;
    if (Array.isArray(c)) { this.tint[i] = c[0]; this.tint[i + 1] = c[1]; this.tint[i + 2] = c[2]; }
    else { _c.set(c); this.tint[i] = _c.r; this.tint[i + 1] = _c.g; this.tint[i + 2] = _c.b; }
  }
}

const PART = { head: /^(h[mf]\d|x_(?!armor|hivis|belt|pack|dupatta))/, Arm: /^(top|full)_/, Leg: /^(bot|full|shoe)_/ };
/**
 * One limb or the head on its own, in the clothes of its owner: a part that was torn off, or the player's arms in first
 * person. Put .node somewhere in the scene and place it with p (world): root, middle joint, end; z = its back side.
 */
export class Piece {
  constructor(owner, zone) {
    const re = PART[zone === "head" ? "head" : zone.slice(1)];
    this.owner = owner;
    this.batch = owner.batch;
    this.G = owner.G;
    this.zone = zone;
    this.mods = owner.mods.filter((m) => re.test(m.name));
    this.hairMods = zone === "head" ? owner.hairMods : [];
    this.inner = owner.parts ? [owner.parts[zone]] : null;
    this.tint = owner.tint;
    this.p = new Float64Array(9);
    this.z = new Float64Array([0, 1, 0]);
    this.zb = null; // the same for the lower half (a turned forearm)
    this.end = null; // elements of a matrix that turns the hand or foot, else it follows the limb
    this.g = [0.25, 0.25];
    this.size = this.scale = 1;
    this.cast = true;
    this.noHead = false;
    this.row = -1;
    this.lod = 0;
    this.x = this.y = this.z_ = this.dist = 0;
    this.node = new THREE.Group();
    this.node._human = this;
  }
  /** Arm from the shoulder r to the wrist t; the elbow leans toward h. Out of reach, the shoulder follows. World space. */
  reach(rx, ry, rz, tx, ty, tz, hx, hy, hz) {
    const a = this.G.len[0] * this.size, b = this.G.len[1] * this.size, m = (a + b) * 0.97, p = this.p, z = this.z;
    const dx = tx - rx, dy = ty - ry, dz = tz - rz, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, k = d > m ? (d - m) / d : 0;
    rx += dx * k; ry += dy * k; rz += dz * k;
    const cx = (rx + tx) / 2, cy = (ry + ty) / 2, cz = (rz + tz) / 2;
    joint(rx, ry, rz, tx, ty, tz, a, b, cx + hx, cy + hy, cz + hz, 0, -1e-4, 0);
    p[0] = rx; p[1] = ry; p[2] = rz; p[3] = _j[0]; p[4] = _j[1]; p[5] = _j[2]; p[6] = tx; p[7] = ty; p[8] = tz;
    z[0] = _j[0] - cx; z[1] = _j[1] - cy; z[2] = _j[2] - cz;
  }
}
