// =====================================================================================
//  WORLD LAYOUT  (3000m x 3000m, origin = Metro Central)
//
//                         N  (-z)
//        ┌──────────────────────────────────────────────┐
//        │  FOREST │  FROSTPEAK  │ VINEWOOD HILLS+LAKE │  MOUNT CHILIAD (far north + NE range)
//        │         │   (snow)    │                      │
//        │ NEO-VICE│   METRO CENTRAL (ring hwy)         │ HARBOR & DOCKS   (R2 canal x≈760)
//  W     │ CYBER   │   suburbs / grove                  │                   E
//        │~~~~~~~~~~~~~~~~~~ AQUA VERDE RIVER (z≈410) ~~~~~~~~~~~~~~~~~~~~~│
//        │ JUNGLE  │   SUNSTRIP DESERT CASINO CITY      │ FAVELA SLUMS (hill)
//        └──────────────────────────────────────────────┘
//                         S  (+z)
// =====================================================================================

import * as BAYMAP from "./maps/BayMap";

// Which world is loaded: chosen on the start screen (localStorage "ow_map"), "?map=bay|classic" overrides.
// Decided once at module load: switching maps reloads the page, so every system is built for one world.
export const ACTIVE_MAP = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get("map");
    if (q === "bay" || q === "classic") return q;
    return window.localStorage.getItem("ow_map") === "bay" ? "bay" : "classic";
  } catch {
    return "classic";
  }
})();
const BAY = ACTIVE_MAP === "bay";

export const WORLD_BOUNDS = {
  halfSize: 1500,       // 3000m x 3000m island (-1500 .. +1500)
  coastStart: 1390,
  waterLevel: -2.2,     // surrounding ocean level
};

export const ROAD_CONFIG = {
  chunkSize: 72,
  sidewalkCenter: 26,
  laneOffset: 4.0,       // police patrol cars read this (it was missing -> NaN car/officer positions)
  finiteChunkRadius: 21, // chunks -21..+21 cover the whole 3000m map
};

// Alpine towns perched on levelled mountain plateaus (each gets a ring road + main street)
export const MOUNTAIN_TOWNS = BAY ? BAYMAP.MOUNTAIN_TOWNS : [
  { id: "pinehaven", name: "PINEHAVEN VILLAGE", x: -430, z: -1090, r: 100 },
  { id: "alpenglow", name: "ALPENGLOW HAMLET", x: -860, z: -1100, r: 95 },
  { id: "summit", name: "SUMMIT LODGE", x: -20, z: -1300, r: 80 },
  { id: "skyridge", name: "SKYRIDGE TOWN", x: 420, z: -1160, r: 100 },
  { id: "eagle", name: "EAGLE CREST", x: 1150, z: -620, r: 95 },
  { id: "coldwater", name: "COLDWATER FALLS", x: 1180, z: -1050, r: 95 },
];
export function getMountainTown(x, z, pad = 0) {
  for (let i = 0; i < MOUNTAIN_TOWNS.length; i++) {
    const t = MOUNTAIN_TOWNS[i];
    if (Math.hypot(x - t.x, z - t.z) < t.r + pad) return t;
  }
  return null;
}
export const MEERUT_BOX = BAY ? BAYMAP.MEERUT_BOX : { x: -1150, z: 1080, hx: 140, hz: 150 };
export const TEMPLE_CHUNK = BAY ? BAYMAP.TEMPLE_CHUNK : { cx: -9, cz: 11 };
const MEERUT_Y = 1.6;
export function inMeerut(x, z, pad = 0) {
  return Math.abs(x - MEERUT_BOX.x) < MEERUT_BOX.hx + pad && Math.abs(z - MEERUT_BOX.z) < MEERUT_BOX.hz + pad;
}
function meerutMask(x, z) {
  const d = Math.max(Math.abs(x - MEERUT_BOX.x) - MEERUT_BOX.hx, Math.abs(z - MEERUT_BOX.z) - MEERUT_BOX.hz);
  if (d >= 50) return 0;
  return 1 - smoothstep(0, 50, d);
}

