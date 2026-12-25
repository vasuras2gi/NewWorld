// =====================================================================================
//  DeadEnds — no road ever just stops. After the normal "join the road ahead" pass, whatever is left is
//  finished in this order:
//   1. FRONTAGE BOULEVARD: several roads that all stop at the same edge (a coast, a district border) are tied
//      together by one boulevard running along that edge
//   2. LONG LINK: a road that can reach another road within ~650 m over land and gentle ground does
//   3. DESTINATION: highways / avenues end at somewhere worth driving to -
//        coast  -> a plaza with a pier, lifeguard tower, beach cabins and palms
//        inland -> a cul-de-sac colony: a ring of houses with gardens around a turnaround island
//      narrow alleys end at a shop / house that closes the street
//  Everything is merged flat-coloured geometry + oriented box colliders (walls you cannot walk through).
// =====================================================================================
import * as THREE from "three";
import { getTerrainHeight, riverInfluence } from "./Terrain";

const landAt = (x, z) => getTerrainHeight(x, z) > -0.35 || riverInfluence(x, z) > 0.02; // a river is bridged, the sea is not

// every 12 m must be land (or a bridgeable river) and not climb steeper than `maxSlope`
function pathOk(x0, z0, x1, z1, maxSlope = 0.11) {
  const d = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.ceil(d / 12));
  let hp = getTerrainHeight(x0, z0);
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    if (!landAt(x, z)) return false;
    const h = getTerrainHeight(x, z);
    if (riverInfluence(x, z) < 0.02 && Math.abs(h - hp) / (d / n) > maxSlope) return false;
    hp = h;
  }
  return true;
}

const hashN = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
const pick = (arr, k) => arr[Math.abs(k) % arr.length];

