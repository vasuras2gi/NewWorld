// Lamps, grilles, mirrors, handles, plates...: everything that is built onto the cut skin.
import * as C from './core.mjs'; import { M as MT } from './mats.mjs';
const { keep, drop, fold, push, flip, mirror, lathe, tube, plate, rbox, rrect, circle, xf, hit, stick, normalAt, frame, unit, cross, mesh, join } = C;
export const EDGE = [[0.0012, 0.0006, 40], [0.002, 0.004, 90]];
/** Well behind a cut region: walls facing in and a floor. */
export function well(A, depth, mWall, mFloor = mWall, wallTo = 0) {
  const D = fold(A, [[0, 0.001, 90], [wallTo, depth, 90]], { from: 0, m2: mWall })[1], F = push(A, -depth); F.m = mFloor; return [flip(D), F];
}
/** Round lamp unit facing -z, centre of the glass at the origin. */
export function projector(r, { ring = MT.satin, glass = MT.head, depth = 0.04 } = {}) {
  const T = (P, s, m) => xf(lathe(P, s, m), { r: [0, Math.PI / 2, 0] });
  const dome = [...Array(6)].map((_, i) => { const q = (i / 5) * 1.25; return [Math.sin(q) * r * 0.86, 0.012 * Math.cos(q)]; });
  return [T(dome, 18, glass), T([[r * 0.80, 0.0], [r * 0.90, 0.010], [r, 0.008], [r * 1.02, 0.0, 1], [r * 1.02, -depth]], 18, ring)];
}
export function headlamp(K, q, S) {
  const { A, g } = q, H = S.lamp, out = []; const L = fold(A, EDGE)[0]; L.m = MT.lens; out.push(L);
  out.push(...well(A, H.depth ?? 0.06, MT.bowlDark, MT.bowlDark));
  const inner = push(A, -(H.depth ?? 0.06) * 0.55);
  for (const [x, y, r, k, dz = 0] of H.units) { // projector / reflector barrels
    const p = hit(K.f, [x, y, -3.2], [0, 0, 1]), P = projector(r, { ring: k === 'c' ? MT.chrome : MT.satin, depth: 0.05 }); for (const M of P) out.push(xf(M, { t: [p[0], p[1], p[2] + 0.022 + dz] }));
  }
  if (H.drl) { const band = (x, y, z) => Math.max(g(x, y, z) + H.drl.in, -(g(x, y, z) + H.drl.in + H.drl.w), H.drl.clip ? H.drl.clip(x, y, z) : -1); const D = push(keep(A, band, K.f), -0.012); D.m = MT.drl; const F = fold(D, [[0, 0.02, 90]], { from: 0, m2: MT.drl }); out.push(D, F[1] || mesh()); }
  if (H.brow) { const B = push(keep(A, (x, y, z) => Math.max(g(x, y, z) + H.brow.in, -(g(x, y, z) + H.brow.in + H.brow.w), H.brow.clip(x, y, z)), K.f), -0.014); B.m = MT.bowl; out.push(B, ...fold(B, [[0, 0.02, 90]], { from: 0, m2: MT.bowlDark }).slice(1)); }
  if (H.ind) { const B = push(keep(A, (x, y, z) => Math.max(g(x, y, z) + 0.008, H.ind(x, y, z)), K.f), -0.01); B.m = MT.ind; out.push(B); }
  return out;
}
export function taillamp(K, q, S) {
  const { A, g } = q, H = S.rearLamp, out = []; let R = A;
  const part = (m, fn, d) => { const P = keep(R, fn, K.f); R = drop(R, fn, K.f); if (!P.t.length) return; const Q = push(P, -d); Q.m = m; out.push(Q, ...(d ? well(P, d, MT.bowlDark).slice(0, 1) : [])); };
  for (const b of H.bars) part(MT[b.m], (x, y, z) => Math.max(g(x, y, z) + (b.in ?? 0.008), b.fn(x, y, z, g)), b.d ?? 0.003);
  const L = fold(R, EDGE)[0]; L.m = H.base ? MT[H.base] : MT.tailLens; out.push(L); return out;
}
/** Recessed opening with slats (pattern: distance function in x,y; negative = bar) and an optional frame. */
export function grille(K, q, G) {
  const { A, g } = q, out = []; out.push(...well(A, G.depth ?? 0.05, MT.gap, MT.gap));
  let I = A;
  if (G.frame) { const F = push(keep(A, (x, y, z) => -(g(x, y, z) + G.frame), K.f), G.frameUp ?? 0.003), [a] = fold(F, [[0.0015, 0.001, 45], [0.003, 0.004, 90], [0.003, 0.02, 90]]); a.m = MT[G.frameM ?? 'chrome']; out.push(a); I = keep(A, (x, y, z) => g(x, y, z) + G.frame, K.f); }
  const B = push(keep(I, G.pattern, K.f), -(G.sink ?? 0.01)); if (B.t.length) { const [a] = fold(B, [[0.001, 0.001, 45], [0.001, 0.016, 90]]); a.m = MT[G.m ?? 'black']; out.push(a); }
  return out;
}
export const slats = (step, w, y0 = 0) => (x, y) => Math.abs(C.clamp(((((y - y0) / step) % 1) + 1) % 1) - 0.5) * step - w / 2;
export const honey = (s, w) => (x, y) => { // hexagon mesh
  const q = x / s, r = y / (s * 0.866); let best = 9; const j0 = Math.floor(r); for (let j = j0; j <= j0 + 1; j++) { const o = j & 1 ? 0.5 : 0, i = Math.round(q - o); for (const a of [i - 1, i, i + 1]) { const dx = Math.abs((a + o) * s - x), dy = Math.abs(j * s * 0.866 - y); best = Math.min(best, Math.max(dx, dx * 0.5 + dy * 0.866)); } } return -(best - (s / 2 - w / 2));
};
export function mirrorCap(S) { // right-hand door mirror; origin at the foot on the door, x outwards
  const B = S.mirror, w = B.w ?? 0.115, h = B.h ?? 0.068, d = B.d ?? 0.055, cx = B.out ?? 0.17, cy = B.up ?? 0.085;
  const f = (x, y, z) => { const u = (x - cx) / w, v = (y - cy) / (h * (1 + 0.12 * u)), t = z / d; let q = (Math.pow(Math.abs(u) ** 3 + Math.abs(v) ** 3 + Math.abs(t) ** 2.4, 1 / 2.8) - 1) * Math.min(w, h, d) * 1.05; q = C.smax(q, z - 0.024, 0.012); return C.smin(q, C.sdCap(x, y, z * 0.75, [-0.02, 0, 0], [cx - w * 0.55, cy - h * 0.55, 0.0], 0.019), 0.03); };
  const M = C.surface(f, [-0.05, -0.06, -0.09, cx + w + 0.03, cy + h + 0.04, 0.05], 0.006), foot = (x, y) => y - (cy - h * 0.45) - (x - cx) * 0.12;
  const back = (x, y, z) => Math.max(0.0205 - z, C.sdBox(x - cx, y - cy, 0, w * 0.86, h * 0.8, 1, 0.045)); C.refine(M, back, 0.01, 0.004, f, 1);
  const [G, R] = C.cut(M, back, f), [lo, up] = C.cut(R, foot, f); const g2 = push(G, -0.004); g2.m = MT.chrome; lo.m = MT.black; up.m = B.black ? MT.gloss : MT.paint; const W = well(G, 0.004, MT.black)[0];
  return [g2, W, lo, up];
}
export function handle(len = 0.17, m = MT.paint) { const b = xf(C.surface((x, y, z) => C.sdBox(x, y, z - 0.018 + (x / len) ** 2 * 0.05, len / 2, 0.0115, 0.0065, 0.006), [-len / 2 - 0.01, -0.03, -0.02, len / 2 + 0.01, 0.03, 0.04], 0.005), {}); b.m = m; return [b, xf(rbox(0.02, 0.016, 0.022, 0.004, 1, m), { t: [-len / 2 + 0.016, 0, 0.004] }), xf(rbox(0.02, 0.016, 0.022, 0.004, 1, m), { t: [len / 2 - 0.016, 0, 0.004] })]; }
/** Flat textured card, uv rectangle [u0,v0,u1,v1] of the decal sheet; faces +z. */
export function card(w, h, uv, m = MT.tex) { const M = mesh(m); M.uv = []; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { C.add(M, (x * w) / 2, (y * h) / 2, 0, 0, 0, 1); M.uv.push(x < 0 ? uv[0] : uv[2], y < 0 ? uv[1] : uv[3]); } M.t.push(0, 1, 2, 0, 2, 3); return M; }
export function licence(uv, w = 0.5, h = 0.115) { return [xf(rbox(w + 0.016, h + 0.016, 0.008, 0.004, 1, MT.black), {}), xf(card(w, h, uv), { t: [0, 0, 0.0052] })]; }
export function wiper(K, x0, x1, y0, dy) { // lies on the windscreen
  const P = (x, y) => { const p = hit(K.f, [x, y, -2], [0, 0, 1]), n = normalAt(K.f, p); return (o) => [p[0] + n[0] * o, p[1] + n[1] * o, p[2] + n[2] * o]; }, a = P(x0, y0)(0.012), b = P(C.lerp(x0, x1, 0.55), y0 + dy * 0.55)(0.026), blade = []; for (let i = 0; i <= 6; i++) blade.push(P(C.lerp(x0 + (x1 - x0) * 0.12, x1, i / 6), y0 + dy * (0.12 + 0.88 * (i / 6)) - 0.012)(0.007));
  return [tube([a, b], [0.0075, 0.004], 6, MT.black), tube(blade, 0.0048, 4, MT.rubber), xf(rbox(0.03, 0.03, 0.03, 0.01, 1, MT.black), { t: a })];
}
export const finAntenna = (K, z) => { const p = hit(K.f, [0, 2.4, z], [0, -1, 0]); const f = (x, y, t) => { const h = 0.062 * C.clamp((t + 0.085) / 0.12) ** 0.8, w = 0.026 * (1 - (Math.max(0, y) / 0.08) ** 1.4) * C.ss(-0.1, -0.02, t) + 0.001; return C.smax(C.smax(Math.abs(x) - w, y - h, 0.012), Math.max(-0.02 - y, Math.abs(t + 0.02) - 0.075), 0.02); }; const M = C.surface(f, [-0.04, -0.025, -0.12, 0.04, 0.09, 0.08], 0.005); M.m = MT.paint; return xf(M, { t: [p[0], p[1], p[2]] }); };
export const exhaust = (x, y, z, r = 0.036, w = 1) => { const T = (P, m) => xf(lathe(P, 20, m), { r: [0, -Math.PI / 2, 0], s: [w, 1, 1], t: [x, y, z] }); return [T([[r - 0.004, -0.05], [r - 0.004, 0.0], [r, 0.004], [r + 0.003, 0], [r + 0.003, -0.16]], MT.chrome), T([[0, -0.05], [r - 0.003, -0.05]], MT.gap)]; };

