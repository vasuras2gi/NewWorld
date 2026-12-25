import fs from 'node:fs';
import { RULES } from './rules.js';

const MAP = JSON.parse(fs.readFileSync(new URL('./districts.json', import.meta.url), 'utf8'));
export const DISTRICTS = MAP.districts;
const BY_ID = new Map(DISTRICTS.map((d) => [d.id, d]));

export function districtAt(x, z) {
  const gx = Math.floor((x - MAP.origin) / MAP.size);
  const gz = Math.floor((z - MAP.origin) / MAP.size);
  if (gx < 0 || gz < 0 || gx >= MAP.grid || gz >= MAP.grid) return null;
  return DISTRICTS[gz * MAP.grid + gx];
}

export const maxDistrictsPerGang = () => Math.floor(DISTRICTS.length * RULES.TERRITORY_CAP);

// Server-authoritative territory: capture is permanent (no recapture), a gang may hold at most TERRITORY_CAP of the map.
export function distIncome(did, biz, looted = false) {
  const bonus = biz && !looted && RULES.BUSINESSES[biz] ? RULES.BUSINESSES[biz].bonus : 0;
  return Math.round(BY_ID.get(did).value * RULES.INCOME_PER_VALUE * (1 + bonus));
}

export class Territory {
  constructor(store, worlds, io) {
    this.store = store;
    this.worlds = worlds;
    this.io = io;
    this.state = new Map(); // worldId -> { owners: Map(did -> {gangId, tag, name}), prog: Map(did -> {claimant, tag, progress, contested, blocked}) }
    this.loading = new Map();
    this.timer = null;
    this.lastIncome = Date.now();
  }

  start() {
    this.timer = setInterval(() => this.tick(1), 1000);
    this.timer.unref();
  }
  stop() { if (this.timer) clearInterval(this.timer); }

  async ensureLoaded(worldId) {
    if (this.state.has(worldId)) return this.state.get(worldId);
    if (!this.loading.has(worldId)) {
      this.loading.set(worldId, (async () => {
        const rows = await this.store.listTerritory(worldId);
        const owners = new Map();
        for (const r of rows) {
          const g = await this.store.getGang(r.gangId);
          if (g && BY_ID.has(r.districtId)) {
            const biz = RULES.BUSINESSES[r.business] ? r.business : null;
            owners.set(r.districtId, { gangId: g.id, tag: g.tag, name: g.name, biz, raid: null, raidCd: 0 });
            // catch-up: income the gang earned while this world was not loaded (server asleep / restarted), capped
            const since = r.paidAt || r.capturedAt || Date.now();
            const n = Math.min(RULES.OFFLINE_INCOME_MAX_INTERVALS, Math.floor((Date.now() - since) / RULES.INCOME_INTERVAL_MS));
            if (n > 0) await this.store.incTreasury(g.id, n * distIncome(r.districtId, biz));
          }
          else await this.store.setTerritory(worldId, r.districtId, null); // orphan (gang no longer exists)
        }
        const st = { owners, prog: new Map() };
        await this.store.markPaid(worldId, [...owners.keys()], Date.now());
        this.state.set(worldId, st);
        return st;
      })());
    }
    return this.loading.get(worldId);
  }

  snapshot(worldId) {
    const st = this.state.get(worldId);
    const o = {};
    if (st) for (const [did, v] of st.owners) o[did] = [v.gangId, v.tag, v.name, v.biz || ''];
    return o;
  }

  ownedBy(worldId, gangId) {
    const st = this.state.get(worldId);
    let n = 0;
    if (st) for (const v of st.owners.values()) if (v.gangId === gangId) n++;
    return n;
  }

  incomePerInterval(worldId, gangId) {
    const st = this.state.get(worldId);
    let sum = 0;
    if (st) for (const [did, v] of st.owners) if (v.gangId === gangId) sum += distIncome(did, v.biz, Date.now() < (v.lootedUntil || 0));
    return sum;
  }