export function finishDeadEnds(rn, ends, junctions) {
  const left = [];
  const resolved = new Set();
  const stations = rn._allStations || [];

  // ---------------------------------------------------------------- 1. frontage boulevards
  const faceOf = (e) => (Math.abs(e.tx) > 0.92 ? (e.tx > 0 ? "E" : "W") : Math.abs(e.tz) > 0.92 ? (e.tz > 0 ? "S" : "N") : null);
  for (const face of ["E", "W", "S", "N"]) {
    const horiz = face === "E" || face === "W"; // boulevard runs along z, the ends are spread along z
    const list = ends.filter((e) => !resolved.has(e) && faceOf(e) === face).sort((a, b) => (horiz ? a.z - b.z : a.x - b.x));
    let cluster = [];
    const flush = () => {
      if (cluster.length >= 2) tryBoulevard(cluster, face, horiz);
      cluster = [];
    };
    for (const e of list) {
      const last = cluster[cluster.length - 1];
      const fa = horiz ? e.x : e.z, la = last ? (horiz ? last.x : last.z) : 0;
      const al = horiz ? e.z : e.x, ll = last ? (horiz ? last.z : last.x) : 0;
      if (last && (Math.abs(fa - la) > 70 || Math.abs(al - ll) > 520)) flush();
      cluster.push(e);
    }
    flush();
  }
  function tryBoulevard(cluster, face, horiz) {
    const vals = cluster.map((e) => (horiz ? e.x : e.z));
    const c = face === "E" || face === "S" ? Math.max(...vals) + 22 : Math.min(...vals) - 22;
    const al = cluster.map((e) => (horiz ? e.z : e.x));
    const a0 = Math.min(...al), a1 = Math.max(...al);
    // the whole boulevard and every extension must be buildable
    const P = (a, f) => (horiz ? [f, a] : [a, f]);
    for (let a = a0; a <= a1; a += 12) { const [x, z] = P(a, c); if (!landAt(x, z)) return; }
    if (!pathOk(...P(a0, c), ...P(a1, c), 0.14)) return;
    for (const e of cluster) { if (!pathOk(e.x, e.z, ...P(horiz ? e.z : e.x, c), 0.14)) return; }
    const opts = { width: 13, sidewalkW: 1.5, hasDivider: false, hasSideWalls: false, variant: "avenue", junctions, noEnds: true };
    rn.lineRoad(...P(a0, c), ...P(a1, c), { ...opts, name: `frontage_${face}_${Math.round(c)}` });
    for (const e of cluster) {
      const [px, pz] = P(horiz ? e.z : e.x, c);
      if (Math.hypot(px - e.x, pz - e.z) > 3) rn.lineRoad(e.x, e.z, px, pz, { ...e.opts, noEnds: true, name: `frontage_ext_${e.name}` });
      resolved.add(e);
    }
  }

  // ---------------------------------------------------------------- 2. long links
  let linkId = 0;
  for (const e of ends) {
    if (resolved.has(e)) continue;
    let best = null, bd = 1e9;
    const maxD = e.opts && e.opts.variant === "gully" ? 160 : 650;
    for (let k = 0; k < stations.length; k++) {
      const q = stations[k];
      if (q.rid === e.rid && Math.abs(q.i - e.idx) < 40) continue;
      if ((q.e || 0) > 2) continue;
      const dx = q.x - e.x, dz = q.z - e.z, d = Math.hypot(dx, dz);
      if (d < 20 || d > maxD || d >= bd) continue;
      if ((dx * e.tx + dz * e.tz) / d < 0.2) continue;
      if (!pathOk(e.x, e.z, q.x, q.z, 0.1)) continue;
      bd = d; best = q;
    }
    if (best) {
      const dx = best.x - e.x, dz = best.z - e.z, d = Math.hypot(dx, dz);
      const L1 = Math.min(30, d * 0.3), ap = Math.min(26, d * 0.3);
      rn.splineRoad(
        [[e.x, e.z], [e.x + e.tx * L1, e.z + e.tz * L1], [best.x - (dx / d) * ap, best.z - (dz / d) * ap], [best.x, best.z]],
        { ...e.opts, junctions, noEnds: true, name: `longlink_${++linkId}_${e.name}` }
      );
      resolved.add(e);
    } else left.push(e);
  }

  // ---------------------------------------------------------------- 3. destinations
  for (const e of left) {
    const narrow = e.width < 8;
    (rn.deadEndSites = rn.deadEndSites || []);
    if (narrow) { rn.deadEndSites.push({ kind: "alley", x: e.x, z: e.z, name: e.name }); alleyShop(rn, e); continue; }
    rn.addTurnaround(e);
    const R = Math.max(9, e.width * 0.9);
    const cx = e.x + e.tx * R * 0.7, cz = e.z + e.tz * R * 0.7;
    // sea ahead? (sample the line ahead of the circle)
    let sea = false;
    for (const dd of [30, 50, 75, 100]) if (getTerrainHeight(cx + e.tx * dd, cz + e.tz * dd) < -0.8) { sea = true; break; }
    if (sea || getTerrainHeight(cx, cz) < 0.9) { rn.deadEndSites.push({ kind: "pier", x: cx, z: cz, name: e.name }); beachPlaza(rn, e, cx, cz, R); }
    else { const n = colony(rn, e, cx, cz, R); rn.deadEndSites.push({ kind: "colony", houses: n, x: cx, z: cz, name: e.name }); }
  }
}

// ------------------------------------------------------------------ shared building bits
function farFromRoads(rn, x, z, r, skipRid, skipIdxNear) {
  const st = rn._allStations || [];
  for (let k = 0; k < st.length; k++) {
    const q = st[k];
    if (q.rid === skipRid && Math.abs(q.i - skipIdxNear) < 14) continue; // the road this colony hangs off
    if (Math.hypot(q.x - x, q.z - z) < q.hw + r) return false;
  }
  return true;
}
const PAL_WALL = [0xf1e4c8, 0xe8d3b0, 0xd9e2ea, 0xf3d9d0, 0xcfe0c3, 0xe9e4f1, 0xf2eee3, 0xdcc9ae];
const PAL_ROOF = [0x8b3a2f, 0x5b6470, 0x7c4a2d, 0x3f4a5a, 0x9a5b3c];

