// The ground people and cars stand on = the ground you see. Per loaded chunk: the heights of the terrain mesh's own vertices
// (the smooth formula differs from the drawn triangles, up to metres on a mountain) and, on a finer grid, every low flat thing
// built on it: room floors, plinths, steps, platforms. Nothing sinks into a slab the physics did not know about.
const N = 24, CELLS = 180, STEP = 1.3; // terrain squares per side, fine cells per side, highest slab one can end up on

export class GroundMap {
  constructor(size) { this.size = size; this.map = new Map(); this._k = NaN; this._c = null; }

  add(cx, cz, group) {
    group.updateMatrixWorld(true);
    let t = null; const S = this.size, x0 = cx * S, z0 = cz * S, step = S / CELLS, c = { t: null, pad: null };
    for (const m of group.children) if (m.userData.isGround) { const p = m.geometry.attributes.position; t = new Float32Array(p.count); for (let i = 0; i < p.count; i++) t[i] = p.getY(i); c.col = m.geometry.attributes.color?.array; }
    if (!t) return; c.t = t;
    const v = new Float64Array(9);
    group.traverse((m) => {
      if (!m.isMesh || m.isInstancedMesh || m.isBatchedMesh || m.userData.isGround || m.userData.noStand) return;
      const P = m.geometry.attributes.position; if (!P || !P.array) return;
      if (m.material.transparent && !m.material.depthWrite) return; // pools of light
      const I = m.geometry.index?.array, n = I ? I.length : P.count, M = m.matrixWorld.elements, A = P.isInterleavedBufferAttribute ? null : P.array; if (!A) return;
      for (let i = 0; i + 2 < n; i += 3) {
        const a = (I ? I[i] : i) * 3, b = (I ? I[i + 1] : i + 1) * 3, d = (I ? I[i + 2] : i + 2) * 3;
        // cheap way out first: only flat, large triangles matter (all matrices here turn about y at most)
        const lo = Math.min(A[a + 1], A[b + 1], A[d + 1]), hi = Math.max(A[a + 1], A[b + 1], A[d + 1]); if (hi - lo > 0.35) continue;
        const ux = A[b] - A[a], uz = A[b + 2] - A[a + 2], wx = A[d] - A[a], wz = A[d + 2] - A[a + 2], up = uz * wx - ux * wz; if (up < 1.6) continue;
        for (let q = 0; q < 3; q++) { const o = q === 0 ? a : q === 1 ? b : d, x = A[o], y = A[o + 1], z = A[o + 2]; v[q * 3] = M[0] * x + M[4] * y + M[8] * z + M[12] - x0; v[q * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; v[q * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14] - z0; }
        const mx = (v[0] + v[3] + v[6]) / 3, mz = (v[2] + v[5] + v[8]) / 3, my = (v[1] + v[4] + v[7]) / 3; if (my - this._tri(t, mx, mz) > STEP + 2 ) continue;
        this._fill(c, v, step);
      }
    });
    this.map.set(cx * 100003 + cz, c); this._k = NaN;
  }
  remove(cx, cz) { this.map.delete(cx * 100003 + cz); this._k = NaN; }

  _fill(c, v, step) {
    const [ax, ay, az, bx, by, bz, dx, dy, dz] = v, det = (bz - dz) * (ax - dx) + (dx - bx) * (az - dz); if (Math.abs(det) < 1e-6) return;
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx, dx) / step)), i1 = Math.min(CELLS - 1, Math.floor(Math.max(ax, bx, dx) / step)), j0 = Math.max(0, Math.floor(Math.min(az, bz, dz) / step)), j1 = Math.min(CELLS - 1, Math.floor(Math.max(az, bz, dz) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.5) * step, z = (j + 0.5) * step, p = ((bz - dz) * (x - dx) + (dx - bx) * (z - dz)) / det, q = ((dz - az) * (x - dx) + (ax - dx) * (z - dz)) / det; if (p < -0.001 || q < -0.001 || p + q > 1.001) continue;
      const y = p * ay + q * by + (1 - p - q) * dy, h = y - this._tri(c.t, x, z); if (h < 0.015 || h > STEP) continue;
      if (!c.pad) c.pad = new Float32Array(CELLS * CELLS).fill(-1e9);
      const k = j * CELLS + i; if (y > c.pad[k]) c.pad[k] = y;
    }
  }
  _tri(t, x, z) { // the same two triangles PlaneGeometry draws
    const s = this.size / N, fx = Math.min(N - 1e-6, Math.max(0, x / s)), fz = Math.min(N - 1e-6, Math.max(0, z / s)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j, k = j * (N + 1) + i, a = t[k], d = t[k + 1], b = t[k + N + 1], c = t[k + N + 2];
    return u + w <= 1 ? a + (d - a) * u + (b - a) * w : c + (b - c) * (1 - u) + (d - c) * (1 - w);
  }
  /** Open ground for plants: its height, and its colour in out[o..o+2]. null = something is built here, undefined = not loaded. */
  lawn(x, z, out, o) {
    const S = this.size, cx = Math.floor(x / S), cz = Math.floor(z / S), c = this.map.get(cx * 100003 + cz);
    if (!c || !c.col) return undefined;
    const lx = x - cx * S, lz = z - cz * S;
    if (c.pad && c.pad[Math.min(CELLS - 1, Math.floor((lz / S) * CELLS)) * CELLS + Math.min(CELLS - 1, Math.floor((lx / S) * CELLS))] > -1e8) return null;
    const k = (Math.round((lz / S) * N) * (N + 1) + Math.round((lx / S) * N)) * 3;
    out[o] = c.col[k]; out[o + 1] = c.col[k + 1]; out[o + 2] = c.col[k + 2];
    return this._tri(c.t, lx, lz);
  }
  /** Height of the drawn ground, or null when that chunk is not loaded. */
  at(x, z, refY) {
    const S = this.size, cx = Math.floor(x / S), cz = Math.floor(z / S), k = cx * 100003 + cz;
    if (k !== this._k) { this._k = k; this._c = this.map.get(k) || null; }
    const c = this._c; if (!c) return null;
    const lx = x - cx * S, lz = z - cz * S, y = this._tri(c.t, lx, lz); if (!c.pad) return y;
    const p = c.pad[Math.min(CELLS - 1, Math.floor((lz / S) * CELLS)) * CELLS + Math.min(CELLS - 1, Math.floor((lx / S) * CELLS))];
    return p > y && refY > p - STEP - 0.5 ? p : y;
  }
}
