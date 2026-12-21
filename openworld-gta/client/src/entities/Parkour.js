import * as THREE from "three";
import { animLibrary } from "../animation/AnimationClips";
if (import.meta.env?.DEV) window.__ANIMLIB__ = animLibrary;

// =====================================================================================
//  PARKOUR — vault, ledge mantle, free wall-climb, wall-run + wall-jump, air flips.
//  Works on the walkable-top colliders ("top" / "minY") produced by the chunk builders:
//  rooftops, crates, scaffolds, walls, rock ledges ...
//  The module either drives the player for a frame (vault / mantle / climb / wall-run)
//  or only adds an air-flip pose on top of the normal physics.
// =====================================================================================

const L = THREE.MathUtils.lerp;
const _t = new THREE.Vector3(), _d = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qs = new THREE.Quaternion();
const _down = new THREE.Vector3(0, -1, 0), _ax = new THREE.Vector3(1, 0, 0);

// analytic two-bone IK for an arm (elbow bulges back) or a leg (knee bulges forward); target in world space
function limbIK(root, mid, tx, ty, tz, l1, l2, isLeg, w) {
  if (!root || !mid || w <= 0.01) return;
  const parent = root.parent;
  parent.updateWorldMatrix(true, false);
  _t.set(tx, ty, tz);
  parent.worldToLocal(_t);
  _d.copy(_t).sub(root.position);
  let dist = _d.length();
  if (dist < 0.05) return;
  dist = Math.min((l1 + l2) * 0.985, Math.max(Math.abs(l1 - l2) + 0.04, dist));
  _d.normalize();
  const alpha = Math.acos(THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1));
  const beta = Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2), -1, 1));
  _q1.setFromUnitVectors(_down, _d);
  _q2.setFromAxisAngle(_ax, isLeg ? alpha : -alpha);
  _qs.copy(_q1).multiply(_q2);
  const flex = isLeg ? -(Math.PI - beta) : Math.PI - beta;
  root.quaternion.slerp(_qs, w);
  mid.rotation.x += (flex - mid.rotation.x) * w;
  mid.rotation.y *= 1 - w;
  mid.rotation.z *= 1 - w;
}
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
    this.contacts = null;
    this.ikTail = null; // last IK targets, faded out after a move ends
    this.ikTailW = 0;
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
      case "slide": return this.runSlide(delta, input, cm);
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

    // slide: sprint + crouch
    const cDown = input.isPressed("KeyC") || input.isPressed("ControlLeft");
    const cEdge = cDown && !this.cWas;
    this.cWas = cDown;
    if (p.isGrounded && hs > 5.2 && this.cool <= 0 && cEdge) {
      this.state = "slide";
      this.t = 0;
      this.m = { fx, fz, sp: Math.min(10.5, hs * 1.12) };
      p.heading = Math.atan2(-fx, -fz);
      p.isCrouching = false;
      return this.runSlide(delta, input, cm);
    }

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
      y1: this.ground(x1, z1, pos.y + 0.6), H, dur: hs > 6 ? 0.52 : 0.66, fx, fz,
      spd: Math.max(hs, 4), edge: hit.dist, depth: hit.out - hit.dist,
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
    const hu = smooth(0.1, 1, u);
    pos.x = L(m.x0, m.x1, hu);
    pos.z = L(m.z0, m.z1, hu);
    pos.y = L(m.y0, m.y1, u) + Math.sin(Math.PI * Math.pow(u, 0.75)) * (m.H + 0.4);
    // both hands plant on the obstacle top while the hips swing over
    const w = smooth(0.08, 0.22, u) * (1 - smooth(0.5, 0.64, u));
    const rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
    const hx = m.x0 + m.fx * (m.edge + Math.min(0.35, m.depth * 0.4)), hz = m.z0 + m.fz * (m.edge + Math.min(0.35, m.depth * 0.4));
    const ik = [];
    for (const s of [-1, 1]) ik.push({ arm: true, side: s, x: hx + rx * 0.2 * s, y: m.y0 + m.H + 0.03, z: hz + rz * 0.2 * s, w });
    this.drive(delta, { clip: "pk_vault", time: u * 0.56, speed: 0, rotZ: Math.sin(Math.PI * u) * 0.18, ik });
    if (u >= 1) {
      p.vx = m.fx * m.spd;
      p.vz = m.fz * m.spd;
      this.endMove(true);
      this.cool = 0.18;
    }
    return true;
  }

  // ------------------------------------------ SLIDE ------------------------------------------
  runSlide(delta, input, cm) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const dur = 0.85, u = Math.min(1, this.t / dur);
    const sp = m.sp * Math.pow(1 - u, 0.8) + 1.5;
    const nx = pos.x + m.fx * sp * delta, nz = pos.z + m.fz * sp * delta;
    const gy = this.ground(nx, nz, pos.y);
    if (gy < pos.y - 0.7) { this.endMove(true); return false; } // slid off an edge
    pos.x = nx; pos.z = nz; pos.y = gy;
    p.isGrounded = true;
    p.vx = m.fx * sp; p.vz = m.fz * sp;
    this.prompt = "";
    const w = smooth(0, 0.18, u) * (1 - smooth(0.78, 1, u));
    this.drive(delta, { clip: "pk_slide", speed: 1, rotX: 0, ik: [] });
    p.isGrounded = true;
    p.airTime = 0;
    if (u >= 1 || p.justPressed(input, "Space")) {
      p.vx = m.fx * 5.5; p.vz = m.fz * 5.5;
      this.state = "none"; this.m = null; this.t = 0;
      p.isGrounded = true;
      this.cool = 0.25;
      if (w < 0) return false;
    }
    return true;
  }

  // ------------------------------------------ MANTLE (ledge pull-up) ------------------------------------------
  startMantle(hit, fx, fz) {
    const p = this.p, pos = p.mesh.position;
    const inside = Math.min(0.9, (hit.out - hit.dist) * 0.5 + 0.35);
    const hang = hit.top - 1.68;
    this.m = {
      x0: pos.x, z0: pos.z, y0: pos.y, yh: Math.max(pos.y, hang),
      x1: pos.x + fx * (hit.dist + inside), z1: pos.z + fz * (hit.dist + inside), y1: hit.top,
      ex: pos.x + fx * hit.dist, ez: pos.z + fz * hit.dist,
      dur: 1.0, fx, fz,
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
    // 0-.2 reach to hang height, .2-.6 pull up the wall, .6-1 knee over + stand + step out
    const a = smooth(0, 0.2, u), b = smooth(0.2, 0.62, u), c = smooth(0.58, 1, u);
    const yMid = m.y1 - 0.5;
    pos.y = u < 0.2 ? L(m.y0, m.yh, a) : u < 0.62 ? L(m.yh, Math.max(m.yh, yMid), b) : L(Math.max(m.yh, yMid), m.y1, c);
    pos.x = L(m.x0, m.x1, smooth(0.55, 1, u));
    pos.z = L(m.z0, m.z1, smooth(0.55, 1, u));
    // hands: on the ledge edge, then pushing on the top surface just behind it
    const onTop = smooth(0.45, 0.6, u);
    const w = smooth(0.0, 0.1, u) * (1 - smooth(0.62, 0.78, u));
    const rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
    const ik = [];
    for (const s of [-1, 1]) {
      ik.push({ arm: true, side: s, x: m.ex + m.fx * 0.3 * onTop + rx * 0.24 * s, y: m.y1 + 0.02, z: m.ez + m.fz * 0.3 * onTop + rz * 0.24 * s, w });
    }
    const body = 1 - smooth(0.55, 1, u);
    this.drive(delta, { clip: "pk_mantle", time: u, speed: 0, rigZ: -0.3 * body, ik });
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
    const dirx = -hit.nx, dirz = -hit.nz;
    pos.x += dirx * (hit.dist - 0.62);
    pos.z += dirz * (hit.dist - 0.62);
    p.heading = Math.atan2(hit.nx, hit.nz);
    p.vx = p.vz = 0;
    p.vy = 0;
    p.isCrouching = false;
    // contact points (world heights) of hands / feet: they stay planted until the body moves out of reach
    this.contacts = { hl: pos.y + 1.75, hr: pos.y + 1.95, fl: pos.y + 0.2, fr: pos.y + 0.45 };
    this.cdisp = { ...this.contacts };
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
    this.prompt = "CLIMBING — W: up  •  A/D: shimmy  •  Jump: leap to next hold  •  Jump + Back: wall kick  •  C: drop";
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
    const rx = m.nz, rz = -m.nx;
    if (spaceJust && !S && !(m.leap > 0)) {
      // ledge leap: spring up (or across with A / D) to the next handhold
      const lat = (D ? 1 : 0) - (A ? 1 : 0);
      m.leap = 0.0001;
      m.lx = lat * 1.9;
      m.ly = lat ? 0.35 : 1.7;
      m.lx0 = 0; m.ly0 = 0;
    }
    let sh = (D ? 1 : 0) - (A ? 1 : 0);
    let vyT = (W || input.isPressed("Space")) ? 2.5 : S ? -3.0 : 0;
    let leapW = 1;
    if (m.leap > 0) {
      m.leap += delta;
      const lu = Math.min(1, m.leap / 0.42), e = lu * lu * (3 - 2 * lu);
      const nxl = m.lx * e, nyl = m.ly * e + Math.sin(Math.PI * lu) * 0.28;
      const dxl = nxl - m.lx0, dyl = nyl - m.ly0;
      m.lx0 = nxl; m.ly0 = nyl;
      const px = pos.x + rx * dxl, pz = pos.z + rz * dxl;
      const chk = cm.rayBox(px, pz, dirx, dirz, 1.4, pos.y + dyl);
      if (chk && (chk.nx || chk.nz)) { pos.x = px; pos.z = pz; pos.y += dyl; }
      vyT = 0; sh = 0;
      leapW = 1 - Math.sin(Math.PI * Math.min(1, lu * 1.15)) * 0.85;
      if (lu >= 1) {
        m.leap = 0;
        const Cc = this.contacts; // regrip fresh holds
        Cc.hl = pos.y + 1.8; Cc.hr = pos.y + 2.0; Cc.fl = pos.y + 0.25; Cc.fr = pos.y + 0.5;
      }
    }
    if (sh) {
      const nx = pos.x + rx * sh * 1.7 * delta, nz = pos.z + rz * sh * 1.7 * delta;
      const chk = cm.rayBox(nx, nz, dirx, dirz, 1.4, pos.y);
      if (chk && (chk.nx || chk.nz)) { pos.x = nx; pos.z = nz; }
    }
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

    // ---- limb contacts: re-grip a hand / foot only when it falls out of comfortable reach ----
    const C = this.contacts, Dd = this.cdisp, y = pos.y;
    const step = (key, lo, hi, upT, dnT) => {
      const rel = C[key] - y;
      if (rel < lo) C[key] = y + upT;
      else if (rel > hi) C[key] = y + dnT;
    };
    step("hl", 1.4, 2.02, 1.95, 1.55);
    step("hr", 1.5, 2.05, 2.0, 1.7);
    step("fl", -0.02, 0.62, 0.5, 0.06);
    step("fr", 0.12, 0.7, 0.55, 0.12);
    const k = 1 - Math.exp(-16 * delta);
    for (const key in C) Dd[key] += (C[key] - Dd[key]) * k;

    const moving = Math.abs(vyT) > 0.1 || sh || m.leap > 0;
    this.cphase += delta * (moving ? 1.0 : 0);
    const wx = pos.x + dirx * 0.55, wz = pos.z + dirz * 0.55; // wall face
    const lat = (s, o) => [wx + rx * o * s, wz + rz * o * s];
    const [hlx, hlz] = lat(-1, 0.22), [hrx, hrz] = lat(1, 0.22), [flx, flz] = lat(-1, 0.14), [frx, frz] = lat(1, 0.14);
    const ik = [
      { arm: true, side: -1, x: hlx, y: Dd.hl, z: hlz, w: leapW },
      { arm: true, side: 1, x: hrx, y: Dd.hr, z: hrz, w: leapW },
      { arm: false, side: -1, x: flx + dirx * 0.04, y: Dd.fl, z: flz + dirz * 0.04, w: 0.95 * leapW },
      { arm: false, side: 1, x: frx + dirx * 0.04, y: Dd.fr, z: frz + dirz * 0.04, w: 0.95 * leapW },
    ];
    // torso sway follows whichever limb just re-gripped (clip phase advances with progress)
    const spd = moving ? (Math.abs(vyT) / 2.5) * 0.9 + (sh ? 0.4 : 0) : 0;
    this.drive(delta, { clip: moving ? "pk_climb" : "pk_hang", speed: spd || 1, rigZ: -0.3, ik });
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
    // feet run up the wall surface (treadmill strides in body space), inner hand skims the wall
    const dx = -m.nx, dz = -m.nz, ph = this.t * 2.0;
    const ik = [];
    for (let f = 0; f < 2; f++) {
      const u = (ph + f * 0.5) % 1;
      let sOff, lift;
      if (u < 0.55) { sOff = 0.42 - 0.84 * (u / 0.55); lift = 0; }
      else { const v = (u - 0.55) / 0.45; sOff = -0.42 + 0.84 * v; lift = Math.sin(Math.PI * v); }
      ik.push({ arm: false, side: f === 0 ? -1 : 1, x: pos.x + dx * (0.6 - 0.14 * lift) + m.tx * sOff, y: pos.y + 0.16 + 0.3 * lift, z: pos.z + dz * (0.6 - 0.14 * lift) + m.tz * sOff, w: 0.97 });
    }
    ik.push({ arm: true, side: m.side, x: pos.x + dx * 0.75 + m.tx * 0.3, y: pos.y + 1.0, z: pos.z + dz * 0.75 + m.tz * 0.3, w: 0.85 });
    this.drive(delta, { clip: m.side > 0 ? "pk_wallrun_r" : "pk_wallrun_l", speed: 1, rotZ: m.side * 0.22, rigX: m.side * 0.03, ik });
    return true;
  }

  // ---- shared: crossfade to the clip, drive its time, offset the rig, then plant limbs with IK ----
  drive(delta, o) {
    const p = this.p, rg = p.rigGroup, a = p.anim;
    p.isGrounded = false;
    p.airTime = 0;
    p.mesh.rotation.y = p.heading;
    const base = a.layers.base;
    if (base.clipId !== o.clip) a.setBase(o.clip, o.speed ?? 0);
    base.speed = o.speed ?? 0;
    base.playing = true;
    if (o.time !== undefined) base.time = o.time;
    a.update(delta);
    const k = 1 - Math.exp(-14 * delta);
    rg.position.x += ((o.rigX || 0) - rg.position.x) * k;
    rg.position.y += ((o.rigY || 0) - rg.position.y) * k;
    rg.position.z += ((o.rigZ || 0) - rg.position.z) * k;
    rg.rotation.x += ((o.rotX || 0) - rg.rotation.x) * k;
    rg.rotation.z += ((o.rotZ || 0) - rg.rotation.z) * k;
    p.gunSocket.visible = false;
    this.applyIK(o.ik, 1);
    this.ikTail = o.ik && o.ik.length ? o.ik : null;
    this.ikTailW = 1;
  }

  applyIK(list, scale) {
    if (!list || !list.length) return;
    const r = this.p.rig;
    this.p.mesh.updateWorldMatrix(true, true);
    for (const e of list) {
      const w = e.w * scale;
      if (e.arm) limbIK(e.side < 0 ? r.leftArm : r.rightArm, e.side < 0 ? r.lElbow : r.rElbow, e.x, e.y, e.z, 0.285, 0.3, false, w);
      else limbIK(e.side < 0 ? r.leftLeg : r.rightLeg, e.side < 0 ? r.lKnee : r.rKnee, e.x, e.y, e.z, 0.39, 0.4, true, w);
    }
  }

  // ---- after the normal animation pass: fade the IK out, ease the rig offsets home, tuck flips ----
  applyAirPose(delta) {
    const p = this.p, rg = p.rigGroup;
    if (this.active) return;
    if (this.ikTail && this.ikTailW > 0.01) {
      this.ikTailW = Math.max(0, this.ikTailW - delta / 0.16);
      this.applyIK(this.ikTail, this.ikTailW * this.ikTailW);
    }
    if (this.flipT <= 0 || p.isGrounded) {
      if (this.flipT > 0 && p.isGrounded) this.onLand();
      const k = 1 - Math.exp(-12 * delta);
      rg.position.x *= 1 - k; rg.position.y *= 1 - k; rg.position.z *= 1 - k;
      rg.rotation.z *= 1 - k;
      if (this.flipT <= 0) rg.rotation.x *= 1 - k;
      return;
    }
    this.flipT = Math.max(0, this.flipT - delta);
    const u = 1 - this.flipT / 0.72;
    const th = -this.flipDir * Math.PI * 2 * smooth(0, 1, u);
    const c = 0.95;
    rg.rotation.x = th;
    rg.position.set(0, c * (1 - Math.cos(th)), -c * Math.sin(th));
    // tuck pose from the flip clip, layered over the airborne animation
    const clip = animLibrary.getClip("pk_flip");
    const pose = p.anim.layerPose;
    p.anim.sampleClip(clip, Math.min(1, u), pose);
    const wgt = 0.92;
    const r = p.rig;
    const J = (j, v) => { j.rotation.x = L(j.rotation.x, v[0], wgt); j.rotation.y = L(j.rotation.y, v[1], wgt); j.rotation.z = L(j.rotation.z, v[2], wgt); };
    J(r.leftArm, pose.leftArm); J(r.rightArm, pose.rightArm);
    r.lElbow.rotation.x = L(r.lElbow.rotation.x, pose.lElbow[0], wgt); r.rElbow.rotation.x = L(r.rElbow.rotation.x, pose.rElbow[0], wgt);
    J(r.leftLeg, pose.leftLeg); J(r.rightLeg, pose.rightLeg);
    r.lKnee.rotation.x = L(r.lKnee.rotation.x, pose.lKnee[0], wgt); r.rKnee.rotation.x = L(r.rKnee.rotation.x, pose.rKnee[0], wgt);
    J(r.spine, pose.spine); J(r.head, pose.head);
    p.gunSocket.visible = false;
    if (this.flipT <= 0) { rg.position.set(0, 0, 0); rg.rotation.x = 0; }
  }
}
