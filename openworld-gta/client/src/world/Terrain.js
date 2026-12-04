export const WORLD_BOUNDS = {
  halfSize: 1100,       // Mega 2200m x 2200m Open-World Island (-1100 to +1100)
  coastStart: 990,      // Golden beach & coastal drop begins
  waterLevel: -2.2,     // Surrounding ocean level
};

export const ROAD_CONFIG = {
  chunkSize: 72,
  sidewalkCenter: 26,
  finiteChunkRadius: 15, // Chunks -15..+15 cover full 2200m x 2200m map
};

export const DISTRICT_NAMES = {
  downtown: "METRO CENTRAL",
  cyberpunk: "NEO-VICE CYBER DISTRICT",
  monument: "GRAND MONUMENT PLAZA",
  mall: "GRAND PLAZA MALL",
  civic: "METRO CIVIC & PRECINCT",
  park: "CENTRAL CITY PARK",
  slums: "RUST-BELT SLUMS & FAVELA",
  hills: "VINEWOOD HILLS",
  mountains: "MOUNT CHILIAD PEAKS",
  jungle: "EMERALD JUNGLE & RUINS",
  forest: "REDWOOD PINE FOREST",
  industrial: "HARBOR & DOCKS",
  grove: "COLONY & SUBURBS",
  coast: "VICE BEACH COAST",
  ocean: "PACIFIC OCEAN",
};

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function getDistrict(cx, cz) {
  const wx = (cx + 0.5) * ROAD_CONFIG.chunkSize;
  const wz = (cz + 0.5) * ROAD_CONFIG.chunkSize;
  const maxAbs = Math.max(Math.abs(wx), Math.abs(wz));

  if (maxAbs > WORLD_BOUNDS.coastStart + 40) return "ocean";
  if (maxAbs > WORLD_BOUNDS.coastStart - 50) return "coast";

  // 1. ALPINE MOUNTAINS & SECRET OUTPOST (Far North & North-East)
  if (wz < -420 || (wx > 460 && wz < -140)) return "mountains";

  // 2. REDWOOD PINE WILDERNESS (Far North-West)
  if (wx < -440 && wz < -110) return "forest";

  // 3. EMERALD TROPICAL JUNGLE & ANCIENT PYRAMID (South-West & Far South)
  if ((wx < -120 && wz > 420) || (wx < -460 && wz > 240)) return "jungle";

  // 4. RUST-BELT SLUMS & FAVELA (South-East Outer & East Edge)
  if ((wx > 220 && wz > 220) || (wx > 460 && wz >= -140 && wz <= 420)) return "slums";

  // 5. VINEWOOD HILLS (North Rolling Hills)
  if (wz < -130 && wx >= -440 && wx <= 460) return "hills";

  // 6. NEO-VICE CYBERPUNK MEGACITY (West)
  if (wx < -130 && wz >= -130 && wz <= 420) return "cyberpunk";

  // 7. HARBOR & INDUSTRIAL DOCKS (East)
  if (wx > 200) return "industrial";

  // 8. METRO CENTRAL LANDMARKS
  if (cx === 0 && cz === 2) return "monument";
  if (cx === 0 && cz === 1) return "park";
  if (cx === -1 && cz === 0) return "mall";
  if (cx === 1 && cz === 0) return "civic";
  if (wz > 360) return "grove";
  return "downtown";
}

export function getTerrainHeight(x, z) {
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > WORLD_BOUNDS.coastStart) {
    const drop = smoothstep(WORLD_BOUNDS.coastStart, WORLD_BOUNDS.halfSize, edgeDist);
    return -drop * 6.5;
  }

  const coastFade = 1 - smoothstep(860, WORLD_BOUNDS.coastStart, edgeDist);

  // 1. Mount Chiliad Dramatic Peaks (up to 72m high!)
  if (z < -430 || (x > 470 && z < -140)) {
    const nBlend = z < -430 ? smoothstep(-430, -540, z) : 0;
    const neBlend = x > 470 && z < -140
      ? smoothstep(470, 580, x) * smoothstep(-140, -240, z)
      : 0;
    const mBlend = Math.max(nBlend, neBlend);

    const ridge1 = Math.abs(Math.sin(x * 0.008 + z * 0.005)) * 42;
    const ridge2 = Math.abs(Math.cos(x * 0.013 - z * 0.012)) * 26;
    const detail = Math.sin(x * 0.028) * Math.cos(z * 0.028) * 6.0;
    const peak = (14 + ridge1 + ridge2 + detail) * mBlend * coastFade;

    const hillBase = z < -135 ? 6.5 * smoothstep(-135, -210, z) * coastFade : 0;
    return Math.max(hillBase, peak);
  }

  // 2. Vinewood Hills
  if (z < -135) {
    const northBlend = smoothstep(-135, -210, z);
    const ridge =
      6.5 +
      Math.sin(x * 0.014) * 3.8 +
      Math.cos(z * 0.016) * 2.8 +
      Math.sin((x + z) * 0.009) * 2.2;
    return Math.max(0, ridge * northBlend * coastFade);
  }

  // 3. Emerald Jungle undulating hills
  if (z > 430 && x < -100) {
    const jBlend = smoothstep(430, 520, z) * smoothstep(-100, -180, x);
    const mounds = 5.0 + Math.sin(x * 0.016) * 3.5 + Math.cos(z * 0.016) * 3.2;
    return Math.max(0, mounds * jBlend * coastFade);
  }

  // 4. Flat Urban Plateaus for Metro, Cyberpunk, Harbor & Slums
  return 0;
}

