// =====================================================================================
//  Birds — pigeons and crows that sit about on streets and roofs, take off when somebody comes
//  close or a gun goes off, and settle again elsewhere; a few flocks circle high up.
//  Four instanced meshes for all of them (body, head, two wings).
// =====================================================================================
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const SITTERS = 16, FLOCKS = 3, PER_FLOCK = 9, N = SITTERS + FLOCKS * PER_FLOCK;
const rr = (a, b) => a + Math.random() * (b - a);
const COLORS = [0x7d8494, 0x6b7280, 0x8a8f9c, 0x17181c, 0x23242a, 0xb7b2a8, 0x6d5a4a];
const street = (x, z, y) => window.__SURFACE_HEIGHT__?.(x, z, y) ?? 0;

function wingGeo(side) { // hinged at the shoulder, tapering out and back
  const g = new THREE.BufferGeometry();
  const v = [0, 0, -0.07, side * 0.2, 0, -0.04, 0, 0, 0.09, side * 0.2, 0, -0.04, side * 0.34, 0, 0.09, 0, 0, 0.09];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

export class Birds {
  constructor(scene) {
    this.scene = scene;
    // a plump body with a flat tail and two legs; a head with a beak. It looks towards −z
    const leg = (x) => new THREE.BoxGeometry(0.014, 0.085, 0.014).translate(x, -0.095, 0.01);
    const body = mergeGeometries([
      new THREE.SphereGeometry(0.085, 9, 7).scale(0.9, 0.9, 1.55),
      new THREE.ConeGeometry(0.075, 0.2, 5).rotateX(Math.PI / 2).scale(1, 0.3, 1).translate(0, 0.01, 0.2),
      leg(-0.03), leg(0.03),
    ]);
    const head = mergeGeometries([
      new THREE.SphereGeometry(0.052, 8, 6),
      new THREE.ConeGeometry(0.018, 0.065, 4).rotateX(-Math.PI / 2).translate(0, -0.006, -0.072),
    ]);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff }), wmat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    this.meshes = [body, head, wingGeo(-1), wingGeo(1)].map((g, i) => {
      const m = new THREE.InstancedMesh(g, i > 1 ? wmat : mat, N);
      m.frustumCulled = false;
      m.userData.noStand = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      return m;
    });
    this.birds = [];
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const high = i >= SITTERS;
      this.birds.push({ pos: new THREE.Vector3(0, -500, 0), vel: new THREE.Vector3(), yaw: rr(0, 6.28), state: high ? "flock" : "new", t: rr(0, 3), ph: rr(0, 6.28), flock: high ? Math.floor((i - SITTERS) / PER_FLOCK) : -1, k: high ? (i - SITTERS) % PER_FLOCK : 0, size: rr(0.85, 1.15) });
      c.set(COLORS[Math.floor(Math.random() * (high ? 5 : COLORS.length))]);
      for (const m of this.meshes) m.setColorAt(i, c);
    }
    this.flocks = Array.from({ length: FLOCKS }, () => ({ x: 0, z: 0, r: rr(18, 40), h: rr(22, 45), a: rr(0, 6.28), w: rr(0.12, 0.24) * (Math.random() < 0.5 ? -1 : 1), set: false }));
    this.clock = 0;
    this.last = new THREE.Vector3();
    this._o = new THREE.Object3D();
    this._m = new THREE.Matrix4();
    this._part = new THREE.Object3D();
    if (import.meta.env?.DEV) window.__BIRDS__ = this;
  }

  /** A shot or a blast: everything sitting nearby is up. */
  scare(pos, radius = 35) {
    const p = pos || this.last;
    for (const b of this.birds) if (b.state === "sit" && Math.hypot(b.pos.x - p.x, b.pos.z - p.z) < radius) this.takeOff(b, p);
  }

  takeOff(b, from) {
    let dx = b.pos.x - from.x, dz = b.pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1, a = Math.atan2(dz / d, dx / d) + rr(-0.7, 0.7), s = rr(3.5, 6);
    b.vel.set(Math.cos(a) * s, rr(3, 5.5), Math.sin(a) * s);
    b.state = "fly"; b.t = rr(5, 10); b.spot = null;
  }

  // a place to sit, never close enough to be walked into at once: mostly the ground, often a roof or a wall top
  spot(around, cm, near = 22) {
    for (let k = 0; k < 6; k++) {
      const a = rr(0, 6.28), r = rr(near, 55), x = around.x + Math.cos(a) * r, z = around.z + Math.sin(a) * r;
      const g = street(x, z, 0), top = cm?.getSupportY ? cm.getSupportY(x, z, 80, 0, 0) : -Infinity;
      const y = top > g + 0.5 && Math.random() < 0.55 ? top : g;
      if (y === g && cm?.resolveCollision(x, z, 0.3, g + 0.05).hit) continue;
      return new THREE.Vector3(x, y, z);
    }
    return null;
  }

  update(dt, pp, cm) {
    if (!pp) return;
    dt = Math.min(dt, 0.05);
    this.clock += dt;
    const speed = dt > 0 ? Math.hypot(pp.x - this.last.x, pp.z - this.last.z) / dt : 0;
    this.last.copy(pp);
    const scareR = speed > 8 ? 20 : speed > 2 ? 15 : 11; // up and away long before he is near
    for (let i = 0; i < N; i++) {
      const b = this.birds[i];
      let flap = 0, pitch = 0, roll = 0, peck = 0;
      if (b.state === "flock") {
        const f = this.flocks[b.flock];
        if (!f.set || Math.hypot(f.x - pp.x, f.z - pp.z) > 170) { f.set = true; f.x = pp.x + rr(-60, 60); f.z = pp.z + rr(-60, 60); }
        if (b.k === 0) f.a += f.w * dt;
        const row = Math.ceil(b.k / 2), side = b.k % 2 ? 1 : -1, sg = Math.sign(f.w);
        const a = f.a - sg * row * (1.5 / f.r), r = f.r + side * row * 1.1; // a loose V
        const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r, y = f.h + Math.sin(this.clock * 0.7 + b.ph) * 0.8 + Math.max(0, pp.y);
        b.pos.set(x, y, z);
        b.yaw = Math.atan2(Math.sin(a) * sg, -Math.cos(a) * sg);
        const glide = Math.sin(this.clock * 0.9 + b.ph) > 0.55;
        flap = glide ? 0.15 : Math.sin(this.clock * 9 + b.ph) * 0.85;
        roll = sg * 0.22;
      } else if (b.state === "new") {
        b.t -= dt;
        if (b.t <= 0) {
          const s = this.spot(pp, cm);
          if (s) { b.pos.copy(s); b.state = "sit"; b.t = rr(1, 4); b.hop = 0; } else b.t = 1;
        }
      } else if (b.state === "sit") {
        if (Math.hypot(b.pos.x - pp.x, b.pos.z - pp.z) < scareR && Math.abs(b.pos.y - pp.y) < 4) this.takeOff(b, pp);
        else if (Math.hypot(b.pos.x - pp.x, b.pos.z - pp.z) > 85) { b.state = "new"; b.t = rr(0.2, 2); b.pos.y = -500; }
        else {
          b.t -= dt;
          if (b.t <= 0) { b.t = rr(1.2, 4); if (Math.random() < 0.6) { b.hop = 0.35; b.yaw += rr(-1.6, 1.6); } else b.peck = 0.7; }
          if (b.hop > 0) { // a couple of small steps
            b.hop -= dt;
            const x = b.pos.x - Math.sin(b.yaw) * 0.5 * dt, z = b.pos.z - Math.cos(b.yaw) * 0.5 * dt;
            if (!cm?.getSupportY || Math.abs(Math.max(street(x, z, b.pos.y), cm.getSupportY(x, z, b.pos.y, 0.1, 0)) - b.pos.y) < 0.12) { b.pos.x = x; b.pos.z = z; }
          }
          if (b.peck > 0) { b.peck -= dt; peck = Math.abs(Math.sin(b.peck * 13)); }
        }
      } else { // fly, then come down somewhere
        b.t -= dt;
        if (b.spot && Math.hypot(b.spot.x - pp.x, b.spot.z - pp.z) < scareR + 4) b.spot = null; // he has walked over there: somewhere else
        if (b.t <= 0 && !b.spot) b.spot = this.spot(pp, cm, scareR + 8);
        if (b.spot) {
          const dx = b.spot.x - b.pos.x, dy = b.spot.y - b.pos.y, dz = b.spot.z - b.pos.z, d = Math.hypot(dx, dz);
          const k = 1 - Math.exp(-2.2 * dt), s = Math.min(7, 1.2 + d);
          b.vel.x += ((dx / (d || 1)) * s - b.vel.x) * k;
          b.vel.z += ((dz / (d || 1)) * s - b.vel.z) * k;
          b.vel.y += (THREE.MathUtils.clamp(dy + Math.min(6, d * 0.3), -5, 4) - b.vel.y) * k;
          if (d < 0.5 && Math.abs(dy) < 0.7) { b.pos.copy(b.spot); b.state = "sit"; b.t = rr(2, 5); b.spot = null; b.vel.set(0, 0, 0); }
          else if (b.t < -14) { b.state = "new"; b.t = 1; b.pos.y = -500; }
        } else b.vel.y += ((b.pos.y - pp.y < 14 ? 2.5 : 0) - b.vel.y) * (1 - Math.exp(-dt));
        if (b.state === "fly") {
          b.pos.addScaledVector(b.vel, dt);
          b.yaw = Math.atan2(-b.vel.x, -b.vel.z);
          pitch = Math.atan2(b.vel.y, Math.hypot(b.vel.x, b.vel.z)) * 0.6;
          flap = Math.sin(this.clock * 17 + b.ph) * 1.05;
        }
      }
      this.place(i, b, flap, pitch, roll, peck);
    }
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }

  place(i, b, flap, pitch, roll, peck) {
    const o = this._o, p = this._part, flying = b.state !== "sit";
    o.position.copy(b.pos);
    if (!flying) o.position.y += 0.16 + (b.hop > 0 ? Math.abs(Math.sin(b.hop * 18)) * 0.04 : 0);
    o.rotation.set(pitch, b.yaw, roll, "YXZ");
    o.scale.setScalar(b.size * (b.state === "flock" ? 2.1 : 1.3));
    o.updateMatrix();
    const set = (mesh, x, y, z, rx, rz, s = 1) => {
      p.position.set(x, y, z); p.rotation.set(rx, 0, rz); p.scale.set(s, 1, 1); p.updateMatrix();
      this.meshes[mesh].setMatrixAt(i, this._m.multiplyMatrices(o.matrix, p.matrix));
    };
    set(0, 0, 0, 0.02, flying ? 0 : -0.22, 0);
    set(1, 0, flying ? 0.03 : 0.1 - peck * 0.14, flying ? -0.19 : -0.13 - peck * 0.05, 0, 0);
    // folded along the back when sitting
    set(2, flying ? -0.05 : -0.079, 0.03, 0.01, flying ? 0 : -0.1, flying ? -flap : -1.42, flying ? 1 : 0.35);
    set(3, flying ? 0.05 : 0.079, 0.03, 0.01, flying ? 0 : -0.1, flying ? flap : 1.42, flying ? 1 : 0.35);
  }

  destroy() {
    for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.dispose(); }
  }
}
