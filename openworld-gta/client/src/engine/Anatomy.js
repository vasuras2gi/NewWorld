// =====================================================================================
//  Anatomy: what is under the skin. Skull, brain, ribs, spine, pelvis, long bones, heart, lungs and bowels, modelled
//  once per sex in the bind pose of the skinned people (HumanBatch) and measured from their own bodies, so everything
//  fits inside and bends with the same skeleton. Drawn only for bodies that have been shot open.
// =====================================================================================

/** palette index, read by the character shader (kind 6) */
export const PAL = { bone: 0, heart: 1, lung: 2, gut: 3, liver: 4, brain: 5, dark: 6, cartilage: 7, teeth: 8, vessel: 9, colon: 10 };
export const KIND = 6;
const ID = { pelvis: 0, spine: 1, neck: 2, head: 3, lArm: 5, lElbow: 7, rArm: 13, rElbow: 15, lLeg: 21, lKnee: 23, rLeg: 26, rKnee: 28, jaw: 30 };

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wave = (x, y, z) => Math.sin(x * 1.7 + y * 2.3) * Math.sin(y * 1.9 - z * 1.3 + 1.1) * Math.sin(z * 2.1 + x * 0.7 + 2.2);

/** how far the body reaches from the axis (0, y, z0) in every direction: r(y, angle), angle 0 = back, PI = front */
function shell(data, mods, bones, y0, y1, z0) {
  if (mods.length > 1) { const all = mods.map((m) => shell(data, [m], bones, y0, y1, z0)); return (y, a) => { let r = 1; for (const s of all) r = Math.min(r, s(y, a)); return r; }; } // the slimmest of them
  const NY = 28, NA = 24, R = new Float32Array(NY * NA), P = data.geo.attributes.position.array, k = data.scale / 32767;
  const I = data.geo.attributes.aBi.array, W = data.geo.attributes.aBw.array, X = data.geo.index.array;
  for (const m of mods) for (let i = m.lods[0][0], e = i + m.lods[0][1]; i < e; i++) {
    const v = X[i] * 4;
    let w = 0;
    for (let c = 0; c < 4; c++) if (bones.includes(I[v + c])) w += W[v + c];
    if (w < 150) continue;
    const x = P[v] * k, y = P[v + 1] * k, z = P[v + 2] * k - z0, r = Math.hypot(x, z);
    const a = Math.floor(((Math.atan2(x, z) / 6.28318 + 1) % 1) * NA), b = Math.floor(((y - y0) / (y1 - y0)) * NY);
    if (b >= 0 && b < NY && r > R[b * NA + a]) R[b * NA + a] = r;
  }
  // both halves alike, holes filled, bumps (nose, collar) evened out
  for (let b = 0; b < NY; b++) for (let a = 0; a <= NA / 2; a++) { const i = b * NA + a, j = b * NA + ((NA - 1 - a + NA) % NA), p = R[i] && R[j] ? Math.min(R[i], R[j]) : R[i] || R[j]; R[i] = R[j] = p; }
  for (let q = 0; q < 3; q++) {
    const o = R.slice();
    for (let b = 0; b < NY; b++) for (let a = 0; a < NA; a++) {
      let s = 0, n = 0;
      for (const [d, c, w] of [[0, 0, 3], [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]]) {
        const bb = b + d; if (bb < 0 || bb >= NY) continue;
        const r = o[bb * NA + ((a + c + NA) % NA)]; if (r > 0) { s += r * w; n += w; }
      }
      if (n) R[b * NA + a] = s / n;
    }
  }
  return (y, ang) => {
    const f = clamp(((y - y0) / (y1 - y0)) * NY - 0.5, 0, NY - 1.001), g = (((ang / 6.28318) % 1) + 1) % 1 * NA - 0.5 + NA, b = Math.floor(f), a = Math.floor(g), u = f - b, v = g - a;
    const q = (i, j) => R[i * NA + (j % NA)] || 0.3;
    return (q(b, a) * (1 - v) + q(b, a + 1) * v) * (1 - u) + (q(b + 1, a) * (1 - v) + q(b + 1, a + 1) * v) * u;
  };
}