// ---- themed towns (3x3 chunks each, centred on a chunk centre) ----
export const TOWNS = BAY ? BAYMAP.TOWNS : [
  { id: "santorini", name: "SANTORINI CLIFFS", theme: "santorini", x: 1116, z: 1116, hx: 108, hz: 108, ground: [0.74, 0.70, 0.60] },
  { id: "westgulch", name: "DUSTY GULCH", theme: "westgulch", x: -468, z: 1188, hx: 108, hz: 108, ground: [0.85, 0.70, 0.46] },
  { id: "tuscan", name: "TOSCANA VILLAGE", theme: "tuscan", x: 36, z: -684, hx: 108, hz: 108, ground: [0.60, 0.70, 0.36] },
  { id: "nordic", name: "VALHALLA HARBOR", theme: "nordic", x: -1278, z: -108, hx: 108, hz: 108, ground: [0.40, 0.55, 0.30] },
  { id: "sakura", name: "SAKURA TOWN", theme: "sakura", x: 1188, z: 252, hx: 108, hz: 108, ground: [0.62, 0.66, 0.50] },
  { id: "souk", name: "MARRAKESH SOUK", theme: "souk", x: 612, z: 1260, hx: 108, hz: 108, ground: [0.86, 0.72, 0.50] },
];
export function getTown(x, z, pad = 0) {
  for (let i = 0; i < TOWNS.length; i++) {
    const t = TOWNS[i];
    if (Math.abs(x - t.x) < t.hx + pad && Math.abs(z - t.z) < t.hz + pad) return t;
  }
  return null;
}
const townLevel = new Map();
function applyTowns(x, z, h) {
  for (let i = 0; i < TOWNS.length; i++) {
    const t = TOWNS[i];
    const d = Math.max(Math.abs(x - t.x) - t.hx, Math.abs(z - t.z) - t.hz);
    if (d >= 40) continue;
    let y = townLevel.get(t.id);
    if (y === undefined) { y = Math.max(1.2, baseTerrain(t.x, t.z)); townLevel.set(t.id, y); }
    const m = 1 - smoothstep(0, 40, d);
    h = h + (y - h) * m;
  }
  return h;
}

export function getAreaName(x, z) {
  const t = getMountainTown(x, z, 18);
  if (t) return t.name;
  const tw = getTown(x, z, 10);
  if (tw) return tw.name;
  if (BAY) return BAYMAP.areaName(x, z);
  if (inMeerut(x, z)) {
    if (Math.hypot(x + 1115, z - 1040) < 40) return "GHANTAGHAR CHOWK";
    if (Math.hypot(x + 1030, z - 1115) < 30) return "SURYA SAROVAR";
    if (x > -1070) return "STATION ROAD";
    if (x < -1235) return "PURANI GALI";
    if (z < 1000) return "SADAR BAZAAR";
    return "MANDI BAZAAR";
  }
  return null;
}

export const DISTRICT_NAMES = BAY ? BAYMAP.DISTRICT_NAMES : {
  meerut: "RANGPUR - SADAR BAZAAR",
  town: "TOWN",
  alptown: "MOUNTAIN TOWN",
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
  desert: "SUNSTRIP CASINO CITY",
  frost: "FROSTPEAK ALPINE TOWN",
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
  if (BAY) {
    if (getMountainTown(wx, wz, 22)) return "alptown";
    if (inMeerut(wx, wz, -20)) return "meerut";
    if (getTown(wx, wz, 1)) return "town";
    return BAYMAP.district(cx, cz, wx, wz, ROAD_CONFIG.chunkSize);
  }

  if (maxAbs > WORLD_BOUNDS.coastStart + 40) return "ocean";
  if (maxAbs > WORLD_BOUNDS.coastStart - 50) return "coast";

  // 0. MOUNTAIN TOWNS (levelled plateaus up in the ranges)
  if (getMountainTown(wx, wz, 22)) return "alptown";
  if (inMeerut(wx, wz, -20)) return "meerut";
  if (getTown(wx, wz, 1)) return "town";

  // 1. ALPINE MOUNTAINS (far north strip + north-east range)
  if (wz < -820 || (wx > 920 && wz < -220)) return "mountains";
  // 2. FROSTPEAK snow town (north-west) & REDWOOD forest (far west)
  if (wz < -400 && wx < -250 && wx > -1000) return "frost";
  if (wx < -1000 && wz < 400) return "forest";
  // 3. VINEWOOD HILLS + LAKE (north-centre / north-east)
  if (wz < -400) return "hills";
  // 4. SOUTH side of the river: jungle (SW), desert casino city (S), slums (SE)
  if (wz > 450) {
    if (wx < -400) return "jungle";
    if (wx > 620) return "slums";
    return "desert";
  }
  // 5. WEST: neon cyberpunk megacity | EAST: harbor & docks
  if (wx < -400) return "cyberpunk";
  if (wx > 400) return "industrial";

  // 6. METRO CENTRAL landmarks
  if (cx === 0 && cz === 2) return "monument";
  if (cx === 0 && cz === 1) return "park";
  if (cx === -1 && cz === 0) return "mall";
  if (cx === 1 && cz === 0) return "civic";
  if (wz > 310) return "grove";
  return "downtown";
}

