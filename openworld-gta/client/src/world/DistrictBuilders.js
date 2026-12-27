import { MEERUT_BOX } from './Terrain';
// =====================================================================================
//  Per-district architecture generators. Each builder fills the chunk's shared part lists:
//    arch   -> always-visible coloured boxes (merged, 1 draw call)
//    detail -> small props, only shown when the player is close (merged)
//    glow   -> emissive / neon parts (merged, unlit)
//    solid(...) -> registers a collider (with a top height so flying players can clear it)
// =====================================================================================

export function makeRng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];

export function helpers(ctx) {
  const { p, arch, detail, glow, colliders, worldX, worldZ } = ctx;
  return {
    B: (color, x, y, z, sx, sy, sz, rot) => arch.push({ geo: p.box, color, pos: [x, y, z], scale: [sx, sy, sz], rot }),
    D: (color, x, y, z, sx, sy, sz, rot) => detail.push({ geo: p.box, color, pos: [x, y, z], scale: [sx, sy, sz], rot }),
    G: (color, x, y, z, sx, sy, sz, rot) => glow.push({ geo: p.box, color, pos: [x, y, z], scale: [sx, sy, sz], rot }),
    C: (geo, color, x, y, z, sx, sy, sz, rot, bucket = arch) => bucket.push({ geo, color, pos: [x, y, z], scale: [sx, sy, sz], rot }),
    solid: (x, z, hx, hz, topY, minY) =>
      colliders.push({ minX: worldX + x - hx, maxX: worldX + x + hx, minZ: worldZ + z - hz, maxZ: worldZ + z + hz, maxY: topY, top: topY, minY: minY }),
  };
}

// clothes line: a thin wire (optionally between two poles) with shirts, saris and towels pegged along it
const LAUNDRY = [0xe11d74, 0xfacc15, 0x38bdf8, 0xffffff, 0xf97316, 0x84cc16, 0xf8fafc, 0x7c3aed, 0xdc2626, 0x14b8a6];
function laundryLine(ctx, rnd, ax, x, y, z, len, n, gy = null) {
  const { D } = helpers(ctx);
  const X = ax === 'x';
  D(0x1c1917, x, y, z, X ? len : 0.03, 0.03, X ? 0.03 : len);
  if (gy !== null) for (const sg of [-1, 1]) D(0x78350f, X ? x + sg * len / 2 : x, (gy + y) / 2, X ? z : z + sg * len / 2, 0.08, y - gy + 0.1, 0.08);
  for (let i = 0; i < n; i++) {
    const t = -len / 2 + (len * (i + 0.5)) / n + (rnd() - 0.5) * 0.15;
    const cw = 0.38 + rnd() * 0.32, ch = rnd() < 0.2 ? 1.2 + rnd() * 0.3 : 0.5 + rnd() * 0.45; // some are long saris
    D(pick(rnd, LAUNDRY), X ? x + t : x, y - ch / 2 - 0.03, X ? z : z + t, X ? cw : 0.03, ch, X ? 0.03 : cw, [0, 0, (rnd() - 0.5) * 0.12]);
  }
}

// ------------------------------------------------------------------------------------
//  FAVELA / SLUMS  - patchwork stacked shacks, tin roofs, water tanks, laundry, power lines
// ------------------------------------------------------------------------------------
const shadeC = (c, f) => {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * f)), g = Math.min(255, Math.round(((c >> 8) & 255) * f)), b = Math.min(255, Math.round((c & 255) * f));
  return (r << 16) | (g << 8) | b;
};

export function slumBlock(ctx, lx, lz, seed) {
  const rnd = makeRng(seed);
  const { p, worldX, worldZ, clear, height } = ctx;
  const { B, D, G, C, solid } = helpers(ctx);
  // weathered paint / plaster instead of neon: the saturated colours live on doors, shutters and laundry only
  const pal = [0xc9b79c, 0xb08968, 0x8fa3a0, 0xc97b63, 0xa7a58f, 0xd4b483, 0x8d9db6, 0xb5655a, 0x9aa88a, 0xcfc3ad, 0xbfa58a, 0x9b8f86];
  const accent = [0x0e7490, 0xb91c1c, 0xca8a04, 0x15803d, 0x1d4ed8, 0xea580c, 0x7c3aed];
  const cloth = [0xe11d74, 0xfacc15, 0x38bdf8, 0xffffff, 0xf97316, 0x84cc16];
  const roofs = [0x9a3412, 0x6b7280, 0x3b5a7a, 0x78716c, 0x4d7c6f, 0x7f2d2d, 0x8a6b3c];
  const placed = [];
  const n = 3 + Math.floor(rnd() * 3);

  for (let i = 0; i < n; i++) {
    const w = 3.6 + rnd() * 3.4;
    const d = 3.4 + rnd() * 3.4;
    const x = lx + (rnd() - 0.5) * 12;
    const z = lz + (rnd() - 0.5) * 12;
    if (placed.some((q) => Math.abs(q.x - x) < (q.w + w) * 0.5 + 0.6 && Math.abs(q.z - z) < (q.d + d) * 0.5 + 0.6)) continue;
    const wx = worldX + x;
    const wz = worldZ + z;
    if (!clear(wx, wz, w, d, 0.8)) continue;
    placed.push({ x, z, w, d });

    const y = height(wx, wz);
    const h = 2.6 + rnd() * 3.6;
    const wall = pick(rnd, pal);
    const trim = shadeC(wall, 0.72);
    const ac = pick(rnd, accent);
    const fz = z - d / 2; // front face (-z)
    B(0x57534e, x, y - 1.2, z, w + 0.1, 3.4, d + 0.1); // foundation hides the slope gap
    B(wall, x, y + h / 2, z, w, h, d);
    B(shadeC(wall, 0.62), x, y + 0.28, z, w + 0.06, 0.56, d + 0.06); // damp, darker plinth
    // exposed brick where the plaster fell off (front + side)
    if (rnd() > 0.35) B(0xa4553f, x + (rnd() - 0.5) * w * 0.4, y + h * (0.35 + rnd() * 0.25), fz - 0.015, 0.9 + rnd() * 1.1, 0.7 + rnd() * 0.9, 0.04);
    if (rnd() > 0.5) B(0xa4553f, x + w / 2 + 0.015, y + h * 0.4, z + (rnd() - 0.5) * d * 0.4, 0.04, 0.8 + rnd(), 1.0 + rnd());
    // corner pilasters + roofline band
    for (const sx of [-1, 1]) B(trim, x + sx * (w / 2 - 0.1), y + h / 2, fz - 0.03, 0.22, h, 0.12);
    B(trim, x, y + h - 0.12, fz - 0.04, w + 0.12, 0.24, 0.12);
    let top = y + h;
    let tw = w;
    let td = d;
    let upper = false;

    if (rnd() > 0.45) {
      const h2 = 2.2 + rnd() * 2.0;
      tw = w * (0.7 + rnd() * 0.25);
      td = d * (0.7 + rnd() * 0.25);
      const uw = pick(rnd, pal);
      const ux = x + (rnd() - 0.5) * (w - tw), uz = z + (rnd() - 0.5) * (d - td);
      B(uw, ux, top + h2 / 2, uz, tw, h2, td);
      B(shadeC(uw, 0.72), ux, top + h2 - 0.1, uz - td / 2 - 0.03, tw + 0.1, 0.2, 0.1);
      // upper-storey window + a slab balcony with a pipe railing
      const bz = uz - td / 2;
      G(rnd() > 0.5 ? 0xfde68a : 0x7dd3fc, ux - tw * 0.22, top + h2 * 0.58, bz - 0.05, 0.75, 0.75, 0.05);
      B(trim, ux - tw * 0.22, top + h2 * 0.58, bz - 0.03, 0.95, 0.95, 0.04);
      B(0x78716c, ux + tw * 0.2, top + 0.06, bz - 0.5, Math.min(tw * 0.45, 2.2), 0.14, 1.0);
      D(0x44403c, ux + tw * 0.2, top + 0.6, bz - 0.98, Math.min(tw * 0.45, 2.2), 0.05, 0.05);
      for (let k = -1; k <= 1; k += 1) D(0x44403c, ux + tw * 0.2 + k * Math.min(tw * 0.2, 1.0), top + 0.35, bz - 0.98, 0.05, 0.6, 0.05);
      top += h2;
      upper = true;
      D(pick(rnd, cloth), ux + tw * 0.2, top - h2 + 0.55, bz - 0.99, 0.9, 0.55, 0.03); // laundry over the railing
    }

    // roof: corrugated tin sheets with ribs, overhang and a rusty patch
    const rc = pick(rnd, roofs);
    const rrot = [0.06, 0, (rnd() - 0.5) * 0.18];
    B(rc, x, top + 0.16, z, tw + 0.8, 0.2, td + 0.8, rrot);
    for (let k = -Math.floor(tw / 0.6) / 2; k <= Math.floor(tw / 0.6) / 2; k += 1) D(shadeC(rc, 0.85), x + k * 0.6, top + 0.3, z, 0.07, 0.07, td + 0.8, rrot);
    if (rnd() > 0.5) B(0x8a4b2a, x + (rnd() - 0.5) * tw * 0.5, top + 0.275, z + (rnd() - 0.5) * td * 0.4, 1.1, 0.03, 1.0, rrot); // rust patch
    // stones / tyres holding the sheets down
    for (let k = 0; k < 3; k++) C(p.cyl, 0x1c1917, x + (rnd() - 0.5) * tw * 0.8, top + 0.4, z + (rnd() - 0.5) * td * 0.8, 0.55, 0.22, 0.55, null, ctx.detail);

    // door: frame, leaf, step and a small awning
    const dx = x + (rnd() - 0.5) * w * 0.3;
    B(trim, dx, y + 1.05, fz - 0.03, 1.15, 2.1, 0.08);
    D(ac, dx, y + 1.0, fz - 0.07, 0.9, 2.0, 0.06);
    D(0xfde68a, dx + 0.3, y + 1.0, fz - 0.11, 0.06, 0.06, 0.04); // handle
    B(0x78716c, dx, y + 0.08, fz - 0.38, 1.5, 0.16, 0.7);
    if (rnd() > 0.5) B(pick(rnd, roofs), dx, y + 2.35, fz - 0.45, 1.7, 0.08, 1.0, [0.22, 0, 0]);

    // windows: frame + sill + glass + (often) shutters and a grille
    const wxs = w > 4.8 ? [-0.3, 0.3] : [dx > x ? -0.3 : 0.3];
    for (const wf of wxs) {
      const wxp = x + w * wf;
      if (Math.abs(wxp - dx) < 1.2) continue;
      const wy = y + h * 0.62;
      B(trim, wxp, wy, fz - 0.03, 1.05, 0.95, 0.08);
      G(rnd() > 0.5 ? 0xfde68a : 0x7dd3fc, wxp, wy, fz - 0.07, 0.78, 0.68, 0.04);
      B(0xd6d3d1, wxp, wy - 0.52, fz - 0.14, 1.2, 0.08, 0.28);
      D(0x1c1917, wxp, wy, fz - 0.1, 0.04, 0.7, 0.03);
      D(0x1c1917, wxp, wy, fz - 0.1, 0.8, 0.04, 0.03);
      if (rnd() > 0.45) for (const s of [-1, 1]) D(ac, wxp + s * 0.62, wy, fz - 0.1, 0.42, 0.86, 0.05, [0, s * 0.5, 0]);
    }
    // weathering: rain streaks under the roofline / sills, damp mould at the base, peeling posters and graffiti tags
    for (let k = 0; k < 3 + Math.floor(rnd() * 4); k++) {
      const sx = x + (rnd() - 0.5) * (w - 0.5);
      const sh = 0.8 + rnd() * h * 0.5;
      D(shadeC(wall, 0.55 + rnd() * 0.15), sx, y + h - sh / 2 - 0.2, fz - 0.02, 0.1 + rnd() * 0.18, sh, 0.02);
    }
    for (let k = 0; k < 4; k++) D(rnd() > 0.5 ? 0x3f5a3a : 0x2b2a27, x + (rnd() - 0.5) * (w - 0.3), y + 0.7 + rnd() * 0.3, fz - 0.02, 0.4 + rnd() * 0.8, 0.3 + rnd() * 0.5, 0.02);
    if (rnd() > 0.45) { // torn posters
      const px = x + (rnd() - 0.5) * w * 0.7;
      for (let k = 0; k < 2; k++) D(pick(rnd, [0xf5f0e1, 0xfacc15, 0xe11d74, 0x93c5fd]), px + k * 0.34, y + 1.5 + rnd() * 0.4, fz - 0.03, 0.3, 0.42 + rnd() * 0.2, 0.02, [0, 0, (rnd() - 0.5) * 0.2]);
    }
    if (rnd() > 0.5) { // spray tag
      const gx = x + (rnd() - 0.5) * w * 0.5, gy = y + 1.2 + rnd() * h * 0.3, gc = pick(rnd, [0x111827, 0xdc2626, 0x2563eb, 0xfacc15]);
      D(gc, gx, gy, fz - 0.025, 1.0, 0.1, 0.02, [0, 0, 0.15]);
      D(gc, gx + 0.1, gy + 0.2, fz - 0.025, 0.7, 0.09, 0.02, [0, 0, -0.2]);
      D(gc, gx - 0.3, gy - 0.18, fz - 0.025, 0.12, 0.45, 0.02);
    }
    // sagging cables from the wall to the pole side, a bare bulb over the door
    if (rnd() > 0.5) { D(0x0b0f14, x + w * 0.2, y + h * 0.7, fz - 0.4, 0.03, 0.03, 1.6, [0.15, 0, 0]); G(0xfff1b8, dx, y + 2.35, fz - 0.15, 0.12, 0.12, 0.12); }
    // side wall: drainpipe, split AC unit, meter box, cables
    if (rnd() > 0.4) D(0x57534e, x + w / 2 + 0.07, y + h / 2, z + d * 0.3, 0.1, h, 0.1);
    if (rnd() > 0.45) {
      D(0xe5e7eb, x - w / 2 - 0.2, y + h * 0.55, z + (rnd() - 0.5) * d * 0.5, 0.4, 0.34, 0.8);
      C(p.cyl, 0x4b5563, x - w / 2 - 0.42, y + h * 0.55, z, 0.3, 0.04, 0.3, [0, 0, Math.PI / 2], ctx.detail);
    }
    if (rnd() > 0.5) D(0x6b7280, x + w * 0.35, y + 1.5, fz - 0.1, 0.3, 0.42, 0.14);
    if (rnd() > 0.5) D(0x111827, x, y + h * 0.82, fz - 0.2, w * 1.1, 0.035, 0.035, [0, 0, (rnd() - 0.5) * 0.12]);
    // front clutter
    const cl = rnd();
    if (cl < 0.25) { B(0x1d4ed8, x + w * 0.38, y + 0.55, fz - 0.7, 0.7, 1.1, 0.7); D(0x93c5fd, x + w * 0.38, y + 1.15, fz - 0.7, 0.6, 0.06, 0.6); } // water drum
    else if (cl < 0.5) { D(0x78350f, x - w * 0.38, y + 0.3, fz - 0.6, 0.9, 0.6, 0.5); D(0x15803d, x - w * 0.38, y + 0.8, fz - 0.6, 0.5, 0.45, 0.5); } // crate with plant
    else if (cl < 0.7) { D(0xdc2626, x + w * 0.35, y + 0.28, fz - 0.55, 0.5, 0.56, 0.5); D(0xdc2626, x + w * 0.35 + 0.55, y + 0.28, fz - 0.55, 0.5, 0.56, 0.5); } // plastic stools

    // laundry across the front of the house, and somebody doing it / bathing in daylight
    if (rnd() > 0.3) laundryLine(ctx, rnd, 'x', x, y + 2.7, fz - 1.0, Math.max(2.6, w * 0.9), 3 + Math.floor(rnd() * 4), y);
    if (rnd() > 0.55) laundryLine(ctx, rnd, 'z', x + w / 2 + 0.7, y + h * 0.65, z, d * 0.8, 3 + Math.floor(rnd() * 3)); // side wall line
    {
      const side = dx > x ? -1 : 1, spx = x + side * w * 0.28, spz = fz - 1.55, roll = rnd();
      if (roll < 0.3) {
        if (ctx.activity && ctx.activity('wash_clothes', spx, spz, Math.PI, 'wash_clothes', { dayOnly: true })) {
          D(pick(rnd, [0x2563eb, 0xdc2626, 0x15803d]), spx, y + 0.16, spz + 0.55, 0.8, 0.32, 0.55); // basin
          D(0x93c5fd, spx, y + 0.33, spz + 0.55, 0.68, 0.02, 0.43);
          D(0xf8fafc, spx + 0.8, y + 0.12, spz + 0.45, 0.5, 0.24, 0.4); // washed pile
          D(0x1d4ed8, spx - 0.7, y + 0.22, spz + 0.4, 0.34, 0.44, 0.34); // bucket
        }
      } else if (roll < 0.5) {
        if (ctx.activity && ctx.activity('bathe', spx, spz, Math.PI, 'bathe', { dayOnly: true })) {
          const tin = pick(rnd, [0x4d7c6f, 0x3b5a7a, 0x78716c]);
          D(tin, spx, y + 0.7, spz - 0.62, 1.4, 1.4, 0.05); // screen facing the street
          for (const sg of [-1, 1]) D(shadeC(tin, 0.85), spx + sg * 0.7, y + 0.7, spz - 0.05, 0.05, 1.4, 1.25);
          D(0x1d4ed8, spx + 0.38, y + 0.22, spz + 0.3, 0.4, 0.44, 0.4); // bucket + mug
          D(0xef4444, spx - 0.3, y + 0.08, spz + 0.35, 0.16, 0.16, 0.16);
        }
      }
    }

    if (rnd() < 0.16) bazaarStall(ctx, rnd, x - (dx > x ? -1 : 1) * w * 0.28, y, fz - 2.6, Math.PI, pick(rnd, ['thela', 'chai', 'veg', 'food']));
    // unfinished top: rebar poking out
    if (!upper && rnd() > 0.55) for (const sx of [-1, 1]) for (const sz of [-1, 1]) D(0x44403c, x + sx * (w / 2 - 0.2), top + 0.9, z + sz * (d / 2 - 0.2), 0.05, 1.7, 0.05);

    // rooftop clutter
    const rr = rnd();
    if (rr < 0.35) {
      C(p.cyl, 0x1d4ed8, x + tw * 0.25, top + 1.0, z, 1.5, 1.7, 1.5, null, ctx.arch); // water tank
      C(p.cyl, 0x1e40af, x + tw * 0.25, top + 1.9, z, 1.56, 0.1, 1.56, null, ctx.arch); // lid rim
      B(0x44403c, x + tw * 0.25, top + 0.45, z, 1.6, 0.5, 1.6);
    } else if (rr < 0.6) {
      C(p.cyl, 0xe5e7eb, x - tw * 0.2, top + 0.65, z + td * 0.15, 1.3, 0.2, 1.3, [0.5, 0, 0.3]); // sat dish
      C(p.cyl, 0x374151, x - tw * 0.2, top + 0.35, z + td * 0.15, 0.1, 0.7, 0.1);
    } else if (rr < 0.8) {
      B(0x78350f, x, top + 0.9, z, 0.2, 1.8, 0.2);
      B(0x78350f, x, top + 1.6, z, 1.8, 0.12, 0.12);
      D(pick(rnd, cloth), x + 0.5, top + 1.2, z, 0.9, 0.5, 0.05); // laundry
      D(pick(rnd, cloth), x - 0.4, top + 1.15, z, 0.6, 0.7, 0.05);
    } else {
      G(0xff7a1a, x + w * 0.3, top + 0.3, z + td * 0.3, 0.5, 0.5, 0.5); // roof barrel fire
    }
    solid(x, z, w / 2, d / 2, top + 0.9);
    placed[placed.length - 1].top = top;
  }

  // wires strung between neighbouring roofs, a few shirts pegged on them
  for (let i = 0; i < placed.length - 1; i++) {
    const a = placed[i], b = placed[i + 1];
    if (!a.top || !b.top) continue;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len > 13) continue;
    const yaw = Math.atan2(b.x - a.x, b.z - a.z), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, wy = Math.min(a.top, b.top) + 0.5;
    D(0x0b0f14, mx, wy, mz, 0.035, 0.035, len, [0, yaw, 0]);
    if (rnd() > 0.4) D(0x111827, mx, wy - 0.3, mz, 0.03, 0.03, len, [0, yaw, 0.02]);
    for (let k = 0, nc = 1 + Math.floor(rnd() * 3); k < nc; k++) {
      const t = (k + 0.5) / nc - 0.5;
      D(pick(rnd, LAUNDRY), mx + Math.sin(yaw) * len * t, wy - 0.42, mz + Math.cos(yaw) * len * t, 0.03, 0.7, 0.5, [0, yaw, 0]);
    }
  }

  // street power pole with tangled lines
  if (rnd() > 0.35) {
    const px = lx + 8.2;
    const pz = lz + (rnd() - 0.5) * 6;
    if (clear(worldX + px, worldZ + pz, 0.6, 0.6, 1.2)) {
      const y = height(worldX + px, worldZ + pz);
      B(0x57534e, px, y + 3.6, pz, 0.28, 7.2, 0.28);
      B(0x44403c, px, y + 6.6, pz, 2.2, 0.14, 0.14);
      B(0x44403c, px, y + 5.9, pz, 1.6, 0.12, 0.12);
      D(0x111827, px + 8.5, y + 6.5, pz, 17, 0.04, 0.04, [0, 0, (rnd() - 0.5) * 0.05]);
      D(0x111827, px + 8.5, y + 5.9, pz + 0.3, 17, 0.04, 0.04);
      solid(px, pz, 0.25, 0.25, y + 7.2);
    }
  }
  // oil-drum fire at street corner
  if (rnd() > 0.7) {
    const bx = lx - 8.0;
    const bz = lz + (rnd() - 0.5) * 8;
    if (clear(worldX + bx, worldZ + bz, 0.8, 0.8, 1.0)) {
      const y = height(worldX + bx, worldZ + bz);
      D(0x7f1d1d, bx, y + 0.45, bz, 0.7, 0.9, 0.7);
      G(0xff8a1f, bx, y + 1.0, bz, 0.5, 0.4, 0.5);
      solid(bx, bz, 0.4, 0.4, y + 1.3);
    }
  }
}

