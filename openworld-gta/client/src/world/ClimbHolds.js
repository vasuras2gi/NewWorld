// =====================================================================================
//  ClimbHolds: everything that sticks out of a wall and can be gripped by a climber: floor slabs, window
//  shades and sills, signboards, balconies and their rails, AC boxes, awnings, and drain pipes to go up on.
//  Read from the parts the chunk builders draw, so a hand only ever closes on something that is there.
//  A hold: { nx, nz (out of the wall), lip (dot(n, front edge)), a0, a1 (range along the wall, world x or z), y (top) }
//  A pipe: { ..., pipe: true, q (where along the wall), y0, y1 }
// =====================================================================================
const CELL = 4, IDX = 8;
const FACES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const GRIP = new Set(["railing", "acunit", "signboard", "signplain", "hwin", "hwinlit", "hwinopen"]);

export class ClimbHolds {
  constructor() { this.byKey = new Map(); }

  build(key, partLists, colliders, tins, worldX, worldZ, box, groundAt, props) {
    const idx = new Map(), grid = new Map();
    for (const b of colliders) {
      if (b.top === undefined || b.sheet || b.low || b.thin) continue;
      const x1 = Math.floor((b.maxX + 1) / IDX), z1 = Math.floor((b.maxZ + 1) / IDX);
      for (let i = Math.floor((b.minX - 1) / IDX); i <= x1; i++) for (let j = Math.floor((b.minZ - 1) / IDX); j <= z1; j++) {
        const k = i * 7919 + j; let l = idx.get(k); if (!l) idx.set(k, (l = [])); l.push(b);
      }
    }
    const seen = new Set();
    let n = 0;
    const put = (h) => {
      const m = h.pipe ? h.q : (h.a0 + h.a1) / 2, id = `${h.nx}${h.nz}${Math.round(h.lip * 5)},${Math.round(m * 5)},${Math.round((h.pipe ? h.y0 : h.y) * 8)}`;
      if (seen.has(id)) return;
      seen.add(id); n++;
      const a0 = h.pipe ? h.q : h.a0, a1 = h.pipe ? h.q : h.a1, o = Math.floor((h.lip * (h.nx || h.nz)) / CELL);
      for (let a = Math.floor(a0 / CELL); a <= Math.floor(a1 / CELL); a++) {
        const k = h.nx ? o * 7919 + a : a * 7919 + o; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(h);
      }
    };
    const part = (x, y, z, hx, hy, hz, tin) => {
      const top = y + hy, pipe = hy > 1.2 && Math.max(hx, hz) <= 0.12;
      if (!pipe && (hy > 0.62 || Math.max(hx, hz) < 0.22)) return;
      const g = groundAt(x, z);
      if (top < g + 1.6) return;
      const l = idx.get(Math.floor(x / IDX) * 7919 + Math.floor(z / IDX));
      if (!l) return;
      for (const [nx, nz] of FACES) {
        let best = null, wall = -Infinity;
        const s = nx || nz, lip = nx ? x * s + hx : z * s + hz, back = nx ? x * s - hx : z * s - hz;
        const c0 = nx ? z - hz : x - hx, c1 = nx ? z + hz : x + hx;
        for (const b of l) { // the wall it is fixed to
          const f = nx ? (s > 0 ? b.maxX : -b.minX) : s > 0 ? b.maxZ : -b.minZ, a0 = nx ? b.minZ : b.minX, a1 = nx ? b.maxZ : b.maxX;
          if (lip < f + 0.05 || lip > f + 1.35 || back > f + 0.25 || (pipe ? top > b.top + 1.2 : top > b.top - 0.25) || b.top < g + 2.4) continue;
          if (b.minY !== undefined && top < b.minY - 0.1) continue;
          const lo = Math.max(c0, a0), hi = Math.min(c1, a1);
          if (hi - lo < (pipe ? 0.04 : 0.34) || f <= wall) continue;
          wall = f; best = [lo, hi];
        }
        if (!best) continue;
        if (pipe) put({ nx, nz, lip, pipe: true, q: (best[0] + best[1]) / 2, y0: y - hy, y1: top });
        else put({ nx, nz, lip, a0: best[0], a1: best[1], y: top, tin });
      }
    };
    for (const parts of partLists) for (const pt of parts) {
      let w, h, d, y = pt.pos[1], yaw = 0;
      if (pt.geo === box && pt.scale) {
        if (pt.rot) { if (Math.abs(pt.rot[0]) > 0.12 || Math.abs(pt.rot[2]) > 0.12) continue; yaw = pt.rot[1] || 0; }
        [w, h, d] = pt.scale;
      } else if (pt.prop && GRIP.has(pt.prop.kind.replace(/\d$/, ""))) {
        const q = pt.prop, z = props[q.kind].size, s = q.s || [1, 1, 1];
        w = z[0] * s[0]; h = z[1] * s[1]; d = z[2] * s[2]; yaw = q.ry || 0; y = q.y + h / 2;
        if (/^hwin/.test(q.kind)) { h = 0.12; y = q.y + 0.08; } // only its sill
      } else continue;
      const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
      if (c > 0.08 && s > 0.08) continue; // walls run along the axes
      let x = worldX + pt.pos[0], z = worldZ + pt.pos[2];
      if (pt.prop?.kind === "railing") { x -= Math.sin(yaw) * d / 2; z -= Math.cos(yaw) * d / 2; } // stands out from its wall
      part(x, y, z, (c * w + s * d) / 2, h / 2, (s * w + c * d) / 2);
    }
    for (const t of tins || []) if (t.type === "awning") { // its front edge is the lower one
      const b = t.box;
      part(t.x, t.y + 0.08 - (t.d / 2) * Math.abs(Math.tan(t.rx)) - 0.02, t.z, (b.maxX - b.minX) / 2, 0.02, (b.maxZ - b.minZ) / 2, t);
    }
    this.byKey.set(key, { grid, n });
  }

  remove(key) { this.byKey.delete(key); }

  /** Calls fn with every hold near a point that faces (nx, nz). */
  near(x, z, nx, nz, fn) {
    const i0 = Math.floor((x - 3) / CELL), i1 = Math.floor((x + 3) / CELL), j0 = Math.floor((z - 3) / CELL), j1 = Math.floor((z + 3) / CELL);
    for (const { grid } of this.byKey.values()) for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = grid.get(i * 7919 + j);
      if (l) for (const h of l) if (h.nx === nx && h.nz === nz && !(h.tin && h.tin.boxes.indexOf(h.tin.box) < 0)) fn(h);
    }
  }
}