// ===================================== RIVERS & LAKE =====================================
const RIVER_DEPTH = 3.6;
export const RIVER_WATER_Y = -1.0;

// R1: AQUA VERDE - flows west->east across the whole map and separates the northern
//     cities from jungle / desert / slums.   z = f(x)
const r1Center = (x) => 412 + 34 * Math.sin(x * 0.0046 + 1.0) + 18 * Math.sin(x * 0.0113);
const r1Slope = (x) => 34 * 0.0046 * Math.cos(x * 0.0046 + 1.0) + 18 * 0.0113 * Math.cos(x * 0.0113);
const r1Half = (x) => 17 + 4 * Math.sin(x * 0.009 + 2.0);

// R2: HARBOR CANAL - flows north->south on the east side and joins R1.  x = g(z)
const r2Center = (z) => 770 + 26 * Math.sin(z * 0.0062 + 0.4);
const r2Slope = (z) => 26 * 0.0062 * Math.cos(z * 0.0062 + 0.4);
const r2Half = (z) => 13 + 3 * Math.sin(z * 0.011);
const R2_Z0 = -240;
const R2_Z1 = 420;

// LAKE (Vinewood hills)
export const LAKES = BAY ? BAYMAP.LAKES : [{ x: 360, z: -610, r: 125, level: -0.1 }];

// every river / canal as one generic description: axis "x" = runs west-east (z = centre(x)), "z" = north-south
const CLASSIC_RIVERS = [
  { id: "r1", axis: "x", center: r1Center, slope: r1Slope, half: r1Half, t0: -(WORLD_BOUNDS.coastStart - 20), t1: WORLD_BOUNDS.coastStart - 20, springFade: 0 },
  { id: "r2", axis: "z", center: r2Center, slope: r2Slope, half: r2Half, t0: R2_Z0, t1: R2_Z1, springFade: 90 },
];
export const RIVERS = BAY ? BAYMAP.RIVERS : CLASSIC_RIVERS;

// is this point a beach (sand colour on the ground)?
export function isBeachAt(x, z) {
  return BAY ? BAYMAP.isBeachAt(x, z) : Math.max(Math.abs(x), Math.abs(z)) > WORLD_BOUNDS.coastStart - 30;
}

export function getRiverSamples(step = 12) {
  const out = { r1: [], r2: [], lakes: LAKES, list: [] };
  for (const R of RIVERS) {
    const samples = [];
    for (let t = R.t0; t <= R.t1; t += step) {
      samples.push(R.axis === "x" ? { x: t, z: R.center(t), hw: R.half(t) } : { x: R.center(t), z: t, hw: R.half(t) });
    }
    out.list.push({ id: R.id, axis: R.axis, samples });
  }
  out.r1 = out.list[0] ? out.list[0].samples : [];
  out.r2 = out.list[1] ? out.list[1].samples : [];
  return out;
}

// Returns {depth01 (0..1 carve strength), d, hw}
function riverCarve(x, z) {
  let best = 0;
  for (let i = 0; i < RIVERS.length; i++) {
    const R = RIVERS[i];
    const t = R.axis === "x" ? x : z;
    const o = R.axis === "x" ? z : x;
    if (t < R.t0 - 40 || t > R.t1 + 30) continue;
    const c = R.center(t);
    const sl = R.slope(t);
    const d = Math.abs(o - c) / Math.sqrt(1 + sl * sl);
    const hw = R.half(t);
    if (d < hw + 10) {
      const spring = R.springFade > 0 ? smoothstep(R.t0, R.t0 + R.springFade, t) : 1;
      best = Math.max(best, (1 - smoothstep(hw * 0.55, hw + 9, d)) * spring);
    }
  }
  return best;
}

export function isInWater(x, z) {
  return getTerrainHeight(x, z) < RIVER_WATER_Y - 0.15 && riverCarve(x, z) > 0.2;
}