// ------------------------------------------------------------------------------------
//  EMERALD JUNGLE  - giant trees, mossy ruins, stilt-hut villages, swamps, glowing flora
// ------------------------------------------------------------------------------------
export function jungleBlock(ctx, lx, lz, seed) {
  const rnd = makeRng(seed);
  const { p, worldX, worldZ, clear, height, palm } = ctx;
  const { B, D, G, C, solid } = helpers(ctx);
  const wx = worldX + lx;
  const wz = worldZ + lz;
  if (!clear(wx, wz, 9, 9, 1.0)) return;
  const y = height(wx, wz);
  const k = rnd();

  if (k < 0.3) {
    // ----- GIANT BUTTRESS TREE -----
    const H = 20 + rnd() * 16;
    C(p.cyl, 0x5b3a1f, lx, y + H / 2, lz, 2.5, H, 2.5);
    for (let r = 0; r < 5; r++) {
      const a = (r / 5) * Math.PI * 2 + rnd();
      B(0x4a2f19, lx + Math.cos(a) * 1.9, y + 1.6, lz + Math.sin(a) * 1.9, 0.7, 3.4, 2.6, [0, -a, 0.18]);
    }
    const greens = [0x166534, 0x15803d, 0x14532d, 0x1f7a3a];
    for (let c = 0; c < 6; c++) {
      const s = 8 + rnd() * 7;
      C(p.leafCluster, pick(rnd, greens), lx + (rnd() - 0.5) * 9, y + H + (rnd() - 0.3) * 4, lz + (rnd() - 0.5) * 9, s, s * 0.55, s);
    }
    for (let v = 0; v < 5; v++) {
      const vh = 7 + rnd() * 9;
      D(0x14532d, lx + (rnd() - 0.5) * 8, y + H - vh / 2, lz + (rnd() - 0.5) * 8, 0.14, vh, 0.14);
    }
    for (let f = 0; f < 3; f++) G(pick(rnd, [0xf472b6, 0x38bdf8, 0xfacc15]), lx + (rnd() - 0.5) * 6, y + 0.5 + rnd() * 2.5, lz + (rnd() - 0.5) * 6, 0.35, 0.35, 0.35);
    solid(lx, lz, 1.7, 1.7, y + H);
  } else if (k < 0.5) {
    // ----- OVERGROWN STONE RUINS -----
    const stone = [0x78716c, 0x6b7280, 0x57534e];
    for (let i = 0; i < 5; i++) {
      const px = lx + (rnd() - 0.5) * 12;
      const pz = lz + (rnd() - 0.5) * 12;
      const ph = 2.6 + rnd() * 5.5;
      C(p.cyl, pick(rnd, stone), px, y + ph / 2, pz, 1.2, ph, 1.2, [(rnd() - 0.5) * 0.14, 0, (rnd() - 0.5) * 0.14]);
      B(0x4d7c0f, px, y + ph + 0.1, pz, 1.5, 0.28, 1.5); // moss cap
      solid(px, pz, 0.7, 0.7, y + ph);
    }
    B(0x6b7280, lx - 3, y + 1.8, lz + 4.5, 9, 3.6, 1.1);
    B(0x4d7c0f, lx - 3, y + 3.65, lz + 4.5, 9.2, 0.25, 1.3);
    solid(lx - 3, lz + 4.5, 4.5, 0.6, y + 3.8);
    for (let b = 0; b < 4; b++) B(pick(rnd, stone), lx + (rnd() - 0.5) * 9, y + 0.5, lz + (rnd() - 0.5) * 9, 1.4 + rnd(), 1.0, 1.4 + rnd(), [0, rnd() * 3, 0]);
    if (rnd() > 0.4) {
      // carved guardian head with glowing eyes
      B(0x78716c, lx + 3, y + 1.5, lz - 3, 2.4, 3.0, 2.2);
      G(0x34d399, lx + 2.4, y + 2.1, lz - 4.15, 0.45, 0.3, 0.1);
      G(0x34d399, lx + 3.6, y + 2.1, lz - 4.15, 0.45, 0.3, 0.1);
      solid(lx + 3, lz - 3, 1.3, 1.2, y + 3.0);
    }
    G(0x2dd4bf, lx, y + 0.9, lz - 1, 2.2, 0.08, 1.4); // rune slab
  } else if (k < 0.68) {
    // ----- STILT-HUT VILLAGE -----
    const huts = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < huts; i++) {
      const hx = lx + (i - (huts - 1) / 2) * 7.5 + (rnd() - 0.5) * 1.5;
      const hz = lz + (rnd() - 0.5) * 5;
      const hy = height(worldX + hx, worldZ + hz);
      for (const [ox, oz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) C(p.cyl, 0x78350f, hx + ox, hy + 1.3, hz + oz, 0.3, 2.8, 0.3);
      B(0x92400e, hx, hy + 2.8, hz, 4.6, 0.25, 4.6);
      B(0xd6b98c, hx, hy + 3.95, hz, 3.5, 2.1, 3.5);
      C(p.roofPyramid, 0xa3892f, hx, hy + 5.8, hz, 5.6, 2.8, 5.6);
      B(0x78350f, hx, hy + 1.4, hz - 2.6, 0.6, 3.0, 0.1, [0.42, 0, 0]); // ladder
      G(0xfbbf24, hx + 1.4, hy + 3.9, hz - 1.78, 0.7, 0.6, 0.06);
      solid(hx, hz, 2.4, 2.4, hy + 6.0);
    }
    // bonfire + totem
    G(0xff8a1f, lx, height(wx, wz) + 0.4, lz + 4.2, 0.9, 0.8, 0.9);
    B(0x7c2d12, lx + 5, y + 2.2, lz + 4.0, 0.7, 4.4, 0.7);
    G(0xfacc15, lx + 5, y + 3.6, lz + 3.62, 0.5, 0.3, 0.1);
    solid(lx + 5, lz + 4.0, 0.5, 0.5, y + 4.4);
  } else if (k < 0.8) {
    // ----- GLOWING SWAMP POND -----
    C(p.waterDisc, 0x14746f, lx, y + 0.12, lz, 1.5 + rnd() * 0.6, 0.35, 1.5 + rnd() * 0.6);
    for (let i = 0; i < 7; i++) {
      const a = rnd() * 6.28;
      const r = 3 + rnd() * 5;
      D(0x16a34a, lx + Math.cos(a) * r, y + 0.3, lz + Math.sin(a) * r, 0.18, 1.8 + rnd() * 1.2, 0.18); // reeds
    }
    for (let i = 0; i < 5; i++) G(0xa3e635, lx + (rnd() - 0.5) * 9, y + 1.2 + rnd() * 2.0, lz + (rnd() - 0.5) * 9, 0.16, 0.16, 0.16); // fireflies
    palm(lx + 6.5, lz - 5);
  } else {
    // ----- DENSE FLORA: ferns, giant mushrooms, neon flowers, palms -----
    for (let i = 0; i < 6; i++) {
      C(p.bush, pick(rnd, [0x15803d, 0x166534, 0x22c55e]), lx + (rnd() - 0.5) * 13, y + 0.7, lz + (rnd() - 0.5) * 13, 2.2 + rnd() * 1.4, 1.2, 2.2 + rnd() * 1.4);
    }
    for (let i = 0; i < 2; i++) {
      const mx = lx + (rnd() - 0.5) * 10;
      const mz = lz + (rnd() - 0.5) * 10;
      const mh = 2.2 + rnd() * 2.0;
      C(p.cyl, 0xf5f5f4, mx, y + mh / 2, mz, 0.7, mh, 0.7);
      C(p.dome, pick(rnd, [0xdc2626, 0x9333ea, 0xf59e0b]), mx, y + mh, mz, 2.4, 1.4, 2.4);
      solid(mx, mz, 0.6, 0.6, y + mh + 1.2);
    }
    for (let i = 0; i < 4; i++) {
      const fx = lx + (rnd() - 0.5) * 12;
      const fz = lz + (rnd() - 0.5) * 12;
      D(0x15803d, fx, y + 1.3, fz, 0.1, 2.6, 0.1);
      G(pick(rnd, [0xf472b6, 0x38bdf8, 0xc084fc, 0xfacc15]), fx, y + 2.7, fz, 0.7, 0.45, 0.7);
    }
    palm(lx - 4, lz + 3);
    palm(lx + 4.5, lz - 4);
  }
}

// ------------------------------------------------------------------------------------
//  SUNSTRIP DESERT CASINO CITY
// ------------------------------------------------------------------------------------
export function desertBlock(ctx, lx, lz, seed, r) {
  const rnd = makeRng(seed);
  const { p, worldX, worldZ, clear, height, palm, slot } = ctx;
  const { B, D, G, C, solid } = helpers(ctx);
  const wx = worldX + lx;
  const wz = worldZ + lz;
  if (!clear(wx, wz, 12, 12, 1.2)) return false;
  const y = height(wx, wz);

  if (r < 0.14) {
    // PYRAMID RESORT (stepped, gold trim, light beam)
    const tiers = [[14.5, 5.2], [10.5, 5.0], [6.8, 4.8]];
    let cy = y;
    tiers.forEach(([w, h], i) => {
      B(i % 2 ? 0xd4af37 : 0xe9d8a6, lx, cy + h / 2, lz, w, h, w);
      G(0xffd24a, lx, cy + h + 0.05, lz, w + 0.4, 0.22, w + 0.4);
      cy += h;
    });
    B(0x1e293b, lx, y + 1.6, lz - 7.4, 3.6, 3.2, 0.3); // entrance
    G(0x22d3ee, lx, y + 3.6, lz - 7.5, 5.0, 0.4, 0.14);
    C(p.cyl, 0x67e8f9, lx, cy + 14, lz, 0.5, 28, 0.5, null, ctx.glow);
    C(p.dome, 0xfde047, lx, cy + 0.2, lz, 2.2, 1.6, 2.2, null, ctx.glow);
    solid(lx, lz, 7.3, 7.3, y + 15.4);
  } else if (r < 0.26) {
    // FOUNTAIN PLAZA
    C(p.cyl, 0xd6d3d1, lx, y + 0.45, lz, 9.5, 0.9, 9.5);
    C(p.waterDisc, 0x38bdf8, lx, y + 0.92, lz, 1.55, 0.3, 1.55);
    for (let j = 0; j < 5; j++) {
      const a = (j / 5) * Math.PI * 2;
      G(0xe0f2fe, lx + Math.cos(a) * 1.8, y + 2.6, lz + Math.sin(a) * 1.8, 0.3, 3.6, 0.3);
    }
    G(0xfde047, lx, y + 3.4, lz, 0.9, 5.2, 0.9);
    solid(lx, lz, 4.7, 4.7, y + 1.0);
    palm(lx - 7, lz - 6);
    palm(lx + 7, lz + 6);
    palm(lx + 7, lz - 6);
    palm(lx - 7, lz + 6);
  } else if (r < 0.5) {
    // ADOBE VILLA with blue dome + sun shades
    const w = 9 + rnd() * 2;
    const d = 8 + rnd() * 2;
    const h = 4 + rnd() * 1.8;
    B(0xd9a05b, lx, y + h / 2, lz, w, h, d);
    B(0xb7793a, lx, y + h + 0.25, lz, w + 0.5, 0.5, d + 0.5);
    C(p.dome, 0x2563eb, lx - w * 0.22, y + h + 0.5, lz, 3.6, 2.4, 3.6);
    B(0xd9a05b, lx + w * 0.3, y + h + 1.5, lz + d * 0.2, 2.2, 3.0, 2.2);
    B(0x1c1917, lx, y + 1.2, lz - d / 2 - 0.05, 1.8, 2.4, 0.12);
    for (let s = 0; s < 4; s++) B(s % 2 ? 0xf8fafc : 0xdc2626, lx - 3 + s * 2, y + 3.3, lz - d / 2 - 1.0, 2.0, 0.1, 2.0, [0.25, 0, 0]);
    G(0xfde68a, lx + w * 0.28, y + h * 0.6, lz - d / 2 - 0.06, 1.0, 0.9, 0.06);
    solid(lx, lz, w / 2, d / 2, y + h + 1.0);
    palm(lx + w / 2 + 1.6, lz + d / 2 - 1);
  } else if (r < 0.72) {
    // GOLD-GLASS RESORT TOWER (window-textured instanced building)
    const w = 10.4;
    const d = 10.4;
    const h = 26 + rnd() * 26;
    slot({ lx, lz, baseY: y, w, h, d, r: 0.98, g: 0.84, b: 0.52 });
    B(0xb45309, lx, y + h + 0.4, lz, w + 0.5, 0.8, d + 0.5);
    G(rnd() > 0.5 ? 0xfacc15 : 0xf43f5e, lx, y + h + 1.0, lz, w + 0.8, 0.3, d + 0.8);
    C(p.roofPyramid, 0xfacc15, lx, y + h + 3.0, lz, w * 0.7, 4.6, d * 0.7);
    G(0xffffff, lx, y + h + 9, lz, 0.4, 7, 0.4);
    ctx.colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2, maxY: y + h + 0.9, top: y + h });
  } else if (r < 0.86) {
    // NEON SIGN PYLONS
    for (let i = 0; i < 3; i++) {
      const px = lx + (i - 1) * 5;
      const ph = 13 + rnd() * 9;
      B(0x1f2937, px, y + ph / 2, lz, 1.3, ph, 1.3);
      G(pick(rnd, [0xff2d95, 0xfde047, 0x22d3ee, 0xa3e635]), px, y + ph * 0.66, lz - 0.7, 3.4, ph * 0.5, 0.2);
      G(0xffffff, px, y + ph + 0.5, lz, 0.9, 0.9, 0.9, [0.7, 0.7, 0]);
      solid(px, lz, 0.7, 0.7, y + ph);
    }
    G(0xff2d95, lx, y + 0.12, lz + 6, 14, 0.06, 0.6);
  } else if (rnd() < 0.5) {
    // CACTUS & ROCK GARDEN
    for (let i = 0; i < 4; i++) {
      const cx = lx + (rnd() - 0.5) * 12;
      const cz = lz + (rnd() - 0.5) * 12;
      const ch = 2.6 + rnd() * 2.4;
      C(p.cyl, 0x2f855a, cx, y + ch / 2, cz, 0.9, ch, 0.9);
      B(0x2f855a, cx + 0.9, y + ch * 0.55, cz, 1.0, 0.45, 0.45);
      B(0x2f855a, cx + 1.3, y + ch * 0.55 + 0.7, cz, 0.45, 1.5, 0.45);
      B(0x2f855a, cx - 0.9, y + ch * 0.4, cz, 1.0, 0.45, 0.45);
      solid(cx, cz, 0.5, 0.5, y + ch);
    }
    for (let i = 0; i < 4; i++) {
      const s = 1.6 + rnd() * 2.6;
      C(p.leafCluster, pick(rnd, [0xc08457, 0xa16207, 0xd6a77a]), lx + (rnd() - 0.5) * 13, y + s * 0.3, lz + (rnd() - 0.5) * 13, s, s * 0.7, s);
    }
  } else {
    // SOLAR FARM
    for (let i = 0; i < 6; i++) {
      const px = lx + ((i % 3) - 1) * 5;
      const pz = lz + (Math.floor(i / 3) - 0.5) * 6;
      B(0x1e3a8a, px, y + 1.5, pz, 4.2, 0.14, 2.3, [-0.55, 0, 0]);
      B(0xcbd5e1, px, y + 0.8, pz, 0.14, 1.6, 0.14);
      solid(px, pz, 2.0, 1.1, y + 2.4);
    }
  }
  return true;
}

