// =====================================================================================
//  BAYLINE ELEVATED METRO — a double-track viaduct from the east pier through the port, Bayview Central and the
//  Neon Quarter, down Southshore past Sadar Bazaar to the airport.  Pillars (portal bents over roads, single
//  piers elsewhere), walkable deck + parapets, island-style side platforms with glass canopies, escalator ramps
//  and entrance kiosks at every station, and trains that accelerate, brake, dwell and reverse at the ends.
// =====================================================================================
import * as THREE from "three";
import { getTerrainHeight } from "./Terrain";
import { METRO } from "./maps/BayMap";
import { mergeFlatParts } from "./RoadNetwork";

const DS = 6;                 // deck segment length
const DECK_W = 9.6;           // plain viaduct width
const STA_W = 17.6;           // station width (side platforms)
const STA_LEN = 100;
const CLEAR = 10.8;           // rail height above the terrain
const MAX_SLOPE = 0.055;
const RAIL_H = 0.28;

// ------------------------------------------------------------------ path (polyline with rounded corners), sampled every DS
function buildPath() {
  const pts = METRO.path, R = METRO.cornerR;
  const out = [];
  const push = (x, z) => { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - x, l[1] - z) > 0.01) out.push([x, z]); };
  push(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const d1 = [b[0] - a[0], b[1] - a[1]], d2 = [c[0] - b[0], c[1] - b[1]];
    const l1 = Math.hypot(...d1), l2 = Math.hypot(...d2);
    const u1 = [d1[0] / l1, d1[1] / l1], u2 = [d2[0] / l2, d2[1] / l2];
    const p0 = [b[0] - u1[0] * R, b[1] - u1[1] * R], p1 = [b[0] + u2[0] * R, b[1] + u2[1] * R];
    push(p0[0], p0[1]);
    for (let k = 1; k < 12; k++) { // quadratic bezier through the corner
      const t = k / 12, m = 1 - t;
      push(m * m * p0[0] + 2 * m * t * b[0] + t * t * p1[0], m * m * p0[1] + 2 * m * t * b[1] + t * t * p1[1]);
    }
    push(p1[0], p1[1]);
  }
  push(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  // resample at constant spacing
  const cum = [0];
  for (let i = 1; i < out.length; i++) cum.push(cum[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
  const total = cum[cum.length - 1];
  const n = Math.max(2, Math.round(total / DS));
  const res = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const s = (k / n) * total;
    while (j < out.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    res.push({ s, x: out[j][0] + (out[j + 1][0] - out[j][0]) * t, z: out[j][1] + (out[j + 1][1] - out[j][1]) * t });
  }
  return { samples: res, total, ds: total / n };
}

export function buildMetro(rn) {
  const { samples, total, ds } = buildPath();
  const N = samples.length;
  const box = rn.prims.box, cyl = rn.prims.cyl;
  const S = rn.structParts, Gp = rn.glowParts;
  const cs = rn.collisionSamples;
  const roadBelow = (x, z, pad = 0) => {
    for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (c.metro) continue; const dx = x - c.x, dz = z - c.z; const r = c.r + pad; if (dx * dx + dz * dz < r * r) return true; }
    return false;
  };

  // heading per sample
  for (let i = 0; i < N; i++) {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(N - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    samples[i].tx = dx / l; samples[i].tz = dz / l; samples[i].nx = -dz / l; samples[i].nz = dx / l;
    samples[i].yaw = Math.atan2(dx, dz);
  }
  // snap stations onto the path
  const stations = METRO.stations.map((st) => {
    let bi = 0, bd = 1e9;
    for (let i = 0; i < N; i++) { const d = Math.hypot(samples[i].x - st.x, samples[i].z - st.z); if (d < bd) { bd = d; bi = i; } }
    return { name: st.name, i: bi, s: samples[bi].s, x: samples[bi].x, z: samples[bi].z };
  }).sort((a, b) => a.s - b.s);

  // ---- height profile: terrain + clearance, above every elevated road it crosses, flat through stations, grade-limited
  const h = new Array(N);
  for (let i = 0; i < N; i++) {
    let g = -1e9;
    for (let k = -2; k <= 2; k++) { const q = samples[Math.max(0, Math.min(N - 1, i + k))]; g = Math.max(g, getTerrainHeight(q.x, q.z)); }
    let need = Math.max(g, 0) + CLEAR;
    // elevated roads below (flyovers / bridges): stay 8.5 m above their deck
    for (const st of rn._allStations || []) {
      if ((st.e || 0) < 1.5) continue;
      if (Math.abs(st.x - samples[i].x) > 22 || Math.abs(st.z - samples[i].z) > 22) continue;
      if (Math.hypot(st.x - samples[i].x, st.z - samples[i].z) < st.hw + DECK_W * 0.5 + 3) need = Math.max(need, st.y + 8.5);
    }
    h[i] = need;
  }
  const envelope = () => {
    for (let i = 1; i < N; i++) h[i] = Math.max(h[i], h[i - 1] - MAX_SLOPE * ds);
    for (let i = N - 2; i >= 0; i--) h[i] = Math.max(h[i], h[i + 1] - MAX_SLOPE * ds);
  };
  envelope();
  const half = Math.ceil(STA_LEN / 2 / ds);
  for (const st of stations) {
    let m = -1e9;
    for (let i = Math.max(0, st.i - half - 4); i <= Math.min(N - 1, st.i + half + 4); i++) m = Math.max(m, h[i]);
    for (let i = Math.max(0, st.i - half - 4); i <= Math.min(N - 1, st.i + half + 4); i++) h[i] = m;
    st.y = m;
  }
  envelope();
  for (const st of stations) st.y = h[st.i];
  for (let i = 0; i < N; i++) samples[i].y = h[i];
  const inStation = new Array(N).fill(-1);
  stations.forEach((st, si) => { for (let i = Math.max(0, st.i - half); i <= Math.min(N - 1, st.i + half); i++) inStation[i] = si; });

  // ---- deck, rails, parapets, light strips
  const line = METRO.color;
  for (let i = 0; i < N - 1; i++) {
    const a = samples[i], b = samples[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, my = (a.y + b.y) / 2;
    const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(b.y - a.y, len);
    const nx = -dz / len, nz = dx / len;
    const stn = inStation[i] >= 0 && inStation[i + 1] >= 0;
    const W = stn ? STA_W : DECK_W;
    const at = (off, up) => [mx + nx * off, my + up, mz + nz * off];
    const rot = [pitch, yaw, 0];
    S.push({ geo: box, color: 0x9ca3af, pos: at(0, -0.55), rot, scale: [W, 1.1, len + 0.3] });               // slab
    S.push({ geo: box, color: 0x6b7280, pos: at(0, -1.35), rot, scale: [W * 0.62, 0.7, len + 0.3] });          // soffit beam
    S.push({ geo: box, color: 0x4b5563, pos: at(0, 0.1), rot, scale: [W - 1.0, 0.18, len + 0.3] });            // ballast bed
    for (const off of [-2.75, -1.25, 1.25, 2.75]) S.push({ geo: box, color: 0x374151, pos: at(off, 0.3), rot, scale: [0.14, 0.22, len + 0.3] }); // rails
    for (const off of [-2.0, 2.0]) S.push({ geo: box, color: 0x57534e, pos: at(off, 0.18), rot, scale: [2.5, 0.1, len + 0.3] });               // sleepers bed
    if (stn) {
      for (const sd of [-1, 1]) {
        S.push({ geo: box, color: 0xd1d5db, pos: at(sd * 6.0, 0.62), rot, scale: [5.2, 0.42, len + 0.3] });      // platform top
        S.push({ geo: box, color: 0xfacc15, pos: at(sd * 3.55, 0.85), rot, scale: [0.3, 0.06, len + 0.3] });      // tactile edge
        S.push({ geo: box, color: 0xcbd5e1, pos: at(sd * (STA_W / 2 - 0.1), 1.0), rot, scale: [0.2, 1.3, len + 0.3] }); // outer glass barrier
      }
    } else {
      for (const sd of [-1, 1]) {
        S.push({ geo: box, color: 0xcbd5e1, pos: at(sd * (W / 2 - 0.18), 0.65), rot, scale: [0.36, 1.35, len + 0.3] }); // parapet
        S.push({ geo: box, color: 0xe2e8f0, pos: at(sd * (W / 2 - 0.18), 1.38), rot, scale: [0.5, 0.12, len + 0.3] });
      }
    }
    // line-colour glow strip under the edge
    for (const sd of [-1, 1]) Gp.push({ geo: box, color: line, pos: at(sd * (W / 2 + 0.05), -0.95), rot, scale: [0.12, 0.22, len + 0.2] });
    // walking surface + parapet colliders
    rn.addDeckSegment(mx, mz, yaw, W / 2 - 0.4, W / 2, len * 0.55, a.y + RAIL_H, b.y + RAIL_H);
    for (const sd of [-1, 1]) rn.addWallCollider(mx + nx * sd * (W / 2 - 0.2), mz + nz * sd * (W / 2 - 0.2), yaw, 0.2, len * 0.52, my - 0.2, my + 2.2);
    if (i % 2 === 0) cs.push({ x: mx, z: mz, r: (stn ? STA_W : DECK_W) / 2 + 3.6, metro: true });
  }

  // ---- catenary masts every 24 m on the plain viaduct
  for (let i = 4; i < N - 4; i += 4) {
    if (inStation[i] >= 0) continue;
    const a = samples[i];
    for (const sd of [-1, 1]) {
      const px = a.x + a.nx * sd * (DECK_W / 2 - 0.5), pz = a.z + a.nz * sd * (DECK_W / 2 - 0.5);
      S.push({ geo: cyl, color: 0x64748b, pos: [px, a.y + 2.9, pz], rot: [0, 0, 0], scale: [0.2, 5.8, 0.2] });
      S.push({ geo: box, color: 0x64748b, pos: [px - a.nx * sd * 1.6, a.y + 5.6, pz - a.nz * sd * 1.6], rot: [0, a.yaw, 0], scale: [3.2, 0.14, 0.14] });
    }
  }

  // ---- pillars every ~24 m (slid along the line when they would land in a road)
  const pillar = (i0) => {
    let best = null;
    for (const sh of [0, 1, -1, 2, -2, 3, -3]) {
      const i = i0 + sh; if (i < 1 || i > N - 2) continue;
      const a = samples[i];
      const rb = roadBelow(a.x, a.z, 0.2);
      if (!rb) { best = { i, portal: false }; break; }
      const okCols = !roadBelow(a.x + a.nx * 8.4, a.z + a.nz * 8.4, -0.6) && !roadBelow(a.x - a.nx * 8.4, a.z - a.nz * 8.4, -0.6);
      if (okCols && !best) best = { i, portal: true };
    }
    if (!best) best = { i: i0, portal: true };
    const a = samples[best.i];
    const stn = inStation[best.i] >= 0;
    const topY = a.y - 1.7;
    const colAt = (px, pz, w, d) => {
      const g = getTerrainHeight(px, pz);
      const base = Math.min(g, topY - 3) - 0.6;
      const hh = topY - base;
      S.push({ geo: box, color: 0x9ca3af, pos: [px, base + hh / 2, pz], rot: [0, a.yaw, 0], scale: [w, hh, d] });
      S.push({ geo: box, color: 0x6b7280, pos: [px, base + 0.3, pz], rot: [0, a.yaw, 0], scale: [w + 0.5, 0.6, d + 0.5] });
      rn.addWallCollider(px, pz, a.yaw, w / 2, d / 2, base, a.y);
    };
    if (best.portal || stn) {
      const off = best.portal ? 8.4 : 6.2;
      for (const sd of [-1, 1]) colAt(a.x + a.nx * sd * off, a.z + a.nz * sd * off, 1.5, 1.7);
      S.push({ geo: box, color: 0x9ca3af, pos: [a.x, topY + 0.4, a.z], rot: [0, a.yaw + Math.PI / 2, 0], scale: [off * 2 + 2.6, 1.6, 1.9] });
      // flared heads on the columns
      for (const sd of [-1, 1]) S.push({ geo: box, color: 0x8b929c, pos: [a.x + a.nx * sd * (off - 1.4), topY - 0.3, a.z + a.nz * sd * (off - 1.4)], rot: [0, a.yaw, 0], scale: [2.0, 0.8, 2.3] });
    } else {
      colAt(a.x, a.z, 2.2, 2.6);
      S.push({ geo: box, color: 0x9ca3af, pos: [a.x, topY + 0.35, a.z], rot: [0, a.yaw + Math.PI / 2, 0], scale: [DECK_W - 1.0, 1.1, 2.4] });
      S.push({ geo: box, color: 0x8b929c, pos: [a.x, topY - 0.7, a.z], rot: [0, a.yaw + Math.PI / 2, 0], scale: [3.4, 1.0, 2.5] });
    }
  };
  for (let i = 3; i < N - 2; i += 4) pillar(i);

  // ---- stations
  const stationInfo = [];
  for (const st of stations) {
    const a = samples[st.i];
    const y = a.y;
    const at = (along, off, up) => [a.x + a.tx * along + a.nx * off, y + up, a.z + a.tz * along + a.nz * off];
    const yaw = a.yaw;
    // canopy roof (glass look) on columns
    S.push({ geo: box, color: 0xe2e8f0, pos: at(0, 0, 5.6), rot: [0, yaw, 0], scale: [STA_W + 1.6, 0.35, STA_LEN - 8] });
    S.push({ geo: box, color: 0x7dd3fc, pos: at(0, 0, 5.84), rot: [0, yaw, 0], scale: [STA_W - 4.0, 0.14, STA_LEN - 18] });
    S.push({ geo: box, color: 0xcbd5e1, pos: at(0, 0, 5.2), rot: [0, yaw, 0], scale: [STA_W + 1.0, 0.5, STA_LEN - 6] });
    for (let t = -STA_LEN / 2 + 8; t <= STA_LEN / 2 - 8; t += 11) {
      for (const sd of [-1, 1]) {
        const p = at(t, sd * 7.4, 2.9);
        S.push({ geo: box, color: 0xcbd5e1, pos: p, rot: [0, yaw, 0], scale: [0.5, 5.4, 0.5] });
        rn.addWallCollider(p[0], p[2], yaw, 0.25, 0.25, y, y + 6);
        // benches + bin
        if (Math.round(t / 11) % 2 === 0) S.push({ geo: box, color: 0x374151, pos: at(t, sd * 5.4, 1.1), rot: [0, yaw, 0], scale: [0.7, 0.45, 2.2] });
      }
      Gp.push({ geo: box, color: 0xfff7d6, pos: at(t, 0, 5.0), rot: [0, yaw, 0], scale: [STA_W - 6, 0.12, 1.2] });
    }
    // wayfinding pylons + line-colour boards at both ends and the middle
    for (const t of [-STA_LEN / 2 + 5, 0, STA_LEN / 2 - 5]) for (const sd of [-1, 1]) {
      const p = at(t, sd * 4.6, 2.6);
      S.push({ geo: box, color: 0x334155, pos: p, rot: [0, yaw, 0], scale: [0.35, 3.6, 1.6] });
      Gp.push({ geo: box, color: line, pos: at(t, sd * 4.6, 3.6), rot: [0, yaw, 0], scale: [0.42, 1.0, 1.5] });
      Gp.push({ geo: box, color: 0xffffff, pos: at(t, sd * 4.6, 3.6), rot: [0, yaw, 0], scale: [0.46, 0.32, 1.0] });
    }
    // big roof sign
    Gp.push({ geo: box, color: line, pos: at(0, 0, 7.4), rot: [0, yaw, 0], scale: [2.4, 2.0, 12] });
    Gp.push({ geo: box, color: 0xffffff, pos: at(0, 0, 7.4), rot: [0, yaw, 0], scale: [2.5, 0.7, 7] });
    S.push({ geo: box, color: 0x334155, pos: at(0, 0, 6.2), rot: [0, yaw, 0], scale: [0.5, 1.2, 1.0] });
    // escalator ramps down to the street at both ends + entrance kiosks
    const rampLen = Math.max(34, (y + 0.6 - getTerrainHeight(a.x, a.z)) / 0.26);
    for (const endSign of [-1, 1]) for (const sd of [-1, 1]) {
      // stairs leave the platform sideways (perpendicular to the track) so they never run along / over the street
      const along0 = endSign * (STA_LEN / 2 - 9), along1 = along0;
      const off = sd * (STA_W / 2 - 0.4);
      const p0 = at(along0, off, 0.6), P1X = p0x(along1, sd, rampLen, a), P1Z = p0z(along1, sd, rampLen, a);
      // the foot of the escalator (and its kiosk) must never land on a carriageway: swing the ramp sideways until it is clear
      const roadHit = (x, z, pad) => { for (const q of rn.collisionSamples) if (!q.metro && Math.hypot(q.x - x, q.z - z) < q.r + pad) return true; return false; };
      const bx = P1X, bz = P1Z;
      const baseL = rampLen, baseA = Math.atan2(a.nx * sd, a.nz * sd);
      let pickA = baseA, pickL = baseL;
      outer: for (const dL of [0, -8, 10, -14]) for (const dA of [0, 0.3, -0.3, 0.6, -0.6]) {
        const LL = baseL + dL, AA = baseA + dA;
        let bad = false;
        for (let f = 0.25; f <= 1.0001 && !bad; f += 0.125) {
          const qx = p0[0] + Math.sin(AA) * LL * f, qz = p0[2] + Math.cos(AA) * LL * f;
          if ((1 - f) * (p0[1] - getTerrainHeight(bx, bz)) > 6.0) continue; // still high above any road
          if (roadHit(qx, qz, 2.6)) bad = true;
        }
        const kx = p0[0] + Math.sin(AA) * (LL + 2.2) + Math.cos(AA) * sd * 5.6, kz = p0[2] + Math.cos(AA) * (LL + 2.2) - Math.sin(AA) * sd * 5.6;
        if (!bad && roadHit(kx, kz, 4.5)) bad = true;
        if (!bad) { pickA = AA; pickL = LL; break outer; }
      }
      const p1x = p0[0] + Math.sin(pickA) * pickL, p1z = p0[2] + Math.cos(pickA) * pickL;
      const g1 = getTerrainHeight(p1x, p1z) + 0.2;
      const dx = p1x - p0[0], dz = p1z - p0[2], L = Math.hypot(dx, dz), ry = Math.atan2(dx, dz), rp = -Math.atan2(g1 - p0[1], L);
      const mx = (p0[0] + p1x) / 2, mz = (p0[2] + p1z) / 2, my = (p0[1] + g1) / 2;
      S.push({ geo: box, color: 0x64748b, pos: [mx, my - 0.25, mz], rot: [rp, ry, 0], scale: [3.6, 0.5, L] });
      S.push({ geo: box, color: 0x1f2937, pos: [mx, my + 0.02, mz], rot: [rp, ry, 0], scale: [2.6, 0.08, L] });
      const nxr = Math.cos(ry), nzr = -Math.sin(ry);
      for (const e of [-1, 1]) S.push({ geo: box, color: 0xcbd5e1, pos: [mx + nxr * e * 1.7, my + 0.55, mz + nzr * e * 1.7], rot: [rp, ry, 0], scale: [0.2, 1.1, L] });
      for (const e of [-1, 1]) Gp.push({ geo: box, color: line, pos: [mx + nxr * e * 1.85, my + 0.2, mz + nzr * e * 1.85], rot: [rp, ry, 0], scale: [0.08, 0.14, L] });
      rn.addDeckSegment(mx, mz, ry, 1.5, 1.8, L * 0.5, p0[1], g1);
      for (let f = 0.12; f < 0.95; f += 0.14) { // support legs
        const lx = p0[0] + Math.sin(ry) * L * f, lz = p0[2] + Math.cos(ry) * L * f, ly = p0[1] + (g1 - p0[1]) * f - 0.5, gy = getTerrainHeight(lx, lz);
        if (ly - gy < 1.2) continue;
        S.push({ geo: box, color: 0x94a3b8, pos: [lx, (ly + gy) / 2, lz], rot: [0, ry, 0], scale: [3.0, ly - gy, 0.7] });
        rn.addWallCollider(lx, lz, ry, 1.5, 0.35, gy - 0.2, ly);
      }
      rn.addWallCollider(mx + nxr * 1.75, mz + nzr * 1.75, ry, 0.15, L * 0.5, Math.min(p0[1], g1) - 0.4, Math.max(p0[1], g1) + 1.1);
      rn.addWallCollider(mx - nxr * 1.75, mz - nzr * 1.75, ry, 0.15, L * 0.5, Math.min(p0[1], g1) - 0.4, Math.max(p0[1], g1) + 1.1);
      // entrance kiosk at the foot
      const fx = p1x + Math.sin(ry) * 2.2 + nxr * sd * 5.6, fz = p1z + Math.cos(ry) * 2.2 + nzr * sd * 5.6, fy = getTerrainHeight(fx, fz); // beside the foot of the stairs, never in front of it
      S.push({ geo: box, color: 0xe5e7eb, pos: [fx, fy + 1.8, fz], rot: [0, ry, 0], scale: [5.4, 3.6, 4.4] });
      S.push({ geo: box, color: 0x334155, pos: [fx, fy + 3.75, fz], rot: [0, ry, 0], scale: [5.9, 0.3, 4.9] });
      S.push({ geo: box, color: 0x38bdf8, pos: [fx - Math.sin(ry) * 2.25, fy + 1.6, fz - Math.cos(ry) * 2.25], rot: [0, ry, 0], scale: [3.6, 2.4, 0.2] });
      Gp.push({ geo: box, color: line, pos: [fx, fy + 4.7, fz], rot: [0, ry, 0], scale: [3.4, 1.1, 0.5] });
      Gp.push({ geo: box, color: 0xffffff, pos: [fx, fy + 4.7, fz], rot: [0, ry, 0], scale: [2.2, 0.34, 0.56] });
      rn.addWallCollider(fx, fz, ry, 2.7, 2.2, fy - 0.3, fy + 4);
      cs.push({ x: fx, z: fz, r: 6.5, metro: true });
    }
    cs.push({ x: a.x, z: a.z, r: STA_W / 2 + 4, metro: true });
    stationInfo.push({ name: st.name, i: st.i, s: st.s, x: st.x, z: st.z, y });
  }

  // names for the HUD + path for trains
  const route = { samples, total, ds, stations: stationInfo };
  rn.metro = route;
  return route;
}

// ------------------------------------------------------------------ trains
// foot-of-ramp helpers (perpendicular to the track, starting at the platform edge)
function p0x(along, sd, len, a) { return a.x + a.tx * along + a.nx * sd * (STA_W / 2 - 0.4) + a.nx * sd * len; }
function p0z(along, sd, len, a) { return a.z + a.tz * along + a.nz * sd * (STA_W / 2 - 0.4) + a.nz * sd * len; }

export class MetroTrains {
  constructor(scene, rn) {
    this.rn = rn;
    this.route = rn.metro;
    this.group = new THREE.Group();
    this.trains = [];
    if (!this.route) return;
    const box = rn.prims.box, cyl = rn.prims.cyl;
    const CAR_L = 19, GAP = 0.7, NCARS = 3;
    const parts = [], glowParts = [];
    const B = (c, x, y, z, sx, sy, sz, rot) => parts.push({ geo: box, color: c, pos: [x, y, z], scale: [sx, sy, sz], rot });
    const G = (c, x, y, z, sx, sy, sz) => glowParts.push({ geo: box, color: c, pos: [x, y, z], scale: [sx, sy, sz] });
    // one car, centred, nose toward +z
    B(0xe5e7eb, 0, 2.2, 0, 2.9, 3.0, CAR_L);               // body
    B(0x1f2937, 0, 0.75, 0, 2.7, 0.9, CAR_L - 1.6);        // skirt
    B(0x0f172a, 0, 2.55, 0, 2.94, 0.95, CAR_L - 4.2);      // window band
    B(METRO.color, 0, 1.55, 0, 2.94, 0.34, CAR_L + 0.02);  // line-colour stripe
    B(0xcbd5e1, 0, 3.78, 0, 2.5, 0.22, CAR_L - 0.4);       // roof
    for (const z of [-5.5, 5.5]) B(0x94a3b8, 0, 4.0, z, 1.5, 0.35, 3.0); // AC units
    for (const z of [-CAR_L / 2 + 0.05, CAR_L / 2 - 0.05]) B(0x0f172a, 0, 2.1, z, 1.5, 2.2, 0.12);          // end door
    for (const sd of [-1, 1]) for (const z of [-5.4, 0, 5.4]) B(0x111827, sd * 1.46, 2.0, z, 0.08, 2.1, 1.3); // doors
    for (const sd of [-1, 1]) for (let z = -7.6; z <= 7.7; z += 3.8) G(0xfde68a, sd * 1.2, 2.55, z, 0.08, 0.5, 1.2); // lit windows
    // cab nose on both end cars is added via the shared geometry: slanted windscreen + lights at +z end, tail lights at -z
    const carParts = parts.slice();
    const mk = (extra, extraGlow) => {
      const m = new THREE.Group();
      const a = mergeFlatParts(carParts.concat(extra), rn.structMat);
      const g = mergeFlatParts(glowParts.concat(extraGlow), rn.glowMat);
      if (a) { a.castShadow = true; m.add(a); }
      if (g) m.add(g);
      return m;
    };
    const cabF = [{ geo: box, color: 0x0f172a, pos: [0, 2.7, CAR_L / 2 + 0.05], scale: [2.5, 1.4, 0.16], rot: [-0.25, 0, 0] }, { geo: box, color: 0xe5e7eb, pos: [0, 3.8, CAR_L / 2 - 0.3], scale: [2.8, 0.3, 1.1], rot: [-0.3, 0, 0] }];
    const glowF = [{ geo: box, color: 0xfef9c3, pos: [-0.9, 1.4, CAR_L / 2 + 0.1], scale: [0.5, 0.35, 0.1] }, { geo: box, color: 0xfef9c3, pos: [0.9, 1.4, CAR_L / 2 + 0.1], scale: [0.5, 0.35, 0.1] }, { geo: box, color: 0xef4444, pos: [0, 3.6, CAR_L / 2 + 0.1], scale: [1.2, 0.12, 0.1] }];
    // front car template (cab at +z) and rear car (cab at -z)
    const cabR = cabF.map((p) => ({ ...p, pos: [p.pos[0], p.pos[1], -p.pos[2]], rot: [-p.rot[0], 0, 0] }));
    const glowR = glowF.map((p) => ({ ...p, color: p.color === 0xef4444 ? 0xef4444 : 0xef4444, pos: [p.pos[0], p.pos[1], -p.pos[2]] }));
    this.templates = { mid: mk([], []), front: mk(cabF, glowF), rear: mk(cabR, glowR) };
    this.CAR_L = CAR_L; this.GAP = GAP; this.NCARS = NCARS;
    const total = this.route.total;
    const nTrains = 4;
    for (let k = 0; k < nTrains; k++) {
      const cars = [];
      for (let c = 0; c < NCARS; c++) {
        const tpl = c === 0 ? this.templates.front : c === NCARS - 1 ? this.templates.rear : this.templates.mid;
        const car = new THREE.Group();
        car.add(tpl.clone(true));
        this.group.add(car);
        cars.push(car);
      }
      const len = NCARS * CAR_L + (NCARS - 1) * GAP;
      const s0 = len + ((total - 2 * len) * (k + 0.5)) / nTrains;
      this.trains.push({ cars, s: s0, v: 0, dir: k % 2 ? -1 : 1, state: "dwell", dwell: 2 + k * 2.5, target: -1, len });
    }
    scene.add(this.group);
    this.nextStation = (t) => {
      const st = this.route.stations;
      // next station ahead of the train in its direction (front of train)
      const front = t.s + t.dir * (t.len / 2);
      if (t.dir > 0) { for (let i = 0; i < st.length; i++) if (st[i].s > front + 6) return i; return -1; }
      for (let i = st.length - 1; i >= 0; i--) if (st[i].s < front - 6) return i;
      return -1;
    };
  }

  _pose(s) {
    const smp = this.route.samples, ds = this.route.ds;
    const f = Math.max(0, Math.min(smp.length - 1.001, s / ds));
    const i = Math.floor(f), t = f - i, a = smp[i], b = smp[i + 1];
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, yaw: a.yaw };
  }

  // snapshot for audio: centre-car position, speed, state, remaining dwell
  sample(out) {
    out.length = 0;
    if (!this.route) return out;
    this.trains.forEach((tr, i) => {
      const p = this._pose(tr.s);
      out.push({ id: i, x: p.x, y: p.y + 3, z: p.z, v: tr.v, state: tr.state, dwell: tr.dwell, accel: true });
    });
    return out;
  }

  update(dt) {
    if (!this.route || !this.trains.length) return;
    dt = Math.min(dt, 0.1);
    const st = this.route.stations;
    const ACC = 1.3, DEC = 1.5, VMAX = 21;
    for (const t of this.trains) {
      if (t.state === "dwell") {
        t.dwell -= dt;
        if (t.dwell <= 0) {
          let n = this.nextStation(t);
          if (n < 0) { t.dir *= -1; n = this.nextStation(t); }
          t.target = n; t.state = "run";
        }
      } else {
        const tgt = st[t.target];
        const front = t.s + t.dir * (t.len / 2);
        const stopAt = tgt.s; // the platform centre is where the train centre stops
        const remaining = Math.max(0, (stopAt - t.s) * t.dir);
        const vWant = Math.min(VMAX, Math.sqrt(2 * DEC * remaining) + 0.6);
        if (t.v < vWant) t.v = Math.min(vWant, t.v + ACC * dt); else t.v = Math.max(vWant, t.v - DEC * 1.3 * dt);
        t.s += t.dir * t.v * dt;
        void front;
        if (remaining < 0.35 || (stopAt - t.s) * t.dir < 0) {
          t.s = stopAt; t.v = 0; t.state = "dwell"; t.dwell = 7 + Math.random() * 3;
          if (t.target === 0 && t.dir < 0) t.dir = 1; else if (t.target === st.length - 1 && t.dir > 0) t.dir = -1;
        }
      }
      // place the cars: car 0 leads in the direction of travel
      for (let c = 0; c < t.cars.length; c++) {
        const off = (t.len / 2 - this.CAR_L / 2) - c * (this.CAR_L + this.GAP); // distance from train centre toward the front
        const sc = t.s + t.dir * off;
        const p0 = this._pose(sc - this.CAR_L * 0.45), p1 = this._pose(sc + this.CAR_L * 0.45);
        const car = t.cars[c];
        const cx = (p0.x + p1.x) / 2, cz = (p0.z + p1.z) / 2, cy = (p0.y + p1.y) / 2 + RAIL_H + 0.25;
        let yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
        const pitch = -Math.atan2(p1.y - p0.y, Math.hypot(p1.x - p0.x, p1.z - p0.z));
        if (t.dir < 0) yaw += Math.PI;
        car.position.set(cx, cy, cz);
        car.rotation.set(t.dir < 0 ? -pitch : pitch, yaw, 0, "YXZ");
      }
    }
  }
}
