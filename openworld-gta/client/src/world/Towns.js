// =====================================================================================
//  THEMED TOWNS — six planned 3x3-chunk (216 m) towns, each with its own architecture:
//   Santorini cliff town · Dusty Gulch (Old West) · Toscana hill town · Valhalla Viking village
//   · Sakura (Japanese) town · Marrakesh souk.
//  Every chunk of a town gets a cross-street grid, 4 building plots and theme props; the centre
//  chunk is the plaza with the landmark. All geometry is merged coloured parts + box colliders
//  with walkable tops (rooftops / terraces / water towers are part of the parkour playground).
// =====================================================================================
import { makeRng } from "./DistrictBuilders";
import { TOWNS, getTown } from "./Terrain";

const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];

// ---- plot-local drawing context: yaw is a multiple of 90deg, +z is the building FRONT -------------
function makeQ(ctx, cx0, cz0, y, yaw) {
  const { p, arch, detail, glow, colliders, worldX, worldZ } = ctx;
  const k = ((yaw % 4) + 4) % 4;
  const c = [1, 0, -1, 0][k], s = [0, 1, 0, -1][k];
  const rot = (ox, oz) => [cx0 + ox * c + oz * s, cz0 - ox * s + oz * c];
  const swap = k % 2 === 1;
  const ang = k * Math.PI / 2;
  const Q = {
    y,
    pos: rot,
    b: (col, ox, oy, oz, sx, sy, sz, tilt = 0) => {
      const [x, z] = rot(ox, oz);
      arch.push({ geo: p.box, color: col, pos: [x, y + oy, z], scale: [sx, sy, sz], rot: [0, ang, tilt] });
    },
    d: (col, ox, oy, oz, sx, sy, sz) => {
      const [x, z] = rot(ox, oz);
      detail.push({ geo: p.box, color: col, pos: [x, y + oy, z], scale: [sx, sy, sz], rot: [0, ang, 0] });
    },
    g: (col, ox, oy, oz, sx, sy, sz) => {
      const [x, z] = rot(ox, oz);
      glow.push({ geo: p.box, color: col, pos: [x, y + oy, z], scale: [sx, sy, sz], rot: [0, ang, 0] });
    },
    cyl: (col, ox, oy, oz, d, h) => {
      const [x, z] = rot(ox, oz);
      arch.push({ geo: p.cyl, color: col, pos: [x, y + oy, z], scale: [d, h, d] });
    },
    pyr: (col, ox, oy, oz, sx, sy, sz) => {
      const [x, z] = rot(ox, oz);
      arch.push({ geo: p.roofPyramid, color: col, pos: [x, y + oy, z], scale: [sx, sy, sz], rot: [0, ang, 0] });
    },
    dome: (col, ox, oy, oz, r, hs = 1) => {
      const [x, z] = rot(ox, oz);
      arch.push({ geo: p.dome, color: col, pos: [x, y + oy, z], scale: [r, r * hs, r] });
    },
    solid: (ox, oz, hx, hz, top, minY) => {
      const [x, z] = rot(ox, oz);
      const ax = swap ? hz : hx, az = swap ? hx : hz;
      colliders.push({ minX: worldX + x - ax, maxX: worldX + x + ax, minZ: worldZ + z - az, maxZ: worldZ + z + az, maxY: y + top, top: y + top, minY: minY === undefined ? undefined : y + minY });
    },
    // gable roof along local z: two tilted slabs + stepped gable ends
    gable: (col, w, d, h, rise = 0.42, over = 0.5) => {
      const a = Math.atan2(rise * w, w / 2), half = Math.hypot(w / 2, rise * w) + over;
      const ty = h + (rise * w) / 2;
      Q.b(col, -w / 4, ty, 0, half, 0.28, d + over * 1.2, a);
      Q.b(col, w / 4, ty, 0, half, 0.28, d + over * 1.2, -a);
    },
    tree: (ox, oz, col = 0x2f7d32, trunk = 0x6b4423, sc = 1) => {
      const [x, z] = rot(ox, oz);
      const h = Math.abs(Math.sin((worldX + x) * 7.1 + (worldZ + z) * 3.7) * 9631) % 1, dark = (col >> 8 & 255) < 90;
      arch.push({ geo: p.trunk, color: trunk, pos: [x, y + 1.3 * sc, z], scale: [sc, sc, sc], tree: { kind: dark ? 'pine' : ['neem', 'neem2', 'peepal'][Math.floor(h * 2.99)], y, s: sc * (0.9 + h * 0.2), ry: h * 6.28 } });
    },
  };
  return Q;
}