// ------------------------------------------------------------------------------------
//  FROSTPEAK extras
// ------------------------------------------------------------------------------------
export function frostBlock(ctx, lx, lz, seed, r) {
  const rnd = makeRng(seed);
  const { p, worldX, worldZ, clear, height, tree } = ctx;
  const { B, G, C, solid } = helpers(ctx);
  const wx = worldX + lx;
  const wz = worldZ + lz;
  if (!clear(wx, wz, 11, 11, 1.2)) return false;
  const y = height(wx, wz);

  if (r < 0.1) {
    // SKI LODGE (big A-frame)
    B(0x8b5a2b, lx, y + 3.2, lz, 12, 6.4, 9);
    C(p.roofPyramid, 0xf8fafc, lx, y + 9.2, lz, 15, 7.0, 12);
    B(0x57534e, lx + 4, y + 9, lz - 2, 1.4, 4, 1.4);
    G(0xfbbf24, lx, y + 3.0, lz - 4.55, 7, 1.6, 0.1);
    G(0xfb923c, lx + 4, y + 11.2, lz - 2, 0.9, 0.5, 0.9);
    solid(lx, lz, 6, 4.6, y + 7);
  } else if (r < 0.2) {
    // ICE SPIKE FIELD
    for (let i = 0; i < 7; i++) {
      const h = 3 + rnd() * 9;
      C(p.pineCone, 0xa5f3fc, lx + (rnd() - 0.5) * 12, y + h * 0.5, lz + (rnd() - 0.5) * 12, 1.0 + rnd() * 1.2, h / 3.2, 1.0 + rnd() * 1.2);
    }
    G(0x67e8f9, lx, y + 0.3, lz, 1.2, 0.5, 1.2);
  } else if (r < 0.3) {
    // FROZEN POND
    C(p.waterDisc, 0xcdeefe, lx, y + 0.16, lz, 1.45, 0.3, 1.45);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.28;
      tree(lx + Math.cos(a) * 9, lz + Math.sin(a) * 9, true);
    }
  } else if (r < 0.45) {
    // SNOW PINE GROVE
    for (let i = 0; i < 5; i++) tree(lx + (rnd() - 0.5) * 13, lz + (rnd() - 0.5) * 13, true);
    C(p.bush, 0xf8fafc, lx, y + 0.5, lz, 2.4, 1.2, 2.4);
  } else {
    return false;
  }
  return true;
}

// ------------------------------------------------------------------------------------
//  HARBOR & DOCKS extras
// ------------------------------------------------------------------------------------
export function harborBlock(ctx, lx, lz, seed, r) {
  const rnd = makeRng(seed);
  const { p, worldX, worldZ, clear, height } = ctx;
  const { B, G, C, solid } = helpers(ctx);
  const wx = worldX + lx;
  const wz = worldZ + lz;
  if (!clear(wx, wz, 12, 12, 1.2)) return false;
  const y = height(wx, wz);

  if (r < 0.14) {
    // GANTRY CRANE
    for (const [ox, oz] of [[-5.5, -3], [5.5, -3], [-5.5, 3], [5.5, 3]]) B(0xdc2626, lx + ox, y + 10, lz + oz, 0.9, 20, 0.9);
    B(0xdc2626, lx, y + 20.5, lz, 12.4, 1.5, 7.4);
    B(0xf59e0b, lx, y + 21.7, lz, 4.0, 1.0, 4.0);
    B(0xdc2626, lx, y + 22.6, lz - 12, 2.0, 1.6, 30); // boom
    B(0x374151, lx, y + 18.6, lz - 9, 0.12, 4, 0.12);
    G(0xff3b30, lx, y + 24.0, lz + 3, 0.5, 0.5, 0.5);
    for (const [ox, oz] of [[-5.5, -3], [5.5, -3], [-5.5, 3], [5.5, 3]]) solid(ox + lx, lz + oz, 0.7, 0.7, y + 20);
  } else if (r < 0.3) {
    // CONTAINER STACKS (3 high)
    const cols = [0xb91c1c, 0x1d4ed8, 0xd97706, 0x15803d, 0x475569, 0x7c3aed, 0x0e7490];
    for (let i = 0; i < 3; i++) {
      const hgt = 1 + Math.floor(rnd() * 3);
      for (let t = 0; t < hgt; t++) B(pick(rnd, cols), lx + (i - 1) * 3.4, y + 1.3 + t * 2.6, lz + (rnd() - 0.5) * 0.6, 3.0, 2.55, 11.5);
      solid(lx + (i - 1) * 3.4, lz, 1.6, 5.8, y + hgt * 2.6 + 0.2);
    }
  } else if (r < 0.42) {
    // STORAGE TANKS
    for (let i = 0; i < 2; i++) {
      const tx = lx + (i - 0.5) * 9.5;
      C(p.cyl, 0xf1f5f9, tx, y + 5, lz, 8.4, 10, 8.4);
      B(0xdc2626, tx, y + 7.2, lz, 8.6, 0.8, 8.6);
      B(0x64748b, tx + 4.4, y + 5, lz, 0.2, 10, 0.5);
      solid(tx, lz, 4.3, 4.3, y + 10.2);
    }
  } else if (r < 0.52) {
    // SMOKESTACK + pipes
    C(p.cyl, 0x9ca3af, lx, y + 17, lz, 3.2, 34, 3.2);
    for (let k = 0; k < 3; k++) B(k % 2 ? 0xf8fafc : 0xdc2626, lx, y + 25 + k * 3, lz, 3.4, 1.6, 3.4);
    G(0xff3b30, lx, y + 34.4, lz, 1.2, 0.6, 1.2);
    C(p.cyl, 0x6b7280, lx + 6, y + 1.2, lz + 3, 0.9, 13, 0.9, [0, 0, Math.PI / 2]);
    solid(lx, lz, 1.7, 1.7, y + 34);
  } else {
    return false;
  }
  return true;
}

// ------------------------------------------------------------------------------------
//  NEO-VICE extras: holo billboards + street food plaza
// ------------------------------------------------------------------------------------
export function cyberExtras(ctx, lx, lz, seed, side) {
  const rnd = makeRng(seed);
  const { worldX, worldZ, clear, height } = ctx;
  const { B, G, solid } = helpers(ctx);
  const wx = worldX + lx;
  const wz = worldZ + lz;
  if (rnd() < 0.5 && clear(wx + 7.6, wz, 0.8, 8, 0.5)) {
    const y = height(wx + 7.6, wz);
    const col = pick(rnd, [0x00f5ff, 0xff007f, 0xbc13fe, 0x39ff14, 0xffbe0b]);
    B(0x0b1020, lx + 7.6, y + 8, lz, 0.5, 16, 0.5);
    G(col, lx + 7.9, y + 12.5, lz, 0.2, 7.5, 5.2);
    G(0xffffff, lx + 8.05, y + 12.5, lz, 0.08, 4.5, 3.0);
    solid(lx + 7.6, lz, 0.3, 0.3, y + 16);
  }
  void side;
}

export function cyberPlaza(ctx, lx, lz, seed) {
  const rnd = makeRng(seed);
  const { p, worldX, worldZ, clear, height } = ctx;
  const { B, G, C, solid } = helpers(ctx);
  const wx = worldX + lx;
  const wz = worldZ + lz;
  if (!clear(wx, wz, 11, 11, 1.2)) return false;
  const y = height(wx, wz);
  for (let i = 0; i < 3; i++) {
    const sx = lx + (i - 1) * 4.2;
    B(0x1e293b, sx, y + 1.1, lz + 4, 3.2, 2.2, 2.4);
    G(pick(rnd, [0xff007f, 0x00f5ff, 0xffbe0b]), sx, y + 2.5, lz + 2.7, 3.4, 0.35, 0.2);
    solid(sx, lz + 4, 1.6, 1.2, y + 2.4);
  }
  C(p.leafCluster, 0x22d3ee, lx, y + 6, lz - 2, 3.2, 3.2, 3.2, null, ctx.glow); // holo-sphere
  B(0x111827, lx, y + 2.2, lz - 2, 0.6, 4.4, 0.6);
  solid(lx, lz - 2, 0.5, 0.5, y + 8);
  return true;
}

// ------------------------------------------------------------------------------------
//  ALPINE MOUNTAIN TOWNS - fills every plot between the ring road, main streets and lanes
// ------------------------------------------------------------------------------------
export function alpineTownChunk(ctx, towns) {
  const { p, worldX, worldZ, clear, height, tree } = ctx;
  const { B, D, G, C, solid } = helpers(ctx);
  const half = 36;
  const plots = [[-13, -13], [13, -13], [-13, 13], [13, 13], [-40, -13], [-40, 13], [40, -13], [40, 13], [-13, -40], [13, -40], [-13, 40], [13, 40]];
  towns.forEach((t, ti) => {
    const R = Math.min(58, t.r * 0.6);
    // plaza: lamp posts, benches, snowmen on the four corners of the central crossing
    const props = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) props.push([sx * 8.2, sz * 8.2, 'plaza']);
    // lamp posts along the ring road
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + 0.2;
      props.push([Math.cos(a) * (R - 6.4), Math.sin(a) * (R - 6.4), 'lamp']);
    }
    props.forEach(([ox, oz, kind], i) => {
      const lx = t.x + ox - worldX, lz = t.z + oz - worldZ;
      if (Math.abs(lx) >= half || Math.abs(lz) >= half) return;
      const y = height(t.x + ox, t.z + oz);
      const rnd = makeRng(ti * 977 + i * 31 + 5);
      if (kind === 'lamp') {
        B(0x334155, lx, y + 2.6, lz, 0.18, 5.2, 0.18);
        G(0xffe8b0, lx, y + 5.3, lz, 0.6, 0.35, 0.6);
      } else {
        // snowman / bench / lamp cluster
        if (rnd() < 0.5) {
          C(p.bush, 0xffffff, lx, y + 0.5, lz, 1.0, 1.0, 1.0);
          C(p.bush, 0xffffff, lx, y + 1.3, lz, 0.75, 0.75, 0.75);
          C(p.bush, 0xffffff, lx, y + 1.95, lz, 0.55, 0.55, 0.55);
          D(0xea580c, lx, y + 1.95, lz - 0.28, 0.08, 0.08, 0.3);
        } else {
          B(0x78350f, lx, y + 0.45, lz, 1.8, 0.1, 0.6);
          B(0x78350f, lx, y + 0.85, lz - 0.3, 1.8, 0.5, 0.08);
          B(0x334155, lx - 0.8, y + 0.22, lz, 0.1, 0.44, 0.5);
          B(0x334155, lx + 0.8, y + 0.22, lz, 0.1, 0.44, 0.5);
        }
      }
    });
    plots.forEach(([ox, oz], i) => {
      const wx = t.x + ox, wz = t.z + oz;
      const lx = wx - worldX, lz = wz - worldZ;
      if (Math.abs(lx) >= half || Math.abs(lz) >= half) return;
      if (!clear(wx, wz, 12, 12, 0.6)) return;
      const rnd = makeRng(ti * 7919 + i * 131 + 17);
      const y = height(wx, wz);
      const type = t.id === 'summit' && i === 1 ? 'lodge' : i === 0 ? 'church' : pick(rnd, ['cottage', 'cottage', 'chalet', 'block', 'shop', 'cottage', 'barn']);
      const wood = pick(rnd, [0x8b5a2b, 0xa16207, 0x7c4a21, 0x9a6b3b, 0x6b4423]);
      const accent = pick(rnd, [0xdc2626, 0x2563eb, 0x16a34a, 0xf59e0b, 0x7c3aed]);
      if (type === 'cottage' || type === 'chalet') {
        const w = 9 + rnd() * 2.5, d = 8 + rnd() * 2, h = type === 'chalet' ? 6.2 : 4.4;
        B(wood, lx, y + h / 2, lz, w, h, d);
        B(0x6b7280, lx, y + 0.3, lz, w + 0.3, 0.6, d + 0.3); // stone base
        C(p.roofPyramid, 0xf8fafc, lx, y + h + 1.6, lz, w * 1.2, 3.4, d * 1.2);
        B(0x57534e, lx + w * 0.25, y + h + 2.4, lz - d * 0.15, 0.9, 2.6, 0.9); // chimney
        G(0xfb923c, lx + w * 0.25, y + h + 3.8, lz - d * 0.15, 0.6, 0.3, 0.6);
        B(0x3f2d1c, lx, y + 1.2, lz + d / 2 + 0.05, 1.5, 2.4, 0.12); // door
        B(accent, lx, y + 2.65, lz + d / 2 + 0.2, 2.6, 0.35, 0.6); // awning
        for (const sx of [-1, 1]) { G(0xfde68a, lx + sx * w * 0.3, y + 2.3, lz + d / 2 + 0.06, 1.3, 1.2, 0.08); B(0x1f2937, lx + sx * w * 0.3, y + 1.6, lz + d / 2 + 0.1, 1.6, 0.14, 0.2); }
        if (type === 'chalet') for (const sx of [-1, 1]) G(0xfde68a, lx + sx * w * 0.3, y + 5.0, lz + d / 2 + 0.06, 1.1, 1.0, 0.08);
        for (let k = 0; k < 5; k++) B(0x92400e, lx - w * 0.5 - 0.9, y + 0.3 + k * 0.28, lz - d * 0.2, 0.5, 0.26, 1.8); // firewood stack
        tree(wx + w * 0.6 + 2, wz - d * 0.4, true);
        solid(lx, lz, w / 2, d / 2, y + h + 2);
      } else if (type === 'block') {
        const w = 11, d = 10, h = 11 + Math.floor(rnd() * 3) * 3.5;
        B(0xa8a29e, lx, y + h / 2, lz, w, h, d);
        C(p.roofPyramid, 0xf8fafc, lx, y + h + 1.0, lz, w * 1.05, 2.0, d * 1.05);
        for (let f = 0; f < Math.floor(h / 3.4); f++) for (let c = -1; c <= 1; c++) {
          G(rnd() < 0.7 ? 0xfde68a : 0x1e3a8a, lx + c * 3.2, y + 2.4 + f * 3.3, lz + d / 2 + 0.06, 1.5, 1.7, 0.08);
          G(rnd() < 0.7 ? 0xfde68a : 0x1e3a8a, lx + c * 3.2, y + 2.4 + f * 3.3, lz - d / 2 - 0.06, 1.5, 1.7, 0.08);
        }
        B(0x1f2937, lx, y + 1.3, lz + d / 2 + 0.06, 2.2, 2.6, 0.1);
        solid(lx, lz, w / 2, d / 2, y + h + 2);
      } else if (type === 'shop') {
        const w = 11, d = 8, h = 4.6;
        B(0xd6c7a1, lx, y + h / 2, lz, w, h, d);
        B(accent, lx, y + h + 0.3, lz, w + 0.4, 0.6, d + 0.4);
        C(p.roofPyramid, 0xf8fafc, lx, y + h + 1.2, lz, w * 1.1, 1.8, d * 1.1);
        G(0xbfe3fa, lx, y + 1.9, lz + d / 2 + 0.06, w * 0.7, 1.9, 0.08);
        B(accent, lx, y + 3.3, lz + d / 2 + 0.55, w * 0.8, 0.22, 1.2); // striped awning
        G(0xffffff, lx, y + 4.2, lz + d / 2 + 0.1, 5.0, 0.55, 0.08);
        solid(lx, lz, w / 2, d / 2, y + h + 2);
      } else if (type === 'barn') {
        const w = 12, d = 9, h = 4.8;
        B(0x9f1239, lx, y + h / 2, lz, w, h, d);
        C(p.roofPyramid, 0xf1f5f9, lx, y + h + 1.7, lz, w * 1.1, 3.6, d * 1.15);
        B(0xf8fafc, lx, y + 1.6, lz + d / 2 + 0.06, 3.4, 3.2, 0.1);
        B(0x9f1239, lx, y + 1.6, lz + d / 2 + 0.1, 0.18, 3.2, 0.1);
        solid(lx, lz, w / 2, d / 2, y + h + 2);
      } else if (type === 'church') {
        B(0xe7e5e4, lx, y + 3.2, lz, 8, 6.4, 12);
        C(p.roofPyramid, 0x475569, lx, y + 8.0, lz, 9.4, 3.4, 13.2);
        B(0xe7e5e4, lx, y + 6.5, lz + 4.8, 3.2, 13, 3.2);
        C(p.roofPyramid, 0x475569, lx, y + 15, lz + 4.8, 3.8, 4.4, 3.8);
        G(0xfde68a, lx, y + 10.5, lz + 6.45, 1.2, 1.8, 0.08);
        B(0xfef08a, lx, y + 17.6, lz + 4.8, 0.15, 1.5, 0.15);
        B(0xfef08a, lx, y + 17.7, lz + 4.8, 0.9, 0.15, 0.15);
        solid(lx, lz, 4, 6, y + 14);
      } else if (type === 'lodge') {
        B(0x8b5a2b, lx, y + 4.2, lz, 14, 8.4, 11);
        C(p.roofPyramid, 0xf8fafc, lx, y + 11, lz, 17, 6.0, 13.5);
        G(0xfbbf24, lx, y + 3.0, lz + 5.6, 9, 2.0, 0.1);
        G(0xfb923c, lx + 4.5, y + 13.4, lz - 2, 0.9, 0.5, 0.9);
        solid(lx, lz, 7, 5.5, y + 12);
      }
    });
  });
  void D;
}

