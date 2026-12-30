// =====================================================================================
//  MissionActors — the people and cars of a mission.
//  Each person is a real NPC (NPCManager.spawnCast) with all the abilities the others have: he bleeds,
//  falls, gets up, dies. While he is in state "cast" this file moves him: orders (stand, patrol, follow,
//  drive...), senses, and fights against other mission people. Against the player he is handed to the
//  ordinary NPC fighting AI (enrage) and taken back when there is something else for him to do.
// =====================================================================================
import * as THREE from "three";
import { animLibrary } from "../animation/AnimationClips";
import { FIGHT_STYLES, NPC_STYLES } from "../animation/FightStyles";
import { VehicleFactory } from "../entities/VehicleFactory";
import { applyBikePose, applyPassengerPose, applySeatPose, passengerSeat, REAL_RIDE, seatSpec } from "../entities/SeatPose";
import { ARM, reachTo } from "../animation/Reach";
import { hostile, newOrder } from "./schema";

const GUNS = {
  pistol: { dmg: 13, rate: 0.8, range: 36, ideal: 13 }, revolver: { dmg: 24, rate: 1.25, range: 42, ideal: 15 }, smg: { dmg: 8, rate: 0.17, range: 30, ideal: 11 },
  shotgun: { dmg: 34, rate: 1.4, range: 18, ideal: 7 }, rifle: { dmg: 15, rate: 0.32, range: 60, ideal: 19 }, ak47: { dmg: 18, rate: 0.36, range: 60, ideal: 18 },
};
const OUT = new Set(["dying", "respawning"]), BUSY = new Set(["stagger", "knockdown", "getup", "evade_roll", "blocking", "downed", "finisher_locked", ...OUT]);
const CAR_ORDER = new Set(["drive", "ride", "chase"]);
const pick = (a) => a[Math.floor(Math.random() * a.length)], flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class MissionActors {
  constructor(sys) { this.sys = sys; this.e = sys.e; this.list = []; this.cars = []; this.t = 0; this.pool = []; }
  get(id) { return this.list.find((a) => a.id === id); }
  car(id) { return this.cars.find((c) => c.id === id); }
  playerPos() { const e = this.e; return e.mode === "car" ? e.car.mesh.position : e.player.mesh.position; }

  // ==================================================================== people
  add(d, at = d) {
    const side = d.side, n = this.e.npcs.spawnCast({
      x: at.x, y: at.y, z: at.z, heading: at.h || 0, lawful: true, hp: d.hp, job: side === "guard" ? "guard" : "citizen", fighter: true,
      look: { gender: d.gender, shirt: d.shirt, pants: d.pants, skin: d.skin, hair: d.hair, hasGlasses: d.glasses },
    });
    n.maxHp = n.hp = d.hp; n.age = "adult"; n.mission = true; n.gang = null; n.skill = 0.3 + 0.7 * d.aim; n.anim.loco.style = null;
    n.fightStyle = FIGHT_STYLES[d.style] ? d.style : pick(NPC_STYLES);
    if (n.gunMesh) { n.gunMesh.removeFromParent(); n.gunMesh = null; }
    n.isArmed = false;
    if (GUNS[d.weapon]) { this.e.npcs.ensureGun(n, d.weapon); n.isArmed = true; n.magSize = n.ammo = d.weapon === "shotgun" ? 6 : d.weapon === "revolver" ? 6 : 24; }
    const a = { id: d.id, d, side, n, pos: n.mesh.position, h: at.h || 0, home: { x: at.x, y: at.y, z: at.z }, order: structuredClone(d.order), hot: false, tgt: null, think: Math.random() * 0.3, cd: 0.6, flash: 0, path: null, lastHp: n.hp, stuckT: 0, side0: 0, scale: n.mesh.scale.x, armsUp: 0 };
    if (a.order.t === "attack") a.hot = true;
    n.friend = side === "ally";
    this.list.push(a);
    const c = CAR_ORDER.has(a.order.t) && this.car(a.order.car);
    if (c && !c.mine && !c.dead && flat(a.pos, c.v.mesh.position) < 9) this.enter(a, c); // beside it already: he begins inside
    return a;
  }
  out(a) { return a.dead || a.n.hp <= 0 || a.n.gone || OUT.has(a.n.state) || a.n.state === "downed"; }
  give(a, order) {
    a.order = structuredClone(order); a.path = null; a.arrived = false; a.pi = 0; a.tgt = null;
    if (a.seat && (!CAR_ORDER.has(order.t) || (a.seat.c && a.seat.c.id !== order.car))) this.unseat(a);
    a.hot = order.t === "attack";
    if (!BUSY.has(a.n.state)) { a.n.state = "cast"; a.n.anim.cancelAction?.(); }
  }
  setSide(a, side) { a.side = side; a.n.friend = side === "ally"; a.hot = false; a.tgt = null; }
  remove(a) { this.unseat(a); this.e.npcs.removeCast(a.n); this.list.splice(this.list.indexOf(a), 1); }

  /** Everything the mission put into the world goes. The living may walk away into the crowd instead. */
  clear(stay = false) {
    for (const a of this.list) {
      if (a.seat) this.unseat(a);
      if (stay && !a.n.gone && (a.n.hp <= 0 || !BUSY.has(a.n.state))) { if (a.n.hp > 0) { if (a.n.gunMesh) a.n.gunMesh.visible = false; a.n.isArmed = false; a.n.state = "walk"; } a.n.lawful = a.n.friend = false; } else this.e.npcs.removeCast(a.n);
    }
    this.list.length = 0;
    for (const c of this.cars) this.hideCar(c);
    this.cars.length = 0;
  }

  seesPlayer(a) {
    const e = this.e, P = this.playerPos(), dx = P.x - a.pos.x, dz = P.z - a.pos.z, d = Math.hypot(dx, dz);
    if (d > a.d.see || e.isWasted || Math.abs(P.y - a.pos.y) > 9) return false;
    const h = a.n.mesh.rotation.y, front = (dx * -Math.sin(h) + dz * -Math.cos(h)) / (d || 1), low = e.mode === "foot" && e.player.isCrouching;
    if (front < -0.1 && (low || d > (e.mode === "foot" && Math.hypot(e.player.vx || 0, e.player.vz || 0) < 5 ? 1.1 : 3.2))) return false; // behind his back: he hears running, not a man who walks or crouches
    if (low && d > a.d.see * 0.45) return false;
    return this.clear2(a.pos, P);
  }
  clear2(p, q) {
    const cm = this.e.chunkManager, dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
    for (let s = 0.8; s < d - 0.8; s += 0.8) if (cm.resolveCollision(p.x + (dx / d) * s, p.z + (dz / d) * s, 0.05, p.y + (q.y - p.y) * (s / d) + 1.35).hit) return false;
    return true;
  }
  wake(a, why = "") {
    if (a.hot || a.side === "civil") return;
    a.hot = true; a.tgt = null; a.think = 0; a.probe = null; a.sus = 1;
    if (why === "seen") a.saw = true;
    for (const b of this.list) if (b !== a && !b.hot && b.side === a.side && a.side !== "ally" && flat(a.pos, b.pos) < 24 && !this.out(b)) { b.hot = true; b.think = 0.3; }
  }
  /** Something was heard at p. sure: they come fighting when it was near; else, and further off, they go and look. */
  noise(p, r, sure = false) {
    for (const a of this.list) {
      if (a.hot || a.side === "ally" || a.side === "civil" || this.out(a) || a.order.t === "hands" || CAR_ORDER.has(a.order.t)) continue;
      const d = flat(a.pos, p);
      if (d < (sure ? r * 0.55 : 0)) this.wake(a, "noise"); else if (d < r) { a.probe = { x: p.x + (Math.random() - 0.5) * 3, z: p.z + (Math.random() - 0.5) * 3, t: 14 }; a.sus = Math.max(a.sus || 0, 0.5); }
    }
  }
  /** Back to their posts, as if nothing had been. */
  calm() { for (const a of this.list) if (a.side !== "ally" && a.order.t !== "attack" && !this.out(a)) { a.hot = a.saw = false; a.sus = 0; a.tgt = a.probe = null; } }
  /** How near they are to noticing the player, 0..1 in tenths; 0 while they fight anyway. */
  alert() { let k = 0; for (const a of this.list) if ((a.side === "enemy" || a.side === "guard") && !this.out(a)) { if (a.hot) return 0; k = Math.max(k, a.sus || 0); } return Math.round(k * 10) / 10; }
  /** Where a dead man lies: false when nothing is left of him. */
  lies(a) { const n = a.n; return n.gone || !n.mesh.visible || (!n.corpse && this.sys.load !== a) ? false : n.mesh.position; }
  bodyNear(p) {
    let best = null, bd = 1.7;
    for (const a of this.list) if (a.dead && !a.hid && a.side !== "ally" && a.n.corpse && !Object.keys(a.n.corpse.severed || {}).length) { const d = flat(a.n.mesh.position, p); if (d < bd && Math.abs(p.y - a.n.mesh.position.y) < 1.2) { bd = d; best = a; } }
    return best;
  }
  /** An enemy who has not noticed the player and has him behind his back, within arm's reach. */
  backTurned(p) {
    let best = null, bd = 1.75;
    for (const a of this.list) {
      if (a.hot || a.seat || (a.side !== "enemy" && a.side !== "guard") || this.out(a) || a.n.state !== "cast") continue;
      const dx = p.x - a.pos.x, dz = p.z - a.pos.z, d = Math.hypot(dx, dz), h = a.n.mesh.rotation.y;
      if (d < bd && Math.abs(p.y - a.pos.y) < 1.2 && (dx * -Math.sin(h) + dz * -Math.cos(h)) / (d || 1) < 0.25) { bd = d; best = a; }
    }
    return best;
  }
  /** Bodies stay as long as the mission runs: somebody may find them, or they have to be hidden. */
  keepBody(a) { const n = a.n; if (n.corpse && a.side !== "ally") { n.corpse.life = Math.max(n.corpse.life, 6); n.respawnTimer = Math.max(n.respawnTimer, 6); } }
  /** Whom he fights: the one he was told to, else the nearest who is against him. */
  target(a) {
    const o = a.order, P = this.playerPos(), alive = !this.e.isWasted;
    if (o.t === "attack") {
      if (o.who === "player") { if (alive && (a.side === "ally" || a.side === "civil" || !this.near(a, 9))) return "player"; } else { const b = this.get(o.who); if (b && !this.out(b)) return b; }
    }
    const foe = this.near(a, a.side === "ally" ? 34 : 60), dp = hostile(a.side, "player") && alive ? flat(a.pos, P) : 1e9;
    return foe && flat(a.pos, foe.pos) < dp * 0.8 ? foe : dp < 1e9 ? "player" : null;
  }
  near(a, max) {
    let best = null, bd = max;
    for (const b of this.list) if (hostile(a.side, b.side) && !this.out(b) && (a.side !== "ally" || b.hot) && b.order.t !== "hands") { const d = flat(a.pos, b.pos); if (d < bd) { bd = d; best = b; } }
    return best;
  }

  update(dt) {
    this.t += dt;
    for (const c of this.cars) this.updateCar(c, dt);
    for (const a of this.list) this.updateOne(a, dt);
  }

  updateOne(a, dt) {
    const n = a.n, e = this.e;
    if (a.dead) { this.keepBody(a); return; }
    if (n.gone || n.hp <= 0 || OUT.has(n.state)) { a.dead = true; if (a.seat) this.unseat(a); if (n.rig.human) n.rig.human.base = ""; this.sys.onDead(a); return; }
    if (n.hp < a.lastHp) {
      a.lastHp = n.hp;
      if (a.side === "civil") { if (a.order.t !== "follow" && !a.d.must) this.give(a, newOrder("flee")); } else this.wake(a);
    } else a.lastHp = n.hp;
    if (a.seat) {
      if (n.state === "cast" && !a.seat.dead) { this.sit(a, dt); if (a.seat) return; } else this.unseat(a);
    }
    if (BUSY.has(n.state)) { a.h = n.mesh.rotation.y; return; }

    a.think -= dt;
    if (a.think <= 0) {
      a.think = 0.35 + Math.random() * 0.15;
      if (!a.hot && a.order.t !== "hands" && a.order.t !== "cower" && a.side !== "civil") {
        const ts = this.t - (a.eyeT ?? this.t); a.eyeT = this.t;
        if (a.side !== "ally") { // he has to look for a moment before he is sure: longer when the player is far off
          const P0 = this.playerPos(), sees = !this.sys.cut && this.e.finisherSeq?.duo?.b.n !== n && this.seesPlayer(a);
          if (sees) { const d = flat(a.pos, P0); a.sus = Math.min(1, (a.sus || 0) + ts / (d < 3.5 ? 0.12 : 0.3 + 1.1 * (d / Math.max(1, a.d.see)))); a.last = { x: P0.x, z: P0.z }; if (a.sus > 0.55) a.probe = { ...a.last, t: 12 }; } else a.sus = Math.max(0, (a.sus || 0) - ts * 0.13);
          a.sees = sees;
          if (a.sus > 0 || sees) a.think = 0.1;
          for (const b of this.list) {
            if (!b.dead || b.known || b.hid || b.side === "civil" || b.side === "ally") continue;
            const q = this.lies(b); if (!q) continue;
            const dx = q.x - a.pos.x, dz = q.z - a.pos.z, d = Math.hypot(dx, dz), h = n.mesh.rotation.y;
            if (d < Math.min(16, a.d.see) && Math.abs(q.y - a.pos.y) < 4 && (d < 2 || (dx * -Math.sin(h) + dz * -Math.cos(h)) / d > 0.2) && this.clear2(a.pos, q)) { b.known = true; this.sys.onBody(b); a.sus = Math.max(a.sus, 0.8); if (this.sys.run?.m.alarm) this.sys.raise(); else this.wake(a, "body"); return; }
          }
        }
        if (a.side === "ally" ? this.near(a, 34) : a.sus >= 1 || this.list.some((b) => b.side === "ally" && !this.out(b) && flat(a.pos, b.pos) < a.d.see * 0.7 && this.clear2(a.pos, b.pos))) { const first = a.side !== "ally"; this.wake(a, "seen"); if (first) this.sys.onSeen(a); }
      }
      a.tgt = a.hot && !this.sys.cut ? this.target(a) : null;
      if (a.hot && !a.tgt && a.side === "ally" && a.order.t !== "attack") a.hot = false;
    }
    const passive = a.order.t === "hands" || a.order.t === "cower" || CAR_ORDER.has(a.order.t);
    let tgt = passive ? null : a.tgt;
    if (tgt && tgt !== "player" && this.out(tgt)) tgt = a.tgt = null;
    const P = this.playerPos();
    if (a.side === "ally" && a.order.t === "follow" && a.order.who === "player" && tgt && flat(a.pos, P) > 38) tgt = null; // stays with his boss
    if (tgt === "player") {
      const d = flat(a.pos, P);
      if (d < 40 && !this.sys.cut && !(this.sys.rooms.length && this.sys.via(a.pos, P))) { // a wall of a room between them: first through its door
        if (n.state !== "aggro") { e.npcs.enrage(n, { armed: n.isArmed }); if (n.state === "aggro" && n.gunMesh) n.gunMesh.visible = n.isArmed && !n.rArmDisabled; }
        a.h = n.mesh.rotation.y;
        return;
      }
    }
    if (n.state !== "cast") { n.state = "cast"; a.h = n.mesh.rotation.y; } // his own mind had other plans
    let mode = "stand", face = null;
    a.aim = 0;
    if (a.flash > 0 && (a.flash -= dt) <= 0 && n.muzzleFlash) n.muzzleFlash.visible = false;
    if (tgt === "player") mode = this.goTo(a, P, true, dt) ? "stand" : "run";
    else if (tgt) { [mode, face] = this.fight(a, tgt, dt); if (a.dead) return; } else [mode, face] = this.obey(a, dt);
    if (n.state !== "cast" || a.seat) return;
    if (face) a.h = Math.atan2(-(face.x - a.pos.x), -(face.z - a.pos.z));
    this.pose(a, mode, dt);
  }

  // ---------- orders: returns [how he moves, what he looks at] ----------
  obey(a, dt) {
    const o = a.order, M = this.sys;
    if (a.side !== "ally" && a.side !== "civil" && !a.hot && o.t !== "hands" && o.t !== "cower" && !CAR_ORDER.has(o.t) && !M.cut) {
      if (a.sees && a.sus > 0.25) return ["stand", a.last]; // "who is that?"
      if (a.probe) {
        if ((a.probe.t -= dt) <= 0) { a.probe = null; a.sus = 0; } else if (a.probe.here || this.goTo(a, a.probe, false, dt, 1.2)) {
          if (!a.probe.here) { a.probe.here = true; a.probe.t = Math.min(a.probe.t, 4.5); }
          a.h += Math.sin(a.probe.t * 1.4) * dt * 1.3; return ["stand"];
        } else return ["walk"];
      }
    }
    switch (o.t) {
      case "guard": {
        a.wait = (a.wait ?? Math.random() * 4) - dt;
        if (a.wait <= 0) {
          if (!a.spot) { const k = Math.random() * 6.283, r = (o.r || 0) * Math.sqrt(Math.random()); a.spot = { x: a.home.x + Math.cos(k) * r, z: a.home.z + Math.sin(k) * r }; a.spotT = 9; }
          a.spotT -= dt;
          if ((o.r || 0) < 0.6 || this.goTo(a, a.spot, false, dt) || a.spotT < 0) { a.spot = null; a.wait = 2.5 + Math.random() * 5; } else return ["walk"];
        }
        return ["stand"];
      }
      case "patrol": {
        const pts = (o.pts || []).map((id) => M.place(id)).filter(Boolean);
        if (!pts.length) return ["stand"];
        a.pi = (a.pi || 0) % pts.length;
        if ((a.wait = (a.wait || 0) - dt) > 0) return ["stand"];
        if (this.goTo(a, pts[a.pi], o.pace === "run", dt)) { a.pi++; a.wait = 1.5; }
        return [o.pace === "run" ? "run" : "walk"];
      }
      case "go": {
        const p = M.place(o.to);
        if (!p || a.arrived) return ["stand"];
        if (this.goTo(a, p, o.pace === "run", dt)) { a.arrived = true; a.home = { x: a.pos.x, y: a.pos.y, z: a.pos.z }; }
        return [o.pace === "run" ? "run" : "walk"];
      }
      case "follow": {
        const e = this.e, boss = o.who === "player";
        if (boss && e.mode === "car") {
          const seat = this.freeSeat(a);
          if (seat && Math.abs(e.car.speed) < 6 && flat(a.pos, e.car.mesh.position) < 5.5) { this.seat(a, { player: true, seat }); return ["stand"]; }
        }
        const b = boss ? { pos: this.playerPos() } : this.get(o.who);
        if (!b) return ["stand"];
        const d = flat(a.pos, b.pos), keep = boss && e.mode === "car" ? 3.6 : o.d || 2.4;
        if (boss && d > 75 && e.mode === "foot") this.catchUp(a, b.pos);
        if (d < keep + (a.going ? 0 : 1.4)) { a.going = false; return ["stand", d < 6 ? b.pos : null]; }
        a.going = true;
        const run = d > keep + 3.5;
        this.goTo(a, b.pos, run, dt, keep * 0.8);
        return [run ? "run" : "walk"];
      }
      case "flee": {
        const p = M.place(o.to), P = this.playerPos();
        if (p) { if (a.arrived || this.goTo(a, p, true, dt)) { a.arrived = true; return ["stand"]; } return ["run"]; }
        const d = flat(a.pos, P);
        if (d > 70) return ["stand"];
        this.goTo(a, { x: a.pos.x + ((a.pos.x - P.x) / (d || 1)) * 10, z: a.pos.z + ((a.pos.z - P.z) / (d || 1)) * 10 }, true, dt);
        return ["run"];
      }
      case "drive": case "ride": case "chase": {
        const c = this.car(o.car);
        if (!c || c.dead || c.mine) { if (a.side !== "civil") { a.order = newOrder("attack"); a.hot = true; } return ["stand"]; }
        const m = this.carMesh(c), h = m.rotation.y, door = { x: m.position.x - Math.cos(h) * 1.6, z: m.position.z + Math.sin(h) * 1.6 };
        if (flat(a.pos, door) < 1.6 || flat(a.pos, m.position) < 2.4) { this.enter(a, c); return ["stand"]; }
        this.goTo(a, door, true, dt, 0.8);
        return ["run"];
      }
      case "anim": {
        const c = animLibrary.clips[o.clip];
        if (c && (o.loop || !a.played) && !a.n.anim.isActionPlaying()) { a.played = true; a.n.anim.playAction(o.clip); }
        return ["stand"];
      }
      default: return ["stand"];
    }
  }

  /** One step towards a point. True when he is there. */
  goTo(a, to, run, dt, near = 0.9) {
    const p = a.pos, far = flat(p, to), cm = this.e.chunkManager;
    if (far < near) { a.path = null; return true; }
    let w = to;
    if (far > 42) { // along the streets
      if (!a.path || flat(a.pathTo, to) > 26) { a.pathTo = { x: to.x, z: to.z }; a.path = (this.e.nav.findRoute(p, to) || [to]).slice(1); }
      while (a.path.length > 1 && flat(p, a.path[0]) < 5) a.path.shift();
      w = a.path[0] || to;
    } else a.path = null;
    if (this.sys.rooms.length) { w = this.sys.via(p, w) || w; a.h0x = 1; }
    let dx = w.x - p.x, dz = w.z - p.z;
    const l = Math.hypot(dx, dz) || 1, sp = (run ? 5 : 1.45) * (a.n.legInjured ? 0.5 : 1);
    dx /= l; dz /= l;
    if (a.dodge > 0) { a.dodge -= dt; const s = a.side0; [dx, dz] = [dx * 0.25 - dz * s, dz * 0.25 + dx * s]; }
    let x = p.x + dx * Math.min(l, sp * dt), z = p.z + dz * Math.min(l, sp * dt);
    if (flat(p, this.playerPos()) < 130) { const c = cm.resolveCollision(x, z, 0.4, p.y + 0.1); if (c.hit) { x = c.x; z = c.z; } }
    a.h = Math.atan2(-dx, -dz);
    p.x = x; p.z = z; this.floor(a);
    // walked into something: around it, first on one side, then on the other
    a.stuckT += dt;
    if (a.stuckT > 0.7) {
      const moved = a.mark ? flat(a.mark, p) : 9;
      a.mark = { x: p.x, z: p.z }; a.stuckT = 0;
      if (moved < sp * 0.22 && !(a.dodge > 0)) { a.side0 = a.side0 > 0 ? -1 : 1; a.dodge = 0.7 + Math.min(2.4, (a.stuckN = (a.stuckN || 0) + 1) * 0.35); } else if (moved > sp * 0.5) a.stuckN = 0;
      if (a.stuckN > 8 && flat(p, this.playerPos()) > 40) { const f = cm.freeNear(w.x, w.z, 0.5, p.y); if (f) { p.x = f.x; p.z = f.z; p.y = this.sys.ground(f.x, f.z, p.y + 2); } a.stuckN = 0; }
    }
    return false;
  }
  floor(a) {
    const p = a.pos, y = this.sys.ground(p.x, p.z, p.y);
    p.y = y > p.y || p.y - y < 0.5 ? y : Math.max(y, p.y - 0.16); // down a step at once, off a ledge as a fall
  }
  catchUp(a, to) {
    const h = this.e.camYaw, f = this.e.chunkManager.freeNear(to.x + Math.sin(h) * 14, to.z + Math.cos(h) * 14, 0.5, to.y + 0.3);
    if (f) { a.pos.set(f.x, this.sys.ground(f.x, f.z, to.y + 1), f.z); a.path = null; }
  }

  // ---------- against somebody of this mission ----------
  fight(a, b, dt) {
    const n = a.n, g = n.isArmed && !n.rArmDisabled ? GUNS[a.d.weapon] : null, d = flat(a.pos, b.pos);
    a.cd -= dt;
    if (g) {
      const see = d < g.range && ((a.seeT = (a.seeT || 0) - dt) > 0 ? a.see : ((a.seeT = 0.4), (a.see = this.clear2(a.pos, b.pos))));
      if (!see || d > g.ideal + 5) { this.goTo(a, b.pos, true, dt, 2); if (!see) return ["run"]; if (d > g.range * 0.8) return ["run"]; a.aim = 0; return ["run"]; }
      a.aim = 1;
      if (a.cd <= 0) this.shoot(a, b, g, d);
      return ["aim", b.pos];
    }
    if (d > 1.9) { if (n.anim.isActionPlaying()) return ["fight", b.pos]; this.goTo(a, b.pos, d > 3, dt, 1.2); return [d > 3 ? "run" : "walk"]; }
    if (a.cd <= 0 && n.anim.isFree()) {
      const st = FIGHT_STYLES[n.fightStyle] || FIGHT_STYLES.freestyle;
      if (!a.str || a.si >= a.str.length) { a.str = pick(st.npc); a.si = 0; }
      const id = a.str[a.si++], clip = animLibrary.getClip(id), many = clip.hits?.length || 1;
      a.cd = clip.duration * 0.72 + (a.si >= a.str.length ? 0.5 + Math.random() * 0.8 : 0.03);
      n.anim.foe = b.n.rig;
      n.anim.playAction(id, { mesh: n.mesh, foe: b.pos, onHit: (_c, i = 0) => {
        if (this.out(b) || flat(a.pos, b.pos) > 2.9) return;
        this.hurt(a, b, ((clip.damage || 28) * (0.35 + a.d.aim * 0.3)) / Math.sqrt(many), (clip.hits?.[i] || clip).hitZone || "torso", true, clip);
      } });
    }
    return ["fight", b.pos];
  }
  shoot(a, b, g, d) {
    const n = a.n, e = this.e;
    a.cd = g.rate * (0.85 + Math.random() * 0.45);
    if (a.d.weapon === "smg" || a.d.weapon === "rifle" || a.d.weapon === "ak47") { a.burst = (a.burst || 0) + 1; if (a.burst > 5) { a.burst = 0; a.cd += 0.7 + Math.random() * 0.6; } }
    a.flash = 0.06;
    if (n.muzzleFlash) { n.muzzleFlash.visible = true; n.muzzleFlash.rotation.z = Math.random() * 6; }
    e.audio?.gunshot(a.d.weapon, a.pos);
    if (this.t - (a.loud || 0) > 1) { a.loud = this.t; this.noise(a.pos, 45, true); }
    if (Math.random() < (0.3 + a.d.aim * 0.6) * (1 - Math.min(0.6, d / (g.range * 1.5)))) this.hurt(a, b, g.dmg * (0.8 + Math.random() * 0.4), Math.random() < 0.1 ? "head" : "torso", false);
  }
  hurt(a, b, dmg, zone, melee, clip) {
    const e = this.e, dir = _d.set(b.pos.x - a.pos.x, 0.1, b.pos.z - a.pos.z).normalize().clone();
    if (!melee) e.weapons.spawnBlood(b.pos.x, b.pos.y + 1.25, b.pos.z, dir, 6);
    e.npcs.damageNPC(b.n, dmg, dir, melee ? 8 : 9, e.pickups, zone, melee ? clip?.impactClip || null : null, 0.24, melee, { sourceType: melee ? "melee" : "bullet", hold: melee });
    this.wake(b);
  }

  // ---------- how he looks ----------
  pose(a, mode, dt) {
    const n = a.n, r = n.rig, P = this.playerPos(), g = n.mesh, o = a.order.t, low = o === "cower" && !a.hot;
    let turn = a.h - g.rotation.y; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    g.rotation.y += turn * (1 - Math.exp(-10 * dt));
    if (n.rig.human) { const H = n.rig.human; H.base = a.hot ? "gussa" : o === "hands" || low ? "dar" : a.sus > 0.3 ? "shaq" : ""; if (H.mood === "" && a.d.mood && !a.moody) { a.moody = true; H.mood = a.d.mood; } }
    if (n.gunMesh) n.gunMesh.visible = n.isArmed && (a.hot || a.side === "guard" || mode === "aim");
    if (flat(a.pos, P) > 105 && !this.sys.cut) return;
    const st = FIGHT_STYLES[n.fightStyle] || FIGHT_STYLES.freestyle;
    n.anim.setBase(mode === "run" ? (n.legInjured ? "limp_walk" : "run") : mode === "walk" ? "walk" : low ? "crouch" : mode === "fight" ? st.idle : "idle", 1);
    n.anim.update(dt);
    if (mode === "aim") { r.rightArm.rotation.set(Math.PI / 2 - 0.1, 0.28, 0.05); r.rElbow.rotation.x = 0.2; if (a.d.weapon !== "pistol" && a.d.weapon !== "revolver") { r.leftArm.rotation.set(1.25, -0.55, 0); r.lElbow.rotation.x = 0.7; } }
    a.armsUp += ((o === "hands" || low ? 1 : 0) - a.armsUp) * (1 - Math.exp(-9 * dt));
    if (a.armsUp > 0.02) {
      g.updateWorldMatrix(true, false);
      const x = low ? 0.12 : 0.36, y = low ? 1.21 : 1.93, z = low ? -0.3 : -0.08;
      reachTo(r.rightArm, r.rElbow, g.localToWorld(_v.set(x, y, z)), ARM[0], ARM[1], 1, a.armsUp);
      reachTo(r.leftArm, r.lElbow, g.localToWorld(_v.set(-x, y, z)), ARM[0], ARM[1], 1, a.armsUp);
    }
    this.e.npcs.applyProceduralJointPhysics(n, dt);
  }

  // ==================================================================== cars
  addCar(d, at = d) {
    const e = this.e;
    let v = null;
    const i = this.pool.findIndex((x) => x.type === d.type && x.color === d.color);
    if (i >= 0) v = this.pool.splice(i, 1)[0];
    else { const mesh = VehicleFactory.createVehicle(d.type, d.color, { sharedLights: true }); mesh.rotation.order = "YXZ"; this.sys.group.add(mesh); v = { type: d.type, color: d.color, mesh }; }
    if (v.mesh.userData.driver) v.mesh.userData.driver.visible = false;
    Object.assign(v, { active: true, driving: false, stolen: false, vel: 0, heading: at.h || 0, mission: d.id, locked: !!d.lock });
    v.mesh.visible = true; v.mesh.position.set(at.x, at.y, at.z); v.mesh.rotation.set(0, at.h || 0, 0);
    VehicleFactory.applyVisualDamage(v.mesh, 1);
    e.life.vehicles.push(v);
    const c = { id: d.id, d, v, hp: d.hp, vel: 0, crew: [], mine: false, bump: 0 };
    this.cars.push(c);
    return c;
  }
  hideCar(c) {
    const i = this.e.life.vehicles.indexOf(c.v);
    if (i >= 0) this.e.life.vehicles.splice(i, 1);
    c.v.active = false; c.v.mesh.visible = false;
    if (c.mine) this.e.car.missionId = null;
    if (!c.dead) this.pool.push(c.v); else this.sys.group.remove(c.v.mesh);
  }
  carMesh(c) { return c.mine ? this.e.car.mesh : c.v.mesh; }
  /** The player got in: from here on it is the player's own car. */
  taken(v) {
    const c = this.cars.find((x) => x.v === v);
    if (!c) return;
    for (const a of [...c.crew]) this.unseat(a);
    c.mine = true; this.e.car.missionId = c.id;
    this.e.car.maxHp = c.d.hp; this.e.car.hp = c.d.hp * Math.max(0.15, c.hp / c.d.hp); // as strong as the mission says
  }
  /** The player is about to get into another one: this one stays where it was left. */
  left() {
    const e = this.e, c = this.car(e.car.missionId);
    e.car.missionId = null;
    if (!c || !c.mine) return;
    for (const a of this.list) if (a.seat?.player) this.unseat(a);
    c.mine = false; c.hp = c.d.hp * (e.car.hp / e.car.maxHp); c.vel = 0;
    c.v.active = !e.car.isDestroyed; c.v.mesh.visible = true; c.v.heading = e.car.heading;
    c.v.mesh.position.copy(e.car.mesh.position); c.v.mesh.rotation.set(0, e.car.heading, 0);
  }
  hitCar(mesh, dmg) {
    const c = this.cars.find((x) => !x.mine && x.v.mesh === mesh);
    if (!c) return false;
    this.damageCar(c, dmg);
    for (const a of c.crew) this.wake(a);
    return true;
  }
  damageCar(c, dmg) {
    if (c.dead || c.mine) return;
    c.hp -= dmg;
    if (c.d.type === "heli" && c.hp <= 0 && !c.down) { c.hp = 1; c.falls = c.down = true; this.launch(c, 1); c.air.x = 0.25; c.air.y = 4.5; return; } // it spins down first
    VehicleFactory.applyVisualDamage(c.v.mesh, Math.max(0, c.hp / c.d.hp));
    if (c.hp <= 0) {
      c.dead = true; c.v.active = false; c.vel = 0;
      const p = c.v.mesh.position.clone();
      for (const a of [...c.crew]) { this.unseat(a); this.e.npcs.damageNPC(a.n, 300, { x: 0, y: 0.4, z: 1 }, 14, this.e.pickups, "torso"); }
      this.e.triggerExplosion(p, false);
      if (c.d.type !== "heli") this.launch(c, 5.5 + Math.random() * 2.5);
    } else if (c.hp < c.d.hp * 0.3 && c.d.type !== "heli") c.broken = true;
  }
  isDead(c) { return !!c && (c.dead || (c.mine && this.e.car.isDestroyed)); }

  /** After somebody: along the streets while he is far, straight at him when near. Turns the car, returns the speed it wants. */
  hunt(c, drv, T, dt) {
    const o = drv.order, e = this.e, m = c.v.mesh, p = m.position, d = flat(p, T), top = (o.kmh || 90) / 3.6, his = T.car ? Math.abs(o.who === "player" ? e.car.speed : this.car(o.who)?.vel ?? this.get(o.who)?.seat?.c?.vel ?? 0) : 0;
    const fx = -Math.sin(T.h), fz = -Math.cos(T.h), side = c.side || (c.side = this.cars.indexOf(c) % 2 ? 1 : -1);
    let g = { x: T.x, z: T.z };
    if (T.car && o.how === "tail") g = { x: T.x - fx * 11, z: T.z - fz * 11 }; else if (T.car && (o.how === "beside" || (o.how === "ram" && this.cars.indexOf(c) % 3 === 1 && d > 8))) g = { x: T.x - fz * 3.3 * side + fx * 2, z: T.z + fx * 3.3 * side + fz * 2 };
    const over = Math.abs(T.y - p.y) > 2.6; // he is on the bridge and this one under it, or the other way round
    if (d > 38 || over) {
      c.replan = (c.replan || 0) - dt;
      if (c.replan <= 0 || !c.route?.length) { c.replan = 1.1 + Math.random() * 0.5; c.route = (e.nav.findRoute(p, T) || [p, T]).slice(1); }
      while (c.route.length > 1 && flat(p, c.route[0]) < 8 + c.vel * 0.4) c.route.shift();
      if (c.route.length > 1) g = c.route[0];
    } else c.route = null;
    // hopelessly behind: back on the road not far from him, where he is not looking
    c.lost = d > 170 || (over && d < 60) ? (c.lost || 0) + dt * (d > 170 ? 1 : 0.4) : 0;
    if (c.lost > 5) {
      const st = e.nav.st, from = [];
      for (let i = 0; i < st.length; i++) { const s = st[i]; if ((s.e || 0) > 1.5 || s.hw < 3) continue; const dx = s.x - T.x, dz = s.z - T.z, r = Math.hypot(dx, dz); if (r > 60 && r < 95 && dx * fx + dz * fz < 0) from.push(s); }
      const s = pick(from); c.lost = 0;
      if (s) { p.set(s.x, this.sys.ground(s.x, s.z, 40), s.z); c.v.heading = Math.atan2(-(T.x - s.x), -(T.z - s.z)); c.vel = top * 0.6; c.route = null; }
    }
    let diff = Math.atan2(-(g.x - p.x), -(g.z - p.z)) - c.v.heading; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    c.v.heading += THREE.MathUtils.clamp(diff, -1, 1) * Math.min(1, dt * 3.4) * Math.min(1, c.vel / 4 + 0.15);
    c.steer = THREE.MathUtils.clamp(diff * 1.6, -0.6, 0.6);
    const l = flat(p, g), push = o.how === "ram" ? his + 9 : his + (l - 2) * 0.9;
    let want = d > 38 || over ? Math.max(top, his * 1.12) : Math.min(top * 1.15, Math.max(o.how === "ram" ? 9 : 0, push));
    if (!T.car && o.how !== "ram" && l < 6) want = 0;
    return want / (1 + Math.min(1.6, Math.abs(diff)) * 0.9);
  }
  /** A helicopter: over the one it is after, or to its place and down again. */
  fly(c, dt) {
    const m = c.v.mesh, p = m.position, drv = c.crew.find((a) => a.seat?.driver), o = drv?.order, T = o?.t === "chase" ? this.sys.body(o.who) : null, F = (c.f ||= { x: 0, y: 0, z: 0, spin: 0 });
    let g = null, h = c.v.heading;
    if (T) { c.turn = (c.turn || 0) + dt * 0.16; const r = o.how === "ram" ? 13 : 20; g = { x: T.x + Math.cos(c.turn) * r, y: Math.max(T.y, this.sys.ground(p.x, p.z, p.y)) + (o.how === "ram" ? 13 : 20), z: T.z + Math.sin(c.turn) * r }; h = Math.atan2(-(T.x - p.x), -(T.z - p.z)); } else if (o?.t === "drive") {
      const list = [...(o.pts || []), o.to].map((id) => this.sys.place(id)).filter(Boolean), q = list[Math.min(c.wp || 0, list.length - 1)];
      if (q) { const last = (c.wp || 0) >= list.length - 1, d = flat(p, q); if (!last && d < 14) c.wp = (c.wp || 0) + 1; g = { x: q.x, y: last && d < 3 ? q.y : q.y + 26, z: q.z }; if (d > 4) h = Math.atan2(-(q.x - p.x), -(q.z - p.z)); if (last && d < 3 && p.y < q.y + 0.4) c.done = true; }
    }
    const top = (o?.kmh || 90) / 3.6, on = !!drv && !c.done; F.spin += ((on ? 1 : 0) - F.spin) * Math.min(1, dt * 0.9);
    if (g && F.spin > 0.55 && !c.done) {
      const up = p.y < g.y - 9 && flat(p, g) > 25 ? 0.25 : 1; // rises before it hurries off
      for (const k of ["x", "y", "z"]) { const v = THREE.MathUtils.clamp((g[k] - p[k]) * 0.75, -(k === "y" ? 8 : top), k === "y" ? 8 : top) * (k === "y" ? 1 : up); F[k] += (v - F[k]) * (1 - Math.exp(-1.6 * dt)); p[k] += F[k] * dt; }
      const q = this.e.chunkManager.resolveCollision(p.x, p.z, 5, p.y); // round the towers, or over them
      if (q.hit) { p.x = q.x; p.z = q.z; F.x *= 0.9; F.z *= 0.9; p.y += 7 * dt; }
      p.y = Math.max(p.y, this.sys.ground(p.x, p.z, p.y));
      let diff = h - c.v.heading; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); c.v.heading += diff * (1 - Math.exp(-1.8 * dt));
      const f = -Math.sin(c.v.heading) * F.x - Math.cos(c.v.heading) * F.z, r = Math.cos(c.v.heading) * F.x - Math.sin(c.v.heading) * F.z;
      m.rotation.set(THREE.MathUtils.clamp(-f * 0.013, -0.3, 0.3), c.v.heading, THREE.MathUtils.clamp(-r * 0.013, -0.3, 0.3));
    }
    c.vel = Math.hypot(F.x, F.z);
    const U = m.userData; if (U.mainRotor) U.mainRotor.rotation.y += F.spin * dt * 32; if (U.tailRotor) U.tailRotor.rotation.x += F.spin * dt * 40;
  }
  /** How far from the middle a car keeps on the road at w. */
  lane(w) {
    const i = this.e.nav.nearest(w.x, w.z), s = this.e.nav.st[i];
    return s ? Math.min(2.6, s.hw * 0.42) : 0;
  }
  updateCar(c, dt) {
    const e = this.e, m = c.v.mesh, p = m.position;
    if (c.mine || !m.visible) return;
    c.bump -= dt;
    if (c.air) {
      const h = c.v.heading, A = c.air;
      A.vy -= 14 * dt; p.y += A.vy * dt; p.x -= Math.sin(h) * c.vel * dt * 0.8; p.z -= Math.cos(h) * c.vel * dt * 0.8;
      m.rotation.x += A.x * dt; m.rotation.z += A.z * dt; if (A.y) c.v.heading += A.y * dt; m.rotation.y = c.v.heading;
      const y = this.sys.ground(p.x, p.z, p.y + 0.5);
      if (p.y > y + 0.02 || A.vy > 0) return;
      p.y = y; c.air = null; c.vel *= 0.4;
      e.weapons.spawnBurst(p.x, y + 0.4, p.z, 16); e.audio?.crash(1, p);
      if (c.falls) { c.falls = false; c.hp = 0; this.damageCar(c, 1); return; }
      const over = Math.cos(m.rotation.x) * Math.cos(m.rotation.z) < 0;
      if (c.dead) { m.rotation.x = 0; m.rotation.z = over ? Math.PI : 0; p.y = y + (over ? 1.35 : 0); return; }
      m.rotation.x = m.rotation.z = 0; this.damageCar(c, 18);
    }
    if (c.d.type === "heli") { this.fly(c, dt); return; }
    const drv = c.crew.find((a) => a.seat?.driver && (a.order.t === "drive" || a.order.t === "chase")), hunt = drv?.order.t === "chase" && !c.broken && !c.dead ? this.sys.body(drv.order.who) : null, to = drv && !hunt && !c.broken ? this.sys.place(drv.order.to) : null;
    let want = 0;
    if (hunt) want = this.hunt(c, drv, hunt, dt);
    if (to && !c.dead) {
      const key = [...(drv.order.pts || []), to.id].join();
      if (!c.route || c.to !== key) {
        c.to = key; c.done = false; c.route = [];
        let from = p;
        for (const id of [...(drv.order.pts || []), to.id]) { const q = this.sys.place(id); if (!q) continue; c.route.push(...(e.nav.findRoute(from, q) || [from, q]).slice(1)); from = q; }
        if (!c.route.length) c.route = [to];
      }
      while (c.route.length > 1 && flat(p, c.route[0]) < 7 + c.vel * 0.35) c.route.shift();
      const w = c.route[0], last = c.route.length === 1, d = flat(p, w);
      if (last && d < 5) c.done = true;
      if (!c.done) {
        // keep to one side of the road
        const n = c.route[1] || w, l = flat(p, w) || 1, off = last || c.ghost > 0 ? 0 : this.lane(w), gx = w.x - ((w.z - p.z) / l) * off, gz = w.z + ((w.x - p.x) / l) * off;
        let diff = Math.atan2(-(gx - p.x), -(gz - p.z)) - c.v.heading; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const bend = Math.abs(diff) + (n !== w ? Math.abs(Math.atan2(Math.sin(Math.atan2(-(n.x - w.x), -(n.z - w.z)) - c.v.heading), Math.cos(Math.atan2(-(n.x - w.x), -(n.z - w.z)) - c.v.heading))) * Math.max(0, 1 - d / 30) : 0);
        want = ((drv.order.kmh || 50) / 3.6) / (1 + bend * 1.6);
        if (last) want = Math.min(want, 2 + d * 0.7);
        c.v.heading += THREE.MathUtils.clamp(diff, -1, 1) * Math.min(1, dt * 3.2) * Math.min(1, c.vel / 3 + 0.12);
        c.steer = THREE.MathUtils.clamp(diff * 1.6, -0.6, 0.6);
      }
    }
    c.vel += THREE.MathUtils.clamp(want - c.vel, -11 * dt, 7 * dt);
    if (c.vel > 0.05) {
      const h = c.v.heading;
      let x = p.x - Math.sin(h) * c.vel * dt, z = p.z - Math.cos(h) * c.vel * dt;
      if (flat(p, this.playerPos()) < 130) {
        const k = c.ghost > 0 ? { hit: false } : e.chunkManager.resolveCollision(x, z, 1.15, p.y + 0.4);
        c.ghost = Math.max(0, (c.ghost || 0) - dt);
        if (k.hit) { const lost = Math.hypot(k.x - x, k.z - z); x = k.x; z = k.z; if (lost > 0.03) c.vel *= Math.exp(-3 * dt); c.jam = (c.jam || 0) + dt; if (c.jam > 0.5) { c.ghost = 1.1; c.jam = 0; } } else c.jam = Math.max(0, (c.jam || 0) - dt * 0.5); // caught on a corner or a stall: past it, along the middle of the road
      }
      p.x = x; p.z = z;
      const y = this.sys.ground(x, z, p.y), fx = -Math.sin(h) * 1.5, fz = -Math.cos(h) * 1.5;
      p.y += (y - p.y) * (1 - Math.exp(-14 * dt));
      m.rotation.set(Math.atan2(this.sys.ground(x + fx, z + fz, p.y) - this.sys.ground(x - fx, z - fz, p.y), 3), h, 0);
      for (const w of m.userData.wheels || []) w.rotation.x -= c.vel * dt * 2.8;
    }
    // against the others of this mission
    if (!c.dead) for (const o of this.cars) if (o !== c && !o.mine && !o.dead && o.d.type !== "heli" && o.v.mesh.visible) {
      const q = o.v.mesh.position, dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
      if (d < 2.9 && d > 0.01 && Math.abs(p.y - q.y) < 2) { const k = (2.9 - d) * 0.5; p.x += (dx / d) * k; p.z += (dz / d) * k; if (o.vel < 0.5 && !o.crew.length) { q.x -= (dx / d) * k; q.z -= (dz / d) * k; } const foes = c.crew[0] && o.crew[0] && hostile(c.crew[0].side, o.crew[0].side), v = Math.abs(c.vel - o.vel); if (foes && v > 3 && c.bump <= 0) { c.bump = 0.6; this.damageCar(o, v * 1.6); e.audio?.crash(Math.min(1.2, v / 18), p); this.spark(p); } }
    }
    // the player's car against this one
    if (e.mode === "car" && !e.car.isAirVehicle() && !c.dead) {
      const q = e.car.mesh.position, dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz), reach = 3.1;
      if (d < reach && Math.abs(p.y - q.y) < 2) {
        const nx = dx / (d || 1), nz = dz / (d || 1), h = c.v.heading, rel = ((e.car.vx || 0) + Math.sin(h) * c.vel) * nx + ((e.car.vz || 0) + Math.cos(h) * c.vel) * nz;
        const k = e.chunkManager.resolveCollision(p.x + nx * (reach - d) * 0.7, p.z + nz * (reach - d) * 0.7, 1.1, p.y + 0.4);
        p.x = k.x; p.z = k.z; q.x -= nx * (reach - d) * 0.3; q.z -= nz * (reach - d) * 0.3;
        if (rel > 3 && c.bump <= 0) {
          c.bump = 0.5; e.car.speed *= 0.72; c.vel *= 0.6;
          e.audio?.crash(Math.min(1.5, rel / 18), p); e.weapons.spawnBurst((p.x + q.x) / 2, p.y + 0.8, (p.z + q.z) / 2, 12); e.camShake = Math.max(e.camShake, 0.2);
          this.damageCar(c, rel * (hunt ? 1.1 : 1.9));
          if (hunt) e.car.damage(rel * 0.55, (v) => e.triggerExplosion(v, false));
          for (const a of c.crew) this.wake(a);
        }
      }
    }
    // or the player himself, on foot
    if (e.mode === "foot" && !c.dead && c.vel > 5 && c.bump <= 0 && !this.sys.cut) {
      const q = e.player.mesh.position, dx = q.x - p.x, dz = q.z - p.z, h = c.v.heading, f = -Math.sin(h) * dx - Math.cos(h) * dz, r = Math.cos(h) * dx - Math.sin(h) * dz;
      if (f > -1 && f < 2.6 && Math.abs(r) < 1.15 && Math.abs(q.y - p.y) < 1.2) { c.bump = 1; e.damagePlayer(Math.round(c.vel * 2)); e.audio?.crash(0.6, q); e.camShake = Math.max(e.camShake, 0.3); e.player.vx = -Math.sin(h) * c.vel * 0.7; e.player.vz = -Math.cos(h) * c.vel * 0.7; c.vel *= 0.6; }
    }
    if (c.broken && !c.dead) { c.smoke = (c.smoke || 0) - dt; if (c.smoke <= 0) { c.smoke = 0.1; e.vehicleFX.emitEngineSmoke(m, true, false); } }
    if ((c.broken || c.dead) && c.vel < 1.5) for (const a of [...c.crew]) { this.unseat(a); a.order = newOrder(a.side === "civil" ? "flee" : "attack"); a.hot = a.side !== "civil"; }
  }

  // ---------- in and out ----------
  enter(a, c) {
    if (c.mine || c.dead) return;
    const driver = a.order.t === "drive" || !c.crew.some((b) => b.seat?.driver);
    if (driver) { const was = c.crew.find((b) => b.seat?.driver); if (was) was.seat.driver = false; }
    const i = c.crew.filter((b) => !b.seat.driver).length;
    this.seat(a, { c, driver, seat: driver ? null : this.seatOf(c.d.type, i) });
    c.crew.push(a);
  }
  seatOf(type, i) { return passengerSeat(type, i) || [{ x: 0.45, y: 0.6, z: 0.4 }, { x: -0.45, y: 0.6, z: -0.45 }, { x: 0.45, y: 0.6, z: -0.45 }][i] || null; }
  freeSeat() {
    const e = this.e, t = e.car.vehicleType;
    if (e.car.isBike() || e.car.isAirVehicle()) return null;
    return this.seatOf(t, this.list.filter((b) => b.seat?.player).length);
  }
  seat(a, s) { a.seat = s; a.n.anim.stopOverlays(); a.n.inCar = true; if (a.n.gunMesh) a.n.gunMesh.visible = false; if (a.n.muzzleFlash) a.n.muzzleFlash.visible = false; }
  unseat(a) {
    const s = a.seat;
    if (!s) return;
    a.seat = null; a.n.inCar = false;
    if (s.c) s.c.crew.splice(s.c.crew.indexOf(a), 1);
    const m = s.c ? this.carMesh(s.c) : this.e.car.mesh, h = m.rotation.y, k = s.driver ? -1 : 1, z = s.driver || !s.seat ? 0 : s.seat.z > 0.2 ? 1.1 : 0;
    const x = m.position.x + Math.cos(h) * 1.9 * k + Math.sin(h) * z, w = m.position.z - Math.sin(h) * 1.9 * k + Math.cos(h) * z, c = this.e.chunkManager.resolveCollision(x, w, 0.4, m.position.y + 0.3);
    a.n.mesh.scale.setScalar(a.scale); a.n.mesh.rotation.set(0, h, 0); a.h = h;
    a.pos.set(c.x, this.sys.ground(c.x, c.z, m.position.y + 0.5), c.z);
    a.home = { x: a.pos.x, y: a.pos.y, z: a.pos.z };
  }
  /** Somebody inside a car with a gun: out of the window at whoever is against him. */
  drivesBy(a, dt) {
    const e = this.e, g = a.n.isArmed && !a.n.rArmDisabled ? GUNS[a.d.weapon] : null, s = a.seat;
    a.aimAt = null;
    if (!g || a.order.guns === false || a.side === "civil" || this.sys.cut || (s.driver && a.order.t !== "chase" && a.order.t !== "drive")) return;
    if (a.flash > 0 && (a.flash -= dt) <= 0 && a.n.muzzleFlash) a.n.muzzleFlash.visible = false;
    a.think -= dt;
    if (a.think <= 0) { a.think = 0.5; const b = this.near(a, 50), P = this.playerPos(); a.tgt = hostile(a.side, "player") && !e.isWasted && (!b || flat(a.pos, P) < flat(a.pos, b.pos)) && flat(a.pos, P) < 50 ? "player" : b; }
    const t = a.tgt;
    if (!t || (t !== "player" && this.out(t))) return;
    const P = t === "player" ? this.playerPos() : t.pos, d = flat(a.pos, P);
    if (d > 50) return;
    a.aimAt = P; a.cd -= dt;
    if (a.cd > 0) return;
    a.cd = g.rate * (1.3 + Math.random()) * (s.driver ? 2.2 : 1); a.flash = 0.06;
    if (a.n.muzzleFlash) a.n.muzzleFlash.visible = true;
    e.audio?.gunshot(a.d.weapon, a.pos);
    if (Math.random() > (0.25 + a.d.aim * 0.5) * (1 - d / 75)) return;
    if (t !== "player") { if (t.seat?.c) { this.spark(t.seat.c.v.mesh.position); this.damageCar(t.seat.c, g.dmg * 0.7); } else this.hurt(a, t, g.dmg, "torso", false); return; }
    if (e.mode === "car") { this.spark(e.car.mesh.position); e.car.damage(g.dmg * 0.22, (p) => e.triggerExplosion(p, false)); if (Math.random() < 0.18) e.damagePlayer(3); } else e.damagePlayer(Math.max(2, Math.round(g.dmg * 0.4)));
  }
  spark(p) { this.e.weapons.spawnBurst(p.x + (Math.random() - 0.5) * 1.4, p.y + 0.7 + Math.random() * 0.5, p.z + (Math.random() - 0.5) * 1.4, 7); }
  /** Up into the air it goes, turning over. */
  launch(c, vy, spin = 0) { c.air = { vy, x: spin || (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 2), z: (Math.random() - 0.5) * 3 }; }
  sit(a, dt) {
    const s = a.seat, e = this.e;
    if (s.player) {
      if (e.mode !== "car" && !e.carjackSeq) { this.unseat(a); return; }
      if (e.car.isBike() || e.car.isAirVehicle() || a.order.t !== "follow") { this.unseat(a); return; }
    } else if (!CAR_ORDER.has(a.order.t)) { this.unseat(a); return; }
    const own = s.player || s.c.mine, root = own ? e.car.mesh : s.c.v.mesh, model = own ? e.car.modelRoot : s.c.v.mesh, type = own ? e.car.vehicleType : s.c.d.type;
    const g = a.n.mesh, spec = s.driver ? seatSpec(type) : s.seat, k = spec.s || 0.8, body = model?.userData.real && model.userData.bodyGroup;
    if (type === "bike" && s.driver) {
      g.scale.setScalar(a.scale); g.position.copy(root.position); g.quaternion.copy(root.quaternion);
      a.n.rig.ride = REAL_RIDE.sport;
      applyBikePose(a.n.rig, Math.min(1, s.c.vel / 30), 0);
      return;
    }
    if (body) { body.updateWorldMatrix(true, false); g.position.set(spec.x, spec.y - 0.46 * k, spec.z).applyMatrix4(body.matrixWorld); body.getWorldQuaternion(g.quaternion); } else { g.position.set(spec.x, (spec.y ?? 0.6) - 0.46 * k, spec.z).applyQuaternion(root.quaternion).add(root.position); g.quaternion.copy(root.quaternion); }
    g.scale.setScalar(k * a.scale);
    if (s.driver) applySeatPose(a.n.rig, s.c.steer || 0, 0, spec); else if (spec.lean) applyPassengerPose(a.n.rig, spec.lean); else { applySeatPose(a.n.rig, 0, 0); a.n.rig.rightArm.rotation.set(0.8, 0.1, 0.12); }
    a.h = root.rotation.y;
    this.drivesBy(a, dt);
    if (a.n.gunMesh) a.n.gunMesh.visible = !!a.aimAt;
    if (a.aimAt) {
      let y = Math.atan2(-(a.aimAt.x - g.position.x), -(a.aimAt.z - g.position.z)) - root.rotation.y; y = Math.atan2(Math.sin(y), Math.cos(y));
      a.n.rig.rightArm.rotation.set(1.5, THREE.MathUtils.clamp(y, -2.3, 1.1), 0); a.n.rig.rElbow.rotation.x = 0.12; a.n.rig.head.rotation.y = THREE.MathUtils.clamp(y, -1.1, 1.1);
    }
  }
}
