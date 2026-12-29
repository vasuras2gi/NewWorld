import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { chainCompile } from '../engine/GfxShared';
import { Human } from '../engine/HumanBatch';
import { pickLook } from './HumanLooks';

// Main Player Outfit Preset: 'suit' (Business Man) | 'adventurer' (Adventurer + 3D Backpack)
const PLAYER_STYLE = 'adventurer';

function tintHex(hex, mult = 1.0) {
  const c = new THREE.Color(hex);
  c.r = Math.min(1, c.r * mult);
  c.g = Math.min(1, c.g * mult);
  c.b = Math.min(1, c.b * mult);
  return c.getHex();
}

const _tmpCol = new THREE.Color();

function mixHex(a, b, t) {
  const c = new THREE.Color(a).lerp(new THREE.Color(b), t);
  return c.getHex();
}
function h32(n) {
  n = Math.imul(n ^ (n >>> 15), 2246822507);
  n = Math.imul(n ^ (n >>> 13), 3266489909);
  return (n ^ (n >>> 16)) >>> 0;
}

// Per-Facet Painted Low-Poly Loft (Sharp Quaternius flat planes, zero blurry gradients)
// Forward = -Z (frontness = +1), Back = +Z (frontness = -1), Right = +X (sideX = +1)
function createPaintedLoft(rings, radialSegs = 10, colorFn = null) {
  const numRings = rings.length;
  const cols = radialSegs + 1;
  const gridX = new Float32Array(numRings * cols);
  const gridY = new Float32Array(numRings * cols);
  const gridZ = new Float32Array(numRings * cols);

  for (let r = 0; r < numRings; r++) {
    const ring = rings[r];
    const y = ring.y;
    const rx = ring.rx;
    const rz = ring.rz;
    const ox = ring.ox || 0;
    const oz = ring.oz || 0;
    const frontFlat = ring.frontFlat || 0;
    const backFlat = ring.backFlat || 0;
    const frontBulge = ring.frontBulge || 0;

    for (let s = 0; s <= radialSegs; s++) {
      const theta = ((s + 0.5) / radialSegs) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      let x = ox + cos * rx;
      let z = oz + sin * rz;

      if (sin < 0) {
        const fw = -sin;
        if (frontFlat > 0) z = THREE.MathUtils.lerp(z, oz - rz * (1 - frontFlat), fw * fw);
        if (frontBulge !== 0) z -= frontBulge * fw * fw;
      } else if (sin > 0 && backFlat > 0) {
        const bw = sin;
        z = THREE.MathUtils.lerp(z, oz + rz * (1 - backFlat), bw * bw);
      }

      const idx = r * cols + s;
      gridX[idx] = x;
      gridY[idx] = y;
      gridZ[idx] = z;
    }
  }

  const quadCount = (numRings - 1) * radialSegs;
  const positions = new Float32Array(quadCount * 6 * 3);
  const colors = new Float32Array(quadCount * 6 * 3);
  let pOff = 0;

  for (let r = 0; r < numRings - 1; r++) {
    const midY = (rings[r].y + rings[r + 1].y) * 0.5;
    const ringShade = ((rings[r].shade ?? 1.0) + (rings[r + 1].shade ?? 1.0)) * 0.5;

    for (let s = 0; s < radialSegs; s++) {
      const i00 = r * cols + s;
      const i01 = r * cols + (s + 1);
      const i10 = (r + 1) * cols + s;
      const i11 = (r + 1) * cols + (s + 1);

      const midTheta = ((s + 1.0) / radialSegs) * Math.PI * 2;
      const sideX = Math.cos(midTheta);
      const frontness = -Math.sin(midTheta);

      const hex = colorFn ? colorFn(midY, frontness, sideX, r) : 0xffffff;
      _tmpCol.setHex(hex);
      const ao = ringShade * (frontness < -0.2 ? 0.94 : 1.0);
      const cr = Math.min(1, _tmpCol.r * ao);
      const cg = Math.min(1, _tmpCol.g * ao);
      const cb = Math.min(1, _tmpCol.b * ao);

      const triVerts = [i00, i10, i01, i01, i10, i11];
      for (let t = 0; t < 6; t++) {
        const vi = triVerts[t];
        positions[pOff] = gridX[vi];
        positions[pOff + 1] = gridY[vi];
        positions[pOff + 2] = gridZ[vi];
        colors[pOff] = cr;
        colors[pOff + 1] = cg;
        colors[pOff + 2] = cb;
        pOff += 3;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const smooth = toCreasedNormals(geo, 0.95);
  geo.dispose();
  return smooth;
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Color();

function mergeStylizedParts(parts, material) {
  let totalVerts = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    totalVerts += g.index ? g.index.count : g.attributes.position.count;
  }

  const outPos = new Float32Array(totalVerts * 3);
  const outCol = new Float32Array(totalVerts * 3);

  let vOffset = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo;
    const pAttr = g.attributes.position;
    const cAttr = g.attributes.color;
    const idx = g.index;
    const count = idx ? idx.count : pAttr.count;

    _pos.set(p.pos ? p.pos[0] : 0, p.pos ? p.pos[1] : 0, p.pos ? p.pos[2] : 0);
    _e.set(p.rot ? p.rot[0] : 0, p.rot ? p.rot[1] : 0, p.rot ? p.rot[2] : 0, 'XYZ');
    _q.setFromEuler(_e);
    _scl.set(p.scale ? p.scale[0] : 1, p.scale ? p.scale[1] : 1, p.scale ? p.scale[2] : 1);
    _m4.compose(_pos, _q, _scl);

    _col.setHex(p.color ?? 0xffffff);
    const shade = p.shade ?? 1.0;

    for (let k = 0; k < count; k++) {
      const vi = idx ? idx.getX(k) : k;
      const o3 = (vOffset + k) * 3;

      _v.fromBufferAttribute(pAttr, vi).applyMatrix4(_m4);
      outPos[o3] = _v.x;
      outPos[o3 + 1] = _v.y;
      outPos[o3 + 2] = _v.z;

      if (p.useVertexColor && cAttr) {
        outCol[o3] = Math.min(1, cAttr.getX(vi) * shade);
        outCol[o3 + 1] = Math.min(1, cAttr.getY(vi) * shade);
        outCol[o3 + 2] = Math.min(1, cAttr.getZ(vi) * shade);
      } else {
        const ao = cAttr ? cAttr.getX(vi) : 1.0;
        const mult = ao * shade;
        outCol[o3] = Math.min(1, _col.r * mult);
        outCol[o3 + 1] = Math.min(1, _col.g * mult);
        outCol[o3 + 2] = Math.min(1, _col.b * mult);
      }
    }
    vOffset += count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  // smooth shading across shallow angles (rounded limbs / cloth), hard edges stay on sharp creases
  const smooth = toCreasedNormals(merged, 0.95);
  smooth.computeBoundingSphere();

  return new THREE.Mesh(smooth, material);
}

// ==================== QUATERNIUS SCULPTED ANATOMICAL RING PROFILES ====================
// Slender athletic V-taper torso with naturally sloped shoulders & flared shirt/jacket hem
const TORSO_RINGS_MALE = [
  { y: -0.095, rx: 0.010, rz: 0.010, shade: 0.76 },
  { y: -0.075, rx: 0.152, rz: 0.104, frontFlat: 0.14, backFlat: 0.10, shade: 0.90 }, // Jacket/tunic skirt hem
  { y:  0.005, rx: 0.144, rz: 0.098, frontFlat: 0.14, shade: 0.94 }, // Hip line
  { y:  0.105, rx: 0.130, rz: 0.092, frontFlat: 0.12, shade: 0.96 }, // Waist (V-taper)
  { y:  0.220, rx: 0.166, rz: 0.108, frontFlat: 0.10, frontBulge: 0.012, shade: 1.01 }, // Ribcage + lats
  { y:  0.300, rx: 0.192, rz: 0.116, frontFlat: 0.08, frontBulge: 0.024, shade: 1.04 }, // Pectorals
  { y:  0.360, rx: 0.204, rz: 0.114, frontBulge: 0.016, shade: 1.05 }, // Upper chest, widest point
  { y:  0.408, rx: 0.198, rz: 0.102, shade: 1.03 }, // Shoulder line
  { y:  0.440, rx: 0.150, rz: 0.086, shade: 0.99 }, // Trapezius slope
  { y:  0.462, rx: 0.090, rz: 0.066, shade: 0.94 }, // Trapezius to neck
  { y:  0.482, rx: 0.054, rz: 0.054, shade: 0.90 }, // Collar seat
];

const TORSO_RINGS_FEMALE = [
  { y: -0.075, rx: 0.010, rz: 0.010, shade: 0.76 },
  { y: -0.055, rx: 0.150, rz: 0.100, shade: 0.90 },
  { y:  0.030, rx: 0.130, rz: 0.090, shade: 0.94 },
  { y:  0.120, rx: 0.100, rz: 0.076, shade: 0.96 },
  { y:  0.225, rx: 0.134, rz: 0.094, frontBulge: 0.018, shade: 1.01 },
  { y:  0.318, rx: 0.164, rz: 0.110, frontBulge: 0.048, shade: 1.05 },
  { y:  0.392, rx: 0.160, rz: 0.088, shade: 1.02 },
  { y:  0.428, rx: 0.126, rz: 0.076, shade: 0.98 },
  { y:  0.452, rx: 0.088, rz: 0.062, shade: 0.94 },
  { y:  0.475, rx: 0.048, rz: 0.048, shade: 0.88 },
];

// Chiseled Quaternius Head: Sharp triangular chin, clean flat cheek planes & tall brow
const HEAD_RINGS = [
  { y: 0.018, rx: 0.010, rz: 0.010, oz: -0.018, shade: 0.82 },
  { y: 0.036, rx: 0.042, rz: 0.050, oz: -0.028, frontFlat: 0.22, shade: 0.90 }, // Crisp V-chin
  { y: 0.082, rx: 0.076, rz: 0.086, oz: -0.014, frontFlat: 0.20, shade: 0.97 }, // Tapered jaw
  { y: 0.134, rx: 0.094, rz: 0.102, oz: -0.005, frontFlat: 0.16, shade: 1.01 }, // Cheekbones
  { y: 0.188, rx: 0.098, rz: 0.108, oz:  0.002, frontFlat: 0.14, shade: 1.04 }, // Forehead / brow
  { y: 0.242, rx: 0.092, rz: 0.102, oz:  0.008, shade: 1.01 }, // Cranium
  { y: 0.278, rx: 0.056, rz: 0.064, oz:  0.008, shade: 0.96 },
  { y: 0.292, rx: 0.008, rz: 0.008, oz:  0.008, shade: 0.90 },
];

// Sculpted 3D Adventurer Beard Shell (Sits 5mm cleanly over lower jawline & chin!)
const BEARD_RINGS = [
  { y: 0.016, rx: 0.010, rz: 0.010, oz: -0.024, shade: 0.86 },
  { y: 0.032, rx: 0.048, rz: 0.058, oz: -0.033, frontFlat: 0.22, shade: 0.95 },
  { y: 0.082, rx: 0.084, rz: 0.094, oz: -0.019, frontFlat: 0.20, shade: 1.00 },
  { y: 0.120, rx: 0.092, rz: 0.094, oz: -0.012, frontFlat: 0.18, shade: 0.98 },
  { y: 0.126, rx: 0.010, rz: 0.010, oz: -0.012, shade: 0.90 },
];

// Slender Faceted Upper Arm (Tucks seamlessly into sloped shoulder!)
const UPPER_ARM_RINGS = [
  { y:  0.052, rx: 0.010, rz: 0.010, shade: 0.90 },
  { y:  0.028, rx: 0.060, rz: 0.060, shade: 1.04 }, // Deltoid cap
  { y: -0.038, rx: 0.062, rz: 0.064, shade: 1.03 }, // Biceps / triceps belly
  { y: -0.135, rx: 0.052, rz: 0.054, shade: 0.99 }, // Short sleeve edge
  { y: -0.158, rx: 0.045, rz: 0.047, shade: 0.96 }, // Clean step to bare arm
  { y: -0.260, rx: 0.039, rz: 0.042, shade: 0.93 }, // Elbow
  { y: -0.292, rx: 0.038, rz: 0.040, shade: 0.89 },
  { y: -0.312, rx: 0.010, rz: 0.010, shade: 0.84 },
];

// Slender Faceted Forearm (Tapers cleanly to slim wrist + crisp white suit cuff!)
const FOREARM_RINGS = [
  { y:  0.034, rx: 0.010, rz: 0.010, shade: 0.86 },
  { y:  0.008, rx: 0.043, rz: 0.045, shade: 0.98 },
  { y: -0.070, rx: 0.047, rz: 0.050, shade: 1.03 }, // forearm flexor belly
  { y: -0.185, rx: 0.034, rz: 0.036, shade: 0.98 },
  { y: -0.224, rx: 0.032, rz: 0.034, shade: 0.96 }, // Suit white cuff band
  { y: -0.260, rx: 0.026, rz: 0.028, shade: 0.92 }, // Slim wrist
  { y: -0.276, rx: 0.010, rz: 0.010, shade: 0.88 },
];

// Tall Slender Tailored Thigh
const THIGH_RINGS = [
  { y:  0.060, rx: 0.010, rz: 0.010, shade: 0.82 },
  { y:  0.020, rx: 0.080, rz: 0.088, shade: 0.94 },
  { y: -0.080, rx: 0.082, rz: 0.092, shade: 1.03 }, // quadriceps
  { y: -0.235, rx: 0.066, rz: 0.072, shade: 1.00 },
  { y: -0.335, rx: 0.056, rz: 0.060, shade: 0.96 }, // Knee patch ring
  { y: -0.398, rx: 0.050, rz: 0.054, shade: 0.90 },
  { y: -0.418, rx: 0.010, rz: 0.010, shade: 0.84 },
];

// Tall Slender Shin & Calf -> Cuffed Boot / Dress Shoe
const SHIN_RINGS = [
  { y:  0.040, rx: 0.010, rz: 0.010, shade: 0.86 },
  { y:  0.006, rx: 0.053, rz: 0.058, shade: 0.96 },
  { y: -0.105, rx: 0.058, rz: 0.070, oz: 0.014, shade: 1.03 }, // calf muscle
  { y: -0.250, rx: 0.042, rz: 0.048, oz: 0.004, shade: 0.96 }, // Achilles
  { y: -0.288, rx: 0.049, rz: 0.054, oz: 0.002, shade: 0.94 }, // Boot collar lip
  { y: -0.342, rx: 0.042, rz: 0.046, shade: 0.90 },
  { y: -0.362, rx: 0.010, rz: 0.010, shade: 0.84 },
];

// Tapered 3D Adventurer Backpack Body (Hugs upper-mid back cleanly like image_586038!)
const BACKPACK_RINGS = [
  { y: 0.11, rx: 0.010, rz: 0.010, oz: 0.16, shade: 0.80 },
  { y: 0.13, rx: 0.132, rz: 0.072, oz: 0.17, backFlat: 0.25, shade: 0.90 },
  { y: 0.24, rx: 0.146, rz: 0.086, oz: 0.18, backFlat: 0.22, shade: 0.98 },
  { y: 0.36, rx: 0.158, rz: 0.092, oz: 0.18, backFlat: 0.20, shade: 1.04 },
  { y: 0.40, rx: 0.140, rz: 0.076, oz: 0.17, shade: 1.00 },
  { y: 0.42, rx: 0.010, rz: 0.010, oz: 0.16, shade: 0.92 },
];

export class CharacterFactory {
  static geos = null;
  static bodyMat = null;
  static batch = null; // RigidBatcher for every NPC body (set by the engine)
  static humanData = null; // realistic bodies (engine/HumanBatch loadHumans), null when they could not be loaded
  static humans = null; // HumanBatch drawing them (set by the engine)

  static initAssets() {
    if (this.geos) return;

    // Signature Quaternius Matte Flat-Shaded Material
    this.bodyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: false,
      roughness: 0.80,
      metalness: 0.04,
    });
    // Skin subsurface scattering + sun-aware rim light (uniform-driven, see GfxShared):
    //  * skin is recognised from the painted vertex colour (orange-ish, r > g > b, moderate saturation), so clothes
    //    and hair are untouched
    //  * terminator glow: light that bleeds through the skin makes the lit/shadow border warm and red
    //  * thin-part transmission: ears, fingers and the nose edge glow when the sun is behind the character
    //  * rim: a cool sky-coloured edge, warm and stronger when the sun is behind, so people read against busy streets
    chainCompile(this.bodyMat, 'bodySss1', (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          vec3 Nv = normalize(normal);
          vec3 Vv = normalize(vViewPosition);
          vec3 Lv = normalize(uGSunV);
          float ndl = dot(Nv, Lv);
          float camDist = length(vViewPosition);

          vec3 sc = vColor.rgb;
          float mx = max(sc.r, max(sc.g, sc.b)), mn = min(sc.r, min(sc.g, sc.b));
          float sat = (mx - mn) / max(mx, 1e-3);
          float gr = sc.g / max(sc.r, 1e-3), br = sc.b / max(sc.r, 1e-3);
          float skin = step(sc.g, sc.r) * step(sc.b, sc.g)
            * smoothstep(0.26, 0.34, gr) * (1.0 - smoothstep(0.74, 0.82, gr))
            * smoothstep(0.10, 0.16, br) * (1.0 - smoothstep(0.62, 0.72, br))
            * smoothstep(0.30, 0.40, sat) * (1.0 - smoothstep(0.88, 0.95, sat))
            * smoothstep(0.02, 0.06, mx);

          float sunK = uGSunI * (1.0 - smoothstep(18.0, 40.0, camDist));
          if (skin > 0.01 && sunK > 0.01 && uGSss > 0.01) {
            float wrap = clamp((ndl + 0.5) / 1.5, 0.0, 1.0);
            float band = wrap * wrap * (1.0 - clamp(ndl, 0.0, 1.0));
            vec3 sssTint = vec3(0.95, 0.30, 0.16);
            float thin = pow(1.0 - clamp(dot(Nv, Vv), 0.0, 1.0), 2.0);
            float back = pow(clamp(dot(Vv, -Lv), 0.0, 1.0), 2.5);
            outgoingLight += sssTint * (band * 0.55 + thin * back * 0.9) * uGSunCol * diffuseColor.rgb * skin * sunK * uGSss * 1.3;
          }

          float rimF = pow(1.0 - clamp(dot(Nv, Vv), 0.0, 1.0), 3.0);
          float backlit = clamp(dot(Vv, -Lv) * 0.6 + 0.4, 0.0, 1.0);
          vec3 rimCol = mix(uGSkyHor * vec3(0.85, 0.95, 1.15), uGSunCol, backlit * uGSunI * 0.8);
          outgoingLight += rimCol * rimF * (0.075 + 0.22 * backlit * uGSunI + 0.04 * (1.0 - uGDay)) * (1.0 - smoothstep(30.0, 70.0, camDist));
        }
        #include <opaque_fragment>`
      );
    });

    const pelvisMale = createPaintedLoft([
      { y: -0.115, rx: 0.010, rz: 0.010, shade: 0.76 },
      { y: -0.088, rx: 0.128, rz: 0.088, oz: 0.008, shade: 0.86 },
      { y: -0.020, rx: 0.144, rz: 0.092, oz: 0.008, frontFlat: 0.16, shade: 0.98 },
      { y:  0.060, rx: 0.138, rz: 0.090, oz: 0.004, frontFlat: 0.14, shade: 1.00 }, // kept inside the shirt's front plane (pants used to poke through as a dark patch)
      { y:  0.100, rx: 0.126, rz: 0.080, oz: 0.002, frontFlat: 0.14, shade: 0.92 },
      { y:  0.115, rx: 0.010, rz: 0.010, shade: 0.82 },
    ], 14);

    const pelvisFemale = createPaintedLoft([
      { y: -0.115, rx: 0.010, rz: 0.010, shade: 0.76 },
      { y: -0.088, rx: 0.138, rz: 0.096, oz: 0.014, shade: 0.86 },
      { y: -0.020, rx: 0.164, rz: 0.114, oz: 0.018, shade: 0.98 },
      { y:  0.060, rx: 0.142, rz: 0.090, oz: 0.004, frontFlat: 0.10, shade: 0.98 },
      { y:  0.100, rx: 0.120, rz: 0.074, oz: 0, frontFlat: 0.10, shade: 0.92 },
      { y:  0.115, rx: 0.010, rz: 0.010, shade: 0.82 },
    ], 14);

    const neckGeo = createPaintedLoft([
      { y: -0.055, rx: 0.058, rz: 0.056, shade: 0.86 },
      { y:  0.010, rx: 0.043, rz: 0.045, shade: 0.94 },
      { y:  0.072, rx: 0.046, rz: 0.048, shade: 0.88 },
    ], 10);

    // Sculpted Hair Cranium Dome (Pairs with jagged nape spikes & front swept fringe!)
    const hairShellGeo = createPaintedLoft([
      { y: 0.148, rx: 0.104, rz: 0.112, oz: 0.014, shade: 0.90 },
      { y: 0.206, rx: 0.112, rz: 0.120, oz: 0.012, shade: 1.00 },
      { y: 0.262, rx: 0.104, rz: 0.114, oz: 0.008, shade: 1.06 },
      { y: 0.296, rx: 0.064, rz: 0.072, oz: 0.006, shade: 1.04 },
      { y: 0.308, rx: 0.010, rz: 0.010, oz: 0.006, shade: 0.98 },
    ], 14);

    // Stylized Tapered Quaternius Open Hand Blade
    const handPalmGeo = createPaintedLoft([
      { y:  0.000, rx: 0.025, rz: 0.027, shade: 0.94 },
      { y: -0.040, rx: 0.019, rz: 0.040, oz: -0.008, shade: 1.02 },
      { y: -0.076, rx: 0.015, rz: 0.038, oz: -0.012, shade: 1.00 },
      { y: -0.086, rx: 0.010, rz: 0.034, oz: -0.012, shade: 0.94 },
    ], 8);
    // one finger: three phalanges, hangs along -Y from the knuckle
    const fingerGeo = createPaintedLoft([
      { y:  0.004, rx: 0.0092, rz: 0.0092, shade: 0.98 },
      { y: -0.020, rx: 0.0082, rz: 0.0082, shade: 1.02 },
      { y: -0.040, rx: 0.0074, rz: 0.0074, shade: 0.98 },
      { y: -0.058, rx: 0.0064, rz: 0.0064, shade: 0.94 },
      { y: -0.066, rx: 0.0030, rz: 0.0030, shade: 0.90 },
    ], 5);

    // Sleek Low-Poly Boot / Tailored Dress Shoe (Bottom cleanly at y = -0.41 -> World Y = 0.00!)
    const shoeGeo = createPaintedLoft([
      { y: -0.408, rx: 0.052, rz: 0.120, oz: -0.046, frontFlat: 0.14, shade: 0.82 },
      { y: -0.382, rx: 0.050, rz: 0.116, oz: -0.044, frontFlat: 0.14, shade: 0.96 },
      { y: -0.348, rx: 0.045, rz: 0.088, oz: -0.022, shade: 1.02 },
      { y: -0.320, rx: 0.044, rz: 0.050, oz:  0.004, shade: 0.95 },
    ], 10);

    const backpackBodyGeo = createPaintedLoft(BACKPACK_RINGS, 12);
    const beardShellGeo = createPaintedLoft(BEARD_RINGS, 14);

    this.geos = {
      pelvisMale,
      pelvisFemale,
      neckGeo,
      hairShellGeo,
      handPalmGeo,
      fingerGeo,
      shoeGeo,
      backpackBodyGeo,
      beardShellGeo,
      box: new THREE.BoxGeometry(1, 1, 1),
      prism: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
      wedge: new THREE.ConeGeometry(0.5, 1, 4),
      octa: new THREE.OctahedronGeometry(0.5, 0),
    };
  }

  // The same joints as below without any painted meshes: HumanBatch draws a real skinned body on them.
  static _createHuman(o) {
    const look = pickLook(o, this.humanData.info);
    const f = look.sex === 'f';
    const joint = (parent, x, y, z) => { const j = new THREE.Group(); j.position.set(x, y, z); parent?.add(j); return j; };
    const group = new THREE.Group();
    const pelvis = joint(group, 0, 0.84, 0);
    const spine = joint(pelvis, 0, 0.08, 0);
    const head = joint(spine, 0, f ? 0.485 : 0.495, 0);
    const rig = { group, pelvis, spine, head };
    for (const s of [-1, 1]) {
      const n = s < 0 ? 'left' : 'right', k = s < 0 ? 'l' : 'r';
      const arm = (rig[n + 'Arm'] = joint(spine, s * (f ? 0.162 : 0.184), f ? 0.385 : 0.400, 0));
      rig[k + 'Elbow'] = joint(arm, 0, -0.285, 0);
      const leg = (rig[n + 'Leg'] = joint(pelvis, s * (f ? 0.080 : 0.082), -0.04, 0));
      const knee = (rig[k + 'Knee'] = joint(leg, 0, -0.39, 0));
      rig[k + 'Ankle'] = joint(knee, 0, -0.335, 0);
    }
    rig.rHandSocket = joint(rig.rElbow, 0, -0.295, -0.025);
    const human = (rig.human = pelvis._human = new Human(this.humans, rig, look));
    rig.gender = f ? 'female' : 'male';
    // callers switch these two meshes' castShadow by distance
    rig.shadowMeshes = [{ get castShadow() { return human.cast; }, set castShadow(v) { human.cast = v; } }, { castShadow: true }];
    return rig;
  }

  static createHumanoid({
    role = 'npc',
    gender = 'male',
    age = 'adult',
    job = 'citizen',
    shirtColor = 0x3b82f6,
    pantsColor = 0x1e293b,
    skinColor = 0xf1c29b,
    hairColor = 0x1c1614,
    hasGlasses = false,
    style = null,
    batch = true, // false: keep separate meshes (player, studio dummy, network avatars that get disposed)
  } = {}) {
    if (this.humans) return this._createHuman(arguments[0] || {});
    this.initAssets();
    const g = this.geos;
    const isFemale = gender === 'female' && role !== 'police' && role !== 'player';
    const isPolice = role === 'police';
    const isPlayer = role === 'player';
    const isGang = job === 'gang_red' || job === 'gang_green';
    const isWorker = job === 'worker';
    const isDoctor = job === 'doctor';
    const isJogger = job === 'jogger';
    const isElder = age === 'elder';

    const seed = ((shirtColor * 3 + pantsColor * 7 + hairColor) >>> 0) % 10;

    // Resolve Exact Archetype (Business Man Suit vs Adventurer!)
    const playerPreset = style || PLAYER_STYLE;
    const isSuit =
      (isPlayer && playerPreset === 'suit') ||
      job === 'office';
    const isAdventurer =
      (isPlayer && playerPreset === 'adventurer') ||
      (!isPlayer && !isPolice && !isFemale && job === 'citizen' && seed % 5 === 0);

    // Override authentic curated palettes for Player Suit / Adventurer so they match Poly Pizza 1:1!
    let finalShirt = shirtColor;
    let finalPants = pantsColor;
    let finalSkin = skinColor;
    let finalHair = isElder ? 0xc2c8d2 : hairColor;

    if (isPlayer && isSuit) {
      finalShirt = 0x1f242c; // Crisp tailored dark charcoal suit
      finalPants = 0x191d24; // Matching slim suit trousers
      finalSkin = 0xe8be96;  // Warm stylized skin tone
      finalHair = 0x4e321e;  // Warm chestnut-brown swept hair (Business Man look!)
    } else if (isAdventurer) {
      finalShirt = isPlayer ? 0x4e523a : tintHex(0x4e523a, 0.92 + (seed % 3) * 0.08); // Olive tunic
      finalPants = 0x61533b; // Earthy brown cargo trousers
      finalSkin = isPlayer ? 0xe8be96 : skinColor;
      finalHair = isPlayer ? 0x3b2618 : finalHair; // Rich dark brown hair & beard
    }

    const hasBeard =
      !isFemale &&
      !isPolice &&
      !isSuit &&
      (isAdventurer || isWorker || (isGang && seed % 2 === 0));

    // ---- deterministic per-person variation: outfit, hairstyle, accessories ----
    const generic = !isPlayer && !isPolice && !isWorker && !isDoctor && !isGang && !isJogger && !isSuit && !isAdventurer;
    const look = h32(((shirtColor * 31) ^ (pantsColor * 17) ^ (hairColor * 13) ^ (skinColor * 7)) | 0);
    const rl = (k, m) => (look >>> k) % m;
    const outfitsM = ['tee', 'tee', 'hoodie', 'jacket', 'tank', 'henley'];
    const outfitsF = ['tee', 'dress', 'dress', 'tank', 'jacket', 'hoodie', 'blouse'];
    const outfit = generic ? (isFemale ? outfitsF : outfitsM)[rl(0, isFemale ? outfitsF.length : outfitsM.length)] : 'none';
    const isDress = outfit === 'dress';
    const lowerSkin = generic && !isDress && (outfit === 'tee' || outfit === 'tank') && rl(8, 4) === 0; // shorts
    const sleeveless = outfit === 'tank' || (isDress && rl(12, 2) === 0);
    const innerCol = [0xf1f5f9, 0x1f2937, 0xe5e7eb, 0x94a3b8][rl(4, 4)];
    const jacketZip = rl(6, 3) === 0;
    const hatKind = generic ? (rl(24, 8) === 0 ? 'cap' : rl(24, 8) === 1 ? 'beanie' : null) : null;
    const sunglasses = generic && !hasGlasses && rl(27, 7) === 0;
    const hasWatch = (generic || isSuit) && rl(29, 3) === 0;
    const hasEarrings = isFemale && rl(2, 2) === 0;
    const stubble = !isFemale && !hasBeard && !isElder && generic && rl(18, 3) === 0;
    const hatCol = [0x1f2937, 0xb91c1c, 0x1d4ed8, 0x374151, 0x15803d, 0xf1f5f9, 0xd97706][rl(21, 7)];
    const darkTrim = 0x14171f;
    const beltLeather = isAdventurer ? 0x3e3222 : 0x1c1917;
    const buckleMetal = 0xcbd5e1;
    const goldColor = 0xfacc15;
    const shoeBase =
      isPolice || isSuit
        ? 0x12151c
        : isAdventurer
          ? 0x3a3d42
          : 0x262c36;
    const shoeColor = generic ? [0x262c36, 0xe5e7eb, 0x6b3f1d, 0x111827, 0xb91c1c][rl(16, 5)] : shoeBase;
    const limbScale = isFemale ? 0.88 : 1.0;

    const group = new THREE.Group();

    // ==================== 1. PELVIS & BELT ====================
    const pelvis = new THREE.Group();
    pelvis.position.set(0, 0.84, 0);
    group.add(pelvis);

    const showBelt = !generic;
    const pelvisParts = [
      { geo: isFemale ? g.pelvisFemale : g.pelvisMale, color: isDress ? finalShirt : finalPants },
      ...(!showBelt ? [] : [{
        geo: g.prism,
        color: beltLeather,
        pos: [0, 0.072, 0],
        scale: [isFemale ? 0.262 : 0.280, 0.042, isFemale ? 0.150 : 0.158],
      },
      {
        geo: g.box,
        color: isAdventurer ? 0x8b7355 : buckleMetal,
        pos: [0, 0.072, isFemale ? -0.074 : -0.078],
        scale: [0.052, 0.044, 0.016],
      }]),
    ];

    if (!isFemale && showBelt) {
      for (const bx of [-0.10, 0.10])
        pelvisParts.push({ geo: g.box, color: beltLeather, pos: [bx, 0.072, -0.078], scale: [0.014, 0.050, 0.012] });
    }
    pelvisParts.push(
      { geo: g.box, color: tintHex(finalPants, 0.82), pos: [-0.092, 0.012, -0.099], rot: [0, 0, -0.35], scale: [0.070, 0.012, 0.012] },
      { geo: g.box, color: tintHex(finalPants, 0.82), pos: [0.092, 0.012, -0.099], rot: [0, 0, 0.35], scale: [0.070, 0.012, 0.012] }
    );

    if (isPolice) {
      pelvisParts.push(
        { geo: g.box, color: 0x11151d, pos: [0.154, 0.025, -0.02], scale: [0.050, 0.12, 0.078] },
        { geo: g.box, color: 0x11151d, pos: [-0.148, 0.066, -0.04], scale: [0.046, 0.070, 0.064] }
      );
    }

    if (isDress) {
      const dc = finalShirt;
      const skirtGeo = createPaintedLoft([
        { y: 0.120, rx: 0.152, rz: 0.110, shade: 0.96 },
        { y: 0.010, rx: 0.188, rz: 0.142, shade: 1.00 },
        { y: -0.160, rx: 0.222, rz: 0.178, shade: 1.02 },
        { y: -0.300, rx: 0.262, rz: 0.214, shade: 0.97 },
        { y: -0.322, rx: 0.264, rz: 0.216, shade: 0.80 },
        { y: -0.326, rx: 0.020, rz: 0.020, shade: 0.7 },
      ], 16, (y) => (y < -0.285 ? tintHex(dc, 0.78) : (y > 0.06 ? tintHex(dc, 0.62) : dc)));
      pelvisParts.push({ geo: skirtGeo, useVertexColor: true });
    }
    const pelvisMesh = mergeStylizedParts(pelvisParts, this.bodyMat);
    pelvisMesh.castShadow = true;
    pelvisMesh.receiveShadow = true;
    pelvis.add(pelvisMesh);

    // ==================== 2. SPINE — SCULPTED V-TAPER TORSO + EXACT OUTFITS ====================
    const spine = new THREE.Group();
    spine.position.set(0, 0.08, 0);
    pelvis.add(spine);

    const torsoRings = isFemale ? TORSO_RINGS_FEMALE : TORSO_RINGS_MALE;
    const suitCol = isPlayer && isSuit ? finalShirt : tintHex(finalShirt, 0.82);
    const lapelCol = tintHex(suitCol, 0.72);
    const stripeDark = tintHex(finalShirt, 0.84);
    const stripeLight = tintHex(finalShirt, 1.08);

    const torsoGeo = createPaintedLoft(torsoRings, 16, (y, front, sx) => {
      const absX = Math.abs(sx);

      if (isSuit) {
        // BUSINESS MAN SUIT: Crisp White V-Shirt + Tie + Tailored Jacket + Front White Split & Back Vent!
        if (front > 0.58) {
          if (y > 0.17) {
            const vHalf = 0.06 + Math.max(0, (y - 0.17) / 0.29) * 0.36;
            if (absX < 0.10) return 0x4b5563; // Slate grey tie
            if (absX < vHalf) return 0xf8fafc; // Crisp white dress shirt
            if (absX < vHalf + 0.16) return lapelCol; // Tailored lapel crease
          } else if (y < 0.02 && absX < 0.20) {
            return 0xf8fafc; // Iconic bottom white shirt triangle inside open suit hem!
          }
        }
        // Subtle dark center seam along lower back jacket vent
        if (front < -0.78 && y < 0.04 && absX < 0.08) return tintHex(suitCol, 0.72);
        return suitCol;
      }

      if (isAdventurer) {
        // ADVENTURER TUNIC: Muted Olive Horizontal Stripes + Crew Collar + Chest Backpack Straps!
        if (y > 0.435) return tintHex(finalShirt, 0.74); // Crew neck collar
        if (front > 0.48 && absX > 0.38 && absX < 0.66 && y > 0.06) return 0x3b3324; // Front harness straps
        if (y < -0.02) return tintHex(finalShirt, 0.82); // Tunic hem shadow
        if ((y > 0.31 && y < 0.37) || (y > 0.18 && y < 0.24)) return stripeLight;
        if ((y > 0.24 && y < 0.31) || (y > 0.08 && y < 0.15)) return stripeDark;
        return finalShirt;
      }

      if (isPolice) {
        if (y > 0.40) return front > 0.72 && absX < 0.14 ? 0x1c100a : finalShirt;
        if (y >= 0.05 && y <= 0.39) {
          if (front > 0.68 && sx < -0.18 && sx > -0.52 && y > 0.29 && y < 0.37) return goldColor;
          if (front < -0.65 && absX < 0.55 && y > 0.27 && y < 0.35) return 0xe2e8f0;
          return 0x2a180d;
        }
        return finalShirt;
      }

      if (isWorker) {
        if (y >= 0.04 && y <= 0.39) {
          if (y > 0.11 && y < 0.17) return 0xe2e8f0;
          if (front > 0.55 && absX > 0.32 && absX < 0.54) return 0xe2e8f0;
          return 0xf97316;
        }
        return finalShirt;
      }

      if (isDoctor) {
        if (front > 0.66 && absX < 0.28) return 0x0284c7;
        return 0xf1f5f9;
      }

      if (isGang) {
        if (front > 0.66 && y > 0.04 && y < 0.15 && absX < 0.45) return tintHex(finalShirt, 0.84);
        if (front > 0.68 && y > 0.34 && y < 0.41 && absX < 0.32) return goldColor;
        return finalShirt;
      }

      if (outfit === 'hoodie') {
        if (y > 0.43) return tintHex(finalShirt, 0.68);
        if (front > 0.55 && y > 0.02 && y < 0.17 && absX < 0.55) return tintHex(finalShirt, 0.84); // kangaroo pocket
        if (front > 0.82 && y > 0.22 && y < 0.40 && absX > 0.06 && absX < 0.14) return 0xe5e7eb; // drawstrings
        if (y < 0.0) return tintHex(finalShirt, 0.76); // ribbed hem
        return finalShirt;
      }
      if (outfit === 'jacket') {
        if (y > 0.43) return tintHex(finalShirt, 0.66);
        if (front > 0.55 && absX < (jacketZip ? 0.035 : 0.10 + Math.max(0, y - 0.25) * 0.5)) return jacketZip ? 0x9ca3af : innerCol; // open front shows the shirt
        if (y < 0.0) return tintHex(finalShirt, 0.80);
        return finalShirt;
      }
      if (outfit === 'tank') {
        if (y > 0.445) return finalSkin;
        if (absX > 0.85 && y > 0.40) return finalSkin; // bare shoulder caps
        if (front > 0.6 && y > 0.40 && absX < 0.5) return finalSkin; // scoop neck (3 facets wide, was a 1-facet notch)
        if (y < 0.0) return tintHex(finalShirt, 0.82);
        return finalShirt;
      }
      if (outfit === 'dress') {
        if (y > 0.445) return finalSkin;
        if (front > 0.55 && y > 0.40 && absX < 0.5) return finalSkin; // neckline
        if (sleeveless && absX > 0.85 && y > 0.40) return finalSkin;
        if (y > 0.085 && y < 0.14) return tintHex(finalShirt, 0.62); // waist sash
        return finalShirt;
      }
      if (outfit === 'blouse') {
        if (y > 0.445) return tintHex(finalShirt, 1.1);
        if (front > 0.6 && y > 0.385 && absX < 0.16 + (y - 0.385) * 1.2) return finalSkin; // V-neck
        return finalShirt;
      }
      if (outfit === 'henley' && front > 0.75 && y > 0.28 && absX < 0.05) return tintHex(finalShirt, 0.7);
      if (y > 0.43) return outfit === 'tee' && front > 0.5 && absX < 0.5 ? finalSkin : tintHex(finalShirt, 0.80);
      if (isJogger && front > 0.72 && absX < 0.12) return 0xf8fafc;
      return finalShirt;
    });

    const torsoParts = [{ geo: torsoGeo, useVertexColor: true }];

    if (isSuit) {
      // Crisp 3D White Collar Wings + Raised Tie Knot/Blade + Slim 3D Lapel Edges!
      torsoParts.push(
        { geo: g.box, color: 0xf8fafc, pos: [-0.044, 0.452, -0.042], rot: [0.22, 0.34, -0.24], scale: [0.056, 0.046, 0.072] },
        { geo: g.box, color: 0xf8fafc, pos: [0.044, 0.452, -0.042], rot: [0.22, -0.34, 0.24], scale: [0.056, 0.046, 0.072] },
        { geo: g.box, color: 0x64748b, pos: [0, 0.415, -0.106], scale: [0.032, 0.034, 0.022] }, // Tie knot
        { geo: g.box, color: 0x4b5563, pos: [0, 0.305, -0.114], rot: [-0.06, 0, 0], scale: [0.028, 0.20, 0.014] }, // Tie blade
        { geo: g.box, color: lapelCol, pos: [-0.058, 0.310, -0.110], rot: [0, 0.18, -0.28], scale: [0.034, 0.25, 0.016] },
        { geo: g.box, color: lapelCol, pos: [0.058, 0.310, -0.110], rot: [0, -0.18, 0.28], scale: [0.034, 0.25, 0.016] },
        { geo: g.box, color: 0x11151d, pos: [0, 0.165, -0.102], scale: [0.018, 0.018, 0.012] } // Suit waist button
      );
    } else if (isAdventurer) {
      // EXACT ADVENTURER 3D BACKPACK (Tapered pack + Angled Top Lid + Twin Buckle Straps + Bedroll!)
      const packMain = 0x4c4432;
      const packFlap = 0x5c533c;
      const strapDark = 0x352e21;
      const bedrollCol = 0x6e654b;
      const buckleCol = 0x9ca3af;
      torsoParts.push(
        { geo: g.backpackBodyGeo, color: packMain },
        // Overhanging angled top flap lid
        { geo: g.box, color: packFlap, pos: [0, 0.345, 0.205], rot: [0.16, 0, 0], scale: [0.305, 0.115, 0.145] },
        // Twin vertical leather straps + metallic buckles on back of pack
        { geo: g.box, color: strapDark, pos: [-0.072, 0.265, 0.268], rot: [0.05, 0, 0], scale: [0.026, 0.23, 0.016] },
        { geo: g.box, color: strapDark, pos: [0.072, 0.265, 0.268], rot: [0.05, 0, 0], scale: [0.026, 0.23, 0.016] },
        { geo: g.box, color: buckleCol, pos: [-0.072, 0.285, 0.278], scale: [0.032, 0.024, 0.012] },
        { geo: g.box, color: buckleCol, pos: [0.072, 0.285, 0.278], scale: [0.032, 0.024, 0.012] },
        // Lower rear pocket pouch
        { geo: g.box, color: tintHex(packMain, 0.85), pos: [0, 0.175, 0.258], scale: [0.22, 0.105, 0.042] },
        // Horizontal rolled sleeping mat / bedroll across top of shoulders (peeks out nicely from front!)
        { geo: g.prism, color: bedrollCol, pos: [0, 0.425, 0.148], rot: [0, 0, Math.PI / 2], scale: [0.112, 0.395, 0.112] },
        { geo: g.prism, color: strapDark, pos: [-0.11, 0.425, 0.148], rot: [0, 0, Math.PI / 2], scale: [0.118, 0.028, 0.118] },
        { geo: g.prism, color: strapDark, pos: [0.11, 0.425, 0.148], rot: [0, 0, Math.PI / 2], scale: [0.118, 0.028, 0.118] },
        // Over-the-shoulder harness caps bridging back pack to front straps
        { geo: g.box, color: strapDark, pos: [-0.115, 0.432, 0.015], rot: [0.18, 0, 0.12], scale: [0.044, 0.026, 0.22] },
        { geo: g.box, color: strapDark, pos: [0.115, 0.432, 0.015], rot: [0.18, 0, -0.12], scale: [0.044, 0.026, 0.22] }
      );
    } else if (isGang) {
      torsoParts.push({
        geo: g.octa, color: tintHex(finalShirt, 0.78),
        pos: [0, 0.415, 0.092], scale: [0.21, 0.13, 0.14],
      });
    }

    if (outfit === 'hoodie') {
      torsoParts.push(
        { geo: g.octa, color: tintHex(finalShirt, 0.9), pos: [0, 0.458, 0.05], scale: [0.25, 0.085, 0.18] }, // bunched hood
        { geo: g.box, color: tintHex(finalShirt, 0.74), pos: [-0.075, 0.30, -0.109], rot: [0, 0, 0.05], scale: [0.014, 0.10, 0.012] }
      );
    } else if (outfit === 'jacket') {
      torsoParts.push(
        { geo: g.box, color: tintHex(finalShirt, 0.7), pos: [-0.052, 0.452, -0.056], rot: [0.30, 0.40, -0.26], scale: [0.074, 0.054, 0.080] },
        { geo: g.box, color: tintHex(finalShirt, 0.7), pos: [0.052, 0.452, -0.056], rot: [0.30, -0.40, 0.26], scale: [0.074, 0.054, 0.080] },
        { geo: g.box, color: tintHex(finalShirt, 0.78), pos: [-0.092, 0.055, -0.100], rot: [0, 0, -0.35], scale: [0.070, 0.012, 0.016] },
        { geo: g.box, color: tintHex(finalShirt, 0.78), pos: [0.092, 0.055, -0.100], rot: [0, 0, 0.35], scale: [0.070, 0.012, 0.016] },
        { geo: g.box, color: tintHex(finalShirt, 0.62), pos: [-0.058, 0.30, -0.110], rot: [0, 0.16, -0.2], scale: [0.026, 0.24, 0.014] },
        { geo: g.box, color: tintHex(finalShirt, 0.62), pos: [0.058, 0.30, -0.110], rot: [0, -0.16, 0.2], scale: [0.026, 0.24, 0.014] }
      );
    }

    if (outfit === 'none' || outfit === 'tee' || outfit === 'blouse' || outfit === 'henley') {
      // everyday-wear detail: folded collar, button placket, chest pocket with flap, hem band
      const collarCol = isPolice ? 0x1c100a : isDoctor ? 0xffffff : tintHex(finalShirt, isWorker ? 0.9 : 1.12);
      const lineCol = tintHex(finalShirt, 0.72);
      torsoParts.push(
        { geo: g.box, color: collarCol, pos: [-0.046, 0.455, -0.050], rot: [0.26, 0.36, -0.22], scale: [0.060, 0.040, 0.070] },
        { geo: g.box, color: collarCol, pos: [0.046, 0.455, -0.050], rot: [0.26, -0.36, 0.22], scale: [0.060, 0.040, 0.070] }
      );
      if (!isWorker && !isGang) {
        torsoParts.push(
          { geo: g.box, color: lineCol, pos: [0, 0.27, -0.110], scale: [0.010, 0.30, 0.010] },
          { geo: g.box, color: tintHex(finalShirt, 0.88), pos: [0.085, 0.31, -0.109], scale: [0.062, 0.062, 0.010] },
          { geo: g.box, color: lineCol, pos: [0.085, 0.343, -0.1105], scale: [0.066, 0.008, 0.010] }
        );
      } else {
        torsoParts.push(
          { geo: g.box, color: tintHex(finalShirt, 0.82), pos: [-0.085, 0.29, -0.109], scale: [0.066, 0.070, 0.010] },
          { geo: g.box, color: tintHex(finalShirt, 0.82), pos: [0.085, 0.29, -0.109], scale: [0.066, 0.070, 0.010] }
        );
      }
      torsoParts.push({ geo: g.box, color: tintHex(finalShirt, 0.8), pos: [0, 0.052, -0.004], scale: isFemale ? [0.222, 0.026, 0.164] : [0.262, 0.026, 0.186] }); // hem band
    }

    const torsoMesh = mergeStylizedParts(torsoParts, this.bodyMat);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    spine.add(torsoMesh);

    // ==================== 3. CHISELED HEAD, SCULPTED HAIR (FRONT SWEEP + JAGGED BACK NAPE!) ====================
    const head = new THREE.Group();
    head.position.set(0, isFemale ? 0.485 : 0.495, 0);
    spine.add(head);

    const headScale = isFemale ? 0.96 : 1.04;
    const irisCol = [0x4a2f1c, 0x3b5f8a, 0x3f6b45, 0x7a5a2a][Math.abs((finalShirt | 0) ^ (finalHair | 0) ^ (finalSkin | 0)) % 4];
    const headGeo = createPaintedLoft(HEAD_RINGS, 14, () => finalSkin);

    const headParts = [
      { geo: g.neckGeo, color: finalSkin, scale: [isFemale ? 0.88 : 1.0, 1.0, isFemale ? 0.88 : 1.0] },
      { geo: headGeo, useVertexColor: true, pos: [0, 0.02, 0], scale: [headScale, headScale, headScale] },
      // nose: bridge, rounded tip, nostrils
      { geo: g.wedge, color: tintHex(finalSkin, 0.95), pos: [0, 0.150, -0.104], rot: [-0.22, 0, 0], scale: [0.024, 0.054, 0.034] },
      { geo: g.octa, color: mixHex(finalSkin, 0xd9776b, 0.16), pos: [0, 0.1295, -0.1075], scale: [0.030, 0.021, 0.026] },
      { geo: g.box, color: tintHex(finalSkin, 0.52), pos: [-0.0105, 0.1235, -0.1045], scale: [0.0075, 0.0055, 0.006] },
      { geo: g.box, color: tintHex(finalSkin, 0.52), pos: [0.0105, 0.1235, -0.1045], scale: [0.0075, 0.0055, 0.006] },
      // ears with inner shading and lobes
      { geo: g.box, color: tintHex(finalSkin, 0.93), pos: [-0.098, 0.160, 0.004], rot: [0, 0.18, 0.12], scale: [0.018, 0.050, 0.036] },
      { geo: g.box, color: tintHex(finalSkin, 0.93), pos: [0.098, 0.160, 0.004], rot: [0, -0.18, -0.12], scale: [0.018, 0.050, 0.036] },
      { geo: g.box, color: tintHex(finalSkin, 0.76), pos: [-0.1015, 0.162, 0.004], rot: [0, 0.18, 0.12], scale: [0.007, 0.030, 0.020] },
      { geo: g.box, color: tintHex(finalSkin, 0.76), pos: [0.1015, 0.162, 0.004], rot: [0, -0.18, -0.12], scale: [0.007, 0.030, 0.020] },
      { geo: g.box, color: tintHex(finalSkin, 0.97), pos: [-0.097, 0.131, 0.004], scale: [0.014, 0.012, 0.018] },
      { geo: g.box, color: tintHex(finalSkin, 0.97), pos: [0.097, 0.131, 0.004], scale: [0.014, 0.012, 0.018] },
      // eyes: socket shadow, white, coloured iris, pupil, catch-light, upper lid, lower lid
      { geo: g.box, color: tintHex(finalSkin, 0.86), pos: [-0.040, 0.175, -0.0925], scale: [0.046, 0.030, 0.008] },
      { geo: g.box, color: tintHex(finalSkin, 0.86), pos: [0.040, 0.175, -0.0925], scale: [0.046, 0.030, 0.008] },
      { geo: g.box, color: 0xf1f5f9, pos: [-0.040, 0.175, -0.0955], scale: [0.038, 0.022, 0.010] },
      { geo: g.box, color: 0xf1f5f9, pos: [0.040, 0.175, -0.0955], scale: [0.038, 0.022, 0.010] },
      { geo: g.box, color: irisCol, pos: [-0.039, 0.175, -0.1010], scale: [0.021, 0.021, 0.006] },
      { geo: g.box, color: irisCol, pos: [0.039, 0.175, -0.1010], scale: [0.021, 0.021, 0.006] },
      { geo: g.box, color: 0x0b0806, pos: [-0.039, 0.175, -0.1040], scale: [0.011, 0.011, 0.004] },
      { geo: g.box, color: 0x0b0806, pos: [0.039, 0.175, -0.1040], scale: [0.011, 0.011, 0.004] },
      { geo: g.box, color: 0xffffff, pos: [-0.034, 0.1795, -0.1055], scale: [0.0045, 0.0045, 0.003] },
      { geo: g.box, color: 0xffffff, pos: [0.044, 0.1795, -0.1055], scale: [0.0045, 0.0045, 0.003] },
      { geo: g.box, color: isFemale ? 0x2a1a14 : tintHex(finalSkin, 0.5), pos: [-0.040, 0.1885, -0.0995], scale: [isFemale ? 0.046 : 0.040, isFemale ? 0.0085 : 0.006, 0.010] },
      { geo: g.box, color: isFemale ? 0x2a1a14 : tintHex(finalSkin, 0.5), pos: [0.040, 0.1885, -0.0995], scale: [isFemale ? 0.046 : 0.040, isFemale ? 0.0085 : 0.006, 0.010] },
      { geo: g.box, color: tintHex(finalSkin, 0.8), pos: [-0.040, 0.1625, -0.0975], scale: [0.034, 0.005, 0.007] },
      { geo: g.box, color: tintHex(finalSkin, 0.8), pos: [0.040, 0.1625, -0.0975], scale: [0.034, 0.005, 0.007] },
      // brows: arched, thinner and lighter on women
      { geo: g.box, color: tintHex(finalHair, isFemale ? 0.7 : 0.82), pos: [-0.034, 0.197, -0.1005], rot: [0, 0, 0.05], scale: [isFemale ? 0.026 : 0.030, isFemale ? 0.008 : 0.014, 0.016] },
      { geo: g.box, color: tintHex(finalHair, isFemale ? 0.7 : 0.82), pos: [0.034, 0.197, -0.1005], rot: [0, 0, -0.05], scale: [isFemale ? 0.026 : 0.030, isFemale ? 0.008 : 0.014, 0.016] },
      { geo: g.box, color: tintHex(finalHair, isFemale ? 0.7 : 0.82), pos: [-0.056, 0.2005, -0.0975], rot: [0, 0.3, 0.30], scale: [isFemale ? 0.022 : 0.026, isFemale ? 0.007 : 0.012, 0.014] },
      { geo: g.box, color: tintHex(finalHair, isFemale ? 0.7 : 0.82), pos: [0.056, 0.2005, -0.0975], rot: [0, -0.3, -0.30], scale: [isFemale ? 0.022 : 0.026, isFemale ? 0.007 : 0.012, 0.014] },
    ];

    if (isFemale) {
      // lashes (outer flick) and warm cheek blush
      for (const sx of [-1, 1]) {
        headParts.push(
          { geo: g.box, color: 0x2a1a14, pos: [sx * 0.063, 0.1895, -0.0965], rot: [0, 0, sx * -0.5], scale: [0.012, 0.005, 0.008] },
          { geo: g.box, color: mixHex(finalSkin, 0xf08a8a, 0.22), pos: [sx * 0.062, 0.135, -0.0905], scale: [0.032, 0.020, 0.007] }
        );
      }
    }
    if (isElder) {
      headParts.push(
        { geo: g.box, color: tintHex(finalSkin, 0.84), pos: [0, 0.214, -0.1015], scale: [0.070, 0.0035, 0.004] },
        { geo: g.box, color: tintHex(finalSkin, 0.86), pos: [0, 0.2235, -0.1015], scale: [0.054, 0.003, 0.004] },
        { geo: g.box, color: tintHex(finalSkin, 0.84), pos: [-0.027, 0.118, -0.098], rot: [0, 0, 0.7], scale: [0.026, 0.004, 0.005] },
        { geo: g.box, color: tintHex(finalSkin, 0.84), pos: [0.027, 0.118, -0.098], rot: [0, 0, -0.7], scale: [0.026, 0.004, 0.005] },
        { geo: g.box, color: tintHex(finalSkin, 0.86), pos: [-0.078, 0.172, -0.086], rot: [0, 0.6, 0.3], scale: [0.016, 0.004, 0.004] },
        { geo: g.box, color: tintHex(finalSkin, 0.86), pos: [0.078, 0.172, -0.086], rot: [0, -0.6, -0.3], scale: [0.016, 0.004, 0.004] }
      );
    }
    if (stubble) headParts.push({ geo: g.beardShellGeo, color: tintHex(finalSkin, 0.80), pos: [0, 0.017, 0], scale: [headScale * 1.004, headScale * 1.004, headScale * 1.004] });
    if (hasEarrings) {
      headParts.push(
        { geo: g.octa, color: 0xfacc15, pos: [-0.099, 0.118, 0.004], scale: [0.016, 0.022, 0.016] },
        { geo: g.octa, color: 0xfacc15, pos: [0.099, 0.118, 0.004], scale: [0.016, 0.022, 0.016] }
      );
    }

    if (hasBeard) {
      // Sculpted 3D Adventurer Full Beard + Mustache + Recessed Mouth Slot
      headParts.push(
        { geo: g.beardShellGeo, color: finalHair, pos: [0, 0.018, 0], scale: [headScale, headScale, headScale] },
        { geo: g.box, color: tintHex(finalHair, 0.90), pos: [0, 0.118, -0.098], scale: [0.080, 0.020, 0.022] },
        { geo: g.box, color: tintHex(finalSkin, 0.88), pos: [0, 0.102, -0.102], scale: [0.038, 0.013, 0.010] }
      );
    } else {
      const lipU = isFemale ? 0xc4606e : mixHex(finalSkin, 0xa8505a, 0.30);
      const lipL = isFemale ? 0xb04a5c : mixHex(finalSkin, 0x9a4650, 0.28);
      headParts.push(
        { geo: g.box, color: tintHex(finalSkin, 0.80), pos: [0, 0.1145, -0.0965], scale: [0.022, 0.008, 0.006] }, // philtrum shadow
        { geo: g.box, color: lipU, pos: [0, 0.1065, -0.0940], scale: [isFemale ? 0.044 : 0.040, isFemale ? 0.009 : 0.007, 0.011] },
        { geo: g.box, color: lipL, pos: [0, 0.0970, -0.0935], scale: [isFemale ? 0.038 : 0.034, isFemale ? 0.011 : 0.009, 0.011] },
        { geo: g.box, color: tintHex(finalSkin, 0.62), pos: [0, 0.1020, -0.0990], scale: [0.036, 0.0025, 0.004] }, // mouth line
        { geo: g.box, color: tintHex(finalSkin, 0.74), pos: [-0.0225, 0.1040, -0.0895], rot: [0, 0.5, 0.3], scale: [0.010, 0.006, 0.008] },
        { geo: g.box, color: tintHex(finalSkin, 0.74), pos: [0.0225, 0.1040, -0.0895], rot: [0, -0.5, -0.3], scale: [0.010, 0.006, 0.008] },
        { geo: g.box, color: tintHex(finalSkin, 0.93), pos: [0, 0.0765, -0.0905], scale: [0.028, 0.016, 0.008] }, // chin
        // soft cheek tone
        { geo: g.box, color: tintHex(finalSkin, isFemale ? 1.04 : 0.97), pos: [-0.060, 0.135, -0.090], scale: [0.030, 0.020, 0.008] },
        { geo: g.box, color: tintHex(finalSkin, isFemale ? 1.04 : 0.97), pos: [0.060, 0.135, -0.090], scale: [0.030, 0.020, 0.008] }
      );
    }

    if (isPolice) {
      headParts.push(
        { geo: g.hairShellGeo, color: finalHair, pos: [0, 0.01, 0.008], scale: [0.96, 0.92, 0.96] },
        { geo: g.prism, color: 0x3b2314, pos: [0, 0.275, 0.006], rot: [-0.08, 0, 0], scale: [0.242, 0.082, 0.260] },
        { geo: g.prism, color: 0x24150b, pos: [0, 0.236, 0.004], scale: [0.216, 0.034, 0.230] },
        { geo: g.box, color: 0x0b0f17, pos: [0, 0.230, -0.128], rot: [0.16, 0, 0], scale: [0.192, 0.018, 0.106] },
        { geo: g.box, color: goldColor, pos: [0, 0.266, -0.126], scale: [0.038, 0.040, 0.014] }
      );
    } else if (isWorker) {
      headParts.push(
        { geo: g.hairShellGeo, color: 0xeab308, pos: [0, 0.04, 0], scale: [1.10, 1.04, 1.08] },
        { geo: g.prism, color: 0xca8a04, pos: [0, 0.224, -0.015], scale: [0.256, 0.022, 0.282] },
        { geo: g.box, color: 0xfef08a, pos: [0, 0.312, 0], scale: [0.034, 0.034, 0.19] }
      );
    } else if (isGang) {
      headParts.push(
        { geo: g.hairShellGeo, color: tintHex(finalShirt, 0.76), pos: [0, 0.026, 0], scale: [1.05, 1.02, 1.05] },
        { geo: g.box, color: darkTrim, pos: [0, 0.224, 0.122], rot: [-0.12, 0, 0], scale: [0.170, 0.018, 0.106] }
      );
    } else {
      const hairHi = tintHex(finalHair, 1.14);
      const hairLo = tintHex(finalHair, 0.84);
      const shell = (sc = 1.04, col = finalHair) => ({ geo: g.hairShellGeo, color: col, pos: [0, 0.018, 0.004], scale: [sc, sc, sc * 1.01] });
      const fringe = (w = 1) => [
        { geo: g.wedge, color: hairHi, pos: [-0.044, 0.244, -0.094], rot: [0.34, 0.18, 0.56], scale: [0.076 * w, 0.112, 0.060] },
        { geo: g.wedge, color: finalHair, pos: [0.056, 0.236, -0.086], rot: [0.24, -0.22, -0.46], scale: [0.062 * w, 0.092, 0.052] },
      ];
      let style;
      if (isPlayer || isAdventurer) style = 'quiff';
      else if (isFemale) style = ['bob', 'long', 'long', 'ponytail', 'bun', 'pixie', 'bob', 'long'][rl(20, 8)];
      else style = isElder ? 'crop' : ['quiff', 'quiff', 'crop', 'buzz', 'side', 'curly', 'long', 'quiff'][rl(20, 8)];
      if (hatKind) style = 'hat';

      if (style === 'hat') {
        headParts.push(
          { geo: g.box, color: tintHex(finalHair, 0.84), pos: [-0.099, 0.160, -0.030], scale: [0.016, 0.060, 0.034] },
          { geo: g.box, color: tintHex(finalHair, 0.84), pos: [0.099, 0.160, -0.030], scale: [0.016, 0.060, 0.034] },
          ...(isFemale ? [{ geo: g.box, color: tintHex(finalHair, 0.9), pos: [0, 0.07, 0.100], scale: [0.150, 0.250, 0.060] }] : [])
        );
      } else if (style === 'bob') {
        headParts.push(
          shell(1.04), { geo: g.octa, color: tintHex(finalHair, 0.92), pos: [0, 0.145, 0.104], scale: [0.22, 0.26, 0.14] },
          { geo: g.box, color: tintHex(finalHair, 0.88), pos: [-0.094, 0.140, 0.028], rot: [0, 0, 0.08], scale: [0.050, 0.19, 0.086] },
          { geo: g.box, color: tintHex(finalHair, 0.88), pos: [0.094, 0.140, 0.028], rot: [0, 0, -0.08], scale: [0.050, 0.19, 0.086] },
          { geo: g.box, color: tintHex(finalHair, 1.06), pos: [-0.034, 0.244, -0.086], rot: [0.22, 0.18, 0.28], scale: [0.120, 0.050, 0.064] }
        );
      } else if (style === 'long') {
        headParts.push(
          shell(1.05),
          { geo: g.box, color: tintHex(finalHair, 0.9), pos: [0, 0.07, 0.094], scale: [0.205, 0.40, 0.070] },
          { geo: g.octa, color: tintHex(finalHair, 0.86), pos: [0, -0.115, 0.098], scale: [0.20, 0.17, 0.080] },
          { geo: g.box, color: tintHex(finalHair, 0.88), pos: [-0.096, 0.07, 0.020], rot: [0, 0, 0.05], scale: [0.046, 0.30, 0.100] },
          { geo: g.box, color: tintHex(finalHair, 0.88), pos: [0.096, 0.07, 0.020], rot: [0, 0, -0.05], scale: [0.046, 0.30, 0.100] },
          { geo: g.box, color: hairHi, pos: [0, 0.272, -0.050], rot: [-0.10, 0, 0], scale: [0.150, 0.050, 0.140] },
          ...fringe(1.05)
        );
      } else if (style === 'ponytail') {
        headParts.push(
          shell(1.04), ...fringe(1.0),
          { geo: g.box, color: tintHex(finalHair, 0.95), pos: [0, 0.266, -0.020], rot: [-0.10, 0, 0], scale: [0.150, 0.046, 0.150] },
          { geo: g.box, color: 0xdc2626, pos: [0, 0.205, 0.108], scale: [0.050, 0.030, 0.040] },
          { geo: g.box, color: tintHex(finalHair, 0.9), pos: [0, 0.120, 0.152], rot: [0.28, 0, 0], scale: [0.060, 0.200, 0.058] },
          { geo: g.wedge, color: hairLo, pos: [0, 0.000, 0.172], rot: [Math.PI - 0.30, 0, 0], scale: [0.066, 0.110, 0.052] }
        );
      } else if (style === 'bun') {
        headParts.push(
          shell(1.04), ...fringe(0.9),
          { geo: g.octa, color: tintHex(finalHair, 0.96), pos: [0, 0.322, 0.030], scale: [0.120, 0.100, 0.120] },
          { geo: g.box, color: 0xfacc15, pos: [0, 0.282, 0.030], scale: [0.092, 0.012, 0.092] },
          { geo: g.box, color: hairLo, pos: [-0.100, 0.150, 0.030], scale: [0.020, 0.090, 0.060] },
          { geo: g.box, color: hairLo, pos: [0.100, 0.150, 0.030], scale: [0.020, 0.090, 0.060] }
        );
      } else if (style === 'pixie') {
        headParts.push(
          shell(1.05), ...fringe(1.15),
          { geo: g.box, color: hairHi, pos: [0, 0.270, -0.040], rot: [-0.14, 0, 0], scale: [0.150, 0.050, 0.150] },
          { geo: g.box, color: hairLo, pos: [-0.100, 0.165, 0.010], scale: [0.026, 0.080, 0.060] },
          { geo: g.box, color: hairLo, pos: [0.100, 0.165, 0.010], scale: [0.026, 0.080, 0.060] }
        );
      } else if (style === 'crop') {
        headParts.push(
          shell(1.035), { geo: g.box, color: hairHi, pos: [0, 0.236, -0.090], rot: [0.30, 0, 0], scale: [0.170, 0.040, 0.050] },
          { geo: g.box, color: hairLo, pos: [-0.099, 0.165, -0.034], scale: [0.016, 0.070, 0.036] },
          { geo: g.box, color: hairLo, pos: [0.099, 0.165, -0.034], scale: [0.016, 0.070, 0.036] }
        );
      } else if (style === 'buzz') {
        headParts.push(shell(1.0, tintHex(finalHair, 0.66)), { geo: g.box, color: tintHex(finalHair, 0.6), pos: [0, 0.232, -0.098], scale: [0.150, 0.016, 0.014] });
      } else if (style === 'side') {
        headParts.push(
          shell(1.04), { geo: g.box, color: hairHi, pos: [0, 0.284, -0.012], rot: [-0.06, 0.06, 0], scale: [0.170, 0.052, 0.190] },
          { geo: g.box, color: hairHi, pos: [-0.040, 0.248, -0.090], rot: [0.28, 0.12, 0.40], scale: [0.130, 0.046, 0.070] },
          { geo: g.box, color: tintHex(finalHair, 0.6), pos: [0.046, 0.298, -0.040], scale: [0.006, 0.010, 0.120] },
          { geo: g.box, color: hairLo, pos: [-0.100, 0.165, -0.030], scale: [0.018, 0.075, 0.040] },
          { geo: g.box, color: hairLo, pos: [0.100, 0.165, -0.030], scale: [0.018, 0.075, 0.040] }
        );
      } else if (style === 'curly') {
        headParts.push(shell(1.03));
        for (let i = 0; i < 7; i++) {
          const an = (i / 7) * Math.PI * 2 + 0.3;
          headParts.push({ geo: g.octa, color: i % 2 ? hairHi : finalHair, pos: [Math.cos(an) * 0.076, 0.262, Math.sin(an) * 0.082], scale: [0.092, 0.086, 0.092] });
        }
        headParts.push(
          { geo: g.octa, color: hairHi, pos: [0, 0.318, 0], scale: [0.110, 0.080, 0.110] },
          { geo: g.octa, color: finalHair, pos: [-0.040, 0.300, -0.060], scale: [0.080, 0.070, 0.080] },
          { geo: g.octa, color: finalHair, pos: [0.040, 0.300, -0.060], scale: [0.080, 0.070, 0.080] }
        );
      } else {
        // 'quiff': layered swept hair, bangs, side locks, back nape spikes
        headParts.push(
          shell(1.04),
          { geo: g.box, color: hairHi, pos: [0.016, 0.286, -0.034], rot: [-0.18, 0.14, -0.22], scale: [0.155, 0.066, 0.155] },
          ...fringe(1.0),
          { geo: g.wedge, color: hairLo, pos: [-0.100, 0.176, -0.010], rot: [Math.PI, 0, 0.08], scale: [0.034, 0.115, 0.052] },
          { geo: g.wedge, color: hairLo, pos: [0.100, 0.176, -0.010], rot: [Math.PI, 0, -0.08], scale: [0.034, 0.115, 0.052] },
          { geo: g.wedge, color: hairLo, pos: [-0.076, 0.125, 0.084], rot: [Math.PI - 0.18, 0, 0.16], scale: [0.044, 0.125, 0.042] },
          { geo: g.wedge, color: finalHair, pos: [-0.038, 0.118, 0.102], rot: [Math.PI - 0.12, 0, 0.06], scale: [0.048, 0.135, 0.044] },
          { geo: g.wedge, color: hairLo, pos: [0.000, 0.112, 0.108], rot: [Math.PI - 0.10, 0, 0], scale: [0.050, 0.140, 0.044] },
          { geo: g.wedge, color: finalHair, pos: [0.038, 0.118, 0.102], rot: [Math.PI - 0.12, 0, -0.06], scale: [0.048, 0.135, 0.044] },
          { geo: g.wedge, color: hairLo, pos: [0.076, 0.125, 0.084], rot: [Math.PI - 0.18, 0, -0.16], scale: [0.044, 0.125, 0.042] }
        );
      }

      // hats sit on top of the cropped hair
      if (hatKind === 'cap') {
        headParts.push(
          { geo: g.hairShellGeo, color: hatCol, pos: [0, 0.034, 0.004], scale: [1.10, 1.02, 1.10] },
          { geo: g.box, color: tintHex(hatCol, 0.8), pos: [0, 0.234, -0.134], rot: [0.12, 0, 0], scale: [0.168, 0.014, 0.100] },
          { geo: g.box, color: tintHex(hatCol, 1.25), pos: [0, 0.318, 0.004], scale: [0.020, 0.012, 0.020] }
        );
      } else if (hatKind === 'beanie') {
        headParts.push(
          { geo: g.hairShellGeo, color: hatCol, pos: [0, 0.042, 0.004], scale: [1.12, 1.07, 1.12] },
          { geo: g.prism, color: tintHex(hatCol, 0.8), pos: [0, 0.222, 0.004], scale: [0.222, 0.044, 0.234] },
          { geo: g.octa, color: tintHex(hatCol, 1.2), pos: [0, 0.358, 0.004], scale: [0.050, 0.044, 0.050] }
        );
      }
    }

    if (sunglasses) {
      headParts.push(
        { geo: g.box, color: 0x0b0f14, pos: [-0.042, 0.176, -0.108], scale: [0.056, 0.030, 0.012] },
        { geo: g.box, color: 0x0b0f14, pos: [0.042, 0.176, -0.108], scale: [0.056, 0.030, 0.012] },
        { geo: g.box, color: 0x1f2937, pos: [0, 0.180, -0.110], scale: [0.030, 0.007, 0.008] },
        { geo: g.box, color: 0x1f2937, pos: [-0.092, 0.178, -0.050], scale: [0.006, 0.007, 0.100] },
        { geo: g.box, color: 0x1f2937, pos: [0.092, 0.178, -0.050], scale: [0.006, 0.007, 0.100] }
      );
    }
    if (hasGlasses && !isPlayer && !isAdventurer && !isSuit && !hasBeard) {
      headParts.push(
        { geo: g.box, color: 0x1e293b, pos: [-0.040, 0.175, -0.108], scale: [0.048, 0.026, 0.010] },
        { geo: g.box, color: 0x1e293b, pos: [0.040, 0.175, -0.108], scale: [0.048, 0.026, 0.010] },
        { geo: g.box, color: buckleMetal, pos: [0, 0.179, -0.110], scale: [0.030, 0.006, 0.008] }
      );
    }

    const headMesh = mergeStylizedParts(headParts, this.bodyMat);
    headMesh.castShadow = true;
    head.add(headMesh);

    // ==================== 4. SLENDER FACETED ARMS, CRISP CUFFS & STYLIZED HANDS ====================
    const hasLongSleeves = (isSuit || isGang || isDoctor || isJogger || outfit === 'hoodie' || outfit === 'jacket' || outfit === 'henley') && !sleeveless;
    const upperArmColor = isDoctor ? 0xf1f5f9 : isSuit ? suitCol : isGang ? tintHex(finalShirt, 0.86) : finalShirt;
    const cuffColor = isSuit ? 0xf8fafc : tintHex(upperArmColor, 0.76);

    const upperArmGeo = createPaintedLoft(UPPER_ARM_RINGS, 10, (y) => {
      if (sleeveless) return finalSkin; // bare arm, matches the bare shoulder cap on the torso (was a shirt-coloured patch)
      if (hasLongSleeves) return upperArmColor;
      if (y > -0.128) return upperArmColor;
      if (y > -0.158) return tintHex(upperArmColor, 0.78); // Rolled short-sleeve cuff
      return finalSkin; // Clean bare arm below short sleeve
    });

    const forearmGeo = createPaintedLoft(FOREARM_RINGS, 10, (y) => {
      if (!hasLongSleeves) return finalSkin;
      if (y < -0.232) return finalSkin;
      if (y < -0.192) return cuffColor; // Crisp white suit shirt cuff peeking out!
      return upperArmColor;
    });

    const buildArm = (side) => {
      // Closer shoulderX (0.184) tucks deltoid seamlessly into sloped torso -> ZERO robotic gap!
      const shoulderX = side * (isFemale ? 0.162 : 0.184);
      const shoulderY = isFemale ? 0.385 : 0.400;

      const upperArm = new THREE.Group();
      upperArm.position.set(shoulderX, shoulderY, 0);
      spine.add(upperArm);

      const upperMesh = mergeStylizedParts(
        [{ geo: upperArmGeo, useVertexColor: true, scale: [limbScale, 1.0, limbScale] }],
        this.bodyMat
      );
      upperArm.add(upperMesh);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.285, 0);
      upperArm.add(elbow);

      const lowerParts = [
        { geo: forearmGeo, useVertexColor: true, scale: [limbScale, 1.0, limbScale] },
        { geo: g.handPalmGeo, color: finalSkin, pos: [0, -0.252, 0], scale: [limbScale, 1.0, limbScale] },
        // four fingers (index .. little), each a touch shorter and more curled than the last, fingertips toward the palm
        ...[[-0.026, 1.0, 0.20], [-0.009, 1.10, 0.28], [0.008, 1.04, 0.34], [0.024, 0.84, 0.42]].map(([fz, fl, curl]) => ({
          geo: g.fingerGeo,
          color: finalSkin,
          pos: [0, -0.252 - 0.082 * limbScale, fz * limbScale],
          rot: [0, 0, -side * curl],
          scale: [limbScale, fl * limbScale, limbScale],
        })),
        {
          geo: g.box,
          color: tintHex(finalSkin, 0.94),
          pos: [-side * 0.020 * limbScale, -0.290, -0.032],
          rot: [0.42, 0, side * 0.38],
          scale: [0.017 * limbScale, 0.042, 0.019 * limbScale],
        },
      ];

      if (hasWatch && side === -1) {
        lowerParts.push(
          { geo: g.box, color: 0x1f2937, pos: [0, -0.205, 0], scale: [0.072 * limbScale, 0.016, 0.076 * limbScale] },
          { geo: g.box, color: 0xcbd5e1, pos: [0, -0.205, -0.037 * limbScale], scale: [0.026, 0.016, 0.006] }
        );
      }
      const lowerMesh = mergeStylizedParts(lowerParts, this.bodyMat);
      elbow.add(lowerMesh);

      return { upperArm, elbow };
    };

    const leftArmBuilt = buildArm(-1);
    const rightArmBuilt = buildArm(1);

    const rHandSocket = new THREE.Group();
    rHandSocket.position.set(0, -0.295, -0.025);
    rightArmBuilt.elbow.add(rHandSocket);

    // ==================== 5. TALL SLENDER LEGS, CARGO POCKETS & SLEEK BOOTS ====================
    const hasCargo = isAdventurer || isGang || isWorker;
    const thighGeo = createPaintedLoft(THIGH_RINGS, 12, (y, front) => {
      if (isDress) return finalSkin;
      if (lowerSkin) return y > -0.165 ? finalPants : (y > -0.185 ? tintHex(finalPants, 0.8) : finalSkin);
      if (hasCargo && y < -0.315 && y > -0.405 && front > 0.25) return tintHex(finalPants, 0.76); // Knee patch
      return finalPants;
    });

    const shinGeo = createPaintedLoft(SHIN_RINGS, 12, (y) => {
      if (y < -0.270) return shoeColor; // Crisp boot collar / trouser cuff
      if (isDress || lowerSkin) return y < -0.245 ? 0xf1f5f9 : finalSkin; // bare shin, white sock line
      return finalPants;
    });

    const buildLeg = (side) => {
      // Natural slender hip spacing (0.082) -> tall athletic Quaternius stance!
      const hipX = side * (isFemale ? 0.080 : 0.082);

      const thigh = new THREE.Group();
      thigh.position.set(hipX, -0.04, 0);
      pelvis.add(thigh);

      const thighParts = [
        { geo: thighGeo, useVertexColor: true, scale: [isFemale ? 0.92 : 1.0, 1.0, isFemale ? 0.92 : 1.0] },
      ];
      if (hasCargo) {
        // 3D Low-Poly Side Cargo Pocket + Back Thigh Pocket (matches image_586038!)
        thighParts.push(
          { geo: g.box, color: tintHex(finalPants, 0.84), pos: [side * 0.072, -0.19, 0], scale: [0.022, 0.125, 0.084] },
          { geo: g.box, color: tintHex(finalPants, 0.80), pos: [0, -0.10, 0.076], scale: [0.072, 0.085, 0.020] }
        );
      }

      const thighMesh = mergeStylizedParts(thighParts, this.bodyMat);
      thigh.add(thighMesh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.39, 0);
      thigh.add(knee);

      const shinParts = [
        { geo: shinGeo, useVertexColor: true, scale: [isFemale ? 0.92 : 1.0, 1.0, isFemale ? 0.92 : 1.0] },
      ];

      const shinMesh = mergeStylizedParts(shinParts, this.bodyMat);
      knee.add(shinMesh);

      // real ankle hinge: the shoe pitches on its own (heel strike, flat stance, toe-off)
      const ANK = -0.335;
      const ankle = new THREE.Group();
      ankle.position.set(0, ANK, 0);
      knee.add(ankle);
      const footMesh = mergeStylizedParts([
        { geo: g.shoeGeo, color: shoeColor, pos: [0, -ANK, 0] },
        { geo: g.box, color: tintHex(shoeColor, 0.65), pos: [0, -0.400 - ANK, -0.046], scale: [0.100, 0.018, 0.238] },
      ], this.bodyMat);
      ankle.add(footMesh);

      return { thigh, knee, ankle };
    };

    const leftLegBuilt = buildLeg(-1);
    const rightLegBuilt = buildLeg(1);
    if (batch && role !== 'player') this.batch?.addTree(group);

    return {
      gender: isFemale ? 'female' : 'male',
      group,
      pelvis,
      spine,
      head,
      leftArm: leftArmBuilt.upperArm,
      lElbow: leftArmBuilt.elbow,
      rightArm: rightArmBuilt.upperArm,
      rElbow: rightArmBuilt.elbow,
      rHandSocket,
      leftLeg: leftLegBuilt.thigh,
      lKnee: leftLegBuilt.knee,
      rightLeg: rightLegBuilt.thigh,
      rKnee: rightLegBuilt.knee,
      lAnkle: leftLegBuilt.ankle,
      rAnkle: rightLegBuilt.ankle,
      shadowMeshes: [torsoMesh, pelvisMesh],
    };
  }
}