// ------------------------------------------------------------------------------------
//  MEERUT (Uttar Pradesh)  - dense bazaar lanes, 2-4 storey pastel shop-houses with rolling
//  shutters and signboards, rooftop water tanks, tangled electric wires, thela carts,
//  Ghantaghar clock tower, Suraj Kund, a masjid, a mandir and the Delhi-Road entrance gate.
// ------------------------------------------------------------------------------------
export const MEERUT = { x: -1150, z: 1080, hx: 140, hz: 150 };
const M_WALL = [0xe9c9a0, 0xd9a78b, 0xc9d6bf, 0xe8d8c3, 0xb9c7d2, 0xe6b9b9, 0xd4b07a, 0xa9a28f, 0xf0e1b5, 0x9fb8a8, 0xc7a98e];
const M_SHUT = [0x6b7280, 0x1d4ed8, 0x15803d, 0x7f1d1d, 0x374151, 0xb45309, 0x0f766e];
const M_SIGN = [0xdc2626, 0xfacc15, 0x2563eb, 0x16a34a, 0xf97316, 0xf8fafc, 0xdb2777, 0x0ea5e9];

export function meerutBlock(ctx, lx, lz, seed, r) {
  const rnd = makeRng(seed);
  const { p, worldX, worldZ, clear, height, tree } = ctx;
  const { B, D, G, C, solid } = helpers(ctx);
  const wx = worldX + lx, wz = worldZ + lz;
  if (!clear(wx, wz, 12, 12, 1.0)) return false;
  const y = height(wx, wz);

  if (r < 0.05) {
    // MANDIR: stepped shikhara, saffron flag, bell porch
    B(0xe7e0d2, lx, y + 0.5, lz, 9, 1.0, 9);
    B(0xf3ead7, lx, y + 3.0, lz, 6.2, 4.0, 6.2);
    const tiers = [[5.2, 1.6], [4.2, 1.5], [3.2, 1.5], [2.3, 1.4], [1.5, 1.3]];
    let cy = y + 5.0;
    tiers.forEach(([w, h], i) => { B(i % 2 ? 0xf59e0b : 0xfbbf24, lx, cy + h / 2, lz, w, h, w); cy += h; });
    C(p.dome, 0xf59e0b, lx, cy + 0.2, lz, 1.0, 0.9, 1.0);
    B(0x7c2d12, lx, cy + 1.7, lz, 0.1, 2.6, 0.1);
    B(0xea580c, lx + 0.45, cy + 2.4, lz, 0.9, 0.55, 0.05); // flag
    B(0x7c2d12, lx, y + 1.5, lz - 3.2, 2.0, 2.0, 0.2); // doorway
    G(0xfde68a, lx, y + 1.6, lz - 3.32, 1.2, 1.6, 0.06);
    for (const sx of [-1, 1]) B(0xe7e0d2, lx + sx * 2.2, y + 2.2, lz - 3.4, 0.5, 3.4, 0.5);
    solid(lx, lz, 4.4, 4.4, y + 13);
  } else if (r < 0.09) {
    // MASJID: cream block, green dome, two minarets
    B(0xf1ead8, lx, y + 3.0, lz, 10.5, 6.0, 9);
    B(0x15803d, lx, y + 6.2, lz, 10.8, 0.4, 9.3);
    C(p.dome, 0xf8fafc, lx, y + 6.2, lz, 6.0, 4.2, 6.0);
    for (const sx of [-1, 1]) {
      B(0xf1ead8, lx + sx * 5.4, y + 5.0, lz - 4.2, 1.1, 10, 1.1);
      C(p.dome, 0x15803d, lx + sx * 5.4, y + 10.2, lz - 4.2, 1.3, 1.2, 1.3);
      B(0x15803d, lx + sx * 5.4, y + 8.0, lz - 4.2, 1.35, 0.2, 1.35);
    }
    for (let k = -1; k <= 1; k++) B(0x0f3d2e, lx + k * 2.6, y + 1.9, lz - 4.52, 1.8, 3.4, 0.1); // arched niches
    G(0x86efac, lx, y + 6.0, lz - 4.6, 9.0, 0.16, 0.06);
    solid(lx, lz, 5.3, 4.6, y + 11);
  } else if (r < 0.16) {
    // chowk: peepal tree, chabutra, thela carts, hand-pump
    C(p.cyl, 0xd6cdb8, lx, y + 0.25, lz, 5.2, 0.5, 5.2);
    tree(wx, wz, true);
    for (let k = 0; k < 3; k++) {
      const cx = lx + (rnd() - 0.5) * 9, cz = lz + (rnd() - 0.5) * 9;
      D(0x92400e, cx, y + 0.8, cz, 1.7, 0.18, 0.9);
      D(0x44403c, cx - 0.8, y + 0.4, cz, 0.14, 0.8, 0.14);
      D(0x44403c, cx + 0.8, y + 0.4, cz, 0.14, 0.8, 0.14);
      C(p.roofPyramid, pick(rnd, M_SIGN), cx, y + 2.1, cz, 2.2, 0.7, 2.2, null, ctx.detail);
      D(0x57534e, cx, y + 1.4, cz, 0.08, 1.2, 0.08);
      D(pick(rnd, [0xef4444, 0xfacc15, 0x16a34a, 0xf97316]), cx, y + 1.0, cz, 1.2, 0.3, 0.6); // goods
    }
    return true;
  } else {
    const w = 8.6 + rnd() * 3.4, d = 8.6 + rnd() * 3.4;
    const floors = 2 + Math.floor(rnd() * 3);
    const fh = 3.3, h = floors * fh;
    const wall = pick(rnd, M_WALL);
    const trim = 0xf5efe2;
    B(0x6b655b, lx, y + 0.3, lz, w + 0.3, 0.6, d + 0.3);
    B(wall, lx, y + h / 2, lz, w, h, d);
    for (let f = 1; f < floors; f++) B(trim, lx, y + f * fh, lz, w + 0.35, 0.22, d + 0.35); // slab bands
    // ground floor shops on the -z face and the +x face
    const faces = [{ ax: 'z', s: -1, len: w }, { ax: 'x', s: 1, len: d }];
    faces.forEach((fc, fi) => {
      const bays = Math.max(2, Math.floor(fc.len / 3.2));
      const bw = fc.len / bays;
      for (let b = 0; b < bays; b++) {
        const off = -fc.len / 2 + bw * (b + 0.5);
        const open = rnd() < 0.55;
        const sign = pick(rnd, M_SIGN);
        const px = fc.ax === 'z' ? lx + off : lx + fc.s * (w / 2 + 0.08);
        const pz = fc.ax === 'z' ? lz + fc.s * (d / 2 + 0.08) : lz + off;
        const sx = fc.ax === 'z' ? bw - 0.35 : 0.1;
        const sz = fc.ax === 'z' ? 0.1 : bw - 0.35;
        if (open) {
          B(0x1c1917, px, y + 1.35, pz, sx, 2.3, sz);
          G(0xffd58a, px, y + 1.9, pz + (fc.ax === 'z' ? fc.s * 0.04 : 0), fc.ax === 'z' ? bw - 0.9 : 0.06, 0.12, fc.ax === 'z' ? 0.06 : bw - 0.9); // tube light
          D(pick(rnd, [0xef4444, 0xfacc15, 0x22c55e, 0x3b82f6, 0xf97316]), px, y + 0.95, pz, fc.ax === 'z' ? bw - 1.0 : 0.3, 0.9, fc.ax === 'z' ? 0.3 : bw - 1.0); // stock
        } else {
          B(pick(rnd, M_SHUT), px, y + 1.35, pz, sx, 2.3, sz); // rolling shutter
          D(0x1f2937, px, y + 1.35, pz, fc.ax === 'z' ? sx : 0.12, 0.06, fc.ax === 'z' ? 0.12 : sz); // shutter seam
        }
        B(sign, px, y + 2.95, pz + (fc.ax === 'z' ? fc.s * 0.1 : 0), fc.ax === 'z' ? bw - 0.15 : 0.14, 0.62, fc.ax === 'z' ? 0.14 : bw - 0.15); // signboard
        if (rnd() < 0.2) G(sign, px, y + 2.95, pz + (fc.ax === 'z' ? fc.s * 0.2 : fc.s * 0.12), fc.ax === 'z' ? bw - 0.6 : 0.04, 0.18, fc.ax === 'z' ? 0.04 : bw - 0.6);
        if (rnd() < 0.35) C(p.box, pick(rnd, [0xdc2626, 0x15803d, 0x2563eb, 0xea580c]), px, y + 2.7, pz + (fc.ax === 'z' ? fc.s * 0.6 : fc.s * 0.6) * (fc.ax === 'z' ? 1 : 0) + (fc.ax === 'x' ? fc.s * 0.6 : 0), fc.ax === 'z' ? bw - 0.2 : 1.2, 0.09, fc.ax === 'z' ? 1.2 : bw - 0.2, [fc.ax === 'z' ? -fc.s * 0.25 : 0, 0, fc.ax === 'x' ? fc.s * 0.25 : 0], ctx.detail); // striped awning
      }
    });
    // upper floors: windows with chajjas, balconies, AC units
    for (let f = 1; f < floors; f++) {
      const wy = y + f * fh + 1.6;
      const n = Math.max(2, Math.floor(w / 2.8));
      for (let k = 0; k < n; k++) {
        const x = lx - w / 2 + (w / n) * (k + 0.5);
        const lit = rnd() < 0.3;
        (lit ? G : D)(lit ? 0xfde68a : 0x1f2937, x, wy, lz - d / 2 - 0.05, 1.15, 1.35, 0.07);
        D(0xd6d3d1, x, wy + 0.85, lz - d / 2 - 0.2, 1.6, 0.08, 0.4);
        if (rnd() < 0.18) D(0xe5e7eb, x + 0.1, wy - 0.95, lz - d / 2 - 0.35, 0.7, 0.5, 0.5); // AC
      }
      const m = Math.max(2, Math.floor(d / 2.8));
      for (let k = 0; k < m; k++) {
        const z = lz - d / 2 + (d / m) * (k + 0.5);
        const lit = rnd() < 0.3;
        (lit ? G : D)(lit ? 0xfde68a : 0x1f2937, lx + w / 2 + 0.05, wy, z, 0.07, 1.35, 1.15);
      }
      if (rnd() < 0.55) { // balcony with railing and hung laundry
        const bx = lx + (rnd() - 0.5) * (w - 3);
        B(0xcbd5e1, bx, y + f * fh + 0.12, lz - d / 2 - 0.65, 2.8, 0.18, 1.3);
        D(0x57534e, bx, y + f * fh + 0.75, lz - d / 2 - 1.28, 2.8, 0.9, 0.06);
        D(pick(rnd, [0xef4444, 0x3b82f6, 0xfacc15, 0xffffff, 0xec4899]), bx + 0.5, y + f * fh + 1.2, lz - d / 2 - 1.1, 0.9, 0.7, 0.04);
        laundryLine(ctx, rnd, 'x', bx, y + f * fh + 2.35, lz - d / 2 - 1.15, 2.6, 4); // drying line under the next slab
      }
    }
    // roof: parapet, water tank (Sintex), mumty, antenna
    const top = y + h;
    B(trim, lx, top + 0.45, lz - d / 2 + 0.1, w, 0.9, 0.2);
    B(trim, lx, top + 0.45, lz + d / 2 - 0.1, w, 0.9, 0.2);
    B(trim, lx - w / 2 + 0.1, top + 0.45, lz, 0.2, 0.9, d);
    B(trim, lx + w / 2 - 0.1, top + 0.45, lz, 0.2, 0.9, d);
    if (rnd() < 0.8) {
      const tx = lx + (rnd() - 0.5) * (w - 3), tz = lz + (rnd() - 0.5) * (d - 3);
      B(0x57534e, tx, top + 0.6, tz, 1.4, 1.2, 1.4);
      C(p.cyl, 0x111827, tx, top + 1.7, tz, 1.5, 1.3, 1.5);
      C(p.dome, 0x111827, tx, top + 2.35, tz, 1.5, 0.5, 1.5);
    }
    if (rnd() < 0.6) laundryLine(ctx, rnd, 'x', lx + (rnd() - 0.5) * 2, top + 1.9, lz + d * 0.3, Math.min(w - 2, 6), 5 + Math.floor(rnd() * 3), top); // rooftop dhobi line
    if (rnd() < 0.5) B(wall, lx - w * 0.28, top + 1.2, lz + d * 0.22, 2.4, 2.4, 2.4); // staircase mumty
    if (rnd() < 0.5) {
      D(0x44403c, lx + w * 0.3, top + 1.6, lz - d * 0.2, 0.08, 1.6, 0.08);
      C(p.cyl, 0xe5e7eb, lx + w * 0.3, top + 2.6, lz - d * 0.2, 1.0, 0.08, 1.0, [0.9, 0, 0], ctx.detail); // dish
    }
    // vertical hanging signboard + street props
    D(pick(rnd, M_SIGN), lx + w / 2 + 0.45, y + 4.0, lz - d / 2 + 0.6, 0.1, 1.6, 1.0);
    // electric pole with a transformer and tangled wires
    if (rnd() < 0.6) {
      const px = lx - w / 2 - 1.0, pz = lz - d / 2 - 1.0;
      B(0x57534e, px, y + 4.2, pz, 0.2, 8.4, 0.2);
      D(0x44403c, px, y + 7.6, pz, 1.8, 0.12, 0.12);
      D(0x44403c, px, y + 7.0, pz, 1.4, 0.1, 0.1);
      if (rnd() < 0.3) D(0x6b7280, px + 0.5, y + 5.8, pz, 0.7, 0.9, 0.6);
      for (let k = 0; k < 3; k++) D(0x111827, px + 6, y + 7.5 - k * 0.3 + (rnd() - 0.5) * 0.4, pz + (rnd() - 0.5) * 0.4, 12, 0.04, 0.04, [0, 0, (rnd() - 0.5) * 0.05]);
      solid(px, pz, 0.15, 0.15, y + 8.4);
    }
    // curb-side thela cart / parked scooter / sleeping cow
    const q = rnd();
    const sx = lx + (rnd() - 0.5) * w, sz = lz - d / 2 - 2.0;
    if (q < 0.3 && ctx.smash) {
      bazaarStall(ctx, rnd, sx, y, sz, Math.PI, pick(rnd, ['thela', 'thela', 'veg', 'fruit', 'food', 'chai', 'juice']));
    } else if (q < 0.3) {
      D(0x92400e, sx, y + 0.75, sz, 1.7, 0.16, 0.9);
      D(0x44403c, sx - 0.8, y + 0.38, sz, 0.14, 0.76, 0.14);
      C(p.roofPyramid, pick(rnd, M_SIGN), sx, y + 2.0, sz, 2.2, 0.7, 2.2, null, ctx.detail);
      D(pick(rnd, [0xef4444, 0xfacc15, 0x16a34a, 0xf97316]), sx, y + 1.0, sz, 1.2, 0.3, 0.6);
    } else if (q < 0.55) {
      D(pick(rnd, [0x111827, 0xb91c1c, 0x1d4ed8]), sx, y + 0.55, sz, 0.5, 0.5, 1.7);
      D(0x111827, sx, y + 0.28, sz - 0.6, 0.16, 0.56, 0.16);
      D(0x111827, sx, y + 0.28, sz + 0.6, 0.16, 0.56, 0.16);
    } else if (q < 0.62) {
      D(0xf1f5f9, sx, y + 0.65, sz, 0.8, 0.8, 1.9);
      D(0xe2e8f0, sx, y + 1.1, sz - 1.0, 0.5, 0.5, 0.6);
    }
    solid(lx, lz, w / 2, d / 2, top + 1.2);
  }
  return true;
}

