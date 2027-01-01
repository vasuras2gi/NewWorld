import * as THREE from 'three';
import { getTerrainHeight } from '../world/Terrain';
import { createEmptyPose } from '../animation/AnimationController';
import { BloodFX } from '../entities/BloodFX';
import { Piece } from '../engine/HumanBatch';
import { drawLive } from '../engine/DrawCull';

// Real walkable surface (roads, kerbs, footpaths, bridges, plazas), not just the raw terrain under them.
// Bodies used to sink into raised pavements and drop straight through flyovers because only terrain was tested.
const groundY = (x, z, refY) => {
  const f = typeof window !== 'undefined' ? window.__SURFACE_HEIGHT__ : null;
  return f ? f(x, z, refY) : getTerrainHeight(x, z);
};

// a body also rests on roofs, crates, parapets and walls
const bodyFloor = (x, z, refY) => (typeof window !== 'undefined' && window.__BODY_FLOOR__ ? window.__BODY_FLOOR__(x, z, refY) : groundY(x, z, refY + 0.6));
// the long parts between two joints, with their thickness: only the joints used to collide, so an edge went through a thigh
const SEGMENTS = [[0, 1, 0.15], [1, 2, 0.06], [3, 4, 0.06], [4, 5, 0.05], [6, 7, 0.06], [7, 8, 0.05], [9, 10, 0.08], [10, 11, 0.065], [12, 13, 0.08], [13, 14, 0.065]];

// a lump of flesh: noisy, flattened, colour varied per vertex
function lump(r, flat, seed) {
  const g = new THREE.IcosahedronGeometry(r, 3), P = g.attributes.position, C = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) / r, y = P.getY(i) / r, z = P.getZ(i) / r;
    const n = Math.sin(x * 5.1 + seed) * Math.sin(y * 6.3 + seed * 2) * Math.sin(z * 5.7) * 0.5 + Math.sin(x * 13 + z * 11) * Math.sin(y * 12 + x * 9) * 0.22;
    const k = r * (1 + n * 0.32), c = 0.75 + n * 0.9;
    P.setXYZ(i, x * k, y * k * flat, z * k);
    C[i * 3] = Math.max(0.25, c); C[i * 3 + 1] = Math.max(0.2, c * 0.9 + n * 0.8); C[i * 3 + 2] = Math.max(0.2, c * 0.8 + n * 0.5);
  }
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.computeVertexNormals();
  return g;
}

// Skeleton Node Indices:
// 0: pelvis, 1: chest, 2: head
// 3: lShoulder, 4: lElbow, 5: lHand
// 6: rShoulder, 7: rElbow, 8: rHand
// 9: lHip, 10: lKnee, 11: lFoot
// 12: rHip, 13: rKnee, 14: rFoot
// 15..20: 6-Segment Physics Intestine Chain (torso rupture only)
// 21..24: 4-Segment Arterial Vein Ribbons (dangling from severed joints / trauma)

const BASE_NODE_OFFSETS = [
  [0, 0.84, 0, 0.14],        // 0 pelvis
  [0, 1.32, 0, 0.16],        // 1 chest
  [0, 1.66, 0, 0.15],        // 2 head
  [-0.24, 1.38, 0, 0.08],    // 3 lShoulder
  [-0.28, 1.10, 0, 0.07],    // 4 lElbow
  [-0.28, 0.84, 0, 0.06],    // 5 lHand
  [0.24, 1.38, 0, 0.08],     // 6 rShoulder
  [0.28, 1.10, 0, 0.07],     // 7 rElbow
  [0.28, 0.84, 0, 0.06],     // 8 rHand
  [-0.12, 0.78, 0, 0.09],    // 9 lHip
  [-0.13, 0.42, 0, 0.08],    // 10 lKnee
  [-0.13, 0.07, -0.04, 0.07],// 11 lFoot
  [0.12, 0.78, 0, 0.09],     // 12 rHip
  [0.13, 0.42, 0, 0.08],     // 13 rKnee
  [0.13, 0.07, -0.04, 0.07], // 14 rFoot
];

const BONE_DEFS = [
  { a: 0, b: 1, len: 0.48, joint: 'torso',     vis: 'torso',     rad: 0.165 },
  { a: 1, b: 2, len: 0.34, joint: 'head',      vis: 'neck',      rad: 0.056 },
  { a: 1, b: 3, len: 0.25, joint: 'lArmJoint', vis: null },
  { a: 3, b: 4, len: 0.28, joint: 'lArmUpper', vis: 'lUpperArm', rad: 0.064 },
  { a: 4, b: 5, len: 0.27, joint: 'lArmLower', vis: 'lForearm',  rad: 0.054 },
  { a: 1, b: 6, len: 0.25, joint: 'rArmJoint', vis: null },
  { a: 6, b: 7, len: 0.28, joint: 'rArmUpper', vis: 'rUpperArm', rad: 0.064 },
  { a: 7, b: 8, len: 0.27, joint: 'rArmLower', vis: 'rForearm',  rad: 0.054 },
  { a: 0, b: 9, len: 0.14, joint: 'lLegJoint', vis: null },
  { a: 9, b: 10, len: 0.36, joint: 'lLegUpper', vis: 'lThigh',   rad: 0.082 },
  { a: 10, b: 11, len: 0.36, joint: 'lLegLower', vis: 'lShin',   rad: 0.066 },
  { a: 0, b: 12, len: 0.14, joint: 'rLegJoint', vis: null },
  { a: 12, b: 13, len: 0.36, joint: 'rLegUpper', vis: 'rThigh',  rad: 0.082 },
  { a: 13, b: 14, len: 0.36, joint: 'rLegLower', vis: 'rShin',   rad: 0.066 },

  // Rigid 3D Ribcage & Pelvis Box Braces
  { a: 3, b: 6, len: 0.48, joint: 'shoulders', brace: true },
  { a: 9, b: 12, len: 0.24, joint: 'hips',     brace: true },
  { a: 0, b: 3, len: 0.59, joint: 'torso',     brace: true },
  { a: 0, b: 6, len: 0.59, joint: 'torso',     brace: true },
  { a: 1, b: 9, len: 0.56, joint: 'torso',     brace: true },
  { a: 1, b: 12, len: 0.56, joint: 'torso',    brace: true },
  { a: 3, b: 9, len: 0.61, joint: 'torso',     brace: true },
  { a: 6, b: 12, len: 0.61, joint: 'torso',    brace: true },

  // Anatomical Anti-Fold Minimum-Distance Limits
  { a: 0, b: 2, len: 0.68, joint: 'head',      minOnly: true },
  { a: 3, b: 5, len: 0.20, joint: 'lArmLower', minOnly: true },
  { a: 6, b: 8, len: 0.20, joint: 'rArmLower', minOnly: true },
  { a: 9, b: 11, len: 0.28, joint: 'lLegLower', minOnly: true },
  { a: 12, b: 14, len: 0.28, joint: 'rLegLower', minOnly: true },
  { a: 2, b: 3, len: 0.28, joint: 'head',      minOnly: true },
  { a: 2, b: 6, len: 0.28, joint: 'head',      minOnly: true },
];

BONE_DEFS.push(
  // limbs do not pass through the body or each other
  { a: 5, b: 0, len: 0.2, joint: 'lArmLower', minOnly: true }, { a: 8, b: 0, len: 0.2, joint: 'rArmLower', minOnly: true },
  { a: 5, b: 1, len: 0.2, joint: 'lArmLower', minOnly: true }, { a: 8, b: 1, len: 0.2, joint: 'rArmLower', minOnly: true },
  { a: 4, b: 1, len: 0.23, joint: 'lArmUpper', minOnly: true }, { a: 7, b: 1, len: 0.23, joint: 'rArmUpper', minOnly: true },
  { a: 4, b: 0, len: 0.2, joint: 'lArmUpper', minOnly: true }, { a: 7, b: 0, len: 0.2, joint: 'rArmUpper', minOnly: true },
  { a: 5, b: 2, len: 0.15, joint: 'lArmLower', minOnly: true }, { a: 8, b: 2, len: 0.15, joint: 'rArmLower', minOnly: true },
  { a: 10, b: 13, len: 0.14, joint: 'lLegUpper', minOnly: true }, { a: 11, b: 14, len: 0.12, joint: 'lLegLower', minOnly: true },
  { a: 10, b: 1, len: 0.34, joint: 'lLegUpper', minOnly: true }, { a: 13, b: 1, len: 0.34, joint: 'rLegUpper', minOnly: true },
);
// hinges: [root, middle, end, +1 knee bends forward / -1 elbow bends back, joint]
const HINGES = [[9, 10, 11, 1, 'lLegLower'], [12, 13, 14, 1, 'rLegLower'], [3, 4, 5, -1, 'lArmLower'], [6, 7, 8, -1, 'rArmLower']];
const GRAV = 14.5, MU = 0.72;
// how much of a push each part takes when someone is knocked over (feet stay behind, the chest goes first)
const TOPPLE = [0.62, 1.12, 1.2, 1.1, 0.95, 0.85, 1.1, 0.95, 0.85, 0.55, 0.32, 0.1, 0.55, 0.32, 0.1];

const FIXED_DT = 1 / 90;

// spilled bowel: one smooth, bulging tube through the physics chain
const GUT_R = 44, GUT_S = 8;
function gutTube() {
  const g = new THREE.BufferGeometry(), n = GUT_R * GUT_S, idx = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const C = new Float32Array(n * 3);
  for (let i = 0; i < GUT_R; i++) for (let j = 0; j < GUT_S; j++) { // vessels and blood, uneven along the length
    const q = 0.72 + 0.28 * Math.sin(i * 1.9 + j * 0.8) * Math.sin(i * 0.63 + j * 1.7), b = Math.sin(i * 0.9 + j * 2.1) * Math.sin(i * 0.37 + 1) > 0.42 ? 0.35 : 1, o = (i * GUT_S + j) * 3;
    C[o] = q * (b < 1 ? 0.6 : 1); C[o + 1] = q * b; C[o + 2] = q * b;
    if (i < GUT_R - 1) { const a = i * GUT_S + j, c = i * GUT_S + ((j + 1) % GUT_S); idx.push(a, a + GUT_S, c, c, a + GUT_S, c + GUT_S); }
  }
  g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.setIndex(idx);
  return g;
}
const _gp = [0, 0, 0], _gt = [0, 0, 0], _gu = [0, 0, 0], _gw = [0, 0, 0];

export class RagdollSystem {
  constructor(scene, maxCount = 14) {
    this.scene = scene;
    this.maxCount = maxCount;
    this.nextIdx = 0;
    this.ragdolls = [];
    this.accum = 0;

    this.upVec = new THREE.Vector3(0, 1, 0);
    this.downVec = new THREE.Vector3(0, -1, 0);
    this.tempDir = new THREE.Vector3();
    this.tempMid = new THREE.Vector3();
    this.tempW = new THREE.Vector3();
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();

    // Scratch math objects for zero-GC live rig pose extraction
    this._L = Array.from({ length: 15 }, () => new THREE.Vector3());
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._v4 = new THREE.Vector3();
    this._v5 = new THREE.Vector3();
    this._v6 = new THREE.Vector3();
    this._qTw = new THREE.Quaternion();
    this._m4 = new THREE.Matrix4();
    this._qPelvis = new THREE.Quaternion();
    this._qPelvisInv = new THREE.Quaternion();
    this._qChest = new THREE.Quaternion();
    this._qChestInv = new THREE.Quaternion();
    this._qTmp = new THREE.Quaternion();
    this._eTmp = new THREE.Euler(0, 0, 0, 'XYZ');

    this._driveBuf = createEmptyPose();
    this.initSharedAssets();
    this.initBloodPoolsAndSprays();

    for (let i = 0; i < maxCount; i++) {
      this.ragdolls.push(this.createRagdollInstance());
    }
  }