class Maker {
  constructor() { this.v = []; this.i = []; this.parts = {}; }
  part(name, fn) { const s = this.i.length; fn(); this.parts[name] = [s, this.i.length - s]; }
  /** a surface of rows x cols points; at(i, j) gives [x, y, z, colour?]; skin(p) gives [bone, bone, weight of the second] */
  grid(rows, cols, at, pal, skin, wrap = true, ao = 200) {
    const o = this.v.length, st = wrap ? cols : cols - 1;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const p = at(i, j), s = skin(p); this.v.push({ p, n: [0, 0, 0], c: p[3] ?? pal, ao: p[4] ?? ao, s }); }
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < st; j++) {
      const a = o + i * cols + j, b = o + i * cols + ((j + 1) % cols), c = a + cols, d = b + cols;
      this.tri(a, c, b); this.tri(b, c, d);
    }
  }
  tri(a, b, c) {
    const A = this.v[a], B = this.v[b], C = this.v[c], u = [0, 1, 2].map((k) => B.p[k] - A.p[k]), w = [0, 1, 2].map((k) => C.p[k] - A.p[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const V of [A, B, C]) for (let k = 0; k < 3; k++) V.n[k] += n[k];
    this.i.push(a, b, c);
  }
  /** a round tube through points; r(t) = radius along it, flat = how thin it is across its second axis */
  tube(pts, r, sides, pal, skin, flat = 1, hint = [0, 0.3, 1], ao = 200) {
    const n = pts.length; let up = hint;
    const F = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      let l = Math.hypot(...t) || 1; t = t.map((x) => x / l);
      const d = up[0] * t[0] + up[1] * t[1] + up[2] * t[2]; let u = up.map((x, k) => x - t[k] * d); l = Math.hypot(...u) || 1; u = u.map((x) => x / l); up = u;
      return [u, [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]]];
    });
    this.grid(n + 2, sides, (i, j) => {
      const q = clamp(i - 1, 0, n - 1), e = i === 0 || i === n + 1 ? 0 : r(q / (n - 1)), a = (j / sides) * 6.28318, c = Math.cos(a) * e, s = Math.sin(a) * e * flat, [u, w] = F[q];
      return [0, 1, 2].map((k) => pts[q][k] + u[k] * c + w[k] * s);
    }, pal, skin, true, ao);
  }
  blob(c, r, pal, skin, { rows = 12, cols = 16, bump = 0, freq = 60, tilt = 0, shape = null, ao = 200 } = {}) {
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    this.grid(rows, cols, (i, j) => {
      const a = (i / (rows - 1)) * Math.PI, b = (j / cols) * 6.28318; let x = Math.sin(a) * Math.sin(b), y = Math.cos(a), z = Math.sin(a) * Math.cos(b);
      let k = 1 + bump * wave(x * r[0] * freq + c[0] * 50, y * r[1] * freq, z * r[2] * freq + 3); if (shape) k *= shape(x, y, z);
      x *= r[0] * k; y *= r[1] * k; z *= r[2] * k;
      return [c[0] + x * ct - y * st, c[1] + x * st + y * ct, c[2] + z];
    }, pal, skin, true, ao);
  }
}

// smooth line through a few points
function spline(P, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = (i / (n - 1)) * (P.length - 1), k = Math.min(P.length - 2, Math.floor(f)), t = f - k, a = P[Math.max(0, k - 1)], b = P[k], c = P[k + 1], d = P[Math.min(P.length - 1, k + 2)];
    out.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t)));
  }
  return out;
}

