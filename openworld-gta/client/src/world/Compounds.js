// =====================================================================================
//  COMPOUNDS — big set-piece sites that take over a whole chunk interior:
//  castle fortress, army base, villa estate, police station compound, government capitol.
//  Everything is merged geometry (coloured parts) + box colliders with walkable `top`s,
//  so rooftops / battlements / watch-towers are part of the parkour playground.
// =====================================================================================
import { makeRng } from "./DistrictBuilders";
import { getDistrict } from "./Terrain";

// a few guaranteed showpieces close to the start, the rest is scattered by hash
// candidate chunks near the start (the ones whose footprint is free of roads / steep ground get built)
const NEAR = "-4,-4 -4,-3 -4,-2 -4,1 -4,2 -4,3 -3,-4 -3,-3 -2,-3 -2,-2 -2,1 -2,3 -1,-3 1,-3 1,-2 1,3 2,-4 2,-3 3,-4 3,-3 3,-2 3,2 3,1 3,3 5,-1 5,1 5,3".split(" ");
const NEAR_KINDS = ["government", "police", "villa"];
const FORCED = Object.fromEntries(NEAR.map((k, i) => [k, NEAR_KINDS[i % 3]]));

const RATES = {
  hills: [["castle", 0.12], ["villa", 0.2]],
  forest: [["castle", 0.12]],
  frost: [["castle", 0.14]],
  mountains: [["castle", 0.1]],
  grove: [["villa", 0.25], ["police", 0.15]],
  downtown: [["government", 0.1], ["police", 0.15]],
  desert: [["army", 0.2], ["villa", 0.15]],
  industrial: [["army", 0.16], ["police", 0.14]],
  cyberpunk: [["police", 0.12], ["government", 0.12]],
};

const hashOf = (cx, cz) => makeRng((cx * 374761393) ^ (cz * 668265263) ^ 0x51ed27)();
const rateSum = (district) => (RATES[district] || []).reduce((a, [, r]) => a + r, 0);

export function compoundKind(district, cx, cz) {
  if (Math.abs(cx) + Math.abs(cz) < 3) return null; // keep the spawn area as it was
  if (import.meta.env?.DEV && globalThis.__FORCE_CK && (district === "downtown" || district === "grove")) return globalThis.__FORCE_CK;
  const f = FORCED[`${cx},${cz}`];
  if (f && (district === "downtown" || district === "grove" || district === "hills" || district === "cyberpunk")) return f;
  const table = RATES[district];
  if (!table) return null;
  const h = hashOf(cx, cz);
  // spacing: if a neighbouring chunk is also a candidate with a lower roll, it wins and this one stays a normal block
  // (stops castles / bases from fusing into one giant tangle)
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    if (!dx && !dz) continue;
    const nh = hashOf(cx + dx, cz + dz);
    if (nh < h && nh < rateSum(getDistrict(cx + dx, cz + dz))) return null;
  }
  let acc = 0;
  for (const [kind, rate] of table) {
    acc += rate;
    if (h < acc) return kind;
  }
  return null;
}

export const COMPOUND_NAMES = { castle: "Castle", army: "Army Base", villa: "Villa Estate", police: "Police Station", government: "Government House" };

const STONE = 0x9ca3af, STONE_D = 0x6b7280, SAND = 0xd6c9a8, WHITE = 0xf1f5f9, ASPH = 0x2b2f36, GRASS = 0x4d7c0f, OLIVE = 0x5a6b3a, OLIVE_D = 0x3f4a2a;

