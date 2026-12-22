import fs from 'node:fs';
import { RULES } from './rules.js';

const WEAPONS = JSON.parse(fs.readFileSync(new URL('./weapons.json', import.meta.url), 'utf8'));
// area / damage-over-time weapons need their own server logic; until then only direct hits are accepted
const DIRECT = new Set(['hitscan', 'sniper', 'melee']);

// Server-authoritative combat. The server has no map geometry, so it cannot check line of sight: a client reports
// "my shot hit player X in zone Z", and the server decides everything else (damage from its own weapon table,
// fire rate, range from the positions IT knows, team rules, protection, hp, death, rewards).
export class Combat {
  constructor(store, worlds, io) {
    this.store = store;
    this.worlds = worlds;
    this.io = io;
    this.timer = null;
  }
  start() { this.timer = setInterval(() => this.tick(), 1000); this.timer.unref(); }
  stop() { if (this.timer) clearInterval(this.timer); }

  init(s) {
    const a = s.account;
    s.hp = RULES.MAX_HP; s.dead = false; s.deadAt = 0; s.protUntil = 0; s.lastHurt = 0;
    s.kills = a.kills || 0; s.deaths = a.deaths || 0;
    s.tokens = RULES.HIT_BUCKET; s.tokAt = Date.now();
  }
  stats(s) { return { hp: Math.round(s.hp), kills: s.kills, deaths: s.deaths, cash: s.account.cash }; }

  hit(s, m) {
    const now = Date.now();
    if (!s.world || s.dead) return { ok: false, error: 'dead' };
    if (!m || typeof m !== 'object') return { ok: false, error: 'bad_request' };
    const def = WEAPONS[m.w];
    if (!def || !DIRECT.has(def.type)) return { ok: false, error: 'bad_weapon' };
    const sid = m.t | 0;
    const target = s.world.bySid.get(sid);
    if (!target || target === s) return { ok: false, error: 'no_target' };
    if (target.dead) return { ok: false, error: 'target_dead' };
    if (s.gang && target.gang && s.gang.id === target.gang.id) return { ok: false, error: 'friendly' };

    // fire-rate budget: a small burst, refilled at 80% of the weapon's rate of fire (cheaters cannot out-shoot the weapon)
    const refill = (now - s.tokAt) / (def.fireRate * 0.8);
    s.tokens = Math.min(RULES.HIT_BUCKET, s.tokens + refill);
    s.tokAt = now;
    if (s.tokens < 1) return { ok: false, error: 'rate' };
    s.tokens -= 1;

    // range from the positions the server knows
    const dx = target.x - s.x, dy = target.y - s.y, dz = target.z - s.z;
    if (Math.hypot(dx, dy, dz) > def.range + RULES.RANGE_SLACK) return { ok: false, error: 'range' };

    s.protUntil = 0; // shooting ends your own spawn protection
    if (now < target.protUntil) return { ok: false, error: 'protected' };

    const n = Math.max(1, Math.min(def.pellets, m.n | 0 || 1));
    const mult = m.z === 'head' ? RULES.HEAD_MULT : m.z === 'torso' ? 1 : RULES.LEG_MULT;
    const dmg = Math.round(def.damage * n * mult);
    target.hp = Math.max(0, target.hp - dmg);
    target.lastHurt = now;
    const killed = target.hp <= 0;
    target.socket.emit('hurt', { hp: target.hp, d: dmg, from: s.account.username, w: m.w });
    s.socket.emit('hitmark', { t: sid, d: dmg, k: killed, h: m.z === 'head' });
    if (killed) this._die(target, s, m.w);
    return { ok: true, dmg, killed };
  }

  _die(v, killer, weapon) {
    v.dead = true; v.hp = 0; v.deadAt = Date.now(); v.deaths++; v.seq++;
    v.account.deaths = v.deaths;
    this.store.updateAccount(v.account.id, { deaths: v.deaths }).catch(() => {});
    if (killer && killer !== v) {
      killer.kills++;
      killer.account.kills = killer.kills;
      killer.account.cash += RULES.KILL_REWARD;
      this.store.updateAccount(killer.account.id, { kills: killer.kills, cash: killer.account.cash }).catch(() => {});
      killer.socket.emit('stats', this.stats(killer));
    }
    v.socket.emit('stats', this.stats(v));
    this.io.to(`world:${v.world.id}`).emit('kill', {
      k: killer && killer !== v ? killer.account.username : null, kt: killer && killer.gang ? killer.gang.tag : '',
      v: v.account.username, vt: v.gang ? v.gang.tag : '', w: weapon || null, t: Date.now(),
    });
  }

  // the client died by something the server does not simulate (NPC, police, fall, car...)
  localDeath(s) {
    if (!s.world || s.dead) return;
    this._die(s, null, null);
  }

  // the client has finished its own respawn screen
  revive(s, force = false) {
    if (!s.dead) return false;
    if (!force && Date.now() - s.deadAt < RULES.MIN_DEAD_MS) return false;
    s.dead = false; s.hp = RULES.MAX_HP; s.protUntil = Date.now() + RULES.SPAWN_PROTECT_MS;
    s.hasPos = false; // the respawn point is far away: accept the next position without the speed check
    s.seq++;
    s.tokens = RULES.HIT_BUCKET;
    s.socket.emit('hp', { hp: s.hp, revived: true });
    return true;
  }

  tick() {
    const now = Date.now();
    for (const w of this.worlds.worlds.values()) {
      for (const s of w.sessions) {
        if (s.dead) { if (now - s.deadAt > RULES.MAX_DEAD_MS) this.revive(s, true); continue; }
        if (s.hp < RULES.MAX_HP && now - s.lastHurt > RULES.REGEN_DELAY_MS) {
          s.hp = Math.min(RULES.MAX_HP, s.hp + RULES.REGEN_PER_SEC);
          s.socket.volatile.emit('hp', { hp: s.hp });
        }
      }
    }
  }
}
