// Road-graph navigation: A* over the road stations recorded by RoadNetwork.
export class Navigation {
  constructor(roadNetwork) {
    this.st = roadNetwork._allStations || [];
    this.cell = 24;
    this.grid = new Map();
    this.adj = null;
    this.waypoint = null; // {x,z}
    this.route = null; // [{x,z}]
    this.timer = 0;
  }

  _key(cx, cz) {
    return cx * 4096 + cz;
  }

  _build() {
    const st = this.st;
    const c = this.cell;
    this.grid.clear();
    const byRoad = new Map();
    for (let k = 0; k < st.length; k++) {
      const s = st[k];
      const key = this._key(Math.floor(s.x / c), Math.floor(s.z / c));
      let a = this.grid.get(key);
      if (!a) this.grid.set(key, (a = []));
      a.push(k);
      byRoad.set(s.rid * 100000 + s.i, k);
    }
    this.adj = st.map(() => []);
    const link = (a, b) => {
      const d = Math.hypot(st[a].x - st[b].x, st[a].z - st[b].z);
      this.adj[a].push([b, d]);
      this.adj[b].push([a, d]);
    };
    for (let k = 0; k < st.length; k++) {
      const s = st[k];
      const nx = byRoad.get(s.rid * 100000 + s.i + 2);
      if (nx !== undefined) link(k, nx);
      // junction links: other roads at the same elevation level within ~road width
      const cx = Math.floor(s.x / c), cz = Math.floor(s.z / c);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const a = this.grid.get(this._key(cx + dx, cz + dz));
          if (!a) continue;
          for (const j of a) {
            if (j <= k) continue;
            const o = st[j];
            if (o.rid === s.rid) continue;
            if (Math.abs((o.e || 0) - (s.e || 0)) > 1.5) continue;
            const d = Math.hypot(o.x - s.x, o.z - s.z);
            if (d < Math.max(s.hw, o.hw) + 8) link(k, j);
          }
        }
      }
    }
  }

  /** y (when known) keeps a flyover and the street under it apart. */
  nearest(x, z, maxR = 140, y = NaN) {
    const c = this.cell;
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    let best = -1, bd = maxR * maxR;
    const R = Math.ceil(maxR / c);
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        const a = this.grid.get(this._key(cx + dx, cz + dz));
        if (!a) continue;
        for (const j of a) {
          const s = this.st[j];
          const d = (s.x - x) ** 2 + (s.z - z) ** 2 + (Math.abs(s.y - y) > 2.5 ? 1600 : 0);
          if (d < bd) { bd = d; best = j; }
        }
      }
    }
    return best;
  }

  findRoute(from, to) {
    if (!this.adj) this._build();
    const a = this.nearest(from.x, from.z, 140, from.y), b = this.nearest(to.x, to.z, 140, to.y);
    if (a < 0 || b < 0) return null;
    const st = this.st;
    const g = new Map([[a, 0]]);
    const prev = new Map();
    const open = [[Math.hypot(st[a].x - st[b].x, st[a].z - st[b].z), a]];
    const closed = new Set();
    const push = (it) => {
      open.push(it);
      let i = open.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (open[p][0] <= open[i][0]) break;
        [open[p], open[i]] = [open[i], open[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = open[0], last = open.pop();
      if (open.length) {
        open[0] = last;
        let i = 0;
        for (;;) {
          let l = 2 * i + 1, r = l + 1, m = i;
          if (l < open.length && open[l][0] < open[m][0]) m = l;
          if (r < open.length && open[r][0] < open[m][0]) m = r;
          if (m === i) break;
          [open[m], open[i]] = [open[i], open[m]];
          i = m;
        }
      }
      return top;
    };
    let guard = 0;
    while (open.length && guard++ < 40000) {
      const [, u] = pop();
      if (u === b) break;
      if (closed.has(u)) continue;
      closed.add(u);
      for (const [v, w] of this.adj[u]) {
        const ng = g.get(u) + w;
        if (ng < (g.get(v) ?? Infinity)) {
          g.set(v, ng);
          prev.set(v, u);
          push([ng + Math.hypot(st[v].x - st[b].x, st[v].z - st[b].z), v]);
        }
      }
    }
    if (!prev.has(b) && a !== b) return null;
    const path = [];
    for (let u = b; u !== undefined; u = prev.get(u)) path.push({ x: st[u].x, z: st[u].z });
    path.reverse();
    return [{ x: from.x, z: from.z }, ...path, { x: to.x, z: to.z }];
  }

  setWaypoint(x, z, from) {
    this.waypoint = { x, z };
    this.route = from ? this.findRoute(from, { x, z }) : null;
    this.timer = 0;
  }

  clear() {
    this.waypoint = null;
    this.route = null;
  }

  // returns true when the waypoint was just reached
  update(dt, pos) {
    if (!this.waypoint) return false;
    if (Math.hypot(this.waypoint.x - pos.x, this.waypoint.z - pos.z) < 16) {
      this.clear();
      return true;
    }
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 2.0;
      this.route = this.findRoute(pos, this.waypoint);
    }
    return false;
  }
}