  // a gang disbanded: its districts become neutral again (otherwise they would be locked forever)
  async releaseGang(gangId, worldId) {
    await this.store.clearGangTerritory(gangId);
    const st = this.state.get(worldId);
    if (!st) return;
    for (const [did, v] of [...st.owners]) {
      if (v.gangId === gangId) {
        st.owners.delete(did);
        this.io.to(`world:${worldId}`).emit('territory:update', { id: did, owner: null });
      }
    }
  }

  tick(dt) {
    for (const world of this.worlds.worlds.values()) {
      const st = this.state.get(world.id);
      if (!st || world.size === 0) continue;

      // who stands where (only gang members can capture)
      const presence = new Map(); // did -> Map(gangId -> { n, tag, name, sessions[] })
      const inDistrict = new Map(); // session -> district
      for (const s of world.sessions) {
        if (!s.hasPos) continue;
        if ((s.map || 'classic') !== 'classic') continue; // territory districts are laid out on the classic map
        const d = districtAt(s.x, s.z);
        if (!d) continue;
        inDistrict.set(s, d);
        if (!s.gang || s.dead || st.owners.has(d.id)) continue;
        let m = presence.get(d.id);
        if (!m) presence.set(d.id, (m = new Map()));
        let e = m.get(s.gang.id);
        if (!e) m.set(s.gang.id, (e = { n: 0, tag: s.gang.tag, name: s.gang.name }));
        e.n++;
      }

      for (const [did, m] of presence) {
        let p = st.prog.get(did);
        if (!p) st.prog.set(did, (p = { claimant: null, tag: '', progress: 0, contested: false, blocked: false }));
        if (m.size > 1) { p.contested = true; continue; } // rival gangs present: capture freezes
        p.contested = false;
        const [gid, e] = [...m.entries()][0];
        if (p.claimant !== gid) { p.claimant = gid; p.tag = e.tag; p.progress = 0; p.blocked = false; }
        const speed = Math.sqrt(Math.min(e.n, 5));
        p.progress = Math.min(100, p.progress + (100 / RULES.CAPTURE_SECONDS) * speed * dt);
        if (p.progress >= 100) this._capture(world, st, did, gid, e);
      }
      // progress drains where nobody of the claimant is left
      for (const [did, p] of [...st.prog]) {
        if (presence.has(did)) continue;
        p.contested = false;
        p.progress -= RULES.CAPTURE_DECAY_PER_SEC * dt;
        if (p.progress <= 0) st.prog.delete(did);
      }

      // raids: rivals camp a district that has a business, with no defender inside
      const now = Date.now();
      const occ = new Map(); // did -> Map(gangId -> { n, tag, name, ss })
      for (const [s, d] of inDistrict) {
        const own = st.owners.get(d.id);
        if (!own || !own.biz || !s.gang || s.dead) continue;
        let m = occ.get(d.id);
        if (!m) occ.set(d.id, (m = new Map()));
        let e = m.get(s.gang.id);
        if (!e) m.set(s.gang.id, (e = { n: 0, tag: s.gang.tag, name: s.gang.name, ss: [] }));
        e.n++; e.ss.push(s);
      }
      for (const [did, own] of st.owners) {
        if (!own.biz) continue;
        const m = occ.get(did);
        const raiders = m ? [...m.entries()].filter(([gid]) => gid !== own.gangId) : [];
        const defended = !!(m && m.has(own.gangId));
        if (!raiders.length || defended || raiders.length > 1 || now < own.raidCd) {
          if (own.raid) { own.raid.p -= 2 * dt; if (own.raid.p <= 0) own.raid = null; }
          continue;
        }
        const [rid, re] = raiders[0];
        if (!own.raid || own.raid.gangId !== rid) own.raid = { gangId: rid, tag: re.tag, name: re.name, p: 0 };
        own.raid.p += dt;
        for (const s of re.ss) s.socket.volatile.emit('raid', { d: did, p: Math.min(100, Math.round((own.raid.p / RULES.RAID_SECONDS) * 100)), n: own.name });
        if (own.raid.p >= RULES.RAID_SECONDS) {
          const raid = own.raid;
          own.raid = null; own.raidCd = now + RULES.RAID_COOLDOWN_MS;
          this._raid(world, did, own, raid).catch((err) => console.error('[raid]', err));
        }
      }

      // per-player feedback for the district they are standing in
      for (const [s, d] of inDistrict) {
        const own = st.owners.get(d.id);
        if (own) continue;
        const p = st.prog.get(d.id);
        if (p && (p.progress > 0 || p.contested)) {
          s.socket.volatile.emit('capture', { d: d.id, p: Math.round(p.progress * 10) / 10, c: p.tag, x: p.contested, b: p.blocked });
        }
      }
    }

    if (Date.now() - this.lastIncome >= RULES.INCOME_INTERVAL_MS) {
      this.lastIncome = Date.now();
      this.payIncome().catch((e) => console.error('[income]', e));
    }
  }

