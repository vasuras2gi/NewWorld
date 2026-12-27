// =====================================================================================
//  vehgen/core: small solid-modelling kit used to build the vehicle models offline (node build.mjs).
//   * a body is an implicit surface (smooth intersections of a few curved planes), extracted as a dense mesh whose
//     vertices and normals lie exactly on the surface, so reflections run cleanly over it;
//   * panels, windows and lamps are cut out of that skin with 2D/3D functions, and get rounded, folded-in edges;
//   * everything ends as { p: [x,y,z...], n: [...], t: [a,b,c...], m: material id } pieces.
// =====================================================================================
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + (h * h * h * k) / 6; };
export const smin = (a, b, k) => -smax(-a, -b, k);
export const bump = (x) => (x > -1 && x < 1 ? (1 - x * x) ** 2 : 0);

/** Natural cubic spline through [x, y] points (curvature-continuous); straight lines beyond the ends. */
export function curve(pts) {
  const n = pts.length, X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]);
  if (n === 1) return () => Y[0];
  const M = new Float64Array(n), u = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const s = (X[i] - X[i - 1]) / (X[i + 1] - X[i - 1]), p = s * M[i - 1] + 2;
    M[i] = (s - 1) / p;
    u[i] = (6 * ((Y[i + 1] - Y[i]) / (X[i + 1] - X[i]) - (Y[i] - Y[i - 1]) / (X[i] - X[i - 1])) / (X[i + 1] - X[i - 1]) - s * u[i - 1]) / p;
  }
  for (let i = n - 2; i >= 0; i--) M[i] = M[i] * M[i + 1] + u[i];
  const s0 = (Y[1] - Y[0]) / (X[1] - X[0]) - ((X[1] - X[0]) * (2 * M[0] + M[1])) / 6;
  const s1 = (Y[n - 1] - Y[n - 2]) / (X[n - 1] - X[n - 2]) + ((X[n - 1] - X[n - 2]) * (M[n - 2] + 2 * M[n - 1])) / 6;
  return (x) => {
    if (x <= X[0]) return Y[0] + s0 * (x - X[0]);
    if (x >= X[n - 1]) return Y[n - 1] + s1 * (x - X[n - 1]);
    let i = 0;
    while (x > X[i + 1]) i++;
    const h = X[i + 1] - X[i], a = (X[i + 1] - x) / h, b = 1 - a;
    return a * Y[i] + b * Y[i + 1] + (((a * a * a - a) * M[i] + (b * b * b - b) * M[i + 1]) * h * h) / 6;
  };
}

/** Signed distance to a closed polygon (negative inside); r rounds the corners. */
export function poly(pts, r = 0) {
  const P = r ? roundPoly(pts, r) : pts, n = P.length;
  return (x, y) => {
    let d = 1e9, s = 1;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = P[i][0], ay = P[i][1], ex = P[j][0] - ax, ey = P[j][1] - ay, wx = x - ax, wy = y - ay;
      const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-12)), bx = wx - ex * t, by = wy - ey * t;
      d = Math.min(d, bx * bx + by * by);
      const c1 = y >= ay, c2 = y < P[j][1], c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}
/** Corners replaced by arcs of radius r (or a per-corner third value). */
export function roundPoly(pts, r, seg = 8) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n], R = b[2] ?? r;
    let ux = a[0] - b[0], uy = a[1] - b[1], vx = c[0] - b[0], vy = c[1] - b[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy); ux /= lu; uy /= lu; vx /= lv; vy /= lv;
    const cs = clamp(ux * vx + uy * vy, -1, 1), half = Math.acos(cs) / 2;
    if (R <= 1e-5 || half > 1.55) { out.push([b[0], b[1]]); continue; }
    const cut = Math.min(R / Math.tan(half), lu * 0.48, lv * 0.48), rr = cut * Math.tan(half);
    const mx = ux + vx, my = uy + vy, ml = Math.hypot(mx, my), k = rr / Math.sin(half) / ml, cx = b[0] + mx * k, cy = b[1] + my * k;
    const A = Math.atan2(b[1] + uy * cut - cy, b[0] + ux * cut - cx); let D = Math.atan2(b[1] + vy * cut - cy, b[0] + vx * cut - cx) - A;
    while (D > Math.PI) D -= 2 * Math.PI; while (D < -Math.PI) D += 2 * Math.PI;
    for (let k2 = 0; k2 <= seg; k2++) { const q = A + (D * k2) / seg; out.push([cx + Math.cos(q) * rr, cy + Math.sin(q) * rr]); }
  }
  return out;
}

