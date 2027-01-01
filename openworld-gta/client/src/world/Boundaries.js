// Half extents in metres. A pair of short walls turns each corner, leaving
// the middle of all four sides open, including the approach to a shop door.
// [height, masonry, coping, metalwork (optional), maximum corners per plot]
const styles = {
  park:       [1.04, 0xb5a991, 0xe1d6bb, 0x2a463c, 4],
  civic:      [1.37, 0xb1aba1, 0xe1dcce, 0x263546, 4],
  police:     [1.48, 0xc4b8a4, 0x364d68, 0x243343, 4],
  meerut:     [1.08, 0xab5338, 0xe4cca3, 0x41382f, 4],
  grove:      [1.23, 0xd2c3a5, 0x967862, 0x3f443f, 3],
  hills:      [1.16, 0xbfae93, 0x82664c, 0x39332c, 3],
  downtown:   [0.93, 0x918d87, 0xc3c2bd, 0x32393d, 2],
  mall:       [0.91, 0xaaa49e, 0xe2d7c2, 0x354350, 2],
  cyberpunk:  [1.12, 0x384554, 0x53818a, 0x232c39, 2],
  industrial: [2.03, 0x838580, 0x555b5a, 0x34393a, 4],
  slums:      [1.31, 0x995d47, 0x857468, null, 3],
  desert:     [1.54, 0xd0ac79, 0xa07750, null, 3],
};

export function* buildBoundaries(ctx, lots, spots, clearings = []) {
  const { worldX, worldZ, colliders, height, arch, detail, clear, p } = ctx;
  const reserved = [...ctx.parkingBounds, ...clearings];
  for (const { x, z } of spots) reserved.push({ minX:x-1, maxX:x+1, minZ:z-1, maxZ:z+1 });
  const box = (color, x, y, z, w, h, d, list = arch) =>
    list.push({ geo: p.box, color, pos: [x, y, z], scale: [w, h, d] });

  // Check the entire run after buildings and outdoor props have been placed.
  // No stair-stepping across steep hills, shop fronts, or parked vehicles.
  function free(x, z, hx, hz, y) {
    const wx = worldX + x, wz = worldZ + z;
    if (Math.abs(x) + hx > 35.8 || Math.abs(z) + hz > 35.8) return false;
    const overlaps = (b, pad) => wx + hx + pad > b.minX && wx - hx - pad < b.maxX &&
      wz + hz + pad > b.minZ && wz - hz - pad < b.maxZ;
    if (reserved.some(b => overlaps(b, 0.78))) return false;
    for (const b of colliders) {
      if (b.minY > y + 2.4 || b.maxY < y + 0.22) continue;
      if (overlaps(b, b.boundary ? 0.35 : 0.62)) return false;
    }
    if (!clear(wx, wz, hx * 2, hz * 2, 0.95)) return false;
    const rise = (dx, dz) => Math.abs(height(wx + dx, wz + dz) - y);
    return rise(hx, hz) < 0.21 && rise(-hx, -hz) < 0.21 && rise(0, 0) < 0.21;
  }

  let runs = 0;
  for (const lot of lots) {
    const { x, z, style, hx = 7.45, hz = 7.45, gap = 5, seed = 0, base, openSouth } = lot;
    if (!Object.hasOwn(styles, style)) continue;
    yield;
    const [h, stone, cap, iron, limit] = styles[style];
    let built = 0;
    for (let k = 0; k < 4 && built < limit; k++) {
      // Visit opposite corners first to avoid favouring one side of the map.
      const i = [0, 3, 1, 2][k] ^ (seed & 3);
      const sx = i & 1 ? 1 : -1, sz = i & 2 ? 1 : -1;
      const cx = x + sx * hx, cz = z + sz * hz;
      const y = height(worldX + cx, worldZ + cz);
      if (y < -0.25) continue;
      const dx = hx - gap / 2 - 0.22, dz = hz - gap / 2 - 0.22;
      const a = cx - sx * dx / 2, b = cz - sz * dz / 2;
      const across = !(openSouth && sz > 0) && free(a, cz, dx / 2 + 0.22, 0.22, y);
      const along = free(cx, b, 0.22, dz / 2 + 0.22, y);
      if (!across && !along) continue;
      const floor = base ?? y, top = floor + h, bottom = Math.min(y - 0.24, floor - 0.1);
      function pier(px, pz) {
        box(stone, px, (top + bottom - 0.08) / 2, pz, 0.36, top - bottom - 0.08, 0.36);
        box(cap, px, top - 0.04, pz, 0.44, 0.08, 0.44);
      }
      function panel(px, pz, length, alongX) {
        // Break long park railings into supported bays without extra colliders.
        const bays = Math.ceil(length / 5.4);
        for (let j = 0; j < bays; j++) {
          const off = ((j + 0.5) / bays - 0.5) * length;
          const bx = px + (alongX ? off : 0), bz = pz + (alongX ? 0 : off);
          const size = length / bays;
          if (j) pier(bx - (alongX ? size / 2 : 0), bz - (alongX ? 0 : size / 2));
          bay(bx, bz, size, alongX);
        }
        const w = alongX ? length / 2 + 0.22 : 0.22, d = alongX ? 0.22 : length / 2 + 0.22;
        colliders.push({ minX: worldX + px - w, maxX: worldX + px + w,
          minZ: worldZ + pz - d, maxZ: worldZ + pz + d, top, maxY: top, boundary: style });
        runs++;
      }
      function bay(px, pz, length, alongX) {
        const span = length - 0.36;
        const band = (col, lo, hi, w) => box(col, px, (lo + hi) / 2, pz,
          alongX ? span : w, hi - lo, alongX ? w : span);
        const sill = iron ? floor + h * (style === 'industrial' ? 0.62 : 0.44) : top;
        band(stone, bottom, sill - 0.08, 0.24);
        band(cap, sill - 0.08, sill, 0.31);
        if (iron) {
          band(iron, sill + 0.04, sill + 0.09, 0.066);
          band(iron, top - 0.12, top - 0.055, 0.085);
          const bars = Math.ceil(span / (style === 'industrial' ? 0.44 : 0.32));
          for (let j = 1; j < bars; j++) {
            const off = (j / bars - 0.5) * span;
            box(iron, px + (alongX ? off : 0), (sill + top - 0.1) / 2, pz + (alongX ? 0 : off),
              0.043, top - sill - 0.1, 0.043, detail);
          }
        }
      }
      pier(cx, cz);
      if (across) { pier(cx - sx * dx, cz); panel(a, cz, dx, true); }
      if (along) { pier(cx, cz - sz * dz); panel(cx, b, dz, false); }
      built++;
    }
    lot.fenced = built > 0;
  }
  return runs;
}