export function getTerrainSlope(x, z, heading = 0) {
  const step = 1.6;
  const fx = -Math.sin(heading) * step;
  const fz = -Math.cos(heading) * step;
  const rx = Math.cos(heading) * step;
  const rz = -Math.sin(heading) * step;

  const hF = getTerrainHeight(x + fx, z + fz);
  const hB = getTerrainHeight(x - fx, z - fz);
  const hR = getTerrainHeight(x + rx, z + rz);
  const hL = getTerrainHeight(x - rx, z - rz);

  return {
    pitch: Math.atan2(hF - hB, step * 2),
    roll: Math.atan2(hL - hR, step * 2),
  };
}


// // Single Source of Truth for Roads, Sidewalks, Districts & 3D Terrain (O(1), Zero RAM)

// export const ROAD_CONFIG = {
//   chunkSize: 80,
//   roadHalfWidth: 8.0,    // 16m wide 4-lane avenues centered at every k*80 + 40
//   laneOffset: 4.0,       // Right-hand driving lane center (4m from road center)
//   sidewalkInner: 28.0,   // Concrete sidewalk spans local 28..32
//   sidewalkCenter: 30.0,  // NPC walking path centerline
//   curbEdge: 32.0,        // Road asphalt starts at local ±32
// };

// const smoothstep = (e0, e1, x) => {
//   const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
//   return t * t * (3 - 2 * t);
// };

// export const DISTRICT_NAMES = {
//   downtown: 'DOWNTOWN SKYLINE',
//   mall: 'GRAND PLAZA MALL',
//   civic: 'CIVIC COURTHOUSE',
//   park: 'CENTRAL PARK',
//   hills: 'VINEWOOD HILLS',
//   industrial: 'INDUSTRIAL DOCKS',
//   grove: 'GROVE DISTRICT',
// };

// // Layered Mafia/GTA-style City Zoning right around spawn (0, 0)
// export function getDistrict(cx, cz) {
//   if (cx === 0 && cz === 0) return 'downtown';
//   if (cx === 1 && cz === 0) return 'park';
//   if (cx === -1 && cz === 0) return 'mall';
//   if (cx === 0 && cz === -1) return 'civic';
//   if (cx === 0 && cz === 1) return 'grove';
//   if (Math.abs(cx) <= 1 && Math.abs(cz) <= 1) return 'downtown';

//   if (cz <= -2 || (cx <= -2 && cz <= 1)) return 'hills';
//   if (cx >= 2 && cz >= -1) return 'industrial';
//   if (cz >= 2 && cx >= -1 && cx <= 1) return 'grove';

//   const n = Math.sin(cx * 0.45 + 1.1) * Math.cos(cz * 0.45 - 0.7);
//   if (n > 0.45) return 'hills';
//   if (n > 0.22) return 'downtown';
//   if (n > 0.05) return 'mall';
//   if (n > -0.15) return 'grove';
//   if (n > -0.35) return 'industrial';
//   if (n > -0.55) return 'civic';
//   return 'park';
// }

// // Smooth, driveable 3D elevation (Flat city core -> Rolling Vinewood Hills outside)
// export function getTerrainHeight(x, z) {
//   const distFromCore = Math.hypot(x, z);
//   const coreMask = smoothstep(105, 200, distFromCore);
//   if (coreMask <= 0.0001) return 0;

//   const northWestBias = smoothstep(30, -180, z) * 0.75 + smoothstep(30, -180, x) * 0.55;
//   const amp = 0.22 + Math.min(1.05, northWestBias);

//   const wave =
//     Math.sin(x * 0.0125) * Math.cos(z * 0.0125) * 8.5 +
//     Math.sin(x * 0.024 + 1.3) * Math.sin(z * 0.021 + 0.6) * 3.0 +
//     Math.cos((x - z) * 0.0085) * 2.8;

//   const rawHeight = Math.max(0, (wave + 5.2) * amp);
//   return rawHeight * coreMask;
// }

// export function getTerrainSlope(x, z, heading) {
//   const fwdX = -Math.sin(heading);
//   const fwdZ = -Math.cos(heading);
//   const rightX = Math.cos(heading);
//   const rightZ = -Math.sin(heading);

//   const hF = getTerrainHeight(x + fwdX * 1.8, z + fwdZ * 1.8);
//   const hB = getTerrainHeight(x - fwdX * 1.8, z - fwdZ * 1.8);
//   const hR = getTerrainHeight(x + rightX * 1.0, z + rightZ * 1.0);
//   const hL = getTerrainHeight(x - rightX * 1.0, z - rightZ * 1.0);

//   return {
//     pitch: Math.atan2(hF - hB, 3.6),
//     roll: Math.atan2(hR - hL, 2.0),
//   };
// }