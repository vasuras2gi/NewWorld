import * as THREE from "three";
import { animLibrary } from "../animation/AnimationClips";
if (import.meta.env?.DEV) window.__ANIMLIB__ = animLibrary;

// =====================================================================================
//  PARKOUR — vaults (hurdle, one-hand, kong, dash, reverse, step), precision jump, two ways up a ledge,
//  run up a wall, free wall-climb, wall-run + wall-jump, flips (tuck, layout, side, full twist), long jump, long fall.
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

const HANG = 1.8, OUT = 0.55; // a hanging man's soles are this far under the edge, his middle this far out from it
const MONK_PITCH = -1.15; // how far forward he is tipped when his hands touch down
const COM = 0.95; // centre of mass above the feet: whole-body turns go round it
const FLIPS = { tuck: "pk_flip", layout: "pk_layout" };
const bump = (a, b, c, d, u) => smooth(a, b, u) * (1 - smooth(c, d, u));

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
    this.flipKind = "tuck";
    this.turn = {}; // which variation came last, per kind of move
    this.leapT = 0;
    this.fallT = 0;
    this.prompt = "";
    this.m = null; // active move data
    this.cphase = 0;
    this.wrCool = 0;
    this.ikTail = null; // last IK targets, faded out after a move ends
    this.ikTailW = 0;
  }

  get active() {
    return this.state !== "none";
  }

  // on a scripted path over an obstacle: wall push-out must leave him alone
  get crossing() {
    return this.state === "vault" || this.state === "mantle" || !!this.m?.mv || this.p.cover?.outT > 0;
  }

  reset() {
    this.state = "none";
    this.m = null;
    this.flipT = this.leapT = this.fallT = 0;
    this.monk = null;
    this.p.rigGroup.position.set(0, 0, 0);
    this.p.rigGroup.rotation.y = 0;
  }

  /** Same situation, another way over it each time. */
  next(kind, list) {
    const i = (this.turn[kind] ?? Math.floor(Math.random() * list.length) - 1) + 1;
    this.turn[kind] = i;
    return list[i % list.length];
  }

  onLand(fell = false) {
    const mk = this.monk, p = this.p;
    this.monk = null;
    if (mk && fell && mk.u > 0.3 && p.lastLandImpact < 26) { // down on his hands, like a langur
      const sp = Math.max(6.5, Math.min(9, mk.sp * 0.8)), pos = p.mesh.position;
      this.state = "monkland";
      this.t = 0;
      this.m = { fx: mk.fx, fz: mk.fz, sp, hx: pos.x + mk.fx * 0.85, hz: pos.z + mk.fz * 0.85 };
      p.lastLandImpact = 0;
    }
    this.flipUsed = false;
    this.leapT = this.fallT = 0;
    if (this.flipT > 0) {
      this.flipT = 0;
      this.p.rigGroup.rotation.y = 0;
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
    const drop = input.isPressed("KeyC") || input.isPressed("KeyX"); // Player has already used up justPressed for these keys
    this.dropJust = drop && !this.dropWas;
    this.dropWas = drop;
    this.jumpJust = spaceJust;
    this.quick = input.isPressed("ShiftLeft");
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

    if (p.isGrounded || this.state !== "none") this.monk = null;
    if (p.isGrounded) {
      this.flipUsed = false;
    }

    switch (this.state) {
      case "slide": return this.runSlide(delta, input, cm);
      case "monkland": return this.runMonkeyLand(delta, cm);
      case "vault": return this.runVault(delta);
      case "mantle": return this.runMantle(delta);
      case "climb": return this.runClimb(delta, input, cm, W, S, A, D, spaceJust);
      case "wallup": return this.runWallup(delta, input, cm, W, S, A, D);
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
      const back = S && !W, kind = back ? this.next("back", ["tuck", "layout"]) : hs < 1.5 ? this.next("still", ["tuck", "layout"]) : this.next("front", ["tuck", "layout", "monkey"]);
      this.flipDir = back ? -1 : 1;
      this.leapT = 0;
      if (kind === "monkey") {
        this.monk = { fx, fz, sp: Math.max(hs, Math.min(13.5, hs * 1.12 + 2.6), 8.5), u: 0, t: 0 };
        p.vy = Math.max(p.vy, 7.6);
      } else {
        this.flipT = 0.72;
        this.flipKind = kind;
        p.vy = Math.max(p.vy, 6.8);
      }
      p.anim.setBase("jump", 1.0);
    }
    if (this.monk) { // the bound carries him on, whatever the keys say
      const k = this.monk;
      p.vx = k.fx * k.sp; p.vz = k.fz * k.sp;
      p.heading = Math.atan2(-k.fx, -k.fz);
    }

    if (!p.isGrounded && p.airTime < 0.1 && p.vy > 5 && hs > 7 && this.flipT <= 0) this.leapT = 0.75; // a jump out of a sprint

    if (this.cool > 0) return false;

    const wantsFwd = W || hs > 2.4;
    if (!wantsFwd) { this.pushT = 0; return false; }

    const hit = cm.rayBox(pos.x, pos.z, fx, fz, 1.05, pos.y);
    if (hit && (hit.nx || hit.nz)) {
      const H = hit.top - pos.y;
      if (p.isGrounded) {
        if (H > 0.5 && H <= 1.45 && hit.dist < 0.95 && (hs > 2.8 || this.pushT > 0.28)) {
          if (this.startVault(hit, fx, fz, H, hs)) return this.runVault(delta);
          return false;
        }
        if (W && H > 1.9 && hit.dist < 1.0 && p.sprintingNow && hs > 6.5 && -(fx * hit.nx + fz * hit.nz) > 0.8) { // full speed at a wall: two steps up it
          this.startWallup(hit);
          return this.runWallup(delta, input, cm, W, S, A, D);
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
    p.rigGroup.rotation.y = 0;
    p.isGrounded = false;
    p.airTime = 0.01;
    if (applyFall) p.vy = Math.min(p.vy, 0);
  }

  // ------------------------------------------ VAULT ------------------------------------------
  startVault(hit, fx, fz, H, hs) {
    const p = this.p, pos = p.mesh.position;
    const far = p._cm.rayBox(pos.x, pos.z, fx, fz, 3.4, pos.y); // the search ray is short: measure the real depth
    const depth = (far && far.box === hit.box ? far.out : hit.out) - hit.dist, sp = Math.max(hs, 3.6);
    // low and thin at a run: hurdle it; fast: one hand and the legs swing past; slow: both hands and climb through
    const fast = hs > 4.6, hop = depth < 1.3 && animLibrary.getClip("hurdle")?.dense;
    const kind = depth > 1.7 ? (fast && H < 1.2 ? this.next("onto", ["precision", "onto"]) : "onto")
      : !fast || depth >= 1.6 ? this.next("slow", ["step", "both"])
      : H < 0.72 && hop ? "hurdle"
      : this.next("vault", H < 0.95 && hop ? ["speed", "hurdle", "kong", "dash"] : ["kong", "speed", "dash", "reverse"]);
    const onto = kind === "onto" || kind === "precision";
    this.vside = -(this.vside || 1);
    const reach = onto ? hit.dist + 0.8 : hit.dist + depth + (kind === "hurdle" ? 1.1 : 0.85);
    let x1 = pos.x + fx * reach, z1 = pos.z + fz * reach;
    if (!onto) { // something else stands right behind it: land in front of that
      const w = p._cm.resolveCollision(x1, z1, 0.45, pos.y);
      if (w.hit) { x1 = w.x; z1 = w.z; }
    }
    // the roof edge: only a sprint takes him over it, and then he goes over at this height and falls
    const under = onto ? hit.top : this.ground(x1, z1, pos.y + 0.6);
    const drop = !onto && under < pos.y - 1.2;
    if (drop && !(p.sprintingNow && hs > 7)) return false; // an ordinary run (5.8) is stopped by the parapet
    this.m = {
      x0: pos.x, z0: pos.z, y0: pos.y, x1, z1,
      y1: drop ? pos.y : under, drop, H, dur: THREE.MathUtils.clamp(reach / (sp * (kind === "onto" ? 0.5 : kind === "precision" ? 0.62 : kind === "both" || kind === "step" ? 0.72 : kind === "reverse" ? 0.78 : 0.9)), 0.42, 1), fx, fz,
      spd: sp, edge: hit.dist, depth, kind, side: this.vside,
    };
    this.state = "vault";
    this.t = 0;
    p.heading = Math.atan2(-fx, -fz);
    p.inCover = false;
    p.isCrouching = false;
    return true;
  }

  runVault(delta) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const u = Math.min(1, this.t / m.dur);
    // the run carries straight through the move: only a hand-over-hand vault slows down on top
    const hu = m.kind === "both" ? u + 0.055 * Math.sin(2 * Math.PI * u) : u;
    pos.x = L(m.x0, m.x1, hu);
    pos.z = L(m.z0, m.z1, hu);
    // apex over the middle of the obstacle
    const mid = THREE.MathUtils.clamp((m.edge + m.depth / 2) / Math.hypot(m.x1 - m.x0, m.z1 - m.z0), 0.3, 0.7);
    const arc = Math.sin(Math.PI * Math.pow(u, Math.log(0.5) / Math.log(mid)));
    const base = L(m.y0, m.y1, u);
    if (m.kind === "hurdle") {
      pos.y = base + arc * Math.max(0.1, m.H - 0.42);
      this.drive(delta, { clip: "hurdle", time: u * 0.8, speed: 0, ik: [] });
    } else if (m.kind === "precision") {
      pos.y = base + (smooth(0.04, 0.55, u) - u) * m.H + 0.22 * Math.sin(Math.PI * Math.min(1, u / 0.6));
      this.drive(delta, { clip: "pk_precision", time: u * 0.8, speed: 0, ik: [] });
    } else if (m.kind === "kong" || m.kind === "dash" || m.kind === "reverse" || m.kind === "step") {
      const kd = m.kind, sd = m.side, rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
      pos.y = base + arc * Math.max(0.14, m.H - { kong: 0.08, dash: 0.08, reverse: 0.12, step: 0.26 }[kd]);
      const inn = m.edge + Math.min(kd === "dash" ? 0.45 : 0.35, m.depth * 0.5), hx = m.x0 + m.fx * inn, hz = m.z0 + m.fz * inn, top = m.y0 + m.H;
      const put = (arm, s, o, y, w) => ({ arm, side: s, x: hx + rx * o * s, y: top + y, z: hz + rz * o * s, w });
      if (kd === "kong") {
        const w = bump(0.12, 0.24, 0.5, 0.62, u);
        this.drive(delta, { clip: "pk_kong", time: u * 0.56, speed: 0, rotX: -0.95 * bump(0.02, 0.24, 0.38, 0.72, u), com: true, ik: [put(true, -1, 0.21, 0.03, w), put(true, 1, 0.21, 0.03, w)] });
      } else if (kd === "dash") {
        const w = bump(0.4, 0.5, 0.64, 0.74, u);
        this.drive(delta, { clip: "pk_dash", time: u * 0.56, speed: 0, rotX: 0.42 * bump(0.05, 0.3, 0.5, 0.8, u), com: true, ik: [put(true, -1, 0.26, 0.03, w), put(true, 1, 0.26, 0.03, w)] });
      } else if (kd === "reverse") {
        const yaw = -sd * Math.PI * 2 * smooth(0.1, 0.92, u), w = bump(0.2, 0.32, 0.5, 0.62, u) * 0.9;
        // the hand that faces the obstacle changes as he turns: the leading one plants
        this.drive(delta, { clip: "pk_reverse", time: u * 0.62, speed: 0, rotY: yaw, rotX: 0.1 * bump(0.1, 0.3, 0.6, 0.85, u), com: true, ik: [{ arm: true, side: sd, x: hx, y: top + 0.03, z: hz, w }] });
      } else {
        const foot = put(false, -sd, 0.13, 0.09, bump(0.16, 0.3, 0.56, 0.7, u)), hand = put(true, sd, 0.3, 0.03, bump(0.1, 0.22, 0.5, 0.64, u));
        this.drive(delta, { clip: sd > 0 ? "pk_step_r" : "pk_step_l", time: u * 0.7, speed: 0, rotZ: -sd * 0.1 * Math.sin(Math.PI * u), ik: [foot, hand] });
      }
    } else {
      const one = m.kind === "speed", sd = m.side;
      pos.y = base + (m.kind === "onto" ? (smooth(0.05, 0.7, u) - u) * m.H + 0.12 * Math.sin(Math.PI * u) : arc * Math.max(0.12, m.H - (one ? 0.58 : 0.36))); // hips just clear the top, so the arm really carries them
      // the planted hand stays on the top while the hips pass it
      const w = smooth(0.06, 0.2, u) * (1 - smooth(0.52, 0.7, u));
      const rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
      const inn = m.edge + Math.min(0.35, m.depth * 0.45);
      const hx = m.x0 + m.fx * inn, hz = m.z0 + m.fz * inn;
      const ik = [];
      for (const s of [-1, 1]) {
        if (one && s !== sd) continue;
        const o = (one ? 0.36 : 0.2) * s;
        ik.push({ arm: true, side: s, x: hx + rx * o, y: m.y0 + m.H + 0.03, z: hz + rz * o, w });
      }
      const tilt = Math.sin(Math.PI * Math.min(1, u * 1.1));
      this.drive(delta, { clip: one ? (sd > 0 ? "pk_svault_r" : "pk_svault_l") : "pk_vault", time: u * 0.56, speed: 0, rotZ: one ? -sd * tilt * 0.34 : tilt * 0.18, ik });
    }
    if (u >= 1) {
      p.vx = m.fx * m.spd;
      p.vz = m.fz * m.spd;
      this.endMove(true);
      if (m.kind === "onto") { p.vx *= 0.6; p.vz *= 0.6; }
      if (m.kind === "precision") { p.vx *= 0.8; p.vz *= 0.8; }
      if (m.drop) p.vy = 0;
      p.anim.setBase(m.drop ? "jump" : m.spd > 6 ? "run" : "jog", 1);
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
    if (u >= 1 || this.jumpJust) {
      p.vx = m.fx * 5.5; p.vz = m.fz * 5.5;
      this.state = "none"; this.m = null; this.t = 0;
      p.isGrounded = true;
      this.cool = 0.25;
      if (w < 0) return false;
    }
    return true;
  }

  // ------------------------------------------ MONKEY LANDING ------------------------------------------
  runMonkeyLand(delta, cm) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const u = Math.min(1, this.t / 0.46), sp = m.sp;
    let nx = pos.x + m.fx * sp * delta, nz = pos.z + m.fz * sp * delta;
    const w = cm.resolveCollision(nx, nz, 0.4, pos.y);
    if (w.hit) { nx = w.x; nz = w.z; }
    const gy = this.ground(nx, nz, pos.y);
    if (gy < pos.y - 0.7) { this.endMove(true); p.vx = m.fx * sp; p.vz = m.fz * sp; return false; } // over an edge
    pos.x = nx; pos.z = nz; pos.y = gy;
    p.vx = m.fx * sp; p.vz = m.fz * sp;
    const rx = -m.fz, rz = m.fx, ik = [], hw = 1 - smooth(0.24, 0.4, u), fw = smooth(0.2, 0.32, u) * (1 - smooth(0.5, 0.66, u));
    for (const s of [-1, 1]) { // the hands stay where they came down, the feet come down past them
      const hx = m.hx + rx * 0.2 * s + m.fx * 0.06 * s, hz = m.hz + rz * 0.2 * s + m.fz * 0.06 * s;
      ik.push({ arm: true, side: s, x: hx, y: gy + 0.05, z: hz, w: hw });
      const f = 1.35 + 0.16 * s, x = m.hx + m.fx * f + rx * 0.27 * s, z = m.hz + m.fz * f + rz * 0.27 * s;
      ik.push({ arm: false, side: s, x, y: gy + 0.07, z, w: fw });
    }
    const a = MONK_PITCH * (1 - smooth(0.12, 0.8, u)), low = 0.44 * (1 - smooth(0.35, 0.85, u));
    const rg = p.rigGroup, y = COM * (1 - Math.cos(a)) - low, z = -COM * Math.sin(a);
    rg.rotation.set(a, 0, 0); rg.position.set(0, y, z); // straight on from the air pose: no easing in from upright
    this.drive(delta, { clip: "pk_monkeyland", time: u * 0.46, speed: 0, rotX: a, rigY: y, rigZ: z, ik });
    this.overlay("pk_monkeyland", u, 1 - smooth(0.6, 1, u), true); // the base layer is still fading out of the jump
    this.applyIK(ik, 1);
    p.isGrounded = true;
    p.airTime = 0;
    const jump = this.jumpJust && u > 0.3; // straight into the next bound
    if (u >= 1 || jump) {
      this.state = "none"; this.m = null; this.t = 0;
      if (jump) { p.vy = 9; p.isGrounded = false; p.airTime = 0; p.anim.setBase("jump", 1); }
      else p.anim.setBase("run", 1);
      this.cool = 0.1;
    }
    return true;
  }

  // ------------------------------------------ MANTLE (ledge pull-up) ------------------------------------------
  startMantle(hit, fx, fz) {
    const p = this.p, pos = p.mesh.position;
    // the search ray is short: measure the real depth. A thin wall is stood ON, not stepped past
    const far = p._cm.rayBox(pos.x, pos.z, fx, fz, 4, pos.y);
    const depth = (far && far.box === hit.box ? far.out : hit.out) - hit.dist;
    const inside = depth < 0.7 ? depth * 0.5 : Math.min(0.9, depth * 0.5 + 0.35);
    const hang = hit.top - 1.68;
    this.m = {
      x0: pos.x, z0: pos.z, y0: pos.y, yh: Math.max(pos.y, hang),
      x1: pos.x + fx * (hit.dist + inside), z1: pos.z + fz * (hit.dist + inside), y1: hit.top,
      ex: pos.x + fx * hit.dist, ez: pos.z + fz * hit.dist,
      dur: 1.0, fx, fz, clip: this.next("mantle", ["pk_mantle2", "pk_mantle"]),
    };
    if (this.m.clip === "pk_mantle2") this.m.dur = 0.88;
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
    this.drive(delta, { clip: m.clip, time: u, speed: 0, rigZ: -0.3 * body, ik });
    if (u >= 1) {
      pos.y = m.y1;
      p.vx = m.fx * 2.5;
      p.vz = m.fz * 2.5;
      this.endMove(true);
      this.cool = 0.25;
    }
    return true;
  }

  // ------------------------------------------ TWO STEPS UP A WALL ------------------------------------------
  startWallup(hit) {
    const p = this.p, pos = p.mesh.position;
    this.m = { nx: hit.nx, nz: hit.nz, y0: pos.y, side: (this.vside = -(this.vside || 1)) };
    this.state = "wallup";
    this.t = 0;
    p.heading = Math.atan2(hit.nx, hit.nz);
    p.vx = p.vz = p.vy = 0;
    p.isCrouching = false;
  }

  runWallup(delta, input, cm, W, S, A, D) {
    const p = this.p, m = this.m, pos = p.mesh.position, dur = 0.46;
    this.t += delta;
    const u = Math.min(1, this.t / dur), dx = -m.nx, dz = -m.nz;
    const hit = cm.rayBox(pos.x, pos.z, dx, dz, 1.6, pos.y);
    if (!hit || (!hit.nx && !hit.nz)) { p.vy = 2; this.endMove(false); this.cool = 0.2; return false; }
    if (hit.top - pos.y < 1.7) { this.startMantle(hit, dx, dz); return this.runMantle(delta); }
    if (u >= 1) { this.startClimb(hit); return this.runClimb(delta, input, cm, W, S, A, D, false); }
    const k = 1 - Math.exp(-16 * delta), gap = hit.dist - 0.66;
    pos.x += dx * gap * k; pos.z += dz * gap * k;
    pos.y += 5.7 * (1 - 0.75 * u) * delta;
    const wall = hit.dist - gap * k, rx = m.nz, rz = -m.nx, s = m.side;
    const at = (arm, side, o, y, w) => ({ arm, side, x: pos.x + dx * (wall - 0.08) + rx * o * side, y, z: pos.z + dz * (wall - 0.08) + rz * o * side, w });
    this.drive(delta, { clip: "pk_wallup", time: u * dur, speed: 0, rotX: 0.2 * (1 - u), rigZ: -0.1 * u, ik: [
      at(false, s, 0.12, m.y0 + 0.55, bump(-0.1, 0.06, 0.36, 0.5, u)),
      at(false, -s, 0.12, m.y0 + 1.22, bump(0.34, 0.48, 0.92, 1.1, u)),
      at(true, -1, 0.24, pos.y + 1.78, smooth(0.6, 0.95, u)),
      at(true, 1, 0.24, pos.y + 1.8, smooth(0.7, 1, u)),
    ] });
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
  }

  runClimb(delta, input, cm, W, S, A, D, spaceJust) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const dirx = -m.nx, dirz = -m.nz;
    this.prompt = m.hold?.pipe ? "PIPE — W: up  •  S: slide  •  A/D: ledge beside  •  Jump + S: wall kick  •  C: let go"
      : m.hold ? "LEDGE — W/S: up / down  •  A/D: along  •  Jump: leap  •  Jump + S: wall kick  •  C: let go"
      : "CLIMBING — W: up  •  Shift: faster  •  A/D: sideways  •  Jump: leap  •  Jump + S: wall kick  •  C: let go";
    if (m.mv) return this.runHoldMove(delta, cm);
    const hit = cm.rayBox(pos.x, pos.z, dirx, dirz, 2.4, pos.y);
    if (!hit || (!hit.nx && !hit.nz)) {
      this.endMove(true);
      this.cool = 0.3;
      return false;
    }
    // reached the top? pull up
    if (hit.top - pos.y < 1.75) {
      this.startMantle(hit, dirx, dirz);
      return this.runMantle(delta);
    }
    if (this.dropJust) {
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
      this.flipKind = this.next("kick", ["tuck", "layout"]);
      this.cool = 0.45;
      return false;
    }
    if (m.hold) return this.runHold(delta, input, cm, hit, W, S, A, D, spaceJust);
    m.noPipe = Math.max(0, (m.noPipe || 0) - delta);
    if (!(m.leap > 0)) { // an edge or a pipe within reach: take it
      const h = !m.noPipe && this.findHold(cm, "pipe") || (S ? null : this.findHold(cm, W || this.t < 0.1 ? "catch" : "near"));
      if (h) { this.goHold(h, "reach"); return this.runHoldMove(delta, cm); }
    }
    const rx = m.nz, rz = -m.nx, fast = input.isPressed("ShiftLeft") && W ? 1.65 : 1;
    if (spaceJust && !S && !(m.leap > 0)) {
      // ledge leap: spring up (or across with A / D) to the next handhold
      const lat = (D ? 1 : 0) - (A ? 1 : 0);
      m.leap = 0.0001;
      m.lx = lat * 1.9;
      m.ly = lat ? 0.35 : 1.7;
      m.lx0 = 0; m.ly0 = 0;
    }
    let sh = (D ? 1 : 0) - (A ? 1 : 0);
    let vyT = (W || input.isPressed("Space")) ? 1.9 * fast * (1 + 0.3 * Math.sin(this.cphase * Math.PI * 4)) : S ? -2.1 : 0; // two pulls per cycle
    let leapW = 1;
    let y0c = pos.y;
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
      }
    }
    if (sh) {
      const nx = pos.x + rx * sh * 1.7 * delta, nz = pos.z + rz * sh * 1.7 * delta;
      const chk = cm.rayBox(nx, nz, dirx, dirz, 1.4, pos.y);
      if (chk && (chk.nx || chk.nz)) { pos.x = nx; pos.z = nz; }
    }
    const h2 = cm.rayBox(pos.x, pos.z, dirx, dirz, 1.4, pos.y);
    let gap = 0;
    if (h2) { const g = h2.dist - 0.62, k = g < 0 ? 1 : 1 - Math.exp(-11 * delta); pos.x += dirx * g * k; pos.z += dirz * g * k; gap = g * (1 - k); } // leans back in after an edge
    y0c = pos.y;
    pos.y += vyT * delta;
    const gy = this.ground(pos.x, pos.z, pos.y);
    if (pos.y <= gy + 0.02 && vyT < 0) {
      pos.y = gy;
      this.endMove(true);
      p.isGrounded = true;
      this.cool = 0.3;
      return false;
    }

    // ---- diagonal gait tied to the distance climbed: a gripping limb stays put on the wall while the
    //      body passes it, then lets go, swings and takes the next hold (left hand with right foot) ----
    const moving = Math.abs(vyT) > 0.1 || sh || m.leap > 0;
    const moved = m.leap > 0 ? 0 : pos.y - y0c;
    this.cphase += moved / (fast > 1 ? 1.35 : 1) + (Math.abs(vyT) < 0.1 ? (sh * 1.7 * delta) / 0.62 : 0);
    const kg = 1 - Math.exp(-9 * delta);
    m.av = (m.av ?? 0.6) + ((Math.abs(vyT) > 0.1 ? 1 : sh ? 0.15 : m.av ?? 0.6) - (m.av ?? 0.6)) * kg;
    m.al = (m.al || 0) + ((sh && Math.abs(vyT) < 0.1 ? 1 : 0) - (m.al || 0)) * kg;
    const STANCE = 0.62;
    const limb = (off, hi, span) => {
      const t = (((this.cphase + off) % 1) + 1) % 1;
      let g, lift = 0; // g: +0.5 just gripped .. -0.5 about to let go
      if (t < STANCE) g = 0.5 - t / STANCE;
      else { const v = (t - STANCE) / (1 - STANCE); g = -0.5 + v * v * (3 - 2 * v); lift = Math.sin(Math.PI * v); }
      return { h: pos.y + hi + g * span * m.av, x: g * 0.36 * m.al, lift: lift * (moving ? 1 : 0.4) };
    };
    const HL = limb(0, 1.77, 0.56 * Math.min(1.25, fast)), HR = limb(0.5, 1.8, 0.56 * Math.min(1.25, fast)), FL = limb(0.5, 0.33, 0.56), FR = limb(0, 0.36, 0.56);
    const wx = pos.x + dirx * (0.55 + gap), wz = pos.z + dirz * (0.55 + gap); // wall face
    const lat = (s, o, l, out) => [wx + rx * (o * s + l.x) - dirx * out * l.lift, wz + rz * (o * s + l.x) - dirz * out * l.lift];
    const [hlx, hlz] = lat(-1, 0.24, HL, 0.1), [hrx, hrz] = lat(1, 0.24, HR, 0.1), [flx, flz] = lat(-1, 0.16, FL, 0.13), [frx, frz] = lat(1, 0.16, FR, 0.13);
    const ik = [
      { arm: true, side: -1, x: hlx, y: HL.h, z: hlz, w: leapW },
      { arm: true, side: 1, x: hrx, y: HR.h, z: hrz, w: leapW },
      { arm: false, side: -1, x: flx + dirx * 0.04, y: FL.h, z: flz + dirz * 0.04, w: 0.95 * leapW },
      { arm: false, side: 1, x: frx + dirx * 0.04, y: FR.h, z: frz + dirz * 0.04, w: 0.95 * leapW },
    ];
    // the hips shift over the standing foot and the reaching shoulder goes up with its hand
    const sw = Math.sin((this.cphase + 0.12) * Math.PI * 2) * m.av;
    this.drive(delta, { clip: moving ? "pk_climb" : "pk_hang", time: moving ? ((((this.cphase - 0.06) % 1) + 1) % 1) * 1.1 : undefined, speed: moving ? 0 : 1, rigX: sw * 0.045, rotZ: sw * 0.06, rigZ: -0.3 + 0.03 * Math.cos(this.cphase * Math.PI * 4) * m.av, ik });
    return true;
  }

  // ------------------------------------------ EDGES AND PIPES (world/ClimbHolds.js) ------------------------------------------
  /** Best hold from where the hands are now. q runs along the wall in world x or z, D is towards `right`. */
  findHold(cm, how) {
    const m = this.m, pos = this.p.mesh.position, cur = m.hold, ax = m.nx ? "z" : "x", right = m.nx ? -m.nx : m.nz;
    const q0 = pos[ax], y0 = pos.y + HANG, lip0 = pos.x * m.nx + pos.z * m.nz - OUT;
    let best = null, bs = 1e9;
    cm.holds?.near(pos.x, pos.z, m.nx, m.nz, (h) => {
      if (h === cur || Math.abs(h.lip - lip0) > 1.45) return;
      let q, y, s;
      if (h.pipe) {
        if (how !== "pipe" && how !== "left" && how !== "right") return;
        q = h.q; y = Math.min(h.y1 - 0.15, Math.max(h.y0 + HANG, y0));
        if (y < h.y0 + 0.4) return;
      } else {
        if (how === "pipe") return;
        const pad = Math.min(0.24, (h.a1 - h.a0) / 2);
        q = Math.min(h.a1 - pad, Math.max(h.a0 + pad, q0)); y = h.y;
      }
      const dq = (q - q0) * right, dy = y - y0, aq = Math.abs(dq);
      if (how === "pipe") { if (aq > 0.5 || Math.abs(dy) > 0.6) return; s = aq; }
      else if (how === "catch") { if (dy < 0.2 || dy > 1.15 || aq > 0.55) return; s = dy + aq; }
      else if (how === "near") { if (Math.abs(dy) > 0.3 || aq > 0.3) return; s = Math.abs(dy) + aq; }
      else if (how === "up" || how === "leapup") { if (dy < 0.3 || dy > (how === "up" ? 2.1 : 2.7) || aq > 1.1) return; s = Math.abs(dy - (how === "up" ? 0.9 : 1.9)) * 0.6 + aq; }
      else if (how === "down") { if (dy > -0.3 || dy < -2.4 || aq > 0.9) return; s = -dy * 0.5 + aq; }
      else { // left / right
        const d = how === "right" ? dq : -dq;
        if (d < 0.12 || d > 2.5 || Math.abs(dy) > 1.1) return;
        s = d + Math.abs(dy) * 1.2;
      }
      if (s >= bs) return;
      // room for the body there?
      const n = Math.max(h.lip + OUT, 0), fy = y - HANG, k = m.nx ? [n * m.nx, q] : [q, n * m.nz];
      if (fy < this.ground(k[0], k[1], pos.y) - 0.25) return;
      if (cm.resolveCollision(k[0], k[1], 0.36, fy + 0.3).hit) return;
      bs = s; best = { h, q, y };
    });
    return best;
  }

  goHold(t, kind) {
    const m = this.m, pos = this.p.mesh.position, ax = m.nx ? "z" : "x", right = m.nx ? -m.nx : m.nz;
    const dy = t.y - HANG - pos.y, dq = (t.q - pos[ax]) * right, n0 = pos.x * m.nx + pos.z * m.nz;
    if (kind === "reach" && (dy > 1.2 || Math.abs(dq) > 0.8)) kind = "leap";
    if (kind === "leap" && dy < -0.6 && Math.abs(dq) < 0.7) kind = "drop";
    this.vside = Math.abs(dq) > 0.12 ? Math.sign(dq) : -(this.vside || 1);
    m.mv = { kind, h: t.h, q0: pos[ax], q1: t.q, y0: pos.y, y1: t.y - HANG, n0, n1: t.h.lip + OUT, dq, dy, lead: this.vside, was: m.hold,
      dur: kind === "reach" ? THREE.MathUtils.clamp(0.34 + Math.abs(dy) * 0.2, 0.36, 0.58) : kind === "drop" ? 0.36 + Math.sqrt(-dy) * 0.2 : 0.56 + Math.max(0, dy) * 0.07 };
    if (this.quick) m.mv.dur *= 0.78;
    m.leap = 0;
    this.t = 0;
  }

  /** Where a hand grips: s -1 left / 1 right of the body at q. */
  grip(h, s, q, y, w) {
    const m = this.m, right = m.nx ? -m.nx : m.nz;
    let g = q + s * right * (h.pipe ? 0.025 : 0.21);
    if (!h.pipe) g = Math.min(h.a1 - 0.04, Math.max(h.a0 + 0.04, g));
    const n = h.lip - (h.pipe ? 0.02 : 0.05);
    return m.nx ? { arm: true, side: s, x: n * m.nx, y, z: g, w } : { arm: true, side: s, x: g, y, z: n * m.nz, w };
  }

  runHoldMove(delta, cm) {
    const p = this.p, m = this.m, v = m.mv, pos = p.mesh.position, ax = m.nx ? "z" : "x";
    this.t += delta;
    const u = Math.min(1, this.t / v.dur), leap = v.kind === "leap", drop = v.kind === "drop";
    const e = leap ? smooth(0.18, 0.8, u) : drop ? Math.min(1, (Math.max(0, u - 0.1) / 0.68) ** 2) : smooth(0.22, 1, u);
    const q = L(v.q0, v.q1, e), n = L(v.n0, v.n1, smooth(0.05, 0.75, u)) + (leap ? 0.16 : 0.05) * Math.sin(Math.PI * u);
    pos.y = L(v.y0, v.y1, e) + (leap ? 0.14 * Math.sin(Math.PI * e) - 0.13 * bump(0, 0.16, 0.18, 0.32, u) : drop ? -0.1 * bump(0.66, 0.78, 0.8, 1, u) : 0);
    pos[ax] = q; pos[m.nx ? "x" : "z"] = n * (m.nx || m.nz);
    p.vx = p.vz = p.vy = 0;
    const ik = [], yn = v.h.pipe ? v.y1 + HANG : v.h.y;
    for (const s of [-1, 1]) {
      const nw = this.grip(v.h, s, v.q1, yn + (v.h.pipe ? s * 0.16 : 0.02), 1), was = v.was && this.grip(v.was, s, v.q0, v.was.pipe ? v.y0 + HANG + s * 0.16 : v.was.y + 0.02, 1);
      let k, w;
      if (v.kind === "reach") { // the leading hand goes first, the other follows when the body has risen
        k = s === v.lead ? smooth(0.02, 0.4, u) : smooth(0.46, 0.86, u); w = was ? 1 : smooth(0, 0.3, k);
      } else { k = u < 0.45 ? 0 : 1; w = 1 - bump(0.2, 0.3, s === v.lead ? 0.46 : 0.54, 0.7, u); }
      if (was) { const out = 0.12 * Math.sin(Math.PI * k); nw.x = L(was.x, nw.x, k) + m.nx * out; nw.y = L(was.y, nw.y, k); nw.z = L(was.z, nw.z, k) + m.nz * out; }
      else if (!k) w = 0;
      ik.push({ ...nw, w });
    }
    const side = Math.abs(v.dq) > Math.abs(v.dy) * 0.9;
    const clip = drop ? "pk_dropgrab" : leap ? (side ? (v.dq > 0 ? "pk_leapside_r" : "pk_leapside_l") : "pk_leapup") : v.lead > 0 ? "pk_reach_r" : "pk_reach_l";
    this.drive(delta, { clip, time: u * animLibrary.getClip(clip).duration, speed: 0, rigZ: -0.3, rotZ: leap && side ? -Math.sign(v.dq) * 0.16 * Math.sin(Math.PI * u) : 0, ik });
    if (u >= 1) {
      m.hold = v.h; m.mv = null; m.idle = 0; m.stuck = 0; m.edge = 0;
      m.sw = 0; m.swv = leap || drop ? (side ? 0 : 1.7) : 0.3; // he swings in under the edge and settles
      m.sz = 0; m.szv = leap && side ? Math.sign(v.dq) * 2 : 0;
      this.t = 0;
    }
    return true;
  }

  runHold(delta, input, cm, hit, W, S, A, D, spaceJust) {
    const p = this.p, m = this.m, h = m.hold, pos = p.mesh.position, ax = m.nx ? "z" : "x", right = m.nx ? -m.nx : m.nz;
    if (h.tin && h.tin.boxes.indexOf(h.tin.box) < 0) { this.endMove(true); this.cool = 0.4; return false; } // it broke off
    const go = (how, kind) => { const t = this.findHold(cm, how); if (!t) return false; this.goHold(t, kind); return true; };
    const free = () => { m.hold = null; m.noPipe = 0.6; };
    const sh = (D ? 1 : 0) - (A ? 1 : 0);
    if (W && h.tin) { // up onto the awning itself
      const b = h.tin.box, d = pos.x * m.nx + pos.z * m.nz - h.lip;
      this.startMantle({ dist: d, out: d + Math.min(b.maxX - b.minX, b.maxZ - b.minZ), top: h.y, box: b }, -m.nx, -m.nz);
      return this.runMantle(delta);
    }
    if (spaceJust) {
      if (sh ? go(sh > 0 ? "right" : "left", "leap") : go("leapup", "leap") || go("up", "leap")) return this.runHoldMove(delta, cm);
    }
    let vy = 0, vq = 0;
    const slide = h.pipe && S;
    if (h.pipe) {
      m.edge = sh ? m.edge + delta : 0;
      if (sh && m.edge > 0.12) { if (go(sh > 0 ? "right" : "left", "reach")) return this.runHoldMove(delta, cm); if (m.edge > 0.25) { free(); return true; } }
      vy = W ? (this.quick ? 3.3 : 2.5) * (1 + 0.28 * Math.sin(this.cphase * Math.PI * 4)) : S ? -Math.min(5.2, (m.sl = (m.sl || 0) + 9 * delta)) : 0;
      if (!S) m.sl = 0;
      if (W && pos.y + HANG > h.y1 - 0.12) { vy = 0; if (go("up", "reach")) return this.runHoldMove(delta, cm); free(); return true; }
      if (S && pos.y < h.y0 + 0.05 && this.ground(pos.x, pos.z, pos.y) < pos.y - 0.4) { vy = 0; if (go("down", "leap")) return this.runHoldMove(delta, cm); this.endMove(true); this.cool = 0.3; return false; }
    } else {
      m.stuck = W || S ? m.stuck + delta : 0;
      if (W && m.stuck > 0.06) { if (go("up", "reach")) return this.runHoldMove(delta, cm); free(); return true; } // nothing above: on with bare hands
      if (S && m.stuck > 0.06) { if (go("down", "leap")) return this.runHoldMove(delta, cm); if (m.stuck > 0.2) { free(); return true; } }
      if (sh) {
        vq = sh * right * 1.15;
        const nq = pos[ax] + vq * delta, pad = Math.min(0.2, (h.a1 - h.a0) / 2), x = m.nx ? pos.x : nq, z = m.nx ? nq : pos.z;
        const end = nq < h.a0 + pad || nq > h.a1 - pad;
        if (end || cm.resolveCollision(x, z, 0.36, pos.y + 0.3).hit) {
          vq = 0;
          m.edge += delta;
          if (end && m.edge > 0.16 && go(sh > 0 ? "right" : "left", "reach")) return this.runHoldMove(delta, cm);
        } else m.edge = 0;
      } else m.edge = 0;
    }
    pos.y += vy * delta;
    pos[ax] += vq * delta;
    const n = h.lip + OUT; pos[m.nx ? "x" : "z"] = n * (m.nx || m.nz);
    const gy = this.ground(pos.x, pos.z, pos.y);
    if (pos.y <= gy + 0.02) {
      if (vy < 0) { pos.y = gy; this.endMove(true); p.isGrounded = true; this.cool = 0.3; return false; }
      pos.y = gy;
    }
    const moving = Math.abs(vy) > 0.1 || !!vq;
    m.idle = moving || W || S || sh ? 0 : (m.idle || 0) + delta;
    this.cphase += (slide ? 0 : (vy * delta) / 0.9) + (vq * right * delta) / 0.5;

    // ---- the swing dies down on its own
    m.sw = (m.sw || 0); m.swv = (m.swv || 0) + (-34 * m.sw - 3.2 * (m.swv || 0)) * delta; m.sw += m.swv * delta;
    m.sz = (m.sz || 0); m.szv = (m.szv || 0) + (-30 * m.sz - 3 * (m.szv || 0)) * delta; m.sz += m.szv * delta;

    const wall = hit.dist, free2 = wall > 1.0, far = Math.min(wall - 0.08, 0.9), ik = [];
    const step = (off) => { // a planted hand or foot stays where it is while the body passes, then swings on
      const t = (((this.cphase + off) % 1) + 1) % 1;
      if (t < 0.6) return [0.5 - t / 0.6, 0];
      const v = (t - 0.6) / 0.4; return [-0.5 + v * v * (3 - 2 * v), Math.sin(Math.PI * v)];
    };
    const rest = !moving && m.idle > 2.6, rs = Math.floor(m.idle / 4.8) % 2 ? -1 : 1; // which hand gets its rest
    for (const s of [-1, 1]) {
      const [g, up] = step(s < 0 ? 0 : 0.5), [f, fu] = step(s < 0 ? 0.5 : 0), a = moving ? 1 : 0;
      if (h.pipe) {
        const y = pos.y + (slide ? 1.62 + s * 0.14 : 1.66 + g * 0.54 * (moving ? 1 : 0.6)), k = this.grip(h, s, pos[ax], Math.min(h.y1 - 0.03, y), 1);
        k.x += m.nx * 0.09 * up * a; k.z += m.nz * 0.09 * up * a;
        ik.push(k);
        const q = pos[ax] + s * right * 0.15, d = far - 0.1 * fu * a, fy = pos.y + (slide ? 0.4 + s * 0.05 : 0.44 + f * 0.44 * (moving ? 1 : 0.5));
        ik.push({ arm: false, side: s, x: m.nx ? pos.x - m.nx * d : q, y: fy, z: m.nx ? q : pos.z - m.nz * d, w: 0.95 });
        continue;
      }
      const off = vq ? g * 0.3 * Math.sign(vq) * a : 0, k = this.grip(h, s, pos[ax] + off, h.y + 0.02 + 0.07 * up * (vq ? 1 : 0), 1);
      if (rest && s === rs) k.w = 1 - smooth(2.6, 2.9, m.idle % 4.8 < 2.6 && m.idle > 4.8 ? 2.6 : Math.min(2.9, m.idle)) * (1 - smooth(4.5, 4.8, m.idle % 4.8));
      ik.push(k);
      if (free2) continue; // nothing for the feet out here
      const q = pos[ax] + s * right * 0.16 + (vq ? f * 0.3 * Math.sign(vq) : 0), d = far - 0.12 * fu * (vq ? 1 : 0);
      ik.push({ arm: false, side: s, x: m.nx ? pos.x - m.nx * d : q, y: pos.y + 0.42 - s * 0.07 + 0.08 * fu * (vq ? 1 : 0), z: m.nx ? q : pos.z - m.nz * d, w: 0.92 * (1 - Math.min(1, Math.abs(m.sw) * 4)) });
    }
    const letGo = rest && ik.some((o) => o.arm && o.w < 0.5);
    const clip = h.pipe ? (slide ? "pk_pipeslide" : "pk_pipe") : letGo ? (rs > 0 ? "pk_rest_r" : "pk_rest_l") : free2 ? "pk_dangle" : "pk_brace";
    this.drive(delta, { clip, time: clip === "pk_pipe" ? (((this.cphase % 1) + 1) % 1) : undefined, speed: clip === "pk_pipe" ? 0 : 1, hang: true,
      rotX: m.sw * (free2 ? 1.2 : 0.7), rotZ: m.sz + (vq ? -0.05 * Math.sign(vq * right) : 0) + (letGo ? rs * -0.05 : 0), rigX: vq ? 0.03 * Math.sin(this.cphase * Math.PI * 4) : 0, rigZ: h.pipe ? -0.16 : -0.3, ik });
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
    if (o.com) { const c = COM * (1 - Math.cos(o.rotX || 0)); o.rigY = c; o.rigZ = -COM * Math.sin(o.rotX || 0); } // pitch round the middle, not the soles
    if (o.hang) { o.rigZ -= HANG * Math.sin(o.rotX || 0); o.rigX += HANG * Math.sin(o.rotZ || 0); } // swings from the hands
    rg.rotation.y = o.rotY || 0;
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
    if (this.state === "monkland" && this.t === 0) { // the frame he comes down in
      rg.rotation.set(MONK_PITCH, 0, 0);
      rg.position.set(0, COM * (1 - Math.cos(MONK_PITCH)) - 0.44, -COM * Math.sin(MONK_PITCH));
      this.overlay("pk_monkeyland", 0, 1, true);
      p.gunSocket.visible = false;
      return;
    }
    if (this.active) return;
    if (this.ikTail && this.ikTailW > 0.01) {
      this.ikTailW = Math.max(0, this.ikTailW - delta / 0.16);
      this.applyIK(this.ikTail, this.ikTailW * this.ikTailW);
    }
    if (p.isGrounded) this.leapT = this.fallT = p.fellThrough = 0;
    if (this.monk && !p.isGrounded) {
      const k = this.monk, pos = p.mesh.position, g = p.superJump ? 10.5 : 22.5, h = Math.max(0, pos.y - this.ground(pos.x + k.fx * 1.2, pos.z + k.fz * 1.2, pos.y));
      k.t += delta;
      const left = (p.vy + Math.sqrt(p.vy * p.vy + 2 * g * h)) / g; // time until he is down: the pose follows it
      k.u = Math.max(k.u, Math.min(k.u + 2.4 * delta, k.t / (k.t + left)));
      const u = k.u, a = -0.35 - 1.05 * smooth(0, 0.3, u) + (MONK_PITCH + 1.4) * smooth(0.6, 1, u);
      const n = smooth(0, 0.1, k.t), low = 0.44 * smooth(0.72, 1, u);
      rg.rotation.set(L(rg.rotation.x, a, n), 0, 0);
      rg.position.set(0, COM * (1 - Math.cos(rg.rotation.x)) - low, -COM * Math.sin(rg.rotation.x));
      this.overlay("pk_monkey", u, 0.95 * n, true);
      p.gunSocket.visible = false;
      return;
    }
    if (this.flipT <= 0 || p.isGrounded) {
      if (this.flipT > 0 && p.isGrounded) this.onLand();
      const k = 1 - Math.exp(-12 * delta);
      rg.position.x *= 1 - k; rg.position.y *= 1 - k; rg.position.z *= 1 - k;
      rg.rotation.z *= 1 - k;
      if (this.flipT <= 0) rg.rotation.x *= 1 - k;
      if (!p.isGrounded && !p.flyMode && !p.airMove && !p.activeStrike && !p.anim.isActionPlaying()) {
        // out of a sprint he leaps; a long drop makes him fight for balance
        this.fallT = Math.max(0, Math.min(1, this.fallT + (p.vy < -11 || p.fellThrough > 0 ? 5 : -6) * delta));
        if (this.leapT > 0) {
          this.leapT = Math.max(0, this.leapT - delta);
          const u = 1 - this.leapT / 0.75;
          this.overlay("pk_leap", u, 0.9 * bump(0, 0.16, 0.72, 1, u) * (1 - this.fallT));
        }
        if (this.fallT > 0) this.overlay("pk_fall", (performance.now() / 700) % 1, 0.9 * this.fallT);
      }
      return;
    }
    this.flipT = Math.max(0, this.flipT - delta);
    const u = 1 - this.flipT / 0.72, kd = this.flipKind, e = smooth(0, 1, u) * Math.PI * 2;
    rg.rotation.set(-this.flipDir * e, 0, 0);
    rg.position.copy(_d.set(0, -COM, 0).applyEuler(rg.rotation)); rg.position.y += COM;
    // the shape in the air from the flip clip, layered over the airborne animation
    this.overlay(FLIPS[kd], Math.min(1, u), 0.92, true);
    p.gunSocket.visible = false;
    if (this.flipT <= 0) { rg.position.set(0, 0, 0); rg.rotation.set(0, 0, 0); }
  }

  /** Lays a parkour clip over the airborne pose (with a gun in hand only the legs move). */
  overlay(id, u, wgt, all = false) {
    if (wgt <= 0.01) return;
    const p = this.p, r = p.rig, pose = p.anim.layerPose, gun = !all && p.getActiveWeaponDef().isGun;
    p.anim.sampleClip(animLibrary.getClip(id), u, pose);
    const J = (j, v) => { j.rotation.x = L(j.rotation.x, v[0], wgt); j.rotation.y = L(j.rotation.y, v[1], wgt); j.rotation.z = L(j.rotation.z, v[2], wgt); };
    const E = (j, v) => { j.rotation.x = L(j.rotation.x, v[0], wgt); };
    if (!gun) { J(r.leftArm, pose.leftArm); J(r.rightArm, pose.rightArm); E(r.lElbow, pose.lElbow); E(r.rElbow, pose.rElbow); J(r.spine, pose.spine); J(r.head, pose.head); }
    J(r.leftLeg, pose.leftLeg); J(r.rightLeg, pose.rightLeg); E(r.lKnee, pose.lKnee); E(r.rKnee, pose.rKnee);
  }
}
