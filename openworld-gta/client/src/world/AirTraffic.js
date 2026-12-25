// Live air traffic for Bayview International: airliners push back, taxi, take off, fly a circuit over the bay and the city,
// come back, land, roll out and taxi to a gate; high-altitude overflights cross the sky.
import * as THREE from "three";
import { mergeFlatParts } from "./RoadNetwork";
import { planeParts, RUNWAY, TAXI_Z } from "./AirportBuilder";
import { AIRPORT } from "./maps/BayMap";

const GY = AIRPORT.y;
const RZ = RUNWAY.z;
const LIFT_V = 58, APPROACH_V = 62, CRUISE_V = 78;
const GATES = [-1160, -1105, -1050];
const LIVERIES = [0x2563eb, 0xdc2626, 0x16a34a, 0xf59e0b, 0x7c3aed];
const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export class AirTraffic {
  constructor(scene, rn) {
    this.planes = [];
    this.runwayBusy = null;
    this.group = new THREE.Group();
    const box = rn.prims.box, cyl = rn.prims.cyl;
    const build = (kind, liv) => {
      const { solid, glow } = planeParts(kind, liv);
      const conv = (l) => l.map((q) => ({ geo: q.k === "c" ? cyl : box, color: q.c, pos: q.o, scale: q.s, rot: q.r }));
      const g = new THREE.Group();
      const a = mergeFlatParts(conv(solid), rn.structMat);
      const e = mergeFlatParts(conv(glow), rn.glowMat);
      if (a) { a.castShadow = true; g.add(a); }
      if (e) g.add(e);
      return g;
    };
    // 3 gate-based airliners that run the full cycle + 2 high overflights
    GATES.forEach((gx, i) => {
      const mesh = build("liner", LIVERIES[i % LIVERIES.length]);
      this.group.add(mesh);
      const p = {
        id: "ap" + i, kind: "liner", mesh, gate: gx, x: gx, y: 0, z: 951, yaw: 0, pitch: 0, v: 0, throttle: 0, state: "gate",
        timer: 6 + i * 22, wp: [], onGround: true, flap: 0,
      };
      this._place(p);
      this.planes.push(p);
    });
    for (let i = 0; i < 2; i++) {
      const mesh = build(i ? "liner" : "jet", LIVERIES[(i + 3) % LIVERIES.length]);
      this.group.add(mesh);
      const ang = i * 2.2 + 0.7;
      const p = { id: "hi" + i, kind: i ? "liner" : "jet", mesh, x: 0, y: 380 + i * 90, z: 0, yaw: 0, pitch: 0, v: 105, throttle: 0.6, state: "over", onGround: false, ang, t0: i * 1500 };
      p.x = -1500 + i * 800; p.z = -900 + i * 1700;
      p.yaw = ang;
      this._place(p);
      this.planes.push(p);
    }
    scene.add(this.group);
  }

  _place(p) {
    p.mesh.position.set(p.x, p.y + (p.onGround ? GY : 0), p.z);
    p.mesh.rotation.set(p.pitch, p.yaw, 0, "YXZ");
  }

  // ground steering toward waypoint [x,z,speed,reverse?]; returns true on arrival
  _taxi(p, dt) {
    const w = p.wp[0];
    if (!w) return true;
    const dx = w[0] - p.x, dz = w[1] - p.z, d = Math.hypot(dx, dz);
    const rev = !!w[3];
    if (d < 2.2) { p.wp.shift(); return !p.wp.length; }
    // nose points along (-sin yaw, -cos yaw); desired bearing toward the waypoint
    let want = Math.atan2(-dx, -dz);
    if (rev) want = wrapPi(want + Math.PI);
    const dy = wrapPi(want - p.yaw);
    if (!rev) p.yaw += Math.max(-0.7 * dt, Math.min(0.7 * dt, dy));
    const tooSharp = Math.abs(dy) > 0.5 && !rev;
    const vt = tooSharp ? Math.min(w[2], 3.5) : w[2];
    p.v += Math.max(-3 * dt, Math.min(2 * dt, vt - p.v));
    const mv = Math.min(d, p.v * dt) * (rev ? -1 : 1);
    p.x += -Math.sin(p.yaw) * mv; p.z += -Math.cos(p.yaw) * mv;
    p.throttle = 0.12 + p.v * 0.01;
    return false;
  }

  // fly toward a 3D target with turn-rate-limited steering; returns distance (horizontal)
  _fly(p, dt, tx, tz, ty, speed, turn = 0.28, climb = 9) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    const want = Math.atan2(-dx, -dz);
    const dy = wrapPi(want - p.yaw);
    const tr = Math.max(-turn * dt, Math.min(turn * dt, dy));
    p.yaw += tr;
    p.roll = THREE.MathUtils.lerp(p.roll || 0, Math.max(-0.45, Math.min(0.45, -dy * 1.4)), Math.min(1, dt * 2));
    p.v += Math.max(-4 * dt, Math.min(3 * dt, speed - p.v));
    const dyAlt = ty - p.y;
    const vz = Math.max(-climb, Math.min(climb, dyAlt * 0.5));
    p.y += vz * dt;
    p.pitch = THREE.MathUtils.lerp(p.pitch, Math.max(-0.12, Math.min(0.2, vz / Math.max(30, p.v))), Math.min(1, dt * 1.5));
    p.x += -Math.sin(p.yaw) * p.v * dt; p.z += -Math.cos(p.yaw) * p.v * dt;
    p.throttle = 0.55 + Math.max(0, vz) * 0.03;
    return d;
  }

  update(dt) {
    dt = Math.min(dt, 0.1);
    for (const p of this.planes) {
      if (p.state === "over") this._overflight(p, dt);
      else this._cycle(p, dt);
      p.mesh.position.set(p.x, p.y + (p.onGround ? GY : 0), p.z);
      p.mesh.rotation.set(p.pitch, p.yaw, p.roll || 0, "YXZ");
    }
  }

  _overflight(p, dt) {
    const sp = p.v;
    // steady heading; wrap around a big box around the airport/city so they keep crossing the sky
    p.x += -Math.sin(p.yaw) * sp * dt; p.z += -Math.cos(p.yaw) * sp * dt;
    const B = 3200;
    if (Math.abs(p.x + 200) > B || Math.abs(p.z - 300) > B) {
      p.yaw = Math.atan2(-(-200 - p.x), -(300 - p.z)) + (Math.random() - 0.5) * 0.9;
    }
    p.pitch = 0.02; p.roll = 0;
  }

  _cycle(p, dt) {
    const gx = p.gate;
    switch (p.state) {
      case "gate":
        p.v = 0; p.throttle = 0; p.onGround = true; p.y = 0;
        p.timer -= dt;
        if (p.timer <= 0 && !this.runwayBusy) {
          p.state = "pushback";
          p.wp = [[gx, 1000, 2.2, true]];
        }
        break;
      case "pushback":
        if (this._taxi(p, dt)) {
          p.state = "taxiOut";
          p.wp = [[gx, TAXI_Z - 8, 8], [gx - 20, TAXI_Z, 7], [-1262, TAXI_Z, 11], [-1270, RZ - 12, 8], [-1272, RZ, 5]];
        }
        break;
      case "taxiOut":
        if (this._taxi(p, dt)) {
          if (this.runwayBusy && this.runwayBusy !== p) { p.v = 0; p.throttle = 0.05; break; }
          this.runwayBusy = p; p.state = "lineup"; p.timer = 2.5;
        }
        break;
      case "lineup": {
        // turn onto the runway heading east (+x): nose direction (-sin, -cos) = (1,0) -> yaw = -PI/2
        const dy = wrapPi(-Math.PI / 2 - p.yaw);
        p.yaw += Math.max(-0.6 * dt, Math.min(0.6 * dt, dy));
        p.v = Math.max(0, p.v - 3 * dt); p.z += (RZ - p.z) * Math.min(1, dt);
        p.timer -= dt;
        if (Math.abs(dy) < 0.03 && p.timer <= 0) p.state = "roll";
        break;
      }
      case "roll":
        p.v += 5.2 * dt; p.throttle = 1;
        p.x += -Math.sin(p.yaw) * p.v * dt; p.z += (RZ - p.z) * Math.min(1, dt * 2);
        if (p.v > LIFT_V - 6) p.pitch = THREE.MathUtils.lerp(p.pitch, 0.2, Math.min(1, dt * 1.2));
        if (p.v >= LIFT_V) { p.state = "climb"; p.onGround = false; p.y = 0.5; }
        break;
      case "climb": {
        p.onGround = false;
        p.wp = p.wp.length ? p.wp : [[-420, RZ - 20, 120], [-60, 900, 190], [-300, 520, 240], [-700, 420, 240], [-1000, 600, 230]];
        const w = p.wp[0];
        const d = this._fly(p, dt, w[0], w[1], w[2], CRUISE_V, 0.22, 11);
        if (p.y > 25 && this.runwayBusy === p) this.runwayBusy = null;
        if (d < Math.max(90, p.v / 0.22 * 0.8)) { p.wp.shift(); if (!p.wp.length) { p.state = "circuit"; p.wp = [[-1180, 900, 230], [-1500, 1160, 200], [-1300, 1500, 170], [-600, 1550, 150], [200, 1500, 130], [330, 1230, 100]]; } }
        break;
      }
      case "circuit": {
        const w = p.wp[0];
        const d = this._fly(p, dt, w[0], w[1], w[2], CRUISE_V, 0.3, 8);
        if (d < Math.max(100, p.v / 0.3 * 0.8)) {
          p.wp.shift();
          if (!p.wp.length) {
            if (this.runwayBusy) { p.wp = [[0, 1500, 150], [250, 1250, 130], [150, 1100, 110]]; } // go around until the runway is free
            else p.state = "final";
          }
        }
        break;
      }
      case "final": {
        // glide down the runway centreline heading west (-x): nose (-sin,-cos)=(-1,0) -> yaw = +PI/2
        if (!p.fin) { p.fin = true; this.runwayBusy = p; }
        const tdX = RUNWAY.x1 - 70;                // touchdown point
        const fX = tdX + 900;                      // 900 m out
        const slope = 70 / 900;
        const along = Math.max(0, p.x - tdX);
        const wantY = along * slope;
        const off = RZ - p.z;
        const tgtZ = along > 450 ? RZ : RZ;        // join the centreline
        const dy = wrapPi(Math.PI / 2 - p.yaw);
        const steer = Math.max(-0.3, Math.min(0.3, dy + (tgtZ - p.z) * 0.0015));
        p.yaw += Math.max(-0.3 * dt, Math.min(0.3 * dt, steer));
        p.roll = THREE.MathUtils.lerp(p.roll || 0, -steer * 1.2, Math.min(1, dt * 2));
        p.v += Math.max(-3 * dt, Math.min(3 * dt, APPROACH_V - p.v - (along < 60 ? 6 : 0)));
        p.x += -Math.sin(p.yaw) * p.v * dt; p.z += -Math.cos(p.yaw) * p.v * dt;
        p.y += (wantY - p.y) * Math.min(1, dt * 3);
        p.pitch = THREE.MathUtils.lerp(p.pitch, along < 40 ? 0.1 : -0.05, Math.min(1, dt * 2));
        p.throttle = 0.35;
        void off; void fX;
        if (p.x < tdX + 4 && p.y < 3) { p.state = "rollout"; p.onGround = true; p.y = 0; p.pitch = 0; p.roll = 0; p.z = RZ; p.yaw = Math.PI / 2; }
        break;
      }
      case "rollout":
        p.v = Math.max(5, p.v - 6.5 * dt); p.throttle = 0.5 - Math.min(0.45, (APPROACH_V - p.v) * 0.01);
        p.x += -Math.sin(p.yaw) * p.v * dt; p.z += (RZ - p.z) * Math.min(1, dt);
        p.pitch = THREE.MathUtils.lerp(p.pitch, 0, Math.min(1, dt * 3));
        if (p.v <= 5.2) {
          p.state = "taxiIn"; p.fin = false;
          p.wp = [[p.x - 25, RZ, 8], [p.x - 40, TAXI_Z + 14, 6], [p.x - 50, TAXI_Z, 6], [p.gate, TAXI_Z, 9], [p.gate, 1000, 5], [p.gate, 951, 2.2]];
          this.runwayBusy = null;
        }
        break;
      case "taxiIn":
        if (this._taxi(p, dt)) { p.state = "gate"; p.timer = 70 + Math.random() * 60; p.v = 0; p.yaw = 0; p.throttle = 0; }
        break;
      default: break;
    }
  }

  // snapshot for audio: [{id,x,y,z,v,throttle,kind}]
  sample(out) {
    out.length = 0;
    for (const p of this.planes) out.push({ id: p.id, x: p.x, y: p.y + (p.onGround ? GY : 0), z: p.z, v: p.v, throttle: p.throttle || 0, air: !p.onGround, big: p.kind !== "jet" });
    return out;
  }
}
