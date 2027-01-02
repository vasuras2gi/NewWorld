import * as THREE from "three";
import { mergeColoredParts } from "../utils/GeometryMerger";
import { indexArray, packNormals } from "../utils/PackGeo";
import { FurnList, paneMaterial } from "./Furniture";
import { chainCompile } from "../engine/GfxShared";
import { posterMesh } from "./Posters";

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);

// Walls, floors and trim of a room: aK says what a piece is made of.
const K_PLASTER = 0, K_PLANK = 1, K_TILE = 2, K_PAINT = 3, K_CONCRETE = 4, K_GLASS = 5, K_CLOTH = 6;
const surfaceMat = () => chainCompile(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0 }), "room1", (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", "#include <common>\nattribute float aK; varying float vRK; varying vec3 vRL, vRN;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRK = aK; vRL = position; vRN = normal;");
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vRK; varying vec3 vRL, vRN;")
    .replace("#include <color_fragment>", `#include <color_fragment>
      float rH = 0.0, rR = 0.86, rM = 0.0, rD = length(vViewPosition), rF = 1.0 - smoothstep(10.0, 34.0, rD);
      {
        int k = int(vRK + 0.5); bool up = vRN.y > 0.6; vec2 q = abs(vRN.y) > 0.6 ? vRL.xz : abs(vRN.x) > 0.6 ? vRL.zy + 7.3 : vRL.xy + 3.1;
        float big = gNoise(q * 0.7), mid = gNoise(q * 6.0), fin = gNoise(q * 60.0);
        if ((k == 1 || k == 2) && !up) k = 4;
        if (k == 1) { // boards, laid in broken rows
          float row = floor(q.y / 0.17), x = q.x / 1.9 + gHash(vec2(row, 3.0)), n = floor(x); vec2 f = vec2(fract(x) * 1.9, fract(q.y / 0.17) * 0.17), e = min(f, vec2(1.9, 0.17) - f);
          float gap = smoothstep(0.0, 0.0035 + rD * 0.0006, min(e.x, e.y)), id = gHash(vec2(n, row)), gr = gNoise(vec2(q.x * 2.2 + id * 40.0, q.y * 55.0)), ring = 0.5 + 0.5 * sin((q.y * 60.0 + 5.0 * gNoise(vec2(q.x * 1.1 + id * 30.0, q.y * 9.0))));
          diffuseColor.rgb *= (0.62 + 0.5 * id) * (1.0 - 0.30 * gr * rF - 0.12 * ring * rF) * mix(0.42, 1.0, gap); rR = 0.40 + 0.25 * gr + 0.15 * mid; rH = gap * 0.0025 - gr * 0.0004;
        } else if (k == 2) { // glazed tiles with grout
          vec2 g = q / 0.6, n = floor(g), f = fract(g) * 0.6, e = min(f, 0.6 - f); float gap = smoothstep(0.002, 0.005 + rD * 0.0007, min(e.x, e.y)), id = gHash(n), v = gNoise(q * 3.1 + id * 50.0), vein = 1.0 - smoothstep(0.0, 0.05, abs(gNoise(q * 2.3 + v * 1.4 + id * 20.0) - 0.5));
          diffuseColor.rgb *= mix(0.55, (0.90 + 0.12 * id) * (0.94 + 0.10 * v) * (1.0 - 0.14 * vein), gap) * (0.92 + 0.10 * big); rR = mix(0.9, 0.16 + 0.16 * mid + 0.1 * big, gap); rH = gap * 0.0018;
        } else if (k == 0) { // painted plaster: roller marks, hand marks near the floor, a soft corner shade
          diffuseColor.rgb *= (0.90 + 0.13 * big) * (0.965 + 0.05 * mid) * (1.0 - 0.18 * (1.0 - smoothstep(0.1, 1.1 + 0.6 * big, vRL.y)) * (0.5 + mid)); rH = (fin * 0.0012 + mid * 0.0016) * rF; rR = 0.92;
        } else if (k == 3) { diffuseColor.rgb *= 0.92 + 0.12 * mid; rR = 0.48 + 0.12 * mid;
        } else if (k == 5) { rR = 0.07; rM = 0.35;
        } else if (k == 6) { diffuseColor.rgb *= 0.86 + 0.2 * mid; rR = 0.95;
        } else { diffuseColor.rgb *= (0.78 + 0.28 * big) * (0.9 + 0.16 * mid) * (1.0 - 0.1 * step(0.8, fin) * rF); rR = 0.9; rH = (mid * 0.004 + fin * 0.0015) * rF; }
      }`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(rR, 0.05, 1.0);")
    .replace("#include <metalnessmap_fragment>", "float metalnessFactor = rM;")
    .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nif (rF > 0.01) normal = gBump(-vViewPosition, normal, rH, 1.0);");
});
const shellMat = surfaceMat();
/** All walls and roofs of a chunk's walk-in buildings as one mesh, for when nobody is near enough to walk in. */
export function mergeShells(group) {
  const src = [];
  group.traverse((o) => { if (o.isMesh && o.userData.shell && o.parent.visible) src.push(o); });
  if (src.length < 3) return null;
  let n = 0, ni = 0;
  for (const o of src) { const c = o.geometry.attributes.position.count; n += c; ni += o.geometry.index ? o.geometry.index.count : c; }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), K = new Uint8Array(n), I = indexArray(ni, n);
  const inv = group.matrixWorld.clone().invert(), m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  let w = 0, iw = 0;
  for (const o of src) {
    const { position: p, normal: q, color: c, aK: k } = o.geometry.attributes, ix = o.geometry.index, t = o.material.color, cnt = p.count;
    for (let i = 0, e = ix ? ix.count : cnt; i < e; i++) I[iw++] = w + (ix ? ix.array[i] : i);
    m.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(m);
    for (let i = 0; i < cnt; i++, w++) {
      const j = i, a = w * 3;
      v.fromBufferAttribute(p, j).applyMatrix4(m); P[a] = v.x; P[a + 1] = v.y; P[a + 2] = v.z;
      v.fromBufferAttribute(q, j).applyMatrix3(nm).normalize(); N[a] = v.x; N[a + 1] = v.y; N[a + 2] = v.z;
      C[a] = c.getX(j) * t.r; C[a + 1] = c.getY(j) * t.g; C[a + 2] = c.getZ(j) * t.b; K[w] = k.getX(j);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, arr, size] of [["position", P, 3], ["color", C, 3], ["aK", K, 1]]) g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  g.setAttribute("normal", packNormals(N)); g.setIndex(new THREE.BufferAttribute(I, 1));
  const mesh = new THREE.Mesh(g, shellMat);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.disposeGeo = mesh.userData.noStand = true; // disposeGeo: a collapsing building is flattened in here too
  mesh.layers.mask = 0;
  return { mesh, src, far: false };
}
/** Merges room pieces; k on a part = its material, otherwise trim-coloured pieces are paint and the rest plaster. */
function surfaceGeo(parts, trim, fallback = K_PLASTER) {
  const g = mergeColoredParts(parts), A = new Uint8Array(g.attributes.position.count); let o = 0;
  for (const p of parts) { const n = p.geo.attributes.position.count; A.fill(p.k ?? (p.color === trim ? K_PAINT : fallback), o, o + n); o += n; }
  g.setAttribute("aK", new THREE.BufferAttribute(A, 1)); return g;
}

const glowMat = new THREE.MeshBasicMaterial({
  vertexColors: true,
  toneMapped: false,
});

const PALETTES = {
  mall:           { wall: 0xe0dbd0, floor: 0xd2ccc0, roof: 0x4a4d52, accent: 0x2f6a86, trim: 0x34383d },
  office:         { wall: 0xd4d0c6, floor: 0x8f8a82, roof: 0x3f4247, accent: 0x2f4f78, trim: 0x2c3036 },
  police_station: { wall: 0xcfd0c8, floor: 0x9a958a, roof: 0x36435a, accent: 0x24406e, trim: 0x2e343c },
  house:          { wall: 0xe8dcc0, floor: 0x8a6442, roof: 0x6e3a28, accent: 0x9a6a30, trim: 0x4a3424 },
  gang_colony:    { wall: 0x66605a, floor: 0x45413c, roof: 0x1c1917, accent: 0x7a2c24, trim: 0x44403c },
  slum_shack:     { wall: 0x857a6c, floor: 0x5a534a, roof: 0x4a6a80, accent: 0x9a5a30, trim: 0x3a302a },
  store:          { wall: 0xe6dfd0, floor: 0xcfc7b4, roof: 0x3f3f46, accent: 0x2f6b45, trim: 0x33343a },
  cyber_club:     { wall: 0x24222c, floor: 0x24242a, roof: 0x1e1b30, accent: 0x8a2456, trim: 0x111116 },
};

// Interior template cache. A building's interior only depends on (type, w, h, d, doorSide), so the heavy merged
// geometry is generated ONCE and shared by every building of that kind. Each building only gets light Mesh objects
// plus offset copies of the collider / activity-spot lists. Geometry is flagged disposeGeo=false (never freed on
// chunk unload), so the cache stays valid for the whole session.
const TEMPLATES = new Map();

// shell material tinted per building (quantized so only a handful of materials ever exist)
const TINT_MATS = new Map();
function tintedShellMat(hex) {
  let m = TINT_MATS.get(hex);
  if (!m) {
    m = surfaceMat(); // clone() would drop the shader patch
    m.color.setHex(hex);
    TINT_MATS.set(hex, m);
  }
  return m;
}

