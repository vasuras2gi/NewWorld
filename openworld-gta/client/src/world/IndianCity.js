// ------------------------------------------------------------------------------------
//  RANGPUR - a dense old Indian city on the Southshore: wall-to-wall houses along every road and gali, shops with
//  shutters, torn posters, wire bundles, tin awnings with tube lights, tanks, dishes and rebar on the roofs, stalls,
//  parked autos and rubbish in front, a few tall blocks behind.
//  SHERGARH and MIRZAGANJ mix those bazaar rows with a basti, a quarter of town houses, tall blocks and a monument.
//  The plan of a whole city is worked out once (cityPlan); every chunk then builds the houses whose centre it holds.
// ------------------------------------------------------------------------------------
import { CITIES, cityZone, BUSINESS_SPOTS, GANG_TURFS, TELEPORTS, MEERUT_BOX } from "./maps/BayMap";
import { getTerrainHeight, getDistrict, riverInfluence } from "./Terrain";
import { roofPiece, PIECE_SIZE } from "./RoofCourse";
import { PROPS } from "./Props";
import { townHouse } from "./Towns";
import { helpers, makeRng, bazaarStall, meerutBlock, slumBlock, laundryLine, MEERUT_SITES } from "./DistrictBuilders";

const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
const CS = 72;
// sun-bleached lime wash, damp cement and raw brick
const WALL = [0xb9a88c, 0xa8957a, 0xc2ad8b, 0x9d9384, 0xb39a86, 0x8f897d, 0xc7b79a, 0xa99f95, 0x9aa39a, 0xb08d78, 0x8c94a0, 0xcbb489, 0xa3aa92, 0xb58f86];
const RAW = [0x9c5a44, 0x8f5240, 0xa3624a], CEMENT = [0x8a8782, 0x979390, 0x7d7b77];
const SHUT = [0x6d7378, 0x35506f, 0x3f5f49, 0x6e3a33, 0x4a525a, 0x7c5230, 0x3d625e];
const SIGN = [0xa8281f, 0xb8891c, 0x2b5288, 0x2f6b3f, 0xb05a1f, 0x5a4684, 0x963460, 0x2b7590];
const TIN = [0x7d8388, 0x6b5a4a, 0x4f6a80, 0x7a4a34, 0x5f6f64];
const hit = (a, b, m = 0) => a.x0 < b.x1 + m && a.x1 > b.x0 - m && a.z0 < b.z1 + m && a.z1 > b.z0 - m;

/** Plans of all the cities, chunk by chunk. */
export function planCities(rn) {
  if (rn._cities) return rn._cities;
  const byChunk = new Map(), plans = CITIES.map((R) => cityPlan(rn, R));
  for (const { lots } of plans) for (const q of lots) { const k = Math.floor(q.x / CS) + "," + Math.floor(q.z / CS); let l = byChunk.get(k); if (!l) byChunk.set(k, (l = [])); l.push(q); }
  return (rn._cities = { plans, byChunk });
}