// ---- equipment ---------------------------------------------------------------------------------------------------
const at = (M, x, y, z, r) => xf(M, { t: [x, y, z], ...(r ? { r } : {}) });
/** Police light bar; y = 0 is the roof below its feet. */
export function lightBar(w = 1.12, far = false) {
  const n = 4, s = (w / 2 - 0.075) / n, out = [];
  if (far) return [at(rbox(w, 0.05, 0.26, 0.01, 1, MT.black), 0, 0.045, 0), at(rbox(w / 2 - 0.07, 0.055, 0.24, 0.01, 1, MT.sirenR), -w / 4 - 0.03, 0.093, 0), at(rbox(w / 2 - 0.07, 0.055, 0.24, 0.01, 1, MT.sirenB), w / 4 + 0.03, 0.093, 0)];
  out.push(at(rbox(w + 0.02, 0.03, 0.285, 0.013, 2, MT.black), 0, 0.05, 0), at(rbox(w - 0.02, 0.012, 0.2, 0.004, 1, MT.satin), 0, 0.034, 0));
  for (const k of [-1, 1]) { for (let i = 0; i < n; i++) { const e = i === n - 1; out.push(at(rbox(s - 0.007, 0.058, e ? 0.225 : 0.262, e ? 0.026 : 0.016, 2, k < 0 ? MT.sirenR : MT.sirenB), k * (0.066 + s * (i + 0.5)), 0.092, 0)); if (i) out.push(at(rbox(0.006, 0.05, 0.25, 0.002, 1, MT.gap), k * (0.066 + s * i), 0.09, 0)); }
    out.push(at(rbox(0.05, 0.05, 0.19, 0.008, 1, MT.black), k * 0.42, 0.018, 0), at(rbox(0.035, 0.006, 0.12, 0.002, 1, MT.steel), k * 0.47, 0.0, 0)); }
  out.push(at(rbox(0.118, 0.056, 0.24, 0.014, 2, MT.black), 0, 0.09, 0), at(rbox(0.09, 0.03, 0.006, 0.002, 1, MT.white), 0, 0.09, -0.121), at(rbox(0.09, 0.03, 0.006, 0.002, 1, MT.white), 0, 0.09, 0.121)); return out;
}
/** Push bumper: two uprights with rubber pads and cross tubes. */
export function pushBar({ z, y0, y1, x = 0.26, w = 0.86 }, far = false) {
  const h = y1 - y0, out = []; for (const s of [-1, 1]) { out.push(at(rbox(0.045, h, 0.05, 0.012, 1, MT.black), s * x, (y0 + y1) / 2, z)); if (!far) out.push(at(rbox(0.052, h * 0.86, 0.02, 0.008, 1, MT.rubber), s * x, (y0 + y1) / 2, z - 0.032), at(rbox(0.03, 0.05, 0.16, 0.006, 1, MT.black), s * x, y0 + 0.07, z + 0.09), at(rbox(0.03, 0.05, 0.12, 0.006, 1, MT.black), s * x, y1 - 0.13, z + 0.07)); }
  for (const [q, l] of far ? [[0.5, 1]] : [[0.16, 0.82], [0.56, 1], [0.9, 0.8]]) out.push(tube([[-w * l * 0.5, y0 + h * q, z + 0.035], [-w * l * 0.42, y0 + h * q, z], [w * l * 0.42, y0 + h * q, z], [w * l * 0.5, y0 + h * q, z + 0.035]], 0.019, far ? 4 : 10, MT.black)); return out;
}
export function spotLamp() { const T = (P, m, n = 18) => xf(lathe(P, n, m), { r: [0, Math.PI / 2, 0] }); return [T([[0.0, 0.052], [0.03, 0.05], [0.05, 0.03], [0.057, 0.0], [0.058, -0.03], [0.05, -0.034]], MT.black).t ? xf(T([[0.0, 0.05], [0.03, 0.047], [0.05, 0.03], [0.058, 0.0], [0.058, -0.03]], MT.black), { r: [0, Math.PI, 0] }) : null, at(T([[0, 0.008], [0.03, 0.006], [0.052, 0]], MT.head), 0, 0, -0.024), tube([[0.02, -0.05, 0.01], [0.05, -0.1, 0.04]], 0.009, 6, MT.black)].filter(Boolean); }
/** Taxi roof board, printed and lit on both faces. */
export function roofSign(far = false) {
  const f = (x, y, z) => { const t = C.clamp((y - 0.03) / 0.16); return C.smax(C.smax(Math.abs(x) - 0.3 + t * 0.035, (Math.abs(z) - 0.085 + t * 0.03) * 0.98, 0.03), Math.abs(y - 0.105) - 0.075, 0.03); };
  if (far) return [at(rbox(0.58, 0.15, 0.13, 0.01, 1, MT.yellow), 0, 0.105, 0)];
  const M = C.surface(f, [-0.32, 0.01, -0.11, 0.32, 0.2, 0.11], 0.012); M.m = MT.yellow; const a = 0.185, out = [M, at(rbox(0.5, 0.025, 0.13, 0.008, 1, MT.black), 0, 0.02, 0)];
  for (const k of [1, -1]) out.push(xf(xf(card(0.52, 0.115, [0, 0.57, 0.25, 0.64]), { r: [-a, 0, 0], t: [0, 0.104, 0.0735] }), { r: [0, k > 0 ? 0 : Math.PI, 0] }));
  for (const s of [-1, 1]) out.push(at(rbox(0.05, 0.03, 0.15, 0.008, 1, MT.rubber), s * 0.19, 0.002, 0)); return out;
}
/** What an open bonnet shows. y: top of the block below, z: middle, w and l: size of the bay. */
export function engine({ y, z, w = 1.2, l = 0.9, h = 0.13 }) {
  const out = [], P = (M, x, Y, Z, r) => out.push(at(M, x, y + Y, z + Z, r)); const u = h / 0.13;
  P(rbox(0.56, 0.11 * u, 0.5, 0.03, 2, MT.black), 0.02, 0.055 * u, 0.02); for (let i = -2; i <= 2; i++) P(rbox(0.018, 0.012, 0.4, 0.004, 1, MT.dark), 0.02 + i * 0.075, 0.112 * u, 0.02); P(rbox(0.16, 0.012, 0.05, 0.004, 1, MT.satin), 0.02, 0.116 * u, -0.17);
  P(rbox(0.24, 0.15 * u, 0.17, 0.012, 1, MT.gloss), w * 0.38, 0.07 * u, 0.26); for (const s of [-1, 1]) P(xf(lathe([[0, 0.02], [0.012, 0.02], [0.014, 0]], 10, s < 0 ? MT.red : MT.steel), { r: [0, 0, Math.PI / 2] }), w * 0.38 + s * 0.08, 0.145 * u, 0.26); P(rbox(0.25, 0.01, 0.03, 0.003, 1, MT.steel), w * 0.38, 0.15 * u, 0.26);
  P(rbox(0.17, 0.12 * u, 0.15, 0.03, 2, MT.white), -w * 0.38, 0.06 * u, 0.24); P(xf(lathe([[0, 0.022], [0.026, 0.02], [0.03, 0]], 14, MT.black), { r: [0, 0, Math.PI / 2] }), -w * 0.38, 0.12 * u, 0.24);
  P(rbox(0.24, 0.11 * u, 0.24, 0.03, 2, MT.black), w * 0.34, 0.045 * u, -0.14); out.push(tube([[w * 0.3, y + 0.05, z - 0.16], [w * 0.2, y + 0.08 * u, z - 0.3], [0.02, y + 0.075 * u, z - 0.27], [0.02, y + 0.06, z - 0.18]].map((q) => q), 0.034, 10, MT.black));
  P(rbox(w * 0.94, 0.05, 0.06, 0.012, 1, MT.black), 0, 0.03, -l * 0.5); P(rbox(w * 0.7, 0.03, 0.12, 0.01, 1, MT.galv), 0, 0.0, -l * 0.42); P(xf(lathe([[0, 0.016], [0.03, 0.014], [0.032, 0]], 14, MT.dark), { r: [0, 0, Math.PI / 2] }), -w * 0.1, 0.055, -l * 0.5);
  for (const s of [-1, 1]) { P(xf(lathe([[0, 0.035], [0.04, 0.034], [0.085, 0.012], [0.1, -0.05]], 18, MT.under), { r: [0, 0, Math.PI / 2] }), s * w * 0.47, 0.03, 0.06); P(xf(lathe([[0, 0.045], [0.018, 0.044], [0.02, 0.03]], 10, MT.steel), { r: [0, 0, Math.PI / 2] }), s * w * 0.47, 0.03, 0.06); }
  out.push(tube([[-0.22, y + 0.09 * u, z + 0.1], [-0.36, y + 0.11 * u, z + 0.02], [-w * 0.36, y + 0.09 * u, z + 0.18]], 0.012, 6, MT.rubber), tube([[0.28, y + 0.08 * u, z + 0.16], [0.36, y + 0.13 * u, z + 0.2], [w * 0.33, y + 0.15 * u, z + 0.26]], 0.008, 6, MT.red)); return out;
}