// ---- meshes -------------------------------------------------------------------------------------------------------
export const mesh = (m = 0) => ({ p: [], n: [], t: [], m });
export function add(M, x, y, z, nx, ny, nz) { M.p.push(x, y, z); M.n.push(nx, ny, nz); return M.p.length / 3 - 1; }
export function clone(M) { return { ...M, p: M.p.slice(), n: M.n.slice(), t: M.t.slice(), uv: M.uv && M.uv.slice() }; }
export function mirror(M) { // the other side of the car
  const R = clone(M);
  for (let i = 0; i < R.p.length; i += 3) { R.p[i] = -R.p[i]; R.n[i] = -R.n[i]; }
  for (let i = 0; i < R.t.length; i += 3) { const a = R.t[i + 1]; R.t[i + 1] = R.t[i + 2]; R.t[i + 2] = a; }
  if (M.mirM !== undefined) R.m = M.mirM;
  return R;
}
export function flip(M) { for (let i = 0; i < M.n.length; i++) M.n[i] = -M.n[i]; for (let i = 0; i < M.t.length; i += 3) { const a = M.t[i + 1]; M.t[i + 1] = M.t[i + 2]; M.t[i + 2] = a; } return M; }
export function join(list, m) {
  const R = mesh(m ?? list[0]?.m ?? 0); const uv = list.some((q) => q.uv); if (uv) R.uv = [];
  for (const M of list) { const o = R.p.length / 3; for (const v of M.p) R.p.push(v); for (const v of M.n) R.n.push(v); for (const v of M.t) R.t.push(v + o); if (uv) { if (M.uv) for (const v of M.uv) R.uv.push(v); else for (let i = 0; i < (M.p.length / 3) * 2; i++) R.uv.push(0); } }
  return R;
}
/** Move / turn / scale: rot = [x,y,z] radians applied X then Y then Z, s number or [x,y,z]. */
export function xf(M, { t = [0, 0, 0], r = [0, 0, 0], s = 1 } = {}) {
  const S = typeof s === 'number' ? [s, s, s] : s, [cx, cy, cz] = r.map(Math.cos), [sx, sy, sz] = r.map(Math.sin);
  const R = [cy * cz, cz * sx * sy - cx * sz, sx * sz + cx * cz * sy, cy * sz, cx * cz + sx * sy * sz, cx * sy * sz - cz * sx, -sy, cy * sx, cx * cy];
  const Q = clone(M), P = Q.p, N = Q.n;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i] * S[0], y = P[i + 1] * S[1], z = P[i + 2] * S[2];
    P[i] = R[0] * x + R[1] * y + R[2] * z + t[0]; P[i + 1] = R[3] * x + R[4] * y + R[5] * z + t[1]; P[i + 2] = R[6] * x + R[7] * y + R[8] * z + t[2];
    const a = N[i] / S[0], b = N[i + 1] / S[1], c = N[i + 2] / S[2], u = R[0] * a + R[1] * b + R[2] * c, v = R[3] * a + R[4] * b + R[5] * c, w = R[6] * a + R[7] * b + R[8] * c, l = Math.hypot(u, v, w) || 1;
    N[i] = u / l; N[i + 1] = v / l; N[i + 2] = w / l;
  }
  if (S[0] * S[1] * S[2] < 0) for (let i = 0; i < Q.t.length; i += 3) { const a = Q.t[i + 1]; Q.t[i + 1] = Q.t[i + 2]; Q.t[i + 2] = a; }
  return Q;
}

// ---- implicit surface -> mesh ---------------------------------------------------------------------------------------
const E = 4e-4;
export function grad(f, x, y, z, e = E) {
  const a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), k = 0.5 / e;
  return [a * k, b * k, c * k];
}
export function project(f, p, it = 4, lim = 0.03) {
  for (let i = 0; i < it; i++) {
    const v = f(p[0], p[1], p[2]); if (Math.abs(v) < 1e-7) break;
    const g = grad(f, p[0], p[1], p[2]), l = g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1e-9; let k = v / l;
    const d = Math.abs(k) * Math.sqrt(l); if (d > lim) k *= lim / d;
    p[0] -= g[0] * k; p[1] -= g[1] * k; p[2] -= g[2] * k;
  }
  return p;
}
/**
 * Dense mesh of f = 0 inside box [x0,y0,z0,x1,y1,z1]. half: f is symmetric in x and only x >= 0 is built, with a clean
 * row of vertices exactly on x = 0.
 */