  initSharedAssets() {
    this.geos = {
      head: new THREE.LatheGeometry([
        new THREE.Vector2(0.01, -0.15),
        new THREE.Vector2(0.11, -0.11),
        new THREE.Vector2(0.15, -0.02),
        new THREE.Vector2(0.155, 0.07),
        new THREE.Vector2(0.11, 0.15),
        new THREE.Vector2(0.01, 0.175),
      ], 12),
      limb: new THREE.LatheGeometry([
        new THREE.Vector2(0.72, -0.50),
        new THREE.Vector2(0.88, -0.30),
        new THREE.Vector2(1.06, 0.08),
        new THREE.Vector2(0.95, 0.38),
        new THREE.Vector2(0.76, 0.50),
      ], 10),
      pelvis: new THREE.SphereGeometry(0.185, 10, 8),
      chestBox: new THREE.CylinderGeometry(0.22, 0.16, 0.46, 10),
      hairCap: new THREE.SphereGeometry(0.168, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairBack: new THREE.BoxGeometry(0.28, 0.20, 0.14),
      policeCrown: new THREE.CylinderGeometry(0.175, 0.16, 0.11, 10),
      policeVisor: new THREE.BoxGeometry(0.24, 0.025, 0.14),
      policeBadge: new THREE.BoxGeometry(0.05, 0.05, 0.02),
      glasses: new THREE.BoxGeometry(0.26, 0.055, 0.05),
      // limb: new THREE.CylinderGeometry(1, 0.86, 1, 7),
      // pelvis: new THREE.BoxGeometry(0.32, 0.18, 0.22),
      // chestBox: new THREE.BoxGeometry(0.42, 0.42, 0.24),
      hand: new THREE.SphereGeometry(0.055, 6, 6),
      shoe: new THREE.BoxGeometry(0.13, 0.09, 0.22),
      stumpMeat: lump(0.056, 0.55, 3),
      boneShaft: new THREE.CylinderGeometry(0.013, 0.015, 0.05, 8),
      boneShard: new THREE.ConeGeometry(0.012, 0.075, 6),
      intestine: new THREE.CylinderGeometry(0.036, 0.032, 1, 6),
      vein: new THREE.CylinderGeometry(0.014, 0.011, 1, 5),
      organLump: new THREE.DodecahedronGeometry(0.062, 0),
      ribArc: new THREE.TorusGeometry(0.11, 0.016, 5, 8, Math.PI),
    };

    this.mats = {
      shoe: new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 0.72 }),
      capNavy: new THREE.MeshStandardMaterial({ color: 0x0f1b38, roughness: 0.65 }),
      visorDark: new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.25, metalness: 0.4 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.8 }),
      glasses: new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.15, metalness: 0.7 }),
      meat: new THREE.MeshStandardMaterial({ color: 0x4d0b0a, roughness: 0.32, vertexColors: true }),
      bone: new THREE.MeshStandardMaterial({ color: 0xcdbb9c, roughness: 0.5 }),
      intestine: new THREE.MeshStandardMaterial({ color: 0xb0604e, roughness: 0.46, envMapIntensity: 0.35, vertexColors: true, side: THREE.DoubleSide }),
      vein: new THREE.MeshStandardMaterial({ color: 0x990a14, roughness: 0.22, metalness: 0.18 }),
      organ: new THREE.MeshStandardMaterial({ color: 0x6b0f1a, roughness: 0.28 }),
    };
  }

  // a wet pool: irregular edge from layered noise, thick and nearly black in the middle, a few drops around it
  createSplatterTexture() {
    const N = 256, c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d'), img = ctx.createImageData(N, N), D = img.data;
    const h = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const noise = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
      return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
    };
    const st = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const drops = [];
    for (let i = 0; i < 26; i++) { const a = h(i, 3) * 6.283, d = 0.60 + h(i, 5) * 0.34; drops.push([Math.cos(a) * d, Math.sin(a) * d, 0.010 + h(i, 9) * h(i, 11) * 0.045]); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const p = (x / N) * 2 - 1, q = (y / N) * 2 - 1;
      const n = noise(p * 2.6 + 9, q * 2.6 + 4) * 0.55 + noise(p * 6 + 2, q * 6 + 7) * 0.28 + noise(p * 15, q * 15) * 0.17;
      const d = Math.hypot(p, q) + (n - 0.5) * 0.75;
      let a = st(0.62, 0.575, d), t = st(0.62, 0.22, d); // coverage, thickness
      for (const [u, v, r] of drops) { const e = Math.hypot(p - u, q - v) + (n - 0.5) * r * 0.8; const k = st(r, r * 0.75, e); if (k > a) { a = k; t = 0.35; } }
      const o = (y * N + x) * 4, m = 0.85 + n * 0.3;
      D[o] = (104 - 62 * t) * m; D[o + 1] = (7 - 5 * t) * m; D[o + 2] = (6 - 4 * t) * m; D[o + 3] = a * 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  initBloodPoolsAndSprays() {
    this.maxPools = 48;
    this.poolIdx = 0;
    this.splatterTex = this.createSplatterTexture();
    const poolGeo = new THREE.PlaneGeometry(1.55, 1.55);
    poolGeo.rotateX(-Math.PI / 2);
    this.poolMesh = new THREE.InstancedMesh(
      poolGeo,
      new THREE.MeshStandardMaterial({
        map: this.splatterTex,
        roughness: 0.14,
        metalness: 0,
        transparent: true,
        alphaTest: 0.04,
        opacity: 0.96,
        depthWrite: false,
        polygonOffset: true, // over the road, which pulls itself forward too
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      }),
      this.maxPools
    );
    this.poolMesh.frustumCulled = false;
    this.poolMesh.renderOrder = 2;
    this.pools = Array.from({ length: this.maxPools }, () => ({
      active: false, x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; }, scale: 0.2, targetScale: 1.4, life: 0, q: new THREE.Quaternion(),
    }));
    for (let i = 0; i < this.maxPools; i++) this.hideInst(this.poolMesh, i);
    this.poolMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.poolMesh);

    this.maxDrops = 220;
    this.dropIdx = 0;
    const dropGeo = new THREE.IcosahedronGeometry(0.013, 1); // a drop, stretched along its flight
    dropGeo.scale(1, 1, 3.4);
    this.dropMesh = new THREE.InstancedMesh(
      dropGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      this.maxDrops
    );
    this.dropMesh.frustumCulled = false;
    this.drops = Array.from({ length: this.maxDrops }, () => ({
      active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      life: 0, maxLife: 0.6, scale: 1, isChunk: false,
    }));
    for (let i = 0; i < this.maxDrops; i++) this.hideInst(this.dropMesh, i);
    this.dropMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.dropMesh);
  }

  hideInst(mesh, idx) {
    this.dummy.position.set(0, -60, 0);
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(idx, this.dummy.matrix);
  }

  spawnBloodPool(x, z, size = 1.1, refY = null) {
    const idx = this.poolIdx;
    this.poolIdx = (this.poolIdx + 1) % this.maxPools;
    const p = this.pools[idx];
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.4;
    p.z = z + (Math.random() - 0.5) * 0.4;
    p.scale = 0.22;
    p.targetScale = size + Math.random() * 0.7;
    const floor = refY === null ? getTerrainHeight(p.x, p.z) : bodyFloor(p.x, p.z, refY);
    BloodFX.layFlat(p.x, floor, p.z, p.targetScale * 0.6, Math.random() * Math.PI * 2, p, p.q);
    p.y += 0.025;
    p.life = 22;
  }

  emitGoreSpray(x, y, z, vx, vy, vz, count = 6, withChunks = false, kind = 'blood') {
    for (let i = 0; i < count; i++) {
      const idx = this.dropIdx;
      this.dropIdx = (this.dropIdx + 1) % this.maxDrops;
      const d = this.drops[idx];
      const isBrain = kind === 'brain' && i % 2 === 0;
      const isBone = (withChunks || kind === 'brain') && i % 4 === 0;
      const isChunk = withChunks && i % 3 === 0;

      d.active = true;
      d.pos.set(x, y, z);
      d.vel.set(
        vx + (Math.random() - 0.5) * 4.8,
        vy + 1.4 + Math.random() * 4.2,
        vz + (Math.random() - 0.5) * 4.8
      );
      d.maxLife = isChunk || isBrain || isBone ? 1.55 : 0.52 + Math.random() * 0.3;
      d.life = d.maxLife;
      d.scale = isBrain ? 1.35 : isBone ? 1.18 : isChunk ? 1.35 : 0.7 + Math.random() * 0.55;
      d.isChunk = isChunk || isBone || isBrain;

      const hex = isBrain ? 0x6b2020 : isBone ? 0x5a1512 : isChunk ? 0x4a0a0a : i % 2 ? 0x5e0606 : 0x780a08;
      this.color.setHex(hex);
      this.dropMesh.setColorAt(idx, this.color);
    }
    if (this.dropMesh.instanceColor) this.dropMesh.instanceColor.needsUpdate = true;
  }

  createStumpMesh() {
    const g = new THREE.Group();
    const meat = new THREE.Mesh(this.geos.stumpMeat, this.mats.meat);
    const bone = new THREE.Mesh(this.geos.boneShaft, this.mats.bone);
    bone.position.y = 0.022;
    const v1 = new THREE.Mesh(this.geos.vein, this.mats.vein);
    v1.position.set(0.026, 0.028, 0.012);
    v1.scale.set(0.45, 0.05, 0.45);
    v1.rotation.z = -0.35;
    const v2 = new THREE.Mesh(this.geos.vein, this.mats.vein);
    v2.position.set(-0.022, 0.026, -0.014);
    v2.scale.set(0.4, 0.045, 0.4);
    v2.rotation.z = 0.4;
    g.add(meat, bone, v1, v2);
    g.visible = false;
    return g;
  }

  createRibcageMesh() {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const rib = new THREE.Mesh(this.geos.ribArc, this.mats.bone);
      rib.position.y = -0.07 + i * 0.07;
      rib.rotation.x = Math.PI / 2;
      g.add(rib);
    }
    g.visible = false;
    return g;
  }

  createRagdollInstance() {
    const group = new THREE.Group();
    group.visible = false;

    const shirtMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, flatShading: true, roughness: 0.84 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, flatShading: true, roughness: 0.86 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c29b, flatShading: true, roughness: 0.78 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x1c1614, flatShading: true, roughness: 0.88 });

    const nodes = [];
    for (let i = 0; i < 15; i++) {
      nodes.push({ x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, radius: BASE_NODE_OFFSETS[i][3] });
    }
    for (let i = 0; i < 6; i++) {
      nodes.push({ x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, radius: 0.042 });
    }
    for (let i = 0; i < 4; i++) {
      nodes.push({ x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, radius: 0.02 });
    }

    const constraints = BONE_DEFS.map((b) => ({ ...b, broken: false, fractured: false }));

    const pelvisMesh = new THREE.Mesh(this.geos.pelvis, pantsMat);
    const chestMesh = new THREE.Mesh(this.geos.chestBox, shirtMat);
    chestMesh.castShadow = true;

    // Head Group with Hair, Female Long Back Hair, Police Officer Cap, and Sunglasses (NO MORE BALD RAGDOLLS!)
    const headMesh = new THREE.Group();
    const skull = new THREE.Mesh(this.geos.head, skinMat);
    skull.scale.set(0.95, 1.12, 1.0);
    headMesh.add(skull);

    const hairGroup = new THREE.Group();
    const hairTop = new THREE.Mesh(this.geos.hairCap, hairMat);
    hairTop.position.y = 0.025;
    const hairBack = new THREE.Mesh(this.geos.hairBack, hairMat);
    hairBack.position.set(0, -0.02, 0.10);
    hairGroup.add(hairTop, hairBack);
    headMesh.add(hairGroup);

    const policeCapGroup = new THREE.Group();
    const crown = new THREE.Mesh(this.geos.policeCrown, this.mats.capNavy);
    crown.position.y = 0.14;
    const visor = new THREE.Mesh(this.geos.policeVisor, this.mats.visorDark);
    visor.position.set(0, 0.10, -0.14);
    const badge = new THREE.Mesh(this.geos.policeBadge, this.mats.gold);
    badge.position.set(0, 0.15, -0.17);
    policeCapGroup.add(crown, visor, badge);
    policeCapGroup.visible = false;
    headMesh.add(policeCapGroup);

    const glassesMesh = new THREE.Mesh(this.geos.glasses, this.mats.glasses);
    glassesMesh.position.set(0, 0.02, -0.145);
    glassesMesh.visible = false;
    headMesh.add(glassesMesh);

    const lHandMesh = new THREE.Mesh(this.geos.hand, skinMat);
    const rHandMesh = new THREE.Mesh(this.geos.hand, skinMat);
    const lFootMesh = new THREE.Mesh(this.geos.shoe, this.mats.shoe);
    const rFootMesh = new THREE.Mesh(this.geos.shoe, this.mats.shoe);
    group.add(pelvisMesh, chestMesh, headMesh, lHandMesh, rHandMesh, lFootMesh, rFootMesh);

    const limbMeshes = {};
    BONE_DEFS.forEach((b) => {
      if (!b.vis || b.vis === 'torso') return;
      const isPants = b.vis.includes('Thigh') || b.vis.includes('Shin');
      const isSkin = b.vis === 'neck' || b.vis.includes('Forearm');
      const mat = isPants ? pantsMat : isSkin ? skinMat : shirtMat;
      const mesh = new THREE.Mesh(this.geos.limb, mat);
      group.add(mesh);
      limbMeshes[b.vis] = mesh;
    });

    const stumps = [];
    for (let i = 0; i < 6; i++) {
      const s = this.createStumpMesh();
      group.add(s);
      stumps.push({ mesh: s, nodeIdx: -1, dirNodeIdx: -1, active: false });
    }

    const shards = [];
    for (let i = 0; i < 3; i++) {
      const sh = new THREE.Mesh(this.geos.boneShard, this.mats.bone);
      sh.visible = false;
      group.add(sh);
      shards.push({ mesh: sh, nodeIdx: -1, active: false });
    }

    const ribcageMesh = this.createRibcageMesh();
    group.add(ribcageMesh);

    const intestineMeshes = [];
    const gut = new THREE.Mesh(gutTube(), this.mats.intestine);
    gut.visible = false;
    gut.frustumCulled = false; // its shape is written in world space
    group.add(gut);
    intestineMeshes.push(gut);
    const organLump = new THREE.Mesh(this.geos.organLump, this.mats.organ);
    organLump.visible = false;
    group.add(organLump);

    const veinMeshes = [];
    for (let i = 0; i < 4; i++) {
      const v = new THREE.Mesh(this.geos.vein, this.mats.vein);
      v.visible = false;
      group.add(v);
      veinMeshes.push(v);
    }

    this.scene.add(group);

    return {
      active: false,
      isLive: false,
      isUnconscious: false,
      breathPhase: 0,
      life: 0,
      muscleTimer: 0,
      muscleDur: 0.58,
      woundNode: 1,
      spurtTimer: 0,
      poolTimer: 0,
      gutRuptured: false,
      ribsExposed: false,
      veinAnchor: -1,
      headCrushed: false,
      group,
      shirtMat,
      pantsMat,
      skinMat,
      hairMat,
      hairGroup,
      hairBack,
      policeCapGroup,
      glassesMesh,
      pelvisMesh,
      chestMesh,
      headMesh,
      lHandMesh,
      rHandMesh,
      lFootMesh,
      rFootMesh,
      limbMeshes,
      stumps,
      shards,
      ribcageMesh,
      intestineMeshes,
      organLump,
      veinMeshes,
      nodes,
      constraints,
    };
  }

  applyAppearance(r, colors = {}) {
    r.shirtMat.color.setHex(colors.shirt ?? 0x3b82f6);
    r.pantsMat.color.setHex(colors.pants ?? 0x1e293b);
    r.skinMat.color.setHex(colors.skin ?? 0xf1c29b);
    r.hairMat.color.setHex(colors.hair ?? 0x1c1614);
    const isPol = !!colors.isPolice;
    r.policeCapGroup.visible = isPol;
    r.hairGroup.visible = !isPol;
    r.hairBack.visible = colors.gender === 'female';
    r.glassesMesh.visible = !!colors.hasGlasses;
  }

  acquireSlot() {
    for (let i = 0; i < this.ragdolls.length; i++) {
      if (!this.ragdolls[i].active) return this.ragdolls[i];
    }
    for (let i = 0; i < this.ragdolls.length; i++) {
      const idx = (this.nextIdx + i) % this.ragdolls.length;
      if (!this.ragdolls[idx].isLive) {
        this.nextIdx = (idx + 1) % this.ragdolls.length;
        return this.ragdolls[idx];
      }
    }
    const r = this.ragdolls[this.nextIdx];
    this.nextIdx = (this.nextIdx + 1) % this.ragdolls.length;
    return r;
  }

  // Returns exact ground position, facing yaw for Get-Up, face-down flag, and settle speed!
  getRagdollPoseInfo(r) {
    if (!r || !r.active) return null;
    const pelv = r.nodes[0];
    const chest = r.nodes[1];
    const lSh = r.nodes[3];
    const rSh = r.nodes[6];
    const lHip = r.nodes[9];
    const rHip = r.nodes[12];

    const upW = this._v1.set(chest.x - pelv.x, chest.y - pelv.y, chest.z - pelv.z);
    if (upW.lengthSq() > 1e-5) upW.normalize(); else upW.set(0, 1, 0);

    const rightW = this._v2.set(
      (rSh.x - lSh.x) + (rHip.x - lHip.x),
      (rSh.y - lSh.y) + (rHip.y - lHip.y),
      (rSh.z - lSh.z) + (rHip.z - lHip.z)
    );
    if (rightW.lengthSq() > 1e-5) rightW.normalize(); else rightW.set(1, 0, 0);

    // right x up = +Z (character's BACK direction). If back points UP (+Y), character is Face-Down (on stomach)!
    const backW = this._v3.crossVectors(rightW, upW);
    const isFaceDown = backW.y > 0.12;

    const dx = chest.x - pelv.x;
    const dz = chest.z - pelv.z;
    const horizLen = Math.hypot(dx, dz);
    // Align rootYaw cleanly so getup_back (+Z head) or getup_front (-Z head) matches resting orientation!
    const yaw = horizLen > 0.06
      ? (isFaceDown ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz))
      : 0;

    const speed =
      Math.hypot(pelv.vx, pelv.vy, pelv.vz) +
      Math.hypot(chest.vx, chest.vy, chest.vz) * 0.5;

    return { x: pelv.x, y: pelv.y, z: pelv.z, yaw, isFaceDown, speed };
  }

  // Extracts exact AnimationController bone pose from the 15 PBD world nodes!
  // Allows the character's REAL rig (hair, police cap, glasses, uniform) to be 100% physics-driven!
  extractRigPose(r, rootX, rootY, rootZ, rootYaw, outPose) {
    if (!r || !r.active) return outPose;
    const L = this._L;
    const cos = Math.cos(rootYaw);
    const sin = Math.sin(rootYaw);

    for (let i = 0; i < 15; i++) {
      const n = r.nodes[i];
      const dx = n.x - rootX;
      const dy = n.y - rootY;
      const dz = n.z - rootZ;
      L[i].set(dx * cos - dz * sin, dy, dx * sin + dz * cos);
    }

    // Gentle chest breathing rise when unconscious on ground
    const breath = r.isUnconscious ? Math.sin(r.breathPhase) * 0.015 : 0;
    outPose.pelvisX = L[0].x;
    outPose.pelvisY = Math.max(0.14, L[0].y + breath);
    outPose.pelvisZ = L[0].z;

    // 1. Pelvis 3D Basis (Right = rHip-lHip, Up = chest-pelvis, Back = Right x Up)
    const upP = this._v1.subVectors(L[1], L[0]);
    if (upP.lengthSq() > 1e-5) upP.normalize(); else upP.set(0, 1, 0);

    const rightP = this._v2.subVectors(L[12], L[9]);
    if (rightP.lengthSq() > 1e-5) rightP.normalize(); else rightP.set(1, 0, 0);

    const backP = this._v3.crossVectors(rightP, upP);
    if (backP.lengthSq() > 1e-5) backP.normalize(); else backP.set(0, 0, 1);
    rightP.crossVectors(upP, backP).normalize();

    this._m4.makeBasis(rightP, upP, backP);
    this._qPelvis.setFromRotationMatrix(this._m4);
    this._qPelvisInv.copy(this._qPelvis).invert();
    this._eTmp.setFromQuaternion(this._qPelvis, 'XYZ');
    outPose.pelvis[0] = this._eTmp.x;
    outPose.pelvis[1] = this._eTmp.y;
    outPose.pelvis[2] = this._eTmp.z;

    // 2. Chest / Spine Relative Rotation
    const rightC = this._v2.subVectors(L[6], L[3]);
    if (rightC.lengthSq() > 1e-5) rightC.normalize(); else rightC.copy(rightP);

    const backC = this._v3.crossVectors(rightC, upP);
    if (backC.lengthSq() > 1e-5) backC.normalize(); else backC.copy(backP);
    rightC.crossVectors(upP, backC).normalize();

    this._m4.makeBasis(rightC, upP, backC);
    this._qChest.setFromRotationMatrix(this._m4);
    this._qChestInv.copy(this._qChest).invert();

    this._qTmp.copy(this._qPelvisInv).multiply(this._qChest);
    this._eTmp.setFromQuaternion(this._qTmp, 'XYZ');
    outPose.spine[0] = THREE.MathUtils.clamp(this._eTmp.x, -0.85, 0.85);
    outPose.spine[1] = THREE.MathUtils.clamp(this._eTmp.y, -0.85, 0.85);
    outPose.spine[2] = THREE.MathUtils.clamp(this._eTmp.z, -0.65, 0.65);

    // 3. Head Orientation (lolls gently to side when unconscious!)
    const hDir = this._v4.subVectors(L[2], L[1]);
    if (hDir.lengthSq() > 1e-5) {
      hDir.normalize().applyQuaternion(this._qChestInv);
      this._qTmp.setFromUnitVectors(this.upVec, hDir);
      this._eTmp.setFromQuaternion(this._qTmp, 'XYZ');
      outPose.head[0] = THREE.MathUtils.clamp(this._eTmp.x, -0.85, 0.85);
      outPose.head[1] = THREE.MathUtils.clamp(this._eTmp.y + (r.isUnconscious ? 0.42 : 0), -0.95, 0.95);
      outPose.head[2] = THREE.MathUtils.clamp(this._eTmp.z + (r.isUnconscious ? 0.25 : 0), -0.65, 0.65);
    }

    // 4. Solve Arms & Legs with Exact Anatomical Hinge Angles
    const solveLimb = (parentInv, aIdx, bIdx, cIdx, upperKey, lowerKey, isArm) => {
      const uDir = this._v4.subVectors(L[bIdx], L[aIdx]);
      const lDir = this._v5.subVectors(L[cIdx], L[bIdx]);
      if (uDir.lengthSq() < 1e-5) return;
      uDir.normalize();

      const uLocal = this._v1.copy(uDir).applyQuaternion(parentInv);
      this._qTmp.setFromUnitVectors(this.downVec, uLocal);
      // turn the limb about its own length so the drawn knee / elbow opens the way the bones really lie
      if (lDir.lengthSq() > 1e-5) {
        const l = this._v2.copy(lDir).normalize().applyQuaternion(parentInv);
        const d = l.dot(uLocal), sb = Math.sqrt(Math.max(0, 1 - d * d)), w = THREE.MathUtils.smoothstep(sb, 0.12, 0.4);
        if (w > 0) {
          l.addScaledVector(uLocal, -d).multiplyScalar((isArm ? -1 : 1) / Math.max(1e-4, sb)); // wanted z axis
          const z = this._v3.set(0, 0, 1).applyQuaternion(this._qTmp);
          let tw = Math.atan2(this._v6.crossVectors(z, l).dot(uLocal), z.dot(l)) * w;
          const cap = isArm ? 2.2 : 0.9;
          tw = THREE.MathUtils.clamp(tw, -cap, cap);
          this._qTmp.premultiply(this._qTw.setFromAxisAngle(uLocal, tw));
        }
      }
      this._eTmp.setFromQuaternion(this._qTmp, 'XYZ');
      outPose[upperKey][0] = this._eTmp.x;
      outPose[upperKey][1] = this._eTmp.y;
      outPose[upperKey][2] = this._eTmp.z;

      if (lDir.lengthSq() > 1e-5) {
        lDir.normalize();
        const bend = Math.acos(THREE.MathUtils.clamp(uDir.dot(lDir), -1, 1));
        outPose[lowerKey][0] = isArm
          ? THREE.MathUtils.clamp(bend, 0.08, 2.25)
          : -THREE.MathUtils.clamp(bend, 0.08, 2.25);
        outPose[lowerKey][1] = 0;
        outPose[lowerKey][2] = 0;
      }
    };

    solveLimb(this._qChestInv, 3, 4, 5, 'leftArm', 'lElbow', true);
    solveLimb(this._qChestInv, 6, 7, 8, 'rightArm', 'rElbow', true);
    solveLimb(this._qPelvisInv, 9, 10, 11, 'leftLeg', 'lKnee', false);
    solveLimb(this._qPelvisInv, 12, 13, 14, 'rightLeg', 'rKnee', false);

    return outPose;
  }

  applyImpulse(r, hitDir, knockback = 10, hitZone = 'torso') {
    if (!r || !r.active) return;
    r.sleeping = false;
    r._still = 0;
    const kb = Math.min(20, Math.max(3, knockback));
    const ix = (hitDir.x || 0) * kb;
    const iy = 2.0 + Math.min(3.5, kb * 0.16);
    const iz = (hitDir.z || 0) * kb;
    const zoneNode = hitZone === 'head' ? 2 : hitZone === 'lLeg' ? 10 : hitZone === 'rLeg' ? 13 : hitZone === 'lArm' ? 4 : hitZone === 'rArm' ? 7 : 1;
    r.woundNode = zoneNode;
    if (!r.isUnconscious) r.muscleTimer = Math.max(r.muscleTimer, 0.35);

    for (let i = 0; i < 15; i++) {
      const boost = i === zoneNode ? 1.45 : 0.72;
      // many hits at once (pellets, a burst) do not add up into a flight
      const n = r.nodes[i], push = (v, a) => (v * a <= 0 ? v + a : Math.sign(a) * Math.max(Math.abs(v), Math.min(Math.abs(v + a), Math.abs(a) * 1.25)));
      n.vx = push(n.vx, ix * boost * 0.55);
      n.vy = push(n.vy, iy * boost * 0.55);
      n.vz = push(n.vz, iz * boost * 0.55);
    }
  }

  // Transitions an invisible live-rig ragdoll into a visible Dead Gore Ragdoll IN-PLACE (with matching hair/cap!)
  convertToDead(r, hitDir, knockback = 12, hitZone = 'torso', goreOpts = {}) {
    if (!r || !r.active) return;
    r.isLive = false;
    r.isUnconscious = false;
    r.group.visible = true;
    r.life = r.drive ? 12.0 : 14.0;
    if (r.drive) { r.rigDriven = true; r.severed = r.severed || {}; r.driveRest = false; r.driveSev = ''; }
    r.spurtTimer = 2.6;
    r.poolTimer = 0.15;
    r.muscleTimer = hitZone === 'head' || goreOpts.explosive ? 0 : 0.35;

    const impulseVec = {
      x: (hitDir.x || 0) * knockback,
      y: hitZone === 'head' ? 2.4 : 3.2,
      z: (hitDir.z || 0) * knockback,
    };
    this.applyImpulse(r, hitDir, knockback, hitZone);
    r.zoneTrauma = { [hitZone]: goreOpts.zoneTrauma || 0 };
    this.applyCalibratedGore(r, hitZone, impulseVec, goreOpts);
    this.spawnBloodPool(r.nodes[0].x, r.nodes[0].z, r.gutRuptured || r.headCrushed ? 2.0 : 1.15, r.nodes[0].y);
    this.syncMeshes(r);
  }

  release(r) {
    if (!r) return;
    this._endDrive(r);
    r.isLive = false;
    r.isUnconscious = false;
    r.active = false;
    r.group.visible = false;
  }

  activateStump(r, nodeIdx, dirNodeIdx) {
    const slot = r.stumps.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.nodeIdx = nodeIdx;
    slot.dirNodeIdx = dirNodeIdx;
    slot.mesh.visible = true;
  }

  activateFractureShard(r, nodeIdx) {
    const slot = r.shards.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.nodeIdx = nodeIdx;
    slot.mesh.visible = true;
  }

  initVeinRibbon(r, anchorIdx) {
    r.veinAnchor = anchorIdx;
    const anchor = r.nodes[anchorIdx];
    for (let i = 0; i < 4; i++) {
      const n = r.nodes[21 + i];
      n.x = anchor.x + (Math.random() - 0.5) * 0.06;
      n.y = anchor.y + 0.05;
      n.z = anchor.z + (Math.random() - 0.5) * 0.06;
      n.vx = anchor.vx * 0.7 + (Math.random() - 0.5) * 2.5;
      n.vy = anchor.vy * 0.7 + 1.0 + Math.random() * 1.5;
      n.vz = anchor.vz * 0.7 + (Math.random() - 0.5) * 2.5;
      r.veinMeshes[i].visible = true;
    }
  }

  severCleanJoint(r, zone, impulseVec, crushHead = false) {
    (r.severed || (r.severed = {}))[zone] = true;
    const breakJointAndBraces = (jointName, detachedNode = -1) => {
      for (let i = 0; i < r.constraints.length; i++) {
        const c = r.constraints[i];
        if (c.joint === jointName) c.broken = true;
        if (detachedNode !== -1 && c.brace && (c.a === detachedNode || c.b === detachedNode)) {
          c.broken = true;
        }
      }
    };

    if (zone === 'head') {
      breakJointAndBraces('head');
      this.activateStump(r, 1, 2);
      this.initVeinRibbon(r, 1);
      if (crushHead) {
        r.headCrushed = true;
        r.headMesh.visible = false;
        this.emitGoreSpray(r.nodes[2].x, r.nodes[2].y, r.nodes[2].z, 0, 4.8, 0, 26, true, 'brain');
      } else {
        this.activateStump(r, 2, 1);
        r.nodes[2].vx += (Math.random() - 0.5) * 5;
        r.nodes[2].vy += 4.2;
        r.nodes[2].vz += (Math.random() - 0.5) * 5;
        this.emitGoreSpray(r.nodes[2].x, r.nodes[2].y, r.nodes[2].z, impulseVec.x * 0.35, 3.6, impulseVec.z * 0.35, 16, true, 'blood');
      }
    } else if (zone === 'torso') {
      breakJointAndBraces('torso');
      r.gutRuptured = true;
      r.ribsExposed = true;
      this.activateStump(r, 0, 1);
      this.activateStump(r, 1, 0);
      this.initVeinRibbon(r, 1);
      r.nodes[1].vy += 3.2;
      this.emitGoreSpray(r.nodes[0].x, r.nodes[0].y + 0.2, r.nodes[0].z, impulseVec.x * 0.3, 3.4, impulseVec.z * 0.3, 22, true, 'blood');
    } else if (zone === 'lArm') {
      breakJointAndBraces('lArmJoint', 3);
      this.activateStump(r, 1, 3);
      this.activateStump(r, 3, 1);
      this.initVeinRibbon(r, 1);
      r.nodes[3].vx -= 3.2; r.nodes[4].vx -= 3.5; r.nodes[5].vx -= 3.8;
      r.nodes[3].vy += 2.6; r.nodes[4].vy += 2.4;
      this.emitGoreSpray(r.nodes[3].x, r.nodes[3].y, r.nodes[3].z, -2.5, 2.8, 0, 14, true, 'blood');
    } else if (zone === 'rArm') {
      breakJointAndBraces('rArmJoint', 6);
      this.activateStump(r, 1, 6);
      this.activateStump(r, 6, 1);
      this.initVeinRibbon(r, 1);
      r.nodes[6].vx += 3.2; r.nodes[7].vx += 3.5; r.nodes[8].vx += 3.8;
      r.nodes[6].vy += 2.6; r.nodes[7].vy += 2.4;
      this.emitGoreSpray(r.nodes[6].x, r.nodes[6].y, r.nodes[6].z, 2.5, 2.8, 0, 14, true, 'blood');
    } else if (zone === 'lLeg') {
      breakJointAndBraces('lLegJoint', 9);
      this.activateStump(r, 0, 9);
      this.activateStump(r, 9, 0);
      this.initVeinRibbon(r, 0);
      r.nodes[9].vx -= 2.8; r.nodes[10].vx -= 3.0; r.nodes[11].vx -= 3.2;
      r.nodes[9].vy += 2.4;
      this.emitGoreSpray(r.nodes[9].x, r.nodes[9].y, r.nodes[9].z, -2.2, 2.5, 0, 14, true, 'blood');
    } else if (zone === 'rLeg') {
      breakJointAndBraces('rLegJoint', 12);
      this.activateStump(r, 0, 12);
      this.activateStump(r, 12, 0);
      this.initVeinRibbon(r, 0);
      r.nodes[12].vx += 2.8; r.nodes[13].vx += 3.0; r.nodes[14].vx += 3.2;
      r.nodes[12].vy += 2.4;
      this.emitGoreSpray(r.nodes[12].x, r.nodes[12].y, r.nodes[12].z, 2.2, 2.5, 0, 14, true, 'blood');
    }
  }

  _human(r) { const g = r.drive ? r.drive.rig : r.owner?.rig; return r.rigDriven && (!g || !!g.human); } // (a fresh body has no owner yet)

  applyCalibratedGore(r, hitZone, impulseVec, goreOpts = {}) {
    const speed = Math.hypot(impulseVec.x || 0, impulseVec.y || 0, impulseVec.z || 0);
    const source = goreOpts.sourceType || (hitZone === 'car' ? 'car' : 'pistol');
    const zoneTrauma = goreOpts.zoneTrauma || 0;

    if (source === 'finisher') {
      if (goreOpts.crushHead) {
        this.severCleanJoint(r, 'head', impulseVec, true);
      } else if (goreOpts.severZone) {
        this.severCleanJoint(r, goreOpts.severZone, impulseVec, false);
      } else if (goreOpts.gutRip) {
        this.severCleanJoint(r, 'torso', impulseVec, false);
      } else if (goreOpts.fractureJoint) {
        const jNode = goreOpts.fractureJoint === 'rArm' ? 7 : goreOpts.fractureJoint === 'lArm' ? 4 : goreOpts.fractureJoint === 'torso' ? 1 : 10;
        this.activateFractureShard(r, jNode);
        if (goreOpts.fractureJoint === 'torso') r.ribsExposed = true;
        this.emitGoreSpray(r.nodes[jNode].x, r.nodes[jNode].y, r.nodes[jNode].z, 0, 2.4, 0, 12, true, 'blood');
      } else if (goreOpts.brainCrush) {
        r.headCrushed = true;
        r.headMesh.visible = false;
        this.activateStump(r, 1, 2);
        this.emitGoreSpray(r.nodes[2].x, r.nodes[2].y, r.nodes[2].z, 0, 3.8, 0, 22, true, 'brain');
      }
      this.initIntestinesIfRuptured(r);
      return;
    }

    if (source === 'melee') {
      if (speed >= 15 || zoneTrauma >= 95) {
        const jNode = hitZone === 'lLeg' ? 10 : hitZone === 'rLeg' ? 13 : hitZone === 'lArm' ? 4 : hitZone === 'rArm' ? 7 : 1;
        this.activateFractureShard(r, jNode);
        this.emitGoreSpray(r.nodes[jNode].x, r.nodes[jNode].y, r.nodes[jNode].z, impulseVec.x * 0.2, 1.8, impulseVec.z * 0.2, 8, false, 'blood');
      }
      return;
    }

    if (source === 'pistol') {
      if (hitZone === 'head' && zoneTrauma >= 110) {
        this.emitGoreSpray(r.nodes[2].x, r.nodes[2].y, r.nodes[2].z, impulseVec.x * 0.3, 2.5, impulseVec.z * 0.3, 14, true, 'brain');
        this.initVeinRibbon(r, 2);
      } else if (zoneTrauma >= 90) {
        const jNode = hitZone === 'lLeg' ? 10 : hitZone === 'rLeg' ? 13 : hitZone === 'lArm' ? 4 : hitZone === 'rArm' ? 7 : 1;
        this.activateFractureShard(r, jNode);
        this.initVeinRibbon(r, jNode);
      }
      return;
    }

    // a real body goes in steps: a hole, then the flesh tears open to the bone, and only a lot more takes the part off
    const human = this._human(r), limbHit = hitZone === 'lArm' || hitZone === 'rArm' || hitZone === 'lLeg' || hitZone === 'rLeg';
    if (human && limbHit && (source === 'rifle' || source === 'shotgun') && zoneTrauma < (source === 'rifle' ? 240 : 300)) {
      if (zoneTrauma >= 75) (r.limbOpen || (r.limbOpen = {}))[hitZone] = true;
      return;
    }

    if (source === 'rifle') {
      if (hitZone === 'head' && zoneTrauma >= 75 && zoneTrauma < 650 && human) {
        r.skullOpen = true; // the skull breaks open where he was hit; only a lot more takes the head off
        this.emitGoreSpray(r.nodes[2].x, r.nodes[2].y, r.nodes[2].z, impulseVec.x * 0.4, 2.6, impulseVec.z * 0.4, 14, true, 'brain');
      } else if (hitZone === 'head' && zoneTrauma >= 75) {
        r.headCrushed = true;
        r.headMesh.visible = false;
        this.activateStump(r, 1, 2);
        this.initVeinRibbon(r, 1);
        this.emitGoreSpray(r.nodes[2].x, r.nodes[2].y, r.nodes[2].z, impulseVec.x * 0.4, 3.2, impulseVec.z * 0.4, 20, true, 'brain');
      } else if (hitZone === 'torso' && zoneTrauma >= 100) {
        r.ribsExposed = true;
        if (zoneTrauma >= 190 || !human) r.gutRuptured = true;
        this.initVeinRibbon(r, 0);
      } else if ((hitZone === 'lArm' || hitZone === 'rArm' || hitZone === 'lLeg' || hitZone === 'rLeg') && zoneTrauma >= 80) {
        this.severCleanJoint(r, hitZone, impulseVec, false);
      } else if (zoneTrauma >= 60) {
        const jNode = hitZone === 'lLeg' ? 10 : hitZone === 'rLeg' ? 13 : hitZone === 'lArm' ? 4 : hitZone === 'rArm' ? 7 : 1;
        this.activateFractureShard(r, jNode);
      }
      this.initIntestinesIfRuptured(r);
      return;
    }

    if (source === 'shotgun') {
      if (hitZone === 'head' && zoneTrauma < 900 && human) {
        r.skullOpen = true;
        this.emitGoreSpray(r.nodes[2].x, r.nodes[2].y, r.nodes[2].z, impulseVec.x * 0.4, 3.0, impulseVec.z * 0.4, 8, true, 'brain');
      } else if (hitZone === 'head') {
        this.severCleanJoint(r, 'head', impulseVec, true);
      } else if (hitZone === 'lArm' || hitZone === 'rArm' || hitZone === 'lLeg' || hitZone === 'rLeg') {
        this.severCleanJoint(r, hitZone, impulseVec, false);
      } else if (hitZone === 'torso') {
        if (human && zoneTrauma < 90) return; // a few pellets only make holes
        r.ribsExposed = true;
        if (!human || zoneTrauma >= 190) r.gutRuptured = true;
        this.initVeinRibbon(r, 0);
        this.emitGoreSpray(r.nodes[0].x, r.nodes[0].y + 0.15, r.nodes[0].z, impulseVec.x * 0.35, 2.8, impulseVec.z * 0.35, 18, true, 'blood');
      }
      this.initIntestinesIfRuptured(r);
      return;
    }

    if (source === 'explosion' || goreOpts.explosive) {
      this.severCleanJoint(r, 'torso', impulseVec, false);
      if (Math.random() < 0.45) this.severCleanJoint(r, Math.random() > 0.5 ? 'lLeg' : 'rLeg', impulseVec, false);
      if (Math.random() < 0.38) this.severCleanJoint(r, Math.random() > 0.5 ? 'lArm' : 'rArm', impulseVec, false);
      this.initIntestinesIfRuptured(r);
      return;
    }

    if (source === 'car') {
      if (speed >= 26) {
        this.severCleanJoint(r, Math.random() > 0.5 ? 'lLeg' : 'rLeg', impulseVec, false);
        r.gutRuptured = true;
        this.initIntestinesIfRuptured(r);
      } else if (speed >= 15) {
        this.activateFractureShard(r, Math.random() > 0.5 ? 10 : 13);
      }
    }
  }

  initIntestinesIfRuptured(r) {
    if (!r.gutRuptured || r.gutOut) return;
    r.gutOut = true;
    const pelv = r.nodes[0];
    r.organLump.visible = true;
    for (let i = 0; i < 6; i++) {
      const n = r.nodes[15 + i];
      const at = i === 0 ? this.gutRoot(r, this._gr || (this._gr = [0, 0, 0])) : this._gr;
      n.x = at[0] + (Math.random() - 0.5) * 0.08;
      n.y = at[1] + i * 0.02;
      n.z = at[2] + (Math.random() - 0.5) * 0.08;
      n.vx = pelv.vx * 0.75 + (Math.random() - 0.5) * 3.8;
      n.vy = pelv.vy * 0.75 + 1.2 + Math.random() * 2.5;
      n.vz = pelv.vz * 0.75 + (Math.random() - 0.5) * 3.8;
      r.intestineMeshes[0].visible = true;
    }
  }

  spawn(pos, heading, impulseVec = { x: 0, y: 3, z: 0 }, colors = {}, hitZone = 'torso', sourceRig = null, goreOpts = {}) {
    const r = this.acquireSlot();
    if (r.drive) this._endDrive(r);
    const isLive = !!goreOpts.isLiveKnockdown;
    const isUnconscious = !!goreOpts.isUnconscious;

    r.active = true;
    r.impactDust = false;
    // rigDriven: the dead body is the NPC's OWN character model posed from these physics nodes (same face, hair,
    // clothes); only gore pieces and severed limbs are drawn from this ragdoll's generic meshes
    r.rigDriven = !!goreOpts.rigDriven;
    // drive = { rig, anim, mesh, alive?, onEnd? }: the dead body is the entity's OWN character model (face, hair, outfit)
    r.drive = goreOpts.drive || null;
    r.zoneTrauma = { [hitZone]: isLive ? 0 : goreOpts.zoneTrauma || 0 }; // what he took alive counts on
    r.limbOpen = {};
    r.hitAt = null;
    if (r.drive) { r.rigDriven = true; r.driveYaw = heading; r.driveRest = false; r.driveSev = ''; r.driveY = undefined; }
    r.owner = null;
    r.severed = {};
    r.soaked = {};
    r.skullOpen = false;
    r.gutRest = r.gutOut = false;
    r.group.position.y = 0;
    r.sleeping = false;
    r._still = 0;
    r.isLive = isLive;
    r.isUnconscious = isUnconscious;
    r.breathPhase = Math.random() * Math.PI * 2;
    r.life = r.drive && !isLive ? (isUnconscious ? 14.0 : 12.0) : 14.0;

    // Unconscious KO bodies go completely limp (muscleTimer = 0); conscious knockdowns brace & guard!
    const instantLimp = isUnconscious || (!isLive && (hitZone === 'head' || goreOpts.explosive || goreOpts.crushHead || goreOpts.gutRip));
    r.muscleDur = isLive ? 1.05 : 0.58;
    r.muscleTimer = instantLimp ? 0.0 : r.muscleDur;
    r.woundNode = hitZone === 'head' ? 2 : hitZone === 'lLeg' ? 10 : hitZone === 'rLeg' ? 13 : 1;
    r.spurtTimer = isLive ? 0 : 2.6;
    r.poolTimer = isLive || goreOpts.dry ? 0 : 0.18; // dry: choked, no wound to bleed from
    r.gutRuptured = false;
    r.ribsExposed = false;
    r.veinAnchor = -1;
    r.headCrushed = false;

    // Live knockdown drives the character's REAL rig directly -> keep duplicate ragdoll mesh hidden!
    r.group.visible = !isLive;
    r.headMesh.visible = true;
    r.chestMesh.visible = true;
    r.ribcageMesh.visible = false;
    r.organLump.visible = false;

    this.applyAppearance(r, colors);

    for (let i = 0; i < r.constraints.length; i++) {
      r.constraints[i].broken = false;
      r.constraints[i].fractured = false;
    }
    for (let i = 0; i < r.stumps.length; i++) {
      r.stumps[i].active = false;
      r.stumps[i].mesh.visible = false;
    }
    for (let i = 0; i < r.shards.length; i++) {
      r.shards[i].active = false;
      r.shards[i].mesh.visible = false;
    }
    for (let i = 0; i < r.intestineMeshes.length; i++) r.intestineMeshes[i].visible = false;
    for (let i = 0; i < r.veinMeshes.length; i++) r.veinMeshes[i].visible = false;

    const baseY = pos.y ?? getTerrainHeight(pos.x, pos.z);
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);

    if (sourceRig && sourceRig.group) {
      sourceRig.group.updateMatrixWorld(true);
      const samplePart = (obj, offY, outNode) => {
        if (!obj) return;
        this.tempW.set(0, offY, 0);
        obj.localToWorld(this.tempW);
        outNode.x = this.tempW.x;
        outNode.y = Math.max(groundY(this.tempW.x, this.tempW.z, this.tempW.y + 0.6) + outNode.radius, this.tempW.y);
        outNode.z = this.tempW.z;
      };
      samplePart(sourceRig.pelvis, 0, r.nodes[0]);
      samplePart(sourceRig.spine, 0.35, r.nodes[1]);
      samplePart(sourceRig.head, 0.04, r.nodes[2]);
      samplePart(sourceRig.leftArm, 0, r.nodes[3]);
      samplePart(sourceRig.lElbow, 0, r.nodes[4]);
      samplePart(sourceRig.lElbow, -0.26, r.nodes[5]);
      samplePart(sourceRig.rightArm, 0, r.nodes[6]);
      samplePart(sourceRig.rElbow, 0, r.nodes[7]);
      samplePart(sourceRig.rElbow, -0.26, r.nodes[8]);
      samplePart(sourceRig.leftLeg, 0, r.nodes[9]);
      samplePart(sourceRig.lKnee, 0, r.nodes[10]);
      samplePart(sourceRig.lKnee, -0.35, r.nodes[11]);
      samplePart(sourceRig.rightLeg, 0, r.nodes[12]);
      samplePart(sourceRig.rKnee, 0, r.nodes[13]);
      samplePart(sourceRig.rKnee, -0.35, r.nodes[14]);
    } else {
      for (let i = 0; i < 15; i++) {
        const [lx, ly, lz] = BASE_NODE_OFFSETS[i];
        const wx = pos.x + lx * cos + lz * sin;
        const wz = pos.z - lx * sin + lz * cos;
        r.nodes[i].x = wx;
        r.nodes[i].y = Math.max(groundY(wx, wz, baseY + ly + 0.6) + r.nodes[i].radius, baseY + ly);
        r.nodes[i].z = wz;
      }
    }

    this._fitBones(r, sourceRig);
    const maxSpd = isLive ? 13.5 : 24;
    const rawSpd = Math.hypot(impulseVec.x || 0, impulseVec.y || 0, impulseVec.z || 0);
    const fly = !!goreOpts.explosive || goreOpts.sourceType === 'car' || goreOpts.sourceType === 'explosion' || rawSpd > 11.5;
    // a fist or a bullet tips a body over, it does not throw it across the street
    const scaleCap = rawSpd > maxSpd ? maxSpd / rawSpd : fly || rawSpd < 0.1 ? 1.0 : ((1.5 + rawSpd * 0.27) * (instantLimp ? 0.5 : 1)) / rawSpd; // a head shot drops him where he stands
    const ix = (impulseVec.x || 0) * scaleCap;
    const iy = (impulseVec.y || 2.0) * scaleCap;
    const iz = (impulseVec.z || 0) * scaleCap;

    const zoneNode = r.woundNode;
    // whoever was running keeps running into the fall
    const rv = sourceRig?._v, carry = rv && Math.hypot(rv.x, rv.z) < 14 ? rv : { x: 0, z: 0 };
    for (let i = 0; i < 15; i++) {
      // blast or car: the whole body flies. Fist, bullet, shove: the body topples over its own feet
      const boost = fly ? (i === zoneNode ? 1.48 : 0.72 + Math.random() * 0.24) : TOPPLE[i] * (i === zoneNode ? 1.4 : 1);
      r.nodes[i].vx = ix * boost + (Math.random() - 0.5) * 0.7 + carry.x;
      r.nodes[i].vy = iy * boost * (fly ? 1 : 0.42);
      r.nodes[i].vz = iz * boost + (Math.random() - 0.5) * 0.7 + carry.z;
    }

    if (!isLive) {
      if (!goreOpts.dry) this.applyCalibratedGore(r, hitZone, impulseVec, goreOpts);
      if (!goreOpts.dry) this.spawnBloodPool(pos.x, pos.z, r.gutRuptured || r.headCrushed ? 2.0 : 1.05, r.nodes[0].y);
      this.syncMeshes(r);
      if (r.drive) this._driveRig(r, 0.016);
    }

    return r;
  }

  // bones as long as the character's own: the body does not stretch or jump when physics takes over
  _fitBones(r, rig) {
    const J = rig && rig.lKnee && rig.lElbow && rig.leftArm && rig.head ? rig : null;
    let P = null, k = 1;
    if (J) {
      const e = J.pelvis.matrixWorld.elements; k = Math.hypot(e[0], e[1], e[2]) || 1;
      const v = (...a) => a.reduce((o, p) => [o[0] + p.x, o[1] + p.y, o[2] + p.z], [0, 0, 0]), Y = (y) => ({ x: 0, y, z: 0 }), sp = J.spine.position;
      P = [[0, 0, 0], v(sp, Y(0.35)), v(sp, J.head.position, Y(0.04)),
        v(sp, J.leftArm.position), v(sp, J.leftArm.position, J.lElbow.position), v(sp, J.leftArm.position, J.lElbow.position, Y(-0.26)),
        v(sp, J.rightArm.position), v(sp, J.rightArm.position, J.rElbow.position), v(sp, J.rightArm.position, J.rElbow.position, Y(-0.26)),
        v(J.leftLeg.position), v(J.leftLeg.position, J.lKnee.position), v(J.leftLeg.position, J.lKnee.position, Y(-0.35)),
        v(J.rightLeg.position), v(J.rightLeg.position, J.rKnee.position), v(J.rightLeg.position, J.rKnee.position, Y(-0.35))];
    }
    for (let i = 0; i < r.constraints.length; i++) {
      const q = r.constraints[i];
      if (q.len0 === undefined) q.len0 = q.len;
      if (!P) { q.len = q.len0; continue; }
      const a = P[q.a], b = P[q.b], d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      q.len = (q.minOnly ? Math.min(q.len0, d * 0.94) : d) * k;
    }
  }

  // knees only bend forward, elbows only back, thighs do not swing far behind the hips
  _joints(r) {
    const n = r.nodes, A = n[9], B = n[12], C = n[1], D = n[0];
    let rx = B.x - A.x, ry = B.y - A.y, rz = B.z - A.z, ux = C.x - D.x, uy = C.y - D.y, uz = C.z - D.z;
    const legs = [rx, ry, rz], S = n[3], T = n[6], arms = [T.x - S.x, T.y - S.y, T.z - S.z];
    for (let h = 0; h < 4; h++) {
      const [a, b, c, sg, joint] = HINGES[h];
      if (r.severed && r.severed[joint.slice(0, 4)]) continue;
      const ax = h < 2 ? legs : arms;
      // forward = up x right
      let fx = uy * ax[2] - uz * ax[1], fy = uz * ax[0] - ux * ax[2], fz = ux * ax[1] - uy * ax[0];
      const fl = Math.hypot(fx, fy, fz) || 1; fx = (fx / fl) * sg; fy = (fy / fl) * sg; fz = (fz / fl) * sg;
      const a_ = n[a], b_ = n[b], c_ = n[c];
      let lx = c_.x - a_.x, ly = c_.y - a_.y, lz = c_.z - a_.z; const ll = Math.hypot(lx, ly, lz) || 1; lx /= ll; ly /= ll; lz /= ll;
      const dt = fx * lx + fy * ly + fz * lz; fx -= dt * lx; fy -= dt * ly; fz -= dt * lz;
      const pl = Math.hypot(fx, fy, fz);
      if (pl < 0.35) continue; // limb points along the axis: no telling front from back
      fx /= pl; fy /= pl; fz /= pl;
      const off = (b_.x - a_.x) * fx + (b_.y - a_.y) * fy + (b_.z - a_.z) * fz;
      if (off < 0.012) {
        const p = (0.012 - off) * (h < 2 ? 0.5 : 0.3);
        b_.x += fx * p; b_.y += fy * p; b_.z += fz * p;
        a_.x -= fx * p * 0.5; a_.y -= fy * p * 0.5; a_.z -= fz * p * 0.5;
        c_.x -= fx * p * 0.5; c_.y -= fy * p * 0.5; c_.z -= fz * p * 0.5;
      }
      if (h < 2) {
        // thigh against the trunk
        let gx = uy * ax[2] - uz * ax[1], gy = uz * ax[0] - ux * ax[2], gz = ux * ax[1] - uy * ax[0];
        gx /= fl; gy /= fl; gz /= fl;
        const L = Math.hypot(b_.x - a_.x, b_.y - a_.y, b_.z - a_.z) || 1;
        const back = -((b_.x - a_.x) * gx + (b_.y - a_.y) * gy + (b_.z - a_.z) * gz) / L;
        if (back > 0.45) { const p = (back - 0.45) * L * 0.4; b_.x += gx * p; b_.y += gy * p; b_.z += gz * p; D.x -= gx * p * 0.5; D.y -= gy * p * 0.5; D.z -= gz * p * 0.5; }
      }
    }
  }

  stepSingleSubstep(r, dt, chunkManager) {
    const nodes = r.nodes;
    const hasVeins = r.veinAnchor !== -1;

    // 1. Euphoria Active Gesture Reflexes (Conscious falls brace & protect face; Unconscious stays completely limp!)
    if (r.muscleTimer > 0 && !r.isUnconscious) {
      r.muscleTimer = Math.max(0, r.muscleTimer - dt);
      const tone = r.muscleTimer / Math.max(0.1, r.muscleDur);
      const strength = r.isLive ? 1.55 : 1.0;

      // Head instinctively resists slamming flat into asphalt
      nodes[2].vy += 14.0 * tone * strength * dt;

      // Near-ground hand brace OR wound-clutch gesture!
      const chestFloor = nodes[1].fy !== undefined ? nodes[1].fy - nodes[1].radius : groundY(nodes[1].x, nodes[1].z, nodes[1].y + 0.6);
      const chestHeight = nodes[1].y - chestFloor;
      const w = nodes[r.woundNode];

      [5, 8].forEach((hIdx) => {
        const h = nodes[hIdx];
        if (r.isLive && chestHeight < 0.72) {
          // Ground-brace gesture: hands push downward & slightly out to cushion fall!
          h.vy -= 10.0 * tone * dt;
          h.vx += (h.x - nodes[1].x) * 8.0 * tone * dt;
          h.vz += (h.z - nodes[1].z) * 8.0 * tone * dt;
        } else {
          // Wound/face-guard reflex mid-air
          h.vx += (w.x - h.x) * 14.0 * tone * strength * dt;
          h.vy += (w.y - h.y + 0.14) * 14.0 * tone * strength * dt;
          h.vz += (w.z - h.z) * 14.0 * tone * strength * dt;
        }
      });
    }

    const stepRange = (start, end, grav) => {
      for (let i = start; i < end; i++) {
        const n = nodes[i];
        n.px = n.x; n.py = n.y; n.pz = n.z;
        n.vy -= grav * dt;
        n.x += n.vx * dt;
        n.y += n.vy * dt;
        n.z += n.vz * dt;
      }
    };
    stepRange(0, 15, GRAV);
    if (r.gutRuptured) stepRange(15, 21, 18.0);
    if (hasVeins) stepRange(21, 25, 16.0);

    // ground height looked up ONCE per node per substep (it was 8x per node per substep, ~1000 surface queries
    // per body per frame); nodes only move millimetres inside the constraint loop so this is exact enough
    const nEnd = hasVeins ? 25 : r.gutRuptured ? 21 : 15;
    for (let i = 0; i < nEnd; i++) {
      if (i >= 15 && i < 21 && !r.gutRuptured) continue;
      const n = nodes[i];
      n.fy = bodyFloor(n.x, n.z, Math.max(n.y, n.py)) + n.radius;
      // a body dropping on a tin sheet bends it or goes through
      if (i < 2 && n.vy < -9 && n.y <= n.fy && this._tins?.land(n.x, n.z, n.fy - n.radius, -n.vy) === 2) n.fy = bodyFloor(n.x, n.z, n.y) + n.radius;
    }

    // 8-Iteration Hard Rigid PBD Constraints
    for (let iter = 0; iter < 8; iter++) {
      for (let i = 0; i < r.constraints.length; i++) {
        const c = r.constraints[i];
        if (c.broken) continue;
        const na = nodes[c.a];
        const nb = nodes[c.b];
        const dx = nb.x - na.x;
        const dy = nb.y - na.y;
        const dz = nb.z - na.z;
        const dist = Math.hypot(dx, dy, dz) || 0.0001;

        if (c.minOnly) {
          if (dist >= c.len) continue;
          const push = ((c.len - dist) / dist) * 0.5 * 0.85;
          na.x -= dx * push; na.y -= dy * push; na.z -= dz * push;
          nb.x += dx * push; nb.y += dy * push; nb.z += dz * push;
        } else {
          const stiffness = c.brace ? 0.72 : 1.0;
          const diff = ((dist - c.len) / dist) * 0.5 * stiffness;
          na.x += dx * diff; na.y += dy * diff; na.z += dz * diff;
          nb.x -= dx * diff; nb.y -= dy * diff; nb.z -= dz * diff;
        }
      }

      if (iter & 1) this._joints(r);

      if (r.gutRuptured) {
        const segLen = 0.15;
        for (let i = 0; i < 6; i++) {
          const na = i === 0 ? nodes[0] : nodes[14 + i];
          const nb = nodes[15 + i];
          const dx = nb.x - na.x;
          const dy = nb.y - na.y;
          const dz = nb.z - na.z;
          const dist = Math.hypot(dx, dy, dz) || 0.0001;
          const diff = (dist - segLen) / dist;
          if (i === 0) {
            nb.x -= dx * diff * 0.9; nb.y -= dy * diff * 0.9; nb.z -= dz * diff * 0.9;
          } else {
            na.x += dx * diff * 0.45; na.y += dy * diff * 0.45; na.z += dz * diff * 0.45;
            nb.x -= dx * diff * 0.45; nb.y -= dy * diff * 0.45; nb.z -= dz * diff * 0.45;
          }
        }
      }

      if (hasVeins) {
        const vLen = 0.11;
        for (let i = 0; i < 4; i++) {
          const na = i === 0 ? nodes[r.veinAnchor] : nodes[20 + i];
          const nb = nodes[21 + i];
          const dx = nb.x - na.x;
          const dy = nb.y - na.y;
          const dz = nb.z - na.z;
          const dist = Math.hypot(dx, dy, dz) || 0.0001;
          const diff = (dist - vLen) / dist;
          if (i === 0) {
            nb.x -= dx * diff * 0.95; nb.y -= dy * diff * 0.95; nb.z -= dz * diff * 0.95;
          } else {
            na.x += dx * diff * 0.45; na.y += dy * diff * 0.45; na.z += dz * diff * 0.45;
            nb.x -= dx * diff * 0.45; nb.y -= dy * diff * 0.45; nb.z -= dz * diff * 0.45;
          }
        }
      }

      const lastIter = iter === 7;
      const near = this._nearCars || (this._nearCars = []);
      near.length = 0;
      if (this.cars) for (let k = 0; k < this.cars.length; k++) {
        const b = this.cars[k];
        if (Math.abs(b.x - nodes[0].x) < 7 && Math.abs(b.z - nodes[0].z) < 7) near.push(b);
      }
      const collideRange = (start, end, checkWall) => {
        for (let i = start; i < end; i++) {
          const n = nodes[i];
          if (n.y < n.fy) n.y = n.fy;
          // walls: twice per substep (mid + final) instead of all 8 iterations
          if (checkWall && chunkManager && (lastIter || iter === 3)) {
            const col = chunkManager.resolveCollision(n.x, n.z, n.radius + 0.05, n.y);
            if (col.hit) { n.x = col.x; n.z = col.z; }
          }
          if (checkWall && (lastIter || iter === 3)) {
            for (let k = 0; k < near.length; k++) {
              const b = near[k], dx = n.x - b.x, dz = n.z - b.z;
              if (n.y > b.y + 1.15 || n.y < b.y - 0.8) continue; // over the top of it
              const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
              const px = b.hw + n.radius - Math.abs(lx), pz = b.hl + n.radius - Math.abs(lz);
              if (px <= 0 || pz <= 0) continue;
              if (n.py >= b.y + 1.1) { n.y = b.y + 1.15; continue; } // came down on it: it holds them up
              const mx = px < pz ? (lx >= 0 ? px : -px) : 0, mz = px < pz ? 0 : lz >= 0 ? pz : -pz;
              n.x += mx * b.cos + mz * b.sin;
              n.z += -mx * b.sin + mz * b.cos;
            }
          }
        }
      };
      collideRange(0, 15, true);
      // twice per substep: the middle of each limb and of the trunk stays out of walls and on top of edges
      if (chunkManager && (lastIter || iter === 3)) {
        for (let s = 0; s < SEGMENTS.length; s++) {
          const [ia, ib, rad] = SEGMENTS[s], a = nodes[ia], b = nodes[ib];
          if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 0.75) continue; // torn off
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, mz = (a.z + b.z) / 2;
          const up = bodyFloor(mx, mz, Math.max(my, (a.py + b.py) / 2)) + rad - my;
          if (up > 0.002) { a.y += up; b.y += up; continue; }
          const col = chunkManager.resolveCollision(mx, mz, rad, my);
          if (col.hit) { const dx = col.x - mx, dz = col.z - mz; a.x += dx; b.x += dx; a.z += dz; b.z += dz; }
        }
      }
      if (r.gutRuptured) collideRange(15, 21, false);
      if (hasVeins) collideRange(21, 25, false);
    }

    const invDt = 1 / dt;
    const updateVel = (start, end) => {
      for (let i = start; i < end; i++) {
        const n = nodes[i];
        const floorY = n.fy + 0.015;
        const onGround = n.y <= floorY;
        const hit = onGround ? Math.max(0, -n.vy) : 0; // speed it came down with
        n.vx = (n.x - n.px) * invDt * 0.996;
        n.vy = (n.y - n.py) * invDt * (onGround ? 0.3 : 0.996);
        n.vz = (n.z - n.pz) * invDt * 0.996;
        if (onGround) { // cloth on asphalt: slides, scrapes, stops
          const v = Math.hypot(n.vx, n.vz), cut = MU * (GRAV * dt * 1.6 + Math.min(4, hit)) + v * 0.02;
          const q = v > 1e-5 ? Math.max(0, v - cut) / v : 0;
          n.vx *= q; n.vz *= q;
        }
      }
    };
    updateVel(0, 15);
    if (r.gutRuptured) updateVel(15, 21);
    if (hasVeins) updateVel(21, 25);
  }

  alignCylinder(mesh, na, nb, radius, maxLen = 1.0) {
    this.tempMid.set((na.x + nb.x) * 0.5, (na.y + nb.y) * 0.5, (na.z + nb.z) * 0.5);
    this.tempDir.set(nb.x - na.x, nb.y - na.y, nb.z - na.z);
    const len = this.tempDir.length();
    if (len < 0.001) return;
    const clampedLen = Math.min(len, maxLen * 1.05);
    mesh.position.copy(this.tempMid);
    mesh.scale.set(radius, clampedLen, radius);
    mesh.quaternion.setFromUnitVectors(this.upVec, this.tempDir.divideScalar(len));
  }

  // where the belly is open: in front of the spine, half way up from the hips
  gutRoot(r, out) {
    const N = r.nodes, p = N[0], c = N[1], a = N[9], b = N[12];
    const ux = c.x - p.x, uy = c.y - p.y, uz = c.z - p.z, rx = b.x - a.x, ry = b.y - a.y, rz = b.z - a.z;
    let fx = uy * rz - uz * ry, fy = uz * rx - ux * rz, fz = ux * ry - uy * rx; // up x right = front
    const l = 0.085 / (Math.hypot(fx, fy, fz) || 1);
    fx *= l; fy *= l; fz *= l;
    out[0] = p.x + ux * 0.32 + fx; out[1] = p.y + uy * 0.32 + fy; out[2] = p.z + uz * 0.32 + fz;
    return out;
  }

  syncGut(r) {
    const m = r.intestineMeshes[0];
    if (!m.visible || (r.sleeping && r.gutRest)) return;
    r.gutRest = !!r.sleeping;
    const N = r.nodes, P = m.geometry.attributes.position, Q = m.geometry.attributes.normal, p = P.array, q = Q.array, root = this.gutRoot(r, [0, 0, 0]);
    const at = (i, k) => (i <= 0 ? root[k] : k === 0 ? N[14 + Math.min(6, i)].x : k === 1 ? N[14 + Math.min(6, i)].y : N[14 + Math.min(6, i)].z);
    _gu[0] = 0.3; _gu[1] = 1; _gu[2] = 0.2;
    for (let i = 0; i < GUT_R; i++) {
      const f = (i / (GUT_R - 1)) * 6, s = Math.min(5, Math.floor(f)), t = f - s, wob = Math.min(1, f) * 0.028;
      for (let k = 0; k < 3; k++) {
        const a = at(s - 1, k), b = at(s, k), c = at(s + 1, k), d = at(s + 2, k);
        _gp[k] = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
        _gt[k] = 0.5 * (c - a + 2 * (2 * a - 5 * b + 4 * c - d) * t + 3 * (3 * b - a - 3 * c + d) * t * t);
      }
      _gp[0] += Math.sin(i * 0.95) * wob; _gp[2] += Math.cos(i * 0.8 + 1) * wob; // it lies in loops, not in a line
      _gt[0] += Math.cos(i * 0.95) * wob * 7; _gt[2] -= Math.sin(i * 0.8 + 1) * wob * 6;
      let l = 1 / (Math.hypot(_gt[0], _gt[1], _gt[2]) || 1); for (let k = 0; k < 3; k++) _gt[k] *= l;
      const d = _gu[0] * _gt[0] + _gu[1] * _gt[1] + _gu[2] * _gt[2]; for (let k = 0; k < 3; k++) _gu[k] -= _gt[k] * d;
      l = 1 / (Math.hypot(_gu[0], _gu[1], _gu[2]) || 1); for (let k = 0; k < 3; k++) _gu[k] *= l;
      _gw[0] = _gt[1] * _gu[2] - _gt[2] * _gu[1]; _gw[1] = _gt[2] * _gu[0] - _gt[0] * _gu[2]; _gw[2] = _gt[0] * _gu[1] - _gt[1] * _gu[0];
      const rad = (i === GUT_R - 1 ? 0.004 : 0.0205) * (0.84 + 0.26 * Math.abs(Math.sin(i * 1.15)));
      for (let j = 0; j < GUT_S; j++) {
        const a = (j / GUT_S) * 6.28318, c = Math.cos(a), sn = Math.sin(a), o = (i * GUT_S + j) * 3;
        for (let k = 0; k < 3; k++) { q[o + k] = _gu[k] * c + _gw[k] * sn; p[o + k] = _gp[k] + q[o + k] * rad; }
      }
    }
    P.needsUpdate = Q.needsUpdate = true;
  }

  // what the injuries of this body look like on a real character: torn open down to the ribs, the bowels or the skull
  _tearOpen(r, H) {
    const s = r.soaked;
    if (r.ribsExposed && !s.ribs) { s.ribs = true; H.tear('chest', 0.1); }
    if (r.gutRuptured && !s.gut) { s.gut = true; H.tear('belly', 0.085); }
    for (const z in r.limbOpen) if (!s['open' + z] && !r.severed?.[z]) { s['open' + z] = true; H.tear('open' + z, z.endsWith('Arm') ? 0.042 : 0.056); }
    if (r.skullOpen && !s.skull) { s.skull = true; H.tear('skull', 0.062); }
  }

  syncMeshes(r) {
    if (!r.group.visible) return;
    const nodes = r.nodes;
    r.pelvisMesh.position.set(nodes[0].x, nodes[0].y, nodes[0].z);
    r.headMesh.position.set(nodes[2].x, nodes[2].y, nodes[2].z);
    r.lHandMesh.position.set(nodes[5].x, nodes[5].y, nodes[5].z);
    r.rHandMesh.position.set(nodes[8].x, nodes[8].y, nodes[8].z);
    r.lFootMesh.position.set(nodes[11].x, nodes[11].y, nodes[11].z);
    r.rFootMesh.position.set(nodes[14].x, nodes[14].y, nodes[14].z);

    // Properly orient dead ragdoll head (so hair, police cap visor & glasses face forward!)
    const upH = this._v1.set(nodes[2].x - nodes[1].x, nodes[2].y - nodes[1].y, nodes[2].z - nodes[1].z);
    const rightH = this._v2.set(nodes[6].x - nodes[3].x, nodes[6].y - nodes[3].y, nodes[6].z - nodes[3].z);
    if (upH.lengthSq() > 1e-4 && rightH.lengthSq() > 1e-4) {
      upH.normalize();
      rightH.normalize();
      const backH = this._v3.crossVectors(rightH, upH);
      if (backH.lengthSq() > 1e-4) {
        backH.normalize();
        rightH.crossVectors(upH, backH).normalize();
        this._m4.makeBasis(rightH, upH, backH);
        r.headMesh.quaternion.setFromRotationMatrix(this._m4);
      }
    }

    const torsoBroken = r.constraints[0].broken;
    if (torsoBroken) {
      r.chestMesh.position.set(nodes[1].x, nodes[1].y, nodes[1].z);
      r.chestMesh.scale.set(1, 0.72, 1);
    } else {
      r.chestMesh.position.set(
        (nodes[0].x + nodes[1].x) * 0.5,
        (nodes[0].y + nodes[1].y) * 0.5,
        (nodes[0].z + nodes[1].z) * 0.5
      );
      r.chestMesh.scale.set(1, 1, 1);
      this.tempDir.set(nodes[1].x - nodes[0].x, nodes[1].y - nodes[0].y, nodes[1].z - nodes[0].z);
      if (this.tempDir.lengthSq() > 0.001) {
        r.chestMesh.quaternion.setFromUnitVectors(this.upVec, this.tempDir.normalize());
      }
    }

    r.ribcageMesh.visible = r.ribsExposed;
    if (r.ribsExposed) {
      r.ribcageMesh.position.copy(r.chestMesh.position);
      r.ribcageMesh.quaternion.copy(r.chestMesh.quaternion);
    }

    for (let i = 0; i < r.constraints.length; i++) {
      const c = r.constraints[i];
      if (!c.vis || c.vis === 'torso') continue;
      const mesh = r.limbMeshes[c.vis];
      if (!mesh) continue;
      if (c.broken) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      this.alignCylinder(mesh, nodes[c.a], nodes[c.b], c.rad, c.len);
    }

    for (let i = 0; i < r.stumps.length; i++) {
      const s = r.stumps[i];
      if (!s.active) continue;
      const na = nodes[s.nodeIdx];
      const nb = nodes[s.dirNodeIdx];
      s.mesh.position.set(na.x, na.y, na.z);
      this.tempDir.set(nb.x - na.x, nb.y - na.y, nb.z - na.z);
      if (this.tempDir.lengthSq() > 0.0001) {
        s.mesh.quaternion.setFromUnitVectors(this.upVec, this.tempDir.normalize());
      }
    }

    for (let i = 0; i < r.shards.length; i++) {
      const sh = r.shards[i];
      if (!sh.active) continue;
      const n = nodes[sh.nodeIdx];
      sh.mesh.position.set(n.x, n.y + 0.04, n.z);
      sh.mesh.rotation.set(0.6, sh.nodeIdx * 1.4, 0.5);
    }

    if (r.gutRuptured) {
      r.organLump.position.set(nodes[0].x, nodes[0].y + 0.08, nodes[0].z);
      this.syncGut(r);
    }

    if (r.veinAnchor !== -1) {
      for (let i = 0; i < 4; i++) {
        const na = i === 0 ? nodes[r.veinAnchor] : nodes[20 + i];
        const nb = nodes[21 + i];
        this.alignCylinder(r.veinMeshes[i], na, nb, 0.015 - i * 0.002, 0.12);
      }
    }

    if (r.rigDriven) {
      // the character's own model is the body: show generic parts only for pieces that were torn off
      const sv = r.severed || {};
      r.pelvisMesh.visible = false;
      r.chestMesh.visible = false;
      r.headMesh.visible = !!sv.head && !r.headCrushed;
      r.lHandMesh.visible = !!sv.lArm;
      r.rHandMesh.visible = !!sv.rArm;
      r.lFootMesh.visible = !!sv.lLeg;
      r.rFootMesh.visible = !!sv.rLeg;
      const lm = r.limbMeshes;
      const H = (r.drive ? r.drive.rig : r.owner?.rig)?.human;
      if (H) { this._tornParts(r, H, sv); return; }
      const side = { lUpperArm: sv.lArm, lForearm: sv.lArm, rUpperArm: sv.rArm, rForearm: sv.rArm, lThigh: sv.lLeg, lShin: sv.lLeg, rThigh: sv.rLeg, rShin: sv.rLeg, neck: false };
      for (const k in lm) if (lm[k].visible && !side[k]) lm[k].visible = false;
    }
  }

  // A realistic body lost a limb: the piece on the ground is that same limb, in the same sleeve
  _tornParts(r, H, sv) {
    r.headMesh.visible = r.lHandMesh.visible = r.rHandMesh.visible = r.lFootMesh.visible = r.rFootMesh.visible = false;
    r.ribcageMesh.visible = r.organLump.visible = false;
    for (const s of r.stumps) s.mesh.visible = false;
    for (const s of r.shards) s.mesh.visible = false; // the real bones show through the wounds
    for (const k in r.limbMeshes) r.limbMeshes[k].visible = false;
    H.dead = true;
    if (r.pieceOwner !== H) {
      for (const k in r.pieces || {}) r.pieces[k].node.removeFromParent();
      r.pieces = {};
      r.pieceOwner = H;
      r.soaked = {};
    }
    this._tearOpen(r, H);
    const N = r.nodes, dy = r.group.position.y;
    for (const zone of ['head', 'lArm', 'rArm', 'lLeg', 'rLeg']) {
      const on = zone === 'head' ? sv.head && !r.headCrushed : sv[zone];
      let p = r.pieces[zone];
      if (!on) { if (p) p.node.visible = false; continue; }
      if (!p) { p = r.pieces[zone] = new Piece(H, zone); r.group.add(p.node); }
      p.node.visible = true;
      p.size = H.scale;
      if (!r.soaked[zone]) { // both ends of the cut are soaked in blood
        r.soaked[zone] = true;
        H.tear(zone === 'head' ? 'neck' : zone, zone === 'head' ? 0.062 : zone.endsWith('Arm') ? 0.058 : 0.07); // the bone end shows on the body and on the piece
      }
      if (zone === 'head') {
        const a = N[2], q = r.headMesh.quaternion, u = this._v1.set(0, 1, 0).applyQuaternion(q), b = this._v2.set(0, 0, 1).applyQuaternion(q);
        p.p[0] = a.x - u.x * 0.13; p.p[1] = a.y - u.y * 0.13 + dy; p.p[2] = a.z - u.z * 0.13;
        p.p[3] = a.x + u.x * 0.1; p.p[4] = a.y + u.y * 0.1 + dy; p.p[5] = a.z + u.z * 0.1;
        p.z[0] = b.x; p.z[1] = b.y; p.z[2] = b.z;
        continue;
      }
      const i = zone === 'lArm' ? 3 : zone === 'rArm' ? 6 : zone === 'lLeg' ? 9 : 12;
      for (let k = 0; k < 3; k++) { const n = N[i + k]; p.p[k * 3] = n.x; p.p[k * 3 + 1] = n.y + dy; p.p[k * 3 + 2] = n.z; }
      // the knee / elbow points to the outside of the bend
      const m = p.p, x = (m[0] + m[6]) / 2 - m[3], y = (m[1] + m[7]) / 2 - m[4], z = (m[2] + m[8]) / 2 - m[5], f = zone.endsWith('Leg') ? 1 : -1;
      if (x * x + y * y + z * z > 1e-4) { p.z[0] = x * f; p.z[1] = y * f; p.z[2] = z * f; } else { p.z[0] = 0; p.z[1] = -1; p.z[2] = 0; }
    }
  }

  // Poses the entity's own rig from the physics nodes (same maths NPCManager uses for its corpses)
  _driveRig(r, delta) {
    const d = r.drive;
    if (!d || r.isLive || !r.active) return;
    const rig = d.rig;
    const mesh = d.mesh;
    if (!rig || !mesh) return;
    const sv = r.severed || {};
    const key = (sv.head || r.headCrushed ? 'h' : '') + (sv.lArm ? 'a' : '') + (sv.rArm ? 'b' : '') + (sv.lLeg ? 'c' : '') + (sv.rLeg ? 'd' : '');
    if (key !== r.driveSev) {
      r.driveSev = key;
      if (rig.head) rig.head.visible = !(sv.head || r.headCrushed);
      if (rig.leftArm) rig.leftArm.visible = !sv.lArm;
      if (rig.rightArm) rig.rightArm.visible = !sv.rArm;
      if (rig.leftLeg) rig.leftLeg.visible = !sv.lLeg;
      if (rig.rightLeg) rig.rightLeg.visible = !sv.rLeg;
    }
    mesh.visible = true;
    if (r.life < 1.1) {
      // last second: the body sinks instead of popping away
      const sink = Math.min(0.9, (1.1 - r.life) * 0.85);
      r.group.position.y = -sink;
      mesh.position.y = (r.driveY ?? mesh.position.y) - sink;
      return;
    }
    if (r.sleeping && r.driveRest) return;
    const info = this.getRagdollPoseInfo(r);
    if (!info) return;
    const gy = bodyFloor(info.x, info.z, info.y);
    mesh.position.set(info.x, gy, info.z);
    mesh.rotation.set(0, r.driveYaw || 0, 0);
    this.extractRigPose(r, info.x, gy, info.z, r.driveYaw || 0, this._driveBuf);
    d.anim.applyRagdollPose(this._driveBuf, delta);
    r.driveRest = !!r.sleeping;
    r.driveY = gy;
  }

  _endDrive(r) {
    const d = r && r.drive;
    if (!d) return;
    r.drive = null;
    const rig = d.rig;
    if (rig) {
      if (rig.head) rig.head.visible = true;
      if (rig.leftArm) rig.leftArm.visible = true;
      if (rig.rightArm) rig.rightArm.visible = true;
      if (rig.leftLeg) rig.leftLeg.visible = true;
      if (rig.rightLeg) rig.rightLeg.visible = true;
      if (rig.human) rig.human.dead = false;
      BloodFX.clear(rig);
    }
    if (d.mesh) d.mesh.visible = false;
    r.group.position.y = 0;
    if (d.onEnd) d.onEnd();
  }

  // ---- bodies that keep their owner's own model (police, gang, crime-scene NPCs, bike riders) stay shootable ----
  hasDriveFor(rig) {
    for (let i = 0; i < this.ragdolls.length; i++) {
      const r = this.ragdolls[i];
      if (r.active && r.drive && r.drive.rig === rig) return true;
    }
    return false;
  }

  // nearest driven body hit by a ray (bullets); null when none
  rayTestDriven(origin, dir, maxDist) {
    let best = null;
    for (let k = 0; k < this.ragdolls.length; k++) {
      const r = this.ragdolls[k];
      if (!r.active || !r.drive || r.isLive) continue;
      best = this.rayTestBody(r, origin, dir, maxDist, best);
    }
    return best;
  }

  // The body part a ray meets on a lying ragdoll: the one it passes nearest the middle of (arms rest against the chest)
  rayTestBody(r, origin, dir, maxDist, best) {
    const N = r.nodes, sv = r.severed || {};
    let q = 1, hit = null;
    for (let i = 0; i < 16; i++) {
      const a = i === 15 ? N[0] : N[i], b = i === 15 ? N[1] : a; // 15: the belly, between hips and chest
      const ox = (a.x + b.x) / 2 - origin.x, oy = (a.y + b.y) / 2 - origin.y, oz = (a.z + b.z) / 2 - origin.z;
      const t = ox * dir.x + oy * dir.y + oz * dir.z;
      if (t < 0.5 || t > maxDist) continue;
      const px = ox - dir.x * t, py = oy - dir.y * t, pz = oz - dir.z * t;
      const rad = Math.max(0.16, a.radius * 1.4), m = (px * px + py * py + pz * pz) / (rad * rad);
      if (m >= q) continue;
      const zone = i === 2 ? 'head' : i >= 3 && i <= 5 ? 'lArm' : i >= 6 && i <= 8 ? 'rArm' : i >= 9 && i <= 11 ? 'lLeg' : i >= 12 && i < 15 ? 'rLeg' : 'torso';
      if (zone === 'head' && r.headCrushed) continue;
      q = m;
      hit = { dist: t, zone, r };
    }
    if (hit) { const h = r.hitAt || (r.hitAt = { x: 0, y: 0, z: 0 }); h.x = origin.x + dir.x * hit.dist; h.y = origin.y + dir.y * hit.dist; h.z = origin.z + dir.z * hit.dist; }
    return hit && (!best || hit.dist < best.dist) ? hit : best;
  }

  // A bullet in a dead body: the part it lands in is knocked away and drags the rest along, so an arm flops, a leg kicks
  // and the trunk rolls. Lying parts are lifted off the ground a little (on the ground they would stick); a long burst
  // keeps the body jerking but never carries it off. Damage is counted for each part.
  shootBody(r, dir, kb, zone, goreOpts, dmg) {
    const src = goreOpts.sourceType || 'pistol', Z = r.zoneTrauma || (r.zoneTrauma = {});
    const bullet = src === 'pistol' || src === 'rifle' || src === 'sniper' || src === 'shotgun';
    const nIdx = zone === 'head' ? 2 : zone === 'lLeg' ? 10 : zone === 'rLeg' ? 13 : zone === 'lArm' ? 4 : zone === 'rArm' ? 7 : 1;
    if (bullet) {
      r.sleeping = false;
      r._still = 0;
      const pellet = src === 'shotgun', k = src === 'sniper' ? 9 : pellet ? 2.6 : src === 'rifle' ? 6.6 : 5, top = pellet ? 8 : k * 1.2;
      const at = r.hitAt || r.nodes[nIdx], limb = nIdx !== 1;
      const push = (v, a, m) => (v * a <= 0 ? v + a : Math.sign(a) * Math.max(Math.abs(v), Math.min(Math.abs(v + a), m)));
      for (let i = 0; i < 15; i++) {
        const n = r.nodes[i], d2 = (n.x - at.x) ** 2 + (n.y - at.y) ** 2 + (n.z - at.z) ** 2, w = 0.05 + 0.95 * Math.exp(-d2 / (limb ? 0.07 : 0.1)), hz = limb ? 1 : 0.6; // the heavy trunk jerks and rolls, it does not slide off
        const low = n.fy === undefined || n.y - n.fy < 0.1;
        n.vx = push(n.vx, (dir.x || 0) * k * w * hz, top * w * hz);
        n.vz = push(n.vz, (dir.z || 0) * k * w * hz, top * w * hz);
        n.vy = push(n.vy, k * w * (low ? (limb ? 0.62 : 0.5) : 0.06), top * w * 0.6);
      }
    } else this.applyImpulse(r, dir, Math.min(16, kb), zone);
    const nd = r.nodes[nIdx];
    this.emitGoreSpray(nd.x, nd.y + 0.1, nd.z, (dir.x || 0) * 2, 1.6, (dir.z || 0) * 2, src === 'shotgun' ? 2 : 6, false, 'blood');
    Z[zone] = (Z[zone] || 0) + dmg;
    if (src === 'melee' || src === 'car' || r.severed?.[zone] || (bullet && Z[zone] < 60)) return;
    this.applyCalibratedGore(r, zone, { x: (dir.x || 0) * kb * 0.5, y: 2, z: (dir.z || 0) * kb * 0.5 }, { ...goreOpts, sourceType: src === 'sniper' ? 'rifle' : src, zoneTrauma: Z[zone] + 25 });
  }

  // a shot / punch / car on a lying driven body: impulse, blood, and enough damage tears limbs off (same rules as NPC corpses)
  hitDriven(r, dir, kb = 10, zone = 'torso', goreOpts = {}, dmg = 20) {
    if (!r || !r.active || !r.drive || r.isLive) return false;
    this.shootBody(r, dir, kb, zone, goreOpts, dmg);
    r.muscleTimer = 0;
    r.life = Math.min(22, Math.max(r.life, 9));
    r.driveRest = false;
    r.group.position.y = 0;
    this.syncMeshes(r);
    return true;
  }

  update(delta, chunkManager = null) {
    this._tins = chunkManager?.tins;
    this.accum = Math.min(0.08, this.accum + delta);
    let steps = 0;
    while (this.accum >= FIXED_DT && steps < 4) {
      this.accum -= FIXED_DT;
      steps++;
      for (let i = 0; i < this.ragdolls.length; i++) {
        const r = this.ragdolls[i];
        if (!r.active || r.sleeping) continue;
        this.stepSingleSubstep(r, FIXED_DT, chunkManager);
      }
    }

    for (let i = 0; i < this.ragdolls.length; i++) {
      const r = this.ragdolls[i];
      if (!r.active) continue;

      if (r.isUnconscious) r.breathPhase += delta * 2.2;

      if (!r.isLive) {
        r.life -= delta;
        if (r.life <= 0) {
          this._endDrive(r);
          r.active = false;
          r.group.visible = false;
          continue;
        }
      }

      if (r.drive && !r.isLive) {
        if (r.drive.alive && !r.drive.alive()) {
          this._endDrive(r);
          r.active = false;
          r.group.visible = false;
          continue;
        }
        this._driveRig(r, delta);
      }

      if (r.spurtTimer > 0) {
        r.spurtTimer -= delta;
        if (Math.random() < delta * 12) {
          for (let s = 0; s < r.stumps.length; s++) {
            const st = r.stumps[s];
            if (!st.active) continue;
            const n = r.nodes[st.nodeIdx];
            this.emitGoreSpray(
              n.x,
              n.y + 0.05,
              n.z,
              n.vx * 0.25,
              2.0,
              n.vz * 0.25,
              2,
              false,
              'blood'
            );
          }
        }
      }

      if (r.poolTimer > 0) {
        r.poolTimer -= delta;
        if (r.poolTimer <= 0) {
          this.spawnBloodPool(
            r.nodes[0].x,
            r.nodes[0].z,
            r.gutRuptured || r.headCrushed ? 2.2 : 1.35,
            r.nodes[0].y
          );
        }
      }

      // a dead body that has come to rest stops being simulated (it used to run the full 8-iteration solver with
      // wall + ground queries for its whole 14 s life, and a fight leaves many of them around)
      if (r.sleeping) continue;
      if (!r.isLive) {
        let mx = 0;
        for (let k = 0; k < 15; k++) {
          const n = r.nodes[k];
          const v = n.vx * n.vx + n.vy * n.vy + n.vz * n.vz;
          if (v > mx) mx = v;
        }
        r._still = mx < 0.05 ? (r._still || 0) + delta : 0;
        if (r._still > 0.7) r.sleeping = true;
      }
      this.syncMeshes(r);
    }

    let poolsDirty = false;
    this._poolChk = ((this._poolChk || 0) + 1) % this.maxPools;
    for (let i = 0; i < this.maxPools; i++) {
      const p = this.pools[i];
      if (!p.active) continue;
      // a pool whose floor has streamed away (bridge / platform / pavement chunk) must not hang in the air
      if (i === this._poolChk && typeof window !== 'undefined' && window.__SURFACE_HEIGHT__ && p.y - bodyFloor(p.x, p.z, p.y) > 0.3) p.life = 0;
      poolsDirty = true;
      p.life -= delta;
      if (p.life <= 0) {
        p.active = false;
        this.hideInst(this.poolMesh, i);
        continue;
      }
      p.scale = THREE.MathUtils.lerp(
        p.scale,
        p.targetScale,
        1 - Math.exp(-2.2 * delta)
      );
      const fade = p.life < 3 ? p.life / 3 : 1;
      const ps = Math.max(0.01, p.scale * fade);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.quaternion.copy(p.q);
      this.dummy.scale.set(ps, 1, ps);
      this.dummy.updateMatrix();
      this.poolMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (poolsDirty) this.poolMesh.instanceMatrix.needsUpdate = true;
    drawLive(this.poolMesh, this.pools);

    let dropsDirty = false;
    for (let i = 0; i < this.maxDrops; i++) {
      const d = this.drops[i];
      if (!d.active) continue;
      dropsDirty = true;
      d.life -= delta;
      if (d.life <= 0) {
        d.active = false;
        this.hideInst(this.dropMesh, i);
        continue;
      }

      d.vel.y -= 20 * delta;
      d.pos.addScaledVector(d.vel, delta);
      const fy = groundY(d.pos.x, d.pos.z, d.pos.y + 0.4) + 0.04;
      if (d.pos.y < fy) {
        d.pos.y = fy;
        if (d.isChunk) {
          d.vel.y *= -0.35;
          d.vel.x *= 0.45;
          d.vel.z *= 0.45;
        } else {
          d.vel.y = 0;
          d.vel.x *= 0.25;
          d.vel.z *= 0.25;
        }
      }

      const sc = Math.max(0.01, d.scale * Math.min(1, (d.life / d.maxLife) * 1.4));
      const spd = d.vel.length();
      this.dummy.position.copy(d.pos);

      if (d.isChunk) {
        this.dummy.rotation.set(d.life * 9, d.life * 7, 0);
        this.dummy.scale.set(sc * 0.75, sc * 0.6, sc * 0.22);
      } else {
        if (spd > 0.25) {
          this.dummy.lookAt(
            d.pos.x + d.vel.x,
            d.pos.y + d.vel.y,
            d.pos.z + d.vel.z
          );
        } else {
          this.dummy.rotation.set(0, d.life * 3, 0);
        }
        this.dummy.scale.set(
          sc * 0.5,
          sc * 0.5,
          sc * Math.min(1.25, 0.4 + spd * 0.13)
        );
      }

      this.dummy.updateMatrix();
      this.dropMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (dropsDirty) this.dropMesh.instanceMatrix.needsUpdate = true;
    drawLive(this.dropMesh, this.drops);
  }

  clearAll() {
    this.ragdolls.forEach((r) => {
      if (!r.isLive) {
        this._endDrive(r);
        r.active = false;
        r.group.visible = false;
      }
    });
  }

  destroy() {
    this.ragdolls.forEach((r) => {
      this.scene.remove(r.group);
      r.shirtMat.dispose();
      r.pantsMat.dispose();
      r.skinMat.dispose();
      r.hairMat.dispose();
    });
    this.scene.remove(this.poolMesh, this.dropMesh);
    this.poolMesh.geometry.dispose();
    this.poolMesh.material.dispose();
    this.dropMesh.geometry.dispose();
    this.dropMesh.material.dispose();
    Object.values(this.geos).forEach((g) => g.dispose());
    Object.values(this.mats).forEach((m) => m.dispose());
  }
}