// door faces +z ("S") in the template; other sides are produced by rotating the instance about Y
const SIDE_ROT = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };
const sideMap = {
  S: (x, z) => [x, z],
  E: (x, z) => [z, -x],
  N: (x, z) => [-x, -z],
  W: (x, z) => [-z, x],
};

export class InteriorBuilder {
  static templateStats = { hits: 0, misses: 0 };
  static get templateCount() { return TEMPLATES.size; }

  // (w, d) are the template's own (quantized) size in its door-on-+z frame; fitW/fitD stretch it to the real
  // footprint (same frame). doorSide rotates the finished instance. tint recolours the walls per building.
  static buildEnterableBuilding({
    type = "house",
    worldX,
    worldZ,
    lx,
    lz,
    baseY,
    w = 12,
    h = 4.6,
    d = 10,
    doorSide = "S",
    fitW = null,
    fitD = null,
    foundation = 0, // solid plinth under the floor so the shell never floats on slopes
    tint = null,
    variant = null, // "bank": the shop shell without its goods
  }) {
    const key = `${type}|${w}|${h}|${d}|${foundation}|${variant || ""}`;
    let tpl = TEMPLATES.get(key);
    if (tpl) {
      InteriorBuilder.templateStats.hits++;
    } else {
      InteriorBuilder.templateStats.misses++;
      const raw = InteriorBuilder._generateTemplate({ type, worldX: 0, worldZ: 0, lx: 0, lz: 0, baseY: 0, w, h, d, doorSide: "S", foundation, variant });
      tpl = {
        type,
        shell: raw.group.children[0].geometry,
        roof: raw.meta.roofMesh ? raw.meta.roofMesh.geometry : null,
        inner: raw.meta.interiorMesh.children.map((m) => ({ geo: m.geometry, mat: m.material, y: m.position.y })),
        colliders: raw.colliders,
        spots: raw.activitySpots,
        keeper: raw.meta.keeper,
        h: raw.meta.h,
        hw: w / 2, hd: d / 2,
      };
      TEMPLATES.set(key, tpl);
    }

    const sx = fitW ? fitW / w : 1;
    const sz = fitD ? fitD / d : 1;
    const wx = worldX + lx;
    const wz = worldZ + lz;
    const rot = sideMap[doorSide] || sideMap.S;
    const swap = doorSide === "E" || doorSide === "W";
    const mat = tint != null ? tintedShellMat(tint) : shellMat;

    const group = new THREE.Group();
    group.position.set(lx, baseY, lz);
    group.rotation.y = SIDE_ROT[doorSide] || 0;
    if (sx !== 1 || sz !== 1) group.scale.set(sx, 1, sz);

    const shellMesh = new THREE.Mesh(tpl.shell, mat);
    shellMesh.userData.shell = true;
    shellMesh.castShadow = true;
    shellMesh.receiveShadow = true;
    group.add(shellMesh);

    let roofMesh = null;
    if (tpl.roof) {
      roofMesh = new THREE.Mesh(tpl.roof, mat);
      roofMesh.userData.shell = true;
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      group.add(roofMesh);
    }

    const interiorGroup = new THREE.Group();
    for (const part of tpl.inner) { const m = new THREE.Mesh(part.geo, part.mat); m.position.y = part.y; m.receiveShadow = true; interiorGroup.add(m); }
    group.add(interiorGroup);

    // AABB colliders: scale in the local frame, then rotate by a multiple of 90deg (exact for AABBs)
    const colliders = tpl.colliders.map((c) => {
      const [cx, cz] = rot(((c.minX + c.maxX) / 2) * sx, ((c.minZ + c.maxZ) / 2) * sz);
      let hx = ((c.maxX - c.minX) / 2) * sx, hz = ((c.maxZ - c.minZ) / 2) * sz;
      if (swap) { const t = hx; hx = hz; hz = t; }
      return { minX: wx + cx - hx, maxX: wx + cx + hx, minZ: wz + cz - hz, maxZ: wz + cz + hz, maxY: c.maxY + baseY };
    });
    const yawAdd = SIDE_ROT[doorSide] || 0;
    const activitySpots = tpl.spots.map((s) => {
      const [px, pz] = rot(s.x * sx, s.z * sz);
      return { ...s, x: wx + px, y: s.y + baseY, z: wz + pz, yaw: (s.yaw || 0) + yawAdd, occupiedBy: null };
    });
    const k = tpl.keeper;
    let keeper = null;
    if (k) {
      const [kx, kz] = rot(k.x * sx, k.z * sz);
      const [ccx, ccz] = rot(k.counter.cx * sx, k.counter.cz * sz);
      keeper = { x: wx + kx, z: wz + kz, counter: { cx: wx + ccx, cz: wz + ccz, hx: swap ? k.counter.hz : k.counter.hx, hz: swap ? k.counter.hx : k.counter.hz } };
    }

    const ex = (swap ? tpl.hd * sz : tpl.hw * sx);
    const ez = (swap ? tpl.hw * sx : tpl.hd * sz);
    const meta = {
      type,
      doorSide,
      keeper,
      wx,
      wz,
      baseY,
      h: tpl.h,
      minX: wx - ex,
      maxX: wx + ex,
      minZ: wz - ez,
      maxZ: wz + ez,
      roofMesh,
      interiorMesh: interiorGroup,
    };
    return { group, colliders, activitySpots, meta };
  }