export function surface(f, box, h, { half = false, m = 0, ne = 1e-3, slack = 1.35 } = {}) {
  const x0 = half ? -h / 2 : box[0], y0 = box[1], z0 = box[2];
  const B = 8, nx = Math.ceil((box[3] - x0) / h / B) * B + 1, ny = Math.ceil((box[4] - y0) / h / B) * B + 1, nz = Math.ceil((box[5] - z0) / h / B) * B + 1;
  const V = new Float32Array(nx * ny * nz).fill(NaN), sx = ny * nz, sy = nz;
  const bx = (nx - 1) / B, by = (ny - 1) / B, bz = (nz - 1) / B, near = (B * h * Math.sqrt(3)) / 2 * slack, act = [];
  for (let i = 0; i < bx; i++) for (let j = 0; j < by; j++) for (let k = 0; k < bz; k++) {
    const v = f(x0 + (i * B + B / 2) * h, y0 + (j * B + B / 2) * h, z0 + (k * B + B / 2) * h);
    if (Math.abs(v) > near) continue;
    act.push(i, j, k);
    for (let a = 0; a <= B; a++) for (let b = 0; b <= B; b++) for (let c = 0; c <= B; c++) {
      const X = i * B + a, Y = j * B + b, Z = k * B + c, o = X * sx + Y * sy + Z;
      if (V[o] !== V[o]) V[o] = f(x0 + X * h, y0 + Y * h, z0 + Z * h);
    }
  }
  const id = new Map(), M = mesh(m), C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const ED = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], cv = new Float64Array(8);
  const cell = (X, Y, Z) => {
    const key = (X * ny + Y) * nz + Z; let q = id.get(key); if (q !== undefined) return q;
    for (let i = 0; i < 8; i++) { const c = C[i]; cv[i] = V[(X + c[0]) * sx + (Y + c[1]) * sy + Z + c[2]]; }
    let a = 0, b = 0, c = 0, n = 0;
    for (const [i, j] of ED) if (cv[i] < 0 !== cv[j] < 0) { const t = cv[i] / (cv[i] - cv[j]); a += C[i][0] + (C[j][0] - C[i][0]) * t; b += C[i][1] + (C[j][1] - C[i][1]) * t; c += C[i][2] + (C[j][2] - C[i][2]) * t; n++; }
    const p = [x0 + (X + a / n) * h, y0 + (Y + b / n) * h, z0 + (Z + c / n) * h];
    if (half && X === 0) p[0] = 0;
    project(f, p, 5, h); if (half && X === 0) p[0] = 0;
    const g = grad(f, p[0], p[1], p[2], ne); if (half && X === 0) g[0] = 0; const l = Math.hypot(...g) || 1;
    q = add(M, p[0], p[1], p[2], g[0] / l, g[1] / l, g[2] / l); id.set(key, q); return q;
  };
  const quad = (a, b, c, d) => { // split along the diagonal that follows the surface better
    const P = M.n, dot = (i, j) => P[i * 3] * P[j * 3] + P[i * 3 + 1] * P[j * 3 + 1] + P[i * 3 + 2] * P[j * 3 + 2];
    if (dot(a, c) >= dot(b, d)) M.t.push(a, b, c, a, c, d); else M.t.push(a, b, d, b, c, d);
  };
  for (let q = 0; q < act.length; q += 3) for (let a = 0; a < B; a++) for (let b = 0; b < B; b++) for (let c = 0; c < B; c++) {
    const X = act[q] * B + a, Y = act[q + 1] * B + b, Z = act[q + 2] * B + c, o = X * sx + Y * sy + Z, v = V[o], s = v < 0;
    if (Y && Z && V[o + sx] < 0 !== s) { const w = [cell(X, Y - 1, Z - 1), cell(X, Y, Z - 1), cell(X, Y, Z), cell(X, Y - 1, Z)]; s ? quad(...w) : quad(w[3], w[2], w[1], w[0]); }
    if (X && Z && V[o + sy] < 0 !== s) { const w = [cell(X - 1, Y, Z - 1), cell(X - 1, Y, Z), cell(X, Y, Z), cell(X, Y, Z - 1)]; s ? quad(...w) : quad(w[3], w[2], w[1], w[0]); }
    if (X && Y && V[o + 1] < 0 !== s) { const w = [cell(X - 1, Y - 1, Z), cell(X, Y - 1, Z), cell(X, Y, Z), cell(X - 1, Y, Z)]; s ? quad(...w) : quad(w[3], w[2], w[1], w[0]); }
  }
  return M;
}

