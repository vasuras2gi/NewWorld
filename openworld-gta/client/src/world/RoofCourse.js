// Places on the roofs to use parkour moves on: walls to vault, a tall wall to climb and stand on, balance rails, posts to
// hop along, and a wall-run panel. Only drawn here - solidifyRoofs() (AutoCollide.js) turns every part into a collider.

const PAINT = [0xd9a91f, 0xc2452d, 0x2f7f9e];

/** Which flat building roofs get the whole course instead of the usual clutter. */
export function isCourseRoof(s, worldX, worldZ) {
  if (!s.dress || s.w < 10 || s.d < 10 || s.h < 7 || s.h > 32) return false;
  const v = Math.abs(Math.sin((worldX + s.lx) * 7.13 + (worldZ + s.lz) * 3.71) * 9631.7);
  return v - Math.floor(v) < 0.55;
}

/** One obstacle. put(color, u, y, v, su, sy, sv) draws a box; u runs along the obstacle, v across it, y = the roof. */
export function roofPiece(kind, put, y, rnd, k = 1) {
  const paint = PAINT[Math.floor(rnd() * 3) % 3];
  if (kind === "wall") { // over it, or up on it
    const h = 0.85 + rnd() * 0.3, w = 2.6 * k;
    put(0x9c5a44, 0, y + h / 2, 0, w, h, 0.24); put(0x9b958a, 0, y + h + 0.04, 0, w + 0.08, 0.08, 0.32);
  } else if (kind === "high") { // up, stand, walk along the top
    const w = 2.8 * k;
    put(0x8f8a80, 0, y + 1.05, 0, w, 2.1, 0.26); put(paint, 0, y + 1.75, 0, w + 0.01, 0.14, 0.27); put(0x6f6b64, 0, y + 2.14, 0, w + 0.08, 0.08, 0.34);
  } else if (kind === "steps") {
    put(0x8a6a42, -0.62, y + 0.4, 0, 1.2, 0.8, 1.2); put(0x7a5a36, 0.62, y + 0.8, 0, 1.2, 1.6, 1.2);
    put(paint, -0.62, y + 0.81, 0, 1.22, 0.04, 0.12); put(paint, 0.62, y + 1.61, 0, 1.22, 0.04, 0.12);
  } else if (kind === "rail") { // a steel box rail to balance on
    const w = 3.2 * k;
    for (const u of [-1, 0, 1]) { put(0x3a3d40, u * (w / 2 - 0.12), y + 0.46, 0, 0.09, 0.92, 0.09); put(0x3a3d40, u * (w / 2 - 0.12), y + 0.02, 0, 0.3, 0.04, 0.3); }
    put(paint, 0, y + 0.98, 0, w, 0.12, 0.14);
  } else if (kind === "posts") { // from one to the next, each a little higher
    for (let i = 0; i < 3; i++) { const h = 0.55 + i * 0.4; put(0x8d877c, (i - 1) * 1.35, y + h / 2, (i % 2 ? 1 : -1) * 0.18, 0.5, h, 0.5); put(paint, (i - 1) * 1.35, y + h + 0.02, (i % 2 ? 1 : -1) * 0.18, 0.52, 0.04, 0.52); }
  }
}
export const PIECE_SIZE = { wall: [2.7, 0.35], high: [2.9, 0.4], steps: [2.5, 1.25], rail: [3.3, 0.4], posts: [3.3, 0.9] };

/** The whole course on a big flat roof: hurdles down one side, a tall panel to run along on the other, the rest between. */
export function roofCourse(box, arch, detail, lx, y, lz, w, d, rnd) {
  const along = w >= d, W = (along ? w : d) - 1.6, D = (along ? d : w) - 1.6;
  const at = (u0, v0, turn) => (c, u, yy, v, su, sy, sv) => {
    if (turn) { [u, v] = [v, u]; [su, sv] = [sv, su]; }
    u += u0; v += v0;
    arch.push({ geo: box, color: c, pos: along ? [lx + u, yy, lz + v] : [lx + v, yy, lz + u], scale: along ? [su, sy, sv] : [sv, sy, su] });
  };
  const mat = (c, u, v, su, sv) => detail.push({ geo: box, color: c, pos: along ? [lx + u, y + 0.04, lz + v] : [lx + v, y + 0.04, lz + u], scale: along ? [su, 0.07, sv] : [sv, 0.07, su] });
  // hurdles, one after the other
  const n = Math.min(3, Math.floor((W - 3.4) / 2.9) + 1), vA = -D / 2 + 1.2;
  for (let i = 0; i < n; i++) roofPiece("wall", at(-W / 2 + 2 + i * 2.9, vA, true), y, rnd, 0.72);
  mat(0x2f5f86, -W / 2 + 2 + (n - 1) * 1.45, vA, (n - 1) * 2.9 + 2.6, 2.1);
  // blocks up to a long panel: run along its side, or walk along the top
  const pl = W * 0.56, pv = D / 2 - 0.5, put = at(W / 2 - pl / 2 - 0.2, pv, false);
  put(0x8f8a80, 0, y + 1.5, 0, pl, 3, 0.26); put(0xd9a91f, 0, y + 0.9, 0, pl + 0.01, 0.12, 0.27); put(0xd9a91f, 0, y + 2.2, 0, pl + 0.01, 0.12, 0.27); put(0x6f6b64, 0, y + 3.04, 0, pl + 0.06, 0.08, 0.34);
  roofPiece("steps", at(W / 2 - pl - 1.7, pv - 0.35, false), y, rnd);
  // between them: a rail, a wall to climb, posts
  if (D > 7.4) {
    roofPiece("rail", at(-W / 2 + 2.2, 0.2, false), y, rnd, 1);
    roofPiece("high", at(W / 2 - 1.1, -0.4, true), y, rnd, 0.9);
    if (W > 10.5) roofPiece("posts", at(1.2, 0.3, false), y, rnd);
  }
}