  // Generates one interior in LOCAL coordinates (called with world/base offsets = 0 by the template cache).
  static _generateTemplate({
    type = "house",
    worldX,
    worldZ,
    lx,
    lz,
    baseY,
    w = 12,
    h = 4.6,
    d = 10,
    doorSide = "S",
    palette = null,
    foundation = 0,
    variant = null,
  }) {
    const pal = palette ? { ...(PALETTES[type] || PALETTES.house), ...palette } : (PALETTES[type] || PALETTES.house);
    const group = new THREE.Group();
    group.position.set(lx, baseY, lz);

    const shellParts = [];
    const roofParts = [];
    const glowParts = [];
    const paneParts = [];
    const art = []; // framed pictures of the poster art
    const furn = new FurnList();
    const put = (kind, x, z, o = {}) => furn.add(kind, x, o.y ?? 0.16, z, o);
    const colliders = [];
    const activitySpots = [];

    const wx = worldX + lx;
    const wz = worldZ + lz;
    const hw = w * 0.5;
    const hd = d * 0.5;
    const t = 0.42; // Wall thickness
    const doorW = type === "mall" ? 6.0 : type === "slum_shack" ? 2.4 : 3.2;
    const doorH = Math.min(h - 0.6, type === "mall" ? 4.0 : 3.1);

    const addBoxCollider = (cx, cz, sx, sz) => {
      colliders.push({
        minX: wx + cx - sx * 0.5,
        maxX: wx + cx + sx * 0.5,
        minZ: wz + cz - sz * 0.5,
        maxZ: wz + cz + sz * 0.5,
        maxY: baseY + h + 2,
      });
    };

    // furniture you bump into (and can climb on)
    const solid = (x, z, sx, sz, top) => colliders.push({ minX: wx + x - sx / 2, maxX: wx + x + sx / 2, minZ: wz + z - sz / 2, maxZ: wz + z + sz / 2, maxY: baseY + 0.16 + top });

    const addSpot = (spotType, sx, sz, yaw, anim = "social_talk") => {
      activitySpots.push({
        type: spotType,
        buildingType: type,
        x: wx + sx,
        y: baseY + 0.14,
        z: wz + sz,
        yaw,
        anim,
        occupiedBy: null,
      });
    };

    if (foundation > 0) {
      shellParts.push({ geo: boxGeo, k: K_CONCRETE, color: pal.trim, pos: [0, -foundation / 2, 0], scale: [w, foundation, d] });
    }

    // 1. FLOOR SLAB + BASEBOARD TRIM
    shellParts.push({
      geo: boxGeo,
      color: pal.floor,
      k: type === "house" ? K_PLANK : type === "slum_shack" || type === "gang_colony" ? K_CONCRETE : K_TILE,
      pos: [0, 0.08, 0],
      scale: [w, 0.16, d],
    });

    // 2. 4 PERIMETER WALLS WITH WALK-IN DOORWAY OPENING
    const buildWallWithDoor = (side) => {
      const isNS = side === "N" || side === "S";
      const sign = side === "S" || side === "E" ? 1 : -1;
      const span = isNS ? w : d;
      const offset = (isNS ? hd : hw) - t * 0.5;
      const hasDoor = side === doorSide;

      if (!hasDoor) {
        if (isNS) {
          shellParts.push({ geo: boxGeo, color: pal.wall, pos: [0, h * 0.5, sign * offset], scale: [span, h, t] });
          addBoxCollider(0, sign * offset, span, t);
        } else {
          shellParts.push({ geo: boxGeo, color: pal.wall, pos: [sign * offset, h * 0.5, 0], scale: [t, h, span] });
          addBoxCollider(sign * offset, 0, t, span);
        }
        return;
      }

      const segW = Math.max(0.8, (span - doorW) * 0.5);
      const segOff = doorW * 0.5 + segW * 0.5;
      const lintelH = Math.max(0.4, h - doorH);

      if (isNS) {
        shellParts.push(
          { geo: boxGeo, color: pal.wall, pos: [-segOff, h * 0.5, sign * offset], scale: [segW, h, t] },
          { geo: boxGeo, color: pal.wall, pos: [ segOff, h * 0.5, sign * offset], scale: [segW, h, t] },
          { geo: boxGeo, color: pal.wall, pos: [0, doorH + lintelH * 0.5, sign * offset], scale: [doorW, lintelH, t] },
          // Doorway frame & neon/warm entrance header
          { geo: boxGeo, color: pal.trim, pos: [-doorW * 0.5, doorH * 0.5, sign * (offset + 0.08)], scale: [0.22, doorH, t + 0.16] },
          { geo: boxGeo, color: pal.trim, pos: [ doorW * 0.5, doorH * 0.5, sign * (offset + 0.08)], scale: [0.22, doorH, t + 0.16] },
          { geo: boxGeo, color: pal.accent, pos: [0, doorH + 0.25, sign * (offset + 0.16)], scale: [doorW + 0.8, 0.45, 0.28] }
        );
        glowParts.push({
          geo: boxGeo,
          color: type === "cyber_club" ? 0x00f5ff : type === "police_station" ? 0x3b82f6 : 0xffe8b0,
          pos: [0, doorH - 0.12, sign * (offset + 0.22)],
          scale: [doorW - 0.3, 0.18, 0.08],
        });
        addBoxCollider(-segOff, sign * offset, segW, t);
        addBoxCollider( segOff, sign * offset, segW, t);
      } else {
        shellParts.push(
          { geo: boxGeo, color: pal.wall, pos: [sign * offset, h * 0.5, -segOff], scale: [t, h, segW] },
          { geo: boxGeo, color: pal.wall, pos: [sign * offset, h * 0.5,  segOff], scale: [t, h, segW] },
          { geo: boxGeo, color: pal.wall, pos: [sign * offset, doorH + lintelH * 0.5, 0], scale: [t, lintelH, doorW] }
        );
        addBoxCollider(sign * offset, -segOff, t, segW);
        addBoxCollider(sign * offset,  segOff, t, segW);
      }
    };

    ["N", "S", "E", "W"].forEach(buildWallWithDoor);

    // 2b. EXTERIOR GLAZING for walk-in ground floors under solid towers: window band on every wall + shopfront glass
    // beside the door, so the lowest storey reads as a real facade instead of a blank wall
    if (foundation > 0) {
      const glass = type === "cyber_club" || type === "cyber_office" ? 0x18242f : 0x2b3942;
      const winW = 2.1, winY = 1.9, winH = 1.9, pitch = 3.5;
      ["N", "S", "E", "W"].forEach((side) => {
        const ns = side === "N" || side === "S";
        const sg = side === "S" || side === "E" ? 1 : -1;
        const span = ns ? w : d;
        const out = (ns ? hd : hw) + 0.02; // just proud of the outer wall face
        const P = (a, y) => (ns ? [a, y, sg * out] : [sg * out, y, a]);
        const S = (a, y, th) => (ns ? [a, y, th] : [th, y, a]);
        const n = Math.max(1, Math.floor((span - 1.6) / pitch));
        for (let k = 0; k < n; k++) {
          const a = (k - (n - 1) / 2) * pitch;
          if (side === doorSide && Math.abs(a) < doorW / 2 + winW / 2 + 0.4) continue;
          shellParts.push(
            { geo: boxGeo, color: pal.trim, pos: P(a, winY), scale: S(winW + 0.22, winH + 0.22, 0.05) },
            { geo: boxGeo, k: K_GLASS, color: glass, pos: P(a, winY), scale: S(winW, winH, 0.09) },
            { geo: boxGeo, color: pal.trim, pos: P(a, winY), scale: S(0.07, winH, 0.11) }
          );
        }
      });
    }

    // 3. ROOF (Auto-hides in 3rd-person when player walks inside!)
    if (type !== "gang_colony") {
      roofParts.push(
        { geo: boxGeo, color: pal.roof, pos: [0, h + 0.18, 0], scale: [w + 0.6, 0.36, d + 0.6] },
        { geo: boxGeo, color: pal.accent, pos: [0, h + 0.42, 0], scale: [w * 0.72, 0.18, d * 0.72] }
      );
    }

    // 4. FURNITURE (models from Furniture.js, merged into one mesh per room)
    let storeKeeper = null;
    const inX0 = hw - t, inZ0 = hd - t; // inner wall faces
    // back-wall places between the windows (the windows stand 4.3 m apart, see addWin)
    const nWin = Math.max(1, Math.floor((w - 2) / 4.3)), gaps = [0, 1, -1, 2, -2].map((i) => i * 4.3 + (nWin % 2 ? 2.15 : 0)).filter((x) => Math.abs(x) < inX0 - 0.85);
    const plant = (x, z, s = 1) => { put("plant", x, z, { s, ry: x * 3 + z, tint: 0x9a5a3c }); solid(x, z, 0.44 * s, 0.44 * s, 0.9); };
    if (type === "store") { // the shop: door on +z, goods along the back wall, aisles, drinks on the left, the till on the right
      const goods = variant !== "bank";
      const n = goods ? Math.max(1, Math.floor((w - 1.8) / 2.42)) : 0;
      for (let i = 0; i < n; i++) put("wallshelf", (i - (n - 1) / 2) * 2.42, -inZ0 + 0.24);
      if (goods) solid(0, -inZ0 + 0.22, n * 2.42, 0.44, 2.2);
      const gx = -hw * 0.3, gn = Math.max(1, Math.floor((w * 0.46) / 2.42));
      if (goods) for (const gz of [-hd * 0.3, hd * 0.1]) { for (let i = 0; i < gn; i++) put("gondola", gx + (i - (gn - 1) / 2) * 2.42, gz); solid(gx, gz, gn * 2.42, 0.68, 1.35); }
      if (goods) for (let i = 0; i < 3; i++) put("cooler", -inX0 + 0.36, hd * 0.02 + 0.2 + i * 1.07, { ry: Math.PI / 2, tint: [0x9c2c26, 0x23508c, 0x9c2c26][i] });
      if (goods) solid(-inX0 + 0.36, hd * 0.02 + 1.27, 0.68, 3.2, 2.0);
      const cx0 = Math.min(hw - 1.5, 3.2), cz0 = hd * 0.35;
      if (goods) put("counter", cx0, cz0); // the bank builds its own
      put("nameboard", cx0, -inZ0 + 0.05, { y: 2.75, tint: pal.accent });
      for (let i = 0; i < 3; i++) put("panel", (i - 1) * w * 0.28, 0, { y: h - 0.04 });
      storeKeeper = { x: wx + cx0, z: wz + cz0 - 1.0, counter: { cx: wx + cx0, cz: wz + cz0, hx: 1.45, hz: 0.5 } };
    } else if (type === "house") { // living room on the left, bedroom behind the partition, kitchen by the right wall
      const lx0 = -hw * 0.38, v = Math.round(w * 2 + d * 3) % 4, cloth = [0x4b5a68, 0x6b4a3a, 0x4a5a44, 0x7a6a58][v];
      put("rug", lx0, -hd * 0.06, { tint: [0x7a2622, 0x2c4258, 0x6a4a2a, 0x3f4f3a][v] });
      put("sofa", lx0, -hd * 0.36, { tint: cloth }); solid(lx0, -hd * 0.36, 2.6, 0.92, 0.5);
      put("ctable", lx0, -hd * 0.03); solid(lx0, -hd * 0.03, 1.4, 0.75, 0.45);
      put("tv", lx0, hd * 0.3, { ry: Math.PI }); solid(lx0, hd * 0.3, 1.86, 0.46, 1.4);
      put("armchair", lx0 - 1.75, -hd * 0.04, { ry: 1.35, tint: cloth });
      put("bed", hw * 0.5, -inZ0 + 1.25, { tint: [0x3f5a78, 0x7a3f3a, 0x5a6a48, 0x8a7350][(v + 1) % 4] }); solid(hw * 0.5, -inZ0 + 1.25, 2.0, 2.4, 0.55);
      put("night", hw * 0.5 + 1.3 < inX0 - 0.3 ? hw * 0.5 + 1.3 : hw * 0.5 - 1.3, -inZ0 + 0.3);
      put("bookshelf", -inX0 + 0.2, -hd * 0.3, { ry: Math.PI / 2 }); solid(-inX0 + 0.2, -hd * 0.3, 0.34, 0.96, 2.1);
      const kz = Math.min(hd * 0.36, inZ0 - 2.25);
      put("kitchen", inX0 - 0.32, kz, { ry: -Math.PI / 2, tint: [0x8a9088, 0xa89a80, 0x6f7f86, 0xb0a898][v] }); solid(inX0 - 0.32, kz, 0.64, 2.6, 0.95);
      put("fridge", inX0 - 0.38, kz + 1.78, { ry: -Math.PI / 2, tint: 0xc9cbca }); solid(inX0 - 0.38, kz + 1.78, 0.72, 0.8, 1.95);
      plant(-inX0 + 0.45, inZ0 - 0.45);
      if (gaps.length && !(w >= 11)) put("painting", gaps[0], -inZ0 + 0.04, { y: 1.95, tint: 0x4a6a78, s: 0.85 });
      put("fan", lx0, 0, { y: h - 0.55, tint: 0x7a6a58, ry: 0.4 }); put("pendant", hw * 0.45, hd * 0.2, { y: h - 1.15, tint: 0x8a6a3a });
      addSpot("home_chill", lx0 + 1.5, hd * 0.02, 0, "social_talk");
      addSpot("work_desk", inX0 - 1.05, kz, Math.PI / 2, "work_type");
    } else if (type === "slum_shack") { // a mattress, a stove on a table, an old television, water in a drum
      put("mattress", -hw * 0.4, -inZ0 + 1.1, { tint: 0x8a3f34 });
      put("crt", hw * 0.4, -inZ0 + 0.4, { tint: 0x8a6a48 }); solid(hw * 0.4, -inZ0 + 0.4, 0.8, 0.6, 1.2);
      put("stovetop", inX0 - 0.32, hd * 0.12, { ry: -Math.PI / 2 }); solid(inX0 - 0.32, hd * 0.12, 0.6, 1.2, 0.7);
      put("drum", -inX0 + 0.4, hd * 0.45, { tint: 0x2f5f86 }); solid(-inX0 + 0.4, hd * 0.45, 0.6, 0.6, 0.9);
      put("rug", 0, hd * 0.05, { tint: 0x5a4632, s: [0.5, 1, 0.5] }); put("bulb", 0, 0, { y: h - 0.6 });
      art.push({ x: -inX0 + 0.03, y: 1.8, z: -hd * 0.55, ry: Math.PI / 2, w: 1.5, h: 0.85, i: 8 }, { x: -1.35, y: 1.85, z: -inZ0 + 0.03, ry: 0, w: 1.5, h: 0.85, i: 3 });
      addSpot("home_chill", 0, -0.4, 0, "social_talk");
    } else if (type === "cyber_club") { // bar on the left, decks on the right, arcade by the east wall
      const bx = -hw * 0.45, bz = -hd * 0.42;
      put("bar", bx, bz, { tint: 0x2fb0c8 }); solid(bx, bz, 4.7, 0.8, 1.16);
      put("backbar", bx, -inZ0 + 0.2, { tint: 0xc8508a }); solid(bx, -inZ0 + 0.2, 3.6, 0.42, 2.3);
      for (let i = 0; i < 4; i++) put("stool", bx - 1.65 + i * 1.1, bz + 0.95, { tint: 0x6a1f3a });
      put("dj", hw * 0.45, -hd * 0.48, { tint: 0x8a4ac8 }); solid(hw * 0.45, -hd * 0.48, 3.0, 0.9, 1.1);
      for (const [i, z] of [[0, 0.8], [1, 1.75], [2, 2.7]]) { put("arcade", inX0 - 0.5, z, { ry: -Math.PI / 2, tint: [0x23407a, 0x7a2340, 0x2a6a5a][i] }); solid(inX0 - 0.5, z, 0.9, 0.8, 1.9); }
      for (const s of [-1, 1]) { put("speaker", hw * 0.45 + s * 1.98, -hd * 0.6); solid(hw * 0.45 + s * 1.98, -hd * 0.6, 0.78, 0.7, 2.2); }
      for (const z of [hd * 0.12, hd * 0.52]) { put("sofa", -inX0 + 0.5, z, { ry: Math.PI / 2, tint: 0x4a2a5a, s: [0.72, 1, 1] }); solid(-inX0 + 0.5, z, 0.92, 1.8, 0.5); }
      // lit dance floor
      for (let i = 0; i < 25; i++) glowParts.push({ geo: boxGeo, color: [0x7a1f52, 0x1f5a6a, 0x4a2a7a, 0x23203a][(i * 7 + (i >> 2)) % 4], pos: [((i % 5) - 2) * 0.72, 0.17, 0.8 + (Math.floor(i / 5) - 2) * 0.72], scale: [0.68, 0.03, 0.68] });
      addSpot("gang_gather", 0, 0.8, 0, "gang_hype");
      addSpot("gang_gather", -1.4, 1.2, -Math.PI * 0.3, "gang_hype");
      addSpot("work_desk", hw * 0.45, -hd * 0.25, 0, "work_type");
    } else if (type === "office") {
      for (const [dx, dz] of [[-hw * 0.48, -hd * 0.3], [hw * 0.48, -hd * 0.3], [-hw * 0.48, hd * 0.16], [hw * 0.48, hd * 0.16]]) {
        put("desk", dx, dz); solid(dx, dz, 1.8, 0.85, 0.78);
        put("ochair", dx + 0.95, dz + 0.95, { ry: 2.5, tint: 0x33383f });
        addSpot("work_desk", dx, dz + 0.75, Math.PI, "work_type");
      }
      for (const s of [-1, 0, 1]) put("rack", s * 0.76, -inZ0 + 0.45); solid(0, -inZ0 + 0.45, 2.3, 0.85, 2.2);
      put("watercooler", inX0 - 0.25, inZ0 - 0.6, { ry: -Math.PI / 2 }); put("filing", -inX0 + 0.34, inZ0 - 1.5, { ry: Math.PI / 2, tint: 0x6f767c }); solid(-inX0 + 0.34, inZ0 - 1.5, 0.62, 0.96, 1.35);
      put("copier", -inX0 + 0.36, inZ0 - 2.6, { ry: Math.PI / 2 }); plant(inX0 - 0.45, -inZ0 + 0.45); plant(-inX0 + 0.45, inZ0 - 0.45);
    } else if (type === "police_station") {
      const rx = -hw * 0.35, rz = -hd * 0.25;
      put("reception", rx, rz, { tint: 0x5a4632 }); solid(rx, rz + 0.1, 4.1, 0.6, 1.12);
      put("ochair", rx - 0.9, rz - 0.95, { ry: 0.3, tint: 0x23303f });
      // holding cell in the back right corner: bars on two sides, a bunk inside
      const cxB = hw * 0.36, czB = -hd * 0.18, dep = czB + inZ0, wid = inX0 - cxB;
      put("bars", cxB, (czB - inZ0) / 2, { ry: Math.PI / 2, s: [dep / 3.6, Math.min(1.1, (h - 0.3) / 2.54), 1] }); put("bars", (cxB + inX0) / 2, czB, { s: [wid / 3.6, Math.min(1.1, (h - 0.3) / 2.54), 1] });
      solid(cxB, (czB - inZ0) / 2, 0.12, dep, 2.6); solid((cxB + inX0) / 2, czB, wid, 0.12, 2.6);
      put("bunk", inX0 - 0.42, -inZ0 + 1.15, { ry: -Math.PI / 2 });
      for (let i = 0; i < 2; i++) put("locker", -inX0 + 0.27, hd * 0.06 + 0.4 + i * 1.02, { ry: Math.PI / 2, tint: 0x4a5a6c }); solid(-inX0 + 0.27, hd * 0.06 + 0.9, 0.54, 2.05, 1.97);
      put("board", rx, -inZ0 + 0.05, { y: 1.95 }); put("filing", rx + 1.75, -inZ0 + 0.33, { tint: 0x5a6058 }); plant(inX0 - 0.45, inZ0 - 0.45);
      for (const z of [0.12, 0.3]) put("bench", inX0 - 0.4, hd * z + 0.4, { ry: -Math.PI / 2, tint: 0xffffff, s: [0.8, 1, 1] });
      glowParts.push({ geo: boxGeo, color: 0x3b6ea8, pos: [rx, 2.95, -inZ0 + 0.05], scale: [2.6, 0.12, 0.05] });
      addSpot("police_duty", rx, -hd * 0.45, 0, "work_type");
      addSpot("police_duty", -hw * 0.10, hd * 0.15, Math.PI, "social_talk");
    } else if (type === "mall") { // atrium: fountain, four boutiques, seats and greenery, a snack corner
      put("fountain", 0, 0, { tint: 0xb8b0a2 }); solid(0, 0, 4.4, 4.4, 0.66);
      [[-hw * 0.66, -hd * 0.42, 0x8a2f2a], [hw * 0.66, -hd * 0.42, 0x2b4a78], [-hw * 0.66, hd * 0.32, 0x2f5f45], [hw * 0.66, hd * 0.32, 0x9a6a24]].forEach(([cx, cz, col]) => {
        put("boutique", cx, cz, { tint: col }); solid(cx - 0.9, cz, 2.0, 0.8, 1.05); solid(cx + 1.1, cz, 1.3, 0.5, 1.5);
        addSpot("shop_browse", cx, cz + 1.35, Math.PI, "social_talk");
      });
      const n = Math.floor((w * 0.42) / 2.42); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 2.42; put(i % 2 ? "bookshelf" : "wallshelf", x, -inZ0 + 0.24); } solid(0, -inZ0 + 0.22, n * 2.42, 0.44, 2.2);
      for (const s of [-1, 1]) {
        put("bench", s * 3.6, 0, { ry: s * Math.PI / 2 }); put("bench", s * hw * 0.3, hd * 0.6, { ry: Math.PI });
        put("planter", s * hw * 0.3, -hd * 0.55, { tint: 0x9a9184 }); solid(s * hw * 0.3, -hd * 0.55, 1.5, 1.5, 0.62); plant(s * 3.9, inZ0 - 0.6, 1.4);
        put("vending", s * (inX0 - 0.45), 0, { ry: -s * Math.PI / 2, tint: s > 0 ? 0x9c2c26 : 0x23508c }); solid(s * (inX0 - 0.45), 0, 0.85, 0.95, 1.9);
        const tx = s * hw * 0.34, tz = -hd * 0.12; put("dtable", tx, tz, { tint: 0x9a7a55 }); solid(tx, tz, 1.6, 0.9, 0.76); for (const e of [-1, 1]) put("chair", tx + e * 0.42, tz + e * 0.75, { ry: e > 0 ? Math.PI : 0, tint: 0x7a3f34 });
      }
    } else if (type === "gang_colony") { // open yard: fire drum, music, weights, sofas dragged outside
      put("firedrum", 0, 0); solid(0, 0, 0.6, 0.6, 0.9);
      put("boombox", -2.8, -2.2, { ry: 0.5, tint: 0x7a5a3a }); put("weights", 3.2, -2.5, { ry: -0.4 }); solid(3.2, -2.5, 1.2, 1.4, 0.5);
      put("sofa", -hw * 0.55, 0.6, { ry: 1.35, tint: 0x5a4a3c }); solid(-hw * 0.55, 0.6, 1.1, 2.6, 0.5); put("armchair", hw * 0.5, 1.0, { ry: -1.2, tint: 0x4a3a34 });
      put("drum", -inX0 + 0.5, -inZ0 + 0.5, { tint: 0x6a3a24 }); put("drum", -inX0 + 1.15, -inZ0 + 0.45, { tint: 0x2f5060 }); put("pallet", inX0 - 0.8, -inZ0 + 0.7, { ry: 0.2 }); put("pallet", inX0 - 0.8, -inZ0 + 0.7, { y: 0.31, ry: 0.1 });
      addSpot("gang_gather", -1.8,  1.2, -Math.PI * 0.35, "gang_hype");
      addSpot("gang_gather",  1.8,  1.2,  Math.PI * 0.35, "gang_hype");
      addSpot("gang_spar",    0.0, -2.2,  0,              "idle_guard");
    }

