// =====================================================================================
//  VehicleStrikes - a moving car that meets a person knocks them off their feet.
//  Works for every car (traffic, police, the player's) and everyone on foot: the player,
//  pedestrians, shop people, police officers and the people of street scenes.
//  Speeds are read from how far each car really moved, so no car type is special.
// =====================================================================================
import { vehicleOf } from "../entities/RealVehicle";

const HIT = 2.6; // m/s: slower than this is a nudge (the body push keeps them apart)
const REACH = 0.5; // how close to the bodywork counts, past one frame of pushing apart

export class VehicleStrikes {
  constructor(engine, carHalf) {
    this.e = engine;
    this.carHalf = carHalf;
    this.last = new WeakMap(); // car mesh / player -> where it was
    this.hitAt = new WeakMap(); // person -> when they were last struck
    this.moving = [];
    this.people = [];
    this.t = 0;
  }

  // positions of everyone a driver should brake for
  onRoad() {
    const e = this.e, out = this.people;
    out.length = 0;
    for (const n of e.npcs.npcs) if (n.mesh.visible && n.state !== "respawning" && n.state !== "dying") out.push(n.mesh.position);
    for (const u of e.police.units) if (u.active && u.officer.visible && u.officerState !== "dead" && u.officerState !== "in_car") out.push(u.officer.position);
    for (const h of e.life.humans || []) if (h.active && !h.dead && h.mesh.visible) out.push(h.mesh.position);
    return out;
  }

  track(mesh, kind, ref, dt) {
    if (!mesh || !mesh.visible) return;
    const p = mesh.position;
    let s = this.last.get(mesh);
    if (!s) { this.last.set(mesh, { x: p.x, z: p.z }); return; }
    const vx = (p.x - s.x) / dt, vz = (p.z - s.z) / dt, v = Math.hypot(vx, vz);
    s.x = p.x; s.z = p.z;
    if (v >= HIT && v < 90) this.moving.push({ mesh, vx, vz, v, kind, ref }); // faster: it was put somewhere else
  }

  /** null, or how hard this car meets someone at pos who moves at (ax, az) */
  meets(C, who, pos, ax = 0, az = 0) {
    const m = C.mesh, dx = pos.x - m.position.x, dz = pos.z - m.position.z;
    if (dx * dx + dz * dz > 64 || Math.abs(pos.y - m.position.y) >= 2.1) return null;
    const cos = Math.cos(m.rotation.y), sin = Math.sin(m.rotation.y);
    const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
    const px = C.hw + REACH - Math.abs(lx), pz = C.hl + REACH - Math.abs(lz);
    if (px <= 0 || pz <= 0) return null;
    const mx = px < pz ? Math.sign(lx) || 1 : 0, mz = px < pz ? 0 : Math.sign(lz) || 1;
    const nx = mx * cos + mz * sin, nz = -mx * sin + mz * cos; // out of the side that was met
    const speed = (C.vx - ax) * nx + (C.vz - az) * nz;
    if (speed < HIT || this.t - (this.hitAt.get(who) ?? -9) < 1.2) return null;
    this.hitAt.set(who, this.t);
    let x = (C.vx / C.v) * 0.75 + nx * 0.25, z = (C.vz / C.v) * 0.75 + nz * 0.25;
    const l = Math.hypot(x, z) || 1;
    return { speed, nx, nz, dir: { x: x / l, y: 0, z: z / l } };
  }

  // the car keeps the mark, and loses some speed
  after(C, hit, pos) {
    const e = this.e;
    if (C.kind === "traffic") C.ref.currentSpeed *= 0.55;
    else if (C.kind === "player") { e.car.speed *= 0.9; e.camShake = Math.max(e.camShake, 0.16); }
    e.audio?.impact(1.4);
    if (hit.speed > 4.5) {
      const veh = vehicleOf(C.mesh);
      const from = { x: pos.x + hit.nx * 0.6, y: pos.y + 0.75, z: pos.z + hit.nz * 0.6 };
      const h = veh && e.weapons.exactCarHit(C.mesh, this.vec(from), this.vec2({ x: -hit.nx, y: 0, z: -hit.nz }), 3);
      if (h) e.holes?.add(h.point, h.normal, h.glass ? "blood" : "gore", C.mesh, Math.min(0.6, 0.18 + hit.speed * 0.03));
    }
  }