// ---- cutting --------------------------------------------------------------------------------------------------------
const compact = (M, tris) => {
  const map = new Int32Array(M.p.length / 3).fill(-1), R = mesh(M.m); if (M.uv) R.uv = [];
  for (const v of tris) { let q = map[v]; if (q < 0) { q = map[v] = add(R, M.p[v * 3], M.p[v * 3 + 1], M.p[v * 3 + 2], M.n[v * 3], M.n[v * 3 + 1], M.n[v * 3 + 2]); if (M.uv) R.uv.push(M.uv[v * 2], M.uv[v * 2 + 1]); } R.t.push(q); }
  return R;
};
const mid = (M, a, b, t, f) => {
  const P = M.p, N = M.n, q = [lerp(P[a * 3], P[b * 3], t), lerp(P[a * 3 + 1], P[b * 3 + 1], t), lerp(P[a * 3 + 2], P[b * 3 + 2], t)]; let n;
  if (f) { const c = P[a * 3] === 0 && P[b * 3] === 0; project(f, q, 2, 0.004); if (c) q[0] = 0; n = grad(f, q[0], q[1], q[2], 1e-3); if (c) n[0] = 0; } else n = [lerp(N[a * 3], N[b * 3], t), lerp(N[a * 3 + 1], N[b * 3 + 1], t), lerp(N[a * 3 + 2], N[b * 3 + 2], t)];
  const l = Math.hypot(...n) || 1; const i = add(M, q[0], q[1], q[2], n[0] / l, n[1] / l, n[2] / l);
  if (M.uv) M.uv.push(lerp(M.uv[a * 2], M.uv[b * 2], t), lerp(M.uv[a * 2 + 1], M.uv[b * 2 + 1], t)); return i;
};
/** Split every edge longer than len whose middle satisfies |g| < d (smooth cut lines). */
export function refine(M, g, d, len, f = null, rounds = 3) {
  for (let r = 0; r < rounds; r++) {
    const n = M.p.length / 3, val = new Float64Array(n), E2 = new Map(), T = [];
    for (let i = 0; i < n; i++) val[i] = g(M.p[i * 3], M.p[i * 3 + 1], M.p[i * 3 + 2]);
    let hit = 0;
    const e = (a, b) => {
      const k = a < b ? a * 4194304 + b : b * 4194304 + a; let q = E2.get(k); if (q !== undefined) return q; q = -1;
      const L = Math.hypot(M.p[a * 3] - M.p[b * 3], M.p[a * 3 + 1] - M.p[b * 3 + 1], M.p[a * 3 + 2] - M.p[b * 3 + 2]);
      if (L > len && (val[a] < 0 !== val[b] < 0 || Math.min(Math.abs(val[a]), Math.abs(val[b])) < d)) { q = mid(M, a, b, 0.5, f); hit++; }
      E2.set(k, q); return q;
    };
    for (let i = 0; i < M.t.length; i += 3) {
      const a = M.t[i], b = M.t[i + 1], c = M.t[i + 2], x = e(a, b), y = e(b, c), z = e(c, a), k = (x >= 0) + (y >= 0) + (z >= 0);
      if (!k) T.push(a, b, c);
      else if (k === 3) T.push(a, x, z, x, b, y, z, y, c, x, y, z);
      else if (k === 1) { if (x >= 0) T.push(a, x, c, x, b, c); else if (y >= 0) T.push(a, b, y, a, y, c); else T.push(a, b, z, z, b, c); }
      else if (x < 0) T.push(a, b, y, a, y, z, z, y, c); else if (y < 0) T.push(a, x, z, x, b, c, x, c, z); else T.push(a, x, c, x, b, y, x, y, c);
    }
    M.t = T; if (!hit) break;
  }
  return M;
}
/** [inside, outside] of g < 0. */
export function cut(M0, g, f = null) {
  const M = clone(M0), n = M.p.length / 3, val = new Float64Array(n), E2 = new Map(), A = [], Bb = [];
  for (let i = 0; i < n; i++) { val[i] = g(M.p[i * 3], M.p[i * 3 + 1], M.p[i * 3 + 2]); if (Math.abs(val[i]) < 1e-9) val[i] = 1e-9; }
  const e = (a, b) => {
    if (a > b) [a, b] = [b, a]; const k = a * 4194304 + b; let q = E2.get(k); if (q !== undefined) return q;
    let lo = 0, hi = 1; const sa = val[a] < 0, P = M.p;
    for (let i = 0; i < 12; i++) { const t = i < 3 ? clamp(lo + (hi - lo) * 0.5) : (lo + hi) / 2, v = g(lerp(P[a * 3], P[b * 3], t), lerp(P[a * 3 + 1], P[b * 3 + 1], t), lerp(P[a * 3 + 2], P[b * 3 + 2], t)); if (v < 0 === sa) lo = t; else hi = t; }
    q = mid(M, a, b, clamp((lo + hi) / 2, 1e-3, 1 - 1e-3), f); E2.set(k, q); return q;
  };
  for (let i = 0; i < M.t.length; i += 3) {
    let a = M.t[i], b = M.t[i + 1], c = M.t[i + 2]; const x = val[a] < 0, y = val[b] < 0, z = val[c] < 0;
    if (x === y && y === z) { (x ? A : Bb).push(a, b, c); continue; }
    if (x === z) [a, b, c] = [b, c, a]; else if (x === y) [a, b, c] = [c, a, b];
    const s = val[a] < 0, u = e(a, b), v = e(a, c); (s ? A : Bb).push(a, u, v); (s ? Bb : A).push(u, b, c, u, c, v);
  }
  return [compact(M, A), compact(M, Bb)];
}
export const keep = (M, g, f) => cut(M, g, f)[0];
export const drop = (M, g, f) => cut(M, g, f)[1];

