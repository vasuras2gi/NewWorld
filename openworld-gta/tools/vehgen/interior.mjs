// Cabin: seats, dashboard, console, door cards, steering wheel. All sized from S.cab.
import * as C from './core.mjs'; import { M as MT } from './mats.mjs'; import { card } from './parts.mjs';
const { smin, smax, sdBox, sdCap, surface, keep, drop, cut, push, flip, xf, rbox, tube, lathe, poly, mesh, clamp, ss, rrect, plate, join, refine } = C;
const tilt = (a, o, f) => { const c = Math.cos(a), s = Math.sin(a); return (x, y, z) => { const v = y - o[1], w = z - o[2]; return f(x - o[0], c * v + s * w, c * w - s * v); }; };
/** Seat, hip point at the origin, facing -z. a = lean of the backrest. */
export function seat({ a = 0.36, w = 0.5, sport = 0, h = 0.66, head = true, m = 'seat', m2 = 'seat2' } = {}) {
  const k = w / 0.5, bo = 0.045 + sport * 0.02;
  const cush = (x, y, z) => { const e = 0.03 * ss(-0.25, -0.45, z); let d = sdBox(x, y + 0.158 + e, z + 0.17, 0.25 * k, 0.072, 0.275, 0.055); for (const s of [-1, 1]) d = smin(d, sdCap(x, y, z, [s * 0.212 * k, -0.075 + sport * 0.02, 0.06], [s * 0.21 * k, -0.092, -0.38], bo), 0.05); return d; };
  const back = tilt(a, [0, 0, 0], (x, y, z) => { const n = 1 + 0.18 * ss(0.3, 0.62, y); let d = sdBox(x * n, y - h / 2 + 0.05, z - 0.115, 0.232 * k, h / 2, 0.052, 0.05); for (const s of [-1, 1]) d = smin(d, sdCap(x * n, y, z, [s * 0.205 * k, 0.02, 0.055], [s * 0.2 * k, h * 0.76, 0.075 - sport * 0.02], bo), 0.05); return d; });
  const f = (x, y, z) => smin(cush(x, y, z), back(x, y, z), 0.03), out = [];
  const M = surface(f, [0, -0.27, -0.48, 0.3 * k + 0.03, h + 0.06, 0.48], 0.0125, { half: true }), ins = (x, y, z) => Math.abs(x) - 0.148 * k; refine(M, ins, 0.01, 0.008, f, 1);
  const [I, O] = cut(M, ins, f); I.m = MT[m]; O.m = MT[m2]; out.push(I, C.mirror(I), O, C.mirror(O));
  if (head) { const hr = tilt(a, [0, 0, 0], (x, y, z) => sdBox(x, y - h - 0.09, z - 0.075 + (y - h) * 0.12, 0.13, 0.085, 0.045, 0.043)); const H = surface(hr, [-0.17, h - 0.1, -0.05, 0.17, h + 0.27, 0.55], 0.0125); H.m = MT[m2]; out.push(H); const c = Math.cos(a), s = Math.sin(a), q = (x, y, z) => [x, c * y - s * z, s * y + c * z]; for (const x of [-0.055, 0.055]) out.push(tube([q(x, h - 0.08, 0.11), q(x, h + 0.06, 0.08)], 0.006, 6, MT.chrome, false)); }
  return out;
}
export function bench({ w = 1.32, a = 0.42, h = 0.6, heads = 3, m = 'seat', m2 = 'seat2' } = {}) {
  const f = (x, y, z) => { const b = tilt(a, [0, 0, 0], (X, Y, Z) => sdBox(X, Y - h / 2 + 0.05, Z - 0.11, w / 2 - 0.01, h / 2, 0.06, 0.05) - 0.012 * Math.cos(clamp(X / 0.22, -3, 3) * Math.PI) * 0.6)(x, y, z); return smin(sdBox(x, y + 0.165, z + 0.14, w / 2, 0.08, 0.27, 0.055), b, 0.03); };
  const M = surface(f, [0, -0.28, -0.46, w / 2 + 0.04, h + 0.05, 0.5], 0.016, { half: true }), ins = (x, y, z) => { const u = Math.abs(Math.abs(x) - w * 0.27); return u - 0.15; }; const [I, O] = cut(M, ins, f); I.m = MT[m]; O.m = MT[m2]; const out = [I, C.mirror(I), O, C.mirror(O)];
  for (const x of heads === 3 ? [-w * 0.27, 0, w * 0.27] : [-w * 0.27, w * 0.27]) { const H = surface(tilt(a, [0, 0, 0], (X, y, z) => sdBox(X - x, y - h - 0.05, z - 0.1, 0.125, 0.07, 0.04, 0.038)), [x - 0.16, h - 0.2, 0, x + 0.16, h + 0.16, 0.55], 0.014); H.m = MT[m2]; out.push(H); }
  return out;
}
/** Steering wheel in its own frame: centre at the origin, faces +z (the driver). */
export function steering({ r = 0.182, sport = 0, m = 'dash' } = {}) {
  const f = (x, y, z) => { const yy = y < -r * 0.72 && sport ? y * 1.07 : y, q = Math.hypot(x, yy) - r; let d = Math.hypot(q, z * 0.92) - 0.0155; const hub = sdBox(x, y + 0.012, z + 0.022, 0.066, 0.052, 0.022, 0.02);
    let sp = 1; for (const s of [-1, 1]) sp = Math.min(sp, sdBox(x - s * r * 0.55, y + 0.006 + Math.abs(x) * 0.05, z + 0.02 - (Math.abs(x) / r) ** 3 * 0.018, r * 0.5, 0.017, 0.008, 0.007)); sp = Math.min(sp, sdBox(x, y + r * 0.55, z + 0.02 - (Math.abs(y) / r) ** 3 * 0.018, 0.02 + 0.012 * sport, r * 0.5, 0.008, 0.007)); return smin(d, smin(hub, sp, 0.016), 0.012); };
  const M = surface(f, [-r - 0.03, -r - 0.03, -0.07, r + 0.03, r + 0.03, 0.03], 0.0062); M.m = MT[m];
  const out = [M]; for (const s of [-1, 1]) { const b = rbox(0.05, 0.022, 0.006, 0.003, 1, MT.gloss); out.push(xf(b, { t: [s * 0.098, -0.008, -0.007] })); for (let k = 0; k < 3; k++) out.push(xf(rbox(0.011, 0.011, 0.004, 0.002, 1, MT.satin), { t: [s * (0.083 + k * 0.015), -0.008, -0.0035] })); }
  out.push(xf(lathe([[0, 0.0045], [0.014, 0.003], [0.016, 0]], 16, MT.chrome), { r: [0, -Math.PI / 2, 0], t: [0, -0.012, 0.0] }), tube([[0, -0.012, -0.03], [0, -0.012, -0.22]], [0.045, 0.05], 12, MT.black, false), tube([[0.02, 0.0, -0.07], [0.115, 0.012, -0.075]], 0.007, 6, MT.black), tube([[-0.02, 0.0, -0.07], [-0.115, 0.012, -0.075]], 0.007, 6, MT.black));
  return out;
}
export function interior(K, S, uv) {
  const B = S.cab, out = [], P = (...a) => out.push(...a), sx = B.x, hw = B.half, hy = B.hip[0], hz = B.hip[1], top = B.dashTop, zd = B.dashZ, zf = B.dashFront, fl = B.floor;
  // dashboard: a swept profile with a hood over the instruments and a centre stack
  const prof = poly([[zf - 0.02, top - 0.1], [zf, top - 0.01], [zf + 0.24, top], [zd - 0.05, top - 0.03], [zd, top - 0.09], [zd - 0.03, top - 0.2], [zd - 0.1, top - 0.3], [zd - 0.3, top - 0.34], [zf - 0.02, top - 0.34]], 0.03);
  const dw = B.dashHalf ?? hw + 0.28, dash = (x, y, z) => { let d = smax(prof(z, y), Math.abs(x) - dw, 0.03); d = smin(d, sdBox(x + sx, y - top - 0.012, z - zd + 0.10 + (x + sx) ** 2 * 0.6, 0.185, 0.04, 0.10, 0.035), 0.05); const c = sdBox(x, y - top + 0.2, z - zd + 0.03 + (top - y) * 0.12, 0.13, 0.2, 0.1, 0.03); return Math.max(smin(d, c, 0.04), K.f(x, y, z) + 0.028); };
  const D = surface(dash, [-dw - 0.03, top - 0.42, zf - 0.06, dw + 0.03, top + 0.07, zd + 0.12], 0.016), low = (x, y, z) => y - (top - 0.105) + Math.abs(x) * 0.02; const [lo, up] = cut(refine(D, low, 0.01, 0.01, dash, 1), low, dash); lo.m = MT[B.lowM ?? 'dash2']; up.m = MT.dash; P(lo, up);
  const at = (x, y) => C.hit(dash, [x, y, 1], [0, 0, -1]), on = (M, x, y, o = 0) => C.stick(M, dash, at(x, y), { off: o });
  P(...[-hw + 0.1, -0.085, 0.085, hw - 0.1].flatMap((x) => { const y = top - 0.075; return [on(rbox(0.12, 0.05, 0.012, 0.012, 2, MT.black), x, y, 0.001), ...[-0.012, 0, 0.012].map((q) => on(rbox(0.1, 0.004, 0.006, 0.002, 1, MT.satin), x, y + q, 0.0065))]; }));
  P(xf(rbox(hw * 0.95, 0.012, 0.01, 0.004, 1, MT[B.trim ?? 'satin']), { t: [hw * 0.42, top - 0.125, at(hw * 0.4, top - 0.125)[2] + 0.002] }));
  const scr = xf(join([rbox(0.25, 0.14, 0.014, 0.008, 2, MT.gloss)]), {}); const sp = [0, top + 0.025, zd - 0.045]; P(xf(scr, { t: sp, r: [-0.16, 0, 0] }), xf(card(0.23, 0.12, uv.screen, MT.screen), { t: [sp[0], sp[1] + 0.0013, sp[2] + 0.0085], r: [-0.16, 0, 0] }));
  { const c = [-sx, top + 0.03, zd + 0.012], r = [-0.28, 0, 0]; P(xf(rbox(0.3, 0.105, 0.016, 0.008, 2, MT.gloss), { t: c, r }), xf(card(0.28, 0.088, uv.cluster, MT.screen), { t: [c[0], c[1] + 0.0025, c[2] + 0.0088], r })); }
  for (let i = 0; i < 3; i++) P(on(xf(lathe([[0, 0.02], [0.016, 0.02], [0.019, 0.012], [0.02, 0]], 14, MT.satin), { r: [0, -Math.PI / 2, 0] }), -0.07 + i * 0.07, top - 0.215, 0));
  P(on(rbox(0.36, 0.13, 0.006, 0.006, 1, MT[B.lowM ?? 'dash2']), sx, top - 0.21, 0.003), on(rbox(0.06, 0.014, 0.008, 0.004, 1, MT.satin), sx, top - 0.165, 0.008));
  // floor, bulkheads, tunnel, console
  let wallTop = top - 0.04; while (wallTop < top + 0.1 && K.f(hw + 0.08, wallTop + 0.01, zf - 0.09) < -0.012) wallTop += 0.005; // no gap between dashboard and windscreen
  const z1 = B.rearZ; P(xf(rbox(hw * 2 + 0.1, 0.03, z1 - zf + 0.2, 0.01, 1, MT.carpet), { t: [0, fl, (zf + z1) / 2 + 0.1] }), xf(rbox(B.wallW ?? hw * 2 + 0.16, wallTop - fl + 0.04, 0.04, 0.01, 1, MT.gap), { t: [0, (wallTop + fl) / 2 - 0.02, zf - 0.07] }));
  const con = (x, y, z) => { let d = sdBox(x, y - fl - 0.1, z - (zd + hz) / 2 - 0.05, 0.105, 0.13, (hz - zd) / 2 + 0.32, 0.03); return smin(d, sdBox(x, y - fl - 0.24, z - hz - 0.1, 0.085, 0.07, 0.17, 0.035), 0.05); }; const CM = surface(con, [-0.14, fl - 0.06, zd - 0.4, 0.14, fl + 0.36, hz + 0.45], 0.016); CM.m = MT.dash; P(CM);
  const cy = fl + 0.228; P(xf(rbox(0.12, 0.008, 0.2, 0.004, 1, MT[B.trim ?? 'satin']), { t: [0, cy + 0.004, zd + 0.2] }), tube([[0, cy, zd + 0.17], [0, cy + 0.09, zd + 0.185]], 0.008, 8, MT.chrome), xf(rbox(0.045, 0.06, 0.05, 0.02, 3, MT.black), { t: [0, cy + 0.115, zd + 0.19] }), xf(rbox(0.09, 0.05, 0.09, 0.02, 2, MT.black), { t: [0, cy + 0.01, zd + 0.17] }));
  for (const q of [0.3, 0.39]) P(xf(lathe([[0.033, 0.004], [0.037, 0.006], [0.04, 0.002]], 16, MT.chrome), { r: [0, 0, Math.PI / 2], t: [0, cy + 0.002, zd + q] }), xf(lathe([[0, 0.005], [0.033, 0.005]], 14, MT.gap), { r: [0, 0, Math.PI / 2], t: [0, cy + 0.0005, zd + q] }));
  // seats
  const st = (x, o) => seat({ ...B.seat, ...o }).map((M) => xf(M, { t: [x, hy, hz] })); P(...st(-sx), ...st(sx));
  if (B.bench) P(...bench(B.bench).map((M) => xf(M, { t: [0, B.bench.y, B.bench.z] })));
  if (B.shelf) P(xf(rbox(hw * 2, 0.025, B.shelf[2], 0.01, 1, MT.dash), { t: [0, B.shelf[0], B.shelf[1]] }));
  // door cards: the skin again, further in
  const inn = (y) => C.lerp(0.095, 0.045, ss(0.55, 0.9, (y - fl) / (top - fl))), sideM = keep(keep(B.skin, (x, y, z) => Math.max(Math.abs(z - (B.cardZ[0] + B.cardZ[1]) / 2) - (B.cardZ[1] - B.cardZ[0]) / 2, y - K.belt(z) - 0.012, fl - y, 0.55 - x), K.f), (x, y, z) => K.side(x, y, z) - 0.2);
  const cardM = C.clone(sideM); for (let i = 0; i < cardM.p.length; i += 3) { const d = inn(cardM.p[i + 1]); for (let k = 0; k < 3; k++) cardM.p[i + k] -= cardM.n[i + k] * d; } const [cu, cl] = cut(flip(cardM), (x, y, z) => K.belt(z) - 0.13 - y); cu.m = MT.dash; cl.m = MT[B.cardM ?? 'dash2']; const door = (...L) => { for (const M of L) { M.card = true; const q = C.mirror(M); q.card = true; P(M, q); } }; door(cu, cl);
  const doorX = (y, z) => K.X(y, z) - inn(y); const arm = (zc, l) => { const y = B.armY, x = doorX(y, zc) - 0.025; const a = surface((X, Y, Z) => smin(sdBox(X - x, Y - y, Z - zc, 0.036, 0.024, l / 2, 0.02), sdBox(X - x - 0.03, Y - y - 0.045, Z - zc - l * 0.1, 0.012, 0.045, l * 0.36, 0.01), 0.03), [x - 0.06, y - 0.05, zc - l / 2 - 0.04, x + 0.08, y + 0.12, zc + l / 2 + 0.04], 0.012); a.m = MT[B.seatM2 ?? 'seat2']; return [a, xf(rbox(0.028, 0.006, 0.12, 0.003, 1, MT.gloss), { t: [x - 0.004, y + 0.026, zc - l * 0.26] }), xf(rbox(0.012, 0.02, 0.085, 0.006, 1, MT.chrome), { t: [x + 0.004, y + 0.115, zc - l * 0.3] }), xf(lathe([[0, 0.006], [0.06, 0.004], [0.066, 0]], 18, MT.black), { r: [0, Math.PI, 0], t: [doorX(fl + 0.13, zc - l * 0.42) - 0.0, fl + 0.13, zc - l * 0.42] })]; };
  for (const [zc, l] of B.arms) door(...arm(zc, l));
  // overhead: mirror, visors, belts, pedals
  const rm = C.hit(K.f, [0, B.mirror[0], B.rayZ ?? -1.5], [0, 0, 1]); S.info = { ...S.info, mirror: [rm[1], rm[2] + 0.1135, 0.1] }; P(xf(rbox(0.225, 0.062, 0.022, 0.018, 2, MT.black), { t: [0, rm[1], rm[2] + 0.1], r: [0.1, 0, 0] }), xf(rbox(0.205, 0.046, 0.003, 0.001, 1, MT.chrome), { t: [0, rm[1], rm[2] + 0.1115], r: [0.1, 0, 0] }), tube([[0, rm[1] + 0.055, rm[2] + 0.09], [0, rm[1], rm[2] + 0.095]], 0.007, 6, MT.black));
  for (const s of [-1, 1]) { const q = C.hit(K.f, [s * sx, B.mirror[0] + 0.045, B.rayZ ?? -1.5], [0, 0, 1]); P(xf(rbox(0.34, 0.13, 0.014, 0.012, 1, MT.liner), { t: [q[0], q[1] - 0.012, q[2] + 0.13], r: [-1.15, 0, 0] })); const bx = s * B.beltX, bz = B.beltZ; P(xf(rbox(0.03, 0.05, 0.035, 0.008, 1, MT.black), { t: [bx * 0.985, B.beltY, bz] })); const strap = mesh(MT.gap); const a = [bx * 0.97, B.beltY, bz], b = [bx * 1.08, fl + 0.3, bz + 0.03]; for (const p of [a, b]) for (const w of [-0.024, 0.024]) C.add(strap, p[0] - s * 0.002, p[1], p[2] + w, -s, 0, 0); strap.t.push(...(s > 0 ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3])); P(strap); }
  for (const [x, w] of [[-sx - 0.06, 0.05], [-sx + 0.07, 0.075], [-sx + 0.17, 0.05]].slice(1)) P(xf(rbox(w, 0.075, 0.012, 0.006, 1, MT.satin), { t: [x, fl + 0.12, hz - 0.9], r: [-0.7, 0, 0] }), tube([[x, fl + 0.12, hz - 0.905], [x, fl + 0.28, hz - 1.0]], 0.007, 5, MT.black));
  return out;
}