/** Roof rail of the right-hand side. */
export function roofRail(K, { x, z0, z1, m = 'satin', r = 0.016 }) { const Y = (z) => hit(K.f, [x, 3, z], [0, -1, 0])[1], P = []; for (let i = 0; i <= 10; i++) { const u = i / 10, z = C.lerp(z0, z1, u); P.push([x, Y(z) + (i === 0 || i === 10 ? 0.0 : 0.045), z]); } return [tube(P, r, 8, MT[m]), at(rbox(0.04, 0.05, 0.09, 0.012, 1, MT.black), x, Y(z0 + 0.06) + 0.018, z0 + 0.06), at(rbox(0.04, 0.05, 0.09, 0.012, 1, MT.black), x, Y(z1 - 0.06) + 0.018, z1 - 0.06), at(rbox(0.036, 0.04, 0.05, 0.01, 1, MT.black), x, Y((z0 + z1) / 2) + 0.016, (z0 + z1) / 2)]; }
/** Rear wing on two struts. */
export function wing(K, { y, z, w = 1.5, c = 0.27, m = 'gloss', x = 0.48, plates = true }) {
  const foil = (X, Y, Z) => { const u = (Z - z) / c + 0.5, yy = Y - y - 0.03 * (u - 0.5) * 2 + 0.02 * (X / (w / 2)) ** 4, th = 0.017 * Math.sqrt(C.clamp(u) + 0.02) * (1.3 - C.clamp(u)) * 2; return C.smax(C.smax(Math.abs(yy) - th, Math.abs(u - 0.5) * c - c / 2, 0.006), Math.abs(X) - w / 2, 0.006); };
  const M = C.surface(foil, [-w / 2 - 0.02, y - 0.09, z - c / 2 - 0.02, w / 2 + 0.02, y + 0.09, z + c / 2 + 0.02], 0.011); M.m = MT[m]; const out = [M];
  for (const s of [-1, 1]) { const b = hit(K.f, [s * x, 3, z - 0.05], [0, -1, 0])[1]; out.push(at(rbox(0.016, y - b + 0.02, 0.09, 0.005, 1, MT.black), s * x, (y + b) / 2 - 0.01, z - 0.02, [0.16, 0, 0])); if (plates) out.push(at(rbox(0.012, 0.11, c + 0.03, 0.004, 1, MT.black), s * (w / 2 + 0.004), y - 0.02, z)); }
  return out; }
