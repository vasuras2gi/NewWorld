// =====================================================================================
//  BAYVIEW LANDMARKS — mandir complexes, church, mosque, hospital, stadium, cricket maidan, school,
//  police + fire stations, petrol stations, cemetery, lighthouse.
//  Sites are found automatically after the roads exist (flat, clear of every road / metro footprint, right
//  district), registered as collision circles so generic buildings keep away, then built per chunk.
// =====================================================================================
import { getTerrainHeight, getDistrict, registerRoadCorridor, enableCorridors } from "./Terrain";
import { landSdf } from "./maps/BayMap";

const CS = 72;
// [type, anchorX, anchorZ, searchRadius]
const SITES = [
  ["mandir", -640, 560, 190],
  ["mandirSmall", 1090, 640, 130],
  ["mandirSmall", -880, -20, 140],
  ["mandirSmall", 520, 330, 120],
  ["church", -300, 520, 170],
  ["mosque", -560, 590, 150],
  ["hospital", 140, 260, 140],
  ["stadium", -220, 760, 230],
  ["cricket", -700, 700, 120],
  ["school", -80, 600, 170],
  ["police", 260, 230, 120],
  ["fire", -120, 120, 120],
  ["petrol", -300, 100, 90],
  ["petrol", 430, 100, 90],
  ["petrol", -650, 40, 90],
  ["petrol", 860, 10, 100],
  ["petrol", 60, 480, 100],
  ["cemetery", -250, 840, 220],
  ["lighthouse", 700, 700, 380, true],
];
const RADIUS = { mandir: 36, mandirSmall: 14, church: 22, mosque: 24, hospital: 32, stadium: 64, cricket: 42, school: 30, police: 20, fire: 19, petrol: 17, cemetery: 28, lighthouse: 12 };
const OK_DISTRICTS = new Set(["grove", "cyberpunk", "industrial", "slums", "downtown", "hills", "meerut"]);

// ------------------------------------------------------------------ site search (call once roads are built, before buildSampleGrid)
const PAD_LIFT = { petrol: 0.2, cemetery: 0.24, cricket: 0.4, lighthouse: 1.0 };
export function resolveLandmarks(rn) {
  rn.landmarks = [];
  const roadClear = (x, z, R) => {
    for (const q of rn.collisionSamples) {
      if (Math.hypot(q.x - x, q.z - z) < q.r + R + 2.5) return false;
    }
    return true;
  };
  for (const [type, ax, az, sr, shore] of SITES) {
    const R = RADIUS[type];
    let best = null;
    for (let rad = 0; rad <= sr * 3 && !best; rad += 14) {
      const n = rad === 0 ? 1 : Math.max(8, Math.round((rad * 6.28) / 18));
      for (let k = 0; k < n && !best; k++) {
        const a = (k / n) * Math.PI * 2 + rad * 0.37;
        const x = Math.round(ax + Math.cos(a) * rad), z = Math.round(az + Math.sin(a) * rad);
        // districts under the footprint corners
        let ok = true;
        for (const [ox, oz] of [[0, 0], [R, R], [-R, R], [R, -R], [-R, -R]]) {
          const wx = x + ox, wz = z + oz;
          if (!OK_DISTRICTS.has(getDistrict(Math.round(wx / CS), Math.round(wz / CS)))) { ok = false; break; }
          const sd = landSdf(wx, wz);
          if (shore ? sd < 40 : sd < 70) { ok = false; break; }
        }
        if (!ok) continue;
        if (shore) { const sd = landSdf(x, z); if (sd < 58 || sd > 130) continue; }
        // flat enough
        let lo = 1e9, hi = -1e9;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const h = getTerrainHeight(x + i * R * 0.8, z + j * R * 0.8); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        if (hi - lo > (type === "stadium" ? 3.5 : 2.6)) continue;
        if (!roadClear(x, z, R)) continue;
        // keep landmarks apart
        if (rn.landmarks.some((m) => Math.hypot(m.x - x, m.z - z) < m.R + R + 10)) continue;
        best = { type, x, z, R, y0: hi, depth: hi - lo + 2.5 };
      }
    }
    if (best) {
      rn.landmarks.push(best);
      // level the ground under the whole footprint to the plinth top, so the player walks ON it instead of sinking into the slab
      enableCorridors();
      registerRoadCorridor(best.x, best.z, best.y0 + (PAD_LIFT[type] ?? 0.3), R, 3);
      rn.collisionSamples.push({ x: best.x, z: best.z, r: R + 3, landmark: true });
    }
  }
}