// ===================================== BRIDGE ZONES =====================================
// Roads that cross a river register circular "causeway" zones so the terrain is NOT carved there.
const BRIDGE_CELL = 32;
const bridgeGrid = new Map();
export function registerBridgeZone(x, z, r) {
  const gx0 = Math.floor((x - r) / BRIDGE_CELL);
  const gx1 = Math.floor((x + r) / BRIDGE_CELL);
  const gz0 = Math.floor((z - r) / BRIDGE_CELL);
  const gz1 = Math.floor((z + r) / BRIDGE_CELL);
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const k = `${gx},${gz}`;
      let l = bridgeGrid.get(k);
      if (!l) bridgeGrid.set(k, (l = []));
      l.push({ x, z, r });
    }
  }
}
function bridgeMask(x, z) {
  const l = bridgeGrid.get(`${Math.floor(x / BRIDGE_CELL)},${Math.floor(z / BRIDGE_CELL)}`);
  if (!l) return 0;
  let m = 0;
  for (let i = 0; i < l.length; i++) {
    const b = l[i];
    const d = Math.hypot(x - b.x, z - b.z);
    if (d < b.r + 4) m = Math.max(m, 1 - smoothstep(b.r - 2, b.r + 4, d));
  }
  return m;
}
// quick test used by roads: is this point inside any river's carve influence?
export function riverInfluence(x, z) {
  return riverCarve(x, z);
}

// ===================================== TERRAIN HEIGHT =====================================
function baseTerrain(x, z) {
  if (BAY) return BAYMAP.baseTerrain(x, z);
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const coastFade = 1 - smoothstep(1250, WORLD_BOUNDS.coastStart, edgeDist);
  let h = 0;

  // ---- 1. MOUNT CHILIAD (far north + NE range) : up to ~75m ----
  const nBlend = smoothstep(-820, -960, z);
  const neBlend = smoothstep(920, 1040, x) * smoothstep(-220, -350, z);
  const mBlend = Math.max(nBlend, neBlend);
  if (mBlend > 0.001) {
    const ridge1 = Math.abs(Math.sin(x * 0.008 + z * 0.005)) * 42;
    const ridge2 = Math.abs(Math.cos(x * 0.013 - z * 0.012)) * 26;
    const detail = Math.sin(x * 0.028) * Math.cos(z * 0.028) * 6.0;
    h = Math.max(h, (14 + ridge1 + ridge2 + detail) * mBlend * coastFade);
  }

  // ---- 2. VINEWOOD HILLS + FROSTPEAK rolling ridges ----
  if (z < -400) {
    const northBlend = smoothstep(-400, -480, z);
    const ridge =
      6.5 + Math.sin(x * 0.014) * 3.8 + Math.cos(z * 0.016) * 2.8 + Math.sin((x + z) * 0.009) * 2.2;
    h = Math.max(h, Math.max(0, ridge * northBlend * coastFade));
  }

  // ---- 3. EMERALD JUNGLE : undulating jungle mounds + temple plateau ----
  if (z > 470 && x < -380) {
    const jBlend = smoothstep(470, 570, z) * smoothstep(-380, -480, x);
    const mounds = 6.0 + Math.sin(x * 0.016) * 4.0 + Math.cos(z * 0.019) * 3.6 + Math.sin((x - z) * 0.011) * 2.4;
    h = Math.max(h, Math.max(0, mounds * jBlend * coastFade));
  }

  // ---- 4. FAVELA HILL (slums) : one big stepped hill ----
  if (z > 440 && x > 600) {
    const sBlend = smoothstep(440, 560, z) * smoothstep(600, 700, x);
    const dd = Math.hypot(x - 1030, z - 930);
    const hill = 30 * Math.exp(-(dd * dd) / (2 * 300 * 300));
    // soft terraces: each step is a long smooth ramp (a hard floor() made 1.5 m vertical cliffs that cars got stuck on)
    const tq = hill / 2.4, tf = Math.floor(tq);
    const terr = (tf + smoothstep(0.1, 1.0, tq - tf)) * 2.4 * 0.45 + hill * 0.55;
    h = Math.max(h, terr * sBlend * coastFade + 2.0 * sBlend * Math.sin(x * 0.03) * Math.cos(z * 0.03) * 0.3);
  }

  // ---- 5. SUNSTRIP DESERT DUNES ----
  if (z > 470 && x > -400 && x < 640) {
    const dBlend = smoothstep(470, 570, z) * smoothstep(-400, -330, x) * (1 - smoothstep(600, 660, x));
    const dune =
      2.4 * Math.sin(x * 0.021 + z * 0.012) +
      1.8 * Math.sin(z * 0.031 - x * 0.011) +
      1.0 * Math.sin(x * 0.07) * Math.cos(z * 0.06);
    // keep the central Strip boulevard flatter (x≈120) so the casino row is drivable & readable
    const stripFlat = 1 - 0.75 * (1 - smoothstep(0, 140, Math.abs(x - 120)));
    h = Math.max(h, (3.8 + dune) * dBlend * stripFlat * coastFade);
  }

  // ---- 6. REDWOOD FOREST swell ----
  if (x < -1000) {
    h = Math.max(h, (3 + Math.sin(x * 0.02) * 2 + Math.cos(z * 0.017) * 2) * smoothstep(-1000, -1100, x) * coastFade);
  }

  // ---- 7. LAKE bowl ----
  for (let i = 0; i < LAKES.length; i++) {
    const L = LAKES[i];
    const d = Math.hypot(x - L.x, z - L.z);
    if (d < L.r + 80) {
      h = h + (1.2 - h) * smoothstep(L.r + 80, L.r + 30, d);
      h -= 3.2 * (1 - smoothstep(L.r * 0.4, L.r, d));
    }
  }
  return h;
}