/** Vertical fins below the rear bumper, right-hand side. */
export function diffuserFins(K, { y0, y1, z, l = 0.3, xs, m = 'black' }) { return xs.map((x) => at(rbox(0.012, y1 - y0, l, 0.004, 1, MT[m]), x, (y0 + y1) / 2, z - l / 2, [0.12, 0, 0])); }
/** Splitter under the front bumper, right-hand half. */
export function frontLip(K, { y, x1, out: o = 0.045, th = 0.014, m = 'black' }) { const M = mesh(MT[m]), n = 16, P = []; for (let i = 0; i <= n; i++) { const x = (i / n) * x1, p = hit(K.f, [x, y + 0.05, -3.4], [0, 0, 1]), g = unit([normalAt(K.f, p)[0], 0, normalAt(K.f, p)[2]]); P.push([p, g]); } P.forEach(([p, g], i) => { const a = [p[0] - g[0] * 0.08, p[2] - g[2] * 0.08], b = [p[0] + g[0] * o, p[2] + g[2] * o]; C.add(M, a[0], y + th, a[1], 0, 1, 0); C.add(M, b[0], y + th * 0.6, b[1], 0, 1, 0); C.add(M, b[0], y + th * 0.6, b[1], g[0], 0, g[2]); C.add(M, b[0], y - th * 0.4, b[1], g[0], 0, g[2]); C.add(M, b[0], y - th * 0.4, b[1], 0, -1, 0); C.add(M, a[0], y - th * 0.4, a[1], 0, -1, 0); if (i) for (const k of [0, 2, 4]) { const q = (i - 1) * 6 + k, r = i * 6 + k; M.t.push(q, q + 1, r, r, q + 1, r + 1); } }); return [M]; }
