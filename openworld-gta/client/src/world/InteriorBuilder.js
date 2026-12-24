import * as THREE from "three";
import { mergeColoredParts } from "../utils/GeometryMerger";

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);

const shellMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.84,
  metalness: 0.10,
});

const interiorMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.72,
  metalness: 0.14,
});

const glowMat = new THREE.MeshBasicMaterial({
  vertexColors: true,
  toneMapped: false,
});

const PALETTES = {
  mall:           { wall: 0xe2e8f0, floor: 0xf1f5f9, roof: 0x334155, accent: 0x0ea5e9, trim: 0x1e293b },
  office:         { wall: 0xcbd5e1, floor: 0x475569, roof: 0x1e293b, accent: 0x2563eb, trim: 0x0f172a },
  police_station: { wall: 0xdbeafe, floor: 0x64748b, roof: 0x1e3a8a, accent: 0x1d4ed8, trim: 0x1e293b },
  house:          { wall: 0xfef3c7, floor: 0x92400e, roof: 0x7c2d12, accent: 0xd97706, trim: 0x451a03 },
  gang_colony:    { wall: 0x57534e, floor: 0x292524, roof: 0x1c1917, accent: 0xdc2626, trim: 0x44403c },
  slum_shack:     { wall: 0x78716c, floor: 0x44403c, roof: 0x0284c7, accent: 0xea580c, trim: 0x292524 },
  store:          { wall: 0xeee6d6, floor: 0xcfc7b4, roof: 0x3f3f46, accent: 0x16a34a, trim: 0x27272a },
  cyber_club:     { wall: 0x18181b, floor: 0x09090b, roof: 0x1e1b4b, accent: 0xff007f, trim: 0x00f5ff },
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
    m = shellMat.clone();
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
  }) {
    const key = `${type}|${w}|${h}|${d}|${foundation}`;
    let tpl = TEMPLATES.get(key);
    if (tpl) {
      InteriorBuilder.templateStats.hits++;
    } else {
      InteriorBuilder.templateStats.misses++;
      const raw = InteriorBuilder._generateTemplate({ type, worldX: 0, worldZ: 0, lx: 0, lz: 0, baseY: 0, w, h, d, doorSide: "S", foundation });
      tpl = {
        type,
        shell: raw.group.children[0].geometry,
        roof: raw.meta.roofMesh ? raw.meta.roofMesh.geometry : null,
        inner: raw.meta.interiorMesh.children.map((m) => ({ geo: m.geometry, mat: m.material })),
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
    shellMesh.castShadow = true;
    shellMesh.receiveShadow = true;
    group.add(shellMesh);

    let roofMesh = null;
    if (tpl.roof) {
      roofMesh = new THREE.Mesh(tpl.roof, mat);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      group.add(roofMesh);
    }

    const interiorGroup = new THREE.Group();
    for (const part of tpl.inner) interiorGroup.add(new THREE.Mesh(part.geo, part.mat));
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
  }) {
    const pal = palette ? { ...(PALETTES[type] || PALETTES.house), ...palette } : (PALETTES[type] || PALETTES.house);
    const group = new THREE.Group();
    group.position.set(lx, baseY, lz);

    const shellParts = [];
    const roofParts = [];
    const furnParts = [];
    const glowParts = [];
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
      shellParts.push({ geo: boxGeo, color: pal.trim, pos: [0, -foundation / 2, 0], scale: [w, foundation, d] });
    }

    // 1. FLOOR SLAB + BASEBOARD TRIM
    shellParts.push({
      geo: boxGeo,
      color: pal.floor,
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
      const glass = type === "cyber_club" || type === "cyber_office" ? 0x0e2a4a : 0x2a5478;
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
            { geo: boxGeo, color: glass, pos: P(a, winY), scale: S(winW, winH, 0.09) },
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

    // 4. RICH FURNITURE & DETAILED PROPS PER BUILDING TYPE
    let storeKeeper = null;
    if (type === "store") {
      // Shop layout is authored with the door on +z, then rotated to the real door side.
      const E = doorSide === "E" || doorSide === "W";
      const wS = E ? d : w, dS = E ? w : d; // room size in the door-on-+z frame
      const hwS = wS / 2, hdS = dS / 2;
      const P = (x, z) => doorSide === "S" ? [x, z] : doorSide === "N" ? [-x, -z] : doorSide === "E" ? [z, -x] : [-z, x];
      const bx = (color, x, y, z, sx, sy, sz, bucket = furnParts) => {
        const [px, pz] = P(x, z);
        bucket.push({ geo: boxGeo, color, pos: [px, y, pz], scale: E ? [sz, sy, sx] : [sx, sy, sz] });
      };
      const goods = [0xef4444, 0xfacc15, 0x22c55e, 0x3b82f6, 0xf97316, 0xa855f7, 0xf8fafc];
      // back-wall shelving with stocked rows
      for (let row = 0; row < 4; row++) {
        bx(0x6b4423, 0, 0.55 + row * 0.5, -hdS + 0.4, wS - 1.8, 0.05, 0.5);
        for (let k = 0; k < Math.floor((wS - 2.2) / 0.5); k++) bx(goods[(k + row * 2) % goods.length], -hwS + 1.3 + k * 0.5, 0.55 + row * 0.5 + 0.17, -hdS + 0.4, 0.36, 0.28 + ((k * 3 + row) % 3) * 0.05, 0.34);
      }
      bx(0x6b4423, 0, 1.05, -hdS + 0.2, wS - 1.6, 2.1, 0.08);
      // double-sided gondola aisles
      for (const gz of [-hdS * 0.25, hdS * 0.05]) {
        bx(0x9ca3af, -hwS * 0.35, 0.6, gz, wS * 0.42, 1.2, 0.7);
        for (let k = 0; k < 8; k++) { bx(goods[(k + 2) % goods.length], -hwS * 0.35 - wS * 0.19 + k * (wS * 0.38 / 7), 1.3, gz - 0.2, 0.36, 0.3, 0.26); bx(goods[(k + 4) % goods.length], -hwS * 0.35 - wS * 0.19 + k * (wS * 0.38 / 7), 1.3, gz + 0.2, 0.36, 0.3, 0.26); }
      }
      // fridge cabinets on the left wall
      for (let k = 0; k < 3; k++) {
        bx(0xe5e7eb, -hwS + 0.45, 1.0, -hdS * 0.1 + k * 1.1 + 0.9, 0.7, 2.0, 1.0);
        bx(0x7dd3fc, -hwS + 0.82, 1.1, -hdS * 0.1 + k * 1.1 + 0.9, 0.04, 1.5, 0.8, glowParts);
      }
      // counter + till to the right of the door, seller stands behind it
      const cx0 = Math.min(hwS - 1.5, 3.2), cz0 = hdS * 0.35;
      bx(0x5b3a1e, cx0, 0.52, cz0, 2.6, 1.04, 0.8);
      bx(0xd6c7a1, cx0, 1.07, cz0, 2.8, 0.08, 0.95);
      bx(0x20252b, cx0 + 0.7, 1.28, cz0, 0.5, 0.32, 0.4);
      bx(0xfacc15, cx0 - 0.6, 1.2, cz0 + 0.1, 0.3, 0.2, 0.3);
      bx(0xef4444, cx0 - 0.1, 1.2, cz0 + 0.1, 0.3, 0.2, 0.3);
      bx(pal.accent, cx0, 2.6, -hdS + 0.1, 2.8, 0.35, 0.08, glowParts); // sign strip on back wall
      glowParts.push({ geo: boxGeo, color: 0xfff1c2, pos: [...P(0, 0).slice(0, 1), h - 0.12, P(0, 0)[1]], scale: [wS - 2, 0.05, 0.4] });
      const [kx, kz] = P(cx0, cz0 - 1.0);
      storeKeeper = { x: wx + kx, z: wz + kz, counter: { cx: wx + P(cx0, cz0)[0], cz: wz + P(cx0, cz0)[1], hx: E ? 0.5 : 1.45, hz: E ? 1.45 : 0.5 } };
    } else if (type === "house") {
      // Cozy Living Room Rug + L-Shaped Sofa + Coffee Table + Wall-Mounted Glowing TV
      furnParts.push(
        { geo: boxGeo, color: 0x991b1b, pos: [-hw * 0.35, 0.18, -hd * 0.1], scale: [3.6, 0.04, 2.8] },
        // Sofa base + backrest + side arm
        { geo: boxGeo, color: 0x334155, pos: [-hw * 0.35, 0.42, -hd * 0.36], scale: [2.8, 0.48, 0.95] },
        { geo: boxGeo, color: 0x1e293b, pos: [-hw * 0.35, 0.78, -hd * 0.46], scale: [2.8, 0.56, 0.24] },
        // Wooden coffee table
        { geo: boxGeo, color: 0x78350f, pos: [-hw * 0.35, 0.38, -hd * 0.02], scale: [1.5, 0.12, 0.85] },
        // TV Stand + Flatscreen TV
        { geo: boxGeo, color: 0x1e293b, pos: [-hw * 0.35, 0.45, hd * 0.25], scale: [2.0, 0.55, 0.48] },
        { geo: boxGeo, color: 0x09090b, pos: [-hw * 0.35, 1.25, hd * 0.26], scale: [1.85, 1.05, 0.12] },
        // Bedroom Area: Double Bed + White Pillows + Nightstand
        { geo: boxGeo, color: 0x451a03, pos: [hw * 0.46, 0.36, -hd * 0.36], scale: [2.3, 0.42, 2.6] },
        { geo: boxGeo, color: 0x2563eb, pos: [hw * 0.46, 0.62, -hd * 0.32], scale: [2.15, 0.22, 2.2] },
        { geo: boxGeo, color: 0xf8fafc, pos: [hw * 0.32, 0.78, -hd * 0.54], scale: [0.75, 0.18, 0.45] },
        { geo: boxGeo, color: 0xf8fafc, pos: [hw * 0.60, 0.78, -hd * 0.54], scale: [0.75, 0.18, 0.45] },
        // Kitchen Counter + Fridge
        { geo: boxGeo, color: 0xe2e8f0, pos: [hw * 0.62, 0.55, hd * 0.26], scale: [1.8, 0.92, 0.85] },
        { geo: boxGeo, color: 0xcbd5e1, pos: [hw * 0.82, 1.15, hd * 0.26], scale: [0.85, 2.0, 0.85] }
      );
      glowParts.push(
        { geo: boxGeo, color: 0x38bdf8, pos: [-hw * 0.35, 1.25, hd * 0.19], scale: [1.68, 0.88, 0.04] },
        { geo: boxGeo, color: 0xffe8b0, pos: [0, h - 0.18, 0], scale: [2.2, 0.08, 0.45] }
      );
      addSpot("home_chill", -hw * 0.35, -hd * 0.12, 0, "social_talk");
      addSpot("work_desk", hw * 0.50, hd * 0.10, Math.PI, "work_type");
    } else if (type === "slum_shack") {
      // Gritty Favela Shack: Floor Mattress, Milk-Crate Table, CRT TV, Plastic Drums & Hanging Bulb
      furnParts.push(
        { geo: boxGeo, color: 0x64748b, pos: [-hw * 0.38, 0.24, -hd * 0.32], scale: [1.9, 0.22, 2.2] },
        { geo: boxGeo, color: 0xb91c1c, pos: [-hw * 0.38, 0.38, -hd * 0.28], scale: [1.7, 0.10, 1.6] },
        { geo: boxGeo, color: 0x78350f, pos: [hw * 0.36, 0.42, -hd * 0.25], scale: [1.3, 0.68, 0.9] },
        { geo: boxGeo, color: 0x1e293b, pos: [hw * 0.36, 1.02, -hd * 0.25], scale: [0.75, 0.62, 0.65] },
        { geo: cylGeo, color: 0x0284c7, pos: [hw * 0.58, 0.55, hd * 0.25], scale: [0.65, 0.95, 0.65] }
      );
      glowParts.push(
        { geo: boxGeo, color: 0x94a3b8, pos: [hw * 0.36, 1.02, -hd * 0.25 + 0.34], scale: [0.58, 0.44, 0.04] },
        { geo: boxGeo, color: 0xfdba74, pos: [0, h - 0.25, 0], scale: [0.35, 0.35, 0.35] }
      );
      addSpot("home_chill", 0, -0.4, 0, "social_talk");
    } else if (type === "cyber_club") {
      // Cyberpunk Neon Nightclub / Arcade Bar: Glowing Bar Counter, DJ Booth, Arcade Cabinets & Dance Floor
      furnParts.push(
        // Bar Counter + Stools
        { geo: boxGeo, color: 0x1e1b4b, pos: [-hw * 0.45, 0.62, -hd * 0.45], scale: [4.8, 1.08, 0.95] },
        { geo: cylGeo, color: 0x334155, pos: [-hw * 0.62, 0.42, -hd * 0.22], scale: [0.42, 0.72, 0.42] },
        { geo: cylGeo, color: 0x334155, pos: [-hw * 0.45, 0.42, -hd * 0.22], scale: [0.42, 0.72, 0.42] },
        { geo: cylGeo, color: 0x334155, pos: [-hw * 0.28, 0.42, -hd * 0.22], scale: [0.42, 0.72, 0.42] },
        // DJ Stage & Deck
        { geo: boxGeo, color: 0x0f172a, pos: [hw * 0.45, 0.65, -hd * 0.48], scale: [3.2, 1.15, 1.4] },
        // 2 Neon Arcade Machines on East wall
        { geo: boxGeo, color: 0x1e293b, pos: [hw * 0.74, 1.05, 0.8], scale: [0.85, 1.95, 0.9] },
        { geo: boxGeo, color: 0x1e293b, pos: [hw * 0.74, 1.05, 2.2], scale: [0.85, 1.95, 0.9] }
      );
      glowParts.push(
        // Neon Dance Floor Grid + Bar Strip + DJ Equalizer + Arcade Screens
        { geo: boxGeo, color: 0xff007f, pos: [0, 0.17, 0.8], scale: [3.6, 0.04, 3.6] },
        { geo: boxGeo, color: 0x00f5ff, pos: [-hw * 0.45, 1.18, -hd * 0.45], scale: [4.85, 0.10, 1.0] },
        { geo: boxGeo, color: 0xbc13fe, pos: [hw * 0.45, 1.45, -hd * 0.42], scale: [2.8, 0.55, 0.12] },
        { geo: boxGeo, color: 0x39ff14, pos: [hw * 0.68, 1.35, 0.8], scale: [0.06, 0.62, 0.68] },
        { geo: boxGeo, color: 0x00f5ff, pos: [hw * 0.68, 1.35, 2.2], scale: [0.06, 0.62, 0.68] }
      );
      addSpot("gang_gather", 0, 0.8, 0, "gang_hype");
      addSpot("gang_gather", -1.4, 1.2, -Math.PI * 0.3, "gang_hype");
      addSpot("work_desk", hw * 0.45, -hd * 0.25, 0, "work_type");
    } else if (type === "office") {
      // Corporate Office: 4 Dual-Monitor Workstations + Server Rack + Glass Conference Table
      const desks = [
        [-hw * 0.48, -hd * 0.36],
        [ hw * 0.48, -hd * 0.36],
        [-hw * 0.48,  hd * 0.12],
        [ hw * 0.48,  hd * 0.12],
      ];
      desks.forEach(([dx, dz]) => {
        furnParts.push(
          { geo: boxGeo, color: 0x334155, pos: [dx, 0.46, dz], scale: [2.4, 0.78, 1.0] },
          { geo: boxGeo, color: 0x0f172a, pos: [dx - 0.45, 1.08, dz - 0.25], scale: [0.75, 0.48, 0.08] },
          { geo: boxGeo, color: 0x0f172a, pos: [dx + 0.45, 1.08, dz - 0.25], scale: [0.75, 0.48, 0.08] },
          { geo: boxGeo, color: 0x1e293b, pos: [dx, 0.52, dz + 0.85], scale: [0.65, 0.85, 0.65] }
        );
        glowParts.push(
          { geo: boxGeo, color: 0x38bdf8, pos: [dx - 0.45, 1.08, dz - 0.20], scale: [0.65, 0.38, 0.03] },
          { geo: boxGeo, color: 0x60a5fa, pos: [dx + 0.45, 1.08, dz - 0.20], scale: [0.65, 0.38, 0.03] }
        );
        addSpot("work_desk", dx, dz + 0.75, Math.PI, "work_type");
      });
      // Blinking Server Rack on Back Wall
      furnParts.push({ geo: boxGeo, color: 0x09090b, pos: [0, 1.25, -hd * 0.75], scale: [1.4, 2.3, 0.85] });
      glowParts.push(
        { geo: boxGeo, color: 0x22c55e, pos: [0, 1.7, -hd * 0.75 + 0.44], scale: [1.1, 0.12, 0.04] },
        { geo: boxGeo, color: 0x38bdf8, pos: [0, 1.2, -hd * 0.75 + 0.44], scale: [1.1, 0.12, 0.04] }
      );
    } else if (type === "police_station") {
      // Precinct Reception Desk + Holding Jail Cell with Iron Bars + Wanted Board
      furnParts.push(
        { geo: boxGeo, color: 0x1e3a8a, pos: [-hw * 0.35, 0.58, -hd * 0.25], scale: [4.2, 1.0, 1.1] },
        { geo: boxGeo, color: 0x0f172a, pos: [-hw * 0.35, 1.32, -hd * 0.25], scale: [0.9, 0.55, 0.10] },
        // Holding Cell Bench & Iron Bars on East Side
        { geo: boxGeo, color: 0x475569, pos: [hw * 0.55, 0.42, -hd * 0.42], scale: [2.4, 0.55, 0.75] }
      );
      for (let b = -1.6; b <= 1.6; b += 0.45) {
        furnParts.push({ geo: cylGeo, color: 0x94a3b8, pos: [hw * 0.18, h * 0.48, -hd * 0.25 + b], scale: [0.08, h * 0.9, 0.08] });
      }
      glowParts.push(
        { geo: boxGeo, color: 0x3b82f6, pos: [-hw * 0.35, 1.32, -hd * 0.19], scale: [0.78, 0.44, 0.04] },
        { geo: boxGeo, color: 0xef4444, pos: [0, h - 0.22, -hd * 0.72], scale: [3.2, 0.16, 0.16] }
      );
      addSpot("police_duty", -hw * 0.35, -hd * 0.45, 0, "work_type");
      addSpot("police_duty", -hw * 0.10, hd * 0.15, Math.PI, "social_talk");
    } else if (type === "mall") {
      // Grand Mall Atrium: Central Fountain, 4 Boutique Shop Counters & Food Court Tables
      furnParts.push(
        { geo: cylGeo, color: 0x94a3b8, pos: [0, 0.42, 0], scale: [4.8, 0.65, 4.8] },
        { geo: cylGeo, color: 0x0ea5e9, pos: [0, 0.62, 0], scale: [4.2, 0.35, 4.2] }
      );
      const counters = [
        [-hw * 0.66, -hd * 0.42, 0xef4444],
        [ hw * 0.66, -hd * 0.42, 0x3b82f6],
        [-hw * 0.66,  hd * 0.32, 0x10b981],
        [ hw * 0.66,  hd * 0.32, 0xf59e0b],
      ];
      counters.forEach(([cx, cz, col]) => {
        furnParts.push(
          { geo: boxGeo, color: 0x1e293b, pos: [cx, 0.56, cz], scale: [3.8, 0.95, 1.2] },
          { geo: boxGeo, color: col, pos: [cx, 2.8, cz - 0.5], scale: [3.8, 0.55, 0.25] }
        );
        glowParts.push({ geo: boxGeo, color: col, pos: [cx, 2.8, cz - 0.32], scale: [3.2, 0.32, 0.08] });
        addSpot("shop_browse", cx, cz + 1.35, Math.PI, "social_talk");
      });
    } else if (type === "gang_colony") {
      // Open-Air Gang Compound: Glowing Campfire Barrel, Boombox, Weight Bench & Crates
      furnParts.push(
        { geo: cylGeo, color: 0x27272a, pos: [0, 0.58, 0], scale: [0.85, 1.0, 0.85] },
        { geo: boxGeo, color: 0x18181b, pos: [-2.8, 0.42, -2.2], scale: [1.4, 0.62, 0.55] },
        { geo: boxGeo, color: 0x78350f, pos: [3.2, 0.65, -2.5], scale: [1.6, 1.15, 1.6] }
      );
      glowParts.push(
        { geo: cylGeo, color: 0xf97316, pos: [0, 1.15, 0], scale: [0.62, 0.55, 0.62] },
        { geo: boxGeo, color: 0xef4444, pos: [-2.8, 0.45, -1.9], scale: [1.0, 0.28, 0.06] }
      );
      addSpot("gang_gather", -1.8,  1.2, -Math.PI * 0.35, "gang_hype");
      addSpot("gang_gather",  1.8,  1.2,  Math.PI * 0.35, "gang_hype");
      addSpot("gang_spar",    0.0, -2.2,  0,              "idle_guard");
    }

    // ================= 5. ARCHITECTURE: floor pattern, trim, windows, ceiling, columns, partitions, art =================
    {
      const inX = hw - t - 0.03; // interior face of E/W walls
      const inZ = hd - t - 0.03; // interior face of N/S walls
      const pattern = (type === "house" || type === "slum_shack") ? "plank" : "tile";
      const col2 = (c, k) => {
        const r = ((c >> 16) & 255) * k, g = ((c >> 8) & 255) * k, b = (c & 255) * k;
        return (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b);
      };
      // floor pattern (thin overlays just above the slab)
      if (type !== "gang_colony") {
        if (pattern === "tile") {
          const step = type === "mall" ? 3 : 2;
          for (let ix = -hw + step; ix < hw - 0.5; ix += step) shellParts.push({ geo: boxGeo, color: col2(pal.floor, 0.78), pos: [ix, 0.165, 0], scale: [0.07, 0.01, d - 0.9] });
          for (let iz = -hd + step; iz < hd - 0.5; iz += step) shellParts.push({ geo: boxGeo, color: col2(pal.floor, 0.78), pos: [0, 0.165, iz], scale: [w - 0.9, 0.01, 0.07] });
          if (type === "mall" || type === "office") shellParts.push({ geo: boxGeo, color: pal.accent, pos: [0, 0.17, 0], scale: [w - 1.6, 0.008, 0.5] });
        } else {
          for (let iz = -hd + 0.7; iz < hd - 0.5; iz += 0.7) shellParts.push({ geo: boxGeo, color: col2(pal.floor, iz % 1.4 > 0.7 ? 0.82 : 0.9), pos: [0, 0.165, iz], scale: [w - 0.9, 0.01, 0.04] });
        }
      }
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
          glowParts.push({ geo: boxGeo, color: 0x8ec5ee, pos: P(base, winY, inner + 0.015), scale: SZ(winW, winH, 0.03) });
          shellParts.push(
            { geo: boxGeo, color: pal.trim, pos: P(base, winY + winH * 0.5 + 0.06, inner), scale: SZ(winW + 0.3, 0.12, 0.14) },
            { geo: boxGeo, color: pal.trim, pos: P(base, winY - winH * 0.5 - 0.06, inner), scale: SZ(winW + 0.4, 0.12, 0.2) },
            { geo: boxGeo, color: pal.trim, pos: P(base - winW * 0.5 - 0.06, winY, inner), scale: SZ(0.12, winH, 0.14) },
            { geo: boxGeo, color: pal.trim, pos: P(base + winW * 0.5 + 0.06, winY, inner), scale: SZ(0.12, winH, 0.14) },
            { geo: boxGeo, color: pal.trim, pos: P(base, winY, inner - 0.01), scale: SZ(0.07, winH, 0.12) },
            { geo: boxGeo, color: pal.trim, pos: P(base, winY, inner - 0.01), scale: SZ(winW, 0.06, 0.12) }
          );
          // curtains for homes
          if (type === "house") {
            shellParts.push(
              { geo: boxGeo, color: 0xb91c1c, pos: P(base - winW * 0.5 - 0.3, winY, inner - 0.04), scale: SZ(0.42, winH + 0.3, 0.1) },
              { geo: boxGeo, color: 0xb91c1c, pos: P(base + winW * 0.5 + 0.3, winY, inner - 0.04), scale: SZ(0.42, winH + 0.3, 0.1) }
            );
          }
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
        if (type !== "cyber_club") {
          for (let ix = -hw + 2.5; ix < hw - 1; ix += 3.5) for (let iz = -hd + 2.2; iz < hd - 1; iz += 3.6) glowParts.push({ geo: boxGeo, color: type === "house" ? 0xfff0c8 : 0xf4f9ff, pos: [ix + 1.75 > hw ? ix : ix, h - 0.17, iz], scale: [1.1, 0.05, 0.5] });
        }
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
      const art = (x, y, wd, ht, c1, c2) => {
        shellParts.push({ geo: boxGeo, color: pal.trim, pos: [x, y, -inZ + 0.03], scale: [wd + 0.14, ht + 0.14, 0.06] });
        glowParts.push({ geo: boxGeo, color: c1, pos: [x, y, -inZ + 0.075], scale: [wd, ht, 0.02] });
        glowParts.push({ geo: boxGeo, color: c2, pos: [x, y - ht * 0.18, -inZ + 0.09], scale: [wd * 0.7, ht * 0.35, 0.02] });
      };
      if (doorSide !== "N") {
        if (type === "house") { art(-hw * 0.5, 2.05, 1.3, 0.9, 0xd9a05b, 0x3b6e8f); art(hw * 0.25, 2.05, 0.8, 1.0, 0x9ca3af, 0xf59e0b); }
        else if (type === "office") { art(-hw * 0.55, 2.4, 1.8, 1.0, 0xe5e7eb, 0x2563eb); art(hw * 0.55, 2.4, 1.8, 1.0, 0xe5e7eb, 0x16a34a); }
        else if (type === "police_station") { art(hw * 0.1, 2.4, 1.6, 1.0, 0xfef3c7, 0xdc2626); }
        else if (type === "cyber_club") { art(0, 2.3, 3.2, 1.3, 0x111827, 0xff007f); }
        else if (type === "mall") { art(0, 3.3, 5.5, 1.0, 0x0ea5e9, 0xffffff); }
      }
      // type extras
      if (type === "house") {
        furnParts.push(
          { geo: boxGeo, color: 0x78350f, pos: [-hw * 0.82, 1.1, -inZ + 0.25], scale: [0.5, 2.1, 0.9] }, // bookshelf
          { geo: boxGeo, color: 0x1e3a8a, pos: [-hw * 0.82, 1.5, -inZ + 0.25], scale: [0.45, 0.14, 0.8] },
          { geo: boxGeo, color: 0x166534, pos: [-hw * 0.82, 0.85, -inZ + 0.25], scale: [0.45, 0.14, 0.8] },
          { geo: cylGeo, color: 0x7c2d12, pos: [-inX + 0.5, 0.25, inZ - 0.5], scale: [0.5, 0.5, 0.5] }, // plant pot
          { geo: boxGeo, color: 0x15803d, pos: [-inX + 0.5, 0.75, inZ - 0.5], scale: [0.55, 0.65, 0.55] }
        );
      } else if (type === "office") {
        furnParts.push(
          { geo: cylGeo, color: 0x38bdf8, pos: [inX - 0.5, 0.55, inZ - 0.5], scale: [0.4, 1.1, 0.4] }, // water cooler
          { geo: boxGeo, color: 0x475569, pos: [-inX + 0.45, 0.5, inZ - 1.5], scale: [0.6, 1.0, 1.2] }, // filing
          { geo: cylGeo, color: 0x7c2d12, pos: [inX - 0.5, 0.25, -inZ + 0.5], scale: [0.5, 0.5, 0.5] },
          { geo: boxGeo, color: 0x15803d, pos: [inX - 0.5, 0.75, -inZ + 0.5], scale: [0.55, 0.65, 0.55] }
        );
      } else if (type === "police_station") {
        furnParts.push(
          { geo: boxGeo, color: 0x334155, pos: [-inX + 0.35, 1.0, hd * 0.1], scale: [0.55, 2.0, 0.55] }, // lockers
          { geo: boxGeo, color: 0x334155, pos: [-inX + 0.35, 1.0, hd * 0.1 + 0.6], scale: [0.55, 2.0, 0.55] },
          { geo: boxGeo, color: 0x334155, pos: [-inX + 0.35, 1.0, hd * 0.1 + 1.2], scale: [0.55, 2.0, 0.55] },
          { geo: boxGeo, color: 0x78350f, pos: [hw * 0.1, 1.9, -inZ + 0.1], scale: [2.6, 1.3, 0.08] } // evidence board
        );
        glowParts.push({ geo: boxGeo, color: 0xef4444, pos: [hw * 0.1, 2.0, -inZ + 0.16], scale: [1.4, 0.04, 0.02] });
      } else if (type === "cyber_club") {
        furnParts.push(
          { geo: boxGeo, color: 0x0b0b12, pos: [-inX + 0.45, 1.1, -hd * 0.1], scale: [0.8, 2.2, 0.8] }, // speakers
          { geo: boxGeo, color: 0x0b0b12, pos: [inX - 0.45, 1.1, -hd * 0.1], scale: [0.8, 2.2, 0.8] }
        );
        glowParts.push(
          { geo: boxGeo, color: 0x00f5ff, pos: [0, h - 0.4, 0], scale: [w - 1, 0.05, 0.1] },
          { geo: boxGeo, color: 0xff007f, pos: [0, h - 0.4, hd * 0.5], scale: [w - 1, 0.05, 0.1] },
          { geo: boxGeo, color: 0xbc13fe, pos: [0, h - 0.4, -hd * 0.5], scale: [w - 1, 0.05, 0.1] }
        );
        for (let z of [hd * 0.2, hd * 0.55]) furnParts.push(
          { geo: boxGeo, color: 0x4c1d95, pos: [-inX + 0.55, 0.4, z], scale: [0.9, 0.8, 1.6] }
        );
      } else if (type === "mall") {
        for (const [x, z] of [[-hw * 0.3, hd * 0.55], [hw * 0.3, hd * 0.55]]) {
          furnParts.push(
            { geo: boxGeo, color: 0x92400e, pos: [x, 0.3, z], scale: [2.0, 0.12, 0.6] },
            { geo: boxGeo, color: 0x1e293b, pos: [x, 0.15, z], scale: [1.8, 0.3, 0.5] }
          );
        }
        for (const [x, z] of [[-hw * 0.3, -hd * 0.6], [hw * 0.3, -hd * 0.6], [0, hd * 0.75]]) {
          furnParts.push(
            { geo: cylGeo, color: 0x57534e, pos: [x, 0.35, z], scale: [1.0, 0.7, 1.0] },
            { geo: boxGeo, color: 0x15803d, pos: [x, 1.0, z], scale: [0.9, 0.8, 0.9] }
          );
        }
        glowParts.push({ geo: boxGeo, color: 0x0ea5e9, pos: [0, h - 0.5, 0], scale: [w * 0.6, 0.06, 0.3] });
      } else if (type === "slum_shack") {
        shellParts.push(
          { geo: boxGeo, color: 0x57534e, pos: [0, h - 0.3, 0], scale: [w - 0.9, 0.12, 0.14] },
          { geo: boxGeo, color: 0x57534e, pos: [0, h - 0.3, hd * 0.4], scale: [w - 0.9, 0.12, 0.14] }
        );
      }
    }

    const shellMesh = new THREE.Mesh(mergeColoredParts(shellParts), shellMat);
    shellMesh.castShadow = true;
    shellMesh.receiveShadow = true;
    shellMesh.userData.disposeGeo = true;
    group.add(shellMesh);

    let roofMesh = null;
    if (roofParts.length > 0) {
      roofMesh = new THREE.Mesh(mergeColoredParts(roofParts), shellMat);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      roofMesh.userData.disposeGeo = true;
      group.add(roofMesh);
    }

    const interiorGroup = new THREE.Group();
    if (furnParts.length > 0) {
      const fMesh = new THREE.Mesh(mergeColoredParts(furnParts), interiorMat);
      fMesh.userData.disposeGeo = true;
      interiorGroup.add(fMesh);
    }
    if (glowParts.length > 0) {
      const gMesh = new THREE.Mesh(mergeColoredParts(glowParts), glowMat);
      gMesh.userData.disposeGeo = true;
      interiorGroup.add(gMesh);
    }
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
  const facade = pick([0x94a3b8, 0xa8a29e, 0x8b9bb0, 0xb0a99f, 0x7f8ea3]);
  const accent = pick([0x0ea5e9, 0xf59e0b, 0xe11d48, 0x22c55e, 0x8b5cf6]);
  const floorCol = 0x6b7280, trim = 0x1e293b, inner = 0xe5e7eb;

  const shell = [], roof = [], furn = [], glow = [], colliders = [], walls = [], decks = [], activitySpots = [];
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
        glow.push({ geo: boxGeo, color: k % 2 ? 0x9fd2f5 : 0xbfe3fa, pos: P(a, y), scale: S(1.8, 1.7, t + 0.1) });
        shell.push(
          { geo: boxGeo, color: trim, pos: P(a, y - 0.92), scale: S(2.1, 0.12, t + 0.3) },
          { geo: boxGeo, color: trim, pos: P(a, y), scale: S(0.07, 1.7, t + 0.12) }
        );
      }
    }
  });

  // ---- ground slab + roof
  B(shell, floorCol, 0, TOP0 / 2, 0, w, TOP0, d);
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
    B(shell, floorCol, (x0 + x1) / 2, fy(k) - 0.15, (z0 + z1) / 2, x1 - x0, 0.3, z1 - z0);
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
  const bed = (k, x, z, rot = 0) => {
    const y = fy(k);
    const sx = rot ? 2.4 : 1.9, sz = rot ? 1.9 : 2.4;
    B(furn, 0x5b3a1e, x, y + 0.3, z, sx, 0.4, sz);
    B(furn, pick([0x2563eb, 0xbe185d, 0x15803d, 0x7c3aed]), x, y + 0.58, z, sx - 0.1, 0.2, sz - 0.1);
    if (rot) { B(furn, 0xf8fafc, x - 0.8, y + 0.78, z - 0.5, 0.5, 0.16, 0.7); B(furn, 0xf8fafc, x - 0.8, y + 0.78, z + 0.5, 0.5, 0.16, 0.7); }
    else { B(furn, 0xf8fafc, x - 0.5, y + 0.78, z - 0.8, 0.7, 0.16, 0.5); B(furn, 0xf8fafc, x + 0.5, y + 0.78, z - 0.8, 0.7, 0.16, 0.5); }
  };
  const sofa = (k, x, z, rot = 0, col = 0x334155) => {
    const y = fy(k);
    const a = rot % 2 ? [0.95, 2.6] : [2.6, 0.95];
    B(furn, col, x, y + 0.32, z, a[0], 0.5, a[1]);
    if (rot === 0) B(furn, col, x, y + 0.75, z - 0.42, a[0], 0.5, 0.2);
    else if (rot === 1) B(furn, col, x + 0.42, y + 0.75, z, 0.2, 0.5, a[1]);
    else if (rot === 2) B(furn, col, x, y + 0.75, z + 0.42, a[0], 0.5, 0.2);
    else B(furn, col, x - 0.42, y + 0.75, z, 0.2, 0.5, a[1]);
  };
  const table = (k, x, z, sx = 1.4, sz = 0.9, col = 0x78350f) => {
    const y = fy(k);
    B(furn, col, x, y + 0.62, z, sx, 0.1, sz);
    B(furn, 0x292524, x - sx / 2 + 0.1, y + 0.3, z - sz / 2 + 0.1, 0.08, 0.6, 0.08);
    B(furn, 0x292524, x + sx / 2 - 0.1, y + 0.3, z - sz / 2 + 0.1, 0.08, 0.6, 0.08);
    B(furn, 0x292524, x - sx / 2 + 0.1, y + 0.3, z + sz / 2 - 0.1, 0.08, 0.6, 0.08);
    B(furn, 0x292524, x + sx / 2 - 0.1, y + 0.3, z + sz / 2 - 0.1, 0.08, 0.6, 0.08);
  };
  const chair = (k, x, z, col = 0x1f2937) => { const y = fy(k); B(furn, col, x, y + 0.3, z, 0.5, 0.1, 0.5); B(furn, col, x, y + 0.55, z - 0.22, 0.5, 0.5, 0.08); C(furn, 0x111827, x, y + 0.15, z, 0.1, 0.3, 0.1); };
  const plant = (k, x, z) => { const y = fy(k); C(furn, 0x7c2d12, x, y + 0.25, z, 0.5, 0.5, 0.5); B(furn, 0x15803d, x, y + 0.85, z, 0.6, 0.8, 0.6); B(furn, 0x16a34a, x, y + 1.25, z, 0.4, 0.5, 0.4); };
  const tv = (k, x, z, rot) => { const y = fy(k); B(furn, 0x111827, x, y + 0.4, z, rot ? 0.5 : 1.8, 0.8, rot ? 1.8 : 0.5); glow.push({ geo: boxGeo, color: 0x38bdf8, pos: [x + (rot === 1 ? -0.27 : rot === 3 ? 0.27 : 0), y + 1.1, z + (rot === 0 ? 0.27 : rot === 2 ? -0.27 : 0)], scale: [rot % 2 ? 0.05 : 1.5, 0.9, rot % 2 ? 1.5 : 0.05] }); };
  const desk = (k, x, z) => {
    const y = fy(k);
    B(furn, 0x475569, x, y + 0.4, z, 1.8, 0.8, 0.9);
    B(furn, 0x0f172a, x - 0.4, y + 1.0, z - 0.2, 0.7, 0.42, 0.07);
    B(furn, 0x0f172a, x + 0.4, y + 1.0, z - 0.2, 0.7, 0.42, 0.07);
    glow.push({ geo: boxGeo, color: 0x60a5fa, pos: [x - 0.4, y + 1.0, z - 0.15], scale: [0.6, 0.34, 0.03] });
    glow.push({ geo: boxGeo, color: 0x38bdf8, pos: [x + 0.4, y + 1.0, z - 0.15], scale: [0.6, 0.34, 0.03] });
    chair(k, x, z + 0.85);
  };
  const rug = (k, x, z, sx, sz, col) => B(furn, col, x, fy(k) + 0.02, z, sx, 0.04, sz);
  const lights = (k) => {
    for (let ix = mx0 + 1.4; ix < mx1; ix += 3.4) for (let iz = mz0 + 1.6; iz < mz1; iz += 4.2)
      glow.push({ geo: boxGeo, color: 0xf8fbff, pos: [ix, fy(k) + FH - 0.34, iz], scale: [1.2, 0.05, 0.55] });
    glow.push({ geo: boxGeo, color: 0xf8fbff, pos: [-hw + 3.0, fy(k) + FH - 0.34, hd - 2.5], scale: [1.2, 0.05, 0.55] });
    // baseboards on the main walls
    B(shell, trim, mcx, fy(k) + 0.1, mz1 + 0.12, mx1 - mx0, 0.2, 0.08);
    B(shell, trim, mx1 + 0.08, fy(k) + 0.1, mcz, 0.08, 0.2, mz1 - mz0);
  };
  const lobbyCorner = (k) => { plant(k, -hw + 1.1, hd - 1.2); plant(k, -hw + 5.0, hd - 1.2); B(furn, 0x92400e, -hw + 3.0, fy(k) + 0.25, hd - 1.2, 2.2, 0.5, 0.6); };

  const themes = ["apartments", "office", "lounge", "apartments", "office"];
  for (let k = 0; k < floors; k++) {
    const y = fy(k);
    const theme = k === 0 ? "lobby" : k === floors - 1 && floors > 2 ? "penthouse" : pick(themes);
    lights(k);
    lobbyCorner(k);
    // wall art
    B(furn, trim, mcx, y + 2.3, mz1 - 0.02 + 0.2 - 0.2 + 0.0, 2.2, 1.1, 0.06);
    glow.push({ geo: boxGeo, color: pick([0xf59e0b, 0x38bdf8, 0xe879f9, 0x34d399]), pos: [mcx, y + 2.3, mz1 - 0.05], scale: [2.0, 0.9, 0.03] });
    if (theme === "lobby") {
      table(k, mcx + 1.0, mz0 + 2.0, 4.2, 1.0, 0x1e293b);
      glow.push({ geo: boxGeo, color: accent, pos: [mcx + 1.0, y + 0.7, mz0 + 2.52], scale: [4.0, 0.08, 0.04] });
      desk(k, mcx + 1.0, mz0 + 0.9);
      sofa(k, mcx - 0.2, mcz + 2.2, 0, 0x475569);
      sofa(k, mcx + 3.0, mcz + 2.2, 0, 0x475569);
      table(k, mcx + 1.4, mcz + 3.3, 1.8, 0.8, 0x78350f);
      // elevator doors on the east wall
      B(furn, 0x9ca3af, mx1, y + 1.2, mcz, 0.12, 2.4, 2.8);
      glow.push({ geo: boxGeo, color: 0xfde047, pos: [mx1 - 0.08, y + 2.6, mcz], scale: [0.03, 0.2, 0.6] });
      addSpotOn(0, mcx + 1.0, mz0 + 1.7, 0, "work_desk");
    } else if (theme === "apartments") {
      const dzp = mcz;
      part(k, mx0, dzp, mcx - 1.3, dzp);
      part(k, mcx + 1.3, dzp, mx1, dzp);
      part(k, mcx, mz0, mcx, dzp - 1.6); // splits the north flat
      bed(k, mx0 + 1.6, mz0 + 1.7, 0);
      bed(k, mx1 - 1.8, mz0 + 1.7, 0);
      B(furn, 0x6b4423, mcx - 0.9, y + 1.0, mz0 + 0.5, 1.4, 2.0, 0.6);
      B(furn, 0x6b4423, mcx + 0.9, y + 1.0, mz0 + 0.5, 1.4, 2.0, 0.6);
      rug(k, mx0 + 1.6, mz0 + 2.0, 3.0, 3.4, 0x7f1d1d);
      sofa(k, mcx - 1.2, mz1 - 1.5, 0, pick([0x334155, 0x7c2d12, 0x14532d]));
      tv(k, mcx - 1.2, dzp + 0.9, 0);
      table(k, mcx - 1.2, mz1 - 3.0, 1.5, 0.9);
      sofa(k, mx1 - 1.2, mcz + 2.6, 3, 0x1e3a8a);
      table(k, mx1 - 3.2, mz1 - 1.6, 1.6, 0.9);
      chair(k, mx1 - 3.8, mz1 - 1.6); chair(k, mx1 - 2.6, mz1 - 1.6);
      B(furn, 0xe2e8f0, mx1 - 0.5, y + 0.5, mcz - 0.2, 0.9, 1.0, 1.8);
      plant(k, mx0 + 0.6, mz1 - 0.6);
    } else if (theme === "office") {
      for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
        const dx = mx0 + 1.4 + c * 2.35, dz = mz0 + 1.6 + r * 3.1;
        if (dx > mx1 - 0.9) continue;
        desk(k, dx, dz);
        part(k, dx - 1.0, dz - 0.9, dx + 1.0, dz - 0.9 + 0.1, 0x94a3b8); // low cubicle screen visual only
      }
      // glass meeting room (SE corner)
      const gx = mx1 - 3.6, gz = mz1 - 3.8;
      part(k, gx, gz, gx, mz1, 0xbfdbfe);
      part(k, gx, gz, mx1 - 1.3, gz, 0xbfdbfe);
      table(k, mx1 - 1.9, mz1 - 1.9, 2.4, 1.2, 0x334155);
      chair(k, mx1 - 3.0, mz1 - 1.9); chair(k, mx1 - 0.9, mz1 - 1.9);
      B(furn, 0x1e293b, mx0 + 0.6, y + 0.5, mz1 - 1.0, 0.9, 1.0, 1.1); // copier
      C(furn, 0x38bdf8, mx0 + 1.9, y + 0.55, mz1 - 0.6, 0.4, 1.1, 0.4);
    } else if (theme === "lounge") {
      B(furn, 0x3b0764, mx1 - 0.7, y + 0.6, mcz, 1.0, 1.2, 6.0);
      glow.push({ geo: boxGeo, color: accent, pos: [mx1 - 1.22, y + 1.22, mcz], scale: [0.05, 0.06, 6.0] });
      for (let i = -2; i <= 2; i++) C(furn, 0x334155, mx1 - 1.9, y + 0.4, mcz + i * 1.1, 0.4, 0.8, 0.4);
      for (let i = 0; i < 3; i++) { table(k, mx0 + 1.5 + i * 2.2, mz0 + 2.0, 1.1, 1.1, 0x44403c); chair(k, mx0 + 1.5 + i * 2.2, mz0 + 3.0); }
      sofa(k, mx0 + 2.0, mz1 - 1.3, 0, 0x7c2d12); sofa(k, mx0 + 5.0, mz1 - 1.3, 0, 0x7c2d12);
      glow.push({ geo: boxGeo, color: 0xf0abfc, pos: [mcx, y + FH - 0.45, mz0 + 0.4], scale: [mx1 - mx0 - 1, 0.07, 0.07] });
      rug(k, mcx - 0.5, mcz + 0.5, 4.6, 3.6, 0x4c1d95);
    } else if (theme === "penthouse") {
      rug(k, mcx, mcz, 5.5, 4.4, 0x831843);
      sofa(k, mcx, mcz + 1.7, 2, 0x111827); sofa(k, mcx, mcz - 1.7, 0, 0x111827);
      table(k, mcx, mcz, 1.8, 1.0, 0xe5e7eb);
      B(furn, 0x111827, mx1 - 0.8, y + 0.55, mz0 + 1.4, 1.6, 1.1, 2.4); // piano
      B(furn, 0xf8fafc, mx1 - 1.4, y + 1.12, mz0 + 1.4, 0.4, 0.06, 2.3);
      table(k, mx0 + 1.4, mz1 - 1.6, 2.6, 1.2, 0x15803d); // pool table
      B(furn, 0x14532d, mx0 + 1.4, y + 0.7, mz1 - 1.6, 2.4, 0.04, 1.0);
      part(k, mx0, mz0 + 3.6, mx0 + 3.2, mz0 + 3.6);
      bed(k, mx0 + 1.6, mz0 + 1.6, 0);
      glow.push({ geo: boxGeo, color: 0xfbbf24, pos: [mcx, y + FH - 0.4, mcz], scale: [2.4, 0.08, 2.4] });
    }
  }
  function addSpotOn(k, sx, sz, yaw, kind) {
    activitySpots.push({ type: kind, buildingType: "tower", x: wx + sx, y: baseY + fy(k) + 0.0, z: wz + sz, yaw, anim: "work_type", occupiedBy: null });
  }

  const shellMesh = new THREE.Mesh(mergeColoredParts(shell), shellMat);
  shellMesh.castShadow = true; shellMesh.receiveShadow = true; shellMesh.userData.disposeGeo = true;
  const roofMesh = new THREE.Mesh(mergeColoredParts(roof), shellMat);
  roofMesh.castShadow = true; roofMesh.receiveShadow = true; roofMesh.userData.disposeGeo = true;
  const group = new THREE.Group();
  group.position.set(lx, baseY, lz);
  group.add(shellMesh, roofMesh);
  const interiorGroup = new THREE.Group();
  const fMesh = new THREE.Mesh(mergeColoredParts(furn), interiorMat); fMesh.userData.disposeGeo = true;
  const gMesh = new THREE.Mesh(mergeColoredParts(glow), glowMat); gMesh.userData.disposeGeo = true;
  interiorGroup.add(fMesh, gMesh);
  group.add(interiorGroup);

  const meta = {
    type: "tower", wx, wz, baseY, h: H, floors, floorH: FH, floor0: TOP0,
    minX: wx - hw, maxX: wx + hw, minZ: wz - hd, maxZ: wz + hd,
    roofMesh, interiorMesh: interiorGroup,
  };
  return { group, colliders, activitySpots, walls, decks, meta };
};