  vec(o) { return (this._a || (this._a = this.e.camera.position.clone())).set(o.x, o.y, o.z); }
  vec2(o) { return (this._b || (this._b = this.e.camera.position.clone())).set(o.x, o.y, o.z); }

  strikeNPC(n, C, hit) {
    const e = this.e, byPlayer = C.kind === "player", amount = Math.min(200, (hit.speed - 1.5) * 12);
    if (byPlayer) e.npcs.markPlayerHit(n);
    const where = n.mesh.position.clone();
    e.npcs.damageNPC(n, amount, hit.dir, Math.max(12, hit.speed * 1.1), e.pickups, "car", null, 0, false, { sourceType: "car", byPlayer });
    if (byPlayer) e.police.reportCrime(where, n.hp <= 0 ? 25 : 12, n.hp <= 0 ? "kill" : "minor");
    this.after(C, hit, where);
  }

  update(dt) {
    const e = this.e;
    if (!(dt > 0)) return;
    this.t += dt;
    this.moving.length = 0;
    if (!e.car.isAirVehicle()) this.track(e.car.mesh, "player", null, dt);
    for (const c of e.traffic.cars) if (!c.destroyed) this.track(c.mesh, "traffic", c, dt);
    for (const u of e.police.units) if (u.active) this.track(u.car, "police", u, dt);
    if (e.missions) for (const c of e.missions.actors.cars) if (!c.mine && !c.dead) this.track(c.v.mesh, "mission", c, dt);

    const P = e.player.mesh.position;
    // the player's own speed: the car shoving them along must not count as running away from it
    const ax = e.player.vx || 0, az = e.player.vz || 0;
    if (!this.moving.length) return;

    const onFoot = e.mode === "foot" && !e.carjackSeq && !e.finisherSeq && !e.isWasted && e.player.mesh.visible;
    for (const C of this.moving) {
      [C.hw, C.hl] = this.carHalf(C.mesh, C.kind === "player" && e.car.isBike());
      if (onFoot && !e.carjackSeq) {
        const hit = this.meets(C, e.player, P, ax, az);
        if (hit) {
          const k = Math.min(9, 3 + hit.speed * 0.6);
          e.startPlayerRagdoll(hit.dir.x * k, hit.dir.z * k, 2.4 + Math.min(2, hit.speed * 0.2), Math.round(Math.min(60, (hit.speed - 1.5) * 5)));
          this.after(C, hit, P);
        }
      }
      for (const n of e.npcs.npcs) {
        if (!n.mesh.visible || n.inCar || n.state === "respawning" || n.state === "dying" || n.state === "finisher_locked") continue;
        const hit = this.meets(C, n, n.mesh.position);
        if (hit) this.strikeNPC(n, C, hit);
      }
      for (const u of e.police.units) {
        if (u === C.ref || !u.active || !u.officer.visible || u.officerState === "dead" || u.officerState === "dying" || u.officerState === "in_car" || u.officerState === "finisher_locked") continue;
        const hit = this.meets(C, u, u.officer.position);
        if (!hit) continue;
        const where = u.officer.position.clone();
        e.police.damageOfficer(u, Math.min(200, (hit.speed - 1.5) * 12), hit.dir, Math.max(13, hit.speed * 1.1), e.pickups, "torso", null, 0, { sourceType: "car" });
        if (C.kind === "player") e.police.reportCrime(where, 30, "kill");
        this.after(C, hit, where);
      }
      for (const h of e.life.humans || []) { // someone from a street scene: an ordinary NPC from here on
        if (!h.active || h.dead || !h.mesh.visible) continue;
        const hit = this.meets(C, h, h.mesh.position);
        const n = hit && e.life.promote(h);
        if (n) this.strikeNPC(n, C, hit);
      }
    }
  }
}