// ===================================== ROAD CORRIDORS =====================================
// Graded roads (mountain passes, town links) level the ground across their width so the surface is
// never tilted sideways, and blend smoothly back into the slope beside the road.
const CORR_CELL = 24;
const corrGrid = new Map();
export function registerRoadCorridor(x, z, y, halfW, blend = 14) {
  const R = halfW + blend;
  const gx0 = Math.floor((x - R) / CORR_CELL), gx1 = Math.floor((x + R) / CORR_CELL);
  const gz0 = Math.floor((z - R) / CORR_CELL), gz1 = Math.floor((z + R) / CORR_CELL);
  const e = { x, z, y, hw: halfW, bl: blend };
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const k = gx + "," + gz;
      let l = corrGrid.get(k);
      if (!l) corrGrid.set(k, (l = []));
      l.push(e);
    }
  }
}
let corrAny = false;
export function enableCorridors() {
  corrAny = true;
}
function corridorHeight(x, z, h) {
  const l = corrGrid.get(Math.floor(x / CORR_CELL) + "," + Math.floor(z / CORR_CELL));
  if (!l) return h;
  let sw = 0, sy = 0, best = 0;
  for (let i = 0; i < l.length; i++) {
    const e = l[i];
    const d = Math.hypot(x - e.x, z - e.z);
    if (d >= e.hw + e.bl) continue;
    const w = 1 - smoothstep(e.hw, e.hw + e.bl, d);
    sw += w;
    sy += e.y * w;
    if (w > best) best = w;
  }
  if (sw < 1e-4) return h;
  return h + (sy / sw - h) * best;
}

// mountain-town plateaus: level the ground around each town centre, blend out over ~50m
const plateauCache = new Map();
function plateauHeight(t) {
  let y = plateauCache.get(t.id);
  if (y === undefined) {
    y = baseTerrain(t.x, t.z);
    plateauCache.set(t.id, y);
  }
  return y;
}
function applyPlateaus(x, z, h) {
  for (let i = 0; i < MOUNTAIN_TOWNS.length; i++) {
    const t = MOUNTAIN_TOWNS[i];
    const d = Math.hypot(x - t.x, z - t.z);
    if (d < t.r + 60) {
      const m = 1 - smoothstep(t.r * 0.9, t.r + 55, d);
      h = h + (plateauHeight(t) - h) * m;
    }
  }
  return h;
}

export function getTerrainHeight(x, z) {
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (!BAY && edgeDist > WORLD_BOUNDS.coastStart) {
    const drop = smoothstep(WORLD_BOUNDS.coastStart, WORLD_BOUNDS.halfSize, edgeDist);
    return -drop * 6.5;
  }
  let h = baseTerrain(x, z);
  if (!BAY && z > 850 && x < -900) { const mm = meerutMask(x, z); if (mm > 0) h = h * (1 - mm) + MEERUT_Y * mm; }
  if (z < -520) h = applyPlateaus(x, z, h);
  h = applyTowns(x, z, h);
  if (corrAny) h = corridorHeight(x, z, h);
  const carve = riverCarve(x, z);
  if (carve > 0.001) {
    const m = bridgeMask(x, z);
    h -= RIVER_DEPTH * carve * (1 - m);
  }
  return h;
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

// dev / test hook: the very instance the game uses (module state: corridors, bridge zones) - not a re-import
if (typeof window !== "undefined") window.__T__ = { getTerrainHeight, getDistrict, riverInfluence, ACTIVE_MAP };