function house(rn, x, z, fx, fz, W, D, H, seed, ground) {
  const gB = rn.prims.box, gC = rn.prims.cyl;
  const yaw = Math.atan2(fx, fz);
  const sx = Math.cos(yaw), sz = -Math.sin(yaw); // local +x in world
  const wall = pick(PAL_WALL, seed), roof = pick(PAL_ROOF, seed >> 3);
  const y0 = ground - 0.8, bodyH = H + 0.8;
  const P = (ax, ay, az) => [x + sx * ax + fx * az, ay, z + sz * ax + fz * az]; // local (ax, az) -> world
  const add = (geo, color, ax, ay, az, w, h, d, rot) => rn.structParts.push({ geo, color, pos: P(ax, ay, az), rot: rot || [0, yaw, 0], scale: [w, h, d] });
  add(gB, wall, 0, y0 + bodyH / 2, 0, W, bodyH, D);
  add(gB, 0x6b7280, 0, y0 + 0.45, 0, W + 0.25, 0.9, D + 0.25); // plinth
  // gable roof along local z
  const th = 0.4, ridgeH = (W / 2) * Math.tan(th);
  const pw = W / 2 / Math.cos(th) + 0.45;
  add(gB, roof, -W / 4, y0 + bodyH + ridgeH / 2 + 0.1, 0, pw, 0.26, D + 0.9, [0, yaw, th]);
  add(gB, roof, W / 4, y0 + bodyH + ridgeH / 2 + 0.1, 0, pw, 0.26, D + 0.9, [0, yaw, -th]);
  for (const sgn of [-1, 1]) { // gable ends: three narrowing slabs approximate the triangle
    add(gB, wall, 0, y0 + bodyH + ridgeH * 0.17, sgn * (D / 2 - 0.12), W * 0.86, ridgeH * 0.34, 0.24);
    add(gB, wall, 0, y0 + bodyH + ridgeH * 0.51, sgn * (D / 2 - 0.12), W * 0.56, ridgeH * 0.34, 0.24);
    add(gB, wall, 0, y0 + bodyH + ridgeH * 0.85, sgn * (D / 2 - 0.12), W * 0.26, ridgeH * 0.30, 0.24);
  }
  // front (local +z): door, porch, windows
  add(gB, 0x3b2a20, W * 0.12, y0 + 0.8 + 1.15, D / 2 + 0.06, 1.1, 2.2, 0.14);
  add(gB, 0xcbd5e1, W * 0.12, y0 + 0.8 + 2.4, D / 2 + 0.6, 2.6, 0.18, 1.3); // porch roof
  add(gB, 0x94a3b8, W * 0.12, y0 + 0.8 + 0.05, D / 2 + 0.7, 2.4, 0.22, 1.5); // step
  for (const wx of [-W * 0.3, W * 0.36]) add(gB, 0x7dd3fc, wx, y0 + 0.8 + 1.9, D / 2 + 0.05, 1.5, 1.2, 0.12);
  for (const sgn of [-1, 1]) for (const wz of [-D * 0.22, D * 0.22]) add(gB, 0x7dd3fc, sgn * (W / 2 + 0.03), y0 + 0.8 + 1.9, wz, 0.1, 1.2, 1.3);
  // chimney
  add(gB, 0x8b5e4b, -W * 0.25, y0 + bodyH + ridgeH + 0.5, -D * 0.2, 0.8, 2.0, 0.8);
  // driveway + low front fence + tree + mailbox
  add(gB, 0x4b5563, -W * 0.28, ground + 0.03, D / 2 + 5.4, 3.4, 0.08, 10.6);
  for (let k = -3; k <= 3; k++) if (Math.abs(k) > 0) add(gB, 0xf8fafc, k * 2.6, ground + 0.45, D / 2 + 10.0, 0.2, 0.9, 0.2);
  add(gB, 0xf8fafc, -7.8, ground + 0.7, D / 2 + 10.0, 5.2, 0.12, 0.12);
  add(gB, 0xf8fafc, 7.8, ground + 0.7, D / 2 + 10.0, 5.2, 0.12, 0.12);
  add(gC, 0x5b3a1e, W * 0.5 + 2.0, ground + 1.0, D * 0.15, 0.35, 2.4, 0.35);
  add(gC, 0x2f7d32, W * 0.5 + 2.0, ground + 3.3, D * 0.15, 3.0, 3.0, 3.0);
  add(gC, 0x4a7c3a, W * 0.5 + 2.0, ground + 4.1, D * 0.15, 2.0, 1.6, 2.0);
  rn.addWallCollider(x, z, yaw, W / 2 + 0.1, D / 2 + 0.1, ground - 1.0, ground + H + ridgeH + 0.9);
  rn.addWallCollider(P(W * 0.5 + 2.0, 0, D * 0.15)[0], P(W * 0.5 + 2.0, 0, D * 0.15)[2], yaw, 0.3, 0.3, ground - 1.0, ground + 3.0); // the tree trunk
}

