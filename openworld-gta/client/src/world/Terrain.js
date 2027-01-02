// =====================================================================================
//  WORLD LAYOUT  (3000m x 3000m, origin = Bayview Central) - the data lives in maps/BayMap.js
// =====================================================================================

import * as BAYMAP from "./maps/BayMap";

// Bayview is the only world (the first island was retired).
export const ACTIVE_MAP = "bay";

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
export const MOUNTAIN_TOWNS = BAYMAP.MOUNTAIN_TOWNS;
export function getMountainTown(x, z, pad = 0) {
  for (let i = 0; i < MOUNTAIN_TOWNS.length; i++) {
    const t = MOUNTAIN_TOWNS[i];
    if (Math.hypot(x - t.x, z - t.z) < t.r + pad) return t;
  }
  return null;
}
export const MEERUT_BOX = BAYMAP.MEERUT_BOX;
export const TEMPLE_CHUNK = BAYMAP.TEMPLE_CHUNK;
export function inMeerut(x, z, pad = 0) {
  return Math.abs(x - MEERUT_BOX.x) < MEERUT_BOX.hx + pad && Math.abs(z - MEERUT_BOX.z) < MEERUT_BOX.hz + pad;
}

// ---- themed towns (3x3 chunks each, centred on a chunk centre) ----
export const TOWNS = BAYMAP.TOWNS;
export function getTown(x, z, pad = 0) {
  for (let i = 0; i < TOWNS.length; i++) {
    const t = TOWNS[i];
    if (Math.abs(x - t.x) < t.hx + pad && Math.abs(z - t.z) < t.hz + pad) return t;
  }
  return null;
}
const LEVELLED = [...BAYMAP.MIX_CITIES, ...TOWNS];
const townLevel = new Map();
function applyTowns(x, z, h) {
  for (let i = 0; i < LEVELLED.length; i++) {
    const t = LEVELLED[i];
    const d = Math.max(Math.abs(x - t.x) - t.hx, Math.abs(z - t.z) - t.hz);
    if (d >= 40) continue;
    let y = townLevel.get(t.id);
    if (y === undefined) { y = t.level ?? Math.max(1.2, baseTerrain(t.x, t.z)); townLevel.set(t.id, y); }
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
  return BAYMAP.areaName(x, z);
}

export const DISTRICT_NAMES = BAYMAP.DISTRICT_NAMES;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function getDistrict(cx, cz) {
  const wx = (cx + 0.5) * ROAD_CONFIG.chunkSize;
  const wz = (cz + 0.5) * ROAD_CONFIG.chunkSize;
  if (getMountainTown(wx, wz, 22)) return "alptown";
  if (inMeerut(wx, wz, -20)) return "meerut";
  if (BAYMAP.inRangpur(wx, wz) && BAYMAP.district(cx, cz, wx, wz, ROAD_CONFIG.chunkSize) === "grove") return "meerut";
  if (BAYMAP.MIX_CITIES.includes(BAYMAP.cityAt(wx, wz))) return "meerut";
  if (getTown(wx, wz, 1)) return "town";
  return BAYMAP.district(cx, cz, wx, wz, ROAD_CONFIG.chunkSize);
}

// ===================================== RIVERS & LAKE =====================================
const RIVER_DEPTH = 3.6;
export const RIVER_WATER_Y = -1.0;

// LAKE (Vinewood hills)
export const LAKES = BAYMAP.LAKES;

// every river / canal as one generic description: axis "x" = runs west-east (z = centre(x)), "z" = north-south
export const RIVERS = BAYMAP.RIVERS;

// is this point a beach (sand colour on the ground)?
export function isBeachAt(x, z) {
  return BAYMAP.isBeachAt(x, z);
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
  return BAYMAP.baseTerrain(x, z);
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
  let h = baseTerrain(x, z);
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