    // ================= 5. ARCHITECTURE: floor pattern, trim, windows, ceiling, columns, partitions, art =================
    {
      const inX = hw - t - 0.03; // interior face of E/W walls
      const inZ = hd - t - 0.03; // interior face of N/S walls
      const col2 = (c, k) => {
        const r = ((c >> 16) & 255) * k, g = ((c >> 8) & 255) * k, b = (c & 255) * k;
        return (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b);
      };
      if (type === "office") shellParts.push({ geo: boxGeo, k: K_CLOTH, color: 0x3a4450, pos: [0, 0.165, hd * 0.1], scale: [2.0, 0.012, d - 2.4] });
      // baseboards + crown molding along all 4 inside faces
      shellParts.push(
        { geo: boxGeo, color: pal.trim, pos: [0, 0.14, -inZ], scale: [w - 2 * t, 0.26, 0.08] },
        { geo: boxGeo, color: pal.trim, pos: [0, 0.14, inZ], scale: [w - 2 * t, 0.26, 0.08] },
        { geo: boxGeo, color: pal.trim, pos: [-inX, 0.14, 0], scale: [0.08, 0.26, d - 2 * t] },
        { geo: boxGeo, color: pal.trim, pos: [inX, 0.14, 0], scale: [0.08, 0.26, d - 2 * t] },
        { geo: boxGeo, color: pal.trim, pos: [0, h - 0.1, -inZ], scale: [w - 2 * t, 0.2, 0.12] },
        { geo: boxGeo, color: pal.trim, pos: [0, h - 0.1, inZ], scale: [w - 2 * t, 0.2, 0.12] },
        { geo: boxGeo, color: pal.trim, pos: [-inX, h - 0.1, 0], scale: [0.12, 0.2, d - 2 * t] },
        { geo: boxGeo, color: pal.trim, pos: [inX, h - 0.1, 0], scale: [0.12, 0.2, d - 2 * t] }
      );
      // windows with frame + sill + mullion + sky-glass on every wall that has no door
      if (type !== "gang_colony") {
        const winH = type === "mall" ? 2.2 : 1.35, winY = type === "mall" ? 1.9 : 1.55, winW = type === "mall" ? 3.2 : 1.7;
        const addWin = (side, off) => {
          const ns = side === "N" || side === "S";
          const sg = side === "S" || side === "E" ? 1 : -1;
          const inner = ns ? inZ : inX;
          const P = (a, y, b) => (ns ? [a, y, sg * b] : [sg * b, y, a]);
          const SZ = (a, y, b) => (ns ? [a, y, b] : [b, y, a]);
          const base = off;
          if (type === "house" && side === "E" && base > -1) return; // the kitchen hangs there
          if (type === "cyber_club" || (side === "N" && (type === "store" || type === "police_station" || (type === "mall" && Math.abs(base) < w * 0.25))) || (type === "store" && side === "W")) return; // fittings on that wall
          paneParts.push({ geo: boxGeo, color: 0x05070c, pos: P(base, winY, inner + 0.015), scale: SZ(winW, winH, 0.03) });
          shellParts.push(
            { geo: boxGeo, color: pal.trim, pos: P(base, winY + winH * 0.5 + 0.06, inner), scale: SZ(winW + 0.3, 0.12, 0.14) },
            { geo: boxGeo, color: pal.trim, pos: P(base, winY - winH * 0.5 - 0.06, inner), scale: SZ(winW + 0.4, 0.12, 0.2) },
            { geo: boxGeo, color: pal.trim, pos: P(base - winW * 0.5 - 0.06, winY, inner), scale: SZ(0.12, winH, 0.14) },
            { geo: boxGeo, color: pal.trim, pos: P(base + winW * 0.5 + 0.06, winY, inner), scale: SZ(0.12, winH, 0.14) },
            { geo: boxGeo, color: pal.trim, pos: P(base, winY, inner - 0.01), scale: SZ(0.07, winH, 0.12) },
            { geo: boxGeo, color: pal.trim, pos: P(base, winY, inner - 0.01), scale: SZ(winW, 0.06, 0.12) }
          );
          if (type === "house") { const yaw = side === "N" ? 0 : side === "S" ? Math.PI : side === "E" ? -Math.PI / 2 : Math.PI / 2, p = P(base, winY, inner - 0.02); put("curtain", p[0], p[2], { y: winY, ry: yaw, tint: 0x8a4a3c }); }
        };
        ["N", "S", "E", "W"].forEach((side) => {
          if (side === doorSide) return;
          const span = (side === "N" || side === "S") ? w : d;
          const n = Math.max(1, Math.floor((span - 2) / (winW + 2.6)));
          for (let k = 0; k < n; k++) addWin(side, (k - (n - 1) / 2) * (winW + 2.6));
        });
      }
      // ceiling: beams + light panels (glow)
      const ceilY = h - 0.28;
      if (type !== "gang_colony" && type !== "slum_shack") {
        for (let ix = -hw + 2.5; ix < hw - 1; ix += 3.5) shellParts.push({ geo: boxGeo, color: col2(pal.wall, 0.8), pos: [ix, ceilY, 0], scale: [0.22, 0.26, d - 0.9] });
        if (type === "office" || type === "police_station" || type === "mall") for (let ix = -hw + 4.25; ix < hw - 1; ix += 3.5) for (let iz = -hd + 2.2; iz < hd - 1; iz += 3.6) put("panel", ix, iz, { y: h - 0.04 });
      }
      // structural columns (mall / office / police)
      if (type === "mall" || type === "office" || type === "police_station") {
        const cx = hw * 0.5, cz = hd * 0.5;
        [[-cx, -cz], [cx, -cz], [-cx, cz], [cx, cz]].forEach(([x, z]) => {
          shellParts.push(
            { geo: boxGeo, color: col2(pal.wall, 0.92), pos: [x, h * 0.5, z], scale: [0.55, h, 0.55] },
            { geo: boxGeo, color: pal.trim, pos: [x, 0.2, z], scale: [0.75, 0.4, 0.75] },
            { geo: boxGeo, color: pal.trim, pos: [x, h - 0.25, z], scale: [0.75, 0.3, 0.75] }
          );
          addBoxCollider(x, z, 0.6, 0.6);
        });
      }
      // partition (stub) wall with open doorway + header: splits homes / offices / precincts into rooms
      if ((type === "house" && w >= 11) || ((type === "office" || type === "police_station") && d >= 9)) {
        if (type === "house") {
          const px = hw * 0.12, z0 = -inZ, z1 = -hd * 0.2;
          const len = z1 - z0;
          shellParts.push(
            { geo: boxGeo, color: pal.wall, pos: [px, h * 0.5, (z0 + z1) / 2], scale: [0.2, h, len] },
            { geo: boxGeo, color: pal.trim, pos: [px, h - 0.45, z1 + 1.2], scale: [0.26, 0.9, 2.4] },
            { geo: boxGeo, color: pal.trim, pos: [px, h * 0.5, z1 + 0.06], scale: [0.3, h, 0.14] }
          );
          addBoxCollider(px, (z0 + z1) / 2, 0.24, len);
        } else {
          const pz = type === "office" ? -hd * 0.62 : hd * 0.5, x0 = -inX, x1 = -hw * 0.3;
          const len = x1 - x0;
          shellParts.push(
            { geo: boxGeo, color: pal.wall, pos: [(x0 + x1) / 2, h * 0.5, pz], scale: [len, h, 0.2] },
            { geo: boxGeo, color: pal.trim, pos: [x1 + 1.2, h - 0.45, pz], scale: [2.4, 0.9, 0.26] },
            { geo: boxGeo, color: pal.trim, pos: [x1 + 0.06, h * 0.5, pz], scale: [0.14, h, 0.3] }
          );
          addBoxCollider((x0 + x1) / 2, pz, len, 0.24);
        }
      }
      // wall art / posters / signage (back wall = -Z), plus per-type extras
      if (doorSide !== "N") {
        if (type === "office") { for (const x of gaps) if (Math.abs(x) > 1.8) put("painting", x, -inZ + 0.03, { y: 2.1, tint: 0x3f5f78, s: 0.85 }); }
        else if (type === "cyber_club") put("nameboard", hw * 0.45, -inZ + 0.05, { y: 3.1, tint: 0x5a1f4a });
        else if (type === "mall") put("nameboard", 0, -inZ + 0.05, { y: 3.4, tint: pal.accent, s: [1.9, 1.7, 1] });
      }
      // type extras
      if (type === "cyber_club") {
        for (const [z, c] of [[0, 0x2a8aa0], [0.5, 0xa03060], [-0.5, 0x7040a0]]) glowParts.push({ geo: boxGeo, color: c, pos: [0, h - 0.4, hd * z], scale: [w - 1, 0.04, 0.06] });
      } else if (type === "slum_shack") {
        shellParts.push(
          { geo: boxGeo, color: 0x57534e, pos: [0, h - 0.3, 0], scale: [w - 0.9, 0.12, 0.14] },
          { geo: boxGeo, color: 0x57534e, pos: [0, h - 0.3, hd * 0.4], scale: [w - 0.9, 0.12, 0.14] }
        );
      }
    }