/** Closed / open boundary runs as vertex lists, material on the left. skip(p,q): edges to ignore (the mirror plane). */
export function loops(M, skip = null) {
  const S = new Map();
  for (let i = 0; i < M.t.length; i += 3) for (let k = 0; k < 3; k++) { const a = M.t[i + k], b = M.t[i + ((k + 1) % 3)], r = b * 4194304 + a; if (S.has(r)) S.delete(r); else S.set(a * 4194304 + b, [a, b]); }
  const nx = new Map(), has = new Set();
  for (const [a, b] of S.values()) { if (skip && skip(M.p.slice(a * 3, a * 3 + 3), M.p.slice(b * 3, b * 3 + 3))) continue; if (!nx.has(a)) nx.set(a, []); nx.get(a).push(b); has.add(b); }
  const out = [], walk = (s) => { const L = [s]; let c = s; for (;;) { const q = nx.get(c); if (!q || !q.length) return { v: L, closed: false }; const d = q.pop(); if (d === s) return { v: L, closed: true }; L.push(d); c = d; } };
  for (const s of [...nx.keys()]) if (!has.has(s) && nx.get(s).length) out.push(walk(s));
  for (const s of nx.keys()) while (nx.get(s).length) out.push(walk(s));
  return out.filter((l) => l.v.length > 2);
}
const onMid = (a, b) => Math.abs(a[0]) < 1e-6 && Math.abs(b[0]) < 1e-6;
/**
 * Fold the free edges of a panel. prof: [[out, in, angle]...] distances along the surface away from the panel and into
 * the body; angle 0 = surface normal, 90 = facing out. Returns the panel with the first rings, and the deep rings (dark).
 */