// ------------------------------------------------------------------ per-chunk builder
export function landmarkChunk(ctx, rn) {
  const list = rn.landmarks;
  if (!list || !list.length) return;
  const { p, worldX, worldZ, arch, glow, colliders } = ctx;
  for (const lm of list) {
    if (Math.abs(lm.x - worldX) > lm.R + 40 || Math.abs(lm.z - worldZ) > lm.R + 40) continue;
    const H = 36;
    const inside = (x, z) => x > worldX - H && x <= worldX + H && z > worldZ - H && z <= worldZ + H;
    const Y0 = lm.y0;
    // local helpers: x,z relative to the landmark centre, y relative to the base level
    const B = (c, x, y, z, sx, sy, sz, ry = 0, bucket = arch) => {
      const wx = lm.x + x, wz = lm.z + z;
      if (!inside(wx, wz)) return;
      bucket.push({ keep: true, geo: p.box, color: c, pos: [wx - worldX, Y0 + y, wz - worldZ], scale: [sx, sy, sz], rot: ry ? [0, ry, 0] : undefined });
    };
    const G = (c, x, y, z, sx, sy, sz, ry = 0) => B(c, x, y, z, sx, sy, sz, ry, glow);
    const Cy = (c, x, y, z, d, h, bucket = arch, dz = d) => {
      const wx = lm.x + x, wz = lm.z + z;
      if (!inside(wx, wz)) return;
      bucket.push({ keep: true, geo: p.cyl, color: c, pos: [wx - worldX, Y0 + y, wz - worldZ], scale: [d, h, dz] });
    };
    const Pyr = (c, x, y, z, w, h, bucket = arch) => {
      const wx = lm.x + x, wz = lm.z + z;
      if (!inside(wx, wz)) return;
      bucket.push({ keep: true, geo: p.roofPyramid, color: c, pos: [wx - worldX, Y0 + y, wz - worldZ], scale: [w / 1.06, h, w / 1.06] });
    };
    const Dome = (c, x, y, z, r, h, bucket = arch) => {
      const wx = lm.x + x, wz = lm.z + z;
      if (!inside(wx, wz)) return;
      bucket.push({ keep: true, geo: p.dome, color: c, pos: [wx - worldX, Y0 + y, wz - worldZ], scale: [r, h, r] });
    };
    const S = (x0, z0, x1, z1, h) => {
      const cxm = lm.x + (x0 + x1) / 2, czm = lm.z + (z0 + z1) / 2;
      if (!inside(cxm, czm)) return;
      colliders.push({ keep: true, minX: lm.x + x0, maxX: lm.x + x1, minZ: lm.z + z0, maxZ: lm.z + z1, maxY: Y0 + h, top: Y0 + h });
    };
    // plinth that hides any slope under the landmark
    const plinth = (hx, hz, col, top = 0.3) => {
      B(0x8b8f98, 0, top - lm.depth / 2 - 0.1, 0, hx * 2, lm.depth, hz * 2);
      B(col, 0, top / 2, 0, hx * 2, top, hz * 2);
    };
    // low wall with a gap for a gate (front = +z)
    const wallRing = (hx, hz, h, col, cap, gap = 8) => {
      const t = 0.8;
      B(col, 0, h / 2, -hz, hx * 2, h, t); B(cap, 0, h + 0.15, -hz, hx * 2 + 0.2, 0.3, t + 0.2);
      for (const sx of [-1, 1]) { B(col, sx * hx, h / 2, 0, t, h, hz * 2); B(cap, sx * hx, h + 0.15, 0, t + 0.2, 0.3, hz * 2 + 0.2); }
      const seg = hx - gap / 2;
      for (const sx of [-1, 1]) { B(col, sx * (gap / 2 + seg / 2), h / 2, hz, seg, h, t); B(cap, sx * (gap / 2 + seg / 2), h + 0.15, hz, seg, 0.3, t + 0.2); }
      S(-hx, -hz - 0.4, hx, -hz + 0.4, h); S(-hx - 0.4, -hz, -hx + 0.4, hz, h); S(hx - 0.4, -hz, hx + 0.4, hz, h);
      S(-hx, hz - 0.4, -gap / 2, hz + 0.4, h); S(gap / 2, hz - 0.4, hx, hz + 0.4, h);
    };

    switch (lm.type) {
      // ----------------------------------------------------------------- big mandir complex
      case "mandir": {
        const SAND = 0xf3e7cc, SAFF = 0xf97316, GOLD = 0xfacc15, CREAM = 0xfdf2dc;
        plinth(31, 31, 0xe8dcc0, 1.0);
        wallRing(30, 30, 3.4, 0xf2e6c9, SAFF, 9);
        // gate pylons + lintel + sign
        for (const sx of [-1, 1]) { B(SAND, sx * 6, 4.5, 30, 2.6, 9, 2.6); Dome(SAFF, sx * 6, 9.0, 30, 1.9, 2.2); S(sx * 6 - 1.3, 28.7, sx * 6 + 1.3, 31.3, 9); }
        B(CREAM, 0, 8.6, 30, 15, 1.8, 2.4); G(SAFF, 0, 8.6, 31.3, 11, 0.9, 0.2); Dome(SAFF, 0, 9.5, 30, 3.2, 2.6);
        for (let i = -6; i <= 6; i += 2) G(0xfbbf24, i, 7.2, 31.3, 0.5, 1.2, 0.2); // hanging marigold strings
        // sanctum platform + steps
        B(SAND, 0, 1.9, -4, 32, 1.8, 38); B(0xe7d6b0, 0, 1.2, 17, 20, 0.5, 4); B(0xe7d6b0, 0, 1.5, 15.6, 18, 0.5, 3.4); B(0xe7d6b0, 0, 1.85, 14.2, 16, 0.5, 2.8);
        S(-16, -23, 16, 15, 2.8);
        // mandapa (assembly hall) with pillars
        B(CREAM, 0, 6.2, 5, 22, 6.8, 14); B(SAFF, 0, 9.8, 5, 23.4, 0.8, 15.4);
        for (let i = -8; i <= 8; i += 4) { Dome(SAFF, i, 10.2, 5, 2.6, 3.0); Cy(GOLD, i, 13.7, 5, 0.25, 1.2); B(GOLD, i, 10.5, 12.1, 0.7, 1.0, 0.3); }
        for (let i = -9; i <= 9; i += 3) B(0xe8c98a, i, 5.8, 12.2, 0.9, 6.2, 0.9);
        B(0x7c2d12, 0, 4.4, 12.1, 4.2, 4.4, 0.3); // doorway
        G(0xfbbf24, 0, 9.1, 12.6, 20, 0.35, 0.3); // marigold garland
        S(-11, -2, 11, 12, 10);
        // garbhagriha + shikhara
        B(CREAM, 0, 7.4, -13, 15, 9.4, 15); B(SAFF, 0, 12.3, -13, 16, 0.6, 16);
        let w = 13.5, y = 12.6;
        for (let t = 0; t < 9; t++) { B(t % 2 ? SAFF : SAND, 0, y + 1.1, -13, w, 2.2, w); y += 2.2; w *= 0.84; }
        Cy(GOLD, 0, y + 0.5, -13, 4.6, 1.0, glow); Dome(GOLD, 0, y + 1.0, -13, 2.2, 1.8);
        Cy(GOLD, 0, y + 4.0, -13, 0.35, 4.0); Pyr(GOLD, 0, y + 6.4, -13, 1.2, 1.6, glow);
        G(SAFF, 1.6, y + 5.2, -13, 3.0, 1.8, 0.12); // dhwaja flag
        // corner shrines
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const x = sx * 22.5, z = sz * 18 - 2;
          B(CREAM, x, 4.1, z, 5.2, 5.6, 5.2); B(SAFF, x, 7.1, z, 5.6, 0.5, 5.6); { let ww = 4.2, yy = 7.35; for (let t = 0; t < 4; t++) { B(t % 2 ? SAFF : SAND, x, yy + 0.8, z, ww, 1.6, ww); yy += 1.6; ww *= 0.78; } Dome(GOLD, x, yy, z, 0.9, 1.0); Cy(GOLD, x, yy + 1.4, z, 0.2, 1.6); } S(x - 2.6, z - 2.6, x + 2.6, z + 2.6, 8);
          G(0xffa31a, x, 3.4, z + 2.7, 0.9, 0.9, 0.12);
        }
        // dhwajastambh flagpole + deepstambh lamp towers
        Cy(GOLD, 0, 10.5, 25, 0.8, 20); G(SAFF, 2.1, 19.2, 25, 4.0, 2.4, 0.14); S(-0.5, 24.5, 0.5, 25.5, 20);
        for (const sx of [-1, 1]) {
          const x = sx * 10.5; Cy(0xcbb98d, x, 3.4, 22, 1.2, 6); B(0x7c6a3d, x, 6.8, 22, 1.9, 0.5, 1.9);
          for (let r = 0; r < 4; r++) G(0xffb347, x + (r % 2 ? 0.75 : -0.75), 7.3, 22 + (r < 2 ? -0.75 : 0.75), 0.4, 0.4, 0.4);
          S(x - 0.6, 21.4, x + 0.6, 22.6, 7);
        }
        // diya row on the steps + temple bell
        for (let i = -8; i <= 8; i += 1.6) G(0xffa31a, i, 2.25, 14.6, 0.35, 0.35, 0.35);
        Cy(GOLD, 0, 7.3, 11.4, 1.4, 1.6); B(0x92400e, 0, 8.4, 11.4, 4, 0.3, 0.3);
        break;
      }
      // ----------------------------------------------------------------- small neighbourhood mandir
      case "mandirSmall": {
        const CREAM = 0xfdf2dc, SAFF = 0xf97316, GOLD = 0xfacc15;
        plinth(13, 13, 0xe8dcc0, 0.6);
        wallRing(12.4, 12.4, 2.2, 0xf2e6c9, SAFF, 5);
        B(CREAM, 0, 2.6, -2, 9, 4.0, 9); B(CREAM, 0, 2.4, 5, 8, 3.6, 5); B(SAFF, 0, 4.6, 5, 8.6, 0.4, 5.6); S(-4.6, -6.5, 4.6, 7.6, 5);
        let w = 7.2, y = 4.6;
        for (let t = 0; t < 5; t++) { B(t % 2 ? SAFF : 0xf3e7cc, 0, y + 1.0, -2, w, 2.0, w); y += 2.0; w *= 0.78; }
        Dome(GOLD, 0, y + 0.2, -2, 1.3, 1.4); Cy(GOLD, 0, y + 2.2, -2, 0.25, 2.4); G(SAFF, 1.0, y + 3.0, -2, 2.0, 1.2, 0.1);
        for (let i = -3; i <= 3; i += 1.5) G(0xffa31a, i, 1.0, 8.2, 0.3, 0.3, 0.3);
        Cy(0x7c6a3d, 7, 2.5, 8, 0.7, 5); G(0xffb347, 7, 5.2, 8, 0.7, 0.4, 0.7);
        break;
      }
      // ----------------------------------------------------------------- church
      case "church": {
        const ST = 0xd6d3d1, DK = 0x57534e;
        plinth(20, 20, 0xb8b4ae, 0.5);
        B(ST, 0, 6, 2, 13, 11, 28); S(-6.6, -12.2, 6.6, 16.2, 11);
        // pitched roof from two tilted slabs
        for (const s of [-1, 1]) {
          const wx = lm.x + s * 3.7, wz = lm.z + 2;
          if (inside(wx, wz)) arch.push({ keep: true, geo: p.box, color: DK, pos: [wx - worldX, Y0 + 13.2, wz - worldZ], scale: [8.2, 0.7, 29.6], rot: [0, 0, -s * 0.62] });
        }
        B(ST, 0, 11.6, 2, 13, 3, 28.4);
        B(ST, 0, 11, 17.5, 8, 22, 8); Pyr(DK, 0, 28.5, 17.5, 9.4, 12); S(-4, 13.5, 4, 21.5, 22);
        G(0xfde68a, 0, 14, 21.6, 2.4, 4.6, 0.2); B(0x0f172a, 0, 3.2, 21.6, 3.4, 5.4, 0.3);
        G(0xfacc15, 0, 36.5, 17.5, 0.5, 3.0, 0.5); G(0xfacc15, 0, 36.8, 17.5, 1.8, 0.5, 0.5);
        for (let i = 0; i < 4; i++) for (const s of [-1, 1]) G(0x93c5fd, s * 6.65, 6.5, -6 + i * 6.5, 0.15, 4.4, 1.5);
        B(0x78716c, 0, 1.0, 26, 8, 1.0, 3); // steps
        break;
      }
      // ----------------------------------------------------------------- mosque
      case "mosque": {
        const CRM = 0xf5f5f4, TL = 0x0d9488, GOLD = 0xfacc15;
        plinth(22, 22, 0xe5e5e0, 0.6);
        wallRing(21, 21, 2.6, 0xf1efe7, 0xd6d3d1, 7);
        B(CRM, 0, 5.2, -2, 20, 9, 20); S(-10, -12, 10, 8, 9.5);
        B(0xe7e5e4, 0, 3.0, 12, 16, 5.4, 7); for (const x of [-6, -2, 2, 6]) B(0x0f172a, x, 3, 15.6, 2.2, 4.4, 0.3);
        Dome(TL, 0, 9.6, -2, 9, 8.5); Cy(GOLD, 0, 18.8, -2, 0.3, 3); G(GOLD, 0, 20.6, -2, 1.2, 1.2, 0.2);
        for (const sx of [-1, 1]) Dome(TL, sx * 7, 9.6, 12, 3.2, 3);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const x = sx * 13, z = sz * 9 - 2;
          Cy(CRM, x, 10, z, 2.4, 20); Cy(0xd6d3d1, x, 15.5, z, 3.6, 0.5); Cy(CRM, x, 18.4, z, 2.0, 4.6); Dome(TL, x, 20.7, z, 1.3, 2.6); G(GOLD, x, 24.2, z, 0.3, 1.6, 0.3);
          G(0xfde68a, x, 17, z + 1.25, 0.5, 1.2, 0.1); S(x - 1.2, z - 1.2, x + 1.2, z + 1.2, 21);
        }
        G(0xbef264, 0, 8.2, 8.2, 12, 0.3, 0.2);
        break;
      }
      // ----------------------------------------------------------------- hospital
      case "hospital": {
        plinth(30, 26, 0xd1d5db, 0.4);
        B(0xf8fafc, 0, 8.4, -6, 50, 16.4, 20); S(-25, -16, 25, 4, 17);
        B(0xf1f5f9, -20, 5.4, 12, 12, 10.4, 14); S(-26, 5, -14, 19, 11);
        for (let f = 0; f < 4; f++) B(0x38bdf8, 0, 3.5 + f * 3.8, 4.1, 48, 1.6, 0.2);
        B(0x0f172a, 0, 1.6, 4.1, 8, 3.2, 0.3);
        B(0xcbd5e1, 6, 5.0, 12, 22, 0.5, 12); for (const x of [-3, 15]) B(0x94a3b8, x, 2.5, 8, 0.6, 5, 0.6); // ambulance bay canopy
        G(0xef4444, 0, 12.5, 4.3, 5.4, 1.5, 0.25); G(0xef4444, 0, 12.5, 4.3, 1.5, 5.4, 0.25);
        G(0xffffff, 18, 17.0, -6, 0.1, 0.1, 0.1);
        Cy(0x374151, 14, 16.8, -6, 11, 0.5); G(0xffffff, 14, 17.1, -6, 5, 0.1, 0.8); G(0xffffff, 12, 17.1, -6, 0.8, 0.1, 4.2); G(0xffffff, 16, 17.1, -6, 0.8, 0.1, 4.2);
        G(0xef4444, -20, 11.3, 19.2, 3.4, 1.2, 0.2); G(0xef4444, -20, 11.3, 19.2, 1.2, 3.4, 0.2);
        break;
      }
      // ----------------------------------------------------------------- stadium (open ends)
      case "stadium": {
        plinth(62, 50, 0x6b7280, 0.3);
        B(0x3f8f3f, 0, 0.15, 0, 78, 0.3, 46);
        for (let i = -4; i <= 4; i++) B(i % 2 ? 0x3a853a : 0x45983f, i * 8.6, 0.31, 0, 8.6, 0.04, 46);
        for (const [x, z, sx, sz] of [[0, -23, 78, 0.3], [0, 23, 78, 0.3], [-39, 0, 0.3, 46], [39, 0, 0.3, 46], [0, 0, 0.3, 46]]) B(0xf8fafc, x, 0.33, z, sx, 0.04, sz);
        Cy(0xf8fafc, 0, 0.33, 0, 9, 0.04);
        for (const sz of [-1, 1]) {
          for (let t = 0; t < 7; t++) { B(t % 2 ? 0x94a3b8 : 0xb6c0cf, 0, 2 + t * 1.8, sz * (30 + t * 2.1), 100, 3.8 + t * 1.8, 2.1); }
          B(0x1e293b, 0, 14.5, sz * 45, 108, 0.7, 14); B(0xdc2626, 0, 15.1, sz * 51.4, 108, 0.4, 0.3);
          S(-50, sz * 30 - 1, 50, sz * 46, 14);
          G(0xfde68a, 0, 14.0, sz * 38.2, 100, 0.2, 0.2);
        }
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const x = sx * 58, z = sz * 36;
          Cy(0x475569, x, 17, z, 1.4, 34); for (let i = -1; i <= 1; i++) for (let j = 0; j < 2; j++) G(0xfffbe6, x + i * 1.6, 34 + j * 1.4, z, 1.3, 1.1, 0.4);
          S(x - 0.8, z - 0.8, x + 0.8, z + 0.8, 34);
        }
        B(0x0f172a, 0, 17, -52, 24, 6, 1.2); G(0x22d3ee, 0, 17, -51.3, 20, 3.6, 0.2); // scoreboard
        break;
      }
      // ----------------------------------------------------------------- cricket maidan
      case "cricket": {
        Cy(0xf1f5f9, 0, 0.1, 0, 84, 0.2, arch, 74); Cy(0x4d9a3a, 0, 0.25, 0, 82, 0.2, arch, 72);
        Cy(0x58a844, 0, 0.36, 0, 46, 0.1, arch, 42);
        B(0xd6b97a, 0, 0.45, 0, 3.2, 0.1, 22);
        for (const sz of [-1, 1]) for (const dx of [-0.5, 0, 0.5]) B(0xfef3c7, dx, 1.0, sz * 10.2, 0.1, 1.4, 0.1);
        for (let a = 0; a < 16; a++) { const an = (a / 16) * 6.283; Cy(0xf59e0b, Math.cos(an) * 40, 0.8, Math.sin(an) * 35, 0.5, 1.4); }
        // pavilion on the east side
        B(0xfbbf24, 46, 2.6, 0, 8, 5.2, 24); B(0x9a3412, 46, 5.4, 0, 9.4, 0.6, 25); B(0xf8fafc, 46, 2.0, 0, 3, 3.6, 25); S(41, -12, 51, 12, 6);
        G(0xf8fafc, 41.4, 4.2, 0, 0.2, 1.4, 12);
        Cy(0x475569, 41, 6.5, -13, 0.4, 8); G(0xf97316, 41, 10.6, -12.3, 0.1, 1.2, 2.4);
        break;
      }
      // ----------------------------------------------------------------- school
      case "school": {
        plinth(28, 26, 0xc8c3b8, 0.3);
        wallRing(27.5, 25.5, 2.4, 0xfde68a, 0xf59e0b, 8);
        B(0xfef3c7, 0, 5, -14, 46, 9.6, 12); S(-23, -20, 23, -8, 10);
        B(0xfef3c7, -17, 5, 0, 12, 9.6, 20); S(-23, -8, -11, 10, 10);
        for (let f = 0; f < 2; f++) { B(0x1e293b, 0, 2.6 + f * 4.4, -7.9, 44, 1.5, 0.2); B(0x1e293b, -10.9, 2.6 + f * 4.4, 0, 0.2, 1.5, 18); }
        B(0xea580c, 0, 10.2, -14, 47, 0.6, 13); G(0xf97316, 0, 8.2, -7.8, 10, 1.5, 0.2);
        // flagpole with tricolour
        Cy(0xe2e8f0, 4, 5.5, 8, 0.4, 11); G(0xf97316, 5.4, 10.2, 8, 2.6, 0.5, 0.1); G(0xffffff, 5.4, 9.7, 8, 2.6, 0.5, 0.1); G(0x16a34a, 5.4, 9.2, 8, 2.6, 0.5, 0.1);
        // playground: football goals + court lines
        B(0x8d9aa8, 14, 0.4, 14, 22, 0.2, 18); B(0xf8fafc, 14, 0.52, 14, 20, 0.05, 0.2);
        for (const sx of [-1, 1]) { B(0xf8fafc, 14 + sx * 10, 1.4, 14, 0.2, 2.6, 4); B(0xf8fafc, 14 + sx * 10, 2.7, 14, 0.2, 0.2, 4); }
        break;
      }
      // ----------------------------------------------------------------- police HQ
      case "police": {
        plinth(19, 15, 0xa8b0bc, 0.3);
        B(0x1e3a8a, 0, 5.4, -3, 30, 10.6, 16); B(0xe2e8f0, 0, 5.4, 5.1, 30, 10.6, 0.3); S(-15, -11, 15, 5, 11);
        for (let f = 0; f < 3; f++) B(0x7dd3fc, 0, 2.4 + f * 3.0, 5.3, 28, 1.4, 0.2);
        G(0x3b82f6, 0, 11.8, 5.4, 14, 2.0, 0.4); G(0xffffff, 0, 11.8, 5.6, 9, 0.7, 0.2);
        B(0x1f2937, -22 + 6, 0.3, 11, 12, 0.2, 8);
        Cy(0x94a3b8, 10, 7.5, 9, 0.5, 15); G(0xef4444, 10, 15.3, 9, 0.7, 0.4, 0.7); G(0x3b82f6, 10.7, 15.3, 9, 0.7, 0.4, 0.7);
        break;
      }
      // ----------------------------------------------------------------- fire station
      case "fire": {
        plinth(17, 14, 0xa8b0bc, 0.3);
        B(0xdc2626, 0, 4.4, -2, 26, 8.4, 14); B(0xf1f5f9, 0, 8.8, -2, 27, 0.5, 15); S(-13, -9, 13, 5, 9);
        for (const x of [-8.5, 0, 8.5]) { B(0x0f172a, x, 3, 5.15, 6.4, 5.8, 0.25); G(0xfde68a, x, 6.4, 5.3, 5.8, 0.3, 0.1); }
        B(0xb91c1c, -17 + 3, 9.5, -8, 5, 18.5, 5); B(0x7f1d1d, -14, 19.2, -8, 6, 0.8, 6); S(-16.5, -10.5, -11.5, -5.5, 19);
        G(0xef4444, 0, 10.4, 5.4, 12, 1.5, 0.3); G(0xffffff, 0, 10.4, 5.6, 7.5, 0.6, 0.1);
        break;
      }
      // ----------------------------------------------------------------- petrol station
      case "petrol": {
        B(0x6b7280, 0, 0.1, 0, 32, 0.2, 30);
        B(0xf8fafc, 0, 5.6, 2, 22, 0.8, 12); B(0xdc2626, 0, 5.6, 8.1, 22.2, 0.9, 0.3); B(0xdc2626, 0, 5.6, -4.1, 22.2, 0.9, 0.3);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B(0xe2e8f0, sx * 9, 2.8, 2 + sz * 4, 0.7, 5.6, 0.7); S(sx * 9 - 0.4, 2 + sz * 4 - 0.4, sx * 9 + 0.4, 2 + sz * 4 + 0.4, 5.6); }
        for (const x of [-6, -2, 2, 6]) for (const z of [-0.8, 4.8]) { B(0xdc2626, x, 0.9, z, 0.9, 1.5, 0.6); G(0x22c55e, x, 1.5, z + 0.32, 0.5, 0.35, 0.05); S(x - 0.5, z - 0.4, x + 0.5, z + 0.4, 1.7); }
        B(0xe5e7eb, 0, 2.2, -12, 14, 4.4, 7); B(0x1f2937, 0, 4.6, -12, 14.6, 0.4, 7.6); G(0x7dd3fc, 0, 2.2, -8.4, 11, 2.0, 0.2); S(-7, -15.5, 7, -8.5, 4.6);
        Cy(0x475569, -13, 5, 12, 0.5, 10); B(0x111827, -13, 10, 12, 4.4, 3.0, 0.5); G(0xfde047, -13, 10.5, 12.3, 3.8, 0.7, 0.1); G(0x22c55e, -13, 9.5, 12.3, 3.8, 0.7, 0.1); S(-13.4, 11.6, -12.6, 12.4, 10);
        break;
      }
      // ----------------------------------------------------------------- cemetery
      case "cemetery": {
        B(0x3f6212, 0, 0.12, 0, 54, 0.24, 54);
        wallRing(27, 27, 1.8, 0x78716c, 0x57534e, 6);
        for (let i = -4; i <= 4; i++) for (let j = -3; j <= 3; j++) {
          if (Math.abs(i) < 1 && j > 1) continue;
          const x = i * 5.4, z = j * 6.2 - 4, big = (i * 7 + j * 3) % 4 === 0;
          B(big ? 0xa8a29e : 0x78716c, x, 0.7, z, 0.9, 1.3, 0.25); if (big) { B(0xa8a29e, x, 1.7, z, 0.25, 0.9, 0.2); B(0xa8a29e, x, 1.9, z, 0.7, 0.2, 0.2); }
        }
        for (const [x, z] of [[-22, -22], [22, -22], [-22, 18], [22, 18]]) { Cy(0x3b2a1a, x, 1, z, 0.5, 2); Pyr(0x14532d, x, 5.4, z, 3.2, 8); }
        B(0xd6d3d1, 0, 3, -22, 9, 5.6, 7); Pyr(0x57534e, 0, 7.4, -22, 10, 3.2); S(-4.5, -25.5, 4.5, -18.5, 6); G(0xfde68a, 0, 3.2, -18.4, 1.2, 2.2, 0.1);
        break;
      }
      // ----------------------------------------------------------------- lighthouse
      case "lighthouse": {
        B(0x6b7280, 0, -lm.depth / 2, 0, 20, lm.depth, 20); B(0xd6d3d1, 0, 0.5, 0, 20, 1.0, 20);
        const bands = [0xf8fafc, 0xdc2626, 0xf8fafc, 0xdc2626, 0xf8fafc, 0xdc2626];
        bands.forEach((c, i) => Cy(c, 0, 1 + i * 5.2 + 2.6, 0, 9 - i * 0.9, 5.2));
        Cy(0x334155, 0, 32.6, 0, 9.5, 0.7); B(0x1f2937, 0, 33.2, 0, 8.8, 0.4, 8.8);
        Cy(0xfde68a, 0, 35, 0, 4.2, 3.4, glow); Dome(0xdc2626, 0, 36.7, 0, 3.0, 2.4); Cy(0x94a3b8, 0, 40, 0, 0.3, 3);
        G(0xffffff, 0, 35, 0, 7, 0.3, 0.3); S(-4.4, -4.4, 4.4, 4.4, 33);
        break;
      }
      default: break;
    }
  }
}