export function meerutLandmarks(ctx) {
  const { p, worldX, worldZ, height } = ctx;
  const { B, D, G, C, solid } = helpers(ctx);
  const OX = MEERUT_BOX.x + 1150, OZ = MEERUT_BOX.z - 1080; // the old market moved: classic coordinates -> this world's
  const half = 36;
  const inChunk = (wx, wz, m = 0) => Math.abs(wx - worldX) < half + m && Math.abs(wz - worldZ) < half + m;
  const at = (wx, wz) => ({ lx: wx - worldX, lz: wz - worldZ, y: height(wx, wz) });

  // GHANTAGHAR (clock tower) on a paved chowk
  if (inChunk(-1115 + OX, 1040 + OZ, 10)) {
    const { lx, lz, y } = at(-1115 + OX, 1040 + OZ);
    C(p.cyl, 0xcfc3a8, lx, y + 0.12, lz, 34, 0.24, 34);
    C(p.cyl, 0xb9ad92, lx, y + 0.3, lz, 22, 0.2, 22);
    B(0xb4533a, lx, y + 3, lz, 9, 6, 9);
    B(0xe8dcc0, lx, y + 6.15, lz, 9.6, 0.3, 9.6);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(0xe8dcc0, lx + sx * 4.2, y + 2.6, lz + sz * 4.2, 0.9, 5.4, 0.9);
    for (const s of [-1, 1]) { B(0x2b1a12, lx, y + 2.0, lz + s * 4.55, 2.6, 4.0, 0.12); B(0x2b1a12, lx + s * 4.55, y + 2.0, lz, 0.12, 4.0, 2.6); }
    B(0xc2603f, lx, y + 13, lz, 5.2, 14, 5.2);
    for (let k = 0; k < 4; k++) B(0xe8dcc0, lx, y + 7 + k * 3.4, lz, 5.6, 0.25, 5.6);
    B(0xb4533a, lx, y + 21, lz, 6.4, 4.4, 6.4);
    for (const s of [-1, 1]) {
      G(0xfff7d6, lx, y + 21, lz + s * 3.25, 3.0, 3.0, 0.1);
      G(0xfff7d6, lx + s * 3.25, y + 21, lz, 0.1, 3.0, 3.0);
      D(0x111827, lx, y + 21, lz + s * 3.34, 0.12, 2.2, 0.06);
      D(0x111827, lx + s * 3.34, y + 21, lz, 0.06, 1.6, 0.12);
    }
    B(0xe8dcc0, lx, y + 23.6, lz, 7.0, 0.5, 7.0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(0xc2603f, lx + sx * 2.4, y + 25.3, lz + sz * 2.4, 0.7, 3.0, 0.7);
    C(p.dome, 0xd97706, lx, y + 26.8, lz, 6.0, 3.2, 6.0);
    B(0x7c2d12, lx, y + 30.2, lz, 0.18, 3.6, 0.18);
    B(0xea580c, lx + 0.6, y + 31.4, lz, 1.2, 0.7, 0.05);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; G(0xffe8b0, lx + Math.cos(a) * 12, y + 0.4, lz + Math.sin(a) * 12, 0.5, 0.5, 0.5); }
    solid(lx, lz, 4.8, 4.8, y + 32);
  }
  // SURAJ KUND: stepped water tank with a small shrine
  if (inChunk(-1030 + OX, 1115 + OZ, 10)) {
    const { lx, lz, y } = at(-1030 + OX, 1115 + OZ);
    B(0xd6c7a1, lx, y + 0.3, lz, 26, 0.6, 20);
    B(0xc7b68a, lx, y + 0.55, lz, 23, 0.3, 17);
    B(0xb9a679, lx, y + 0.75, lz, 20, 0.3, 14);
    C(p.cyl, 0x2dd4bf, lx, y + 0.95, lz, 14, 0.12, 8);
    B(0xf3ead7, lx - 9, y + 2.4, lz, 4, 3.6, 4);
    C(p.roofPyramid, 0xf59e0b, lx - 9, y + 5.2, lz, 4.6, 2.4, 4.6);
    B(0xea580c, lx - 9 + 0.3, y + 7.2, lz, 0.9, 0.5, 0.05);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; G(0xffe8b0, lx + Math.cos(a) * 12.5, y + 1.0, lz + Math.sin(a) * 9.5, 0.3, 0.3, 0.3); }
    solid(lx - 9, lz, 2.2, 2.2, y + 8);
  }
  // DARGAH / JAMA MASJID style dome complex
  if (inChunk(-1260 + OX, 1040 + OZ, 12)) {
    const { lx, lz, y } = at(-1260 + OX, 1040 + OZ);
    B(0xf1ead8, lx, y + 3.4, lz, 17, 6.8, 13);
    B(0x15803d, lx, y + 7.0, lz, 17.4, 0.4, 13.4);
    C(p.dome, 0xf8fafc, lx, y + 7.0, lz, 9.5, 6.5, 9.5);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      B(0xf1ead8, lx + sx * 8.2, y + 5.5, lz + sz * 6.2, 1.3, 11, 1.3);
      B(0x15803d, lx + sx * 8.2, y + 9.0, lz + sz * 6.2, 1.6, 0.25, 1.6);
      C(p.dome, 0x15803d, lx + sx * 8.2, y + 11.2, lz + sz * 6.2, 1.6, 1.5, 1.6);
    }
    for (let k = -2; k <= 2; k++) B(0x0f3d2e, lx + k * 2.9, y + 2.0, lz - 6.55, 1.9, 3.6, 0.1);
    G(0x86efac, lx, y + 6.4, lz - 6.7, 15, 0.16, 0.06);
    solid(lx, lz, 8.5, 6.5, y + 12);
  }
  // CANTT GATE across Delhi Road (pillars only are solid)
  if (inChunk(-1015 + OX, 1075 + OZ, 14)) {
    const { lx, lz, y } = at(-1015 + OX, 1075 + OZ);
    for (const s of [-1, 1]) {
      B(0xf1ead8, lx, y + 5.5, lz + s * 11.5, 3.2, 11, 3.2);
      B(0xea580c, lx, y + 11.3, lz + s * 11.5, 3.6, 0.6, 3.6);
      C(p.dome, 0xea580c, lx, y + 11.6, lz + s * 11.5, 2.6, 2.2, 2.6);
      solid(lx, lz + s * 11.5, 1.6, 1.6, y + 12);
    }
    B(0xf1ead8, lx, y + 9.6, lz, 2.4, 1.8, 26);
    B(0x15803d, lx, y + 8.5, lz, 2.6, 0.4, 26.4);
    G(0xfde047, lx - 1.3, y + 9.6, lz, 0.1, 1.1, 20);
    G(0xfde047, lx + 1.3, y + 9.6, lz, 0.1, 1.1, 20);
  }
  // street poles + sagging wire bundles along Delhi Road and Hapur Road
  const poles = [];
  for (let x = -1290; x <= -1030; x += 36) poles.push([x + OX, 1075 + 8.8 + OZ, 1, 0]);
  for (let z = 940; z <= 1220; z += 36) poles.push([-1155 + 8.8 + OX, z + OZ, 0, 1]);
  poles.forEach(([wx, wz, ax, az]) => {
    if (!inChunk(wx, wz)) return;
    const { lx, lz, y } = at(wx, wz);
    B(0x57534e, lx, y + 4.2, lz, 0.2, 8.4, 0.2);
    D(0x44403c, lx, y + 7.7, lz, ax ? 0.12 : 1.8, 0.12, ax ? 1.8 : 0.12);
    for (let k = 0; k < 3; k++) D(0x111827, lx + ax * 18, y + 7.7 - k * 0.28, lz + az * 18, ax ? 36 : 0.04, 0.04, az ? 36 : 0.04);
    solid(lx, lz, 0.15, 0.15, y + 8.4);
  });
}