function cityPlan(rn, R) {
  const rnd = makeRng(R.seed), zone = (x, z) => cityZone(R, x, z);
  const roads = [
    ...R.ew.map(([z, half, a, b]) => ({ ax: "x", c: z, half, a, b, r: { x0: a, x1: b, z0: z - half, z1: z + half } })),
    ...R.ns.map(([x, half, a, b]) => ({ ax: "z", c: x, half, a, b, r: { x0: x - half, x1: x + half, z0: a, z1: b } })),
  ];
  // everything else that must stay free: motorway, flyover, metro, stairs, landmarks, monuments, shop markers
  const discs = [];
  for (const q of rn.collisionSamples) {
    if (q.x < R.x0 - 40 || q.x > R.x1 + 40 || q.z < R.z0 - 40 || q.z > R.z1 + 40) continue;
    if (!q.metro && !q.landmark && roads.some((o) => Math.abs((o.ax === "x" ? q.z : q.x) - o.c) < 0.6 && q.r < o.half + 2.2)) continue;
    discs.push([q.x, q.z, q.metro ? q.r - 1.6 : q.r - 0.4]);
  }
  for (const [a, b, r] of MEERUT_SITES) discs.push([MEERUT_BOX.x + a, MEERUT_BOX.z + b, r]);
  for (const s of BUSINESS_SPOTS) discs.push([s[2], s[3], 4.6]);
  for (const t of GANG_TURFS) discs.push([t.x, t.z, 5.5]);
  for (const k in TELEPORTS) discs.push([TELEPORTS[k][0], TELEPORTS[k][1], 4]);
  if (R.monument) discs.push([...MONUMENT[R.monument].at, MONUMENT[R.monument].r], ...MONUMENT[R.monument].open); // the square and its open side to the road
  const near = discs.filter(([x, z, r]) => x > R.x0 - r && x < R.x1 + r && z > R.z0 - r && z < R.z1 + r);
  const lots = [], grid = new Map();
  const cells = (q, f) => { for (let i = Math.floor(q.x0 / 24); i <= Math.floor(q.x1 / 24); i++) for (let j = Math.floor(q.z0 / 24); j <= Math.floor(q.z1 / 24); j++) f(i * 4099 + j); };
  const taken = (q, m) => { let t = false; cells(q, (k) => { if (!t) for (const o of grid.get(k) || []) if (hit(q, o, m)) { t = true; break; } }); return t; };
  const free = (q, m = -0.02) => {
    if (q.x0 < R.x0 || q.x1 > R.x1 || q.z0 < R.z0 || q.z1 > R.z1) return false;
    for (const o of roads) if (hit(q, o.r, 0.3)) return false;
    for (const [x, z, r] of near) { const dx = Math.max(q.x0 - x, 0, x - q.x1), dz = Math.max(q.z0 - z, 0, z - q.z1); if (dx * dx + dz * dz < r * r) return false; }
    if (taken(q, m)) return false;
    const mx = (q.x0 + q.x1) / 2, mz = (q.z0 + q.z1) / 2;
    if (getDistrict(Math.floor(mx / CS), Math.floor(mz / CS)) !== "meerut") return false;
    let lo = 1e9, hi = -1e9;
    for (const x of [q.x0, q.x1]) for (const z of [q.z0, q.z1]) { if (riverInfluence(x, z) > 0.004) return false; const h = getTerrainHeight(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    q.y = hi; q.lo = lo; return hi - lo < 1.6;
  };
  const add = (q) => { q.x = (q.x0 + q.x1) / 2; q.z = (q.z0 + q.z1) / 2; q.seed = (Math.round(q.x * 10) * 73856093) ^ (Math.round(q.z * 10) * 19349663); lots.push(q); cells(q, (k) => { let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(q); }); return q; };
  const spots = (n, size, apart, make, where) => { // big plots first, spread over the city
    const got = [];
    for (let t = 0; t < 900 && got.length < n; t++) {
      const x = R.x0 + rnd() * (R.x1 - R.x0), z = R.z0 + rnd() * (R.z1 - R.z0);
      if (where && !where(x, z)) continue;
      if (got.some((g) => Math.hypot(g.x - x, g.z - z) < apart)) continue;
      const q = { x0: x - size / 2, x1: x + size / 2, z0: z - size / 2, z1: z + size / 2 };
      if (free(q, 1)) got.push(add(Object.assign(q, make(got.length))));
    }
  };
  const mid = R.monument && ((x, z) => zone(x, z) === "chowk" || zone(x, z) === "bazaar"); // mixed city: the tall blocks stand in the middle
  spots(R.towers, 16, mid ? 34 : 95, (i) => ({ kind: "tower", h: 30 + (i * 7.7) % 26, dress: !!mid && i % 2 === 0 }), mid);
  spots(R.enter, 17, mid ? 60 : 130, (i) => ({ kind: "enter", floors: 3 + (i % 3) }), mid);
  spots(R.shrines, 13, 90, (i) => ({ kind: "shrine", r: [0.02, 0.07, 0.12, 0.03, 0.12][i] }));
  // rows of houses, wall to wall, facing the road. ry: 0 looks to -z, PI to +z, -PI/2 to +x, PI/2 to -x
  for (const o of roads) for (const side of [-1, 1]) {
    const main = o.half > 5; let set = main ? 1.9 : 0.35, run = 0;
    for (let t = o.a + 1; t < o.b - 4;) {
      const z = zone(...(o.ax === "x" ? [t + 4, o.c + side * 9] : [o.c + side * 9, t + 4]));
      if (z === "town") { // a house on its own plot, a few steps back from the road
        const w = 8.5 + rnd() * 3.5, d = 8 + rnd() * 2, f = o.c + side * (o.half + 2.6), g = f + side * d, lo = Math.min(f, g), hi = Math.max(f, g);
        const q = o.ax === "x" ? { x0: t, x1: t + w, z0: lo, z1: hi } : { x0: lo, x1: hi, z0: t, z1: t + w };
        const ok = t + w < o.b && free(q, 1.2);
        if (ok) add(Object.assign(q, { kind: "villa", fw: w, fd: d, ry: o.ax === "x" ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2 }));
        t += ok ? w + 2 + rnd() * 2 : 1.7; continue;
      }
      if (z === "basti") { t += 4; continue; }
      if (--run < 0) { run = 3 + rnd() * 5; set = main ? 1.6 + rnd() * 1.1 : 0.32 + rnd() * 0.35; }
      const w = main ? 6 + rnd() * 4.4 : 4.6 + rnd() * 3.6; let ok = false;
      for (const d of main ? [10.5, 8.5, 6] : [8.4, 6.6, 5]) {
        const f = o.c + side * (o.half + set), g = f + side * d, lo = Math.min(f, g), hi = Math.max(f, g);
        const q = o.ax === "x" ? { x0: t, x1: t + w, z0: lo, z1: hi } : { x0: lo, x1: hi, z0: t, z1: t + w };
        if (t + w < o.b && free(q)) { add(Object.assign(q, { kind: "row", main, w, d, set, ry: o.ax === "x" ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2 })); ok = true; break; }
      }
      t += ok ? w + (rnd() < 0.88 ? 0.03 : 1.15) : 1.7;
    }
  }
  // basti: tin-roofed shacks with a step or two between them; the rest of the town quarter gets more houses
  if (R.monument) for (let x = R.x0 + 1; x < R.x1 - 5; x += 2.1) for (let z = R.z0 + 1; z < R.z1 - 5; z += 2.1) {
    const k = zone(x + 3, z + 3); if (k !== "basti" && k !== "town") continue;
    const shack = k === "basti", w = shack ? 4 + rnd() * 2.6 : 9 + rnd() * 2, d = shack ? 3.8 + rnd() * 2.4 : 8.5 + rnd() * 2;
    const q = { x0: x, x1: x + w, z0: z - (shack ? 1.5 : 0), z1: z + d };
    if (!free(q, shack ? 0.9 : 2.4)) continue;
    add(Object.assign(q, { kind: shack ? "shack" : "villa", fw: w, fd: d, ry: rnd() < 0.5 ? 0 : Math.PI }));
  }
  // what is left inside the blocks fills up with plain houses and hand-wide passages
  for (let x = R.x0 + 1; x < R.x1 - 7; x += 3.4) for (let z = R.z0 + 1; z < R.z1 - 7; z += 3.4) {
    const w = 6 + rnd() * 2.6, d = 6 + rnd() * 2.6, jx = x + rnd(), jz = z + rnd(), q = { x0: jx, x1: jx + w, z0: jz, z1: jz + d };
    if (R.monument && /basti|town/.test(zone(jx, jz))) continue;
    if (free(q, 1.0)) { const s = Math.floor(rnd() * 4); add(Object.assign(q, { kind: "fill", ry: [0, Math.PI, -Math.PI / 2, Math.PI / 2][s], w: s < 2 ? w : d, d: s < 2 ? d : w })); }
  }
  // which side walls can be seen (nothing built against them)
  for (const q of lots) if (q.w) q.open = [-1, 1].map((s) => {
    const c = Math.round(Math.cos(q.ry)), n = -Math.round(Math.sin(q.ry)), px = q.x + s * c * (q.w / 2 + 0.7), pz = q.z + s * n * (q.w / 2 + 0.7);
    return !taken({ x0: px - 0.4, x1: px + 0.4, z0: pz - 0.4, z1: pz + 0.4 }, 0);
  });
  // beams and planks from roof to roof, where two houses end at about the same height
  const plain = (q) => q.kind === "row" || q.kind === "fill", dice = makeRng(0x6265616d);
  for (const q of lots) if (plain(q)) { const s = storeys(q, makeRng(q.seed)); q.top = q.y + s.h; }
  lots.forEach((q, i) => {
    if (!plain(q)) return;
    for (const [ax, sg] of [["x", 1], ["z", 1]]) {
      const face = ax === "x" ? q.x1 : q.z1; let best = null;
      const reach = ax === "x" ? { x0: q.x1 + 0.1, x1: q.x1 + 9.5, z0: q.z0, z1: q.z1 } : { x0: q.x0, x1: q.x1, z0: q.z1 + 0.1, z1: q.z1 + 9.5 }, seen = new Set();
      cells(reach, (k) => { for (const o of grid.get(k) || []) {
        if (o === q || seen.has(o) || !hit(reach, o)) continue; seen.add(o);
        const gap = (ax === "x" ? o.x0 : o.z0) - face, lo = ax === "x" ? Math.max(q.z0, o.z0) : Math.max(q.x0, o.x0), hi = ax === "x" ? Math.min(q.z1, o.z1) : Math.min(q.x1, o.x1);
        if (hi - lo > 2.6 && (!best || gap < best.gap)) best = { o, gap, lo, hi };
      } });
      if (!best || !plain(best.o) || best.gap < 0.9 || Math.abs(best.o.top - q.top) > 0.5 || dice() > 0.62) continue;
      const mid = best.lo + 1.1 + dice() * (best.hi - best.lo - 2.2), end = face + best.gap;
      if (seen.size > 1 && [...seen].some((o) => o !== best.o && (ax === "x" ? o.x0 < end - 0.1 && o.z0 < mid + 0.6 && o.z1 > mid - 0.6 : o.z0 < end - 0.1 && o.x0 < mid + 0.6 && o.x1 > mid - 0.6))) continue;
      (q.beams ||= []).push({ ax, a: face, b: end, mid, ta: q.top, tb: best.o.top, wide: dice() < 0.4 });
      (best.o.land ||= []).push({ ax, sg: -1, mid }); (q.land ||= []).push({ ax, sg: 1, mid });
    }
  });
  return { id: R.id, lots };
}

export function cityChunk(ctx, cx, cz, rn, enter) {
  for (const q of planCities(rn).byChunk.get(cx + "," + cz) || []) {
    const lx = q.x - ctx.worldX, lz = q.z - ctx.worldZ, rnd = makeRng(q.seed);
    if (q.kind === "tower") tower(ctx, q, lx, lz, rnd);
    else if (q.kind === "enter") enter({ type: "tower", lx, lz, baseY: q.y, w: 14.5, h: 0, d: 14, doorSide: "S", tower: { floors: q.floors, seed: Math.abs(q.seed) % 9973 } });
    else if (q.kind === "shrine") meerutBlock(ctx, lx, lz, q.seed, q.r);
    else if (q.kind === "shack") slumBlock(ctx, lx, lz + 0.75, q.seed, { w: q.fw, d: q.fd });
    else if (q.kind === "villa") villa(ctx, q, lx, lz, rnd);
    else house(ctx, q, lx, lz, rnd);
  }
  for (const k in MONUMENT) { const [x, z] = MONUMENT[k].at; if (Math.floor(x / CS) === cx && Math.floor(z / CS) === cz) MONUMENT[k].build(ctx, x - ctx.worldX, getTerrainHeight(x, z), z - ctx.worldZ); }
}

// a house of the small towns: mostly the flat-roofed haveli, some white ones with a blue dome, some with a tiled roof
function villa(ctx, q, lx, lz, rnd) {
  const r = rnd(), yaw = q.ry === 0 ? 2 : q.ry === Math.PI ? 0 : q.ry < 0 ? 1 : 3, big = rnd() < 0.45;
  if (r < 0.78) return townHouse(ctx, r < 0.6 ? "souk" : "santorini", lx, lz, q.y, yaw, rnd, q.fw, q.fd, big);
  const w = q.x1 - q.x0 - 0.8, d = q.z1 - q.z0 - 0.8, h = big ? 6.6 : 3.8, c = pick(rnd, [[0.9, 0.82, 0.66], [0.8, 0.62, 0.5], [0.72, 0.8, 0.74]]);
  ctx.slot({ lx, lz, baseY: q.y, w, h, d, r: c[0], g: c[1], b: c[2] });
  helpers(ctx).solid(lx, lz, w / 2, d / 2, q.y + h);
  Object.assign(ctx.colliders[ctx.colliders.length - 1], { roofH: 2.6, roofHx: 0.56 * w, roofHz: 0.56 * d });
  ctx.arch.push({ geo: ctx.p.roofPyramid, color: 0x9a4a2c, pos: [lx, q.y + h + 1.3, lz], scale: [w * 1.1, 2.6, d * 1.1] });
}

// ---- the landmark of a mixed city, on an open square beside its main crossing
const MONUMENT = {
  charminar: {
    at: [-36, -684], r: 21, open: [[-26, -704, 13], [-46, -704, 13], [-16, -690, 12]],
    build(ctx, x, y, z) {
      const { B, G, C, solid } = helpers(ctx), p = ctx.p, L = 0xd8c39a, K = 0xc2a878, T = 0xe6d6b4, S = 8;
      B(0x9a8f7e, x, y + 0.1, z, 38, 0.24, 38); B(0xb3a792, x, y + 0.2, z, 24, 0.24, 24);
      for (const a of [-1, 1]) for (const b of [-1, 1]) { // piers and minarets
        const mx = x + a * S, mz = z + b * S;
        B(L, x + a * 6.1, y + 5, z + b * 6.1, 3.8, 10, 3.8); solid(x + a * 6.1, z + b * 6.1, 1.9, 1.9, y + 17);
        C(p.cyl, T, mx, y + 14, mz, 3, 28, 3); solid(mx, mz, 1.4, 1.4, y + 33);
        for (const [h, d] of [[10.4, 4.2], [17, 4.2], [22.5, 4], [28, 4]]) { C(p.cyl, K, mx, y + h, mz, d, 0.5, d); C(p.cyl, T, mx, y + h + 0.6, mz, d - 0.3, 0.7, d - 0.3); }
        for (let i = 0; i < 8; i++) { const t = (i * Math.PI) / 4; B(T, mx + Math.cos(t) * 1.1, y + 29.9, mz + Math.sin(t) * 1.1, 0.3, 2.8, 0.3); }
        C(p.cyl, K, mx, y + 31.5, mz, 3.4, 0.5, 3.4); C(p.dome, T, mx, y + 31.7, mz, 1.5, 2.1, 1.5); B(0xd9a520, mx, y + 34.5, mz, 0.16, 1.9, 0.16);
      }
      for (const a of [-1, 1]) for (const ax of [0, 1]) { // the four great arches
        const f = (c, u, h, o, su, sh, so) => (ax ? B(c, x + a * o, y + h, z + u, so, sh, su) : B(c, x + u, y + h, z + a * o, su, sh, so));
        for (let i = 0; i < 4; i++) for (const e of [-1, 1]) f(L, e * (3.9 - i * 0.45), 6.6 + i * 0.85, 6.9, 0.7 + i * 0.9, 0.9, 2.2);
        f(L, 0, 9.9, 6.9, 9, 0.9, 2.2); f(K, 0, 10.5, 8.1, 14, 0.5, 0.6); f(K, 0, 16.9, 8.1, 14, 0.5, 0.6);
        for (let i = -3; i <= 3; i++) { f(0x3a3026, i * 1.8, 12.6, 7.95, 1.05, 2.4, 0.2); f(0x3a3026, i * 1.8, 14, 7.95, 0.6, 0.5, 0.2); f(T, i * 1.8 + 0.9, 12.7, 8.05, 0.2, 3.4, 0.3); }
        for (let i = -6; i <= 6; i++) f(T, i, 17.9, 7.7, 0.55, 1.5, 0.35);
        for (const e of [-1, 1]) (ax ? G(0xffd9a0, x + a * 7, y + 5.2, z + e * 4.1, 0.3, 0.4, 0.1) : G(0xffd9a0, x + e * 4.1, y + 5.2, z + a * 7, 0.1, 0.4, 0.3));
      }
      B(L, x, y + 13.6, z, 15.6, 6.6, 15.6); solid(x, z, 7.8, 7.8, y + 17, y + 10.3);
      B(T, x, y + 18, z, 6, 2.2, 6); C(p.dome, T, x, y + 19, z, 2.7, 2.6, 2.7); B(0xd9a520, x, y + 22.3, z, 0.16, 1.6, 0.16);
      around(ctx, x, y, z, 14.5, 0x43);
    },
  },
  hawamahal: {
    at: [1000, -686], r: 19, open: [[988, -706, 12], [1000, -706, 12], [1012, -706, 12]],
    build(ctx, x, y, z) { // the pink front with its little bay windows looks at the main road (-z)
      const { B, D, C, solid } = helpers(ctx), p = ctx.p, R = 0xc46a50, K = 0xe8c9ae, N = 0xb0573f;
      B(0x9a8f7e, x, y + 0.1, z - 4, 34, 0.24, 28);
      [[30, 7], [30, 6.2], [24, 5.2], [16, 4.2], [9, 3.2]].forEach(([w, d], i) => {
        const h = 3.7, b = y + i * h, f = z + 3.5 - d, n = Math.floor(w / 2.4);
        B(i % 2 ? R : 0xca7358, x, b + h / 2, z + 3.5 - d / 2, w, h, d); solid(x, z + 3.5 - d / 2, w / 2, d / 2, b + h, b - 0.1);
        B(K, x, b + h - 0.1, f - 0.12, w + 0.2, 0.2, 0.3);
        for (let k = 0; k < n; k++) {
          const u = x + (k - (n - 1) / 2) * (w / n);
          if (!i && Math.abs(u - x) < 2) continue; // the gate
          B(N, u, b + 1.55, f - 0.35, 1.5, 2.1, 0.7); B(K, u, b + 0.5, f - 0.4, 1.7, 0.16, 0.9); B(K, u, b + 2.62, f - 0.4, 1.8, 0.14, 1);
          B(0x33221c, u, b + 1.6, f - 0.71, 0.9, 1.3, 0.05); for (const e of [-0.22, 0.22]) D(K, u + e, b + 1.6, f - 0.74, 0.06, 1.3, 0.03);
          C(p.dome, R, u, b + 2.68, f - 0.3, 0.72, 0.62, 0.6); D(0xd9a520, u, b + 3.4, f - 0.3, 0.07, 0.4, 0.07);
        }
        if (i > 1 || i === 1) for (const e of [-1, 1]) { const u = x + e * (w / 2 - 0.9); C(p.dome, K, u, b + h, z + 2.2, 0.9, 1.1, 0.9); }
      });
      B(0x3b2a20, x, y + 1.6, z - 3.56, 2.6, 3.2, 0.16); for (const e of [-1, 1]) B(K, x + e * 1.6, y + 1.7, z - 3.66, 0.5, 3.4, 0.4); B(K, x, y + 3.4, z - 3.66, 3.7, 0.4, 0.4);
      C(p.dome, K, x, y + 18.5, z + 1.9, 1.5, 1.8, 1.5); B(0xd9a520, x, y + 21, z + 1.9, 0.14, 1.5, 0.14);
      around(ctx, x, y, z - 2, 13, 0x48);
    },
  },
};
function around(ctx, x, y, z, r, seed) { // stalls and people on the square
  const rnd = makeRng(seed), kinds = ["chai", "fruit", "food", "juice", "veg", "thela"];
  for (let i = 0; i < 6; i++) { const e = i % 2 ? 1 : -1, zz = z + (Math.floor(i / 2) - 1) * 7.5; bazaarStall(ctx, rnd, x + e * (r + 2), y + 0.2, zz, (-e * Math.PI) / 2, kinds[i]); }
  for (let i = 0; i < 3; i++) ctx.activity?.("crowd_gather", x + (i - 1) * 6, z - r + (i % 2), i * 2, "social_talk");
}

// how high a house is (the first two throws of its dice)
const FH = 3.05;
function storeys(q, rnd) {
  const row = q.kind === "row", floors = row ? (q.main ? 2 + Math.floor(rnd() * 3.4) : 1 + Math.floor(rnd() * 3.6)) : 1 + Math.floor(rnd() * 2.8);
  return { floors, h: floors * FH + rnd() * 0.3 };
}

function tower(ctx, q, lx, lz, rnd) {
  const { B, solid } = helpers(ctx), w = 13, d = 12.5, h = q.h, c = pick(rnd, [[0.72, 0.62, 0.5], [0.62, 0.6, 0.56], [0.7, 0.55, 0.45], [0.55, 0.58, 0.6]]), top = q.y + h;
  ctx.slot({ lx, lz, baseY: q.y, w, h, d, r: c[0], g: c[1], b: c[2], dress: q.dress });
  ctx.lots.push({ x: lx, z: lz, seed: q.seed, style: "meerut" });
  solid(lx, lz, w / 2, d / 2, top);
  B(0x8a8782, lx, top + 1.5, lz + 2, 4.4, 3, 4); B(0x77746f, lx, top + 3.1, lz + 2, 4.9, 0.2, 4.5);
  for (const sx of [-1, 1]) ctx.prop("sintex", lx + sx * 4.4, top, lz - 3, { tint: 0x15181c, soft: true });
  ctx.prop("dish", lx - 3, top, lz + 4, { soft: true });
}

function house(ctx, q, lx, lz, rnd) {
  const { D, G, arch, solid } = { ...helpers(ctx), arch: ctx.arch }, P = ctx.prop, box = ctx.p.box;
  const art = makeRng(q.seed ^ 0x6a57), pic = () => Math.floor(art() * 12); // own dice: the houses stay as they were
  const ry = q.ry, c = Math.round(Math.cos(ry)), s = Math.round(Math.sin(ry)), { w, d, y } = q, row = q.kind === "row", along = c !== 0;
  // local frame: u along the front (from the middle), o out of the front wall towards the street
  const X = (u, o) => lx + u * c - (o + d / 2) * s, Z = (u, o) => lz - u * s - (o + d / 2) * c;
  const occ = []; // what already stands on the roof: [u0, u1, o0, o1]
  const note = (u, yy, o, su, so) => { if (yy > top - 0.05 && yy < top + 2.7) occ.push([u - su / 2, u + su / 2, o - so / 2, o + so / 2]); };
  const b = (col, u, yy, o, su, sy, so) => note(u, yy, o, su, so) || arch.push({ geo: box, color: col, pos: [X(u, o), yy, Z(u, o)], scale: along ? [su, sy, so] : [so, sy, su] });
  const dt = (col, u, yy, o, su, sy, so, tilt = 0) => D(col, X(u, o), yy, Z(u, o), along ? su : so, sy, along ? so : su, tilt ? (along ? [0, 0, tilt * c] : [tilt * -s, 0, 0]) : undefined);
  const gl = (col, u, yy, o, su, sy, so) => G(col, X(u, o), yy, Z(u, o), along ? su : so, sy, along ? so : su);
  const p = (kind, u, yy, o, opt = {}) => note(u, yy, o, opt.fit?.[0] || PROPS[kind].size[0], opt.fit?.[2] || PROPS[kind].size[2]) || P(kind, X(u, o), yy, Z(u, o), { ...opt, ry: ry + (opt.ry || 0) });
  const strut = (col, u, y0, o0, y1, o1, th = 0.045) => { // a bar in the plane that stands out of the wall
    const L = Math.hypot(y1 - y0, o1 - o0), a = Math.atan2(y1 - y0, o1 - o0), m = (o0 + o1) / 2;
    arch.push({ geo: box, color: col, pos: [X(u, m), (y0 + y1) / 2, Z(u, m)], scale: along ? [th, th, L] : [L, th, th], rot: along ? [c * a, 0, 0] : [0, 0, -s * a] });
  };
  const brackets = (cu, half, yy, oc, dp, rx) => { // two iron brackets and a front rail carry an awning
    const f = oc + dp / 2 - 0.08, yf = yy + (f - oc) * Math.tan(rx) - 0.02;
    for (const e of [-1, 1]) { strut(0x3a3d40, cu + e * half, yy - 0.62, 0.02, yf, f); strut(0x3a3d40, cu + e * half, yy - oc * Math.tan(rx) - 0.02, 0.02, yf, f); }
    b(0x3a3d40, cu, yf, f, half * 2 + 0.06, 0.045, 0.045);
  };
  const fh = FH, { floors, h } = storeys(q, rnd), top = y + h;
  const t = rnd(), raw = t < 0.13, wall = raw ? pick(rnd, RAW) : t < 0.3 ? pick(rnd, CEMENT) : pick(rnd, WALL), trim = pick(rnd, [0x8d877c, 0xa39a8a, 0x77736b, 0xb0a48e]);
  const ov = row && floors > 1 && rnd() < 0.36 ? (q.main ? 0.95 : 0.5) : 0, foot = q.y - q.lo + 0.8;
  const late = floors > 1 && !raw && rnd() < 0.16; // the top floor was added later and never plastered
  const lower = late ? h - fh : h;
  if (ov) { b(wall, 0, y + (fh - foot) / 2, -d / 2, w, fh + foot, d); if (lower > fh) b(wall, 0, y + (fh + lower) / 2, (ov - d) / 2, w, lower - fh, d + ov); }
  else b(wall, 0, y + (lower - foot) / 2, -d / 2, w, lower + foot, d);
  if (late) b(pick(rnd, RAW), 0, y + lower + (h - lower) / 2, (ov - d) / 2, w - 0.02, h - lower, d + ov);
  solid(lx, lz, along ? w / 2 : d / 2, along ? d / 2 : w / 2, top);

  if (ov) { // the upper floors stand out over the street and are as solid as they look
    const wx = ctx.worldX + X(0, ov / 2), wz = ctx.worldZ + Z(0, ov / 2), hx = (along ? w : ov) / 2, hz = (along ? ov : w) / 2;
    ctx.colliders.push({ minX: wx - hx, maxX: wx + hx, minZ: wz - hz, maxZ: wz + hz, top, maxY: top, minY: y + fh, over: true });
  }

  // ---- roof
  const bare = raw || late || rnd() < 0.12;
  if (bare) { for (const su of [-1, 1]) { p("rebar", su * (w / 2 - 0.3), top, ov - 0.3, { soft: true }); if (rnd() < 0.6) p("rebar", su * (w / 2 - 0.3), top, 0.3 - d, { soft: true }); } if (rnd() < 0.4) b(RAW[0], w * 0.2, top + 0.35, ov - 0.12, w * 0.5, 0.7, 0.2); }
  else { b(trim, 0, top + 0.42, ov - 0.07, w, 0.84, 0.14); b(wall, 0, top + 0.4, 0.07 - d, w, 0.8, 0.14); b(wall, (rnd() < 0.5 ? -1 : 1) * (w / 2 - 0.07), top + 0.4, (ov - d) / 2, 0.14, 0.78, d + ov - 0.3); }
  const mu = (rnd() < 0.5 ? -1 : 1) * (w / 2 - 1.3);
  if (floors > 1 && rnd() < 0.45) { b(wall, mu, top + 1.15, -d * 0.68, 2.3, 2.3, 2.4); dt(0x3b2f26, mu, top + 0.95, -d * 0.68 + 1.23, 0.8, 1.9, 0.05); }
  if (rnd() < 0.62) { b(0x6f6b64, -mu, top + 0.35, -d * 0.6, 1.5, 0.7, 1.5); p("sintex", -mu, top + 0.7, -d * 0.6, { tint: rnd() < 0.8 ? 0x15181c : 0x2b5288, soft: true }); }
  if (rnd() < 0.3) p("dish", (rnd() - 0.5) * (w - 2), top, -1.4, { ry: rnd() - 0.5, soft: true });
  if (rnd() < 0.13) note(0, top, -d * 0.35, w - 1.4, 0.5) || laundryLine(ctx, rnd, along ? "x" : "z", X(0, -d * 0.35), top + 1.9, Z(0, -d * 0.35), w - 1.6, 4, top);
  if (rnd() < 0.16) { // a tin shed over part of the roof: four posts, two rails, two rafters
    const sw = w * 0.8, sd = d * 0.4, so = -d * 0.3, k = Math.tan(0.08), pc = 0x4a4038;
    p("tinroof", 0, top + 2.1, so, { rx: 0.08, tint: pick(rnd, TIN), fit: [sw, 0, sd], tin: "shed" });
    for (const e of [-1, 1]) {
      const o = so + e * (sd / 2 - 0.12), hh = 2.1 + (o - so) * k;
      for (const u of [-1, 1]) b(pc, u * (sw / 2 - 0.1), top + hh / 2, o, 0.055, hh, 0.055);
      b(pc, 0, top + hh - 0.02, o, sw - 0.06, 0.055, 0.045);
      strut(pc, e * (sw / 2 - 0.1), top + 2.06 - (sd / 2) * k, so - sd / 2, top + 2.06 + (sd / 2) * k, so + sd / 2);
    }
  }

  // ---- something to climb, vault or balance on, where the roof is free
  for (const g of q.land || []) { // keep the ends of the beams clear
    const wx = g.ax === "x" ? (g.sg > 0 ? q.x1 : q.x0) - q.x : g.mid - q.x, wz = g.ax === "x" ? g.mid - q.z : (g.sg > 0 ? q.z1 : q.z0) - q.z;
    const u = wx * c - wz * s, o = -(wx * s + wz * c) - d / 2; // back into the frame of the house
    occ.push([u - 1.3, u + 1.3, o - 1.3, o + 1.3]);
  }
  const play = makeRng(q.seed ^ 0x2c91a), kinds = ["wall", "high", "steps", "rail", "posts", "wall", "rail"];
  if (play() < 0.72) for (let i = 0, put = 0; i < 9 && put < 2; i++) {
    const kind = pick(play, kinds), turn = play() < 0.5, [l, t0] = PIECE_SIZE[kind], su = turn ? t0 : l, so = turn ? l : t0;
    const ru = w - su - 0.9, ro = d + ov - so - 0.9; if (ru < 0 || ro < 0) continue;
    const u = (play() - 0.5) * ru, o = ov - 0.45 - so / 2 - play() * ro, m = 0.7;
    if (occ.some((r) => u - su / 2 - m < r[1] && u + su / 2 + m > r[0] && o - so / 2 - m < r[3] && o + so / 2 + m > r[2] && !(r[1] - r[0] < 0.2 || r[3] - r[2] < 0.2))) continue;
    roofPiece(kind, (col, a, yy, v, sa, sy, sv) => (turn ? b(col, u + v, yy, o + a, sv, sy, sa) : b(col, u + a, yy, o + v, sa, sy, sv)), top, play);
    put++;
  }
  for (const g of q.beams || []) { // from this roof to the next one, resting on a pier at either end
    const th = 0.16, bt = Math.max(g.ta, g.tb) + 1.04, bw = g.wide ? 0.95 : 0.3, x0 = g.a - 0.75, x1 = g.b + 0.75, len = x1 - x0, X1 = g.ax === "x";
    const lay = (col, m, v, yy, sa, sy, sv) => arch.push({ geo: box, color: col, pos: X1 ? [m - ctx.worldX, yy, v - ctx.worldZ] : [v - ctx.worldX, yy, m - ctx.worldZ], scale: X1 ? [sa, sy, sv] : [sv, sy, sa] });
    if (g.wide) for (const k of [-1, 0, 1]) lay([0x7a5a36, 0x6b4f2f, 0x85653f][k + 1], (x0 + x1) / 2, g.mid + k * 0.32, bt - 0.05, len, 0.1, 0.3);
    else { lay(0x5a3a2c, (x0 + x1) / 2, g.mid, bt - th / 2, len, th, bw); }
    for (const [m, t1] of [[g.a - 0.45, g.ta], [g.b + 0.45, g.tb]]) lay(RAW[0], m, g.mid, (t1 + bt - th) / 2, 0.45, bt - th - t1, Math.max(0.45, bw - 0.1));
    const mx = X1 ? (x0 + x1) / 2 : g.mid, mz = X1 ? g.mid : (x0 + x1) / 2, hx = (X1 ? len : bw) / 2, hz = (X1 ? bw : len) / 2;
    ctx.colliders.push({ minX: mx - hx, maxX: mx + hx, minZ: mz - hz, maxZ: mz + hz, top: bt, maxY: bt, minY: bt - th, thin: true });
  }

  // ---- windows. dark panes and slabs belong to the far picture, frames and grilles only to the near one
  const nw = w > 7.4 ? 3 : 2, step = w / nw;
  for (let f = row ? 1 : 0; f < floors; f++) {
    const wy = y + f * fh + 1.65, shade = f > 0;
    if (shade) b(trim, 0, y + f * fh, ov + 0.12, w, 0.13, 0.3);
    for (let i = 0; i < nw; i++) {
      const u = -w / 2 + step * (i + 0.5), lit = rnd() < 0.24;
      (lit ? gl : b)(lit ? pick(rnd, [0xffd58a, 0xffc56a, 0xdff0ff]) : 0x23282d, u, wy, ov + 0.02, 1.0, 1.15, 0.05);
      if (row && f < 3) p(lit ? "hwinlit" : rnd() < 0.3 ? "hwinopen" : "hwin", u, wy - 0.62, ov + 0.05, { tint: pick(rnd, SHUT), fit: [0, 1.22, 0] });
      if (row) dt(trim, u, wy + 0.8, ov + 0.28, 1.45, 0.08, 0.5);
      if (row && rnd() < 0.13) { p("acunit", u + 0.1, wy - 1.3, ov, { soft: true }); dt(0x3a3d40, u - 0.25, wy - 1.9, ov + 0.05, 0.04, 1.2, 0.04); }
    }
    if (row && f > 0 && rnd() < 0.4) { // balcony with a rail, washing over it
      const bw = Math.min(w - 0.6, 2.6 + rnd() * 2.4), bu = (rnd() - 0.5) * (w - bw - 0.4), bo = q.main ? 1.05 : 0.7;
      b(trim, bu, y + f * fh + 0.08, ov + bo / 2, bw, 0.16, bo); p("railing", bu, y + f * fh + 0.16, ov, { tint: pick(rnd, [0x2f3338, 0x35506f, 0x5a3a2c]), fit: [bw - 0.05, 0.95, bo] });
      if (rnd() < 0.6) p("sari", bu + (rnd() - 0.5) * (bw - 1), y + f * fh + 0.28, ov + bo + 0.02, { tint: pick(rnd, [0xa8325f, 0xc9a030, 0x4a88a8, 0xe8e4da, 0xc06a2a, 0x2f8078]), fit: [0.8, 0.85, 0] });
    }
  }
  q.open.forEach((op, i) => { // side walls that face a street or a passage
    if (!op) return; const sg = i ? 1 : -1;
    for (let f = 0; f < floors; f++) for (const k of d > 7 ? [0.28, 0.72] : [0.5]) if (rnd() < 0.7) { const lit = rnd() < 0.2; (lit ? gl : b)(lit ? 0xffd08a : 0x23282d, sg * (w / 2 + 0.02), y + f * fh + 1.7, -d * k, 0.05, 1.05, 0.95); dt(trim, sg * (w / 2 + 0.2), y + f * fh + 2.36, -d * k, 0.4, 0.07, 1.3); }
    if (rnd() < 0.5) P("posters" + (rnd() < 0.5 ? "" : 2), X(sg * (w / 2 + 0.02), -d * 0.5), y + 0.7, Z(sg * (w / 2 + 0.02), -d * 0.5), { ry: ry - sg * Math.PI / 2, fit: [2.2, 1.6, 0] });
    else if (art() < 0.07) ctx.poster?.(X(sg * (w / 2 + 0.07), -d * 0.5), y + 1.75, Z(sg * (w / 2 + 0.07), -d * 0.5), ry + (sg * Math.PI) / 2, 2.7, 1.52, pic());
    dt(0x5e6162, sg * (w / 2 + 0.07), y + h / 2, -d * 0.12, 0.1, h, 0.1);
  });
  if (row && art() < (q.main ? 0.035 : 0)) { // a hoarding standing on the roof, over the parapet
    const hw = Math.min(w - 0.5, 6.4), hh = hw * 0.5625, cy = top + 1.2 + hh / 2, o = ov - 0.2;
    for (const e of [-1, 1]) dt(0x3a3d40, e * hw * 0.35, top + 0.7, o - 0.14, 0.12, 1.4, 0.12);
    b(0x15181c, 0, cy, o - 0.07, hw + 0.2, hh + 0.2, 0.1);
    ctx.poster?.(X(0, o), cy, Z(0, o), ry + Math.PI, hw, hh, pic());
  }
  if (!row) { dt(pick(rnd, SHUT), 0, y + 1, 0.03, 0.95, 2, 0.06); return; }

  // ---- ground floor
  const shop = q.main ? rnd() < 0.86 : rnd() < 0.45, bays = Math.max(1, Math.round(w / 3.1)), bw = w / bays;
  b(0x5d5850, 0, y + 0.16, 0.05, w, 0.32, 0.12);
  if (shop) for (let i = 0; i < bays; i++) {
    const u = -w / 2 + bw * (i + 0.5), k = rnd(), shut = pick(rnd, SHUT), sign = pick(rnd, SIGN), sw = bw - 0.35;
    b(k < 0.34 ? 0x1c1917 : k < 0.44 ? 0x2a2622 : shut, u, y + 1.22, 0.03, sw, 2.2, 0.08);
    if (k < 0.34) { p("shopfront", u, y + 0.12, 0.08, { tint: shut, fit: [sw + 0.1, 2.2, 0] }); solid(X(u, 0.4), Z(u, 0.4), along ? sw / 2 : 0.4, along ? 0.4 : sw / 2, y + 1); gl(0xffe2ad, u, y + 2.12, 0.16, sw - 0.8, 0.07, 0.06); if (!q.main || q.set > 1.7) ctx.vendor?.({ x: X(u, 0), y, z: Z(u, 0), r: Math.atan2(-s, -c), kind: "front" }); }
    else if (k < 0.44) p("channel", u, y + 0.12, 0.08, { fit: [sw, 2.2, 0] });
    else { p("shutter", u, y + 0.12, 0.08, { tint: shut, fit: [sw + 0.1, 2.2, 0] }); if (rnd() < 0.22) p("posters", u + (rnd() - 0.5) * 0.6, y + 0.6, 0.17, { fit: [1.5, 1.2, 0] }); else if (art() < 0.02) ctx.poster?.(X(u, 0.21), y + 1.4, Z(u, 0.21), ry + Math.PI, 1.7, 0.96, pic()); }
    if (rnd() < 0.86) { b(sign, u, y + 2.67, ov + 0.07, bw - 0.12, 0.62, 0.12); p((rnd() < 0.62 ? "signboard" : "signplain") + ["", 2, 3, 4][Math.floor(rnd() * 4)], u, y + 2.35, ov + 0.12, { tint: sign, fit: [bw - 0.1, 0.64, 0] }); }
    if (!ov && rnd() < 0.42) { p("tinroof", u, y + 2.24, 0.62, { rx: -0.24, tint: pick(rnd, TIN), fit: [bw - 0.1, 0, 1.25] }); brackets(u, bw / 2 - 0.16, y + 2.24, 0.62, 1.21, -0.24); if (rnd() < 0.6) gl(0xdaf0ff, u, y + 2.06, 0.3, 1.15, 0.05, 0.05); }
  } else {
    const du = (rnd() - 0.5) * (w - 2.4), wu = du > 0 ? du - 1.9 : du + 1.9;
    b(0x35291f, du, y + 1.15, 0.02, 1.0, 2.1, 0.06); if (rnd() < 0.25) p("channel", du, y + 0.12, 0.05, { fit: [1.4, 2.25, 0] }); else p("hdoor", du, y + 0.12, 0.05, { tint: pick(rnd, SHUT) });
    b(0x77736b, du, y + 0.1, 0.32, 1.5, 0.2, 0.6);
    if (Math.abs(wu) < w / 2 - 0.6) { b(0x23282d, wu, y + 1.75, 0.02, 0.95, 1.05, 0.05); p("hwin", wu, y + 1.18, 0.05, { fit: [0, 1.15, 0] }); }
    if (rnd() < 0.5) { p("tinroof", du, y + 2.62, 0.5, { rx: -0.26, tint: pick(rnd, TIN), fit: [1.9, 0, 1.0] }); brackets(du, 0.85, y + 2.62, 0.5, 0.97, -0.26); gl(0xdaf0ff, du, y + 2.4, 0.1, 1.0, 0.05, 0.05); }
    if (rnd() < 0.55) p("posters" + (rnd() < 0.5 ? "" : 2), du > 0 ? -w / 2 + 1.1 : w / 2 - 1.1, y + 0.65, 0.02, { fit: [1.9, 1.5, 0] });
  }
  if (rnd() < 0.085) { const nu = (rnd() < 0.5 ? -1 : 1) * (w / 2 - 0.3), nc = pick(rnd, [0xff2a20, 0xff2a20, 0xff8a1e, 0x2ad0ff]); p("neon", nu, y + 3.3, ov, { tint: nc }); gl(nc, nu, y + 4.2, ov + 0.55, 0.05, 1.5, 0.08); }
  // drain pipe, meter box, the bundles of wire that run from house to house
  const pu = (rnd() < 0.5 ? -1 : 1) * (w / 2 - 0.12); b(0x5e6162, pu, y + h / 2, ov + 0.07, 0.1, h, 0.1);
  if (ov) b(0x5e6162, pu, y + fh / 2, 0.07, 0.1, fh, 0.1);
  if (floors > 1) for (let k = 0; k < 4; k++) { const a = (rnd() - 0.5) * 0.09; dt(0x0c0d0f, 0, y + 3.35 + k * 0.09 + rnd() * 0.12, ov + 0.2 + k * 0.03, w + 0.3, 0.028, 0.028, a); }
  if (rnd() < 0.3) p("coil", (rnd() - 0.5) * (w - 1.4), y + 3.2, ov + 0.05, {});
  dt(0x77797a, pu * 0.86, y + 1.55, 0.09, 0.34, 0.46, 0.16);

  // ---- across the gali: wires (and washing) to the other side
  const gap = q.main ? 0 : 6.8 + q.set * 2;
  if (gap && floors > 1 && rnd() < 0.55) for (let k = 0; k < 2 + rnd() * 3; k++) {
    const u = (rnd() - 0.5) * w, yy = y + 4 + rnd() * 2.2, a = (rnd() - 0.5) * 0.16, l = gap / 2;
    for (const e of [0, 1]) D(0x0c0d0f, X(u, l * (e + 0.5)), yy - 0.12, Z(u, l * (e + 0.5)), along ? 0.026 : l, 0.026, along ? l : 0.026, along ? [(e ? 1 : -1) * 0.06 * c, 0, 0] : [0, 0, (e ? -1 : 1) * 0.06 * s]);
  }

  // ---- in front of the house
  const o = q.main ? q.set * 0.62 : 0.55, z0 = rnd(), su = (rnd() - 0.5) * (w - 2.4), ang = ry + Math.PI;
  if (q.main && q.set > 1.7 && z0 < 0.2) bazaarStall(ctx, rnd, X(su, o + 0.2), y, Z(su, o + 0.2), ang, pick(rnd, ["thela", "thela", "veg", "fruit", "food", "chai", "juice"]));
  else if (q.main && z0 < 0.31) p("auto", su, y, o + 0.1, { ry: Math.PI / 2 * (rnd() < 0.5 ? 1 : -1) });
  else if (z0 < 0.46) p("scooter", su, y, o, { ry: Math.PI / 2 + rnd() * 0.3, tint: pick(rnd, [0x1c1f24, 0x8c2f24, 0x2b5288]) });
  else if (z0 < 0.485 && q.main) p("cow", su, y, o + 0.2, { ry: Math.PI / 2, tint: pick(rnd, [0xd9d2c4, 0xb89a78, 0x8a6246]) });
  else if (z0 < 0.62) p("drum", su, y, 0.42, { tint: 0x1f4f8c });
  if (rnd() < 0.3 && ctx.smash) { // rubbish
    const gu = (rnd() < 0.5 ? -1 : 1) * (w / 2 - 0.7);
    for (let k = 0; k < 1 + rnd() * 3; k++) { const z = 0.34 + rnd() * 0.24, kind = pick(rnd, ["bag", "bag", "carton", "crate"]); ctx.smash({ x: X(gu + (rnd() - 0.5) * 0.9, 0.4 + rnd() * 0.3), y, z: Z(gu + (rnd() - 0.5) * 0.9, 0.4 + rnd() * 0.3), sx: z * 1.2, sy: z, sz: z, ry: rnd() * 3, color: kind === "bag" ? pick(rnd, [0x15181c, 0xcfcdc4, 0x1f3a5c]) : kind === "crate" ? pick(rnd, [0x2f6b3f, 0xa8431f]) : 0xa3825a, kind, hp: 1 }); }
  }
}
