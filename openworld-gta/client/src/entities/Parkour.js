import * as THREE from "three";

// =====================================================================================
//  PARKOUR — vault, ledge mantle, free wall-climb, wall-run + wall-jump, air flips.
//  Works on the walkable-top colliders ("top" / "minY") produced by the chunk builders:
//  rooftops, crates, scaffolds, walls, rock ledges ...
//  The module either drives the player for a frame (vault / mantle / climb / wall-run)
//  or only adds an air-flip pose on top of the normal physics.
// =====================================================================================

const L = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Parkour {
  constructor(player) {
    this.p = player;
    this.state = "none"; // none | vault | mantle | climb | wallrun
    this.t = 0;
    this.cool = 0;
    this.pushT = 0;
    this.flipUsed = false;
    this.flipT = 0;
    this.flipDir = 1;
    this.prompt = "";
    this.m = null; // active move data
    this.cphase = 0;
    this.wrCool = 0;
  }

  get active() {
    return this.state !== "none";
  }

  reset() {
    this.state = "none";
    this.m = null;
    this.flipT = 0;
    this.p.rigGroup.position.set(0, 0, 0);
  }

  onLand() {
    this.flipUsed = false;
    if (this.flipT > 0) {
      this.flipT = 0;
      this.p.rigGroup.position.set(0, 0, 0);
    }
  }

  ground(x, z, refY) {
    const g = window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(x, z, refY) : 0;
    const s = this.p._cm ? this.p._cm.getSupportY(x, z, refY, 0.8) : -Infinity;
    return Math.max(g, s);
  }

  // ---- called every frame before the normal movement; returns true when it drove the whole frame ----
  update(delta, input, camYaw, cm, spaceJust) {
    const p = this.p;
    p._cm = cm;
    this.prompt = "";
    this.cool = Math.max(0, this.cool - delta);
    this.wrCool = Math.max(0, this.wrCool - delta);
    if (!cm) return false;
    if (p.flyMode || p.inCover || p.rollTimer > 0 || p.activeStrike || p.attackTrackTimer > 0 || p.blocking) {
      if (this.active) this.endMove(false);
      return false;
    }

    const W = input.isPressed("KeyW") || input.isPressed("ArrowUp");
    const S = input.isPressed("KeyS") || input.isPressed("ArrowDown");
    const A = input.isPressed("KeyA") || input.isPressed("ArrowLeft");
    const D = input.isPressed("KeyD") || input.isPressed("ArrowRight");
    const pos = p.mesh.position;

    if (p.isGrounded) {
      this.flipUsed = false;
    }

    switch (this.state) {
      case "vault": return this.runVault(delta);
      case "mantle": return this.runMantle(delta);
      case "climb": return this.runClimb(delta, input, cm, W, S, A, D, spaceJust);
      case "wallrun": return this.runWallrun(delta, input, cm, W, spaceJust);
      default: break;
    }

    // ------------------------------ idle: look for something to do ------------------------------
    const hs = Math.hypot(p.vx, p.vz);
    let fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    if (hs > 1.6) { fx = p.vx / hs; fz = p.vz / hs; }

    // air flip (double jump)
    if (!p.isGrounded && spaceJust && !this.flipUsed && p.airTime > 0.12 && this.cool <= 0) {
      this.flipUsed = true;
      this.flipT = 0.72;
      this.flipDir = S && !W ? -1 : 1;
      p.vy = Math.max(p.vy, 6.8);
      p.anim.setBase("jump", 1.0);
    }

    if (this.cool > 0) return false;

    const wantsFwd = W || hs > 2.4;
    if (!wantsFwd) { this.pushT = 0; return false; }

    const hit = cm.rayBox(pos.x, pos.z, fx, fz, 1.05, pos.y);
    if (hit && (hit.nx || hit.nz)) {
      const H = hit.top - pos.y;
      if (p.isGrounded) {
        if (H > 0.5 && H <= 1.45 && hit.dist < 0.95 && (hs > 2.8 || this.pushT > 0.28)) {
          this.startVault(hit, fx, fz, H, hs);
          return this.runVault(delta);
        }
        if (W && H > 1.45 && hit.dist < 0.85) {
          this.pushT += delta;
          if (this.pushT > 0.3) {
            this.pushT = 0;
            if (H <= 2.25) { this.startMantle(hit, fx, fz); return this.runMantle(delta); }
            this.startClimb(hit);
            return this.runClimb(delta, input, cm, W, S, A, D, false);
          }
        } else if (!(H > 0.5 && H <= 1.45)) this.pushT = 0;
        else this.pushT += delta;
      } else {
        // airborne: grab the ledge / wall we jumped into
        if (H > 0.6 && H <= 2.2 && p.vy < 5 && hit.dist < 0.95 && p.airTime > 0.08) {
          this.startMantle(hit, fx, fz);
          return this.runMantle(delta);
        }
        if (H > 2.2 && hit.dist < 0.85 && (W || input.isPressed("Space")) && p.airTime > 0.08) {
          this.startClimb(hit);
          return this.runClimb(delta, input, cm, W, S, A, D, false);
        }
      }
    } else this.pushT = 0;

    // wall-run: airborne, fast, tall wall right next to us
    if (!p.isGrounded && hs > 5.2 && W && p.airTime > 0.1 && this.wrCool <= 0 && p.vy > -6) {
      const rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
      for (const side of [1, -1]) {
        const w = cm.rayBox(pos.x, pos.z, rx * side, rz * side, 0.95, pos.y);
        if (w && (w.nx || w.nz) && w.top > pos.y + 2.6) {
          const tx = -w.nz, tz = w.nx;
          const sgn = Math.sign(tx * p.vx + tz * p.vz) || 1;
          this.m = { nx: w.nx, nz: w.nz, tx: tx * sgn, tz: tz * sgn, side, vy: Math.max(2.4, p.vy), jumpT: 0 };
          this.state = "wallrun";
          this.t = 0;
          return this.runWallrun(delta, input, cm, W, false);
        }
      }
    }
    return false;
  }

  endMove(applyFall = true) {
    const p = this.p;
    this.state = "none";
    this.m = null;
    this.t = 0;
    p.rigGroup.position.set(0, 0, 0);
    p.rigGroup.rotation.z = 0;
    p.isGrounded = false;
    p.airTime = 0.01;
    if (applyFall) p.vy = Math.min(p.vy, 0);
  }

  // ------------------------------------------ VAULT ------------------------------------------
  startVault(hit, fx, fz, H, hs) {
    const p = this.p, pos = p.mesh.position;
    const reach = hit.out + 0.85;
    const x1 = pos.x + fx * reach, z1 = pos.z + fz * reach;
    this.m = {
      x0: pos.x, z0: pos.z, y0: pos.y, x1, z1,
      y1: this.ground(x1, z1, pos.y + 0.6), H, dur: hs > 6 ? 0.5 : 0.66, fx, fz,
      spd: Math.max(hs, 4),
    };
    this.state = "vault";
    this.t = 0;
    p.heading = Math.atan2(-fx, -fz);
    p.inCover = false;
    p.isCrouching = false;
  }

  runVault(delta) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const u = Math.min(1, this.t / m.dur);
    const hu = smooth(0.12, 1, u);
    pos.x = L(m.x0, m.x1, hu);
    pos.z = L(m.z0, m.z1, hu);
    pos.y = L(m.y0, m.y1, u) + Math.sin(Math.PI * Math.pow(u, 0.75)) * (m.H + 0.42);
    this.drive(delta, {
      la: [1.55, 0, -0.25], ra: [1.55 - 0.5 * smooth(0.3, 0.6, u), 0, 0.25], le: 0.25, re: 0.25,
      ll: [1.95, 0, 0], lk: 2.1, rl: [1.05, 0, 0], rk: 1.6, sp: 0.5, hd: -0.12,
      rotZ: Math.sin(Math.PI * u) * 0.3,
    });
    if (u >= 1) {
      p.vx = m.fx * m.spd;
      p.vz = m.fz * m.spd;
      this.endMove(true);
      this.cool = 0.18;
    }
    return true;
  }

  // ------------------------------------------ MANTLE (ledge pull-up) ------------------------------------------
  startMantle(hit, fx, fz) {
    const p = this.p, pos = p.mesh.position;
    const inside = Math.min(0.9, (hit.out - hit.dist) * 0.5 + 0.35);
    this.m = {
      x0: pos.x, z0: pos.z, y0: pos.y,
      x1: pos.x + fx * (hit.dist + inside), z1: pos.z + fz * (hit.dist + inside), y1: hit.top,
      dur: 0.95, fx, fz,
    };
    this.state = "mantle";
    this.t = 0;
    p.heading = Math.atan2(-fx, -fz);
    p.vx = p.vz = 0;
  }

  runMantle(delta) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const u = Math.min(1, this.t / m.dur);
    const rise = smooth(0, 0.55, u);
    const fwd = smooth(0.5, 1, u);
    pos.y = L(m.y0, m.y1 - 0.04, rise) + (u > 0.5 ? (m.y1 - (m.y1 - 0.04)) * fwd : 0);
    pos.x = L(m.x0, m.x1, fwd);
    pos.z = L(m.z0, m.z1, fwd);
    const hang = 1 - smooth(0.4, 0.62, u);
    this.drive(delta, {
      la: [L(0.9, 3.0, hang), 0, -0.2 * hang], ra: [L(0.9, 3.0, hang), 0, 0.2 * hang],
      le: L(1.6, 0.2, hang), re: L(1.6, 0.2, hang),
      ll: [L(1.5, 0.2 + 0.25 * Math.sin(this.t * 10), hang), 0, 0], lk: L(1.8, 0.5, hang),
      rl: [L(0.3, -0.05, hang), 0, 0], rk: L(0.5, 0.4, hang),
      sp: L(0.55, 0.05, hang), hd: L(0.1, -0.35, hang),
    });
    if (u >= 1) {
      pos.y = m.y1;
      p.vx = m.fx * 2.5;
      p.vz = m.fz * 2.5;
      this.endMove(true);
      this.cool = 0.25;
    }
    return true;
  }

  // ------------------------------------------ CLIMB ------------------------------------------
  startClimb(hit) {
    const p = this.p, pos = p.mesh.position;
    this.m = { nx: hit.nx, nz: hit.nz };
    this.state = "climb";
    this.t = 0;
    this.cphase = 0;
    // snap to the wall face
    const dirx = -hit.nx, dirz = -hit.nz;
    pos.x += dirx * (hit.dist - 0.62);
    pos.z += dirz * (hit.dist - 0.62);
    p.heading = Math.atan2(hit.nx, hit.nz);
    p.vx = p.vz = 0;
    p.vy = 0;
    p.isCrouching = false;
  }

  runClimb(delta, input, cm, W, S, A, D, spaceJust) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const dirx = -m.nx, dirz = -m.nz;
    const hit = cm.rayBox(pos.x, pos.z, dirx, dirz, 1.4, pos.y);
    if (!hit || (!hit.nx && !hit.nz)) {
      this.endMove(true);
      this.cool = 0.3;
      return false;
    }
    this.prompt = "CLIMBING — W / hold Jump: up  •  Jump + Back: wall kick  •  C: drop";
    // reached the top? pull up
    if (hit.top - pos.y < 1.75) {
      this.startMantle(hit, dirx, dirz);
      return this.runMantle(delta);
    }
    if (p.justPressed(input, "KeyC") || p.justPressed(input, "KeyX")) {
      this.endMove(true);
      this.cool = 0.5;
      return false;
    }
    if (spaceJust && S) {
      // wall kick: push away with a back-flip
      p.vx = m.nx * 6.8;
      p.vz = m.nz * 6.8;
      p.vy = 9.2;
      p.heading = Math.atan2(-m.nx, -m.nz);
      this.state = "none";
      this.m = null;
      p.isGrounded = false;
      p.airTime = 0.2;
      this.flipUsed = false;
      this.flipT = 0.72;
      this.flipDir = -1;
      this.cool = 0.45;
      return false;
    }
    const up = W || input.isPressed("Space");
    const vyT = up ? 2.7 : S ? -3.2 : 0;
    // shimmy sideways (relative to the wall)
    const rx = m.nz, rz = -m.nx;
    const sh = (D ? 1 : 0) - (A ? 1 : 0);
    if (sh) {
      const nx = pos.x + rx * sh * 1.9 * delta, nz = pos.z + rz * sh * 1.9 * delta;
      const chk = cm.rayBox(nx, nz, dirx, dirz, 1.4, pos.y);
      if (chk && (chk.nx || chk.nz)) { pos.x = nx; pos.z = nz; }
    }
    // stay glued to the wall
    const h2 = cm.rayBox(pos.x, pos.z, dirx, dirz, 1.4, pos.y);
    if (h2) { pos.x += dirx * (h2.dist - 0.62); pos.z += dirz * (h2.dist - 0.62); }
    pos.y += vyT * delta;
    const gy = this.ground(pos.x, pos.z, pos.y);
    if (pos.y <= gy + 0.02 && vyT < 0) {
      pos.y = gy;
      this.endMove(true);
      p.isGrounded = true;
      this.cool = 0.3;
      return false;
    }
    this.cphase += delta * (Math.abs(vyT) > 0.1 ? 6.5 : 0) + (sh ? delta * 4 : 0);
    const ph = Math.sin(this.cphase);
    this.drive(delta, {
      la: [2.75 + 0.35 * ph, 0, -0.28], ra: [2.75 - 0.35 * ph, 0, 0.28], le: 0.35 + 0.45 * Math.max(0, -ph), re: 0.35 + 0.45 * Math.max(0, ph),
      ll: [0.5 + 0.55 * ph, 0, 0], lk: 1.15 - 0.5 * ph, rl: [0.5 - 0.55 * ph, 0, 0], rk: 1.15 + 0.5 * ph,
      sp: 0.12, hd: -0.35,
    });
    return true;
  }

  // ------------------------------------------ WALL RUN ------------------------------------------
  runWallrun(delta, input, cm, W, spaceJust) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const w = cm.rayBox(pos.x, pos.z, -m.nx, -m.nz, 1.2, pos.y);
    const gy = this.ground(pos.x, pos.z, pos.y);
    const done = !w || (!w.nx && !w.nz) || this.t > 1.25 || !W || pos.y <= gy + 0.05;
    if (spaceJust) {
      // wall jump
      p.vx = m.nx * 6.2 + m.tx * 5.2;
      p.vz = m.nz * 6.2 + m.tz * 5.2;
      p.vy = 9.0;
      p.heading = Math.atan2(-p.vx, -p.vz);
      this.endMove(false);
      this.flipUsed = false;
      this.cool = 0.3;
      this.wrCool = 0.7;
      return false;
    }
    if (done) {
      p.vx = m.tx * 7;
      p.vz = m.tz * 7;
      p.vy = Math.min(0, m.vy - 2.4 * this.t);
      this.endMove(false);
      this.wrCool = 0.7;
      return false;
    }
    pos.x += m.tx * 8.2 * delta;
    pos.z += m.tz * 8.2 * delta;
    pos.x += -m.nx * (w.dist - 0.62);
    pos.z += -m.nz * (w.dist - 0.62);
    const vy = m.vy - 2.9 * this.t;
    pos.y += vy * delta;
    p.heading = Math.atan2(-m.tx, -m.tz);
    const ph = Math.sin(this.t * 15);
    this.drive(delta, {
      la: [0.9 + 0.8 * ph, 0, -0.15], ra: [0.9 - 0.8 * ph, 0, 0.15], le: 1.1, re: 1.1,
      ll: [0.9 * ph, 0, 0], lk: 0.8 + 0.7 * Math.max(0, -ph), rl: [-0.9 * ph, 0, 0], rk: 0.8 + 0.7 * Math.max(0, ph),
      sp: 0.1, hd: 0, rotZ: -m.side * 0.5,
    });
    return true;
  }

  // ---- shared: run the animation controller, then override joints with the parkour pose ----
  drive(delta, pose) {
    const p = this.p;
    p.isGrounded = false;
    p.airTime = 0;
    p.mesh.rotation.y = p.heading;
    p.rigGroup.rotation.x = pose.rotX || 0;
    p.rigGroup.rotation.z = pose.rotZ || 0;
    p.anim.setBase("jump", 1.0);
    p.anim.update(delta);
    p.gunSocket.visible = false;
    this.applyPose(pose, delta, 1);
  }

  applyPose(P, delta, w = 1) {
    const r = this.p.rig;
    const k = (1 - Math.exp(-22 * delta)) * w;
    const J = (j, x, y, z) => {
      j.rotation.x += (x - j.rotation.x) * k;
      j.rotation.y += (y - j.rotation.y) * k;
      j.rotation.z += (z - j.rotation.z) * k;
    };
    r.leftArm.rotation.order = "YXZ";
    r.rightArm.rotation.order = "YXZ";
    J(r.leftArm, ...P.la);
    J(r.rightArm, ...P.ra);
    J(r.lElbow, P.le, 0, 0);
    J(r.rElbow, P.re, 0, 0);
    J(r.leftLeg, ...P.ll);
    J(r.rightLeg, ...P.rl);
    J(r.lKnee, P.lk, 0, 0);
    J(r.rKnee, P.rk, 0, 0);
    J(r.spine, P.sp, 0, 0);
    J(r.head, P.hd, 0, 0);
  }

  // ---- after the normal animation pass: tucked front / back flip while airborne ----
  applyAirPose(delta) {
    const p = this.p;
    if (this.flipT <= 0 || p.isGrounded || this.active) {
      if (this.flipT > 0 && p.isGrounded) this.onLand();
      return;
    }
    this.flipT = Math.max(0, this.flipT - delta);
    const u = 1 - this.flipT / 0.72;
    const th = -this.flipDir * Math.PI * 2 * smooth(0, 1, u);
    const c = 0.95;
    p.rigGroup.rotation.x = th;
    p.rigGroup.position.set(0, c * (1 - Math.cos(th)), -c * Math.sin(th));
    const tuck = Math.sin(Math.PI * Math.min(1, u * 1.1));
    this.applyPose({
      la: [L(0.3, 1.35, tuck), 0, -0.1], ra: [L(0.3, 1.35, tuck), 0, 0.1], le: 1.5 * tuck, re: 1.5 * tuck,
      ll: [L(0.1, 1.9, tuck), 0, 0], rl: [L(0.1, 1.9, tuck), 0, 0], lk: 2.2 * tuck, rk: 2.2 * tuck,
      sp: 0.4 * tuck, hd: 0.2 * tuck,
    }, delta, 1);
    if (this.flipT <= 0) {
      p.rigGroup.position.set(0, 0, 0);
    }
  }
}