  _capture(world, st, did, gangId, e) {
    const p = st.prog.get(did);
    if (this.ownedBy(world.id, gangId) >= maxDistrictsPerGang()) {
      if (!p.blocked) { p.blocked = true; p.progress = 99.9; } // stays at the edge: the gang is at the cap
      return;
    }
    st.owners.set(did, { gangId, tag: e.tag, name: e.name, biz: null, raid: null, raidCd: 0 });
    st.prog.delete(did);
    const d = BY_ID.get(did);
    this.store.setTerritory(world.id, did, gangId).catch((err) => console.error('[territory]', err));
    this.io.to(`world:${world.id}`).emit('territory:update', { id: did, owner: [gangId, e.tag, e.name, ''] });
    this.io.to(`world:${world.id}`).emit('chat', { from: 'SYSTEM', tag: null, scope: 'world', t: Date.now(), text: `[${e.tag}] ${e.name} captured ${d.name}` });
  }

  async _raid(world, did, own, raid) {
    const g = await this.store.getGang(own.gangId);
    if (!g) return;
    const amt = Math.min(RULES.RAID_STEAL_CAP, Math.floor(g.treasury * RULES.RAID_STEAL));
    if (amt > 0 && (await this.store.spendTreasury(own.gangId, amt))) await this.store.incTreasury(raid.gangId, amt);
    own.lootedUntil = Date.now() + RULES.RAID_LOOT_MS;
    const d = BY_ID.get(did);
    this.io.to(`world:${world.id}`).emit('chat', { from: 'SYSTEM', tag: null, scope: 'world', t: Date.now(), text: `[${raid.tag}] ${raid.name} raided the ${RULES.BUSINESSES[own.biz].name} in ${d.name} and took $${amt} from [${own.tag}] ${own.name} (business shut for 10 min)` });
    this.io.to(`gang:${own.gangId}`).emit('gang:income', { amount: -amt });
    this.io.to(`gang:${raid.gangId}`).emit('gang:income', { amount: amt });
  }

  async buyBusiness(worldId, gangId, did, type) {
    const st = this.state.get(worldId);
    const spec = RULES.BUSINESSES[type];
    if (!st || !spec) return { ok: false, error: 'bad_business' };
    const own = st.owners.get(did);
    if (!own || own.gangId !== gangId) return { ok: false, error: 'not_your_district' };
    if (own.biz) return { ok: false, error: 'already_has_business' };
    own.biz = type; // reserve first: two concurrent buys cannot both pass
    if (!(await this.store.spendTreasury(gangId, spec.cost))) { own.biz = null; return { ok: false, error: 'not_enough_money' }; }
    await this.store.setBusiness(worldId, did, type);
    this.io.to(`world:${worldId}`).emit('territory:update', { id: did, owner: [own.gangId, own.tag, own.name, type] });
    return { ok: true, cost: spec.cost };
  }

  async payIncome() {
    for (const world of this.worlds.worlds.values()) {
      const st = this.state.get(world.id);
      if (!st || st.owners.size === 0) continue;
      const total = new Map();
      for (const [did, v] of st.owners) total.set(v.gangId, (total.get(v.gangId) || 0) + distIncome(did, v.biz, Date.now() < (v.lootedUntil || 0)));
      await this.store.markPaid(world.id, [...st.owners.keys()], Date.now());
      for (const [gid, amt] of total) {
        await this.store.incTreasury(gid, amt);
        this.io.to(`gang:${gid}`).emit('gang:income', { amount: amt });
      }
    }
  }
}