export function fold(M, prof, { from = 99, m2 = null, skip = onMid, smoothN = 2, sel = null } = {}) {
  const R = clone(M), D = mesh(m2 ?? M.m);
  for (const { v: L, closed } of loops(M, skip)) {
    const n = L.length; if (sel && !sel(L.map((i) => M.p.slice(i * 3, i * 3 + 3)))) continue;
    let O = L.map((v, i) => {
      const a = L[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = L[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], N = [M.n[v * 3], M.n[v * 3 + 1], M.n[v * 3 + 2]];
      const t = [M.p[b * 3] - M.p[a * 3], M.p[b * 3 + 1] - M.p[a * 3 + 1], M.p[b * 3 + 2] - M.p[a * 3 + 2]];
      return [t[1] * N[2] - t[2] * N[1], t[2] * N[0] - t[0] * N[2], t[0] * N[1] - t[1] * N[0]];
    });
    const norm = (o, v) => { const N = [M.n[v * 3], M.n[v * 3 + 1], M.n[v * 3 + 2]], d = o[0] * N[0] + o[1] * N[1] + o[2] * N[2]; const q = [o[0] - N[0] * d, o[1] - N[1] * d, o[2] - N[2] * d], l = Math.hypot(...q) || 1; return q.map((x) => x / l); };
    O = O.map((o, i) => norm(o, L[i]));
    for (let k = 0; k < smoothN; k++) O = O.map((o, i) => { const a = O[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = O[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]; return norm([o[0] * 2 + a[0] + b[0], o[1] * 2 + a[1] + b[1], o[2] * 2 + a[2] + b[2]], L[i]); });
    let prev = L, P0 = R;
    prof.forEach(([o, d, ang], k) => {
      const T = k >= from ? D : R, ca = Math.cos((ang * Math.PI) / 180), sa = Math.sin((ang * Math.PI) / 180);
      const put = (X, o2, d2, c2, s2) => L.map((v, i) => { const q = O[i], N = [M.n[v * 3], M.n[v * 3 + 1], M.n[v * 3 + 2]]; let x = M.p[v * 3] + q[0] * o2 - N[0] * d2; if (Math.abs(M.p[v * 3]) < 1e-6) x = 0; return add(X, x, M.p[v * 3 + 1] + q[1] * o2 - N[1] * d2, M.p[v * 3 + 2] + q[2] * o2 - N[2] * d2, N[0] * c2 + q[0] * s2, N[1] * c2 + q[1] * s2, N[2] * c2 + q[2] * s2); });
      if (T !== P0) { const [a, b] = k ? prof[k - 1] : [0, 0]; prev = put(T, a, b, ca, sa); P0 = T; }
      const cur = put(T, o, d, ca, sa);
      for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n; T.t.push(prev[i], cur[i], cur[j], prev[i], cur[j], prev[j]); }
      prev = cur;
    });
  }
  if (R.uv) while (R.uv.length < (R.p.length / 3) * 2) R.uv.push(0, 0);
  return D.t.length ? [R, D] : [R];
}
/** Slide along the normals. */
export function push(M, d) { const R = clone(M); for (let i = 0; i < R.p.length; i++) R.p[i] += R.n[i] * d; for (let i = 0; i < R.p.length; i += 3) if (Math.abs(M.p[i]) < 1e-6) R.p[i] = 0; return R; }

// ---- simple solids --------------------------------------------------------------------------------------------------
/** Box with rounded edges, centred. */
export function rbox(w, h, d, r = 0.01, seg = 2, m = 0) {
  r = Math.min(r, w / 2, h / 2, d / 2); const M = mesh(m), a = [w / 2 - r, h / 2 - r, d / 2 - r], n = seg + 1;
  const face = (ax, s) => { // grid over one face, edges bent onto the rounding
    const u = (ax + 1) % 3, v = (ax + 2) % 3, id = [], st = [...Array(n)].map((_, i) => -Math.PI / 4 + (i / seg) * Math.PI / 4);
    const k = [...st.map((q) => [-1, q]), ...st.map((q) => [1, -q]).reverse()];
    for (const [su, qu] of k) for (const [sv, qv] of k) {
      const N = [0, 0, 0]; N[ax] = s; N[u] = Math.tan(qu) ; N[v] = Math.tan(qv); const l = Math.hypot(...N); N[0] /= l; N[1] /= l; N[2] /= l;
      const p = [0, 0, 0]; p[ax] = s * a[ax]; p[u] = su * a[u]; p[v] = sv * a[v]; id.push(add(M, p[0] + N[0] * r, p[1] + N[1] * r, p[2] + N[2] * r, ...N));
    }
    const K = k.length; for (let i = 0; i < K - 1; i++) for (let j = 0; j < K - 1; j++) { const q = [id[i * K + j], id[(i + 1) * K + j], id[(i + 1) * K + j + 1], id[i * K + j + 1]]; s > 0 ? M.t.push(q[0], q[1], q[2], q[0], q[2], q[3]) : M.t.push(q[2], q[1], q[0], q[3], q[2], q[0]); }
  };
  for (let ax = 0; ax < 3; ax++) { face(ax, 1); face(ax, -1); }
  return M;
}
/** Profile [[radius, along, crease?]...] turned about the x axis. Points marked with a third value get a hard edge. */
export function lathe(prof, seg = 32, m = 0, a0 = 0, a1 = Math.PI * 2) {
  const M = mesh(m), full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6, runs = [[prof[0]]];
  for (let i = 1; i < prof.length; i++) { runs[runs.length - 1].push(prof[i]); if (prof[i][2] && i < prof.length - 1) runs.push([prof[i]]); }
  for (const P of runs) {
    const N = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; }), rows = [];
    for (let j = 0; j <= seg; j++) { const q = a0 + ((a1 - a0) * j) / seg, c = Math.cos(q), s = Math.sin(q); rows.push(full && j === seg ? rows[0] : P.map((p, i) => add(M, p[1], p[0] * c, p[0] * s, N[i][1], N[i][0] * c, N[i][0] * s))); }
    for (let j = 0; j < seg; j++) for (let i = 0; i < P.length - 1; i++) { const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i + 1], d = rows[j + 1][i]; if (P[i][0] > 1e-6) M.t.push(a, b, d); if (P[i + 1][0] > 1e-6) M.t.push(b, c, d); }
  }
  return M;
}
/** Round bar along a path; r number or per-point list. caps close the ends. */
export function tube(path, r, seg = 10, m = 0, caps = true) {
  const M = mesh(m), n = path.length, rows = []; let U = null;
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)], T = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...T) || 1; T[0] /= l; T[1] /= l; T[2] /= l;
    if (!U) U = Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; const d = U[0] * T[0] + U[1] * T[1] + U[2] * T[2]; U = [U[0] - T[0] * d, U[1] - T[1] * d, U[2] - T[2] * d]; const k = Math.hypot(...U) || 1; U = U.map((x) => x / k);
    const W = [T[1] * U[2] - T[2] * U[1], T[2] * U[0] - T[0] * U[2], T[0] * U[1] - T[1] * U[0]], R = Array.isArray(r) ? r[i] : r, row = [];
    for (let j = 0; j < seg; j++) { const q = (j / seg) * Math.PI * 2, c = Math.cos(q), s = Math.sin(q), N = [U[0] * c + W[0] * s, U[1] * c + W[1] * s, U[2] * c + W[2] * s]; row.push(add(M, path[i][0] + N[0] * R, path[i][1] + N[1] * R, path[i][2] + N[2] * R, ...N)); }
    rows.push(row);
    if (caps && (i === 0 || i === n - 1)) { const s = i ? 1 : -1, c = add(M, ...path[i], T[0] * s, T[1] * s, T[2] * s), k2 = row.map((v) => add(M, M.p[v * 3], M.p[v * 3 + 1], M.p[v * 3 + 2], T[0] * s, T[1] * s, T[2] * s)); for (let j = 0; j < seg; j++) { const a2 = k2[j], b2 = k2[(j + 1) % seg]; i ? M.t.push(c, a2, b2) : M.t.push(c, b2, a2); } }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const k = (j + 1) % seg, a = rows[i][j], b = rows[i][k], c = rows[i + 1][k], d = rows[i + 1][j]; M.t.push(a, b, c, a, c, d); }
  return M;
}
/** Flat outline [[x,y]...] (counter-clockwise) pushed along z from z0 to z1 with a bevelled front edge. */
export function plate(P, z0, z1, bev = 0, m = 0, back = false) {
  const M = mesh(m), n = P.length, inset = (d) => P.map((p, i) => { const a = P[(i + n - 1) % n], b = P[(i + 1) % n]; let x = b[1] - a[1], y = -(b[0] - a[0]); const l = Math.hypot(x, y) || 1; return [p[0] - (x / l) * d, p[1] - (y / l) * d, x / l, y / l]; });
  const O = inset(0), I = bev ? inset(bev) : O, s = Math.sign(z1 - z0) || 1;
  const wall = (A, za, B, zb, nz) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n, k = 1 / Math.hypot(1, nz), v = [[A[i], za], [A[j], za], [B[j], zb], [B[i], zb]].map(([q, z]) => add(M, q[0], q[1], z, q[2] * k, q[3] * k, nz * k)); s > 0 ? M.t.push(v[0], v[1], v[2], v[0], v[2], v[3]) : M.t.push(v[2], v[1], v[0], v[3], v[2], v[0]); } };
  wall(O, z0, O, z1 - s * bev, 0); if (bev) wall(O, z1 - s * bev, I, z1, s);
  const cap = (Q, z, sg) => { const id = Q.map((q) => add(M, q[0], q[1], z, 0, 0, sg)); for (const t of ear(Q)) sg > 0 ? M.t.push(id[t[0]], id[t[1]], id[t[2]]) : M.t.push(id[t[2]], id[t[1]], id[t[0]]); };
  cap(I, z1, s); if (back) cap(O, z0, -s); return M;
}
function ear(P) { // small polygon triangulation
  const n = P.length, V = [...Array(n).keys()], T = []; let g = 0; const cr = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]);
  while (V.length > 3 && g++ < 5000) { let ok = false; for (let i = 0; i < V.length; i++) { const a = V[(i + V.length - 1) % V.length], b = V[i], c = V[(i + 1) % V.length]; if (cr(a, b, c) <= 1e-14) continue; if (V.some((q) => q !== a && q !== b && q !== c && cr(a, b, q) >= 0 && cr(b, c, q) >= 0 && cr(c, a, q) >= 0)) continue; T.push([a, b, c]); V.splice(i, 1); ok = true; break; } if (!ok) { V.splice(0, 1); } }
  if (V.length === 3) T.push(V.slice()); return T;
}
/** Rounded rectangle outline, counter-clockwise. */
export const rrect = (w, h, r, seg = 4, cx = 0, cy = 0) => roundPoly([[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]], r, seg);
export const circle = (r, n = 24, cx = 0, cy = 0) => [...Array(n)].map((_, i) => [cx + Math.cos((i / n) * 2 * Math.PI) * r, cy + Math.sin((i / n) * 2 * Math.PI) * r]);
export const bounds = (M) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < M.p.length; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], M.p[i + k]); b[k + 3] = Math.max(b[k + 3], M.p[i + k]); } return b; };
/** Put a mesh into the frame (o; ex, ey, ez) (columns must be orthonormal). */
export function frame(M, o, ex, ey, ez) {
  const Q = clone(M), go = (A, i, t) => { const x = A[i], y = A[i + 1], z = A[i + 2]; for (let k = 0; k < 3; k++) A[i + k] = ex[k] * x + ey[k] * y + ez[k] * z + (t ? o[k] : 0); };
  for (let i = 0; i < Q.p.length; i += 3) { go(Q.p, i, 1); go(Q.n, i, 0); }
  return Q;
}
export const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/** March a ray onto f = 0. */
export function hit(f, o, d, n = 80) { let t = 0; const u = unit(d); for (let i = 0; i < n; i++) { const v = f(o[0] + u[0] * t, o[1] + u[1] * t, o[2] + u[2] * t); if (Math.abs(v) < 1e-6) break; t += v * 0.85; } return [o[0] + u[0] * t, o[1] + u[1] * t, o[2] + u[2] * t]; }
export const normalAt = (f, p) => unit(grad(f, p[0], p[1], p[2], 1e-3));
/** Stand a mesh (local z = outward, local y = up) on the surface at p. */
export function stick(M, f, p, { off = 0, up = [0, 1, 0], n = null } = {}) { const ez = n || normalAt(f, p), ex = unit(cross(up, ez)), ey = cross(ez, ex); return frame(M, [p[0] + ez[0] * off, p[1] + ez[1] * off, p[2] + ez[2] * off], ex, ey, ez); }
// distance helpers for free-form solids
export const sdBox = (x, y, z, a, b, c, r = 0) => { const u = Math.abs(x) - a + r, v = Math.abs(y) - b + r, w = Math.abs(z) - c + r; return Math.hypot(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) + Math.min(Math.max(u, v, w), 0) - r; };
export const sdCap = (x, y, z, a, b, r) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [x - a[0], y - a[1], z - a[2]], t = clamp(dot(w, d) / dot(d, d)); return Math.hypot(w[0] - d[0] * t, w[1] - d[1] * t, w[2] - d[2] * t) - r; };
export const rot2 = (a) => { const c = Math.cos(a), s = Math.sin(a); return (x, y) => [c * x + s * y, -s * x + c * y]; };
export const isoBox = (f, box, h, m, o = {}) => { const M = surface(f, box, h, o); M.m = m; return M; };