// ------------------------------------------------------------------------------------
//  CITY CLUTTER - makes every block feel lived-in: bins, benches, planters, bus shelters,
//  kiosks, cones, bikes, parked cars, street signs, vending machines.
// ------------------------------------------------------------------------------------
export function cityClutter(ctx, lx, lz, seed) {
  const rnd = makeRng(seed ^ 0x5bd1e995);
  const { p, worldX, worldZ, clear, height, tree } = ctx;
  const { B, D, G, C } = helpers(ctx);
  const count = 3 + Math.floor(rnd() * 3);
  const carCols = [0xb91c1c, 0x1d4ed8, 0xe5e7eb, 0x111827, 0x65a30d, 0xf59e0b, 0x7c3aed, 0x94a3b8];
  for (let i = 0; i < count; i++) {
    // props sit on the cell perimeter (pavement side), never in the middle of the building lot
    const side = Math.floor(rnd() * 4);
    const t = (rnd() - 0.5) * 14;
    const ox = side === 0 ? -9.2 : side === 1 ? 9.2 : t;
    const oz = side === 2 ? -9.2 : side === 3 ? 9.2 : t;
    const x = lx + ox, z = lz + oz;
    const wx = worldX + x, wz = worldZ + z;
    if (Math.abs(x) > 34 || Math.abs(z) > 34) continue;
    const kind = Math.floor(rnd() * 11);
    const big = kind === 7;
    if (!clear(wx, wz, big ? 5.4 : 1.6, big ? 2.6 : 1.6, 0.4)) continue;
    const y = height(wx, wz);
    const yaw = (side < 2 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.1;
    switch (kind) {
      case 0: // bench
        D(0x78350f, x, y + 0.5, z, 1.8, 0.1, 0.5, [0, yaw, 0]);
        D(0x78350f, x, y + 0.85, z - 0.22, 1.8, 0.5, 0.07, [0, yaw, 0]);
        D(0x334155, x - 0.8, y + 0.25, z, 0.1, 0.5, 0.5);
        D(0x334155, x + 0.8, y + 0.25, z, 0.1, 0.5, 0.5);
        break;
      case 1: // dustbin
        C(p.cyl, rnd() > 0.5 ? 0x15803d : 0x1d4ed8, x, y + 0.45, z, 0.55, 0.9, 0.55, null, ctx.detail);
        D(0x0f172a, x, y + 0.92, z, 0.6, 0.08, 0.6);
        break;
      case 2: // planter with shrub
        B(0x9a8f7c, x, y + 0.3, z, 1.8, 0.6, 1.0);
        C(p.bush, 0x15803d, x, y + 0.85, z, 1.4, 1.0, 0.8, null, ctx.detail);
        break;
      case 3: // street tree
        tree(wx, wz, true);
        break;
      case 4: // bus-stop shelter
        D(0x475569, x - 1.3, y + 1.2, z, 0.1, 2.4, 0.1);
        D(0x475569, x + 1.3, y + 1.2, z, 0.1, 2.4, 0.1);
        D(0x38bdf8, x, y + 2.45, z, 3.0, 0.1, 1.2);
        D(0x93c5fd, x, y + 1.3, z - 0.55, 2.8, 1.5, 0.05);
        G(0xfacc15, x, y + 2.0, z - 0.58, 1.0, 0.5, 0.04);
        break;
      case 5: // traffic cones
        for (let k = 0; k < 3; k++) C(p.roofPyramid, 0xf97316, x + k * 0.8, y + 0.3, z, 0.5, 0.6, 0.5, null, ctx.detail);
        break;
      case 6: // vending machine / ATM kiosk
        D(rnd() > 0.5 ? 0xdc2626 : 0x2563eb, x, y + 0.95, z, 0.9, 1.9, 0.8);
        G(0xfef3c7, x, y + 1.2, z - 0.42, 0.7, 1.0, 0.04);
        break;
      case 7: { // parked car
        const col = carCols[Math.floor(rnd() * carCols.length)];
        const along = side < 2;
        if (ctx.park && ctx.park(x, z, along ? 0 : Math.PI / 2)) break;
        const sx = along ? 2.0 : 4.4, sz = along ? 4.4 : 2.0;
        B(col, x, y + 0.6, z, sx, 0.7, sz);
        B(0x1e293b, x, y + 1.15, z, along ? 1.7 : 2.4, 0.5, along ? 2.4 : 1.7);
        B(0x0b0f16, x, y + 0.22, z, sx + 0.04, 0.3, sz - 0.9);
        break;
      }
      case 8: // street sign post
        B(0x64748b, x, y + 1.6, z, 0.1, 3.2, 0.1);
        D(rnd() > 0.5 ? 0x16a34a : 0x1d4ed8, x, y + 3.1, z, 0.9, 0.35, 0.05);
        break;
      case 9: // bicycle rack
        for (let k = 0; k < 3; k++) D(0x1f2937, x + k * 0.5, y + 0.45, z, 0.06, 0.8, 1.2);
        break;
      default: // newspaper / food kiosk
        D(0xe5e7eb, x, y + 0.7, z, 1.2, 1.4, 1.0);
        D(pick(rnd, [0xdc2626, 0xf59e0b, 0x16a34a, 0x2563eb]), x, y + 1.5, z, 1.5, 0.12, 1.3);
        break;
    }
  }
}

// ------------------------------------------------------------------------------------
//  REALISM DETAILS — the small stuff that makes a place feel lived in, per district type.
//  Everything is a cheap box/cylinder in the "detail" bucket (only drawn when the player is close).
// ------------------------------------------------------------------------------------
const URBAN = new Set(["downtown", "cyberpunk", "mall", "civic", "meerut", "slums", "monument", "alptown", "frost"]);
const NATURE = new Set(["park", "forest", "jungle", "hills", "mountains", "grove", "coast", "desert"]);

export function realismDetails(ctx, lx, lz, seed, district) {
  const rnd = makeRng(seed ^ 0x2f6e2b1);
  const { p, worldX, worldZ, clear, height } = ctx;
  const { B, D, G, C } = helpers(ctx);
  const urban = URBAN.has(district) || district === "industrial";
  const count = urban ? 4 + Math.floor(rnd() * 3) : 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < count; i++) {
    let x, z;
    if (urban) {
      const side = Math.floor(rnd() * 4), t = (rnd() - 0.5) * 15;
      x = lx + (side === 0 ? -9.6 : side === 1 ? 9.6 : t);
      z = lz + (side === 2 ? -9.6 : side === 3 ? 9.6 : t);
    } else {
      x = lx + (rnd() - 0.5) * 21;
      z = lz + (rnd() - 0.5) * 21;
    }
    if (Math.abs(x) > 34 || Math.abs(z) > 34) continue;
    const wx = worldX + x, wz = worldZ + z;
    if (!clear(wx, wz, 1.8, 1.8, 0.5)) continue;
    const y = height(wx, wz);
    const yaw = rnd() * Math.PI * 2;
    const k = Math.floor(rnd() * 12);

    if (district === "coast") {
      if (k < 4) { // beach umbrella + towel + lounger
        const col = pick(rnd, [0xef4444, 0xfacc15, 0x38bdf8, 0xf97316, 0xec4899]);
        D(0xf1f5f9, x, y + 1.1, z, 0.06, 2.2, 0.06);
        C(p.roofPyramid, col, x, y + 2.25, z, 2.4, 0.55, 2.4, null, ctx.detail);
        D(col, x + 1.4, y + 0.06, z, 0.9, 0.04, 1.8, [0, yaw, 0]);
        D(0xfde68a, x - 1.3, y + 0.25, z + 0.3, 0.8, 0.12, 1.9, [0, yaw, 0]);
      } else if (k < 6) { // lifeguard stand
        D(0xf8fafc, x, y + 1.6, z, 1.4, 0.15, 1.4);
        for (const s of [-0.6, 0.6]) D(0xf8fafc, x + s, y + 0.8, z + s, 0.1, 1.6, 0.1);
        D(0xef4444, x, y + 2.6, z, 1.6, 0.12, 1.6);
        D(0xef4444, x, y + 2.05, z - 0.7, 1.3, 0.5, 0.06);
      } else if (k < 8) { // driftwood + shells
        D(0x78716c, x, y + 0.12, z, 2.6, 0.22, 0.28, [0, yaw, 0.05]);
        D(0xfef3c7, x + 0.9, y + 0.04, z + 0.4, 0.14, 0.05, 0.14);
      } else { // beach ball + sandcastle
        C(p.bush, pick(rnd, [0xef4444, 0x3b82f6, 0xfacc15]), x, y + 0.25, z, 0.5, 0.5, 0.5, null, ctx.detail);
        D(0xe9d8a6, x + 1.2, y + 0.25, z, 0.9, 0.5, 0.9);
        D(0xe9d8a6, x + 1.2, y + 0.65, z, 0.4, 0.3, 0.4);
      }
    } else if (district === "desert") {
      if (k < 4) { // saguaro cactus
        C(p.cyl, 0x4d7c0f, x, y + 1.4, z, 0.45, 2.8, 0.45, null, ctx.detail);
        D(0x4d7c0f, x + 0.5, y + 1.5, z, 0.7, 0.3, 0.3);
        C(p.cyl, 0x4d7c0f, x + 0.8, y + 1.9, z, 0.3, 0.8, 0.3, null, ctx.detail);
      } else if (k < 8) { // rocks
        for (let q = 0; q < 3; q++) D(pick(rnd, [0xa8836a, 0x8b6f57, 0xb89478]), x + q * 0.7, y + 0.25, z + (q % 2) * 0.5, 0.8 + rnd() * 0.8, 0.5 + rnd() * 0.5, 0.7 + rnd() * 0.6, [0, rnd() * 3, 0]);
      } else { // dry bush / bones
        C(p.bush, 0xa3865a, x, y + 0.35, z, 1.2, 0.7, 1.2, null, ctx.detail);
        D(0xf5f0e1, x + 1, y + 0.05, z, 0.8, 0.08, 0.12, [0, yaw, 0]);
      }
    } else if (NATURE.has(district) && district !== "grove") { // park / forest / jungle / hills / mountains
      if (k < 3) { // boulder cluster
        for (let q = 0; q < 3; q++) D(pick(rnd, [0x78716c, 0x6b7280, 0x57534e]), x + q * 0.8, y + 0.3, z + (q % 2) * 0.6, 0.9 + rnd() * 0.9, 0.6 + rnd() * 0.6, 0.8 + rnd() * 0.7, [0, rnd() * 3, 0]);
      } else if (k < 5) { // fallen log + mushrooms
        D(0x5b4636, x, y + 0.3, z, 3.2, 0.55, 0.55, [0, yaw, 0]);
        D(0xdc2626, x + 1.2, y + 0.12, z + 0.9, 0.18, 0.1, 0.18);
        D(0xfef3c7, x + 1.2, y + 0.05, z + 0.9, 0.06, 0.1, 0.06);
      } else if (k < 8) { // wildflower patch
        for (let q = 0; q < 7; q++) {
          const fx = x + (rnd() - 0.5) * 2.2, fz = z + (rnd() - 0.5) * 2.2;
          D(0x15803d, fx, y + 0.18, fz, 0.04, 0.36, 0.04);
          D(pick(rnd, [0xfacc15, 0xf472b6, 0xffffff, 0xa78bfa, 0xfb923c]), fx, y + 0.4, fz, 0.16, 0.1, 0.16);
        }
      } else if (district === "park") { // picnic table
        D(0x92400e, x, y + 0.8, z, 2.0, 0.1, 0.9, [0, yaw, 0]);
        D(0x92400e, x, y + 0.45, z + 0.8, 2.0, 0.08, 0.35, [0, yaw, 0]);
        D(0x92400e, x, y + 0.45, z - 0.8, 2.0, 0.08, 0.35, [0, yaw, 0]);
        D(0xf8fafc, x, y + 0.86, z, 0.8, 0.02, 0.8, [0, yaw, 0]);
      } else { // fern
        C(p.bush, 0x166534, x, y + 0.4, z, 1.3, 0.8, 1.3, null, ctx.detail);
      }
    } else if (district === "grove") { // suburbia
      if (k < 3) { // mailbox
        D(0x78350f, x, y + 0.55, z, 0.1, 1.1, 0.1);
        D(0x2563eb, x, y + 1.15, z, 0.3, 0.3, 0.5);
        D(0xef4444, x + 0.18, y + 1.25, z, 0.04, 0.2, 0.04);
      } else if (k < 6) { // picket fence run
        for (let q = 0; q < 8; q++) D(0xf8fafc, x + q * 0.45, y + 0.5, z, 0.08, 1.0, 0.04, [0, yaw * 0.05, 0]);
        D(0xf8fafc, x + 1.6, y + 0.8, z, 3.7, 0.08, 0.04);
        D(0xf8fafc, x + 1.6, y + 0.3, z, 3.7, 0.08, 0.04);
      } else if (k < 8) { // flower bed + sprinkler
        B(0x7c4a2d, x, y + 0.12, z, 2.4, 0.24, 0.9);
        for (let q = 0; q < 6; q++) D(pick(rnd, [0xef4444, 0xfacc15, 0xf472b6, 0xffffff]), x - 1 + q * 0.4, y + 0.38, z + (rnd() - 0.5) * 0.5, 0.18, 0.18, 0.18);
      } else if (k < 10) { // kid's bike + ball
        D(0xef4444, x, y + 0.35, z, 1.1, 0.06, 0.06, [0, yaw, 0]);
        D(0x111827, x + 0.5, y + 0.28, z, 0.08, 0.5, 0.5, [0, yaw, 0]);
        D(0x111827, x - 0.5, y + 0.28, z, 0.08, 0.5, 0.5, [0, yaw, 0]);
        C(p.bush, 0xf97316, x + 1.4, y + 0.2, z + 0.4, 0.4, 0.4, 0.4, null, ctx.detail);
      } else { // basketball hoop on a pole
        D(0x64748b, x, y + 1.6, z, 0.14, 3.2, 0.14);
        D(0xf8fafc, x, y + 3.1, z + 0.35, 1.2, 0.8, 0.06);
        D(0xf97316, x, y + 2.75, z + 0.7, 0.5, 0.05, 0.5);
      }
    } else if (district === "industrial") {
      if (k < 4) { // stacked shipping containers
        const c1 = pick(rnd, [0xb91c1c, 0x1d4ed8, 0x15803d, 0xc2410c, 0x475569]);
        B(c1, x, y + 1.3, z, 6.0, 2.6, 2.4, [0, yaw > 3 ? 0 : Math.PI / 2, 0]);
        if (rnd() > 0.5) B(pick(rnd, [0xb91c1c, 0x1d4ed8, 0xca8a04]), x, y + 3.9, z, 6.0, 2.6, 2.4, [0, yaw > 3 ? 0 : Math.PI / 2, 0]);
      } else if (k < 7) { // oil drums
        for (let q = 0; q < 4; q++) C(p.cyl, pick(rnd, [0x1d4ed8, 0xb91c1c, 0x15803d]), x + (q % 2) * 0.7, y + 0.5, z + Math.floor(q / 2) * 0.7, 0.6, 1.0, 0.6, null, ctx.detail);
      } else if (k < 9) { // pallets with crates
        D(0xb08968, x, y + 0.1, z, 1.4, 0.18, 1.2);
        D(0x92400e, x, y + 0.6, z, 1.2, 0.8, 1.0);
      } else { // bollards + hazard stripe
        for (let q = 0; q < 3; q++) C(p.cyl, 0xfacc15, x + q * 1.2, y + 0.45, z, 0.24, 0.9, 0.24, null, ctx.detail);
      }
    } else { // URBAN street life
      switch (k) {
        case 0: // fire hydrant
          C(p.cyl, 0xdc2626, x, y + 0.4, z, 0.3, 0.8, 0.3, null, ctx.detail);
          D(0xb91c1c, x, y + 0.55, z, 0.5, 0.12, 0.14);
          break;
        case 1: // manhole + drain grate on the pavement
          C(p.cyl, 0x1f2937, x, y + 0.03, z, 0.9, 0.05, 0.9, null, ctx.detail);
          D(0x0b0f16, x + 1.6, y + 0.03, z, 0.7, 0.04, 0.4);
          break;
        case 2: // puddle (dark, a little glossy-blue)
          D(0x2b3a52, x, y + 0.02, z, 2.0 + rnd(), 0.03, 1.2 + rnd() * 0.6, [0, yaw, 0]);
          break;
        case 3: // litter + paper
          for (let q = 0; q < 6; q++) D(pick(rnd, [0xf1f5f9, 0xfde68a, 0xef4444, 0x60a5fa, 0xa3a3a3]), x + (rnd() - 0.5) * 2, y + 0.03, z + (rnd() - 0.5) * 2, 0.12 + rnd() * 0.12, 0.02, 0.1 + rnd() * 0.1, [0, rnd() * 3, 0]);
          break;
        case 4: // cafe table set with umbrella
          D(0x94a3b8, x, y + 0.7, z, 0.9, 0.06, 0.9);
          D(0x64748b, x, y + 0.35, z, 0.08, 0.7, 0.08);
          D(0x44403c, x - 0.8, y + 0.4, z, 0.45, 0.06, 0.45);
          D(0x44403c, x + 0.8, y + 0.4, z, 0.45, 0.06, 0.45);
          D(0xf8fafc, x, y + 1.7, z, 0.05, 2.0, 0.05);
          C(p.roofPyramid, pick(rnd, [0xdc2626, 0x16a34a, 0xfacc15, 0x2563eb]), x, y + 2.0, z, 2.6, 0.5, 2.6, null, ctx.detail);
          break;
        case 5: // utility pole with crossarm + transformer
          D(0x6b4423, x, y + 4.2, z, 0.22, 8.4, 0.22);
          D(0x6b4423, x, y + 7.8, z, 2.4, 0.14, 0.14, [0, yaw, 0]);
          C(p.cyl, 0x64748b, x + 0.35, y + 6.9, z, 0.5, 0.9, 0.5, null, ctx.detail);
          break;
        case 6: // dumpster + crates
          if (ctx.smash) {
            ctx.smash({ x, y, z, sx: 2.2, sy: 1.45, sz: 1.2, ry: yaw, color: 0x166534, hp: 4 });
            ctx.smash({ x: x + 1.8, y, z: z + 0.3, sx: 0.7, sy: 0.6, sz: 0.7, color: 0x92400e, hp: 1 });
          }
          break;
        case 7: // parked scooter
          D(pick(rnd, [0xef4444, 0x2563eb, 0x111827, 0xf8fafc]), x, y + 0.5, z, 0.45, 0.4, 1.5, [0, yaw, 0]);
          D(0x111827, x, y + 0.9, z + 0.5 * Math.cos(yaw), 0.6, 0.06, 0.06, [0, yaw, 0]);
          D(0x0b0f16, x, y + 0.28, z, 0.2, 0.55, 0.55, [0, yaw, 0]);
          break;
        case 8: // A-frame sandwich board
          D(0xf8fafc, x, y + 0.5, z, 0.75, 1.0, 0.06, [0.18, yaw, 0]);
          D(0x1e293b, x, y + 0.55, z, 0.6, 0.7, 0.07, [0.18, yaw, 0]);
          break;
        case 9: // phone booth / post box
          D(0xdc2626, x, y + 1.1, z, 0.9, 2.2, 0.9);
          D(0x93c5fd, x, y + 1.3, z - 0.46, 0.7, 1.4, 0.03);
          break;
        case 10: // stacked delivery boxes + hand truck
          if (ctx.smash) {
            ctx.smash({ x, y, z, sx: 0.8, sy: 0.6, sz: 0.7, color: 0xb08968, hp: 1 });
            ctx.smash({ x: x + 0.1, y: y + 0.6, z, sx: 0.6, sy: 0.4, sz: 0.55, color: 0xc9a27a, hp: 1 });
          }
          D(0x1e293b, x + 0.9, y + 0.6, z, 0.06, 1.2, 0.4);
          break;
        default: // graffiti tag + trash bags against the wall
          if (ctx.smash) {
            ctx.smash({ x, y, z, sx: 0.7, sy: 0.8, sz: 0.6, color: pick(rnd, [0x15803d, 0x111827]), hp: 1 });
            ctx.smash({ x: x + 0.7, y, z: z + 0.1, sx: 0.6, sy: 0.7, sz: 0.55, color: 0x111827, hp: 1 });
          }
          G(pick(rnd, [0xf43f5e, 0x22d3ee, 0xfacc15]), x, y + 1.6, z + 0.5, 1.6, 0.5, 0.03);
      }
    }
  }
}

// ------------------------------------------------------------------------------------
//  BOUNDARY WALLS / FENCES - compound walls, chain-link, picket fences, hedges with gates.
//  Solid (collidable) and kept clear of roads; every side has gate gaps so lanes stay walkable.
// ------------------------------------------------------------------------------------
const WALL_STYLE = {
  meerut: { h: 1.9, col: 0xe7d9b8, cap: 0x9a3412, pillar: 0xd6c39a, p: 0.55 },
  slums: { h: 2.2, col: 0x8a8f86, cap: 0x475569, pillar: 0x64748b, p: 0.5, vary: [0x9a8f7e, 0x8a6f5a, 0x7d8f8c, 0xa9714f, 0x8b93a0, 0x6f7f6a] },
  industrial: { h: 2.4, col: 0x6b7280, cap: 0x1f2937, pillar: 0x4b5563, p: 0.6, mesh: true },
  cyberpunk: { h: 1.15, col: 0x1e293b, cap: 0x22d3ee, pillar: 0x0f172a, p: 0.4, glow: true },
  desert: { h: 1.6, col: 0xd9b382, cap: 0xb98f5f, pillar: 0xc9a06c, p: 0.5 },
  grove: { h: 1.1, col: 0xf8fafc, cap: 0xe2e8f0, pillar: 0xe2e8f0, p: 0.6, picket: true },
  downtown: { h: 0.95, col: 0x166534, cap: 0x14532d, pillar: 0x14532d, p: 0.3, hedge: true },
  civic: { h: 0.95, col: 0x166534, cap: 0x14532d, pillar: 0x14532d, p: 0.35, hedge: true },
};

export function boundaryWalls(ctx, lx, lz, seed, district) {
  const st = WALL_STYLE[district];
  if (!st) return;
  const rnd = makeRng(seed ^ 0x51ed27);
  const { worldX, worldZ, clear, height } = ctx;
  const { B, G, solid } = helpers(ctx);
  const OFF = 7.7, SEG = 3.4;
  for (let side = 0; side < 4; side++) {
    if (rnd() > st.p) continue;
    const alongX = side < 2; // side 0/1: wall runs along X at z = lz -/+ OFF ; 2/3: runs along Z
    const sgn = side % 2 === 0 ? -1 : 1;
    const gate = Math.floor(rnd() * 4);
    for (let i = 0; i < 4; i++) {
      if (i === gate || (rnd() < 0.12)) continue; // gate / broken section
      const t = -SEG * 1.5 + i * SEG;
      const x = alongX ? lx + t : lx + sgn * OFF;
      const z = alongX ? lz + sgn * OFF : lz + t;
      if (Math.abs(x) > 33 || Math.abs(z) > 33) continue;
      const wx = worldX + x, wz = worldZ + z;
      const hw = alongX ? SEG * 0.5 : 0.35, hd = alongX ? 0.35 : SEG * 0.5;
      if (!clear(wx, wz, hw * 2 + 0.6, hd * 2 + 0.6, 0.5)) continue;
      const y = height(wx, wz);
      const col = st.vary ? st.vary[Math.floor(rnd() * st.vary.length)] : st.col;
      const sx = alongX ? SEG : 0.28, sz = alongX ? 0.28 : SEG;
      if (st.mesh) { // chain-link: thin low plinth + posts + fine wire panel
        B(st.pillar, x, y + 0.25, z, sx, 0.5, sz);
        B(col, x, y + st.h * 0.5 + 0.25, z, alongX ? SEG : 0.05, st.h - 0.5, alongX ? 0.05 : SEG);
        B(st.cap, x, y + st.h, z, sx, 0.1, sz);
      } else if (st.picket) {
        B(col, x, y + 0.75, z, alongX ? SEG : 0.06, 0.08, alongX ? 0.06 : SEG);
        B(col, x, y + 0.45, z, alongX ? SEG : 0.06, 0.08, alongX ? 0.06 : SEG);
        for (let k = 0; k < 6; k++) {
          const o = -SEG / 2 + (k + 0.5) * (SEG / 6);
          B(col, alongX ? x + o : x, y + 0.55, alongX ? z : z + o, 0.09, 1.1, 0.09);
        }
      } else if (st.hedge) {
        B(st.col, x, y + st.h / 2, z, sx + 0.5, st.h, sz + 0.5);
        B(0x22c55e, x, y + st.h, z, sx + 0.3, 0.2, sz + 0.3);
      } else {
        B(col, x, y + st.h / 2, z, sx, st.h, sz);
        B(st.cap, x, y + st.h + 0.06, z, sx + 0.14, 0.12, sz + 0.14);
        if (st.glow) G(st.cap, x, y + st.h - 0.12, z, sx + 0.02, 0.08, sz + 0.02);
      }
      // pillar at the start of each segment
      const px = alongX ? x - SEG / 2 : x, pz = alongX ? z : z - SEG / 2;
      B(st.pillar, px, y + st.h / 2 + 0.1, pz, 0.42, st.h + 0.2, 0.42);
      solid(x, z, hw, hd, y + st.h);
    }
  }
}

// ------------------------------------------------------------------------------------
//  PARKOUR PLAYGROUND - rooftop bridges / gaps / floating platforms, roof props, scaffold towers,
//  concrete obstacle courses and climbable rock towers + cliff faces.
//  Everything here is built from walkable-top colliders ("top" / "minY") the Parkour system reads.
// ------------------------------------------------------------------------------------
const ROOF_DISTRICTS = new Set(["downtown", "cyberpunk", "industrial", "meerut", "civic", "mall", "grove", "desert", "frost"]);
const ROCK_DISTRICTS = new Set(["mountains", "hills", "forest", "frost", "jungle", "alptown"]);