    const shellMesh = new THREE.Mesh(surfaceGeo(shellParts, pal.trim), shellMat);
    shellMesh.castShadow = true;
    shellMesh.receiveShadow = true;
    shellMesh.userData.disposeGeo = true;
    group.add(shellMesh);

    let roofMesh = null;
    if (roofParts.length > 0) {
      roofMesh = new THREE.Mesh(surfaceGeo(roofParts, -1, K_CONCRETE), shellMat);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      roofMesh.userData.disposeGeo = true;
      group.add(roofMesh);
    }

    const interiorGroup = new THREE.Group();
    const furnGeo = furn.build();
    if (furnGeo) interiorGroup.add(FurnList.mesh(furnGeo));
    if (paneParts.length) interiorGroup.add(new THREE.Mesh(mergeColoredParts(paneParts), paneMaterial()));
    if (glowParts.length > 0) {
      const gMesh = new THREE.Mesh(mergeColoredParts(glowParts), glowMat);
      gMesh.userData.disposeGeo = true;
      interiorGroup.add(gMesh);
    }
    if (art.length) { const m = posterMesh(art); m.userData.disposeGeo = false; interiorGroup.add(m); } // shared by every copy of the room
    group.add(interiorGroup);

    const meta = {
      type,
      keeper: storeKeeper,
      wx,
      wz,
      baseY,
      h,
      minX: wx - hw,
      maxX: wx + hw,
      minZ: wz - hd,
      maxZ: wz + hd,
      roofMesh,
      interiorMesh: interiorGroup,
    };