// ------------------------------------------------------------------ inland: cul-de-sac colony
function colony(rn, e, cx, cz, R) {
  const gB = rn.prims.box, gC = rn.prims.cyl;
  const y = getTerrainHeight(cx, cz);
  // island in the middle of the turnaround: lawn + tree + a tiny sign
  rn.structParts.push({ geo: gC, color: 0x3f7d3a, pos: [cx, y + 0.22, cz], scale: [R * 0.9, 0.32, R * 0.9] });
  rn.structParts.push({ geo: gC, color: 0x5b3a1e, pos: [cx, y + 1.6, cz], scale: [0.5, 3.0, 0.5] });
  rn.structParts.push({ geo: gC, color: 0x2f7d32, pos: [cx, y + 4.2, cz], scale: [4.2, 3.6, 4.2] });
  rn.structParts.push({ geo: gC, color: 0x4a7c3a, pos: [cx, y + 5.3, cz], scale: [2.8, 2.0, 2.8] });
  rn.addWallCollider(cx, cz, 0, R * 0.55, R * 0.55, y - 1, y + 1.2);

  const seed = hashN(e.name);
  const base = Math.atan2(e.tz, e.tx);
  const Rh = R + 15.5;
  let built = 0;
  for (let k = -3; k <= 3; k++) {
    const a = base + k * 0.74 + ((seed >> k) & 1) * 0.04;
    const hx = cx + Math.cos(a) * Rh, hz = cz + Math.sin(a) * Rh;
    const gy = getTerrainHeight(hx, hz);
    const hs = [getTerrainHeight(hx + 6, hz), getTerrainHeight(hx - 6, hz), getTerrainHeight(hx, hz + 6), getTerrainHeight(hx, hz - 6)];
    if (gy < 0.3 || Math.max(gy, ...hs) - Math.min(gy, ...hs) > 2.6) continue;
    if (!farFromRoads(rn, hx, hz, 13, e.rid, e.idx)) continue;
    const fx = (cx - hx) / Rh, fz = (cz - hz) / Rh; // door faces the circle
    const W = 8.6 + ((seed >> (k + 4)) & 3) * 0.7, D = 8.0 + ((seed >> (k + 7)) & 3) * 0.6;
    house(rn, hx, hz, fx, fz, W, D, 3.8 + ((seed >> (k + 2)) & 1) * 1.6, seed + k * 13 + 5, Math.max(gy, ...hs));
    built++;
  }
  // keep the regular city blocks off the whole colony
  rn.collisionSamples.push({ x: cx, z: cz, r: Rh + 15 });
  for (let k = -2; k <= 2; k++) rn.collisionSamples.push({ x: cx + Math.cos(base + k * 0.8) * (Rh + 4), z: cz + Math.sin(base + k * 0.8) * (Rh + 4), r: 14 });
  return built;
}

