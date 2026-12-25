import { RULES } from './rules.js';

const CELL = 128; // spatial-hash cell size (m)
const cellKey = (cx, cz) => cx * 73856093 ^ cz * 19349663;

export class World {
  constructor(id) {
    this.id = id;
    this.sessions = new Set();
    this.bySid = new Map();
    this.grid = new Map(); // cellKey -> Set<session>
    this.nextSid = 1;
  }
  get size() { return this.sessions.size; }

  add(s) {
    s.sid = this.nextSid++;
    s.world = this;
    s.known = new Set();
    s.sent = new Map();
    this.sessions.add(s);
    this.bySid.set(s.sid, s);
    this._place(s);
  }
  remove(s) {
    this._unplace(s);
    this.sessions.delete(s);
    this.bySid.delete(s.sid);
    s.world = null;
  }
  _place(s) {
    const k = cellKey(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
    let set = this.grid.get(k);
    if (!set) this.grid.set(k, (set = new Set()));
    set.add(s);
    s.cell = k;
  }
  _unplace(s) {
    const set = this.grid.get(s.cell);
    if (set) { set.delete(s); if (set.size === 0) this.grid.delete(s.cell); }
  }
  moved(s) {
    const k = cellKey(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
    if (k === s.cell) return;
    this._unplace(s);
    this._place(s);
  }
  // sessions within `radius` of s (excluding s)
  nearby(s, radius, out) {
    out.length = 0;
    const r2 = radius * radius;
    const cx = Math.floor(s.x / CELL), cz = Math.floor(s.z / CELL);
    const span = Math.ceil(radius / CELL);
    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const set = this.grid.get(cellKey(cx + dx, cz + dz));
        if (!set) continue;
        for (const o of set) {
          if (o === s) continue;
          if ((o.map || 'classic') !== (s.map || 'classic')) continue; // players on another map are not "near"
          const ddx = o.x - s.x, ddz = o.z - s.z;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 <= r2) { o._d2 = d2; out.push(o); }
        }
      }
    }
    return out;
  }
}

export class WorldManager {
  constructor(store) {
    this.store = store;
    this.worlds = new Map();
    this._lock = Promise.resolve();
  }

  // serialises operations that must not race (two gangs being created into the last free slot, ...)
  exclusive(fn) {
    const run = this._lock.then(fn, fn);
    this._lock = run.catch(() => {});
    return run;
  }

  ensure(id) {
    let w = this.worlds.get(id);
    if (!w) this.worlds.set(id, (w = new World(id)));
    return w;
  }
  static num(id) { return Number(String(id).slice(1)) || 0; }

  hasRoom(worldId, isGangMember) {
    const w = this.worlds.get(worldId);
    const n = w ? w.size : 0;
    return n < (isGangMember ? RULES.MAX_PLAYERS_PER_WORLD : RULES.FREE_AGENT_CAP);
  }

  // first world (w1, w2, ...) where a free agent still fits
  pickFreeAgentWorld() {
    for (let i = 1; ; i++) {
      const id = `w${i}`;
      if (this.hasRoom(id, false)) return id;
    }
  }

  // world a new gang should be founded in: the creator's current one if it has a gang slot, else the first with one
  async pickGangWorld(currentId) {
    const counts = await this.store.gangWorldCounts();
    const free = (id) => (counts.get(id) || 0) < RULES.MAX_GANGS_PER_WORLD;
    if (currentId && free(currentId) && this.hasRoom(currentId, true)) return currentId;
    for (let i = 1; ; i++) {
      const id = `w${i}`;
      if (free(id) && this.hasRoom(id, true)) return id;
    }
  }

  stats() {
    return [...this.worlds.values()].filter((w) => w.size).map((w) => ({ id: w.id, players: w.size, cap: RULES.MAX_PLAYERS_PER_WORLD }));
  }
}