export function parkourExtras(ctx, district, cx, cz, slots) {
  const rnd = makeRng((cx * 73856093) ^ (cz * 19349663) ^ 0x7a3c19);
  const { worldX, worldZ, clear, height, colliders } = ctx;
  const { B, G, solid } = helpers(ctx);
  const slab = (x, z, hx, hz, top, thick = 0.3) => {
    colliders.push({ minX: worldX + x - hx, maxX: worldX + x + hx, minZ: worldZ + z - hz, maxZ: worldZ + z + hz, maxY: top + 0.9, top, minY: top - thick - 0.05 });
  };

  // ---------- rooftops: props, bridges, gaps, floating hop platforms ----------
  if (ROOF_DISTRICTS.has(district) && slots.length) {
    const roofs = slots.filter((s) => s.h >= 5);
    for (const s of roofs) {
      const y = s.baseY + s.h;
      const n = rnd() < 0.55 ? 1 + Math.floor(rnd() * 2) : 0;
      for (let i = 0; i < n; i++) {
        const x = s.lx + (rnd() - 0.5) * (s.w - 3.4), z = s.lz + (rnd() - 0.5) * (s.d - 3.4);
        const k = rnd();
        if (k < 0.5) { // AC unit
          B(0x9ca3af, x, y + 0.6, z, 1.8, 1.2, 1.5); B(0x374151, x, y + 1.22, z, 1.5, 0.08, 1.2);
          solid(x, z, 0.9, 0.75, y + 1.2);
        } else if (k < 0.8) { // stacked crates (vault + step)
          B(0xb45309, x, y + 0.65, z, 1.4, 1.3, 1.4); B(0x92400e, x + 1.5, y + 0.4, z + 0.3, 1.2, 0.8, 1.2);
          solid(x, z, 0.7, 0.7, y + 1.3); solid(x + 1.5, z + 0.3, 0.6, 0.6, y + 0.8);
        } else { // water tank on legs: a high perch
          B(0x57534e, x, y + 1.1, z, 2.4, 2.2, 2.4); B(0x7c2d12, x, y + 2.3, z, 2.6, 0.2, 2.6);
          solid(x, z, 1.3, 1.3, y + 2.4);
        }
      }
    }
    let made = 0;
    for (let i = 0; i < roofs.length && made < 6; i++) {
      for (let j = i + 1; j < roofs.length && made < 6; j++) {
        const a = roofs[i], b = roofs[j];
        const ya = a.baseY + a.h, yb = b.baseY + b.h;
        const lo = Math.min(ya, yb), dH = Math.abs(ya - yb);
        if (lo < 5) continue;
        const ax0 = a.lx - a.w / 2, ax1 = a.lx + a.w / 2, az0 = a.lz - a.d / 2, az1 = a.lz + a.d / 2;
        const bx0 = b.lx - b.w / 2, bx1 = b.lx + b.w / 2, bz0 = b.lz - b.d / 2, bz1 = b.lz + b.d / 2;
        const gapX = Math.max(ax0, bx0) - Math.min(ax1, bx1);
        const gapZ = Math.max(az0, bz0) - Math.min(az1, bz1);
        const ovZ = Math.min(az1, bz1) - Math.max(az0, bz0);
        const ovX = Math.min(ax1, bx1) - Math.max(ax0, bx0);
        let axis = null, gap = 0, xC = 0, zC = 0;
        if (gapX > 0.8 && gapX <= 6.5 && ovZ >= 3.5) { axis = "x"; gap = gapX; xC = (Math.min(ax1, bx1) + Math.max(ax0, bx0)) / 2; zC = (Math.max(az0, bz0) + Math.min(az1, bz1)) / 2; }
        else if (gapZ > 0.8 && gapZ <= 6.5 && ovX >= 3.5) { axis = "z"; gap = gapZ; zC = (Math.min(az1, bz1) + Math.max(az0, bz0)) / 2; xC = (Math.max(ax0, bx0) + Math.min(ax1, bx1)) / 2; }
        if (!axis) continue;
        const r = rnd();
        const len = gap + 1.4;
        const sx = axis === "x" ? len : 1.7, sz = axis === "x" ? 1.7 : len;
        if (dH <= 2.2 && r < 0.5) { // plank / pipe bridge
          B(0x6b4f2a, xC, lo - 0.15, zC, sx, 0.3, sz);
          B(0x374151, xC + (axis === "x" ? 0 : 0.85), lo + 0.45, zC + (axis === "x" ? 0.85 : 0), axis === "x" ? len : 0.06, 0.9, axis === "x" ? 0.06 : len);
          B(0x374151, xC - (axis === "x" ? 0 : 0.85), lo + 0.45, zC - (axis === "x" ? 0.85 : 0), axis === "x" ? len : 0.06, 0.9, axis === "x" ? 0.06 : len);
          slab(xC, zC, sx / 2, sz / 2, lo);
          made++;
        } else if (dH > 2.2 && dH <= 7 && gap <= 5.2 && r < 0.75) { // floating hop platform half-way up
          const ym = lo + dH * 0.5;
          B(0x9a3412, xC, ym - 0.15, zC, 2.4, 0.3, 2.4);
          B(0xfacc15, xC, ym + 0.02, zC, 2.5, 0.05, 0.2);
          slab(xC, zC, 1.2, 1.2, ym);
          made++;
        } else if (r < 0.9) { // plain jump gap: mark the take-off edges with hazard stripes
          const ex = axis === "x" ? Math.min(ax1, bx1) - 0.2 : xC, ez = axis === "x" ? zC : Math.min(az1, bz1) - 0.2;
          G(0xfacc15, ex, lo + 0.04, ez, axis === "x" ? 0.35 : 3, 0.06, axis === "x" ? 3 : 0.35);
          made++;
        }
      }
    }
  }

  // ---------- ground level: scaffold towers + obstacle courses ----------
  const urbanLike = ROOF_DISTRICTS.has(district) || district === "park";
  const tryPlace = (w, d) => {
    for (let k = 0; k < 8; k++) {
      const x = (rnd() - 0.5) * 50, z = (rnd() - 0.5) * 50;
      if (Math.abs(x) + w / 2 > 33 || Math.abs(z) + d / 2 > 33) continue;
      if (slots.some((s) => Math.abs(x - s.lx) < s.w / 2 + w / 2 + 1 && Math.abs(z - s.lz) < s.d / 2 + d / 2 + 1)) continue;
      if (!clear(worldX + x, worldZ + z, w + 2, d + 2, 1.2)) continue;
      return { x, z, y: height(worldX + x, worldZ + z) };
    }
    return null;
  };

  if (urbanLike && rnd() < (district === "park" ? 1 : 0.42)) {
    const at = tryPlace(6.4, 6.4);
    if (at) { // spiral scaffold tower: slabs at 2.8 / 5.4 / 8.0 / 10.6 m, a crate to start the climb
      const levels = [[0, 0, 2.8], [1, 0, 5.4], [1, 1, 8.0], [0, 1, 10.6]];
      const y0 = at.y, cell = 3.0;
      for (const [gx, gz, hgt] of levels) {
        const x = at.x + (gx - 0.5) * cell, z = at.z + (gz - 0.5) * cell;
        B(0x8b6b3d, x, y0 + hgt - 0.15, z, 2.7, 0.3, 2.7);
        B(0xfacc15, x, y0 + hgt + 0.02, z, 2.75, 0.05, 0.14);
        for (const [px, pz] of [[-1.25, -1.25], [1.25, -1.25], [-1.25, 1.25], [1.25, 1.25]]) B(0x4b5563, x + px, y0 + hgt / 2 - 0.2, z + pz, 0.16, hgt + 0.4, 0.16);
        B(0x4b5563, x, y0 + hgt - 0.6, z - 1.25, 2.5, 0.1, 0.1);
        slab(x, z, 1.35, 1.35, y0 + hgt);
      }
      const cxp = at.x - cell * 0.5 - 1.9, czp = at.z - cell * 0.5;
      B(0xb45309, cxp, y0 + 0.65, czp, 1.5, 1.3, 1.5);
      solid(cxp, czp, 0.75, 0.75, y0 + 1.3);
    }
  }

  const courseChance = district === "park" ? 1 : district === "grove" || district === "mall" || district === "civic" ? 0.8 : urbanLike ? 0.3 : 0;
  if (rnd() < courseChance) {
    const reps = district === "park" ? 2 : 1;
    for (let rep = 0; rep < reps; rep++) {
      const at = tryPlace(30, 11); // the real extent of the course (blocks + wall + slab), not just its centre
      if (!at) continue;
      // a line of concrete blocks with different sizes / heights and jump gaps between them
      let x = at.x - 7;
      const hs = [0.7, 1.2, 1.8, 2.5, 3.2, 2.2, 1.4];
      for (let i = 0; i < hs.length; i++) {
        const w = 1.8 + rnd() * 1.6, d = 1.8 + rnd() * 2.4, h = hs[i];
        const z = at.z + (rnd() - 0.5) * 1.2;
        x += w / 2;
        if (!clear(worldX + x, worldZ + z, w + 1.5, d + 1.5, 1.2)) { x += w / 2 + 1.2; continue; } // never a block on a road
        B(0x9ca3af, x, at.y + h / 2 - 0.1, z, w, h + 0.2, d);
        B(0xe5e7eb, x, at.y + h + 0.03, z, w + 0.1, 0.1, d + 0.1);
        solid(x, z, w / 2, d / 2, at.y + h);
        x += w / 2 + 1.2 + rnd() * 1.6;
      }
      // long low wall + a tall slab for wall-runs / climbs
      if (clear(worldX + at.x, worldZ + at.z + 4.0, 10, 1.6, 1.2)) { B(0x78716c, at.x, at.y + 0.5, at.z + 4.0, 9, 1.0, 0.5); solid(at.x, at.z + 4.0, 4.5, 0.25, at.y + 1.0); }
      if (rnd() < 0.7 && clear(worldX + at.x + 3, worldZ + at.z - 4.2, 8, 1.8, 1.2)) { B(0x6b7280, at.x + 3, at.y + 2.2, at.z - 4.2, 7, 4.4, 0.6); solid(at.x + 3, at.z - 4.2, 3.5, 0.3, at.y + 4.4); }
    }
  }

  // ---------- mountains & forests: rock towers and climbable cliff faces ----------
  if (ROCK_DISTRICTS.has(district)) {
    if (rnd() < 0.6) {
      const at = tryPlace(8, 8);
      if (at) {
        const dir = rnd() * Math.PI * 2;
        let x = at.x, z = at.z, top = at.y;
        const rock = [0x6b7280, 0x78716c, 0x57534e, 0x8b8178];
        for (let i = 0; i < 5; i++) {
          const w = 4.4 - i * 0.45, d = 3.8 - i * 0.3;
          top += 2.2 + rnd() * 0.5;
          const ground = height(worldX + x, worldZ + z);
          B(pick(rnd, rock), x, (ground - 3 + top) / 2, z, w, top - ground + 3, d, [0, rnd() * 0.4, 0]);
          B(0xa8a29e, x, top + 0.04, z, w * 0.9, 0.12, d * 0.9);
          solid(x, z, w / 2, d / 2, top);
          x += Math.cos(dir) * 2.6; z += Math.sin(dir) * 2.6;
        }
      }
    }
    if (rnd() < 0.5) {
      const at = tryPlace(8, 4);
      if (at) { // cliff slab with two jutting ledges
        const H = 11 + rnd() * 8;
        B(0x6b6258, at.x, at.y + H / 2 - 1.5, at.z, 8, H + 3, 3.4);
        B(0x8b8178, at.x, at.y + H + 0.04, at.z, 7.4, 0.12, 2.8);
        solid(at.x, at.z, 4, 1.7, at.y + H);
        for (const f of [0.38, 0.68]) {
          const yy = at.y + H * f;
          B(0x7a7065, at.x + (f < 0.5 ? -2 : 2), yy - 0.2, at.z + 2.5, 2.6, 0.4, 2.2);
          slab(at.x + (f < 0.5 ? -2 : 2), at.z + 2.5, 1.3, 1.1, yy, 0.4);
        }
      }
    }
  }
}


// ------------------------------------------------------------------------------------
//  LOT FILLER - a city block that came out empty gets a believable use: car park, pocket park, construction site,
//  street market, basketball court or a billboard plaza with a food truck.
// ------------------------------------------------------------------------------------
function parkedCar(ctx, rnd, x, y, z, yaw) {
  if (ctx.park && ctx.park(x, z, yaw)) return; // a real, drivable car is streamed in for this spot (ParkedCars)
  const { B, D, solid } = helpers(ctx);
  const col = pick(rnd, [0xb91c1c, 0x1d4ed8, 0xe5e7eb, 0x111827, 0x15803d, 0xd97706, 0x6b7280, 0x7c3aed]);
  const o = (ox, oz) => [x + ox * Math.cos(yaw) + oz * Math.sin(yaw), z - ox * Math.sin(yaw) + oz * Math.cos(yaw)];
  const rot = [0, yaw, 0];
  B(col, x, y + 0.62, z, 1.8, 0.62, 4.2, rot);
  const [cx, cz] = o(0, -0.2);
  B(0x1e293b, cx, y + 1.16, cz, 1.56, 0.52, 2.2, rot);
  B(col, cx, y + 1.46, cz, 1.62, 0.1, 2.0, rot);
  for (const sx of [-0.92, 0.92]) for (const sz of [-1.35, 1.35]) { const [wx, wz] = o(sx, sz); D(0x0b0b0d, wx, y + 0.32, wz, 0.3, 0.64, 0.64, rot); }
  const [hx, hz] = o(0, 2.12); D(0xfde68a, hx, y + 0.7, hz, 1.4, 0.14, 0.05, rot);
  const [tx, tz] = o(0, -2.12); D(0xb91c1c, tx, y + 0.7, tz, 1.4, 0.14, 0.05, rot);
  const half = Math.abs(Math.cos(yaw)) > 0.7 ? [0.95, 2.15] : [2.15, 0.95];
  solid(x, z, half[0], half[1], y + 1.6);
}