// ------------------------------------------------------------------ coast: plaza with a pier
function beachPlaza(rn, e, cx, cz, R) {
  const gB = rn.prims.box, gC = rn.prims.cyl;
  const tx = e.tx, tz = e.tz;
  const yaw = Math.atan2(tx, tz);
  const nx = -tz, nz = tx; // right
  const deckY = 1.25;
  const startD = R + 1.5, len = 54, width = 5.2;
  // pier deck: walkable and drivable (cars can roll out onto it), railings with colliders, posts into the sea
  const mx = cx + tx * (startD + len / 2), mz = cz + tz * (startD + len / 2);
  rn.structParts.push({ geo: gB, color: 0x9a7b55, pos: [mx, deckY - 0.12, mz], rot: [0, yaw, 0], scale: [width, 0.24, len] });
  rn.addDeckSegment(mx, mz, yaw, width / 2, width / 2, len / 2, deckY, deckY);
  for (const s of [-1, 1]) {
    const rx = mx + nx * s * (width / 2 - 0.1), rz = mz + nz * s * (width / 2 - 0.1);
    rn.structParts.push({ geo: gB, color: 0x6b4e2e, pos: [rx, deckY + 0.55, rz], rot: [0, yaw, 0], scale: [0.14, 0.1, len] });
    rn.structParts.push({ geo: gB, color: 0x6b4e2e, pos: [rx, deckY + 0.95, rz], rot: [0, yaw, 0], scale: [0.14, 0.1, len] });
    rn.addWallCollider(rx, rz, yaw, 0.14, len / 2, deckY - 0.1, deckY + 1.2);
  }
  for (let d = 2; d <= len; d += 4) {
    for (const s of [-1, 1]) {
      const px = cx + tx * (startD + d) + nx * s * (width / 2 - 0.1), pz = cz + tz * (startD + d) + nz * s * (width / 2 - 0.1);
      rn.structParts.push({ geo: gC, color: 0x4a3a28, pos: [px, deckY - 2.8, pz], scale: [0.36, 6.2, 0.36] });
      rn.structParts.push({ geo: gB, color: 0x6b4e2e, pos: [px, deckY + 0.6, pz], scale: [0.2, 1.2, 0.2] });
    }
  }
  // end of the pier: a small gazebo roof on four posts + lamps
  const ex = cx + tx * (startD + len - 5), ez = cz + tz * (startD + len - 5);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rn.structParts.push({ geo: gC, color: 0xe2e8f0, pos: [ex + nx * sx * 2.0 + tx * sz * 2.0, deckY + 1.6, ez + nz * sx * 2.0 + tz * sz * 2.0], scale: [0.22, 3.2, 0.22] });
  rn.structParts.push({ geo: gB, color: 0xb45309, pos: [ex, deckY + 3.4, ez], rot: [0, yaw, 0], scale: [5.4, 0.3, 5.4] });
  rn.glowParts.push({ geo: gB, color: 0xfff3c4, pos: [ex, deckY + 3.1, ez], scale: [0.5, 0.2, 0.5] });
  // beach: lifeguard tower, two cabins, palms, a bench
  const side = hashN(e.name) % 2 ? 1 : -1;
  const lx = cx + nx * side * (R + 9), lz = cz + nz * side * (R + 9);
  const ly = Math.max(getTerrainHeight(lx, lz), 0.3);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rn.structParts.push({ geo: gC, color: 0x7c2d12, pos: [lx + sx * 1.0, ly + 1.4, lz + sz * 1.0], scale: [0.2, 3.0, 0.2] });
  rn.structParts.push({ geo: gB, color: 0xf8fafc, pos: [lx, ly + 3.1, lz], scale: [2.8, 1.5, 2.8] });
  rn.structParts.push({ geo: gB, color: 0xdc2626, pos: [lx, ly + 4.0, lz], scale: [3.4, 0.25, 3.4] });
  rn.addWallCollider(lx, lz, 0, 1.2, 1.2, ly - 1, ly + 4.2);
  for (const k of [0, 1]) {
    const bx = cx + nx * -side * (R + 11 + k * 8) - tx * 3, bz = cz + nz * -side * (R + 11 + k * 8) - tz * 3;
    const by = Math.max(getTerrainHeight(bx, bz), 0.3);
    const col = k ? 0x38bdf8 : 0xfb923c;
    rn.structParts.push({ geo: gB, color: col, pos: [bx, by + 1.5, bz], rot: [0, yaw, 0], scale: [4.4, 3.0, 4.0] });
    rn.structParts.push({ geo: gB, color: 0xf8fafc, pos: [bx, by + 3.1, bz], rot: [0, yaw, 0], scale: [5.0, 0.3, 4.6] });
    rn.structParts.push({ geo: gB, color: 0x1e293b, pos: [bx + tx * 2.05, by + 1.0, bz + tz * 2.05], rot: [0, yaw, 0], scale: [1.2, 2.0, 0.1] });
    rn.addWallCollider(bx, bz, yaw, 2.3, 2.1, by - 1, by + 3.3);
  }
  for (const [ox, oz] of [[-10, 5], [10, 8], [-12, -6], [12, -4]]) {
    const px = cx + nx * ox + tx * (R + oz), pz = cz + nz * ox + tz * (R + oz);
    const py = getTerrainHeight(px, pz);
    if (py < 0.1) continue;
    rn.structParts.push({ geo: gC, color: 0x8b6b3f, pos: [px, py + 2.0, pz], scale: [0.34, 4.0, 0.34] });
    rn.structParts.push({ geo: gC, color: 0x2f9e44, pos: [px, py + 4.2, pz], scale: [3.4, 0.5, 3.4] });
    rn.addWallCollider(px, pz, 0, 0.3, 0.3, py - 1, py + 3.0);
  }
  rn.collisionSamples.push({ x: cx, z: cz, r: R + 22 });
}