// ---------------------------------------------------------------------------------------------------------
//  THEMES
// ---------------------------------------------------------------------------------------------------------
const THEMES = {
  // =============================================== SANTORINI
  santorini: {
    street: 0xcfc8b8, curb: 0xf1f5f9, plaza: 0xe7e2d4,
    house(Q, r, w, d, big) {
      const h = (big ? 8 : 4.6) + Math.floor(r() * 2) * 3.2;
      Q.b(0xf8fafc, 0, h / 2, 0, w, h, d);
      Q.b(0xe2e8f0, 0, 0.2, 0, w + 0.4, 0.4, d + 0.4);
      const blue = 0x1d4ed8;
      if (r() < 0.5) { Q.dome(blue, w * 0.12, h, -d * 0.1, Math.min(w, d) * 0.3, 0.85); Q.b(0xf8fafc, w * 0.12, h + 0.3, -d * 0.1, Math.min(w, d) * 0.62, 0.6, Math.min(w, d) * 0.62); }
      else { Q.b(0xf1f5f9, 0, h + 0.15, 0, w + 0.3, 0.3, d + 0.3); Q.b(0xe2e8f0, -w * 0.2, h + 0.6, d * 0.1, w * 0.4, 1.2, d * 0.35); }
      Q.b(blue, 0, 1.2, d / 2 + 0.05, 1.3, 2.4, 0.12);
      Q.b(0xf8fafc, 0, 2.55, d / 2 + 0.05, 1.9, 0.3, 0.3);
      for (const sx of [-1, 1]) { Q.b(blue, sx * w * 0.3, 2.3, d / 2 + 0.06, 1.0, 1.5, 0.1); Q.g(0xfde68a, sx * w * 0.3, 2.3, d / 2 + 0.05, 0.6, 1.0, 0.08); }
      if (h > 7) { Q.b(blue, w * 0.28, h - 2.2, d / 2 + 0.06, 1.0, 1.4, 0.1); Q.b(0xf8fafc, -w * 0.3, h - 3.2, d / 2 + 0.7, 2.6, 0.16, 1.4); Q.b(0xcbd5e1, -w * 0.3, h - 2.7, d / 2 + 1.3, 2.6, 0.9, 0.08); }
      Q.b(0xdb2777, w * 0.42, 0.55, d / 2 + 0.6, 1.1, 1.1, 1.1); // bougainvillea pot
      Q.solid(0, 0, w / 2, d / 2, h + 0.3);
    },
    landmark(Q, r) {
      // blue-domed church with bell tower
      Q.b(0xf8fafc, 0, 3.5, 0, 12, 7, 16); Q.solid(0, 0, 6, 8, 7.2);
      Q.cyl(0xf8fafc, 0, 8.5, 0, 8.4, 3.0); Q.dome(0x1d4ed8, 0, 10, 0, 4.4, 1.05); Q.b(0xfef08a, 0, 14.7, 0, 0.18, 1.6, 0.18); Q.b(0xfef08a, 0, 14.9, 0, 0.9, 0.18, 0.18);
      Q.b(0xf8fafc, 7.4, 6.5, 4, 3.4, 13, 3.4); Q.solid(7.4, 4, 1.7, 1.7, 13);
      Q.b(0x1d4ed8, 7.4, 13.8, 4, 3.0, 1.6, 3.0); Q.dome(0x1d4ed8, 7.4, 14.4, 4, 1.9, 1.3);
      Q.b(0x1d4ed8, 0, 1.5, 8.05, 2.4, 3.0, 0.14); Q.g(0xfde68a, 0, 5.2, 8.05, 2.2, 1.6, 0.1);
      for (let i = 0; i < 4; i++) { Q.b(0xe2e8f0, 0, 0.18 + i * 0.18, 10 + (3 - i) * 0.9, 10 - i * 1.2, 0.36 + i * 0.0, 0.9); Q.solid(0, 10 + (3 - i) * 0.9, 5 - i * 0.6, 0.45, 0.18 * (i + 1) + 0.0); }
    },
    prop(Q, r) {
      const k = r();
      if (k < 0.35) { Q.b(0xdb2777, 0, 0.7, 0, 1.6, 1.4, 1.6); Q.b(0x9d174d, 0, 1.5, 0, 1.2, 0.5, 1.2); Q.solid(0, 0, 0.8, 0.8, 1.4); }
      else if (k < 0.7) { Q.b(0xf8fafc, 0, 0.5, 0, 3.2, 1.0, 0.5); Q.b(0x1d4ed8, 0, 1.2, 0, 3.4, 0.16, 0.6); }
      else { Q.cyl(0x78716c, 0, 0.6, 0, 1.3, 1.2); Q.cyl(0x38bdf8, 0, 1.25, 0, 1.0, 0.06); Q.solid(0, 0, 0.65, 0.65, 1.2); }
    },
    outskirt(Q, r) { // olive terraces + a windmill
      for (let i = 0; i < 4; i++) { Q.b(0xa8a29e, 0, 0.35 + i * 0.7, -10 + i * 6, 24 - i * 2, 0.7, 5.4); Q.solid(0, -10 + i * 6, 12 - i, 2.7, 0.7 * (i + 1) + 0.0); }
      for (let i = 0; i < 6; i++) Q.tree(-9 + (i % 3) * 9, -10 + Math.floor(i / 3) * 12, 0x5b7f3a, 0x57534e, 0.8);
      if (r() < 0.8) { Q.cyl(0xf8fafc, 9, 4, 10, 4.2, 8); Q.pyr(0x1d4ed8, 9, 9.4, 10, 5, 2.6, 5); Q.b(0x92400e, 9, 7.5, 7.9, 0.2, 7.5, 0.1, 0.7); Q.b(0x92400e, 9, 7.5, 7.9, 0.2, 7.5, 0.1, -0.7); Q.solid(9, 10, 2.1, 2.1, 8); }
    },
  },

  // =============================================== OLD WEST
  westgulch: {
    street: 0xc9a46a, curb: 0x92400e, plaza: 0xd9b77e,
    house(Q, r, w, d, big) {
      const h = big ? 7.4 : 4.4, wood = pick(r, [0x8b5a2b, 0xa16207, 0x7c4a21, 0x9a6b3b, 0xb45309]);
      Q.b(wood, 0, h / 2, 0, w, h, d);
      Q.b(0x6b4423, 0, 0.3, 0, w + 0.2, 0.6, d + 0.2);
      Q.b(wood, 0, h + 1.0, d / 2 - 0.1, w + 0.2, 2.0, 0.3); // false front
      Q.b(0xfef3c7, 0, h + 1.0, d / 2 + 0.1, w * 0.7, 1.1, 0.08); // sign board
      Q.g(0x92400e, 0, h + 1.0, d / 2 + 0.16, w * 0.6, 0.18, 0.06);
      Q.b(0x92400e, 0, 0.18, d / 2 + 1.4, w, 0.36, 2.2); // porch
      for (const sx of [-1, 1]) Q.b(0x78350f, sx * (w / 2 - 0.3), 1.6, d / 2 + 2.2, 0.22, 3.2, 0.22);
      Q.b(0x78350f, 0, 3.3, d / 2 + 2.2, w, 0.22, 0.4);
      Q.b(0x3f2d1c, 0, 1.2, d / 2 + 0.05, 1.5, 2.4, 0.12);
      for (const sx of [-1, 1]) Q.g(0xfde68a, sx * w * 0.3, 1.9, d / 2 + 0.06, 1.1, 1.2, 0.08);
      if (big) { Q.b(0x78350f, 0, h * 0.55 + 0.5, d / 2 + 1.6, w - 0.4, 0.18, 1.8); Q.b(0x92400e, 0, h * 0.55 + 1.2, d / 2 + 2.4, w - 0.4, 0.9, 0.1); for (const sx of [-1, 1]) Q.g(0xfde68a, sx * w * 0.28, h * 0.55 + 1.6, d / 2 + 0.06, 1.0, 1.1, 0.08); }
      Q.solid(0, 0, w / 2, d / 2, h + 2.0);
    },
    landmark(Q) {
      // water tower on legs (a classic) + windmill pump + well
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) Q.b(0x57534e, sx * 2.4, 5, sz * 2.4, 0.5, 10, 0.5);
      Q.b(0x57534e, 0, 3.5, 0, 6, 0.3, 0.3); Q.b(0x57534e, 0, 3.5, 0, 0.3, 0.3, 6);
      Q.cyl(0x7c2d12, 0, 12, 0, 6.0, 4.2); Q.pyr(0x44403c, 0, 15.4, 0, 6.6, 2.0, 6.6); Q.solid(0, 0, 3, 3, 14.2, 9.6);
      for (let i = 0; i < 8; i++) { Q.b(0x92400e, 3.3, 1.0 + i * 1.2, -2.6 + (i % 2) * 0.1, 0.16, 0.12, 0.7); }
      Q.cyl(0x78716c, 10, 0.6, 6, 2.6, 1.2); Q.solid(10, 6, 1.3, 1.3, 1.2); Q.b(0x78350f, 10, 3.0, 6, 0.2, 3.6, 0.2); Q.b(0x78350f, 10, 4.8, 6, 2.4, 0.2, 0.2);
      Q.b(0x92400e, -10, 0.6, 6, 4.0, 1.2, 2.0); Q.solid(-10, 6, 2, 1, 1.2); // stage
    },
    prop(Q, r) {
      const k = r();
      if (k < 0.3) { Q.cyl(0x78350f, 0, 0.55, 0, 1.0, 1.1); Q.cyl(0x78350f, 1.2, 0.55, 0.4, 1.0, 1.1); Q.solid(0.6, 0.2, 1.4, 0.8, 1.1); }
      else if (k < 0.6) { Q.b(0x78350f, 0, 1.0, 0, 0.2, 2.0, 0.2); Q.b(0x78350f, 3, 1.0, 0, 0.2, 2.0, 0.2); Q.b(0x78350f, 1.5, 1.5, 0, 3.2, 0.18, 0.2); }
      else if (k < 0.85) { Q.cyl(0x3f7d32, 0, 1.4, 0, 0.7, 2.8); Q.cyl(0x3f7d32, 0.7, 1.7, 0, 0.4, 1.0); Q.cyl(0x3f7d32, -0.7, 1.4, 0, 0.4, 1.0); Q.solid(0, 0, 0.4, 0.4, 2.8); }
      else { Q.b(0x9ca3af, 0, 1.0, 0, 2.4, 2.0, 1.8); Q.b(0x78716c, 1.6, 0.6, 0.4, 1.6, 1.2, 1.4); Q.solid(0.4, 0, 2.2, 1.3, 2.0); }
    },
    outskirt(Q, r) { // corrals, rocks, railway spur
      for (let i = 0; i < 6; i++) { Q.b(0x78350f, -11 + i * 4.4, 0.7, -10, 0.2, 1.4, 0.2); Q.b(0x78350f, -11 + i * 4.4, 0.7, 10, 0.2, 1.4, 0.2); }
      Q.b(0x78350f, 0, 1.0, -10, 22, 0.16, 0.14); Q.b(0x78350f, 0, 0.5, -10, 22, 0.16, 0.14); Q.b(0x78350f, 0, 1.0, 10, 22, 0.16, 0.14); Q.b(0x78350f, 0, 0.5, 10, 22, 0.16, 0.14);
      Q.b(0x92400e, -11, 0.7, 0, 0.2, 1.4, 20); Q.b(0x92400e, 11, 0.7, 0, 0.2, 1.4, 20);
      for (let i = 0; i < 3; i++) { Q.b(0xb08968, -6 + i * 6, 0.5, 0, 2.6, 1.0, 1.4); Q.b(0x5b4636, -6 + i * 6, 1.15, 0.2, 0.9, 0.5, 0.9); }
      for (let i = 0; i < 4; i++) Q.b(0x9a6b3b, -14 + i * 9, 1.5 + (i % 2), 22, 7 + (i % 3), 3 + (i % 2) * 2, 6);
    },
  },

  // =============================================== TUSCANY
  tuscan: {
    street: 0xb9ab8f, curb: 0x9a8f78, plaza: 0xcfc3a8,
    house(Q, r, w, d, big) {
      const h = big ? 8.2 : 5.4, wall = pick(r, [0xe2b873, 0xd9a066, 0xefe0b5, 0xe8c9a0, 0xcf9f6b]);
      Q.b(wall, 0, h / 2, 0, w, h, d);
      Q.b(0x9a8f78, 0, 0.35, 0, w + 0.3, 0.7, d + 0.3);
      Q.gable(0xb45309, w, d, h, 0.32, 0.7);
      for (let i = 0; i < 3; i++) Q.b(wall, 0, h + 0.4 + i * 0.55, d / 2 - 0.05, w * (0.82 - i * 0.28), 0.6, 0.3);
      Q.b(0x57534e, w * 0.25, h + 2.2, -d * 0.2, 0.9, 2.4, 0.9); // chimney
      Q.b(0x5b3a1e, 0, 1.3, d / 2 + 0.05, 1.5, 2.6, 0.12);
      for (let f = 0; f < (big ? 2 : 1); f++) for (const sx of [-1, 1]) { Q.b(0x3f6b3a, sx * (w * 0.32 + 0.7), 2.3 + f * 3.2, d / 2 + 0.06, 0.55, 1.6, 0.1); Q.b(0x3f6b3a, sx * (w * 0.32 - 0.7), 2.3 + f * 3.2, d / 2 + 0.06, 0.55, 1.6, 0.1); Q.g(0xfde68a, sx * w * 0.32, 2.3 + f * 3.2, d / 2 + 0.04, 0.9, 1.4, 0.08); }
      Q.b(0xdb6b3a, w * 0.4, 0.5, d / 2 + 0.7, 0.8, 1.0, 0.8); // geranium pot
      Q.solid(0, 0, w / 2, d / 2, h + 1.8);
    },
    landmark(Q) {
      // campanile + church on the piazza
      Q.b(0xe2c79a, 0, 3.3, 0, 12, 6.6, 15); Q.gable(0xb45309, 12, 15, 6.6, 0.3, 0.6); Q.solid(0, 0, 6, 7.5, 7.2);
      Q.b(0xe2c79a, 8.5, 9, 3, 3.6, 18, 3.6); Q.solid(8.5, 3, 1.8, 1.8, 18);
      Q.b(0x44403c, 8.5, 18.2, 3, 4.0, 0.4, 4.0); for (const sx of [-1, 1]) for (const sz of [-1, 1]) Q.b(0xe2c79a, 8.5 + sx * 1.5, 19.2, 3 + sz * 1.5, 0.6, 2, 0.6);
      Q.pyr(0xb45309, 8.5, 21.6, 3, 4.4, 3.4, 4.4); Q.g(0xfde68a, 8.5, 12.5, 4.85, 1.0, 1.6, 0.1);
      Q.b(0x5b3a1e, 0, 1.6, 7.55, 2.6, 3.2, 0.14); Q.g(0xfde68a, 0, 5, 7.55, 1.4, 1.8, 0.1);
      // fountain
      Q.cyl(0x9ca3af, -10, 0.5, 6, 5.0, 1.0); Q.cyl(0x38bdf8, -10, 1.05, 6, 4.4, 0.08); Q.cyl(0xd6d3d1, -10, 1.8, 6, 0.9, 1.8); Q.solid(-10, 6, 2.5, 2.5, 1.0);
    },
    prop(Q, r) {
      const k = r();
      if (k < 0.45) { // cypress pair
        for (const o of [0, 2.4]) { Q.cyl(0x6b4423, o, 0.4, 0, 0.3, 0.8); const [x, z] = Q.pos(o, 0); void x; void z; Q.pyr(0x1f4d2b, o, 4.6, 0, 1.5, 7.6, 1.5); }
      } else if (k < 0.75) { Q.b(0x6b4423, 0, 0.5, 0, 1.0, 1.0, 1.0); Q.b(0x9d174d, 0, 1.1, 0, 0.9, 0.3, 0.9); Q.b(0x57534e, 1.4, 0.5, 0, 0.8, 1.0, 0.8); Q.solid(0.7, 0, 1.6, 0.5, 1.1); }
      else { Q.b(0x6b4423, 0, 1.2, 0, 0.2, 2.4, 0.2); Q.b(0x6b4423, 3, 1.2, 0, 0.2, 2.4, 0.2); Q.b(0x6b4423, 1.5, 2.4, 0, 3.4, 0.14, 1.6); Q.b(0x3f7d32, 1.5, 2.55, 0, 3.0, 0.2, 1.4); }
    },
    outskirt(Q, r) { // vineyard rows + olive trees + stone farmhouse
      for (let i = 0; i < 7; i++) { Q.b(0x4d7c0f, -12 + i * 4, 0.55, -4, 1.0, 1.1, 22); Q.b(0x6b4423, -12 + i * 4, 0.3, -4, 0.1, 0.6, 22); }
      for (let i = 0; i < 4; i++) Q.tree(-12 + i * 8, 14, 0x6b8e4e, 0x57534e, 0.8);
      Q.b(0xd9c7a0, 12, 2.2, 12, 7, 4.4, 6); Q.gable(0xb45309, 7, 6, 4.4, 0.3, 0.5); Q.solid(12, 12, 3.5, 3, 5.4);
    },
  },

  // =============================================== NORDIC / VIKING
  nordic: {
    street: 0x7c6a52, curb: 0x57534e, plaza: 0x8b7d63,
    house(Q, r, w, d, big) {
      const L = big ? 15 : 11, W = big ? 7.6 : 6.4, h = 3.2;
      Q.b(0x6b4423, 0, h / 2, 0, W, h, L);
      for (let i = -L / 2 + 1; i < L / 2; i += 1.8) Q.b(0x4a2f17, 0, h / 2, i, W + 0.12, h, 0.14);
      Q.gable(0x4d7c0f, W, L, h, 0.55, 0.5);
      Q.b(0x65a30d, 0, h + W * 0.55 + 0.35, 0, 0.5, 0.3, L + 0.6); // turf ridge
      Q.b(0x92400e, 0, h + W * 0.55 + 0.7, L / 2 + 0.3, 0.2, 1.2, 0.2); Q.b(0x92400e, 0, h + W * 0.55 + 1.1, -L / 2 - 0.3, 0.2, 1.2, 0.2); // dragon prows
      Q.b(0x2b1a0c, 0, 1.2, L / 2 + 0.05, 1.6, 2.4, 0.12);
      Q.g(0xfb923c, 0, 1.6, L / 2 + 0.07, 0.4, 0.5, 0.08);
      Q.g(0x9ca3af, 0, h + W * 0.55 + 0.9, 1, 0.5, 0.4, 0.5);
      for (let i = 0; i < 3; i++) Q.b(0xcbd5e1, W / 2 + 0.7, 0.8, -L / 2 + 2 + i * 1.6, 0.12, 1.6, 0.7); // drying fish rack hint
      Q.solid(0, 0, W / 2, L / 2, h + W * 0.55 + 0.6);
    },
    landmark(Q) {
      // great mead hall
      Q.b(0x5b3a1e, 0, 2.8, 0, 11, 5.6, 22); Q.gable(0x3f6212, 11, 22, 5.6, 0.7, 0.8); Q.b(0x65a30d, 0, 5.6 + 11 * 0.7 + 0.35, 0, 0.6, 0.3, 23);
      for (let i = -10; i <= 10; i += 2.2) { Q.b(0x2b1a0c, -5.6, 2.8, i, 0.3, 5.6, 0.3); Q.b(0x2b1a0c, 5.6, 2.8, i, 0.3, 5.6, 0.3); }
      Q.solid(0, 0, 5.5, 11, 5.8);
      for (const sz of [-1, 1]) { Q.b(0x92400e, 0, 5.6 + 11 * 0.7 + 1.1, sz * 11.8, 0.3, 2.0, 0.3); Q.b(0xdc2626, 1.2, 5.6 + 11 * 0.7 + 0.8, sz * 11.8, 2, 0.8, 0.06); }
      Q.b(0x2b1a0c, 0, 1.6, 11.05, 2.6, 3.2, 0.14); Q.g(0xfb923c, 0, 3.4, 11.07, 2.0, 0.5, 0.08);
      // longship on a rack + bonfire + rune stones
      Q.b(0x78350f, 14, 0.9, 0, 3.6, 1.2, 12); Q.b(0x5b3a1e, 14, 1.7, 0, 3.0, 0.5, 10); Q.b(0x92400e, 14, 2.4, 6.6, 0.3, 2.4, 0.3); Q.b(0x92400e, 14, 2.4, -6.6, 0.3, 2.4, 0.3);
      Q.b(0xe5e7eb, 14, 3.6, 0, 0.12, 5.0, 0.12); Q.b(0xdc2626, 14, 4.4, 0, 2.6, 2.2, 0.06); Q.solid(14, 0, 1.8, 6, 2.2);
      Q.b(0x44403c, -14, 0.2, 4, 3.0, 0.4, 3.0); Q.g(0xfb923c, -14, 0.9, 4, 1.4, 1.2, 1.4); Q.solid(-14, 4, 1.5, 1.5, 0.5);
      for (let i = 0; i < 3; i++) { Q.b(0x78716c, -14 + (i - 1) * 2.2, 1.0, -6, 0.9, 2.0, 0.5); Q.g(0x38bdf8, -14 + (i - 1) * 2.2, 1.2, -5.74, 0.3, 0.8, 0.04); Q.solid(-14 + (i - 1) * 2.2, -6, 0.5, 0.3, 2.0); }
    },
    prop(Q, r) {
      const k = r();
      if (k < 0.4) { Q.b(0x92400e, 0, 0.5, 0, 1.2, 1.0, 1.2); Q.b(0x78350f, 1.4, 0.4, 0.2, 1.0, 0.8, 1.0); Q.solid(0.7, 0, 1.6, 0.7, 1.0); }
      else if (k < 0.7) { for (let i = 0; i < 4; i++) { Q.b(0x92400e, i * 0.3, 0.5, 0, 0.14, 1.0, 0.14); } Q.b(0x92400e, 0.5, 1.2, 0, 1.2, 0.14, 0.14); Q.b(0xe5e7eb, 0.5, 0.9, 0.1, 1.0, 0.5, 0.05); }
      else { Q.b(0x78716c, 0, 1.0, 0, 0.9, 2.0, 0.5); Q.g(0x38bdf8, 0, 1.4, 0.27, 0.3, 0.8, 0.04); Q.solid(0, 0, 0.5, 0.3, 2.0); }
    },
    outskirt(Q, r) { // palisade, pine, fields, boats
      for (let i = 0; i < 12; i++) { Q.b(0x6b4423, -16.5 + i * 3, 2.0, -14, 0.5, 4.0, 0.5); Q.pyr(0x4a2f17, -16.5 + i * 3, 4.3, -14, 0.6, 0.8, 0.6); }
      Q.solid(0, -14, 17, 0.5, 4.0);
      for (let i = 0; i < 5; i++) Q.tree(-12 + (i % 3) * 11, 6 + Math.floor(i / 3) * 10, 0x1f4d2b, 0x4a2f17, 1.1);
      for (let i = 0; i < 4; i++) Q.b(0xcaa24a, -10 + i * 3, 0.4, 14, 2.4, 0.8, 2.4);
    },
  },

  // =============================================== SAKURA (JAPAN)
  sakura: {
    street: 0x6b7280, curb: 0xd6d3d1, plaza: 0xcbc7bb,
    house(Q, r, w, d, big) {
      const h = big ? 7.6 : 4.0, wall = pick(r, [0xf1ead9, 0xe7dcc4, 0xd8cfb8]);
      Q.b(0x3f2d1c, 0, 0.5, 0, w + 0.2, 1.0, d + 0.2);
      Q.b(wall, 0, 0.5 + h / 2, 0, w, h, d);
      for (let i = -w / 2 + 1; i < w / 2; i += 1.6) Q.b(0x5b3a1e, i, 0.5 + h / 2, d / 2 + 0.04, 0.12, h, 0.1); // timber frame
      Q.b(0x5b3a1e, 0, 1.3, d / 2 + 0.05, w, 0.12, 0.1); Q.b(0x5b3a1e, 0, 0.5 + h, d / 2 + 0.05, w, 0.14, 0.1);
      Q.g(0xfde68a, 0, 2.2, d / 2 + 0.06, w * 0.5, 1.5, 0.08); // shoji
      Q.b(0x92400e, 0, 1.2, d / 2 + 0.05, 1.4, 2.0, 0.1);
      // dark tiled hip roof with wide eaves, second tier when big
      Q.pyr(0x334155, 0, 0.5 + h + 1.0, 0, w * 1.55, 2.4, d * 1.55);
      Q.b(0x1f2937, 0, 0.5 + h + 0.15, 0, w + 1.8, 0.3, d + 1.8);
      if (big) { Q.b(wall, 0, 0.5 + h + 1.4, 0, w * 0.6, 1.8, d * 0.6); Q.pyr(0x334155, 0, 0.5 + h + 3.2, 0, w * 1.0, 1.8, d * 1.0); }
      Q.b(0xdc2626, w * 0.35, 3.0, d / 2 + 0.5, 0.4, 0.8, 0.4); Q.g(0xef4444, w * 0.35, 3.0, d / 2 + 0.5, 0.3, 0.6, 0.3); // paper lantern
      Q.solid(0, 0, w / 2, d / 2, h + 1.8);
    },
    landmark(Q) {
      // five-tier pagoda
      Q.b(0x78716c, 0, 0.4, 0, 12, 0.8, 12); Q.solid(0, 0, 6, 6, 0.8);
      let y = 0.8, s = 8;
      for (let t = 0; t < 5; t++) {
        Q.b(t % 2 ? 0x9f1239 : 0xb91c1c, 0, y + 1.5, 0, s, 3.0, s);
        Q.g(0xfde68a, 0, y + 1.6, s / 2 + 0.05, s * 0.4, 1.2, 0.08);
        Q.b(0x1f2937, 0, y + 3.15, 0, s + 3.0, 0.3, s + 3.0); Q.pyr(0x334155, 0, y + 3.9, 0, s + 3.4, 1.4, s + 3.4);
        if (t === 0) Q.solid(0, 0, s / 2, s / 2, y + 3.4);
        y += 3.6; s -= 1.1;
      }
      Q.b(0xfacc15, 0, y + 1.6, 0, 0.3, 3.2, 0.3);
      // torii gate + lanterns
      for (const sx of [-1, 1]) { Q.b(0xdc2626, sx * 3.2, 3.5, 12, 0.7, 7, 0.7); Q.solid(sx * 3.2, 12, 0.4, 0.4, 7); }
      Q.b(0x111827, 0, 7.2, 12, 9.6, 0.5, 1.0); Q.b(0xdc2626, 0, 6.2, 12, 8.0, 0.4, 0.6);
      for (const sx of [-1, 1]) { Q.b(0x78716c, sx * 5.4, 0.8, 8, 0.8, 1.6, 0.8); Q.b(0x78716c, sx * 5.4, 1.8, 8, 1.2, 0.3, 1.2); Q.g(0xfbbf24, sx * 5.4, 1.2, 8, 0.4, 0.5, 0.4); }
    },
    prop(Q, r) {
      const k = r();
      if (k < 0.4) { Q.b(0x5b3a1e, 0, 0.3, 0, 0.3, 0.6, 0.3); Q.cyl(0x7c4a21, 0, 1.9, 0, 0.5, 3.0); Q.cyl(0xf9a8d4, 0, 4.0, 0, 3.8, 2.2); Q.cyl(0xfbcfe8, 0.3, 4.9, 0.2, 2.6, 1.4); Q.solid(0, 0, 0.35, 0.35, 3.4); }
      else if (k < 0.7) { Q.b(0x1d4ed8, 0, 0.9, 0, 1.0, 1.8, 0.8); Q.g(0x93c5fd, 0, 1.2, 0.42, 0.7, 0.9, 0.05); Q.solid(0, 0, 0.5, 0.4, 1.8); } // vending machine
      else { Q.b(0x78716c, 0, 0.5, 0, 0.7, 1.0, 0.7); Q.b(0x78716c, 0, 1.15, 0, 1.0, 0.3, 1.0); Q.g(0xfbbf24, 0, 0.85, 0, 0.3, 0.4, 0.3); Q.solid(0, 0, 0.5, 0.5, 1.3); }
    },
    outskirt(Q, r) { // paddies, koi pond with a red bridge, bamboo
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { Q.b(0x7c6a52, -11 + i * 11, 0.18, -10 + j * 11, 10, 0.36, 10); Q.b(0x38bdf8, -11 + i * 11, 0.4, -10 + j * 11, 9.2, 0.06, 9.2); for (let k = 0; k < 4; k++) Q.b(0x65a30d, -14.5 + i * 11 + k * 2.2, 0.8, -10 + j * 11, 0.25, 0.9, 8.4); }
      Q.cyl(0x64748b, 0, 0.2, 18, 13, 0.4); Q.cyl(0x0ea5e9, 0, 0.45, 18, 11.8, 0.1);
      Q.b(0xdc2626, 0, 1.0, 18, 2.6, 0.3, 8.6); Q.b(0xdc2626, 0, 0.7, 18, 2.6, 0.4, 5); Q.b(0xb91c1c, -1.3, 1.5, 18, 0.14, 0.9, 8.4); Q.b(0xb91c1c, 1.3, 1.5, 18, 0.14, 0.9, 8.4);
      Q.solid(0, 18, 1.3, 4.3, 1.2);
      for (let i = 0; i < 7; i++) Q.cyl(0x65a30d, -15 + i * 1.4, 3.5 + (i % 3) * 0.6, -20, 0.3, 7 + (i % 3));
    },
  },

  // =============================================== MARRAKESH SOUK
  souk: {
    street: 0xc7a876, curb: 0xa8895a, plaza: 0xd8b980,
    house(Q, r, w, d, big) {
      const h = big ? 8.0 : 4.8, wall = pick(r, [0xe6c79c, 0xd9a066, 0xdfb98a, 0xe8d4ad, 0xc9885a]);
      Q.b(wall, 0, h / 2, 0, w, h, d);
      Q.b(0xb98a58, 0, h + 0.25, 0, w + 0.3, 0.5, d + 0.3);
      Q.b(wall, 0, h + 0.9, d / 2 - 0.15, w, 0.8, 0.3); Q.b(wall, 0, h + 0.9, -d / 2 + 0.15, w, 0.8, 0.3);
      if (r() < 0.55) { Q.dome(pick(r, [0x0f766e, 0x1d4ed8, 0xd97706]), -w * 0.2, h + 0.5, 0, Math.min(w, d) * 0.28, 1.1); Q.b(0xfacc15, -w * 0.2, h + Math.min(w, d) * 0.28 * 1.1 + 0.9, 0, 0.12, 0.7, 0.12); }
      // horseshoe arch door
      Q.b(0x3f2d1c, 0, 1.4, d / 2 + 0.05, 1.5, 2.8, 0.12); Q.dome(0x3f2d1c, 0, 2.8, d / 2 + 0.05, 0.75, 0.8);
      Q.b(0x0f766e, 0, 3.4, d / 2 + 0.08, 2.2, 0.2, 0.1);
      for (const sx of [-1, 1]) { Q.g(0xfde68a, sx * w * 0.3, 2.6, d / 2 + 0.06, 0.8, 1.2, 0.08); Q.dome(0x1f2937, sx * w * 0.3, 3.2, d / 2 + 0.05, 0.4, 0.9); }
      if (big) { Q.b(0xd97706, 0, h * 0.6, d / 2 + 0.9, w - 0.4, 0.16, 1.6); for (const sx of [-1, 1]) Q.b(0x78350f, sx * (w / 2 - 0.4), h * 0.6 - 1.0, d / 2 + 1.6, 0.16, 2, 0.16); }
      Q.solid(0, 0, w / 2, d / 2, h + 0.5);
    },
    landmark(Q) {
      // mosque with minaret + courtyard fountain
      Q.b(0xefe3c8, 0, 3.4, 0, 14, 6.8, 16); Q.solid(0, 0, 7, 8, 7.2);
      Q.cyl(0xefe3c8, 0, 8.2, 0, 9.4, 3.0); Q.dome(0x0f766e, 0, 9.4, 0, 5.2, 1.15); Q.b(0xfacc15, 0, 15.8, 0, 0.18, 1.8, 0.18);
      Q.b(0xefe3c8, 8.6, 9, 5, 3.2, 18, 3.2); Q.solid(8.6, 5, 1.6, 1.6, 18); Q.b(0x0f766e, 8.6, 18.4, 5, 3.8, 0.5, 3.8); Q.dome(0x0f766e, 8.6, 18.6, 5, 1.8, 1.7); Q.b(0xfacc15, 8.6, 22, 5, 0.1, 1.6, 0.1);
      for (let i = 0; i < 6; i++) Q.g(0xfde68a, 8.6, 5 + i * 2.4, 5 + 1.62, 0.4, 0.9, 0.06);
      Q.b(0x0f766e, 0, 1.8, 8.05, 3.0, 3.6, 0.14); Q.dome(0x0f766e, 0, 3.6, 8.05, 1.5, 0.9);
      Q.cyl(0xd6d3d1, -9, 0.4, 12, 5.0, 0.8); Q.cyl(0x38bdf8, -9, 0.85, 12, 4.4, 0.08); Q.solid(-9, 12, 2.5, 2.5, 0.8);
      for (let i = -2; i <= 2; i++) { Q.cyl(0xefe3c8, i * 3, 2.0, 14.5, 0.7, 4.0); Q.solid(i * 3, 14.5, 0.35, 0.35, 4.0); } Q.b(0xefe3c8, 0, 4.2, 14.5, 13, 0.4, 1.0);
    },
    prop(Q, r) {
      const k = r(), cloth = pick(r, [0xdc2626, 0x2563eb, 0xf59e0b, 0x16a34a, 0x7c3aed, 0xdb2777]);
      if (k < 0.5) { // bazaar stall with striped canopy
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) Q.b(0x78350f, sx * 1.6, 1.3, sz * 1.1, 0.14, 2.6, 0.14);
        Q.b(cloth, 0, 2.7, 0, 3.8, 0.12, 2.8); Q.b(0xf8fafc, 0.6, 2.72, 0, 0.7, 0.1, 2.8); Q.b(0x92400e, 0, 0.55, 0, 2.8, 1.1, 1.2); Q.b(pick(r, [0xdc2626, 0xf59e0b, 0x16a34a]), -0.6, 1.2, 0, 0.9, 0.3, 0.6); Q.solid(0, 0, 1.6, 1.0, 1.1);
      } else if (k < 0.8) { // palm
        Q.b(0x92400e, 0, 2.6, 0, 0.4, 5.2, 0.4); for (let i = 0; i < 5; i++) { const a = i * 1.26; Q.b(0x2f7d32, Math.cos(a) * 1.3, 5.3, Math.sin(a) * 1.3, 2.6, 0.12, 0.5, Math.cos(a) * 0.3); } Q.solid(0, 0, 0.3, 0.3, 5.0);
      } else { // camel (blocky)
        Q.b(0xc08a4a, 0, 1.5, 0, 1.2, 1.2, 2.8); Q.b(0xc08a4a, 0, 2.5, 0.3, 0.7, 0.8, 0.7); Q.b(0xc08a4a, 0, 2.2, 1.7, 0.4, 1.8, 0.4); Q.b(0xc08a4a, 0, 3.1, 2.1, 0.5, 0.5, 1.0);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) Q.b(0xa66b2f, sx * 0.4, 0.5, sz * 1.0, 0.25, 1.0, 0.25); Q.solid(0, 0.5, 0.7, 2.0, 2.4);
      }
    },
    outskirt(Q, r) { // wind towers (badgir), date palms and a walled garden
      Q.b(0xdfb98a, -10, 4.5, -8, 6, 9, 6); Q.b(0xc9885a, -10, 9.5, -8, 4, 2, 4); for (let i = -1; i <= 1; i++) Q.b(0x3f2d1c, -10 + i * 1.2, 9.6, -5.98, 0.4, 1.6, 0.1); Q.solid(-10, -8, 3, 3, 9, 0);
      for (let i = 0; i < 6; i++) { Q.b(0x92400e, -14 + i * 5, 2.8, 12, 0.4, 5.6, 0.4); for (let a = 0; a < 5; a++) Q.b(0x2f7d32, -14 + i * 5 + Math.cos(a * 1.26) * 1.3, 5.7, 12 + Math.sin(a * 1.26) * 1.3, 2.6, 0.12, 0.5); }
      Q.b(0xe8d4ad, 10, 1.4, -6, 10, 2.8, 0.6); Q.b(0xe8d4ad, 10, 1.4, 6, 10, 2.8, 0.6); Q.b(0xe8d4ad, 15, 1.4, 0, 0.6, 2.8, 12); Q.solid(10, -6, 5, 0.3, 2.8); Q.solid(10, 6, 5, 0.3, 2.8); Q.solid(15, 0, 0.3, 6, 2.8);
      Q.b(0x16a34a, 10, 0.2, 0, 9.4, 0.4, 11); Q.cyl(0xd6d3d1, 10, 0.55, 0, 2.6, 0.5); Q.cyl(0x38bdf8, 10, 0.82, 0, 2.2, 0.06);
    },
  },
};