export function buildCompound(kind, ctx, spawnEnterable, cx, cz) {
  const { p, arch, detail, glow, colliders, worldX, worldZ, clear, height } = ctx;
  // sample the whole footprint (plus a margin) for roads: a centre + corner test misses roads that cut across an edge
  for (let gx = -28; gx <= 28; gx += 8) for (let gz = -28; gz <= 28; gz += 8) {
    if (!clear(worldX + gx, worldZ + gz, 8, 8, 1.0)) { buildCompound.fail = `${cx},${cz} roads`; return false; }
  }

  // ---- levelled platform: stand on the highest ground, hide the slope under a foundation ----
  let hi = -Infinity, lo = Infinity;
  for (const dx of [-28, 0, 28]) for (const dz of [-28, 0, 28]) {
    const h = height(worldX + dx, worldZ + dz);
    if (h > hi) hi = h;
    if (h < lo) lo = h;
  }
  const relief = hi - lo;
  if (relief > (kind === "castle" ? 4.2 : 1.8) || lo < -0.4) { buildCompound.fail = `${cx},${cz} relief ${relief.toFixed(1)} lo ${lo.toFixed(1)}`; return false; }
  const cy = hi + 0.1;

  const B = (c, x, y, z, sx, sy, sz, rot) => arch.push({ geo: p.box, color: c, pos: [x, y, z], scale: [sx, sy, sz], rot });
  const D = (c, x, y, z, sx, sy, sz, rot) => detail.push({ geo: p.box, color: c, pos: [x, y, z], scale: [sx, sy, sz], rot });
  const G = (c, x, y, z, sx, sy, sz, rot) => glow.push({ geo: p.box, color: c, pos: [x, y, z], scale: [sx, sy, sz], rot });
  const Cy = (c, x, y, z, d, h) => arch.push({ geo: p.cyl, color: c, pos: [x, y, z], scale: [d, h, d] });
  const solid = (x, z, hx, hz, top, minY) =>
    colliders.push({ minX: worldX + x - hx, maxX: worldX + x + hx, minZ: worldZ + z - hz, maxZ: worldZ + z + hz, maxY: top + 0.9, top, minY });
  const block = (c, x, z, w, d, h, y0 = cy, collide = true) => {
    B(c, x, y0 + h / 2, z, w, h, d);
    if (collide) solid(x, z, w / 2, d / 2, y0 + h);
  };
  const tree = (x, z) => ctx.tree(x, z, false);

  // foundation slab + steps on the south edge so people / cars can reach the platform
  const depth = cy - lo + 3;
  B(kind === "castle" ? STONE_D : kind === "army" ? 0x4b5563 : 0xa8a29e, 0, cy - depth / 2, 0, 58, depth, 58);
  if (relief > 0.45) {
    const hS = height(worldX, worldZ + 34);
    const n = Math.max(1, Math.ceil((cy - hS) / 0.62));
    for (let i = 0; i < n; i++) {
      const y = cy - (i + 1) * ((cy - hS) / n);
      const topY = y + 0.0;
      B(0x9ca3af, 0, topY - 1.2, 29 + 0.8 * (i + 0.5), 12, 2.4, 0.8);
      solid(0, 29 + 0.8 * (i + 0.5), 6, 0.4, topY, topY - 2.4);
    }
  }

  if (kind === "castle") {
    // ---------------- curtain walls with battlements, corner towers, gatehouse, keep ----------------
    const WH = 9, T = 2.6, E = 25;
    const wall = (x0, x1, z0, z1) => {
      const cxm = (x0 + x1) / 2, czm = (z0 + z1) / 2, w = Math.abs(x1 - x0) + (x0 === x1 ? T : 0), d = Math.abs(z1 - z0) + (z0 === z1 ? T : 0);
      block(STONE, cxm, czm, w, d, WH);
      {
        // masonry detailing: battered plinth, string course, arrow slits, machicolation corbels under the parapet
        B(STONE_D, cxm, cy + 0.8, czm, w + 0.7, 1.6, d + 0.7);
        B(0xb3b9c3, cxm, cy + WH * 0.56, czm, w + 0.18, 0.28, d + 0.18);
        B(0x7b818c, cxm, cy + WH - 0.05, czm, w + 0.5, 0.3, d + 0.5);
        const hz = z0 === z1, ln = hz ? w : d, os = hz ? Math.sign(czm) || 1 : Math.sign(cxm) || 1;
        for (let t = -ln / 2 + 3; t < ln / 2 - 1; t += 5.2) {
          const sxp = hz ? cxm + t : cxm + os * (T / 2 + 0.05), szp = hz ? czm + os * (T / 2 + 0.05) : czm + t;
          D(0x1c1917, sxp, cy + 5.0, szp, hz ? 0.32 : 0.1, 1.5, hz ? 0.1 : 0.32);
          D(0x57534e, sxp, cy + 5.0, szp - (hz ? 0 : 0), hz ? 0.7 : 0.06, 1.9, hz ? 0.06 : 0.7);
        }
        for (let t = -ln / 2 + 1.2; t < ln / 2; t += 2.6) {
          const mx = hz ? cxm + t : cxm + os * (T / 2 + 0.2), mz = hz ? czm + os * (T / 2 + 0.2) : czm + t;
          D(0x858b96, mx, cy + WH - 0.55, mz, 0.7, 0.8, 0.7);
        }
      }
      const horiz = z0 === z1, len = horiz ? w : d;
      for (let t = -len / 2 + 1.2; t < len / 2; t += 2.6) {
        for (const side of [-1, 1]) {
          const mx = horiz ? cxm + t : cxm + side * (T / 2 - 0.3), mz = horiz ? czm + side * (T / 2 - 0.3) : czm + t;
          D(0xb6bcc6, mx, cy + WH + 0.6, mz, 1.1, 1.2, 1.1);
        }
      }
    };
    wall(-E, E, -E, -E);
    wall(-E, -E, -E, E);
    wall(E, E, -E, E);
    wall(-E, -6, E, E); // south wall with an 12 m gate
    wall(6, E, E, E);
    B(STONE_D, 0, cy + WH + 0.5, E, 12.4, 1.0, T + 0.2); // arch lintel over the gate
    solid(0, E, 6.2, T / 2 + 0.1, cy + WH + 1.0, cy + 5.6);
    // drawbridge + torches + banners
    B(0x78350f, 0, cy + 0.12, E + 5, 8.6, 0.26, 10);
    // raised portcullis: iron grid hanging in the top of the gate arch + heavy lintel stones
    for (let t = -5.2; t <= 5.2; t += 0.8) D(0x292524, t, cy + 7.6, E + 0.3, 0.12, 4.0, 0.12);
    for (let k = 0; k < 3; k++) D(0x292524, 0, cy + 6.0 + k * 1.5, E + 0.3, 11.0, 0.14, 0.14);
    for (let t = -5.2; t <= 5.2; t += 0.8) D(0x292524, t, cy + 5.45, E + 0.3, 0.1, 0.5, 0.1);
    for (let k = -5; k <= 5; k++) B(k % 2 ? 0x8b919b : 0xa1a7b1, k * 1.2, cy + WH + 0.5, E + 1.25, 1.18, 1.0, 0.25);
    for (let i = 0; i < 6; i++) D(0x5b3a1e, -3.6 + i * 1.44, cy + 0.3, E + 5, 1.34, 0.05, 9.8); // drawbridge planks
    for (const s of [-1, 1]) {
      G(0xc2410c, s * 4.6, cy + 3.6, E + 1.4, 0.3, 0.5, 0.3);
      B(0x57534e, s * 4.6, cy + 2.6, E + 1.4, 0.2, 2.6, 0.2);
      B(0x991b1b, s * 7.4, cy + 7.2, E + 1.35, 1.4, 3.2, 0.12);
    }
    // corner towers
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      Cy(STONE_D, sx * E, cy + 8, sz * E, 8.6, 16);
      solid(sx * E, sz * E, 4.1, 4.1, cy + 16);
      Cy(0x4b5563, sx * E, cy + 16.3, sz * E, 9.4, 0.8);
      arch.push({ geo: p.roofPyramid, color: 0x7f1d1d, pos: [sx * E, cy + 19.6, sz * E], scale: [10.0, 6.0, 10.0] });
      G(0xb7791f, sx * E, cy + 11, sz * E + sz * 4.35, 0.5, 1.1, 0.1);
      G(0xb7791f, sx * E + sx * 4.35, cy + 11, sz * E, 0.1, 1.1, 0.5);
      // stone bands, outward arrow slits, flag on the spire
      for (const by of [4.5, 12.5]) Cy(0x7b818c, sx * E, cy + by, sz * E, 9.0, 0.4);
      for (let a = 0; a < 8; a++) {
        const an = a * Math.PI / 4 + 0.39;
        D(0x1c1917, sx * E + Math.cos(an) * 4.35, cy + 8.2, sz * E + Math.sin(an) * 4.35, 0.18, 1.6, 0.18, [0, -an, 0]);
      }
      B(0x44403c, sx * E, cy + 24.4, sz * E, 0.1, 3.2, 0.1);
      B(0xb91c1c, sx * E + 0.95, cy + 25.3, sz * E, 1.8, 1.0, 0.05);
    }
    // great keep
    block(0x8b8f98, 0, -8, 20, 18, 21);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      Cy(STONE_D, sx * 10, cy + 12.5, -8 + sz * 9, 4.4, 25);
      solid(sx * 10, -8 + sz * 9, 2.2, 2.2, cy + 25);
      arch.push({ geo: p.roofPyramid, color: 0x1e3a8a, pos: [sx * 10, cy + 28.2, -8 + sz * 9], scale: [5.2, 6.4, 5.2] });
    }
    for (let t = -9; t <= 9; t += 2.4) for (const zz of [-17, 1]) D(0xb6bcc6, t, cy + 21.6, zz + (zz < -8 ? 0.3 : -0.3), 1.1, 1.2, 1.1);
    for (let f = 0; f < 3; f++) for (let k = -6; k <= 6; k += 4) G(0xb7791f, k, cy + 5 + f * 6, 1.07, 0.7, 1.3, 0.1);
    B(0x44403c, 0, cy + 2.2, 1.3, 4.0, 4.4, 0.3); // keep door
    // keep: buttresses, window frames & sills, door arch with iron studs, hanging banners, string courses
    for (const bx of [-8.6, 8.6]) { B(STONE_D, bx, cy + 9, 1.45, 1.4, 18, 0.9); B(0x7b818c, bx, cy + 18.2, 1.45, 1.7, 0.4, 1.2); }
    for (const sd of [-1, 1]) for (const bz of [-14, -8, -2]) { B(STONE_D, sd * 10.4, cy + 8, bz, 0.9, 16, 1.2); B(0x7b818c, sd * 10.4, cy + 16.2, bz, 1.2, 0.4, 1.5); }
    for (const by of [7.5, 14.5]) B(0xb3b9c3, 0, cy + by, -8, 20.5, 0.35, 18.5);
    for (let f = 0; f < 3; f++) for (let k = -6; k <= 6; k += 4) {
      B(0x57534e, k, cy + 5 + f * 6, 1.02, 1.15, 1.75, 0.08);
      B(0xc8ced8, k, cy + 4.1 + f * 6, 1.25, 1.6, 0.18, 0.5);
      D(0x1c1917, k, cy + 5 + f * 6, 1.12, 0.06, 1.3, 0.05);
    }
    B(0x57534e, 0, cy + 4.7, 1.35, 4.8, 0.7, 0.4);
    for (const sx of [-1, 1]) { B(0x57534e, sx * 2.5, cy + 2.4, 1.35, 0.7, 4.8, 0.4); for (let k = 0; k < 4; k++) D(0x292524, sx * 1.0, cy + 0.8 + k * 0.95, 1.5, 0.16, 0.16, 0.1); }
    for (const sx of [-1, 1]) B(0x991b1b, sx * 5.2, cy + 10.5, 1.12, 1.6, 4.2, 0.08);
    // keep steps (climbable)
    for (let i = 0; i < 4; i++) { block(0x9ca3af, 0, 2.6 + i * 0.0 + (3 - i) * 0.9, 9 - i * 1.2, 1.2, 0.5 * (i + 1)); }
    // courtyard: well, stalls, crates, cannon, hay
    Cy(0x78716c, 12, cy + 0.6, 12, 2.6, 1.2);
    solid(12, 12, 1.3, 1.3, cy + 1.2);
    for (let i = 0; i < 4; i++) {
      const x = -16 + i * 3.2, z = 14;
      block(0xb45309, x, z, 1.6, 1.6, 1.4);
      B(0xdc2626, x, cy + 2.7, z, 2.2, 0.12, 2.2);
      B(0x57534e, x - 0.9, cy + 1.7, z - 0.9, 0.12, 3.4, 0.12);
      B(0x57534e, x + 0.9, cy + 1.7, z + 0.9, 0.12, 3.4, 0.12);
    }
    block(0x3f3f46, -18, 4, 3.2, 1.2, 1.0);
    arch.push({ geo: p.cyl, color: 0x27272a, pos: [-18, cy + 1.45, 4], rot: [0, 0, Math.PI / 2], scale: [0.7, 3.2, 0.7] });
    for (let i = 0; i < 5; i++) block(0xcaa24a, 15 + (i % 2) * 1.8, 4 - Math.floor(i / 2) * 1.8, 1.7, 1.7, 1.1 + (i % 3) * 0.5);
    // wall-walk stairs
    for (let i = 0; i < 14; i++) block(0x9ca3af, -E + 3.2, 20 - i * 1.5, 2.6, 1.5, 0.65 * (i + 1));
    ctx.tree && [[-20, -20], [20, -20]].forEach(([x, z]) => tree(x, z));
  } else if (kind === "army") {
    // ---------------- fence, gate, guard towers, hangar, barracks, HQ, helipad, armour ----------------
    const E = 28;
    B(0x4b5563, 0, cy + 0.02, 0, 58, 0.06, 58);
    const fence = (x0, z0, x1, z1) => {
      const horiz = z0 === z1, len = Math.abs(horiz ? x1 - x0 : z1 - z0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      D(0x94a3b8, mx, cy + 1.6, mz, horiz ? len : 0.08, 3.2, horiz ? 0.08 : len);
      D(0x475569, mx, cy + 3.25, mz, horiz ? len : 0.14, 0.14, horiz ? 0.14 : len);
      for (let t = 0; t <= len; t += 4) D(0x475569, horiz ? x0 + t * Math.sign(x1 - x0 || 1) : x0, cy + 1.7, horiz ? z0 : z0 + t * Math.sign(z1 - z0 || 1), 0.16, 3.4, 0.16);
      solid(mx, mz, horiz ? len / 2 : 0.2, horiz ? 0.2 : len / 2, cy + 3.3);
    };
    fence(-E, -E, E, -E); fence(-E, -E, -E, E); fence(E, -E, E, E);
    fence(-E, E, -7, E); fence(7, E, E, E);
    // gate: barrier arm + guard booth
    B(0xdc2626, -3, cy + 1.0, E, 6, 0.18, 0.18); B(0xf8fafc, 0, cy + 1.0, E, 0.5, 0.18, 0.2);
    block(0x65705a, 9.5, E - 1.5, 3.2, 3.2, 3.0);
    G(0x93c5fd, 9.5, cy + 2.0, E - 3.12, 2.0, 0.7, 0.1);
    // watch towers on the corners
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (E - 2), z = sz * (E - 2);
      for (const lx of [-1, 1]) for (const lz of [-1, 1]) B(0x57534e, x + lx * 1.2, cy + 3.5, z + lz * 1.2, 0.35, 7, 0.35);
      block(OLIVE, x, z, 3.6, 3.6, 2.2, cy + 7.0);
      B(0x374151, x, cy + 9.5, z, 4.2, 0.3, 4.2);
      G(0xfde68a, x, cy + 8.4, z + sz * 1.82, 2.4, 0.5, 0.08);
      solid(x, z, 1.9, 1.9, cy + 9.4, cy + 6.9);
    }
    // hangar (vaulted)
    arch.push({ geo: p.cyl, color: 0x6b7280, pos: [-12, cy + 4, -17], rot: [0, 0, Math.PI / 2], scale: [8.0, 22, 14] });
    B(0x4b5563, -12, cy + 2.0, -17, 21.6, 4.0, 14);
    B(0x1f2937, -12, cy + 3.0, -9.95, 12, 6, 0.2);
    solid(-12, -17, 11, 7, cy + 8.6);
    // barracks
    for (let i = 0; i < 2; i++) {
      block(OLIVE, 14, -22 + i * 9, 16, 6.2, 4.0);
      B(OLIVE_D, 14, cy + 4.25, -22 + i * 9, 16.6, 0.5, 6.8);
      for (let k = -6; k <= 6; k += 3) G(0xfde68a, 14 + k, cy + 2.4, -22 + i * 9 + 3.15, 1.2, 0.8, 0.08);
    }
    // HQ
    spawnEnterable({ type: "office", lx: 15, lz: 6, baseY: cy, w: 14, h: 5.4, d: 11, doorSide: "S" });
    // helipad
    arch.push({ geo: p.cyl, color: 0x374151, pos: [-14, cy + 0.12, 14], scale: [15, 0.24, 15] });
    G(0xf8fafc, -14, cy + 0.27, 14, 0.9, 0.04, 6.0); G(0xf8fafc, -14, cy + 0.27, 14, 4.2, 0.04, 0.9);
    solid(-14, 14, 7.2, 7.2, cy + 0.24);
    // armour: 2 tanks, 2 humvees, fuel tanks, radar, flag
    const tank = (x, z, yaw) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      B(OLIVE_D, x, cy + 0.85, z, 3.4, 1.0, 6.4, [0, yaw, 0]);
      B(0x1f2937, x - c * 1.75, cy + 0.5, z + s * 1.75, 0.5, 0.9, 6.5, [0, yaw, 0]);
      B(0x1f2937, x + c * 1.75, cy + 0.5, z - s * 1.75, 0.5, 0.9, 6.5, [0, yaw, 0]);
      B(OLIVE, x, cy + 1.75, z, 2.4, 0.9, 2.8, [0, yaw, 0]);
      B(0x374151, x + s * 2.6, cy + 1.8, z + c * 2.6, 0.3, 0.3, 3.2, [0, yaw, 0]);
      solid(x, z, 2.2, 3.4, cy + 2.2);
    };
    tank(-2, 0, 0.2); tank(5, -4, -0.3);
    for (let i = 0; i < 2; i++) { const x = -22 + i * 5, z = 0; block(OLIVE, x, z, 2.2, 4.6, 1.5); B(0x374151, x, cy + 1.9, z - 0.4, 1.9, 0.6, 2.2); }
    for (let i = 0; i < 3; i++) { Cy(0xa3a3a3, 20 + i * 3.6, cy + 1.6, 26 - 0, 3.0, 3.2); }
    solid(24, 26, 6, 1.6, cy + 3.2);
    Cy(0x57534e, 0, cy + 3.5, 20, 0.5, 7); arch.push({ geo: p.dome, color: 0xe5e7eb, pos: [0, cy + 7.0, 20], rot: [Math.PI / 2.4, 0, 0], scale: [3.0, 3.0, 3.0] });
    Cy(0x94a3b8, -26, cy + 6, 26, 0.3, 12); B(0xdc2626, -25.2, cy + 11, 26, 1.8, 1.0, 0.05);
    for (let i = 0; i < 6; i++) block(0x57534e, 8 + (i % 3) * 1.6, 17 + Math.floor(i / 3) * 1.6, 1.5, 1.5, 1.2 + (i % 2) * 0.5);
  } else if (kind === "villa") {
    // ---------------- mansion, wings, pool, garden, garage, gate wall ----------------
    B(GRASS, 0, cy + 0.03, 0, 58, 0.08, 58);
    B(SAND, 0, cy + 0.07, 18, 6, 0.06, 26); // driveway
    // perimeter wall + pillars, gate open on the south
    const wall = (x0, z0, x1, z1) => {
      const horiz = z0 === z1, len = Math.abs(horiz ? x1 - x0 : z1 - z0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      block(0xe7e5e4, mx, mz, horiz ? len : 0.7, horiz ? 0.7 : len, 2.4);
      B(0xd6d3d1, mx, cy + 2.55, mz, horiz ? len : 0.95, 0.2, horiz ? 0.95 : len);
    };
    wall(-28, -28, 28, -28); wall(-28, -28, -28, 28); wall(28, -28, 28, 28); wall(-28, 28, -4.5, 28); wall(4.5, 28, 28, 28);
    for (const s of [-4.5, 4.5]) { block(0xd6d3d1, s, 28, 1.4, 1.4, 3.6); G(0xfde68a, s, cy + 3.9, 28, 0.5, 0.5, 0.5); }
    // mansion: enterable core + colonnade, pediment, wings with terracotta roofs
    spawnEnterable({ type: "house", lx: 0, lz: -12, baseY: cy, w: 16, h: 6.4, d: 12, doorSide: "S" });
    for (let i = -3; i <= 3; i++) { Cy(WHITE, i * 2.4, cy + 3.3, -4.6, 0.8, 6.6); solid(i * 2.4, -4.6, 0.4, 0.4, cy + 6.6); }
    B(WHITE, 0, cy + 6.9, -4.6, 18.4, 0.6, 2.4);
    arch.push({ geo: p.roofPyramid, color: 0xb45309, pos: [0, cy + 8.6, -9], scale: [20, 3.4, 15] });
    block(0xf5ebe0, -16, -11, 10, 10, 5.2);
    block(0xf5ebe0, 16, -11, 10, 10, 5.2);
    for (const s of [-1, 1]) {
      arch.push({ geo: p.roofPyramid, color: 0x9a3412, pos: [s * 16, cy + 6.9, -11], scale: [11, 3.2, 11] });
      for (let k = -1; k <= 1; k++) G(0xfde68a, s * 16 + k * 3, cy + 2.8, -5.95, 1.2, 1.7, 0.1);
    }
    // pool + deck + loungers + umbrella
    B(0xe7e5e4, 0, cy + 0.14, 8, 18, 0.12, 12);
    B(0x38bdf8, 0, cy + 0.22, 8, 13, 0.1, 6.5);
    G(0x7dd3fc, 0, cy + 0.27, 8, 12.4, 0.02, 5.9);
    for (let i = 0; i < 3; i++) { B(0xf8fafc, -5 + i * 2.2, cy + 0.45, 12.2, 0.8, 0.3, 1.9); solid(-5 + i * 2.2, 12.2, 0.4, 0.95, cy + 0.6); }
    Cy(0x78716c, 6, cy + 1.2, 12.2, 0.12, 2.4); arch.push({ geo: p.roofPyramid, color: 0xdc2626, pos: [6, cy + 2.55, 12.2], scale: [3.2, 0.7, 3.2] });
    // fountain on the drive
    arch.push({ geo: p.waterDisc, color: 0x94a3b8, pos: [0, cy + 0.3, 21], scale: [0.5, 1.2, 0.5] });
    arch.push({ geo: p.waterDisc, color: 0x38bdf8, pos: [0, cy + 0.45, 21], scale: [0.4, 0.6, 0.4] });
    Cy(WHITE, 0, cy + 1.2, 21, 0.5, 2.0);
    solid(0, 21, 2.7, 2.7, cy + 0.6);
    // garage with two sports cars
    block(0xe7e5e4, 21, 4, 9, 9, 3.2);
    G(0xfde68a, 21, cy + 2.2, -0.55 + 0.0, 7.4, 0.5, 0.06);
    for (const [x, z, c] of [[-20, 14, 0xdc2626], [-20, 19, 0x1d4ed8], [-15, 21, 0xfacc15]]) {
      B(c, x, cy + 0.55, z, 2.0, 0.7, 4.4); B(0x111827, x, cy + 1.1, z + 0.2, 1.7, 0.5, 2.2); solid(x, z, 1.0, 2.2, cy + 1.1);
    }
    // hedges + trees + statues
    for (const s of [-1, 1]) { block(0x166534, s * 9, 23, 6, 1.2, 1.4); block(0x166534, s * 24, 6, 1.2, 12, 1.4); }
    for (const [x, z] of [[-22, -22], [22, -22], [-23, 0], [23, 0], [-12, 24], [12, 24]]) tree(x, z);
    for (const s of [-1, 1]) { block(0xe7e5e4, s * 5, -1, 1.2, 1.2, 1.2); B(WHITE, s * 5, cy + 2.0, -1, 0.7, 1.6, 0.7); }
  } else if (kind === "police") {
    // ---------------- station + parking lot with patrol cars, fence, mast ----------------
    B(ASPH, 0, cy + 0.03, 0, 58, 0.08, 58);
    for (let i = -4; i <= 4; i++) D(0xf8fafc, i * 5, cy + 0.09, 14, 0.18, 0.02, 7);
    spawnEnterable({ type: "police_station", lx: 0, lz: -14, baseY: cy, w: 18, h: 5.8, d: 13, doorSide: "S" });
    G(0x3b82f6, 0, cy + 6.2, -7.4, 8, 0.8, 0.1); G(0xef4444, 0, cy + 5.4, -7.38, 8, 0.15, 0.1);
    block(0xd6d3d1, -20, -14, 8, 10, 4.2); B(0x374151, -20, cy + 4.3, -14, 8.6, 0.3, 10.6);
    block(0xd6d3d1, 20, -14, 8, 10, 4.2); B(0x374151, 20, cy + 4.3, -14, 8.6, 0.3, 10.6);
    const car = (x, z, yaw, swat = false) => {
      const w = swat ? 2.4 : 2.0, l = swat ? 6.2 : 4.4;
      B(swat ? 0x111827 : 0xf8fafc, x, cy + 0.65, z, w, 0.8, l, [0, yaw, 0]);
      B(swat ? 0x1f2937 : 0x111827, x, cy + 1.2, z, w - 0.2, 0.7, l * 0.5, [0, yaw, 0]);
      const s = Math.sin(yaw), c = Math.cos(yaw);
      B(0x1d4ed8, x, cy + 0.66, z, w + 0.02, 0.3, l * 0.5, [0, yaw, 0]);
      G(0xef4444, x - c * 0.5, cy + 1.62, z + s * 0.5, 0.5, 0.14, 0.3, [0, yaw, 0]);
      G(0x3b82f6, x + c * 0.5, cy + 1.62, z - s * 0.5, 0.5, 0.14, 0.3, [0, yaw, 0]);
      solid(x, z, Math.max(w, l) * 0.5 * 0.85, Math.max(w, l) * 0.5 * 0.85, cy + 1.3);
    };
    for (let i = 0; i < 5; i++) car(-18 + i * 6.5, 6, Math.PI / 2 + 0.0 * i);
    for (let i = 0; i < 3; i++) car(-18 + i * 6.5, 21, 0);
    car(22, 20, 0.3, true);
    // yard fence, flagpole, comms mast, barrier
    for (const [x0, z0, x1, z1] of [[-28, -28, 28, -28], [-28, -28, -28, 28], [28, -28, 28, 28], [-28, 28, -6, 28], [6, 28, 28, 28]]) {
      const horiz = z0 === z1, len = Math.abs(horiz ? x1 - x0 : z1 - z0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      D(0x64748b, mx, cy + 1.0, mz, horiz ? len : 0.12, 2.0, horiz ? 0.12 : len);
      solid(mx, mz, horiz ? len / 2 : 0.2, horiz ? 0.2 : len / 2, cy + 2.0);
    }
    Cy(0x94a3b8, 10, cy + 5, -4.5, 0.25, 10); B(0x1d4ed8, 10.8, cy + 9.2, -4.5, 1.6, 0.9, 0.05);
    Cy(0x64748b, -12, cy + 9, 2, 0.4, 18); G(0xef4444, -12, cy + 18.2, 2, 0.4, 0.4, 0.4);
    B(0xef4444, 0, cy + 1.0, 28, 8, 0.16, 0.16);
  } else if (kind === "government") {
    // ---------------- capitol: stepped podium, colonnade, dome, wings, plaza ----------------
    B(0xe7e5e4, 0, cy + 0.04, 0, 58, 0.1, 58);
    for (let i = 0; i < 3; i++) block(0xd6d3d1, 0, -5 + (2 - i) * 1.6, 32 - i * 2.4, 4.0 + (2 - i) * 1.4, 0.45 * (i + 1));
    const base = cy + 1.35;
    block(0xe8dfcf, 0, -14, 34, 14, 10.5, base, false);
    solid(0, -14, 17, 7, base + 10.5, base - 0.1);
    spawnEnterable({ type: "office", lx: 0, lz: -14, baseY: cy, w: 24, h: 8.2, d: 12, doorSide: "S" });
    // colonnade
    for (let i = -6; i <= 6; i++) { Cy(WHITE, i * 2.6, base + 4.6, -5.6, 1.1, 9.2); solid(i * 2.6, -5.6, 0.5, 0.5, base + 9.2); }
    B(0xf1f5f9, 0, base + 9.6, -5.6, 36, 0.9, 3.0);
    arch.push({ geo: p.roofPyramid, color: 0xd6d3d1, pos: [0, base + 11.6, -6.0], scale: [38, 3.2, 4.2] });
    // dome
    Cy(0xe8dfcf, 0, base + 12.5, -14, 12.6, 4.0); solid(0, -14, 6.3, 6.3, base + 14.5);
    Cy(WHITE, 0, base + 15.2, -14, 9.4, 1.4);
    arch.push({ geo: p.dome, color: 0xf1f5f9, pos: [0, base + 15.9, -14], scale: [5.2, 6.2, 5.2] });
    Cy(0xfacc15, 0, base + 22.9, -14, 0.5, 3.4);
    G(0xfbbf24, 0, base + 12.7, -14 + 6.35, 8.4, 0.35, 0.1);
    // wings
    for (const s of [-1, 1]) {
      block(0xe8dfcf, s * 27, -15, 10, 10, 7.6, base, true);
      for (let k = -1; k <= 1; k++) G(0xfde68a, s * 27 + k * 3, base + 3.8, -9.95, 1.4, 2.0, 0.1);
    }
    // plaza: fountain, flags, planters, security booths, statue
    arch.push({ geo: p.waterDisc, color: 0x94a3b8, pos: [0, cy + 0.3, 13], scale: [0.9, 1.4, 0.9] });
    arch.push({ geo: p.waterDisc, color: 0x38bdf8, pos: [0, cy + 0.48, 13], scale: [0.78, 0.7, 0.78] });
    solid(0, 13, 4.6, 4.6, cy + 0.7);
    for (let i = -2; i <= 2; i++) {
      if (!i) continue;
      Cy(0x94a3b8, i * 8, cy + 5, 6, 0.2, 10);
      B(i % 2 ? 0x1d4ed8 : 0xdc2626, i * 8 + 0.9, cy + 9.2, 6, 1.7, 1.0, 0.05);
    }
    block(0x475569, -10, 22, 3.2, 3.2, 3.0); block(0x475569, 10, 22, 3.2, 3.2, 3.0);
    for (const s of [-1, 1]) { G(0x93c5fd, s * 10, cy + 2.0, 20.35, 2.0, 0.8, 0.1); block(0x166534, s * 17, 12, 6, 1.4, 1.2); block(0x166534, s * 17, 17, 6, 1.4, 1.2); }
    B(0x57534e, 0, cy + 1.2, 24, 1.8, 2.4, 1.8); B(0xa8a29e, 0, cy + 3.3, 24, 0.9, 1.8, 0.9); solid(0, 24, 0.9, 0.9, cy + 2.4);
    for (const [x, z] of [[-24, 10], [24, 10], [-24, 24], [24, 24]]) tree(x, z);
  }
  return true;
}