export function lotFiller(ctx, lx, lz, seed) {
  const rnd = makeRng(seed ^ 0x51f15e);
  const { p, worldX, worldZ, height } = ctx;
  const { B, D, G, C, solid } = helpers(ctx);
  const y = height(worldX + lx, worldZ + lz);
  const kind = Math.floor(rnd() * 6);

  if (kind === 0) { // car park
    B(0x2b2f36, lx, y + 0.05, lz, 15, 0.1, 15);
    for (const rz of [-4.4, 4.4]) {
      for (let i = -3; i <= 3; i++) {
        D(0xe5e7eb, lx + i * 2.2 - 1.1, y + 0.12, lz + rz, 0.1, 0.02, 4.4);
        if (i < 3 && i > -3 && rnd() < 0.62) parkedCar(ctx, rnd, lx + i * 2.2, y + 0.1, lz + rz, rz < 0 ? 0 : Math.PI);
      }
    }
    D(0xf8fafc, lx, y + 0.12, lz, 12, 0.02, 0.12, [0, 0, 0]);
    B(0x475569, lx + 7.2, y + 3.2, lz - 7.2, 0.22, 6.4, 0.22);
    G(0xfff1b8, lx + 7.2, y + 6.4, lz - 7.2, 0.7, 0.18, 0.7);
    B(0x1d4ed8, lx - 6.8, y + 1.4, lz, 0.2, 2.8, 2.2); // P sign
    G(0xf8fafc, lx - 6.68, y + 2.2, lz, 0.05, 1.0, 1.0);
    solid(lx + 7.2, lz - 7.2, 0.2, 0.2, y + 6.4);
  } else if (kind === 1) { // pocket park
    B(0x3f7d3a, lx, y + 0.06, lz, 15, 0.12, 15);
    B(0xcbbd9d, lx, y + 0.1, lz, 2.0, 0.12, 15);
    B(0xcbbd9d, lx, y + 0.1, lz, 15, 0.12, 2.0);
    for (const [tx, tz] of [[-4.6, -4.6], [4.6, -4.6], [-4.6, 4.6], [4.8, 5.0]]) if (ctx.tree) ctx.tree(lx + tx, lz + tz, false);
    for (const [bx, bz, r] of [[-1.9, 0, 0], [1.9, 0, 0], [0, -1.9, 1]]) {
      D(0x92400e, bx + lx, y + 0.5, bz + lz, r ? 0.5 : 0.6, 0.1, r ? 1.6 : 0.6);
      D(0x44403c, bx + lx, y + 0.25, bz + lz, r ? 0.45 : 0.55, 0.5, r ? 1.5 : 0.55);
    }
    for (let k = 0; k < 8; k++) D(pick(rnd, [0xef4444, 0xfacc15, 0xf472b6, 0xffffff]), lx + (rnd() - 0.5) * 12, y + 0.22, lz + 5.6 + (rnd() - 0.5), 0.22, 0.22, 0.22);
    B(0x475569, lx + 1.2, y + 2.0, lz + 1.2, 0.14, 4.0, 0.14); G(0xfff1b8, lx + 1.2, y + 4.1, lz + 1.2, 0.5, 0.16, 0.5);
    ctx.activity?.('park_workout', lx - 3.2, lz + 2.8, Math.PI / 2, 'workout');
    ctx.activity?.('crowd_gather', lx + 3.2, lz - 2.8, -Math.PI / 2, 'social_talk');
  } else if (kind === 2) { // construction site
    B(0x6b5b45, lx, y + 0.04, lz, 15, 0.08, 15);
    for (const sg of [-1, 1]) {
      B(0x9ca3af, lx, y + 1.0, lz + sg * 7.2, sg < 0 ? 15 : 9, 2.0, 0.1);
      B(0xf59e0b, lx, y + 1.9, lz + sg * 7.2, sg < 0 ? 15 : 9, 0.14, 0.12);
      B(0x9ca3af, lx + sg * 7.2, y + 1.0, lz, 0.1, 2.0, 15);
      B(0xf59e0b, lx + sg * 7.2, y + 1.9, lz, 0.12, 0.14, 15);
      solid(lx, lz + sg * 7.2, sg < 0 ? 7.5 : 4.5, 0.15, y + 2.0);
      solid(lx + sg * 7.2, lz, 0.15, 7.5, y + 2.0);
    }
    B(0x44403c, lx, y + 0.1, lz + 1.0, 7, 0.2, 5); // slab / foundation
    for (const [fx, fz] of [[-3, -1.4], [3, -1.4], [-3, 3.4], [3, 3.4]]) B(0x9ca3af, lx + fx, y + 2.1, lz + fz, 0.4, 4.0, 0.4); // columns
    B(0x9ca3af, lx, y + 4.2, lz + 1.0, 7, 0.3, 5.2);
    B(pick(rnd, [0x2563eb, 0xdc2626, 0x15803d]), lx - 4.6, y + 1.3, lz - 5.2, 5.8, 2.6, 2.4); solid(lx - 4.6, lz - 5.2, 2.9, 1.2, y + 2.6);
    B(0xd6c08a, lx + 5.0, y + 0.8, lz - 4.6, 3.0, 1.6, 3.0);
    for (let k = 0; k < 6; k++) { B(0xf97316, lx - 6 + k * 1.2, y + 0.4, lz + 6.4, 0.5, 0.8, 0.12); G(0xfbbf24, lx - 6 + k * 1.2, y + 0.9, lz + 6.4, 0.14, 0.14, 0.14); }
    B(0xfacc15, lx + 5.6, y + 7, lz + 5.4, 0.7, 14, 0.7); solid(lx + 5.6, lz + 5.4, 0.5, 0.5, y + 14); // tower crane
    B(0xfacc15, lx + 1, y + 14.4, lz + 5.4, 15, 0.6, 0.6);
    B(0x44403c, lx + 7.6, y + 13.6, lz + 5.4, 2.2, 1.6, 1.4);
    D(0x111827, lx - 3.5, y + 10.5, lz + 5.4, 0.04, 7.5, 0.04);
    B(0xa16207, lx - 3.5, y + 6.6, lz + 5.4, 1.2, 0.5, 1.2); // hanging load
  } else if (kind === 3) { // bazaar: two rows of stalls facing a walkway, thela carts at the ends
    B(0x4b5563, lx, y + 0.04, lz, 15, 0.08, 15);
    const kinds = ['veg', 'fruit', 'food', 'chai', 'veg', 'fruit'];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      const k = kinds[(i * 2 + j + Math.floor(rnd() * 3)) % kinds.length];
      bazaarStall(ctx, rnd, lx - 4.6 + i * 4.6, y + 0.1, lz - 4.2 + j * 8.4, j === 0 ? Math.PI : 0, k);
    }
    bazaarStall(ctx, rnd, lx - 6.4, y + 0.1, lz, Math.PI / 2, 'thela');
    bazaarStall(ctx, rnd, lx + 6.4, y + 0.1, lz, -Math.PI / 2, rnd() < 0.5 ? 'juice' : 'thela');
  } else if (kind === 4) { // basketball court
    B(0x1d4ed8, lx, y + 0.05, lz, 12, 0.1, 16);
    B(0xb91c1c, lx, y + 0.08, lz, 12, 0.1, 3.6);
    D(0xf8fafc, lx, y + 0.14, lz, 11.6, 0.02, 0.12); D(0xf8fafc, lx, y + 0.14, lz - 7.6, 11.6, 0.02, 0.12); D(0xf8fafc, lx, y + 0.14, lz + 7.6, 11.6, 0.02, 0.12);
    D(0xf8fafc, lx - 5.8, y + 0.14, lz, 0.12, 0.02, 15.2); D(0xf8fafc, lx + 5.8, y + 0.14, lz, 0.12, 0.02, 15.2);
    for (const sg of [-1, 1]) {
      B(0x64748b, lx, y + 1.7, lz + sg * 8.1, 0.16, 3.4, 0.16);
      B(0xf8fafc, lx, y + 3.2, lz + sg * 7.8, 1.8, 1.1, 0.07);
      D(0xf97316, lx, y + 2.85, lz + sg * 7.45, 0.5, 0.05, 0.5);
      solid(lx, lz + sg * 8.1, 0.15, 0.15, y + 3.4);
    }
    B(0x9ca3af, lx, y + 1.4, lz - 8.4, 12.4, 2.8, 0.08);
    ctx.activity?.('park_workout', lx - 2, lz + 1, 0, 'workout');
    ctx.activity?.('crowd_gather', lx + 3, lz - 1, Math.PI, 'social_talk');
  } else { // billboard plaza + food truck
    B(0x3b4048, lx, y + 0.04, lz, 15, 0.08, 15);
    for (const px of [-3, 3]) B(0x475569, lx + px, y + 4.2, lz - 6.8, 0.4, 8.4, 0.4);
    B(0x111827, lx, y + 8.6, lz - 6.8, 9.2, 4.2, 0.3);
    G(pick(rnd, [0x38bdf8, 0xf43f5e, 0xfacc15, 0x4ade80, 0xc084fc]), lx, y + 8.6, lz - 6.62, 8.6, 3.6, 0.1);
    solid(lx - 3, lz - 6.8, 0.25, 0.25, y + 8.4); solid(lx + 3, lz - 6.8, 0.25, 0.25, y + 8.4);
    const tc = pick(rnd, [0xf97316, 0x0ea5e9, 0xe11d74, 0x84cc16]);
    B(tc, lx + 1, y + 1.5, lz + 2, 5.0, 2.4, 2.2); B(0xe5e7eb, lx + 1, y + 2.9, lz + 2, 4.6, 0.4, 2.0);
    G(0xfde68a, lx + 1, y + 1.7, lz + 0.88, 2.2, 0.9, 0.06);
    B(0xdc2626, lx + 1, y + 2.4, lz + 0.4, 2.8, 0.1, 1.2, [0.3, 0, 0]);
    for (const wx of [-1.4, 2.4]) D(0x0b0b0d, lx + wx, y + 0.45, lz + 2, 0.4, 0.9, 0.9);
    solid(lx + 1, lz + 2, 2.5, 1.1, y + 3.1);
    for (const [px, pz] of [[-5, 4], [5, 5], [-5, -3]]) { B(0x7c4a2d, lx + px, y + 0.4, lz + pz, 1.4, 0.8, 1.4); D(0x15803d, lx + px, y + 1.1, lz + pz, 1.0, 0.9, 1.0); }
    ctx.activity?.('market_buy', lx + 1, lz - 0.1, Math.PI, 'vend_buy');
    ctx.activity?.('crowd_gather', lx - 2.5, lz + 0.6, -Math.PI * 0.3, 'social_talk');
  }
}


// 8 x 8 m versions for gaps squeezed between roads
export function miniLot(ctx, lx, lz, seed) {
  const rnd = makeRng(seed ^ 0x7a3c19);
  const { worldX, worldZ, height } = ctx;
  const { B, D, G, solid } = helpers(ctx);
  const y = height(worldX + lx, worldZ + lz);
  const kind = Math.floor(rnd() * 5);
  if (kind === 0) { // tiny park
    B(0x3f7d3a, lx, y + 0.06, lz, 8, 0.12, 8);
    if (ctx.tree) { ctx.tree(lx - 2, lz - 2, false); ctx.tree(lx + 2.2, lz + 1.8, false); }
    D(0x92400e, lx + 1.6, y + 0.5, lz - 2.2, 1.6, 0.1, 0.5); D(0x44403c, lx + 1.6, y + 0.25, lz - 2.2, 1.5, 0.5, 0.45);
    B(0x475569, lx - 3.4, y + 2.0, lz + 3.4, 0.14, 4.0, 0.14); G(0xfff1b8, lx - 3.4, y + 4.1, lz + 3.4, 0.5, 0.16, 0.5);
    ctx.activity?.('crowd_gather', lx, lz + 0.5, Math.PI, 'social_talk');
  } else if (kind === 1) { // food truck
    B(0x3b4048, lx, y + 0.04, lz, 8, 0.08, 8);
    const tc = pick(rnd, [0xf97316, 0x0ea5e9, 0xe11d74, 0x84cc16]);
    B(tc, lx, y + 1.5, lz + 1.4, 5.0, 2.4, 2.2); B(0xe5e7eb, lx, y + 2.9, lz + 1.4, 4.6, 0.4, 2.0);
    G(0xfde68a, lx, y + 1.7, lz + 0.28, 2.2, 0.9, 0.06); B(0xdc2626, lx, y + 2.4, lz - 0.2, 2.8, 0.1, 1.2, [0.3, 0, 0]);
    for (const wx of [-1.7, 1.7]) D(0x0b0b0d, lx + wx, y + 0.45, lz + 1.4, 0.4, 0.9, 0.9);
    solid(lx, lz + 1.4, 2.5, 1.1, y + 3.1);
    ctx.activity?.('market_buy', lx, lz - 0.6, Math.PI, 'vend_buy');
  } else if (kind === 2) { // two bazaar stalls and a thela
    B(0x4b5563, lx, y + 0.04, lz, 8, 0.08, 8);
    bazaarStall(ctx, rnd, lx - 2.0, y + 0.1, lz - 1.6, Math.PI, pick(rnd, ['veg', 'fruit', 'food', 'chai']));
    bazaarStall(ctx, rnd, lx + 2.0, y + 0.1, lz - 1.6, Math.PI, pick(rnd, ['veg', 'fruit', 'food', 'chai']));
    bazaarStall(ctx, rnd, lx, y + 0.1, lz + 2.6, 0, rnd() < 0.5 ? 'thela' : 'juice');
  } else if (kind === 3) { // three parked cars
    B(0x2b2f36, lx, y + 0.05, lz, 8, 0.1, 8);
    for (let i = -1; i <= 1; i++) { D(0xe5e7eb, lx + i * 2.4 - 1.2, y + 0.12, lz, 0.1, 0.02, 4.8); if (i > -1 || rnd() < 0.7) parkedCar(ctx, rnd, lx + i * 2.4, y + 0.1, lz, rnd() < 0.5 ? 0 : Math.PI); }
  } else { // skips and material stacks behind a hoarding
    B(0x6b5b45, lx, y + 0.04, lz, 8, 0.08, 8);
    B(pick(rnd, [0x2563eb, 0xdc2626, 0x15803d]), lx - 1.5, y + 1.3, lz - 1.5, 5.0, 2.6, 2.2); solid(lx - 1.5, lz - 1.5, 2.5, 1.1, y + 2.6);
    B(0xd6c08a, lx + 2.4, y + 0.8, lz + 2.2, 2.6, 1.6, 2.4);
    for (let k = 0; k < 4; k++) { B(0xf97316, lx - 3 + k * 1.5, y + 0.4, lz + 3.6, 0.5, 0.8, 0.12); G(0xfbbf24, lx - 3 + k * 1.5, y + 0.9, lz + 3.6, 0.14, 0.14, 0.14); }
  }
}


// ------------------------------------------------------------------------------------
//  BAZAAR STALLS - vegetable / fruit tables, food and chai stalls, thela carts, juice carts. Every piece is a SmashProps item
//  (grouped: when the frame breaks the whole stall collapses), so a car driven through the market wrecks it.
//  r = facing (0: customers on the -z side, vendor behind on +z). Returns false when the chunk has no SmashProps.
// ------------------------------------------------------------------------------------
let _stallId = 0;
const VEG = [0xdc2626, 0x65a30d, 0xf97316, 0xa16207, 0x9333ea, 0x16a34a, 0xfacc15, 0xb91c1c, 0xfb923c, 0x84cc16];
export function bazaarStall(ctx, rnd, x, y, z, r, kind, people = true) {
  if (!ctx.smash) return false;
  const gid = ++_stallId;
  const cs = Math.cos(r), sn = Math.sin(r);
  const W = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const put = (lx, lz, w, h, d, color, o = {}) => {
    const [wx, wz] = W(lx, lz);
    ctx.smash({ x: wx, y: y + (o.dy || 0), z: wz, sx: w, sy: h, sz: d, ry: r + (o.rot || 0), rx: o.rx || 0, color, hp: o.hp ?? 1, core: !!o.core, grp: gid });
  };
  const tarp = pick(rnd, [0xdc2626, 0x0284c7, 0x16a34a, 0xd97706, 0xfacc15, 0xec4899, 0xf8fafc]);
  const wood = pick(rnd, [0x78350f, 0x92400e, 0x6b4423]);
  const goods = (n, w0, dy, zs = 0.5) => { // crates of produce along a table
    const cols = [pick(rnd, VEG), pick(rnd, VEG), pick(rnd, VEG)];
    for (let k = 0; k < n; k++) {
      const c = cols[k % 3], lx = -w0 + (k + 0.5) * ((w0 * 2) / n);
      put(lx, (k % 2 ? 0.2 : -0.2) * zs, (w0 * 2) / n - 0.06, 0.22, 0.46, 0x92400e, { dy: 0.8 });
      put(lx, (k % 2 ? 0.2 : -0.2) * zs, (w0 * 2) / n - 0.14, 0.2, 0.38, c, { dy: 1.0 });
      if (rnd() < 0.6) put(lx, (k % 2 ? 0.2 : -0.2) * zs, (w0 * 2) / n - 0.3, 0.16, 0.26, c, { dy: 1.2 });
    }
  };
  let vend = [0, 0.95], cust = [[-0.5, -1.25], [0.6, -1.25]];
  if (kind === 'veg' || kind === 'fruit') {
    put(0, 0, 2.6, 0.8, 1.1, wood, { hp: 2, core: true });
    for (const px of [-1.3, 1.3]) for (const pz of [-0.55, 0.55]) put(px, pz, 0.08, 2.3, 0.08, 0x57534e, { core: true });
    put(0, 0, 3.1, 0.1, 1.9, tarp, { dy: 2.3, rx: 0.12, core: true });
    goods(5, 1.15, 0.8);
    put(1.05, 0.5, 0.35, 0.28, 0.3, 0x6b7280, { dy: 0.8 }); // weighing scale
    put(0, -0.6, 1.6, 0.34, 0.05, 0xf8fafc, { dy: 1.95 }); // price board
  } else if (kind === 'food' || kind === 'chai') {
    put(0, 0, 3.0, 0.9, 1.2, pick(rnd, [0x7c2d12, 0x1d4ed8, 0x166534]), { hp: 2, core: true });
    for (const px of [-1.5, 1.5]) for (const pz of [-0.6, 0.6]) put(px, pz, 0.08, 2.4, 0.08, 0x57534e, { core: true });
    put(0, 0, 3.4, 0.1, 2.0, tarp, { dy: 2.4, rx: 0.1, core: true });
    if (kind === 'food') {
      put(-0.75, -0.05, 1.3, 0.55, 0.9, 0xbfe3f0, { dy: 0.9 }); // glass case
      for (let k = 0; k < 4; k++) put(-1.15 + k * 0.38, -0.05, 0.3, 0.22, 0.5, pick(rnd, [0xf59e0b, 0xb45309, 0xd97706]), { dy: 0.95 }); // samosa / jalebi trays
      put(0.7, 0.05, 0.85, 0.22, 0.85, 0x111827, { dy: 0.9 }); // kadhai
      put(0.7, 0.05, 0.7, 0.05, 0.7, 0xca8a04, { dy: 1.12 });
    } else {
      put(-0.6, 0, 0.5, 0.55, 0.5, 0x9ca3af, { dy: 0.9 }); // kettle
      for (let k = 0; k < 4; k++) put(0.1 + k * 0.28, 0.1, 0.16, 0.18, 0.16, 0xf8fafc, { dy: 0.9 }); // cups
      put(1.0, 0.2, 0.55, 0.28, 0.55, 0x111827, { dy: 0.9 }); // stove
    }
    put(1.4, 0.5, 0.42, 0.85, 0.42, 0xdc2626, { hp: 1 }); // gas cylinder
    put(0, -0.64, 1.9, 0.5, 0.05, 0x111827, { dy: 1.75 }); // menu board
    for (const sx of [-1.0, 0.2, 1.1]) put(sx, -1.55, 0.42, 0.4, 0.42, pick(rnd, [0xdc2626, 0x2563eb, 0xfacc15]), { hp: 1 }); // plastic stools
    cust = [[-0.9, -1.15], [0.4, -1.15]];
  } else if (kind === 'thela') {
    const bc = pick(rnd, [0x0f766e, 0x1d4ed8, 0x166534, 0x92400e]);
    put(0, 0, 0.95, 0.5, 1.9, bc, { dy: 0.55, hp: 2, core: true });
    for (const sx of [-0.55, 0.55]) put(sx, 0.05, 0.1, 0.7, 0.7, 0x111827, { dy: 0, core: true }); // wheels
    put(0, 1.55, 0.08, 0.08, 1.2, wood, { dy: 0.8 }); // handle
    const c1 = pick(rnd, VEG), c2 = pick(rnd, VEG);
    put(0, 0, 0.85, 0.32, 1.7, c1, { dy: 1.05 });
    put(0, -0.1, 0.6, 0.26, 1.2, c2, { dy: 1.37 });
    put(0.35, 0.4, 0.06, 1.6, 0.06, 0x57534e, { dy: 1.05, core: true }); // umbrella
    put(0.35, 0.4, 2.2, 0.08, 2.2, tarp, { dy: 2.55, rot: 0.78, core: true });
    vend = [0.1, 1.7]; cust = [[0.2, -1.3]];
  } else { // juice / sugarcane cart
    put(0, 0, 1.4, 0.9, 0.8, 0x9ca3af, { hp: 2, core: true });
    put(0, 0, 0.9, 0.5, 0.5, 0x4d7c0f, { dy: 0.9 });
    for (const sx of [-0.6, 0.6]) put(sx, 0.2, 0.12, 1.5, 0.12, 0x65a30d, { dy: 0, rx: sx * 0.2 });
    for (const sx of [-1.0, 1.0]) put(sx, 0, 0.08, 2.3, 0.08, 0x57534e, { core: true });
    put(0, 0, 2.6, 0.1, 1.7, tarp, { dy: 2.3, rx: 0.1, core: true });
    put(0.45, -0.2, 0.25, 0.3, 0.25, 0xfef3c7, { dy: 0.9 });
    vend = [0, 0.95]; cust = [[0, -1.2]];
  }
  if (people) {
    ctx.activity?.('market_sell', ...W(...vend).map((v, i) => v), r, 'vend_sell');
    if (rnd() < 0.85) { const [a, b] = W(...cust[0]); ctx.activity?.('market_buy', a, b, r + Math.PI, 'vend_buy'); }
    if (cust[1] && rnd() < 0.55) { const [a, b] = W(...cust[1]); ctx.activity?.('market_buy', a, b, r + Math.PI, 'vend_buy'); }
  }
  return true;
}
