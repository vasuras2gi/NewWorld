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
  cyber_club:     { wall: 0x18181b, floor: 0x09090b, roof: 0x1e1b4b, accent: 0xff007f, trim: 0x00f5ff },
};

export class InteriorBuilder {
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
  }) {
    const pal = PALETTES[type] || PALETTES.house;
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

    // 3. ROOF (Auto-hides in 3rd-person when player walks inside!)
    if (type !== "gang_colony") {
      roofParts.push(
        { geo: boxGeo, color: pal.roof, pos: [0, h + 0.18, 0], scale: [w + 0.6, 0.36, d + 0.6] },
        { geo: boxGeo, color: pal.accent, pos: [0, h + 0.42, 0], scale: [w * 0.72, 0.18, d * 0.72] }
      );
    }

    // 4. RICH FURNITURE & DETAILED PROPS PER BUILDING TYPE
    if (type === "house") {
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