// ---------------------------------------------------------------------------------------------------------
//  MARKET STALLS + STREET LIFE  (every stall has a vendor spot behind the counter and two buyer spots in front)
// ---------------------------------------------------------------------------------------------------------
const GOODS = [
  [0x16a34a, 0xdc2626, 0xea580c, 0x7c3aed],   // vegetables: greens, tomato, carrot, aubergine
  [0xdc2626, 0xfacc15, 0xf97316, 0x84cc16],   // fruit
  [0x94a3b8, 0x64748b, 0xcbd5e1, 0x38bdf8],   // fish
  [0xb45309, 0xd6a35c, 0xfde68a, 0x92400e],   // bread / spices
];
function marketStall(ctx, x, z, y, rnd, kind, face = 1) {
  const { arch, detail, colliders, worldX, worldZ, p, activity } = ctx;
  const B = (c, ox, oy, oz, sx, sy, sz, tilt = 0) => arch.push({ geo: p.box, color: c, pos: [x + ox, y + oy, z + oz], scale: [sx, sy, sz], rot: [tilt, 0, 0] });
  const D = (c, ox, oy, oz, sx, sy, sz) => detail.push({ geo: p.box, color: c, pos: [x + ox, y + oy, z + oz], scale: [sx, sy, sz] });
  const goods = GOODS[kind % GOODS.length];
  const cloth = pick(rnd, [0xdc2626, 0x2563eb, 0xf59e0b, 0x16a34a, 0x7c3aed, 0xdb2777, 0x0f766e]);
  // counter + posts + striped awning (tilted towards the customers)
  B(0x92400e, 0, 0.5, 0, 3.4, 1.0, 1.1);
  B(0xb45309, 0, 1.04, 0, 3.6, 0.1, 1.3);
  for (const sx of [-1, 1]) { B(0x57534e, sx * 1.75, 1.35, -0.55 * face, 0.12, 2.7, 0.12); B(0x57534e, sx * 1.75, 1.0, 0.7 * face, 0.12, 2.0, 0.12); }
  for (let i = 0; i < 6; i++) B(i % 2 ? 0xf8fafc : cloth, -1.55 + i * 0.62, 2.55, 0.1 * face, 0.62, 0.08, 2.0, 0.14 * face);
  B(0x1f2937, 0, 2.3, -0.62 * face, 3.4, 0.5, 0.06); // back cloth
  // goods: crates with produce heaped in them + a hanging scale + a price board
  for (let i = 0; i < 4; i++) {
    const cx = -1.3 + i * 0.86;
    D(0x78350f, cx, 1.2, 0.05, 0.74, 0.22, 0.7);
    D(goods[i], cx, 1.38, 0.05, 0.62, 0.2, 0.58);
    D(goods[(i + 1) % 4], cx - 0.12, 1.52, 0.1, 0.22, 0.14, 0.22);
  }
  D(0x0f172a, 1.0, 2.0, 0.66 * face, 0.7, 0.4, 0.05); D(0xfde68a, 1.0, 2.0, 0.69 * face, 0.5, 0.06, 0.02);
  D(0x9ca3af, -0.2, 1.95, 0.2, 0.05, 0.5, 0.05); D(0x9ca3af, -0.2, 1.7, 0.2, 0.5, 0.04, 0.2);
  D(0x78350f, 2.3, 0.3, 0.9 * face, 0.7, 0.6, 0.7); D(goods[0], 2.3, 0.68, 0.9 * face, 0.6, 0.18, 0.6); // spare crate on the ground
  colliders.push({ minX: worldX + x - 1.8, maxX: worldX + x + 1.8, minZ: worldZ + z - 0.65, maxZ: worldZ + z + 0.65, maxY: y + 1.1, top: y + 1.1 });
  if (activity) {
    const toward = face > 0 ? 0 : Math.PI; // vendor behind the counter faces the street side
    activity("market_sell", x, z - 1.3 * face, face > 0 ? Math.PI : 0, "vend_sell");
    activity("market_buy", x - 0.9, z + 1.5 * face, toward, "vend_buy");
    activity("market_buy", x + 1.0, z + 1.6 * face, toward, "vend_buy");
  }
}

