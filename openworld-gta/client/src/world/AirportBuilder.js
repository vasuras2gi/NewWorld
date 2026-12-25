// =====================================================================================
//  BAYVIEW INTERNATIONAL — runway, taxiways, apron, terminal with jet bridges, control tower, hangars,
//  fuel farm, parked airliners and light aircraft.  Built per 72 m chunk: every element is given in world
//  coordinates and clipped / assigned to the chunk being built, so any chunk can be (re)built on its own.
// =====================================================================================
import { helpers } from "./DistrictBuilders";
import { AIRPORT } from "./maps/BayMap";

const Y = AIRPORT.y;
const TERM = { x0: -1245, x1: -1015, z0: 858, z1: 900 };
export const RUNWAY = { z: 1160, w: 44, x0: -1285, x1: -790 };
export const TAXI_Z = 1075;

// ------------------------------------------------------------------ aircraft models (local space, ground = 0, nose toward -z)
// returns { solid, glow }: parts { k:'b'|'c', c:color, o:[x,y,z], s:[sx,sy,sz], r:[rx,ry,rz] }
export function planeParts(kind, liv) {
  const solid = [], glow = [];
  const P = (color, ox, oy, oz, sx, sy, sz, ry = 0, bucket = solid) => bucket.push({ k: "b", c: color, o: [ox, oy, oz], s: [sx, sy, sz], r: [0, ry, 0] });
  const Cy = (color, ox, oy, oz, sx, sy, sz) => solid.push({ k: "c", c: color, o: [ox, oy, oz], s: [sx, sy, sz], r: [Math.PI / 2, 0, 0] });
  if (kind === "liner") {
    P(0xf8fafc, 0, 4.2, 0, 4.0, 4.2, 30);
    P(0xf8fafc, 0, 4.0, -17.5, 3.3, 3.6, 5);
    P(0xf1f5f9, 0, 3.7, -20.4, 2.2, 2.8, 1.6);
    P(0x0f172a, 0, 5.3, -19.1, 3.0, 0.9, 1.6);
    P(0xf8fafc, 0, 4.6, 17, 3.2, 3.4, 6);
    P(0x0f172a, 0, 4.9, -2, 4.06, 0.45, 27);
    P(liv, 0, 3.1, 0, 4.06, 0.45, 30);
    P(liv, 0, 8.6, 17.6, 0.55, 8.4, 5.5);
    P(0xf1f5f9, 0, 5.2, 18.6, 13, 0.45, 3.6);
    P(0xe2e8f0, -9.5, 3.4, 1.5, 17, 0.55, 5, 0.52);
    P(0xe2e8f0, 9.5, 3.4, 1.5, 17, 0.55, 5, -0.52);
    P(liv, -17.2, 4.4, 7.2, 0.4, 1.6, 2.2, 0.52);
    P(liv, 17.2, 4.4, 7.2, 0.4, 1.6, 2.2, -0.52);
    for (const sx of [-7.5, 7.5]) { Cy(0x94a3b8, sx, 2.1, -1.2, 2.5, 4.6, 2.5); Cy(0x475569, sx, 2.1, -3.7, 1.7, 0.3, 1.7); }
    P(0x334155, 0, 1.0, -12, 0.4, 2.2, 0.4); P(0x111827, 0, 0.5, -12, 1.2, 1.0, 0.5);
    for (const sx of [-2.4, 2.4]) { P(0x334155, sx, 1.1, 1.5, 0.4, 2.4, 0.4); P(0x111827, sx, 0.55, 1.5, 0.8, 1.1, 1.4); }
    P(0xef4444, -17.0, 4.5, 8.0, 0.35, 0.35, 0.35, 0, glow); P(0x22c55e, 17.0, 4.5, 8.0, 0.35, 0.35, 0.35, 0, glow);
    P(0xffffff, 0, 8.4, 20.2, 0.3, 0.3, 0.3, 0, glow);
  } else if (kind === "jet") {
    P(0xf1f5f9, 0, 2.6, 0, 2.2, 2.2, 13);
    P(0xf1f5f9, 0, 2.5, -7.6, 1.7, 1.8, 3.4);
    P(0x0f172a, 0, 3.2, -6.6, 1.5, 0.5, 1.6);
    P(liv, 0, 2.2, 0, 2.24, 0.3, 12);
    P(0xe2e8f0, -4.4, 2.1, 1.2, 8, 0.3, 2.6, 0.3); P(0xe2e8f0, 4.4, 2.1, 1.2, 8, 0.3, 2.6, -0.3);
    P(liv, 0, 5.0, 6.6, 0.35, 3.8, 2.6);
    P(0xe2e8f0, 0, 5.8, 7.2, 5.2, 0.3, 1.8);
    for (const sx of [-1.4, 1.4]) Cy(0x94a3b8, sx, 3.4, 5.8, 1.1, 3.0, 1.1);
    P(0x111827, 0, 0.5, -4.4, 0.8, 1.0, 0.6); P(0x111827, -1.2, 0.5, 1.2, 0.6, 1.0, 0.8); P(0x111827, 1.2, 0.5, 1.2, 0.6, 1.0, 0.8);
  } else {
    P(liv, 0, 1.4, 0, 1.5, 1.4, 6.4);
    P(0xf8fafc, 0, 1.5, -1, 1.55, 0.6, 2.6);
    P(0x0f172a, 0, 2.0, -1.4, 1.3, 0.6, 1.7);
    P(0xf8fafc, 0, 2.5, -0.4, 10.5, 0.2, 1.7);
    P(liv, 0, 1.3, 3.8, 0.2, 1.8, 1.4); P(0xf8fafc, 0, 1.5, 3.8, 3.4, 0.15, 0.9);
    P(0x1f2937, 0, 1.2, -3.5, 0.3, 0.3, 0.3); P(0x1f2937, 0, 1.3, -3.7, 0.15, 2.6, 0.15);
    P(0x334155, -1.1, 0.5, -0.8, 0.2, 1.0, 0.2); P(0x334155, 1.1, 0.5, -0.8, 0.2, 1.0, 0.2); P(0x111827, 0, 0.3, 3.2, 0.3, 0.6, 0.3);
  }
  return { solid, glow };
}