function build(data, sex) {
  const o = data.info.rig[sex].o, M = new Maker(), all = [...data.mods.values()], F = sex === "f";
  const pick = (re) => all.filter((m) => re.test(m.name));
  const Z = -0.03, T = shell(data, pick(/^(top|full)_/), [0, 1, 2, 20, 25], 0.78, 1.46, Z);
  const rigid = (b) => () => [b, b, 0];
  const trunk = (p) => [ID.pelvis, ID.spine, step(0.86, 1.0, p[1])];
  const neckY = o.head[1];
  const column = (p) => (p[1] < neckY - 0.09 ? trunk(p) : [ID.spine, ID.head, step(neckY - 0.09, neckY + 0.06, p[1])]);
  const on = (y, a, k) => { const r = Math.min(0.165, T(y, a)) * k; return [Math.sin(a) * r, y, Z + Math.cos(a) * r]; };
  const back = (y) => Z + Math.min(0.075, T(y, 0) * 0.55), nk = neckY - 0.075;
  const spineZ = (y) => (y > nk ? back(nk) + (-0.012 - back(nk)) * step(0, 0.08, y - nk) - Math.max(0, y - neckY) * 0.2 : back(y));

  M.part("torso", () => {
    // vertebrae with their spines
    for (let y = 0.9, i = 0; y < neckY + 0.045; i++) {
      const h = y < 1.12 ? 0.027 : 0.022, r = y < 1.12 ? 0.02 : y < neckY - 0.06 ? 0.0165 : 0.0135, z = spineZ(y);
      M.tube([[0, y - h * 0.44, z], [0, y - h * 0.2, z], [0, y + h * 0.2, z], [0, y + h * 0.44, z]], (t) => r * (t === 0 || t === 1 ? 1.12 : 0.9), 9, PAL.bone, column);
      M.tube([[0, y, z + r * 0.6], [0, y - 0.006, z + r + 0.012], [0, y - 0.014, z + r + 0.02]], (t) => 0.007 - t * 0.003, 5, PAL.bone, column);
      for (const s of [-1, 1]) M.tube([[s * r * 0.6, y, z + 0.006], [s * (r + 0.016), y + 0.002, z + 0.014]], () => 0.0052, 5, PAL.bone, column);
      y += h;
    }
    // ribs: down from the spine, round the side and up to the breastbone; the last ones end free
    const top = neckY - 0.055, sternT = top - 0.035, sternB = top - 0.165;
    for (let k = 0; k < 11; k++) for (const s of [-1, 1]) {
      const y0 = top - k * 0.0215, end = k < 7 ? 0.955 : k < 9 ? 0.86 - (k - 7) * 0.07 : 0.62 - (k - 9) * 0.1, yf = k < 7 ? sternT - ((sternT - sternB) * k) / 6.4 : y0 - 0.055, small = k === 0 ? 0.72 : k === 1 ? 0.88 : 1;
      const pts = [];
      for (let i = 0; i < 15; i++) {
        const t = (i / 14) * end, a = t * Math.PI, sag = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.03, y = y0 + (yf - y0) * step(0, 0.95, t) - sag;
        const p = on(y, a, 0.86 * small); p[0] *= s;
        if (i === 0) { p[2] = spineZ(y0) + 0.006; p[0] = s * 0.016; }
        pts.push(p);
      }
      M.tube(pts, (t) => (t > 0.98 ? 0.004 : 0.0058), 6, PAL.bone, rigid(ID.spine), 0.62);
      if (k < 7) M.tube([pts[14], [s * 0.012, yf + 0.004, pts[14][2] + 0.001]], () => 0.0055, 5, PAL.cartilage, rigid(ID.spine));
    }
    const sz = (y) => on(y, Math.PI, 0.87)[2];
    M.tube(spline([[0, sternT + 0.02, sz(sternT + 0.02)], [0, sternT - 0.02, sz(sternT - 0.02)], [0, sternB, sz(sternB)], [0, sternB - 0.03, sz(sternB - 0.03) + 0.006]], 9), (t) => (t < 0.25 ? 0.021 : t > 0.9 ? 0.006 : 0.014), 8, PAL.bone, rigid(ID.spine), 0.4, [1, 0, 0]);
    for (const s of [-1, 1]) {
      const a = s < 0 ? o.lArm : o.rArm;
      M.tube(spline([[s * 0.016, sternT + 0.018, sz(sternT)], [s * 0.07, a[1] + 0.03, -0.06], [a[0] * 0.92, a[1] + 0.028, -0.012]], 8), (t) => 0.0068 + Math.abs(t - 0.5) * 0.005, 6, PAL.bone, rigid(ID.spine));
      M.grid(6, 6, (i, j) => { const u = i / 5, v = j / 5, p = on(a[1] + 0.005 - u * 0.12, 0.42 + v * 0.62 * (1 - u * 0.75), 0.94); p[0] *= s; return p; }, PAL.bone, rigid(ID.spine), false); // shoulder blade
      // wing of the pelvis and the arch in front
      M.grid(8, 12, (i, j) => { const u = i / 7, v = j / 11, p = on(0.875 + u * (0.1 - v * v * 0.045), 0.35 + v * 2.0, 0.66 + u * 0.16); p[0] *= s; return p; }, PAL.bone, rigid(ID.pelvis), false);
      M.tube(spline([[s * 0.09, 0.885, -0.055], [s * 0.05, 0.875, -0.09], [0, 0.862, -0.095]], 6), () => 0.0095, 6, PAL.bone, rigid(ID.pelvis));
      M.tube(spline([[s * 0.08, 0.875, -0.03], [s * 0.05, 0.825, -0.03], [s * 0.012, 0.855, -0.088]], 6), () => 0.008, 6, PAL.bone, rigid(ID.pelvis));
      // lungs, held inside the ribs
      M.grid(12, 14, (i, j) => {
        const a1 = (i / 11) * Math.PI, b = (j / 14) * 6.28318, y = 1.245 + Math.cos(a1) * 0.1 + (neckY - 1.405);
        const c = [0.066, -0.03], q = Math.sin(a1) ** 0.7, x = c[0] + Math.sin(b) * 0.05 * q * (s < 0 ? 0.88 : 1), z = c[1] + Math.cos(b) * 0.07 * q, m = Math.min(0.15, T(y, Math.atan2(x, z - Z))) * 0.77, l = Math.hypot(x, z - Z), f = l > m ? m / l : 1;
        return [s * x * f, y, Z + (z - Z) * f];
      }, PAL.lung, rigid(ID.spine));
    }
    M.blob([0, 0.905, Z + 0.06], [0.04, 0.05, 0.016], PAL.bone, rigid(ID.pelvis), { rows: 8, cols: 10 });
    const up = neckY - 1.405, sp = rigid(ID.spine);
    // heart with the great vessels
    M.blob([-0.018, 1.215 + up, -0.072], [0.041, 0.055, 0.036], PAL.heart, sp, { rows: 14, cols: 18, bump: 0.1, freq: 70, tilt: -0.5, shape: (x, y) => (y < 0 ? 1 - y * y * 0.12 : 1.04) });
    M.tube(spline([[-0.004, 1.25 + up, -0.07], [0.006, 1.29 + up, -0.062], [-0.004, 1.312 + up, -0.038], [-0.012, 1.285 + up, -0.004], [-0.01, 1.18 + up, 0.012], [-0.006, 1.0, 0.012]], 18), () => 0.0105, 8, PAL.vessel, trunk);
    M.tube(spline([[0.02, 1.235 + up, -0.062], [0.026, 1.29 + up, -0.056], [0.024, 1.34 + up, -0.045]], 7), () => 0.009, 7, PAL.lung, sp);
    M.tube(spline([[-0.02, 1.25 + up, -0.085], [-0.032, 1.275 + up, -0.065], [-0.05, 1.27 + up, -0.04]], 7), () => 0.008, 7, PAL.vessel, sp);
    for (const [x, z, r] of [[0, -0.045, 0.0095], [-0.024, -0.03, 0.0045], [0.024, -0.03, 0.0045]]) M.tube(spline([[x * 0.4, 1.28 + up, -0.03], [x, neckY - 0.03, z], [x * 1.1, neckY + 0.05, z - 0.008]], 14), (t) => r * (r > 0.006 ? 1 + 0.12 * Math.sin(t * 80) : 1), 7, r > 0.006 ? PAL.cartilage : PAL.vessel, column);
    M.blob([0.045, 1.128, -0.052], [0.082, 0.036, 0.055], PAL.liver, trunk, { tilt: 0.28, shape: (x) => 1 - Math.max(0, -x) * 0.35 });
    M.blob([-0.052, 1.118, -0.05], [0.047, 0.036, 0.036], PAL.colon, trunk, { tilt: 0.6 });
    // the large bowel frames the belly, the small one fills it
    const at = (x, y, k) => { let z = -0.13; const lim = Math.min(0.16, T(y, Math.PI - Math.asin(clamp(x / 0.16, -0.95, 0.95)))) * k, l = Math.sqrt(Math.max(0.0004, lim * lim - x * x)); z = Z - l; return [x, y, z]; };
    const co = [[0.084, 0.915, 0.72], [0.094, 0.96, 0.78], [0.096, 1.02, 0.8], [0.09, 1.07, 0.8], [0.04, 1.078, 0.8], [-0.02, 1.066, 0.8], [-0.07, 1.085, 0.8], [-0.095, 1.06, 0.8], [-0.098, 1.0, 0.8], [-0.092, 0.94, 0.76], [-0.05, 0.905, 0.74], [-0.01, 0.9, 0.55]].map((p) => at(...p));
    M.tube(spline(co, 100), (t) => 0.0195 * (0.8 + 0.3 * Math.abs(Math.sin(t * 74))) * (t > 0.85 ? 0.85 : 1), 9, PAL.colon, trunk);
    for (const [k, seed] of [[0.8, 0], [0.5, 2.1]]) {
      const line = [];
      for (let q = 0; q < 6; q++) for (let i = 0; i < 6; i++) { const u = i / 5, x = (q % 2 ? 1 - u * 2 : u * 2 - 1) * (0.066 - (q > 4 ? 0.012 : 0)); line.push(at(x, 1.048 - q * 0.027 + Math.sin(i * 2.4 + q * 1.7 + seed) * 0.0085, k + Math.cos(i * 2.1 + q + seed) * 0.05)); }
      M.tube(spline(line, 130), (t) => 0.0135 * (0.92 + 0.12 * Math.sin(t * 160)), 8, PAL.gut, trunk);
    }
  });

  M.part("head", () => {
    const Hz = -0.045 - (F ? 0 : 0.012), heads = pick(F ? /^hf[0-3]$/ : /^hm[0-3]$/), e = o.lids, y0 = neckY + 0.045, y1 = neckY + 0.3;
    const S = shell(data, heads, [2, 3, 30, 31], y0, y1, Hz), sk = (p) => [ID.head, ID.jaw, p[1] < e[1] - 0.062 && p[2] < Hz ? 1 : 0];
    let crown = 0; { const P = data.geo.attributes.position.array, X = data.geo.index.array, k = data.scale / 32767; for (let i = heads[0].lods[0][0], n = i + heads[0].lods[0][1]; i < n; i++) crown = Math.max(crown, P[X[i] * 4 + 1] * k); }
    const chin = e[1] - 0.112, surf = (y, a, d) => { const dome = Math.sqrt(clamp((crown - 0.007 - y) / 0.075, 0, 1)); return Math.max(0.002, (S(Math.min(y, crown - 0.06), a) - d) * Math.min(1, dome * (2 - dome))); };
    const cranium = (d, pal, lo, rows, cols, bump) => M.grid(rows, cols, (i, j) => {
      const a = (j / cols) * 6.28318, t = i / (rows - 1), front = Math.max(0, -Math.cos(a)); const y = lo(front) + (crown - 0.007 - (d - 0.006) - lo(front)) * (1 - (1 - t) ** 1.25);
      let r = surf(y + (d - 0.006), a, d) * (1 + (bump ? bump * Math.sin(y * 260 + Math.sin(a * 9) * 2.4) * Math.sin(a * 13 + Math.sin(y * 150) * 2) : 0)), c = pal, x = Math.sin(a) * r, ao = 215;
      const ex = Math.abs(x) - 0.031, ey = y - e[1] + 0.002;
      if (!bump && front > 0.3) {
        const q = Math.hypot(ex, ey) / 0.02, n = Math.hypot(x / 0.011, (ey + 0.036) / 0.016);
        if (q < 1.15) { r -= 0.026 * (1 - step(0.7, 1.15, q)); if (q < 0.95) { c = PAL.dark; ao = 90; } } else if (n < 1) { r -= 0.02; c = PAL.dark; ao = 90; } else if (ey < -0.02 && ey > -0.05 && Math.abs(ex - 0.012) < 0.012) r += 0.002;
        if (y < e[1] - 0.066) r -= 0.004;
      }
      return [Math.sin(a) * r, y, Hz + Math.cos(a) * r, c, ao];
    }, pal, sk);
    cranium(0.0085, PAL.bone, (f) => (f > 0.25 ? chin : neckY + 0.085), 34, 48, 0);
    cranium(0.017, PAL.brain, () => e[1] - 0.012, 26, 44, 0.05);
    for (const r of [0, 1]) for (let i = 0; i < 12; i++) { // teeth
      const a = Math.PI + (i - 5.5) * 0.135, y = e[1] - 0.066 - r * 0.0105, d = surf(y, a, 0.0095), x = Math.sin(a) * d, z = Hz + Math.cos(a) * d;
      M.tube([[x, y - 0.0052, z], [x, y + 0.0052, z]], () => 0.0042, 5, PAL.teeth, r ? rigid(ID.jaw) : rigid(ID.head));
    }
  });

  const long = (a, b, r, bone, off = [0, 0, 0], k0 = 0.02, k1 = 0.97) => {
    const p = [];
    for (let i = 0; i < 12; i++) { const t = k0 + (k1 - k0) * (i / 11), s = Math.sin(t * Math.PI); p.push([0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t + off[k] * (0.35 + 0.65 * s))); }
    M.tube(p, (t) => r * (1 + 0.75 * Math.pow(Math.abs(t * 2 - 1), 5)), 9, PAL.bone, rigid(bone));
  };
  for (const l of ["l", "r"]) {
    const s = l === "l" ? -1 : 1;
    M.part(l + "Arm", () => {
      long(o[l + "Arm"], o[l + "Elbow"], 0.0115, ID[l + "Arm"]);
      long(o[l + "Elbow"], o[l + "Hand"], 0.0078, ID[l + "Elbow"], [0.004, 0.009, 0.004]);
      long(o[l + "Elbow"], o[l + "Hand"], 0.0072, ID[l + "Elbow"], [-0.004, -0.009, -0.004]);
    });
    M.part(l + "Leg", () => {
      M.blob([o[l + "Leg"][0] + s * 0.004, o[l + "Leg"][1] - 0.002, 0], [0.021, 0.021, 0.021], PAL.bone, rigid(ID[l + "Leg"]), { rows: 7, cols: 10 });
      long(o[l + "Leg"], o[l + "Knee"], 0.0155, ID[l + "Leg"]);
      const k = o[l + "Knee"], a = o[l + "Ankle"];
      long(k, a, 0.0135, ID[l + "Knee"], [0, 0, -0.006]);
      long(k, a, 0.007, ID[l + "Knee"], [s * 0.021, 0, 0.012], 0.06);
      M.blob([k[0], k[1] + 0.004, k[2] - 0.033], [0.018, 0.02, 0.009], PAL.bone, rigid(ID[l + "Knee"]), { rows: 6, cols: 8 });
    });
  }
  return M;
}