    return { group, colliders, activitySpots, meta };
  }
}

// deterministic RNG so a tower always generates the same floors
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TOWER_FLOOR_H = 4.2;

InteriorBuilder.buildEnterableTower = function ({
  worldX, worldZ, lx, lz, baseY, w = 14, d = 14, floors = 5, doorSide = "S", seed = 1,
}) {
  const FH = TOWER_FLOOR_H, TOP0 = 0.16, t = 0.42;
  const H = TOP0 + floors * FH;
  const rnd = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const fy = (k) => TOP0 + k * FH;
  const hw = w / 2, hd = d / 2;
  const wx = worldX + lx, wz = worldZ + lz;
  const facade = pick([0xb8aea0, 0xa8a29e, 0xa3a39c, 0xb0a99f, 0x9c958a]);
  const accent = pick([0x0ea5e9, 0xf59e0b, 0xe11d48, 0x22c55e, 0x8b5cf6]);
  const trim = 0x2c3036, inner = 0xe2ddd2;

  const shell = [], roof = [], panes = [], glow = [], F = Array.from({ length: floors }, () => new FurnList()), colliders = [], walls = [], decks = [], activitySpots = [];
  const B = (list, color, x, y, z, sx, sy, sz) => list.push({ geo: boxGeo, color, pos: [x, y, z], scale: [sx, sy, sz] });
  const C = (list, color, x, y, z, sx, sy, sz) => list.push({ geo: cylGeo, color, pos: [x, y, z], scale: [sx, sy, sz] });
  const addCollider = (cx, cz, sx, sz) =>
    colliders.push({ minX: wx + cx - sx / 2, maxX: wx + cx + sx / 2, minZ: wz + cz - sz / 2, maxZ: wz + cz + sz / 2, maxY: baseY + H + 2 });

  // ---- outer walls (full height, door only on the ground floor) + facade windows
  const doorW = 3.4, doorH = 3.3;
  const sides = ["N", "S", "E", "W"];
  sides.forEach((side) => {
    const ns = side === "N" || side === "S";
    const sg = side === "S" || side === "E" ? 1 : -1;
    const span = ns ? w : d;
    const off = (ns ? hd : hw) - t / 2;
    const P = (a, y) => (ns ? [a, y, sg * off] : [sg * off, y, a]);
    const S = (a, y, thick) => (ns ? [a, y, thick] : [thick, y, a]);
    if (side !== doorSide) {
      shell.push({ geo: boxGeo, color: facade, pos: P(0, H / 2), scale: S(span, H, t) });
      if (ns) addCollider(0, sg * off, span, t); else addCollider(sg * off, 0, t, span);
    } else {
      const seg = (span - doorW) / 2, so = doorW / 2 + seg / 2;
      shell.push(
        { geo: boxGeo, color: facade, pos: P(-so, H / 2), scale: S(seg, H, t) },
        { geo: boxGeo, color: facade, pos: P(so, H / 2), scale: S(seg, H, t) },
        { geo: boxGeo, color: facade, pos: P(0, (doorH + H) / 2), scale: S(doorW, H - doorH, t) },
        { geo: boxGeo, color: accent, pos: P(0, doorH + 0.28), scale: S(doorW + 1.0, 0.5, t + 0.5) },
        { geo: boxGeo, color: trim, pos: P(-doorW / 2, doorH / 2), scale: S(0.24, doorH, t + 0.2) },
        { geo: boxGeo, color: trim, pos: P(doorW / 2, doorH / 2), scale: S(0.24, doorH, t + 0.2) }
      );
      glow.push({ geo: boxGeo, color: 0xffe8b0, pos: P(0, doorH - 0.14), scale: S(doorW - 0.3, 0.16, t + 0.2) });
      if (ns) { addCollider(-so, sg * off, seg, t); addCollider(so, sg * off, seg, t); }
      else { addCollider(sg * off, -so, t, seg); addCollider(sg * off, so, t, seg); }
    }
    // floor bands + windows
    for (let k = 0; k < floors; k++) {
      if (k > 0) shell.push({ geo: boxGeo, color: trim, pos: P(0, fy(k) - 0.1), scale: S(span + 0.3, 0.22, t + 0.22) });
      const n = Math.max(1, Math.floor((span - 2) / 3.2));
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * 3.2;
        if (k === 0 && side === doorSide && Math.abs(a) < doorW / 2 + 1.4) continue;
        const y = fy(k) + 2.0;
        panes.push({ geo: boxGeo, color: rnd() < 0.62 ? pick([0xffc878, 0xffd9a0, 0xe8e2c8]) : 0x05070c, pos: P(a, y), scale: S(1.8, 1.7, t + 0.1) });
        shell.push(
          { geo: boxGeo, color: trim, pos: P(a, y - 0.92), scale: S(2.1, 0.12, t + 0.3) },
          { geo: boxGeo, color: trim, pos: P(a, y), scale: S(0.07, 1.7, t + 0.12) }
        );
      }
    }
  });

  // ---- ground slab + roof
  shell.push({ geo: boxGeo, k: K_TILE, color: 0xb0aaa0, pos: [0, TOP0 / 2, 0], scale: [w, TOP0, d] });
  B(roof, 0x374151, 0, H + 0.18, 0, w + 0.5, 0.36, d + 0.5);
  B(roof, 0x4b5563, 0, H + 0.62, hd - 0.15, w + 0.5, 0.9, 0.3);
  B(roof, 0x4b5563, 0, H + 0.62, -hd + 0.15, w + 0.5, 0.9, 0.3);
  B(roof, 0x4b5563, hw - 0.15, H + 0.62, 0, 0.3, 0.9, d);
  B(roof, 0x4b5563, -hw + 0.15, H + 0.62, 0, 0.3, 0.9, d);
  for (let i = 0; i < 2; i++) B(roof, 0x9ca3af, -hw * 0.3 + i * hw * 0.7, H + 1.0, hd * 0.2, 1.8, 1.2, 1.4);
  C(roof, 0x6b7280, hw * 0.4, H + 3.0, -hd * 0.3, 0.16, 5.2, 0.16);
  glow.push({ geo: boxGeo, color: 0xef4444, pos: [hw * 0.4, H + 5.7, -hd * 0.3], scale: [0.3, 0.3, 0.3] });

  // ---- stair core (switchback, columns A and B along the west wall)
  const colA = [-hw + 0.7, -hw + 2.9], colB = [-hw + 3.1, -hw + 5.3];
  const zs = -hd + 1.0, L = Math.min(9.4, d - 3.2), ze = zs + L;
  const coreX1 = -hw + 5.6;
  for (let j = 0; j < floors - 1; j++) {
    const col = j % 2 === 0 ? colA : colB;
    const up = j % 2 === 0; // A flights climb toward +z, B flights toward -z
    const y0 = fy(j), y1 = fy(j + 1);
    const cx = (col[0] + col[1]) / 2, cz = (zs + ze) / 2;
    decks.push({ cx: wx + cx, cz: wz + cz, halfW: 1.1, halfL: L / 2, y0: baseY + (up ? y0 : y1), y1: baseY + (up ? y1 : y0) });
    // open stair: thin treads + two pitched stringers + a pitched handrail with posts. (It used to be a solid wedge with
    // a full-height wall panel on each side, so from the lobby it looked like a wall hiding the stairs.)
    const n = 14, dz = L / n, dy = (y1 - y0) / n;
    for (let i = 0; i < n; i++) {
      const top = y0 + (i + 0.5) * dy;
      const zc = up ? zs + (i + 0.5) * dz : ze - (i + 0.5) * dz;
      B(shell, i % 2 ? 0x9ca3af : 0xb6bcc6, cx, top - 0.06, zc, 2.2, 0.12, dz + 0.02);
    }
    const run = Math.hypot(L, y1 - y0), pitch = (up ? -1 : 1) * Math.atan2(y1 - y0, L);
    const ym = (y0 + y1) / 2;
    for (const sx of [col[0] + 0.06, col[1] - 0.06]) {
      shell.push({ geo: boxGeo, color: 0x6b7280, pos: [sx, ym - 0.17, cz], rot: [pitch, 0, 0], scale: [0.1, 0.3, run] });
      shell.push({ geo: boxGeo, color: trim, pos: [sx, ym + 0.98, cz], rot: [pitch, 0, 0], scale: [0.06, 0.06, run] });
    }
    for (let i = 0; i <= n; i += 2) {
      const top = y0 + i * dy;
      const zc = up ? zs + i * dz : ze - i * dz;
      for (const sx of [col[0] + 0.06, col[1] - 0.06]) B(shell, trim, sx, top + 0.5, zc, 0.05, 1.0, 0.05);
    }
    // floor-number sign at the top of each flight
    glow.push({ geo: boxGeo, color: accent, pos: [cx, y1 + 1.6, up ? ze + 0.4 : zs - 0.4], scale: [1.2, 0.3, 0.06] });
  }

  // ---- floor slabs with the stair hole cut out
  const slabPiece = (k, x0, x1, z0, z1, shrinkZ = 0) => {
    if (x1 - x0 < 0.05 || z1 - z0 < 0.05) return;
    shell.push({ geo: boxGeo, k: k % 2 ? K_PLANK : K_TILE, color: k % 2 ? 0x9a7048 : 0xa8a49c, pos: [(x0 + x1) / 2, fy(k) - 0.15, (z0 + z1) / 2], scale: [x1 - x0, 0.3, z1 - z0] });
    B(shell, 0x9ca3af, (x0 + x1) / 2, fy(k) - 0.31, (z0 + z1) / 2, x1 - x0 - 0.1, 0.06, z1 - z0 - 0.1); // ceiling tint below
    decks.push({ cx: wx + (x0 + x1) / 2, cz: wz + (z0 + z1) / 2, halfW: (x1 - x0) / 2, halfL: (z1 - z0) / 2 - shrinkZ, y0: baseY + fy(k), y1: baseY + fy(k) });
  };
  for (let k = 1; k < floors; k++) {
    const col = (k - 1) % 2 === 0 ? colA : colB;
    const X0 = -hw + t, X1 = hw - t, Z0 = -hd + t, Z1 = hd - t;
    slabPiece(k, X0, col[0], Z0, Z1);
    slabPiece(k, col[1], X1, Z0, Z1);
    slabPiece(k, col[0], col[1], Z0, zs, 0.45);
    slabPiece(k, col[0], col[1], ze, Z1, 0.45);
  }

  // ---- floor interiors
  const mx0 = coreX1 + 0.3, mx1 = hw - t - 0.2, mz0 = -hd + t + 0.2, mz1 = hd - t - 0.2;
  const mcx = (mx0 + mx1) / 2, mcz = (mz0 + mz1) / 2;
  const part = (k, x0, z0, x1, z1, col = inner) => {
    const y = fy(k), h = FH - 0.3;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = Math.max(0.18, Math.abs(x1 - x0)), sz = Math.max(0.18, Math.abs(z1 - z0));
    B(shell, col, cx, y + h / 2, cz, sx, h, sz);
    walls.push({ cx: wx + cx, cz: wz + cz, halfW: sx / 2, halfL: sz / 2, minY: baseY + y - 0.3, maxY: baseY + y + h });
  };
  const put = (kind, k, x, z, o = {}) => F[k].add(kind, x, fy(k) + (o.y || 0), z, o);
  // furniture you bump into: a low wall on that floor only
  const block = (k, x, z, sx, sz, top) => walls.push({ cx: wx + x, cz: wz + z, halfW: sx / 2, halfL: sz / 2, minY: baseY + fy(k) - 0.1, maxY: baseY + fy(k) + top });
  const bed = (k, x, z) => { put("bed", k, x, z, { tint: pick([0x3f5a78, 0x7a3f3a, 0x5a6a48, 0x8a7350]) }); block(k, x, z, 2.0, 2.35, 0.55); };
  const YAW = [0, -Math.PI / 2, Math.PI, Math.PI / 2];
  const sofa = (k, x, z, rot = 0, col = 0x4b5a68) => { put("sofa", k, x, z, { ry: YAW[rot], tint: col }); block(k, x, z, rot % 2 ? 0.92 : 2.6, rot % 2 ? 2.6 : 0.92, 0.5); };
  const table = (k, x, z, sx = 1.6, sz = 0.9, col = 0x7a5232) => { put("dtable", k, x, z, { tint: col, s: [sx / 1.6, 1, sz / 0.9] }); block(k, x, z, sx, sz, 0.76); };
  const chair = (k, x, z, ry = 0) => put("chair", k, x, z, { ry, tint: 0x6a5a48 });
  const plant = (k, x, z) => put("plant", k, x, z, { ry: x + z, tint: 0x9a5a3c });
  const desk = (k, x, z) => { put("desk", k, x, z); block(k, x, z, 1.8, 0.85, 0.78); put("ochair", k, x + 0.15, z + 0.85, { ry: Math.PI + 0.3, tint: 0x33383f }); };
  const rug = (k, x, z, sx, sz, col) => put("rug", k, x, z, { tint: col, s: [sx / 3.7, 1, sz / 2.8] });
  const lights = (k) => {
    for (let ix = mx0 + 1.4; ix < mx1; ix += 3.4) for (let iz = mz0 + 1.6; iz < mz1; iz += 4.2)
      put("panel", k, ix, iz, { y: FH - 0.39 });
    put("panel", k, -hw + 3.0, hd - 2.5, { y: FH - 0.39 });
    // baseboards on the main walls
    B(shell, trim, mcx, fy(k) + 0.1, mz1 + 0.12, mx1 - mx0, 0.2, 0.08);
    B(shell, trim, mx1 + 0.08, fy(k) + 0.1, mcz, 0.08, 0.2, mz1 - mz0);
  };
  const lobbyCorner = (k) => { plant(k, -hw + 1.1, hd - 1.2); plant(k, -hw + 5.0, hd - 1.2); put("bench", k, -hw + 3.0, hd - 1.0, { ry: Math.PI }); };

  const themes = ["apartments", "office", "lounge", "apartments", "office"];
  for (let k = 0; k < floors; k++) {
    const y = fy(k);
    const theme = k === 0 ? "lobby" : k === floors - 1 && floors > 2 ? "penthouse" : pick(themes);
    lights(k);
    lobbyCorner(k);
    // wall art
    put("painting", k, 4.8, mz1 + 0.16, { y: 2.2, ry: Math.PI, tint: pick([0x4a6a78, 0x6a5a3a, 0x3f5f48]) });
    if (theme === "lobby") {
      put("reception", k, mcx + 1.0, mz0 + 2.0, { tint: 0x5a4632 }); block(k, mcx + 1.0, mz0 + 2.1, 4.1, 0.6, 1.12);
      put("filing", k, mcx + 2.4, mz0 + 0.3, { tint: 0x5a6058 }); put("watercooler", k, mcx - 1.2, mz0 + 0.2);
      rug(k, mcx + 1.4, mcz + 3.0, 5.4, 3.2, 0x3a4656);
      sofa(k, mcx - 0.2, mcz + 2.0, 0, 0x5a6670); sofa(k, mcx + 2.9, mcz + 2.0, 0, 0x5a6670);
      put("ctable", k, mcx + 1.4, mcz + 3.4); block(k, mcx + 1.4, mcz + 3.4, 1.4, 0.75, 0.45);
      put("lift", k, mx1 + 0.12, mcz, { ry: -Math.PI / 2 });
      addSpotOn(0, mcx + 1.0, mz0 + 1.15, 0, "work_desk");
    } else if (theme === "apartments") {
      const dzp = mcz;
      part(k, mx0, dzp, mcx - 1.3, dzp);
      part(k, mcx + 1.3, dzp, mx1, dzp);
      part(k, mcx, mz0, mcx, dzp - 1.6); // splits the north flat
      bed(k, mx0 + 1.6, mz0 + 1.7, 0);
      bed(k, mx1 - 1.8, mz0 + 1.7, 0);
      put("wardrobe", k, mcx - 0.42, mz0 + 2.6, { ry: -Math.PI / 2, tint: 0x6b4628 }); put("night", k, mx0 + 2.9, mz0 + 0.45); put("wardrobe", k, mcx + 0.42, mz0 + 2.6, { ry: Math.PI / 2, tint: 0x6b4628 });
      rug(k, mx0 + 1.6, mz0 + 2.0, 3.0, 3.4, 0x7f1d1d);
      rug(k, mx0 + 2.4, mz1 - 1.9, 3.4, 2.4, 0x3f4f3a); sofa(k, mx0 + 2.0, mz1 - 0.6, 2, pick([0x4b5a68, 0x6b4a3a, 0x4a5a44])); put("tv", k, mx0 + 0.9 + 0.2, dzp + 0.4, { s: [0.7, 1, 1] });
      
      put("ctable", k, mx0 + 2.0, mz1 - 2.0);
      put("kitchen", k, mx1 - 0.12, mcz + 2.0, { ry: -Math.PI / 2, tint: 0x8a9088 }); block(k, mx1 - 0.12, mcz + 2.0, 0.64, 2.6, 0.95); put("fridge", k, mx1 - 0.2, mcz + 3.85, { ry: -Math.PI / 2, tint: 0xc9cbca });
      table(k, mx1 - 2.4, mz1 - 1.3, 1.6, 0.9);
      chair(k, mx1 - 2.8, mz1 - 2.05); chair(k, mx1 - 2.0, mz1 - 2.05);
      plant(k, mx0 + 0.6, mz1 - 0.6);
    } else if (theme === "office") {
      for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
        const dx = mx0 + 1.4 + c * 2.35, dz = mz0 + 1.6 + r * 3.1;
        if (dx > mx1 - 0.9) continue;
        desk(k, dx, dz);
        shell.push({ geo: boxGeo, k: K_CLOTH, color: 0x66727c, pos: [dx, y + 0.7, dz - 0.85], scale: [2.2, 1.4, 0.07] }); block(k, dx, dz - 0.85, 2.2, 0.12, 1.4); // cubicle screen
      }
      // glass meeting room (SE corner)
      const gx = mx1 - 3.6, gz = mz1 - 3.8;
      part(k, gx, gz, gx, mz1);
      part(k, gx, gz, mx1 - 1.3, gz);
      table(k, mx1 - 1.9, mz1 - 1.9, 2.2, 1.1, 0x6a5a48);
      for (const e of [-1, 1]) for (const a of [-0.55, 0.55]) put("ochair", k, mx1 - 1.9 + a, mz1 - 1.9 + e * 0.95, { ry: e > 0 ? Math.PI : 0, tint: 0x33383f });
      put("copier", k, mx0 + 0.6, mz1 - 0.3, { ry: Math.PI }); put("watercooler", k, mx0 + 1.6, mz1 - 0.1, { ry: Math.PI }); put("filing", k, mx0 + 2.6, mz1 - 0.2, { ry: Math.PI, tint: 0x6f767c });
    } else if (theme === "lounge") {
      put("bar", k, mx1 - 1.35, mcz, { ry: -Math.PI / 2, tint: accent }); block(k, mx1 - 1.35, mcz, 0.8, 4.7, 1.16); put("backbar", k, mx1 + 0.05, mcz, { ry: -Math.PI / 2, tint: 0xc89a5a });
      for (let i = -2; i <= 2; i++) put("stool", k, mx1 - 2.25, mcz + i * 0.95, { tint: 0x5a2f2a });
      for (let i = 0; i < 3; i++) { table(k, mx0 + 1.5 + i * 2.2, mz0 + 2.0, 1.1, 0.9, 0x5a4632); chair(k, mx0 + 1.5 + i * 2.2, mz0 + 2.8, Math.PI); chair(k, mx0 + 1.5 + i * 2.2, mz0 + 1.2); }
      sofa(k, mx0 + 1.5, mz1 - 0.6, 2, 0x6b4a3a); sofa(k, mx0 + 4.3, mz1 - 0.6, 2, 0x6b4a3a);
      glow.push({ geo: boxGeo, color: 0xf0abfc, pos: [mcx, y + FH - 0.45, mz0 + 0.4], scale: [mx1 - mx0 - 1, 0.07, 0.07] });
      rug(k, mcx - 0.5, mcz + 0.5, 4.6, 3.6, 0x4a3448);
    } else if (theme === "penthouse") {
      rug(k, mcx, mcz, 5.5, 4.4, 0x5a2a34);
      sofa(k, mcx, mcz + 1.7, 2, 0x3a3734); sofa(k, mcx, mcz - 1.7, 0, 0x3a3734);
      put("ctable", k, mcx, mcz); block(k, mcx, mcz, 1.4, 0.75, 0.45);
      put("piano", k, mx1 - 1.2, mz0 + 1.5); block(k, mx1 - 1.2, mz0 + 1.4, 1.5, 1.8, 1.0);
      put("pool", k, mx0 + 1.6, mz1 - 1.3); block(k, mx0 + 1.6, mz1 - 1.3, 2.5, 1.4, 0.8);
      part(k, mx0, mz0 + 3.6, mx0 + 3.2, mz0 + 3.6);
      bed(k, mx0 + 1.6, mz0 + 1.6, 0);
      for (const e of [-0.5, 0.5]) put("pendant", k, mcx + e, mcz, { y: 2.6, tint: 0x2a2826 });
    }
  }
  function addSpotOn(k, sx, sz, yaw, kind) {
    activitySpots.push({ type: kind, buildingType: "tower", x: wx + sx, y: baseY + fy(k) + 0.0, z: wz + sz, yaw, anim: "work_type", occupiedBy: null });
  }

  const shellMesh = new THREE.Mesh(surfaceGeo(shell, trim), shellMat);
  shellMesh.castShadow = true; shellMesh.receiveShadow = true; shellMesh.userData.disposeGeo = true;
  const roofMesh = new THREE.Mesh(surfaceGeo(roof, -1, K_CONCRETE), shellMat);
  roofMesh.castShadow = true; roofMesh.receiveShadow = true; roofMesh.userData.disposeGeo = true;
  const group = new THREE.Group();
  group.position.set(lx, baseY, lz);
  group.add(shellMesh, roofMesh);
  const interiorGroup = new THREE.Group();
  const pMesh = new THREE.Mesh(mergeColoredParts(panes), paneMaterial()); pMesh.userData.disposeGeo = true; group.add(pMesh); // seen from the street too
  const gMesh = new THREE.Mesh(mergeColoredParts(glow), glowMat); gMesh.userData.disposeGeo = true;
  interiorGroup.add(gMesh);
  group.add(interiorGroup);

  const meta = {
    type: "tower", wx, wz, baseY, h: H, floors, floorH: FH, floor0: TOP0,
    minX: wx - hw, maxX: wx + hw, minZ: wz - hd, maxZ: wz + hd,
    roofMesh, interiorMesh: interiorGroup,
    // the windows are opaque, so a storey is furnished only when somebody comes near it (one per frame at most)
    furnish(px, py, pz) {
      const by = Math.max(Math.abs(px - wx) - hw, Math.abs(pz - wz) - hd) < 9; let made = false;
      for (let k = 0; k < floors; k++) {
        const on = by && Math.abs(py - baseY - fy(k)) < FH * 1.15, f = F[k];
        if (on && !f.mesh && !made) { made = true; const g = f.build(); if (g) { f.mesh = FurnList.mesh(g); f.mesh.userData.disposeGeo = true; interiorGroup.add(f.mesh); f.mesh.updateWorldMatrix(true, false); f.mesh.matrixAutoUpdate = false; // chunks are static: nobody else would place it
          } }
        if (f.mesh) f.mesh.visible = on;
      }
    },
  };
  return { group, colliders, activitySpots, walls, decks, meta };
};