export function airportChunk(ctx) {
  const { p, worldX, worldZ, arch, glow, colliders } = ctx;
  const { B, G, C } = helpers(ctx);
  const H = 36; // half chunk
  const cx0 = worldX - H, cx1 = worldX + H, cz0 = worldZ - H, cz1 = worldZ + H;
  const inside = (x, z, m = 0) => x > cx0 - m && x <= cx1 + m && z > cz0 - m && z <= cz1 + m;
  if (cx1 < AIRPORT.x0 - 20 || cx0 > AIRPORT.x1 + 20 || cz1 < AIRPORT.z0 - 20 || cz0 > AIRPORT.z1 + 20) return;

  // axis-aligned slab/box in world coordinates, clipped to this chunk. y0..y1 are world heights.
  const rect = (color, x0, z0, x1, z1, y0, y1, bucket = arch) => {
    const a = Math.max(x0, cx0), b = Math.min(x1, cx1), c = Math.max(z0, cz0), d = Math.min(z1, cz1);
    if (b - a < 0.02 || d - c < 0.02) return;
    bucket.push({ geo: p.box, color, pos: [(a + b) / 2 - worldX, (y0 + y1) / 2, (c + d) / 2 - worldZ], scale: [b - a, y1 - y0, d - c] });
  };
  const solidRect = (x0, z0, x1, z1, topY, minY) => {
    const a = Math.max(x0, cx0), b = Math.min(x1, cx1), c = Math.max(z0, cz0), d = Math.min(z1, cz1);
    if (b - a < 0.1 || d - c < 0.1) return;
    colliders.push({ minX: a, maxX: b, minZ: c, maxZ: d, maxY: topY, top: topY, minY });
  };
  const box = (color, x, y, z, sx, sy, sz, rot, bucket = arch) => {
    if (!inside(x, z)) return;
    bucket.push({ geo: p.box, color, pos: [x - worldX, y, z - worldZ], scale: [sx, sy, sz], rot });
  };
  const cyl = (color, x, y, z, sx, sy, sz, rot, bucket = arch) => {
    if (!inside(x, z)) return;
    bucket.push({ geo: p.cyl, color, pos: [x - worldX, y, z - worldZ], scale: [sx, sy, sz], rot });
  };

  // ---------------------------------------------------------------- paving
  const ASPH = 0x2a303b, ASPH2 = 0x353c49, CONC = 0x8b919b, CONC2 = 0x7d838d, PAINT = 0xf1f5f9, YEL = 0xfacc15;
  rect(CONC, -1262, 896, -1000, 1050, Y, Y + 0.06);                    // passenger apron
  for (let x = -1262; x < -1000; x += 22) rect(CONC2, x, 896, x + 0.25, 1050, Y + 0.06, Y + 0.08); // expansion joints
  for (let z = 900; z < 1050; z += 25) rect(CONC2, -1262, z, -1000, z + 0.25, Y + 0.06, Y + 0.08);
  rect(CONC, -905, 925, -780, 1066, Y, Y + 0.06);                      // hangar apron
  rect(ASPH, -1288, TAXI_Z - 9, -785, TAXI_Z + 9, Y, Y + 0.07);        // parallel taxiway
  for (const x of [-1245, -1010, -815]) rect(ASPH, x - 9, TAXI_Z, x + 9, RUNWAY.z - RUNWAY.w / 2, Y, Y + 0.07); // links to the runway
  rect(ASPH, -1262, 1040, -1230, TAXI_Z, Y, Y + 0.07);                 // apron exit
  rect(ASPH2, RUNWAY.x0 - 4, RUNWAY.z - RUNWAY.w / 2, RUNWAY.x1 + 4, RUNWAY.z + RUNWAY.w / 2, Y, Y + 0.09); // runway
  // taxiway centre line + hold-short bars
  rect(YEL, -1288, TAXI_Z - 0.18, -785, TAXI_Z + 0.18, Y + 0.07, Y + 0.1);
  for (const x of [-1245, -1010, -815]) {
    rect(YEL, x - 0.18, TAXI_Z, x + 0.18, RUNWAY.z - RUNWAY.w / 2, Y + 0.07, Y + 0.1);
    for (let k = 0; k < 4; k++) rect(YEL, x - 9, RUNWAY.z - RUNWAY.w / 2 - 3 - k * 0.7, x + 9, RUNWAY.z - RUNWAY.w / 2 - 2.6 - k * 0.7, Y + 0.07, Y + 0.1);
  }
  // runway markings: edge lines, dashed centre line, thresholds ("piano keys"), touchdown zones
  rect(PAINT, RUNWAY.x0, RUNWAY.z - RUNWAY.w / 2 + 0.6, RUNWAY.x1, RUNWAY.z - RUNWAY.w / 2 + 1.0, Y + 0.09, Y + 0.11);
  rect(PAINT, RUNWAY.x0, RUNWAY.z + RUNWAY.w / 2 - 1.0, RUNWAY.x1, RUNWAY.z + RUNWAY.w / 2 - 0.6, Y + 0.09, Y + 0.11);
  for (let x = RUNWAY.x0 + 60; x < RUNWAY.x1 - 40; x += 40) rect(PAINT, x, RUNWAY.z - 0.45, x + 22, RUNWAY.z + 0.45, Y + 0.09, Y + 0.11);
  for (const [xa, dir] of [[RUNWAY.x0 + 6, 1], [RUNWAY.x1 - 6, -1]]) {
    for (let k = -6; k <= 6; k++) {
      if (k === 0) continue;
      const zc = RUNWAY.z + k * 2.9 - Math.sign(k) * 0.9;
      rect(PAINT, Math.min(xa, xa + dir * 24), zc - 0.7, Math.max(xa, xa + dir * 24), zc + 0.7, Y + 0.09, Y + 0.11);
    }
    for (const off of [150, 300]) for (const s of [-1, 1]) {
      const x = xa + dir * off;
      rect(PAINT, x - 9, RUNWAY.z + s * 6 - 1.1, x + 9, RUNWAY.z + s * 6 + 1.1, Y + 0.09, Y + 0.11);
    }
  }
  // runway designators "09" / "27" painted in bold block digits at each threshold
  {
    const seg = { 0: "abcdef", 2: "abdeg", 7: "abc", 9: "abcdfg" };
    const digit = (cxw, czw, d, sign) => { // cxw,czw = centre of one digit, digit height runs along x (toward the threshold)
      const hgt = 9, wid = 5.2, t = 1.1;
      const parts = { a: [-hgt / 2, 0, t, wid], d: [hgt / 2, 0, t, wid], g: [0, 0, t, wid], f: [-hgt / 4, -wid / 2, hgt / 2, t], b: [-hgt / 4, wid / 2, hgt / 2, t], e: [hgt / 4, -wid / 2, hgt / 2, t], c: [hgt / 4, wid / 2, hgt / 2, t] };
      for (const k of seg[d]) { const [ox, oz, sx, sz] = parts[k]; rect(PAINT, cxw + sign * ox - sx / 2, czw + oz - sz / 2, cxw + sign * ox + sx / 2, czw + oz + sz / 2, Y + 0.09, Y + 0.11); }
    };
    digit(RUNWAY.x0 + 62, RUNWAY.z - 4, 0, 1); digit(RUNWAY.x0 + 62, RUNWAY.z + 4, 9, 1);
    digit(RUNWAY.x1 - 62, RUNWAY.z - 4, 2, -1); digit(RUNWAY.x1 - 62, RUNWAY.z + 4, 7, -1);
  }
  // runway edge lights + approach lights (emissive)
  for (let x = RUNWAY.x0; x <= RUNWAY.x1; x += 32) for (const s of [-1, 1]) {
    const z = RUNWAY.z + s * (RUNWAY.w / 2 + 1.4);
    box(0xffffff, x, Y + 0.18, z, 0.6, 0.36, 0.6, undefined, glow);
  }
  for (let x = -1288; x <= -785; x += 30) for (const s of [-1, 1]) box(0x38bdf8, x, Y + 0.14, TAXI_Z + s * 10.2, 0.45, 0.28, 0.45, undefined, glow);
  for (let k = 1; k <= 9; k++) for (const x of [RUNWAY.x0 - k * 16, RUNWAY.x1 + k * 16]) box(k % 3 === 0 ? 0xef4444 : 0xffffff, x, Y + 0.3, RUNWAY.z, 0.7, 0.6, 3.4 + (k % 3) * 2.2, undefined, glow);

  // ---------------------------------------------------------------- terminal
  {
    const { x0, x1, z0, z1 } = TERM;
    const top = Y + 15;
    rect(0xe5e7eb, x0, z0, x1, z1, Y, top);                                   // main hall
    rect(0xcbd5e1, x0 - 0.3, z0 - 0.3, x1 + 0.3, z0 + 0.5, Y + 12.2, Y + 13); // cornice
    rect(0x38bdf8, x0 + 4, z1 - 0.1, x1 - 4, z1 + 0.35, Y + 2.2, Y + 11);     // airside glass wall
    rect(0x38bdf8, x0 + 4, z0 - 0.35, x1 - 4, z0 + 0.1, Y + 2.2, Y + 11);     // landside glass wall
    for (let x = x0 + 4; x < x1 - 4; x += 8) { rect(0xf8fafc, x, z1 - 0.2, x + 0.5, z1 + 0.5, Y + 1, Y + 12); rect(0xf8fafc, x, z0 - 0.5, x + 0.5, z0 + 0.2, Y + 1, Y + 12); }
    rect(0x94a3b8, x0 - 2, z0 - 2, x1 + 2, z1 + 2, top, top + 0.6);           // flat roof
    // long curved-look roof wave: stepped ribs
    for (let x = x0 + 6; x < x1 - 6; x += 12) rect(0xf1f5f9, x, z0 + 4, x + 7, z1 - 4, top + 0.6, top + 1.6);
    // airside canopy on columns
    rect(0xf8fafc, x0 + 6, z1 + 0.5, x1 - 6, z1 + 15, Y + 9.6, Y + 10.3);
    for (let x = x0 + 12; x <= x1 - 12; x += 22) { rect(0xcbd5e1, x - 0.5, z1 + 13.5, x + 0.5, z1 + 14.5, Y, Y + 9.6); solidRect(x - 0.5, z1 + 13.5, x + 0.5, z1 + 14.5, Y + 9.6); }
    // landside canopy over the drop-off
    rect(0xf8fafc, x0 + 20, z0 - 14, x1 - 20, z0 - 0.5, Y + 7.4, Y + 8.0);
    for (let x = x0 + 30; x <= x1 - 30; x += 20) { rect(0xcbd5e1, x - 0.4, z0 - 13, x + 0.4, z0 - 12.2, Y, Y + 7.4); solidRect(x - 0.4, z0 - 13, x + 0.4, z0 - 12.2, Y + 7.4); }
    // sign band
    rect(0x1d4ed8, x0 + 80, z0 - 0.7, x1 - 80, z0 + 0.1, Y + 13.2, Y + 15);
    rect(0xfde047, x0 + 82, z0 - 0.8, x1 - 82, z0 - 0.5, Y + 13.9, Y + 14.3, glow);
    solidRect(x0, z0, x1, z1, top);
    // jet bridges + cabs at four gates
    for (const gx of [-1215, -1160, -1105, -1050]) {
      rect(0x9ca3af, gx - 1.6, z1 + 0.2, gx + 1.6, z1 + 22, Y + 3.0, Y + 5.6);
      rect(0xcbd5e1, gx - 2.0, z1 + 22, gx + 2.0, z1 + 25, Y + 2.8, Y + 5.9);
      rect(0x475569, gx - 0.4, z1 + 4, gx + 0.4, z1 + 5, Y, Y + 3.0);
      rect(0x475569, gx - 0.4, z1 + 18, gx + 0.4, z1 + 19, Y, Y + 3.0);
      solidRect(gx - 1.6, z1 + 0.2, gx + 1.6, z1 + 22, Y + 5.6, Y + 3.0);
      rect(0xfacc15, gx - 0.25, z1 + 28, gx + 0.25, z1 + 52, Y + 0.09, Y + 0.12); // stand lead-in line
    }
  }

  // ---------------------------------------------------------------- control tower
  {
    const tx = -975, tz = 960;
    rect(0xd1d5db, tx - 5, tz - 5, tx + 5, tz + 5, Y, Y + 34);
    rect(0x94a3b8, tx - 5.2, tz - 5.2, tx + 5.2, tz + 5.2, Y + 8, Y + 8.6);
    rect(0x94a3b8, tx - 5.2, tz - 5.2, tx + 5.2, tz + 5.2, Y + 21, Y + 21.6);
    rect(0x64748b, tx - 9.5, tz - 9.5, tx + 9.5, tz + 9.5, Y + 34, Y + 35.2);
    rect(0x38bdf8, tx - 9, tz - 9, tx + 9, tz + 9, Y + 35.2, Y + 39.6);
    for (const [ax, az] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) rect(0x334155, tx + ax - 0.35, tz + az - 0.35, tx + ax + 0.35, tz + az + 0.35, Y + 35.2, Y + 39.6);
    rect(0x475569, tx - 10, tz - 10, tx + 10, tz + 10, Y + 39.6, Y + 40.5);
    rect(0x9ca3af, tx - 0.3, tz - 0.3, tx + 0.3, tz + 0.3, Y + 40.5, Y + 52);
    rect(0xef4444, tx - 0.6, tz - 0.6, tx + 0.6, tz + 0.6, Y + 51.4, Y + 52.4, glow);
    rect(0xfde68a, tx - 8.8, tz - 8.8, tx + 8.8, tz + 8.8, Y + 38.3, Y + 38.6, glow);
    solidRect(tx - 5, tz - 5, tx + 5, tz + 5, Y + 55);
  }

  // ---------------------------------------------------------------- hangars
  for (const hz of [935, 995]) {
    const x0 = -885, x1 = -815, z0 = hz, z1 = hz + 50;
    rect(0x9aa3af, x0, z0, x1, z1, Y, Y + 11);
    rect(0xb6bec9, x0 - 0.5, z0 - 0.5, x1 + 0.5, z1 + 0.5, Y + 11, Y + 12.4);
    rect(0xcfd6df, x0 + 3, z0 + 3, x1 - 3, z1 - 3, Y + 12.4, Y + 14.2);
    rect(0x1f2937, x0 - 0.25, z0 + 5, x0 + 0.1, z1 - 5, Y, Y + 9.6);                // door opening (west face)
    for (let z = z0 + 5; z < z1 - 5; z += 8) rect(0x374151, x0 - 0.3, z, x0 + 0.1, z + 0.4, Y, Y + 9.6);
    rect(0xfacc15, x0 - 0.4, z0 + 5, x0 + 0.1, z1 - 5, Y + 9.6, Y + 10.2, glow);
    solidRect(x0, z0, x1, z1, Y + 14.2);
  }

  // ---------------------------------------------------------------- fuel farm + service buildings
  for (const tz of [955, 985, 1015]) {
    cyl(0xe5e7eb, -1272, Y + 5.5, tz, 18, 11, 18);
    cyl(0xdc2626, -1272, Y + 11.4, tz, 18.4, 0.5, 18.4);
    if (inside(-1272, tz, 12)) solidRectCirc(-1272, tz, 9, Y + 11);
  }
  function solidRectCirc(x, z, r, topY) { solidRect(x - r, z - r, x + r, z + r, topY); }
  rect(0xcbd5e1, -1262, 1030, -1238, 1046, Y, Y + 5);                 // ground-service depot
  rect(0x475569, -1262.3, 1029.7, -1237.7, 1046.3, Y + 5, Y + 5.6);
  rect(0x1d4ed8, -1262.1, 1033, -1237.9, 1036, Y + 2, Y + 3.4);
  solidRect(-1262, 1030, -1238, 1046, Y + 5.6);
  rect(0xd1d5db, -1000, 1040, -984, 1056, Y, Y + 4);                  // fire station
  rect(0xdc2626, -999.5, 1040.2, -984.5, 1040.9, Y + 0.5, Y + 3.2);
  rect(0x7f1d1d, -1000.4, 1039.8, -983.6, 1056.4, Y + 4, Y + 4.6);
  solidRect(-1000, 1040, -984, 1056, Y + 4.6);

  // ---------------------------------------------------------------- aircraft
  const plane = (x, z, yaw, kind, liv) => {
    if (!inside(x, z, 26)) return;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const { solid: sp, glow: gp } = planeParts(kind, liv);
    for (const [list, bucket] of [[sp, arch], [gp, glow]]) for (const q of list) {
      const wx = x + q.o[0] * c + q.o[2] * s, wz = z - q.o[0] * s + q.o[2] * c;
      if (!inside(wx, wz)) continue;
      bucket.push({ geo: q.k === "c" ? p.cyl : p.box, color: q.c, pos: [wx - worldX, Y + q.o[1], wz - worldZ], scale: q.s, rot: [q.r[0], q.r[1] + yaw, q.r[2]] });
    }
    // axis-aligned collision for the yaw we use (multiples of 90 degrees)
    const swap = Math.abs(Math.sin(yaw)) > 0.5;
    const hx = kind === "liner" ? 2.1 : kind === "jet" ? 1.2 : 0.8, hz = kind === "liner" ? 20 : kind === "jet" ? 8.5 : 3.7;
    const top = kind === "liner" ? 9.5 : kind === "jet" ? 5.2 : 2.6;
    { const ax = swap ? hz : hx, az = swap ? hx : hz; solidRect(x - ax, z - az, x + ax, z + az, Y + top); }
    const wx2 = kind === "liner" ? 17.5 : kind === "jet" ? 8.6 : 5.3, wz2 = kind === "liner" ? 4.2 : kind === "jet" ? 2.0 : 0.9, wt = kind === "liner" ? 3.9 : 2.6;
    solidRectSwap(x, z, wx2, wz2, swap, wt);
  };
  function solidRectSwap(x, z, hx, hz, swap, top) { const ax = swap ? hz : hx, az = swap ? hx : hz; solidRect(x - ax, z - az, x + ax, z + az, Y + top); }
  const libs = [0xdc2626, 0x2563eb, 0x16a34a, 0xf59e0b, 0x7c3aed, 0x0891b2];
  // gates 2-4 are served by the live air traffic (AirTraffic.js); gate 1 keeps a parked airliner
  plane(-1215, 951, 0, "liner", libs[0]);
  plane(-1230, 1005, Math.PI / 2, "liner", libs[4]);                 // taxiing-out stand
  plane(-905, 1050, Math.PI / 2, "jet", 0x1d4ed8);
  plane(-925, 975, Math.PI / 2, "jet", 0xdc2626);
  plane(-930, 940, Math.PI / 2, "light", 0xf59e0b); plane(-940, 1010, Math.PI / 2, "light", 0x0ea5e9); plane(-1000, 1030, 0, "light", 0xdc2626);
  plane(-1190, 1138 - 2, Math.PI / 2, "liner", 0x0891b2);              // holding at the runway threshold link

  // ---------------------------------------------------------------- ground equipment & details
  const tug = (x, z, yaw, col) => { const c = Math.cos(yaw), s = Math.sin(yaw); const q = (cc, ox, oy, oz, sx, sy, sz) => box(cc, x + ox * c + oz * s, Y + oy, z - ox * s + oz * c, sx, sy, sz, [0, yaw, 0]); q(col, 0, 0.7, 0, 1.5, 0.9, 2.6); q(0x0f172a, 0, 1.3, -0.5, 1.3, 0.5, 1.0); q(0x111827, 0, 0.3, 0, 1.6, 0.4, 2.2); solidRect(x - 1, z - 1.5, x + 1, z + 1.5, Y + 1.8); };
  const cart = (x, z, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); box(0x6b7280, x, Y + 0.6, z, 1.7, 0.25, 2.8, [0, yaw, 0]); box(0x1d4ed8, x, Y + 1.2, z, 1.5, 1.0, 2.4, [0, yaw, 0]); void c; void s; solidRect(x - 0.9, z - 1.4, x + 0.9, z + 1.4, Y + 1.8); };
  [[-1212, 985, 0.2], [-1158, 990, -0.3], [-1100, 982, 0.1], [-1056, 988, 0]].forEach(([x, z, yaw], i) => { tug(x, z, yaw, i % 2 ? 0xf59e0b : 0xfacc15); cart(x + 4, z + 1, yaw); cart(x + 4, z + 5, yaw); });
  box(0xdc2626, -992, Y + 1.3, 1062, 3, 2.2, 9, [0, 0, 0]); box(0xf8fafc, -992, Y + 2.7, 1062, 2.4, 0.6, 7, [0, 0, 0]); solidRect(-993.5, 1057.5, -990.5, 1066.5, Y + 3.2);
  // windsocks
  for (const [x, z] of [[-1040, 1120], [-860, 1200]]) { cyl(0x9ca3af, x, Y + 4.5, z, 0.25, 9, 0.25); box(0xf97316, x + 1.6, Y + 8.6, z, 3.2, 0.9, 0.9); box(0xf8fafc, x + 0.6, Y + 8.6, z, 0.9, 1.0, 1.0); }
  // boundary fence along the south edge and a service gate road marking
  for (let x = -1290; x <= -780; x += 6) box(0x9ca3af, x, Y + 1.2, 1218, 0.15, 2.4, 6.1);
  rect(0x64748b, -1290, 1217.9, -780, 1218.1, Y + 2.4, Y + 2.5);
  // approach beacon + lamp posts along the apron
  for (let x = -1250; x <= -1010; x += 40) { cyl(0x475569, x, Y + 6, 1052, 0.3, 12, 0.3); box(0xfef3c7, x, Y + 12.2, 1052, 2.4, 0.3, 0.6, undefined, glow); }
  for (let x = -1250; x <= -1010; x += 40) { cyl(0x475569, x, Y + 5, 835, 0.3, 10, 0.3); box(0xfef3c7, x, Y + 10.2, 835, 2.0, 0.3, 0.6, undefined, glow); }
  // palms + planters in the forecourt
  for (let x = -1240; x <= -1020; x += 28) { const pz = 848; if (inside(x, pz) && ctx.palm) ctx.palm(x - worldX, pz - worldZ); }
}