/** Appends both sexes' anatomy to the shared vertex buffers. Returns { m: { torso: { lods }, head, lArm ... }, f } */
export function addAnatomy(data, THREE) {
  const made = { m: build(data, "m"), f: build(data, "f") }, g = data.geo, A = g.attributes, out = {};
  const nv = made.m.v.length + made.f.v.length, ni = made.m.i.length + made.f.i.length, n0 = A.position.count, i0 = g.index.count;
  const grow = (name, k) => { const a = A[name], T = a.array.constructor, b = new T((n0 + nv) * k); b.set(a.array); g.setAttribute(name, new THREE.BufferAttribute(b, k, a.normalized)); return b; };
  const P = grow("position", 4), N = grow("normal", 4), BI = grow("aBi", 4), BW = grow("aBw", 4), MT = grow("aMat", 4), X = new Uint32Array(i0 + ni);
  grow("uv", 2);
  X.set(g.index.array);
  let v = n0, i = i0;
  for (const sex of ["m", "f"]) {
    const M = made[sex], v0 = v, s0 = i;
    for (const q of M.v) {
      const l = Math.hypot(...q.n) || 1, o = v++ * 4, w = Math.round(q.s[2] * 255);
      for (let k = 0; k < 3; k++) { P[o + k] = Math.round((q.p[k] / data.scale) * 32767); N[o + k] = Math.round((q.n[k] / l) * 127); }
      BI[o] = q.s[0]; BI[o + 1] = q.s[1]; BW[o] = 255 - w; BW[o + 1] = w;
      MT[o] = q.c; MT[o + 1] = KIND << 4; MT[o + 2] = q.ao;
    }
    for (const q of M.i) X[i++] = q + v0;
    out[sex] = {};
    for (const p in M.parts) { const r = [s0 + M.parts[p][0], M.parts[p][1]]; out[sex][p] = { name: "in_" + p, head: p === "head", lods: [r, r, r, r] }; }
  }
  g.setIndex(new THREE.BufferAttribute(X, 1));
  return out;
}