/** One skin whose triangles carry labels. Splitting by a function cuts every neighbour too, so the skin stays watertight. */
export class Skin {
  constructor(M, f, first = 'rest') { this.M = clone(M); this.f = f; this.names = [first]; this.lab = new Array(M.t.length / 3).fill(0); }
  id(n) { let i = this.names.indexOf(n); if (i < 0) { i = this.names.length; this.names.push(n); } return i; }
  /** triangles of label `from` with g < 0 become label `to` */
  split(from, g, to) {
    const M = this.M, P = M.p, A = this.id(from), B = this.id(to), val = new Map(), E2 = new Map(), T = [], L = []; let hits = 0;
    const V = (i) => { let v = val.get(i); if (v === undefined) { v = g(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); if (Math.abs(v) < 1e-9) v = 1e-9; val.set(i, v); } return v; }, key = (a, b) => (a < b ? a * 4194304 + b : b * 4194304 + a);
    const e = (a, b) => {
      if (a > b) [a, b] = [b, a]; const k = key(a, b); let q = E2.get(k); if (q !== undefined) return q; let lo = 0, hi = 1; const sa = V(a) < 0;
      for (let i = 0; i < 12; i++) { const t = (lo + hi) / 2, v = g(lerp(P[a * 3], P[b * 3], t), lerp(P[a * 3 + 1], P[b * 3 + 1], t), lerp(P[a * 3 + 2], P[b * 3 + 2], t)); if (v < 0 === sa) lo = t; else hi = t; }
      const t = (lo + hi) / 2;
      q = mid(M, a, b, clamp(t, 1e-3, 1 - 1e-3), this.f); E2.set(k, q); return q;
    };
    const n = this.lab.length;
    for (let i = 0; i < n; i++) if (this.lab[i] === A) { const a = M.t[i * 3], b = M.t[i * 3 + 1], c = M.t[i * 3 + 2], x = V(a) < 0, y = V(b) < 0, z = V(c) < 0; if (x || y || z) hits++; if (x !== y) e(a, b); if (y !== z) e(b, c); if (z !== x) e(c, a); }
    if (!hits) return 0;
    for (let i = 0; i < n; i++) {
      let a = M.t[i * 3], b = M.t[i * 3 + 1], c = M.t[i * 3 + 2]; const l = this.lab[i], x = E2.get(key(a, b)) ?? -1, y = E2.get(key(b, c)) ?? -1, z = E2.get(key(c, a)) ?? -1, k = (x >= 0) + (y >= 0) + (z >= 0), out = (l2, ...v) => { for (let j = 0; j < v.length; j += 3) { T.push(v[j], v[j + 1], v[j + 2]); L.push(l2); } };
      if (!k) { out(l === A && val.get(a) < 0 && val.get(b) < 0 && val.get(c) < 0 ? B : l, a, b, c); continue; }
      const side = (...v) => { if (l !== A) return l; let s = 0; for (const q of v) s += val.has(q) ? Math.sign(val.get(q)) : 0; return s < 0 ? B : A; }; // new points lie on the line and do not vote
      const tri = (p, q, r) => out(side(p, q, r), p, q, r);
      if (k === 3) { tri(a, x, z); tri(x, b, y); tri(z, y, c); out(l, x, y, z); }
      else if (k === 1) { if (x >= 0) { tri(a, x, c); tri(x, b, c); } else if (y >= 0) { tri(a, b, y); tri(a, y, c); } else { tri(a, b, z); tri(z, b, c); } }
      else if (x < 0) { tri(a, b, y); tri(a, y, z); tri(z, y, c); } else if (y < 0) { tri(a, x, z); tri(x, b, c); tri(x, c, z); } else { tri(a, x, c); tri(x, b, y); tri(x, y, c); }
    }
    M.t = T; this.lab = L; return hits;
  }
  /** label -> its own mesh */
  part(n, m) { const l = this.names.indexOf(n), t = []; if (l < 0) return mesh(m); for (let i = 0; i < this.lab.length; i++) if (this.lab[i] === l) t.push(this.M.t[i * 3], this.M.t[i * 3 + 1], this.M.t[i * 3 + 2]); const R = compact(this.M, t); if (m !== undefined) R.m = m; return R; }
}