// ------------------------------------------------------------------ narrow alley: closed by a shop / house
function alleyShop(rn, e) {
  const gB = rn.prims.box;
  const d = 6.0 + 4.0; // front face 6 m beyond the last station
  const x = e.x + e.tx * d, z = e.z + e.tz * d;
  const y = getTerrainHeight(x, z);
  const yaw = Math.atan2(e.tx, e.tz);
  const seed = hashN(e.name);
  const W = Math.max(e.width + 9, 12), D = 8.0, H = 5.4 + (seed & 3) * 0.8;
  const wall = pick(PAL_WALL, seed), nx = -e.tz, nz = e.tx;
  const P = (ax, az) => [x + nx * ax - e.tx * az, z + nz * ax - e.tz * az]; // local az positive = toward the alley
  const add = (geo, color, ax, ay, az, w, h, dd) => { const [px, pz] = P(ax, az); rn.structParts.push({ geo, color, pos: [px, ay, pz], rot: [0, yaw, 0], scale: [w, h, dd] }); };
  add(gB, wall, 0, y - 0.8 + (H + 0.8) / 2, 0, W, H + 0.8, D);
  add(gB, 0x475569, 0, y + H + 0.2, 0, W + 0.4, 0.4, D + 0.4); // parapet
  add(gB, 0x3b2a20, 0, y + 1.2, D / 2 + 0.06, 1.4, 2.4, 0.14); // door facing the alley
  add(gB, pick([0xdc2626, 0x2563eb, 0x16a34a, 0xd97706], seed >> 2), 0, y + 2.9, D / 2 + 0.9, W * 0.7, 0.22, 1.8); // awning
  add(gB, 0xfef3c7, W * 0.28, y + 1.8, D / 2 + 0.06, 2.4, 1.6, 0.12);
  add(gB, 0x7dd3fc, -W * 0.28, y + 1.8, D / 2 + 0.06, 2.4, 1.6, 0.12);
  add(gB, 0x1e293b, -W * 0.5 + 1.2, y + 0.55, D / 2 + 1.4, 1.0, 1.1, 0.9); // bin
  rn.addWallCollider(x, z, yaw, W / 2, D / 2, y - 1, y + H + 0.6);
  rn.collisionSamples.push({ x, z, r: Math.max(W, D) * 0.8 });
}
