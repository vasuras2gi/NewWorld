// Ambient occlusion: rays against a bounding-volume tree of the finished vehicle, with the road underneath.
export function tree(pieces) {
  const T = []; for (const M of pieces) for (let i = 0; i < M.t.length; i++) { const v = M.t[i] * 3; T.push(M.p[v], M.p[v + 1], M.p[v + 2]); }
  const V = new Float32Array(T), n = V.length / 9, id = new Uint32Array(n), c = new Float32Array(n * 3), nodes = [];
  for (let i = 0; i < n; i++) { id[i] = i; for (let k = 0; k < 3; k++) c[i * 3 + k] = (V[i * 9 + k] + V[i * 9 + 3 + k] + V[i * 9 + 6 + k]) / 3; }
  const build = (a, b) => {
    const q = nodes.length / 8; nodes.push(1e9, 1e9, 1e9, -1e9, -1e9, -1e9, 0, 0); const o = q * 8;
    for (let i = a; i < b; i++) for (let j = 0; j < 9; j++) { const x = V[id[i] * 9 + j], k = j % 3; if (x < nodes[o + k]) nodes[o + k] = x; if (x > nodes[o + 3 + k]) nodes[o + 3 + k] = x; }
    if (b - a <= 4) { nodes[o + 6] = a; nodes[o + 7] = b - a; return q; }
    let ax = 0, w = 0; for (let k = 0; k < 3; k++) if (nodes[o + 3 + k] - nodes[o + k] > w) { w = nodes[o + 3 + k] - nodes[o + k]; ax = k; }
    const s = id.subarray(a, b); s.sort((x, y) => c[x * 3 + ax] - c[y * 3 + ax]); const m = (a + b) >> 1; build(a, m); nodes[o + 6] = build(m, b); nodes[o + 7] = 0; return q;
  };
  if (n) build(0, n); const N = new Float32Array(nodes), W = new Float32Array(n * 9); for (let i = 0; i < n; i++) W.set(V.subarray(id[i] * 9, id[i] * 9 + 9), i * 9);
  const st = new Int32Array(64);
  return (ox, oy, oz, dx, dy, dz, max) => { // nearest hit distance, or max
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let sp = 0, best = max; st[sp++] = 0;
    while (sp) {
      const q = st[--sp], o = q * 8; let a = (N[o] - ox) * ix, b = (N[o + 3] - ox) * ix, lo = Math.min(a, b), hi = Math.max(a, b);
      a = (N[o + 1] - oy) * iy; b = (N[o + 4] - oy) * iy; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); a = (N[o + 2] - oz) * iz; b = (N[o + 5] - oz) * iz; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
      if (hi < Math.max(lo, 0) || lo > best) continue;
      const cnt = N[o + 7]; if (!cnt) { st[sp++] = N[o + 6]; st[sp++] = q + 1; continue; }
      for (let i = N[o + 6], e = i + cnt; i < e; i++) {
        const j = i * 9, x0 = W[j], y0 = W[j + 1], z0 = W[j + 2], ax = W[j + 3] - x0, ay = W[j + 4] - y0, az = W[j + 5] - z0, bx = W[j + 6] - x0, by = W[j + 7] - y0, bz = W[j + 8] - z0;
        const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz; if (Math.abs(det) < 1e-12) continue; const f = 1 / det, tx = ox - x0, ty = oy - y0, tz = oz - z0, u = (tx * px + ty * py + tz * pz) * f; if (u < 0 || u > 1) continue;
        const qx = ty * az - tz * ay, qy = tz * ax - tx * az, qz = tx * ay - ty * ax, v = (dx * qx + dy * qy + dz * qz) * f; if (v < 0 || u + v > 1) continue; const t = (bx * qx + by * qy + bz * qz) * f; if (t > 1e-4 && t < best) best = t;
      }
    }
    return best;
  };
}
const DIR = []; { const n = 40, g = Math.PI * (3 - Math.sqrt(5)); for (let i = 0; i < n; i++) { const r = Math.sqrt((i + 0.5) / n), a = i * g; DIR.push([Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)]); } }
/** Adds M.ao (0 dark .. 1 open). reach: metres after which a surface no longer shades. */
export function bake(M, ray, { reach = 0.9, ground = true, floor = 0.12, off = 0.004, lift = 0 } = {}) {
  const n = M.p.length / 3; M.ao = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = M.p[i * 3], y = M.p[i * 3 + 1], z = M.p[i * 3 + 2], a = M.n[i * 3], b = M.n[i * 3 + 1], c = M.n[i * 3 + 2]; const s = c < 0 ? -1 : 1, k = -1 / (s + c), q = a * b * k, ux = 1 + s * a * a * k, uy = s * q, uz = -s * a, vx = q, vy = s + b * b * k, vz = -b; let sum = 0;
    for (const [p, r, t] of DIR) { const dx = ux * p + vx * r + a * t, dy = uy * p + vy * r + b * t, dz = uz * p + vz * r + c * t; let h = ray(x + a * off, y + b * off, z + c * off, dx || 1e-9, dy || 1e-9, dz || 1e-9, reach); let w = h >= reach ? 1 : (h / reach) ** 0.75 * 0.85; if (ground && dy < 0) { const g = (y + b * off) / -dy; if (g < h && g < 2.2) w = Math.min(w, 0.28 + 0.72 * (g / 2.2)); } sum += w; }
    M.ao[i] = Math.max(floor, lift + (1 - lift) * (sum / DIR.length));
  }
  return M;
}
