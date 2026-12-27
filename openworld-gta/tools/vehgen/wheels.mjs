// Tyres, rims, brakes. The axle is x, the outer face looks to +x (right-hand wheel).
import * as C from './core.mjs'; import { M as MT } from './mats.mjs';
const { lathe, xf, mirror, mesh, join, surface, smin, smax, sdBox, sdCap, rbox, clamp, ss } = C;
export function tyre(R, w, rim, { chunky = 0, seg = 44, plain = false } = {}) {
  const h = w / 2, b = rim + 0.004, s = R - b, bead = h * 0.86, out = [];
  const side = (k) => [[b, k * bead * 0.9], [b + s * 0.1, k * bead], [b + s * 0.3, k * h * 0.985], [b + s * 0.52, k * h], [b + s * 0.74, k * h * 0.985], [b + s * 0.9, k * h * 0.94], [R - 0.004, k * h * 0.86], [R, k * h * 0.78]];
  const big = chunky === 2, g = plain || big ? [] : [0.52, 0.18, -0.18, -0.52], P = [...side(1)];
  for (const q of g) { const a = 0.0045, d = chunky ? 0.016 : 0.0075; P.push([R, h * q + a, 1], [R - d, h * q + a * 0.7, 1], [R - d, h * q - a * 0.7, 1], [R, h * q - a, 1]); }
  P.push(...side(-1).reverse()); out.push(lathe(P, seg, MT.tyre));
  if (chunky) { // shoulder blocks
    const n = chunky ? 20 : 44, L = chunky ? 0.05 : 0.016, d = chunky ? 0.02 : 0.004; const list = [];
    if (big) for (let i = 0; i < 17; i++) for (const k of [-1, 1]) { const a = ((i + (k > 0 ? 0 : 0.5)) / 17) * Math.PI * 2; for (const [x, wd, y, tx, l] of [[0.23, 0.44, 0.012, 0.34, 0.085], [0.70, 0.52, 0.006, 0.12, 0.10]]) list.push(xf(xf(rbox(h * wd, 0.05, l, 0.01, 1, MT.tyre), { t: [k * h * x, R - 0.018 - y, k * (x - 0.23) * 0.0], r: [0, k * tx, -k * (x > 0.5 ? 0.13 : 0.02)] }), { r: [a, 0, 0] })); list.push(xf(xf(rbox(0.035, 0.09, 0.09, 0.01, 1, MT.tyre), { t: [k * h * 0.95, R - 0.07, 0] }), { r: [a, 0, 0] })); } else
    for (let i = 0; i < n; i++) for (const k of [-1, 1]) { const a = ((i + (k > 0 ? 0 : 0.5)) / n) * Math.PI * 2, bl = rbox(chunky ? w * 0.36 : w * 0.17, d, L, 0.002, 1, MT.tyre); list.push(xf(xf(bl, { t: [k * h * (chunky ? 0.72 : 0.83), R - (chunky ? 0.004 : 0.0035), 0], r: [0, 0, chunky ? 0 : -k * 0.42] }), { r: [a, 0, 0] })); if (chunky && k > 0) list.push(xf(xf(rbox(w * 0.34, d, L * 0.8, 0.002, 1, MT.tyre), { t: [0, R - 0.002, 0], r: [0, 0.3, 0] }), { r: [a + Math.PI / n, 0, 0] })); }
    const J = join(list, MT.tyre); if (big) J.k = 5; out.push(J); }
  return out;
}
const barrel = (r, w, m) => lathe([[r - 0.012, w * 0.5 - 0.012], [r, w * 0.5 - 0.004], [r + 0.006, w * 0.5], [r + 0.008, w * 0.5 - 0.01, 1], [r + 0.004, w * 0.42]], 48, m);
const inside = (r, w, m) => C.flip(lathe([[r - 0.012, w * 0.5 - 0.012], [r - 0.02, w * 0.3], [r - 0.028, -w * 0.1], [r - 0.02, -w * 0.48]], 36, m));
export function rim(R, w, style) {
  const face = w * 0.5 - (style.sink ?? 0.018), out = [barrel(R, w, MT[style.m]), inside(R, w, MT[style.inner ?? style.m])], n = style.n, hubR = style.hub ?? 0.068;
  if (style.steel) { // pressed steel with a cap
    const f = (x, y, z) => { const r = Math.hypot(y, z), a = Math.atan2(z, y), q = face - 0.02 + 0.03 * ss(0.05, 0.11, r) - 0.045 * ss(R * 0.62, R - 0.01, r); let d = Math.abs(x - q) - 0.004; const s = (Math.PI * 2) / n, t = Math.abs((((a / s) % 1) + 1) % 1 - 0.5) * s * R * 0.72, hole = Math.hypot(t * 0.62, r - R * 0.74) - R * 0.085; d = smax(d, -hole, 0.012); return Math.max(d, r - R + 0.004); };
    const M = surface(f, [face - 0.1, -R - 0.02, -R - 0.02, face + 0.05, R + 0.02, R + 0.02], style.h ?? 0.0085); M.m = MT[style.m]; out.push(M);
  } else {
    const sp = (style.twin ? n * 2 : n), f = (x, y, z) => { const r = Math.hypot(y, z), a = Math.atan2(z, y), s = (Math.PI * 2) / n; let t = ((((a + s / 2) / s) % 1) + 1) % 1 * s - s / 2; const dish = face - style.dish * (1 - ss(hubR, R * 0.95, r)) + (style.bow ?? 0.006) * Math.sin(clamp((r - hubR) / (R - hubR)) * Math.PI);
      const wd = C.lerp(style.w0, style.w1, clamp((r - hubR) / (R - hubR))), L = r * (style.twin ? Math.abs(t) - (s * 0.5) * C.lerp(style.split[0], style.split[1], clamp((r - hubR) / (R - hubR))) : Math.sin(t)); let d = smax(Math.abs(L) - wd / 2, Math.abs(x - dish + style.t / 2 + Math.abs(L) * 0.25) - style.t / 2, 0.008); d = Math.max(d, r - R + 0.004);
      const hub = smax(r - hubR - 0.012 + 0.008 * Math.cos(t * n), Math.abs(x - (face - style.dish) + 0.02) - 0.02, 0.012), ring = smax(Math.abs(r - R + 0.008) - 0.012, Math.abs(x - face + 0.012) - 0.012, 0.01); return smin(smin(d, hub, 0.02), ring, 0.014); };
    const M = surface(f, [face - style.dish - 0.06, -R - 0.02, -R - 0.02, face + 0.03, R + 0.02, R + 0.02], style.h ?? 0.0075);
    if (style.cutM) { const g = (x, y, z) => { const r = Math.hypot(y, z), dish = face - style.dish * (1 - ss(hubR, R * 0.95, r)) + (style.bow ?? 0.006) * Math.sin(clamp((r - hubR) / (R - hubR)) * Math.PI); return dish - 0.0035 - x; }; const [a, b] = C.cut(M, g, f); a.m = MT[style.cutM]; b.m = MT[style.m]; out.push(a, b); } else { M.m = MT[style.m]; out.push(M); }
  }
  const hx = style.steel ? face - 0.02 : face - style.dish; out.push(lathe([[0, hx + 0.008], [0.02, hx + 0.007], [0.027, hx + 0.003], [0.029, hx - 0.004]], 18, MT[style.cap ?? 'gloss']));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; out.push(xf(lathe([[0, 0.006], [0.007, 0.006], [0.0085, 0], [0.0085, -0.01]], 6, MT.steel), { t: [hx + 0.002, Math.cos(a) * 0.046, Math.sin(a) * 0.046] })); }
  return out;
}
/** Brake disc and caliper: stay with the car (steer, do not spin). */
export function brake(r, x, { front = true, m = 'dark' } = {}) {
  const out = [lathe([[r * 0.5, x + 0.004], [r - 0.002, x + 0.004], [r, x + 0.002], [r, x - 0.02], [r * 0.5, x - 0.02]], 40, MT.disc), lathe([[0.04, x + 0.026], [r * 0.46, x + 0.026], [r * 0.5, x + 0.018], [r * 0.5, x + 0.004]], 28, MT.steel)];
  const s = front ? 1 : -1, c = surface((X, y, z) => { const q = Math.hypot(y, z), a = Math.atan2(y, s * z); return smax(smax(Math.abs(q - r * 0.86) - r * 0.21, Math.abs(a - 0.35) * q - r * 0.42, 0.02), Math.abs(X - x + 0.008) - 0.04, 0.02); }, [x - 0.07, -r * 1.2, -r * 1.2, x + 0.05, r * 1.2, r * 1.2], 0.0085); c.m = MT[m]; out.push(c); return out;
}
export const STYLES = {
  sedan: { n: 5, twin: true, split: [0.36, 0.5], w0: 0.036, w1: 0.026, t: 0.03, dish: 0.026, m: 'rim', inner: 'rimDark', cutM: null, h: 0.0055 },
  sport: { n: 10, w0: 0.026, w1: 0.017, t: 0.03, dish: 0.045, m: 'rimDark', inner: 'rimDark', cutM: 'satin', h: 0.0055 },
  suv: { n: 6, w0: 0.062, w1: 0.05, t: 0.034, dish: 0.03, m: 'rim', inner: 'rimDark', cutM: null, h: 0.006 },
  monster: { n: 8, w0: 0.085, w1: 0.07, t: 0.045, dish: 0.12, m: 'rim', inner: 'rimDark', cutM: null, hub: 0.10, h: 0.0105 },
  steel: { steel: true, n: 12, m: 'rimDark', inner: 'rimDark', cap: 'chrome' },
  taxi: { steel: true, n: 10, m: 'rim', inner: 'rimDark', cap: 'chrome' },
};