function streetLife(ctx) {
  const { activity } = ctx;
  if (!activity) return;
  activity("street_phone", 4.6, -12, Math.PI / 2, "phone");
  activity("street_sweep", -4.6, 13, -Math.PI / 2, "sweep");
  activity("street_chat", -12, 4.6, -Math.PI / 2, "social_talk");
  activity("street_chat", -10.4, 4.6, Math.PI / 2, "social_talk");
  activity("street_phone", 11, -4.6, 0, "phone");
}

// ---------------------------------------------------------------------------------------------------------
//  CHUNK BUILDER
// ---------------------------------------------------------------------------------------------------------
export function themedTownChunk(ctx, cx, cz) {
  const { p, arch, detail, colliders, worldX, worldZ, clear, height } = ctx;
  const t = getTown(worldX, worldZ, 2);
  if (!t) return false;
  const th = THEMES[t.theme];
  if (!th) return false;
  const ix = Math.round((worldX - t.x) / 72), iz = Math.round((worldZ - t.z) / 72); // -1..1 inside the 3x3
  const role = ix === 0 && iz === 0 ? "center" : Math.abs(ix) + Math.abs(iz) === 1 ? "edge" : "corner";
  const rnd = makeRng((cx * 73856093) ^ (cz * 19349663) ^ 0x7041);
  const y = height(worldX, worldZ);
  const B = (c, x, yy, z, sx, sy, sz) => arch.push({ geo: p.box, color: c, pos: [x, yy, z], scale: [sx, sy, sz] });

  // ---- cross-street grid through the chunk centre (skipped where a curved road already runs) ----
  const seg = (x, z, sx, sz) => {
    if (!clear(worldX + x, worldZ + z, Math.max(sx, 8), Math.max(sz, 8), 0.5)) return;
    B(th.curb, x, y + 0.05, z, sx + 1.6, 0.1, sz + 1.6);
    B(th.street, x, y + 0.09, z, sx, 0.1, sz);
  };
  for (let a = -32; a <= 32; a += 8) { seg(a, 0, 8, 7); seg(0, a, 7, 8); }
  if (role === "center") {
    B(th.plaza, 0, y + 0.1, 0, 26, 0.14, 26);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { B(0x374151, sx * 12.4, y + 2.4, sz * 12.4, 0.2, 4.8, 0.2); ctx.glow.push({ geo: p.box, color: 0xffe8b0, pos: [sx * 12.4, y + 4.9, sz * 12.4], scale: [0.6, 0.35, 0.6] }); }
  }

  streetLife(ctx);
  if (role === "center") {
    marketStall(ctx, -9, -9, y + 0.14, rnd, 0, 1);
    marketStall(ctx, 9, -9, y + 0.14, rnd, 1, 1);
    marketStall(ctx, -9, 9, y + 0.14, rnd, 2, -1);
    marketStall(ctx, 0, -2.5, y + 0.14, rnd, 3, 1);
    for (let i = 0; i < 4; i++) ctx.activity?.("crowd_gather", Math.cos(i * 1.57) * 3, 5 + Math.sin(i * 1.57) * 2, i * 1.57 + 1.5, "social_talk");
  }

  const plots = [[-18, -18], [18, -18], [-18, 18], [18, 18]];
  plots.forEach(([ox, oz], i) => {
    const wx = worldX + ox, wz = worldZ + oz;
    if (!clear(wx, wz, 26, 26, 0.8)) return;
    // front faces the nearer main street; alternate which street for variety
    const toX = rnd() < 0.5;
    const yaw = toX ? (oz > 0 ? 2 : 0) : (ox > 0 ? 3 : 1);
    const Q = makeQ(ctx, ox, oz, y, yaw);
    if (role === "center") {
      // plaza quadrant: landmark in the north-east quadrant, props elsewhere
      if (i === 3) { const QL = makeQ(ctx, ox - 2, oz - 2, y, 2); th.landmark(QL, rnd); }
      else if (rnd() < 0.5) th.prop(makeQ(ctx, ox * 1.2, oz * 1.2, y, yaw), rnd);
      return;
    }
    if (role === "corner" && (i + (cx & 1)) % 2 === 0) { th.outskirt(Q, rnd); return; }
    const w = 9 + rnd() * 6, d = 8 + rnd() * 5;
    th.house(Q, rnd, w, d, role === "edge" || rnd() < 0.3);
    if (rnd() < 0.7) th.prop(makeQ(ctx, ox + (rnd() - 0.5) * 8, oz + (oz > 0 ? -1 : 1) * 10.5, y, yaw), rnd);
    if (rnd() < 0.5) { const q2 = makeQ(ctx, ox + (rnd() < 0.5 ? -9 : 9), oz + (rnd() - 0.5) * 14, y, yaw); q2.tree(0, 0); }
  });
  void detail; void colliders;
  return true;
}

export { TOWNS };

/** One house of a town theme on its own (the mixed cities use them); yaw in quarter turns, 0 looks to +z. */
export function townHouse(ctx, theme, lx, lz, y, yaw, rnd, w, d, big) {
  THEMES[theme].house(makeQ(ctx, lx, lz, y, yaw), rnd, w, d, big);
}