/** An open-fronted shop (front +z): shell, stock, till. Two meshes; hide the second one from afar. */
InteriorBuilder.buildKiosk = function ({ w: W, d: D, h: T, wall, accent, kind }) {
  const L = [], f = new FurnList(), trim = 0x4a443e, y = 0.12, put = (k, x, z, o = {}) => f.add(k, x, o.y ?? y, z, o);
  const b = (color, x, yy, z, sx, sy, sz, k) => L.push({ geo: boxGeo, color, k, pos: [x, yy, z], scale: [sx, sy, sz] });
  b(0x9a9288, 0, y / 2, 0, W + 0.2, y, D + 0.2, K_TILE);
  b(wall, 0, T / 2, -D / 2, W, T, 0.2); for (const s of [-1, 1]) { b(wall, s * W / 2, T / 2, 0, 0.2, T, D); b(trim, s * (W / 2 - 0.1), T / 2 - 0.3, D / 2, 0.24, T - 0.6, 0.24); }
  b(0x8a857c, 0, T + 0.1, 0.1, W + 0.8, 0.2, D + 0.9, K_CONCRETE); b(trim, 0, T - 0.12, D / 2 + 0.02, W, 0.24, 0.2); b(trim, 0, 0.22, -D / 2 + 0.12, W, 0.2, 0.05);
  put("nameboard", 0, D / 2 + 0.16, { y: T - 0.2, tint: accent, s: [2.3, 1.35, 1] });
  const zb = -D / 2 + 0.32, zc = D / 2 - 0.9;
  if (kind === "bank" || kind === "hotel") { put("reception", 0, zc - 0.1, { tint: kind === "bank" ? 0x5a4632 : 0x6a4428, s: [1.3, 1, 1] }); put("filing", -2.4, zb, { tint: 0x5a6058 }); put("filing", 2.4, zb, { tint: 0x5a6058 }); put("painting", 0, -D / 2 + 0.13, { y: 2.0, tint: 0x4a6a78 }); put("plant", 1.2, zb); }
  else if (kind === "club") { put("bar", 0, zc, { tint: accent, s: [1.12, 1, 1] }); put("backbar", 0, zb - 0.05, { tint: accent }); put("speaker", -2.9, zb + 0.1); put("speaker", 2.9, zb + 0.1); }
  else { for (const s of [-1, 1]) put("wallshelf", s * 1.21, zb); put("counter", 1.36, zc); put("counter", -1.44, zc); if (kind === "gunshop" || kind === "dealer" || kind === "chop") { put("locker", -2.9, zb + 0.05, { tint: 0x4a5048 }); put("locker", 2.9, zb + 0.05, { tint: 0x4a5048 }); } else { put("cooler", -2.95, zb + 0.1, { tint: 0x9c2c26, s: [0.8, 1, 1] }); put("fridge", 2.95, zb + 0.1, { tint: 0xb8bcbc }); } }
  put("bulb", 0, 0.2, { y: T - 0.62 }); put("panel", 0, -0.6, { y: T - 0.05 });
  const g = new THREE.Group(), shell = new THREE.Mesh(surfaceGeo(L, trim), shellMat), stock = FurnList.mesh(f.build()); shell.castShadow = shell.receiveShadow = true; g.add(shell, stock); return { group: g, stock };
};
