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
const _pole = new THREE.Vector3(), _pl = new THREE.Vector3(), _bu = new THREE.Vector3(), _cr = new THREE.Vector3(), _jp = new THREE.Vector3(), _qp = new THREE.Quaternion(), _qf = new THREE.Quaternion(), _ef = new THREE.Euler();
const _down = new THREE.Vector3(0, -1, 0), _ax = new THREE.Vector3(1, 0, 0);

// analytic two-bone IK for an arm (elbow bulges back) or a leg (knee bulges forward); target in world space.
// pole (a world direction): the way the knee or the elbow points instead
function limbIK(root, mid, tx, ty, tz, l1, l2, isLeg, w, pole = null, pk = 1) {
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
  if (pole) { // turn the whole limb round the line from its root to its end
    parent.getWorldQuaternion(_qp).invert();
    _pl.copy(pole).applyQuaternion(_qp).addScaledVector(_d, -_d.dot(_pl));
    _bu.set(0, -1, 0).applyQuaternion(_qs).addScaledVector(_d, -_d.dot(_bu));
    if (_pl.lengthSq() > 1e-4 && _bu.lengthSq() > 1e-6) {
      const a = Math.atan2(_d.dot(_cr.crossVectors(_bu, _pl)), _bu.dot(_pl));
      _qs.premultiply(_q1.setFromAxisAngle(_d, a * pk));
    }
  }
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
const BF_G = 14, BF_OFF = 0.22, BF_LAND = 0.14; // back flip: gravity in it, lean at take-off, how far short of upright he lands
const GAP = 0.62; // a climber's middle is this far from the wall
const SOLE = 0.12, PALM = 0.06; // ankle and wrist in front of the wall, so that the toes and the palm are ON it
const STANCE = 0.74; // one limb moves at a time, the other three hold
const COM = 0.95; // centre of mass above the feet: whole-body turns go round it
const FLIPS = { tuck: "pk_flip", layout: "pk_layout", twist: "pk_twist", pike: "pk_pike" };
/** One limb of a climber. phase: how far along his own cycle; returns g +0.5 just gripped .. -0.5 about to let go,
 *  how far it is lifted off the wall, and two numbers that are fixed for as long as it holds (no two grips alike). */
export function climbLimb(phase, stance = STANCE) {
  const n = Math.floor(phase), t = phase - n, rnd = (k, q) => { const v = Math.sin(k * 127.1 + q * 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  if (t < stance) return { g: 0.5 - t / stance, lift: 0, a: rnd(n, 1), b: rnd(n, 2) };
  const v = (t - stance) / (1 - stance), e = v * v * (3 - 2 * v);
  return { g: -0.5 + e, lift: Math.sin(Math.PI * v), a: L(rnd(n, 1), rnd(n + 1, 1), e), b: L(rnd(n, 2), rnd(n + 1, 2), e) };
}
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
    this.sx = this.sz = this.sYaw = 0; // a jump of the body into its place on the wall, still to be seen as movement
    this.ax = this.az = 0; // what of it, and of keepOut, is in the rig now
    this.kx = this.kz = 0;
    this.ay = 0; // how far he sinks on to a hand that carries him
  }

  get active() {
    return this.state !== "none";
  }

  // on a scripted path over an obstacle: wall push-out must leave him alone
  get crossing() {
    return this.state === "vault" || this.state === "mantle" || this.state === "wallleap" || !!this.m?.mv || this.p.cover?.outT > 0;
  }

  reset() {
    if (this.state === "backflip") this.p.rigGroup.rotation.x = 0;
    this.state = "none";
    this.m = null;
    this.flipT = this.leapT = this.fallT = 0;
    this.monk = null;
    this.sx = this.sz = this.sYaw = this.ax = this.az = this.ay = this.kx = this.kz = 0;
    this.p.rigGroup.position.set(0, 0, 0);
    this.p.rigGroup.rotation.y = 0;
  }

  /** The body was set somewhere else this frame: he is seen moving there. */
  glide(x0, z0, yaw0) {
    const p = this.p, dx = x0 - p.mesh.position.x, dz = z0 - p.mesh.position.z;
    if (Math.hypot(dx, dz) < 1.3) { this.sx += dx; this.sz += dz; }
    if (yaw0 !== undefined) this.sYaw = Math.atan2(Math.sin(this.sYaw + yaw0 - p.heading), Math.cos(this.sYaw + yaw0 - p.heading));
  }

  /** Out of a turn in the air on to a wall: no head through it while he comes upright. */
  upright() {
    const g = this.p.rigGroup, a = Math.atan2(Math.sin(g.rotation.x), Math.cos(g.rotation.x));
    g.rotation.x = Math.max(-0.35, Math.min(0.35, a));
    if (Math.abs(a) > 0.35) { g.position.set(0, 0, 0); this.ax = this.az = 0; }
    this.flipT = 0; this.monk = null;
  }

  /** The face in front of him measured straight at it: a slanted ray reads too far. */
  square(hit, cm = this.p._cm) {
    if (!hit || (!hit.nx && !hit.nz)) return hit;
    const pos = this.p.mesh.position, h = cm.rayBox(pos.x, pos.z, -hit.nx, -hit.nz, 2.4, pos.y);
    return h && h.nx === hit.nx && h.nz === hit.nz && Math.abs(h.top - hit.top) < 0.05 ? h : null;
  }

  /** How far head, chest and hips have to move (world x, z) to be out of the walls. `over`: what he is crossing. */
  keepOut(over = -Infinity) {
    const cm = this.p._cm, r = this.p.rig;
    let ox = 0, oz = 0;
    if (!cm) return [0, 0];
    for (let k = 0; k < 4; k++) {
      const j = k < 2 ? r.head : k === 2 ? r.spine : r.pelvis, R = k < 2 ? 0.13 : 0.16;
      j.updateWorldMatrix(true, false);
      _jp.set(0, k === 1 ? 0.14 : k === 2 ? 0.2 : 0, 0).applyMatrix4(j.matrixWorld);
      const test = (b) => {
        const top = b.top ?? b.maxY;
        if (b.sheet || b.thin || b.low || b.step || top === undefined || top < over + 0.3 || _jp.y > top - 0.12 || (b.minY !== undefined && _jp.y < b.minY - 0.08)) return;
        const x = _jp.x + ox, z = _jp.z + oz, l = x - b.minX + R, q = b.maxX - x + R, n = z - b.minZ + R, f = b.maxZ - z + R, m = Math.min(l, q, n, f);
        if (m <= 0 || m > 0.9) return;
        if (m === l) ox -= m; else if (m === q) ox += m; else if (m === n) oz -= m; else oz += m;
      };
      for (const b of cm._cellBoxes(_jp.x, _jp.z)) test(b);
      for (const b of cm.extraColliders) test(b);
    }
    const d = Math.hypot(ox, oz);
    return d > 0.9 ? [ox * 0.9 / d, oz * 0.9 / d] : [ox, oz];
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

  // ------------------------------------------ BACK FLIP (N) ------------------------------------------
  /** From the ground the whole movement; in the air just the tucked turn. */
  startBackflip() {
    const p = this.p, pos = p.mesh.position, cm = p._cm;
    if (!cm || this.active || p.flyMode || p.rollTimer > 0) return false;
    if (!p.isGrounded) {
      if (this.flipT > 0 || this.monk) return false;
      this.flipUsed = true; this.flipDir = -1; this.flipKind = "tuck"; this.flipT = 0.72; this.leapT = 0;
      p.vy = Math.max(p.vy, 6.8);
      p.anim.setBase("jump", 1.0);
      return true;
    }
    const vy = p.superJump ? 9 : 4.9, x = pos.x + p.vx * 0.1, z = pos.z + p.vz * 0.1, stop = cm.resolveCollision(x, z, 0.42, pos.y); // a run is braked in the dip
    this.m = { x0: pos.x, z0: pos.z, y0: pos.y, fx: stop.hit ? stop.x : x, fz: stop.hit ? stop.z : z, vy, air: (2 * vy) / BF_G, bx: Math.sin(p.heading), bz: Math.cos(p.heading), land: 0 };
    this.state = "backflip";
    this.t = 0;
    p.inCover = false; p.coverData = null; p.isCrouching = false;
    p.activeStrike = null; p.queuedAttack = null;
    p.vx = p.vz = p.vy = 0;
    p.anim.stopOverlays();
    return true;
  }

  runBackflip(delta, input, cm) {
    const p = this.p, m = this.m, pos = p.mesh.position, rg = p.rigGroup, OFF = 0.46, DOWN = 1.16;
    this.t += delta;
    const step = (d) => { // backwards, unless something is there
      const x = pos.x + m.bx * d, z = pos.z + m.bz * d, c = cm.resolveCollision(x, z, 0.42, pos.y + 0.1);
      pos.x = c.hit ? c.x : x; pos.z = c.hit ? c.z : z;
    };
    let rot = 0, rz = 0, ry = 0, clock = this.t, feet = 0;
    if (!m.land && this.t < OFF) {
      const e = 1 - (1 - Math.min(1, this.t / 0.24)) ** 2;
      pos.x = L(m.x0, m.fx, e); pos.z = L(m.z0, m.fz, e);
      rot = BF_OFF * smooth(0.3, OFF, this.t); // he falls back into the jump
      feet = smooth(0, 0.1, this.t) * (1 - smooth(0.38, OFF, this.t));
    } else if (!m.land) {
      const a = this.t - OFF, u = Math.min(1, a / m.air);
      step((0.7 / m.air) * delta);
      pos.y = m.y0 + m.vy * a - (BF_G / 2) * a * a;
      clock = OFF + u * (DOWN - OFF);
      rot = L(BF_OFF, Math.PI * 2 - BF_LAND, 0.42 * u + 0.58 * smooth(0.06, 0.88, u)); // fast while he is small
      rz = COM * (Math.sin(BF_OFF) - Math.sin(rot)); ry = COM * (Math.cos(BF_OFF) - Math.cos(rot)); // round his middle
      const g = this.ground(pos.x, pos.z, pos.y);
      if (u >= 1 || (u > 0.8 && pos.y <= g)) {
        step(rz); // from here on he turns over his feet again
        if (pos.y > g + 0.35) { // off an edge: upright, and on down
          rg.rotation.set(0, 0, 0); rg.position.set(0, 0, 0);
          this.endMove(false);
          p.vy = m.vy - BF_G * a; p.vx = m.bx * 1.2; p.vz = m.bz * 1.2;
          return false;
        }
        pos.y = g;
        m.land = this.t;
        rz = ry = 0;
      }
    }
    if (m.land) {
      const a = this.t - m.land;
      clock = DOWN + a;
      rot = -BF_LAND * (1 - smooth(0, 0.22, a));
      feet = smooth(0, 0.06, a) * (1 - smooth(0.36, 0.5, a));
      const go = ["KeyW", "KeyA", "KeyS", "KeyD"].some((k) => input.isPressed(k));
      if (a > 0.5 || (go && a > 0.26)) {
        rg.rotation.set(0, 0, 0); rg.position.set(0, 0, 0);
        this.endMove(true);
        return false;
      }
    }
    this.drive(delta, { clip: "pk_backflip", time: Math.min(1.66, clock + 0.03), speed: 0, ik: [] });
    rg.rotation.set(rot, 0, 0); // exact: a turn this quick must not lag behind
    rg.position.set(0, ry, rz);
    if (feet > 0) {
      const rx = Math.cos(p.heading), r2 = -Math.sin(p.heading), ox = m.land ? pos.x : m.fx, oz = m.land ? pos.z : m.fz;
      this.applyIK([-1, 1].map((s) => ({ arm: false, side: s, x: ox + rx * 0.12 * s, y: pos.y + 0.075, z: oz + r2 * 0.12 * s, w: feet })), 1);
    }
    return true;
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
    this.lookX = -Math.sin(camYaw); this.lookZ = -Math.cos(camYaw); // the camera decides: up a wall, along it, or over to the next
    const drop = input.isPressed("KeyC") || input.isPressed("KeyX"); // Player has already used up justPressed for these keys
    this.dropJust = drop && !this.dropWas;
    this.dropWas = drop;
    this.jumpJust = spaceJust;
    this.quick = input.isPressed("ShiftLeft");
    this.cool = Math.max(0, this.cool - delta);
    this.wrCool = Math.max(0, this.wrCool - delta);
    if (!cm) return false;
    if (this.state === "backflip" && !p.flyMode) { p.activeStrike = null; p.attackTrackTimer = 0; return this.runBackflip(delta, input, cm); } // once begun he sees it through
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
      case "wallleap": return this.runWallLeap(delta);
      case "stand": return this.runStand(delta, input, camYaw, cm, W, S, A, D);
      case "climb": return this.runClimb(delta, input, cm, W, S, A, D, spaceJust);
      case "wallup": return this.runWallup(delta, input, cm, W, S, A, D);
      case "wallrun": return this.runWallrun(delta, input, cm, W, spaceJust);
      default: break;
    }

    // ------------------------------ idle: look for something to do ------------------------------
    const hs = Math.hypot(p.vx, p.vz);
    if (p.isGrounded && this.cool <= 0 && !this.aims(input)) { // came down on, or walked onto, the top of a wall or a beam
      const b = this.narrow(cm, pos.x, pos.z, pos.y), ax = b && b.maxX - b.minX > b.maxZ - b.minZ;
      if (b && (hs < 7 || Math.abs(ax ? p.vx : p.vz) > hs * 0.7)) { this.startStand(b, hs); return this.runStand(delta, input, camYaw, cm, W, S, A, D); }
    }
    let fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    if (hs > 1.6) { fx = p.vx / hs; fz = p.vz / hs; }

    // slide: sprint + crouch
    const cDown = input.isPressed("KeyC") || input.isPressed("ControlLeft");
    const cEdge = cDown && !this.cWas;
    this.cWas = cDown;
    if (p.isGrounded && !p.hitStun && !p.isDucking() && hs > 5.2 && this.cool <= 0 && cEdge) {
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
      const back = S && !W, kind = back ? this.next("back", ["tuck", "twist", "layout"]) : hs < 1.5 ? this.next("still", ["tuck", "pike", "twist", "layout"]) : this.next("front", ["tuck", "twist", "monkey", "pike", "layout"]);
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

    if (spaceJust && !p.isGrounded && p.airTime === 0 && hs < 7 && !this.monk) { // jump right in front of a low wall: up onto it
      const h = cm.rayBox(pos.x, pos.z, fx, fz, 1.5, pos.y), H = h ? h.top - pos.y : 0;
      if (h && (h.nx || h.nz) && H > 0.45 && H <= 1.5 && this.isNarrow(h.box)) { this.startHop(h, fx, fz, hs); return this.runMantle(delta); }
    }

    const wantsFwd = W || hs > 2.4;
    if (!wantsFwd) { this.pushT = 0; return false; }

    if (W && p.isGrounded && p.sprintingNow && hs > 6 && this.wrCool <= 0) { // at a tall wall on a slant, at full speed: along it
      const h = cm.rayBox(pos.x, pos.z, fx, fz, 2.2, pos.y), into = h ? -(this.lookX * h.nx + this.lookZ * h.nz) : 0, sq = h ? -(fx * h.nx + fz * h.nz) : 0;
      if (h && (h.nx || h.nz) && h.top - pos.y > 2.6 && h.dist * sq < 0.72 && into > 0.3 && into < 0.72) {
        const tx = -h.nz, tz = h.nx, sg = Math.sign(this.lookX * tx + this.lookZ * tz) || 1;
        this.startWallrun(h, tx * sg, tz * sg, 4);
        return this.runWallrun(delta, input, cm, W, false);
      }
    }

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
        const into = -(this.lookX * hit.nx + this.lookZ * hit.nz);
        if (W && H > 1.45 && hit.dist < 0.85 && into > 0.5) {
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
        if (H > 2.2 && hit.dist < 0.85 && (W || input.isPressed("Space")) && p.airTime > 0.08 && !(hs > 4.5 && W && this.wrCool <= 0 && -(this.lookX * hit.nx + this.lookZ * hit.nz) < 0.72)) {
          this.startClimb(hit);
          return this.runClimb(delta, input, cm, W, S, A, D, false);
        }
      }
    } else this.pushT = 0;

    // in the air beside a tall wall: the camera at the wall = climb it, along it = run along it
    if (!p.isGrounded && hs > 4.2 && W && p.airTime > 0.08 && p.vy > -8) {
      const rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
      for (const [dx, dz] of [[fx, fz], [rx, rz], [-rx, -rz], [this.lookX, this.lookZ]]) {
        const w = cm.rayBox(pos.x, pos.z, dx, dz, 1.05, pos.y);
        if (!w || (!w.nx && !w.nz) || w.top < pos.y + 2.4) continue;
        const into = -(this.lookX * w.nx + this.lookZ * w.nz), tx = -w.nz, tz = w.nx, sg = Math.sign(this.lookX * tx + this.lookZ * tz) || 1;
        if (into > 0.72) { this.startClimb(w); return this.runClimb(delta, input, cm, W, S, A, D, false); }
        if (into > -0.35 && this.wrCool <= 0 && (p.vx * tx + p.vz * tz) * sg > 2.5) { this.monk = null; this.flipT = 0; this.startWallrun(w, tx * sg, tz * sg, p.vy); return this.runWallrun(delta, input, cm, W, false); }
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
      : this.next("vault", depth > 0.85 && H > 0.7 ? ["hipslide", "kong", "thief", "dash"] : H < 0.95 && hop ? ["speed", "lazy", "hurdle", "kong", "thief", "dash"] : ["kong", "lazy", "speed", "thief", "dash", "reverse"]);
    const onto = kind === "onto" || kind === "precision";
    this.vside = -(this.vside || 1);
    let reach = onto ? hit.dist + 0.8 : hit.dist + depth + (kind === "hurdle" ? 1.1 : 0.85);
    for (let d = hit.dist * 0.5; d < reach + 0.2; d += 0.25) { // a taller thing on it or behind it: he would go through that
      if (!p._cm.resolveCollision(pos.x + fx * d, pos.z + fz * d, 0.3, hit.top + 0.05).hit) continue;
      if (d < hit.dist + (onto ? 0.45 : depth + 0.35)) return false;
      reach = d - 0.3;
      break;
    }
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
      y1: drop ? pos.y : under, drop, H, dur: THREE.MathUtils.clamp(reach / (sp * (kind === "onto" ? 0.5 : kind === "precision" ? 0.62 : kind === "both" || kind === "step" || kind === "hipslide" ? 0.72 : kind === "lazy" || kind === "thief" ? 0.8 : kind === "reverse" ? 0.78 : 0.9)), 0.42, 1), fx, fz,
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
    } else if (m.kind === "kong" || m.kind === "dash" || m.kind === "reverse" || m.kind === "step" || m.kind === "lazy" || m.kind === "thief" || m.kind === "hipslide") {
      const kd = m.kind, sd = m.side, rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
      pos.y = base + arc * Math.max(0.14, m.H - { kong: 0.28, dash: 0.5, reverse: 0.46, step: 0.42, lazy: 0.62, thief: 0.6, hipslide: 0 }[kd]);
      if (kd === "hipslide") pos.y = base + (m.H - 0.64) * bump(0, 0.24, 0.68, 0.98, u) + 0.14 * bump(0.02, 0.2, 0.24, 0.42, u); // up at once, then level across it
      const inn = m.edge + Math.min(kd === "dash" ? 0.45 : 0.35, m.depth * 0.5), hx = m.x0 + m.fx * inn, hz = m.z0 + m.fz * inn, top = m.y0 + m.H;
      const put = (arm, s, o, y, w) => ({ arm, side: s, x: hx + rx * o * s, y: top + y, z: hz + rz * o * s, w });
      if (kd === "kong") {
        const w = bump(0.12, 0.24, 0.5, 0.62, u);
        this.drive(delta, { clip: "pk_kong", time: u * 0.56, speed: 0, rotX: -0.95 * bump(0.02, 0.24, 0.38, 0.72, u), com: true, ik: [put(true, -1, 0.21, 0.03, w), put(true, 1, 0.21, 0.03, w)] });
      } else if (kd === "dash") {
        const w = bump(0.4, 0.5, 0.64, 0.74, u);
        this.drive(delta, { clip: "pk_dash", time: u * 0.56, speed: 0, rotX: 0.42 * bump(0.05, 0.3, 0.5, 0.8, u), com: true, ik: [put(true, -1, 0.26, 0.03, w), put(true, 1, 0.26, 0.03, w)] });
      } else if (kd === "lazy") { // past it sideways: the near hand down, one leg after the other, the far hand takes over
        this.drive(delta, { clip: sd > 0 ? "pk_lazy_r" : "pk_lazy_l", time: u * 0.62, speed: 0, rotY: sd * 0.5 * bump(0.05, 0.3, 0.55, 0.85, u), rotZ: -sd * 0.28 * bump(0.08, 0.34, 0.5, 0.8, u), ik: [put(true, sd, 0.34, 0.03, bump(0.08, 0.2, 0.42, 0.54, u)), put(true, -sd, 0.24, 0.03, bump(0.44, 0.54, 0.66, 0.76, u) * 0.9)] });
      } else if (kd === "thief") { // one leg leads, then both hands push him off behind
        const w = bump(0.38, 0.5, 0.64, 0.74, u);
        this.drive(delta, { clip: sd > 0 ? "pk_thief_r" : "pk_thief_l", time: u * 0.6, speed: 0, rotX: 0.3 * bump(0.08, 0.34, 0.5, 0.8, u), rotY: sd * 0.3 * bump(0.05, 0.3, 0.45, 0.7, u), com: true, ik: [put(true, sd, 0.28, 0.03, Math.max(w, bump(0.14, 0.26, 0.64, 0.74, u))), put(true, -sd, 0.26, 0.03, w)] });
      } else if (kd === "hipslide") { // over a car or a table on one hip
        this.drive(delta, { clip: sd > 0 ? "pk_hipslide_r" : "pk_hipslide_l", time: u * 0.7, speed: 0, rotY: sd * 0.75 * bump(0.06, 0.28, 0.6, 0.9, u), rotZ: -sd * 0.16 * bump(0.1, 0.3, 0.6, 0.85, u), ik: [put(true, sd, 0.36, 0.03, bump(0.14, 0.26, 0.5, 0.62, u))] });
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
      pos.y = base + (m.kind === "onto" ? (smooth(0.05, 0.7, u) - u) * m.H + 0.12 * Math.sin(Math.PI * u) : arc * Math.max(0.12, m.H - (one ? 0.56 : 0.44))); // hips just clear the top, so the arm really carries them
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
  /** How far behind this edge a taller wall goes on up (Infinity: the top is open). */
  setback(cm, hit, fx, fz) {
    const pos = this.p.mesh.position, up = cm.rayBox(pos.x, pos.z, fx, fz, hit.dist + 1.2, hit.top);
    return up && (up.nx || up.nz) && !up.box.sheet && up.top - hit.top > 1.2 ? up.dist - hit.dist : Infinity; // (tin sheets are not walls)
  }

  startMantle(hit, fx, fz) {
    const p = this.p, pos = p.mesh.position;
    const from = [pos.x, pos.z, p.heading];
    if ((hit.nx || hit.nz) && -(fx * hit.nx + fz * hit.nz) > 0.35) { // he turns square to the wall
      const h = this.square(hit);
      if (h) { hit = h; fx = -h.nx; fz = -h.nz; }
    }
    const back = this.setback(p._cm, hit, fx, fz);
    if (back < 0.9 && (hit.nx || hit.nz)) return this.startClimb(hit); // no room to stand up there: on up the next wall
    // the search ray is short: measure the real depth. A thin wall is stood ON, not stepped past
    const far = p._cm.rayBox(pos.x, pos.z, fx, fz, 4, pos.y);
    const depth = (far && far.box === hit.box ? far.out : hit.out) - hit.dist;
    const inside = Math.min(back - 0.45, depth < 0.7 ? depth * 0.5 : Math.min(0.9, depth * 0.5 + 0.35));
    const hang = hit.top - 1.68, near = hit.nx || hit.nz ? hit.dist - GAP : 0;
    this.m = {
      gx: pos.x + fx * near, gz: pos.z + fz * near,
      x0: pos.x, z0: pos.z, y0: pos.y, yh: Math.max(pos.y, hang),
      x1: pos.x + fx * (hit.dist + inside), z1: pos.z + fz * (hit.dist + inside), y1: hit.top,
      ex: pos.x + fx * hit.dist, ez: pos.z + fz * hit.dist,
      dur: 1.0, fx, fz, clip: this.next("mantle", ["pk_mantle2", "pk_legup", "pk_mantle", "pk_bellyup"]),
    };
    if (this.m.clip === "pk_legup") { this.m.leg = this.vside = -(this.vside || 1); this.m.clip += this.m.leg > 0 ? "_r" : "_l"; this.m.dur = 1.15; }
    if (this.m.clip === "pk_bellyup") this.m.dur = 1.3;
    if (this.m.clip === "pk_mantle2") this.m.dur = 0.88;
    if (this.isNarrow(hit.box)) { // a wall: he stays up there
      const m = this.m, k = this.next("wall", ["hook", "cat", "pull"]);
      m.stand = hit.box;
      const lx = hit.box.maxX - hit.box.minX, lz = hit.box.maxZ - hit.box.minZ;
      if (k === "hook" && Math.abs(lx > lz ? fz : fx) > 0.7 && Math.abs(near) < 0.3) { m.side = this.vside = -(this.vside || 1); m.clip = m.side > 0 ? "pk_hook_r" : "pk_hook_l"; m.dur = 1.3; m.kind = "hook"; }
      else { m.leg = 0; m.clip = k === "cat" ? "pk_catup" : "pk_mantle"; m.dur = 1.05; }
    }
    const end = p._cm.resolveCollision(this.m.x1, this.m.z1, 0.3, hit.top + 0.05); // something up there beside him
    if (end.hit && Math.hypot(end.x - this.m.x1, end.z - this.m.z1) < 0.6) { this.m.x1 = end.x; this.m.z1 = end.z; }
    this.state = "mantle";
    this.t = 0;
    p.heading = Math.atan2(-fx, -fz);
    p.vx = p.vz = 0;
    this.glide(...from);
    this.upright();
  }

  /** Up onto something low: a two-footed hop, or a hand down and one foot after the other. */
  startHop(hit, fx, fz, hs) {
    const p = this.p, pos = p.mesh.position, far = p._cm.rayBox(pos.x, pos.z, fx, fz, 4, pos.y), depth = (far && far.box === hit.box ? far.out : hit.out) - hit.dist;
    const k = this.next("hop", ["hop", "step"]), into = hit.dist + (depth < 0.8 ? depth / 2 : 0.35);
    this.m = { x0: pos.x, z0: pos.z, y0: pos.y, x1: pos.x + fx * into, z1: pos.z + fz * into, y1: hit.top, ex: pos.x + fx * hit.dist, ez: pos.z + fz * hit.dist, fx, fz, kind: k, clip: k === "hop" ? "pk_hopon" : "pk_stepon", dur: hs > 4 ? 0.5 : 0.6, stand: hit.box };
    this.state = "mantle";
    this.t = 0;
    p.heading = Math.atan2(-fx, -fz);
    p.vx = p.vz = p.vy = 0;
    p.isCrouching = false;
  }

  runHop(delta) {
    const p = this.p, m = this.m, pos = p.mesh.position, u = Math.min(1, this.t / m.dur), H = m.y1 - m.y0, rx = Math.cos(p.heading), rz = -Math.sin(p.heading), ik = [];
    const e = smooth(0.12, 0.66, u);
    pos.x = L(m.x0, m.x1, e); pos.z = L(m.z0, m.z1, e);
    pos.y = m.y0 + H * smooth(0.1, 0.56, u) + (m.kind === "hop" ? 0.3 : 0.12) * bump(0.12, 0.4, 0.42, 0.68, u);
    if (m.kind === "step") {
      ik.push({ arm: true, side: -1, x: m.ex + m.fx * 0.14 - rx * 0.3, y: m.y1 + 0.03, z: m.ez + m.fz * 0.14 - rz * 0.3, w: bump(0.06, 0.2, 0.5, 0.68, u) });
      ik.push({ arm: false, side: 1, x: m.x1 + rx * 0.1, y: m.y1 + 0.08, z: m.z1 + rz * 0.1, w: smooth(0.16, 0.36, u) * (1 - smooth(0.85, 1, u)) });
    }
    this.drive(delta, { clip: m.clip, time: u * animLibrary.getClip(m.clip).duration, speed: 0, ik });
    return u;
  }

  /** The heel hook: hang, a leg over, astride, and up facing along the wall. */
  runHook(delta) {
    const p = this.p, m = this.m, pos = p.mesh.position, u = Math.min(1, this.t / m.dur), s = m.side, rx = Math.cos(p.heading), rz = -Math.sin(p.heading), ik = [];
    const turn = smooth(0.46, 0.68, u), seat = m.y1 - 0.66, c = smooth(0.4, 0.66, u);
    pos.y = u < 0.16 ? L(m.y0, m.yh, smooth(0, 0.16, u)) : u < 0.64 ? L(m.yh, Math.max(m.yh, seat), smooth(0.16, 0.6, u)) : L(Math.max(m.yh, seat), m.y1, smooth(0.66, 0.8, u));
    pos.x = L(m.x0, m.x1, c); pos.z = L(m.z0, m.z1, c);
    // along the wall, the way he will face
    const ax = m.fz * s, az = -m.fx * s, w1 = smooth(0, 0.1, u) * (1 - smooth(0.4, 0.5, u)), w2 = bump(0.52, 0.62, 0.78, 0.88, u);
    for (const k of [-1, 1]) {
      if (u < 0.5) ik.push({ arm: true, side: k, x: m.ex + m.fx * 0.05 + rx * 0.24 * k, y: m.y1 + 0.02, z: m.ez + m.fz * 0.05 + rz * 0.24 * k, w: w1 });
      else ik.push({ arm: true, side: k, x: m.x1 + ax * 0.42 + m.fx * 0.07 * k * s, y: m.y1 + 0.03, z: m.z1 + az * 0.42 + m.fz * 0.07 * k * s, w: w2 });
    }
    ik.push({ arm: false, side: s, x: m.ex + m.fx * 0.08 + rx * 0.62 * s, y: m.y1 + 0.06, z: m.ez + m.fz * 0.08 + rz * 0.62 * s, w: bump(0.2, 0.36, 0.42, 0.54, u) });
    this.drive(delta, { clip: m.clip, time: u, speed: 0, rotY: s * (Math.PI / 2) * turn, rotZ: -s * 0.3 * bump(0.14, 0.34, 0.4, 0.56, u), rigZ: -0.3 * (1 - c), ik });
    return u;
  }

  // ------------------------------------------ STANDING ON A WALL ------------------------------------------
  aims(input) { return !!input.isMouseDown?.(2) && this.p.getActiveWeaponDef().isGun; }

  isNarrow(b) {
    if (!b || b.sheet || b.low || b.roofH || b.auto || b.top === undefined) return false;
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    return Math.min(w, d) < 0.75 && Math.max(w, d) > 1.2;
  }

  /** The narrow top under (x, z) at height y, if there is a drop on both sides of it. */
  narrow(cm, x, z, y, not = null) {
    const test = (b) => {
      if (b === not || !this.isNarrow(b) || Math.abs(b.top - y) > (not ? 0.36 : 0.08) || x < b.minX - 0.2 || x > b.maxX + 0.2 || z < b.minZ - 0.2 || z > b.maxZ + 0.2) return false;
      const ax = b.maxX - b.minX > b.maxZ - b.minZ, h = (ax ? b.maxZ - b.minZ : b.maxX - b.minX) / 2 + 0.35, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      for (const s of [-1, 1]) if (this.ground(ax ? x : cx + s * h, ax ? cz + s * h : z, b.top) > b.top - 0.42) return false;
      return true;
    };
    for (const b of cm._cellBoxes(x, z)) if (test(b)) return b;
    for (const b of cm.extraColliders) if (test(b)) return b;
    return null;
  }

  startStand(box, sp = 0) {
    const p = this.p, ax = box.maxX - box.minX > box.maxZ - box.minZ;
    this.state = "stand";
    this.t = 0;
    this.m = { box, v: ax ? p.vx : p.vz, ph: 0, held: true, heldT: 0, tee: sp > 3 ? 0.7 : 0, side: 0, wall: 0 };
    p.isCrouching = false;
    p.vy = 0;
  }

  runStand(delta, input, camYaw, cm, W, S, A, D) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    let ix = (W ? 1 : 0) - (S ? 1 : 0), iz = (D ? 1 : 0) - (A ? 1 : 0);
    const n = Math.hypot(ix, iz) || 1, sn = Math.sin(camYaw), cs = Math.cos(camYaw), any = !!(ix || iz);
    [ix, iz] = [(-sn * ix + cs * iz) / n, (-cs * ix - sn * iz) / n];
    const leave = (vx, vz, vy, air = true) => {
      this.state = "none"; this.m = null; this.t = 0;
      p.vx = vx; p.vz = vz; p.vy = vy; p.isGrounded = !air; p.airTime = air ? 0.01 : 0;
      if (air) p.anim.setBase("jump", 1);
      this.cool = air ? 0.12 : 0.05;
      return false;
    };
    if (this.jumpJust) { // Player has already started the jump
      const sp = any ? (this.quick ? 9.5 : 6) : 0;
      if (any) p.heading = Math.atan2(-ix, -iz);
      leave(ix * sp, iz * sp, Math.max(9, p.vy));
      p.airTime = 0;
      return false;
    }
    const b = m.box, ax = b.maxX - b.minX > b.maxZ - b.minZ, mid = ax ? (b.minZ + b.maxZ) / 2 : (b.minX + b.maxX) / 2;
    if (this.aims(input) || b.top < -1e3) return leave(0, 0, 0, b.top < -1e3);
    this.prompt = "ON THE WALL — W/A/S/D: walk  •  Shift: run  •  Jump: leap off  •  C: down";
    const al = ax ? ix : iz, pe = ax ? iz : ix, q = ax ? pos.x : pos.z, sg = Math.sign(al) || 1;
    const go = Math.abs(al) > 0.5;
    if (!any) { m.held = false; m.heldT = 0; }
    let want = go ? sg * (this.quick ? 5 : 2.3) : 0;
    m.v += (want - m.v) * (1 - Math.exp(-(go ? 7 : 10) * delta));
    if (!go && Math.abs(m.v) > 2.6) m.tee = 0.7; // stopping out of a run
    let nq = q + m.v * delta;
    const dir = Math.sign(m.v), lo = (ax ? b.minX : b.minZ) + 0.06, hi = (ax ? b.maxX : b.maxZ) - 0.06;
    const at = (a, c) => (ax ? [a, c] : [c, a]);
    if (dir && (nq > hi || nq < lo) && (nq > hi ? dir > 0 : dir < 0)) { // the end of this one
      const [ex, ez] = at(nq + dir * 0.3, mid), nb = this.narrow(cm, ex, ez, pos.y, b);
      const [fx, fz] = at(nq + dir * 0.55, mid), lvl = this.ground(fx, fz, pos.y);
      if (nb) { m.box = nb; if (nb.maxX - nb.minX > nb.maxZ - nb.minZ !== ax) { m.v = 0; m.turn = 0.2; } }
      else if (lvl > pos.y - 0.6) return leave(ax ? m.v : 0, ax ? 0 : m.v, 0, false); // a roof or a block goes on from here
      else { nq = dir > 0 ? Math.max(hi, Math.min(q, nq)) : Math.min(lo, Math.max(q, nq)); if (dir > 0 ? nq > hi : nq < lo) nq = dir > 0 ? hi : lo; if (go) m.tee = 0.25; m.v = 0; }
    }
    if (dir && go) { // something tall stands in the way: up that
      const h = cm.rayBox(pos.x, pos.z, ax ? dir : 0, ax ? 0 : dir, 0.75, pos.y), H = h && (h.nx || h.nz) ? h.top - pos.y : 0;
      if (H > 0.4) {
        nq = q; m.v = 0; m.wall += delta;
        if (m.wall > 0.25 && H > 1.45) { if (H <= 2.25) { this.startMantle(h, ax ? dir : 0, ax ? 0 : dir); return this.runMantle(delta); } this.startClimb(h); return true; }
        if (m.wall > 0.25) { this.startHop(h, ax ? dir : 0, ax ? 0 : dir, 0); return this.runMantle(delta); }
      } else m.wall = 0;
    }
    if (any && !go && Math.abs(pe) > 0.5) { // across the wall: onto one that joins it, onto the roof beside it, or down
      const s = Math.sign(pe), half = (ax ? b.maxZ - b.minZ : b.maxX - b.minX) / 2, [ex, ez] = at(q, mid + s * (half + 0.3)), nb = this.narrow(cm, ex, ez, pos.y, b);
      if (nb && (nb.maxX - nb.minX > nb.maxZ - nb.minZ) !== ax) { m.box = nb; m.v = 0; }
      else {
        m.heldT += delta;
        const [dx, dz] = at(q, mid + s * (half + 0.6)), drop = pos.y - this.ground(dx, dz, pos.y);
        if (drop <= 3.4 && (m.held ? m.heldT > 0.55 && drop < 1.35 : m.heldT > 0.22)) { p.heading = Math.atan2(-(ax ? 0 : s), -(ax ? s : 0)); return leave(ax ? 0 : s * 3, ax ? s * 3 : 0, 3); }
        m.side = s;
      }
    } else m.heldT = 0;
    if (this.dropJust) { // the side where the ground is nearer
      const half = (ax ? b.maxZ - b.minZ : b.maxX - b.minX) / 2 + 0.6, g = [-1, 1].map((s) => { const [x, z] = at(q, mid + s * half); return this.ground(x, z, pos.y); }), s = g[0] > g[1] ? -1 : 1;
      return leave(ax ? 0 : s * 2.6, ax ? s * 2.6 : 0, 2.2);
    }
    // ---- on the line
    const c = m.box, cx = c.maxX - c.minX > c.maxZ - c.minZ, cm2 = cx ? (c.minZ + c.maxZ) / 2 : (c.minX + c.maxX) / 2, k = 1 - Math.exp(-12 * delta);
    pos[ax ? "x" : "z"] = nq;
    pos[cx ? "z" : "x"] += (cm2 - pos[cx ? "z" : "x"]) * k;
    if (cx !== ax) { const a = cx ? "x" : "z", l = (cx ? c.minX : c.minZ) + 0.1, r = (cx ? c.maxX : c.maxZ) - 0.1; pos[a] += (Math.min(r, Math.max(l, pos[a])) - pos[a]) * k; }
    pos.y += (c.top - pos.y) * (1 - Math.exp(-16 * delta));
    p.vx = ax ? m.v : 0; p.vz = ax ? 0 : m.v;
    const sp = Math.abs(m.v), moving = sp > 0.25, run = sp > 3.4;
    if (moving || m.side) {
      const t = moving ? Math.atan2(-p.vx, -p.vz) : Math.atan2(-(ax ? 0 : m.side), -(ax ? m.side : 0)), dA = Math.atan2(Math.sin(t - p.heading), Math.cos(t - p.heading));
      p.heading += dA * (1 - Math.exp(-(moving ? 9 : 6) * delta));
      if (moving) m.side = 0;
    }
    m.tee = Math.max(0, m.tee - delta);
    m.ph += (sp * delta) / 1.16;
    const fX = -Math.sin(p.heading), fZ = -Math.cos(p.heading), rx = -fZ, rz = fX, along = Math.abs(cx ? fX : fZ) > 0.6, ik = [];
    if (moving && !run) for (const s of [-1, 1]) { // each foot comes down on the line, in front of the other
      const t = (((m.ph + (s < 0 ? 0 : 0.5)) % 1) + 1) % 1, st = t < 0.58, g = st ? 0.5 - t / 0.58 : -0.5 + smooth(0, 1, (t - 0.58) / 0.42), up = st ? 0 : Math.sin((Math.PI * (t - 0.58)) / 0.42);
      const o = 0.67 * g * Math.min(1, sp / 1.6), out = 0.035 * s + 0.1 * s * up;
      ik.push({ arm: false, side: s, x: pos.x + fX * o + rx * out, y: pos.y + 0.075 + 0.13 * up, z: pos.z + fZ * o + rz * out, w: 0.95 });
    }
    const wob = (0.022 * Math.sin(this.t * 2.3) + 0.014 * Math.sin(this.t * 4.1 + 1)) * (run ? 0.6 : 1) + (m.tee > 0 ? 0.1 * Math.sin(m.tee * 11) * Math.min(1, m.tee * 3) : 0);
    const clip = m.tee > 0 && !moving ? "pk_teeter" : run ? "run" : moving ? "pk_balwalk" : along ? "pk_balance" : "pk_balside";
    this.drive(delta, { clip, time: clip === "pk_balwalk" ? ((m.ph % 1) + 1) % 1 : undefined, speed: clip === "pk_balwalk" ? 0 : run ? Math.max(0.75, sp / 7) : 1, rotZ: along || moving ? wob : 0, rotX: along || moving ? 0 : wob, ik });
    p.isGrounded = true;
    return true;
  }

  runMantle(delta) {
    if (this.state !== "mantle") { this.place(delta); return true; } // startMantle chose to climb on instead
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    if (m.kind) {
      if ((m.kind === "hook" ? this.runHook(delta) : this.runHop(delta)) < 1) return true;
      if (m.kind === "hook") { p.heading += (m.side * Math.PI) / 2; p.mesh.rotation.y = p.heading; p.rigGroup.rotation.y = 0; }
      pos.y = m.y1;
      p.vx = p.vz = 0;
      this.startStand(m.stand);
      return true;
    }
    const u = Math.min(1, this.t / m.dur);
    // 0-.2 reach to hang height, .2-.6 pull up the wall, .6-1 knee over + stand + step out
    const a = smooth(0, 0.2, u), b = smooth(0.2, 0.62, u), c = smooth(0.58, 1, u);
    const yMid = m.y1 - 0.5;
    pos.y = u < 0.2 ? L(m.y0, m.yh, a) : u < 0.62 ? L(m.yh, Math.max(m.yh, yMid), b) : L(Math.max(m.yh, yMid), m.y1, c);
    pos.x = L(L(m.x0, m.gx, a), m.x1, smooth(0.55, 1, u));
    pos.z = L(L(m.z0, m.gz, a), m.z1, smooth(0.55, 1, u));
    // hands: on the ledge edge, then pushing on the top surface just behind it
    const onTop = smooth(0.45, 0.6, u);
    const w = smooth(0.0, 0.1, u) * (1 - smooth(0.62, 0.78, u));
    const rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
    const ik = [];
    for (const s of [-1, 1]) {
      ik.push({ arm: true, side: s, x: m.ex + m.fx * 0.3 * onTop + rx * 0.24 * s, y: m.y1 + 0.02, z: m.ez + m.fz * 0.3 * onTop + rz * 0.24 * s, w, pole: u < 0.45 ? "edge" : undefined });
    }
    // the feet walk up the wall under him until the hips are over the edge
    if (m.leg && u > 0.2) { // one heel goes up on to the edge beside the hand
      const s = m.leg, k = smooth(0.2, 0.36, u);
      ik.push({ arm: false, side: s, x: m.ex + m.fx * L(-0.2, 0.1, k) + rx * (0.2 + 0.4 * k) * s, y: L(m.yh + 0.5, m.y1 + 0.07, k), z: m.ez + m.fz * L(-0.2, 0.1, k) + rz * (0.2 + 0.4 * k) * s, w: bump(0.2, 0.3, 0.5, 0.64, u) });
    }
    if (u < 0.56) for (const s of [-1, 1]) {
      if (s === m.leg && u > 0.2) continue;
      const k = s < 0 ? smooth(0.26, 0.4, u) : smooth(0.14, 0.28, u), lo = m.yh + (s < 0 ? 0.42 : 0.24), up = m.y1 - (s < 0 ? 0.72 : 0.9), off = SOLE + 0.14 * Math.sin(Math.PI * k);
      ik.push({ arm: false, side: s, x: m.ex - m.fx * off + rx * 0.17 * s, y: Math.min(pos.y + 0.5, L(lo, Math.max(lo, up), k)), z: m.ez - m.fz * off + rz * 0.17 * s, w: smooth(0, 0.1, u) * (1 - smooth(s < 0 ? 0.47 : 0.42, 0.56, u)), pole: true });
    }
    const body = 1 - smooth(0.55, 1, u);
    this.drive(delta, { clip: m.clip, time: u, speed: 0, rigZ: -0.3 * body, ik });
    if (u >= 1) {
      pos.y = m.y1;
      if (m.stand) { p.vx = p.vz = 0; this.startStand(m.stand); return true; }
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
    const dirx = -hit.nx, dirz = -hit.nz, x0 = pos.x, z0 = pos.z, yaw0 = p.heading, near = (this.square(hit) || { dist: GAP }).dist - GAP;
    pos.x += dirx * near;
    pos.z += dirz * near;
    p.heading = Math.atan2(hit.nx, hit.nz);
    this.glide(x0, z0, yaw0);
    this.upright();
    this.slipIn = 6 + Math.random() * 9;
    p.vx = p.vz = 0;
    p.vy = 0;
    p.isCrouching = false;
  }

  runClimb(delta, input, cm, W, S, A, D, spaceJust) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const dirx = -m.nx, dirz = -m.nz;
    this.prompt = m.hold?.pipe ? "PIPE — W: up  •  S: slide  •  A/D: ledge beside  •  Jump + S: wall kick  •  C: let go"
      : m.hold ? "LEDGE — W/S: up / down  •  A/D: along  •  Jump: leap where you look, to another wall too  •  C: let go"
      : "CLIMBING — W: up  •  Shift: faster  •  A/D: sideways  •  Jump: leap where you look, to another wall too  •  C: let go";
    if (m.lx1 !== undefined && !m.mv && Math.hypot(pos.x - m.lx1, pos.z - m.lz1) > 0.05) this.glide(m.lx1, m.lz1); // pushed out by an edge above him
    m.lx1 = undefined;
    if (m.mv) return this.runHoldMove(delta, cm);
    const hit = cm.rayBox(pos.x, pos.z, dirx, dirz, 2.4, pos.y);
    if (!hit || (!hit.nx && !hit.nz)) {
      this.endMove(true);
      this.cool = 0.3;
      return false;
    }
    // reached the top? pull up
    if (hit.top - pos.y < 1.75 && !(this.setback(cm, hit, dirx, dirz) < 0.9)) {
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
      this.flipKind = this.next("kick", ["tuck", "twist", "layout"]);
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
    if ((m.jumped || (spaceJust && !S)) && !(m.leap > 0)) {
      // ledge leap: spring up, or across, to the next handhold
      let lat = m.jump || 0;
      if (!m.jumped) {
        const k = this.leapOff(cm, A, D);
        if (k.gone) return true;
        if (k.off) return false;
        if (k.side && this.wallLeap(cm, k.go[0], k.go[1], 7)) return this.runWallLeap(delta);
        lat = k.side || 0;
      }
      m.jumped = false; m.jump = 0;
      m.leap = 0.0001;
      m.lx = lat * 1.9;
      m.ly = lat ? 0.35 : 1.7;
      m.lx0 = 0; m.ly0 = 0;
    }
    let sh = (D ? 1 : 0) - (A ? 1 : 0);
    // k: 1 = he runs up the wall (Shift), 0 = he climbs it
    const k = m.fk = m.fk === undefined ? (fast > 1 ? 1 : 0) : m.fk + ((fast > 1 ? 1 : 0) - m.fk) * (1 - Math.exp(-7 * delta));
    let vyT = (W || input.isPressed("Space")) ? fast * (fast > 1 ? 1.9 * (1 + 0.3 * Math.sin(this.cphase * Math.PI * 4))
      : 1.75 * (m.slip > 0 ? 0.15 : 1) * (1 + 0.5 * Math.sin((this.cphase - 0.25) * Math.PI * 4))) : S ? -2.1 : 0; // he rises when a foot has found its hold and pushes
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
      if (chk && (chk.nx || chk.nz) && !cm.resolveCollision(px, pz, 0.4, pos.y + dyl).hit) { pos.x = px; pos.z = pz; pos.y += dyl; }
      vyT = 0; sh = 0;
      leapW = 1 - Math.sin(Math.PI * Math.min(1, lu * 1.15)) * 0.85;
      if (lu >= 1) {
        m.leap = 0;
      }
    }
    if (sh) {
      const nx = pos.x + rx * sh * 1.7 * delta, nz = pos.z + rz * sh * 1.7 * delta;
      const chk = cm.rayBox(nx, nz, dirx, dirz, 1.4, pos.y);
      if (chk && (chk.nx || chk.nz) && !cm.resolveCollision(nx, nz, 0.4, pos.y).hit) { pos.x = nx; pos.z = nz; } // not into the wall beside him
    }
    const h2 = cm.rayBox(pos.x, pos.z, dirx, dirz, 1.4, pos.y);
    let gap = 0;
    if (h2) { const g = h2.dist - GAP, k = g < 0 ? 1 : 1 - Math.exp(-11 * delta); pos.x += dirx * g * k; pos.z += dirz * g * k; gap = g * (1 - k); } // leans back in after an edge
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

    // ---- three points hold, one moves: left hand, right foot, right hand, left foot. A limb that holds stays put on
    //      the wall while the body goes past it; what it reaches for next is never quite the same spot ----
    const moving = Math.abs(vyT) > 0.1 || sh || m.leap > 0;
    const moved = m.leap > 0 ? 0 : pos.y - y0c, CX = 0.44, kg = 1 - Math.exp(-9 * delta); // CX, cy: metres in one cycle
    // running, hand and opposite foot go together, in long pulls
    const st = L(STANCE, 0.62, k);
    m.cy = L(0.82, 1.35, k);
    this.cphase += moved / m.cy + (Math.abs(vyT) < 0.1 ? (sh * 1.7 * delta) / CX : 0);
    m.av = (m.av ?? 0.6) + ((Math.abs(vyT) > 0.1 ? 1 : sh ? 0.15 : m.av ?? 0.6) - (m.av ?? 0.6)) * kg;
    m.al = (m.al || 0) + ((sh && Math.abs(vyT) < 0.1 ? 1 : 0) - (m.al || 0)) * kg;
    // now and then a foot loses its hold: it scrapes down, he hangs on his arms for a moment and finds the wall again
    if (vyT > 0.1 && fast === 1 && !(m.slip > 0)) { this.slipIn -= moved; if (this.slipIn < 0) { this.slipIn = 9 + Math.random() * 12; m.slip = 0.0001; m.slipS = Math.random() < 0.5 ? -1 : 1; } }
    if (m.slip > 0) { m.slip += delta / 0.75; if (m.slip >= 1) m.slip = 0; }
    const sl = m.slip > 0 ? bump(0, 0.18, 0.5, 1, m.slip) : 0;
    // waiting: one hand after the other is shaken out while he looks over the street
    m.wait = moving || S || spaceJust ? 0 : (m.wait || 0) + delta;
    const rs = Math.floor(m.wait / 4.8) % 2 ? -1 : 1, wt = m.wait % 4.8, rest = m.wait > 2.2 ? smooth(2.2, 2.7, wt) * (1 - smooth(4.3, 4.8, wt)) : 0;
    const c = this.cphase, wall = GAP + gap, ik = [];
    for (const [arm, sd, o0, o1] of [[true, -1, 0, 0], [false, 1, 0.75, 1], [true, 1, 0.5, 0.5], [false, -1, 0.25, 0.5]]) {
      const q = climbLimb(c + L(o0, o1, k), st), lift = q.lift * (moving ? 1 : 0), o = (arm ? 0.25 : 0.14 + 0.05 * m.al) * sd + q.a * (arm ? 0.05 : 0.04) + q.g * CX * st * m.al;
      const h = pos.y + (arm ? 1.62 : 0.37) + q.g * st * m.cy * m.av + q.b * 0.035 + (arm ? 0.05 * lift : 0), d = wall - (arm ? PALM + 0.11 * lift : SOLE + 0.13 * lift);
      const off = !arm && sd === m.slipS ? sl : 0;
      const run = arm ? [0.24 * sd, (sd < 0 ? 1.77 : 1.8) + q.g * 0.7 * m.av, 0.55 + gap - 0.1 * lift, 1] : [0.16 * sd, (sd < 0 ? 0.33 : 0.36) + q.g * 0.56 * m.av, 0.59 + gap - 0.13 * lift, 0.95];
      const D1 = L(d - 0.06 * off, run[2], k), o2 = L(o, run[0] + q.g * 0.36 * m.al, k), y = L(arm ? h : Math.min(h, pos.y + 0.62) - 0.34 * off, pos.y + run[1], k);
      ik.push({ arm, side: sd, x: pos.x + dirx * D1 + rx * o2, y, z: pos.z + dirz * D1 + rz * o2, w: L(arm ? 1 : 0.97, run[3], k) * leapW * (arm && sd === rs ? 1 - rest : 1), pole: true, pk: 1 - k });
    }
    // the weight goes over the foot that stands, the shoulder goes up with the hand that reaches, he hangs back to look and pulls in to rise
    const sw = -Math.sin((c + 0.12) * Math.PI * 2) * m.av, pull = Math.sin((c - 0.25) * Math.PI * 4) * m.av, breath = moving ? 0 : 0.012 * Math.sin(this.t * 2.1);
    const clip = !moving ? (rest > 0.02 ? (rs > 0 ? "pk_rest_r" : "pk_rest_l") : "pk_hang") : vyT < -0.1 ? "pk_climbdown" : k > 0.5 ? "pk_wallsprint" : "pk_climb";
    this.drive(delta, { clip, time: moving ? ((((c - 0.06) % 1) + 1) % 1) * 1.1 : undefined, speed: moving ? 0 : 1, rigX: sw * L(0.07, -0.045, k) - 0.05 * sl * (m.slipS || 0), rigY: -0.11 * sl, rotZ: -sw * L(0.085, 0.06, k) + 0.12 * sl * (m.slipS || 0), rotY: -sw * 0.1 * (1 - k), rigZ: L(-0.15 - 0.03 * pull + breath, -0.3 + 0.03 * Math.cos(c * Math.PI * 4) * m.av, k), ik });
    m.lx1 = pos.x; m.lz1 = pos.z;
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
    const n = h.lip - (h.pipe ? 0.02 : 0.0), pole = h.pipe ? "pipe" : "edge";
    return m.nx ? { arm: true, side: s, x: n * m.nx, y, z: g, w, pole } : { arm: true, side: s, x: g, y, z: n * m.nz, w, pole };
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
      const k = this.leapOff(cm, A, D);
      if (k.gone) return true;
      if (k.off) return false;
      if (k.up ? go("leapup", "leap") || go("up", "leap") : go(k.side > 0 ? "right" : "left", "leap")) return this.runHoldMove(delta, cm);
      if (k.side && this.wallLeap(cm, k.go[0], k.go[1], 7)) return this.runWallLeap(delta);
      free(); // no edge there: a leap with bare hands
      m.jump = k.side || 0; m.jumped = true;
      return true;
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

    const wall = hit.dist, free2 = wall > 1.0, far = Math.min(wall - SOLE, 0.9), ik = [];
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
        ik.push({ arm: false, side: s, x: m.nx ? pos.x - m.nx * d : q, y: fy, z: m.nx ? q : pos.z - m.nz * d, w: 0.95, pole: true });
        continue;
      }
      const off = vq ? g * 0.3 * Math.sign(vq) * a : 0, k = this.grip(h, s, pos[ax] + off, h.y + 0.02 + 0.07 * up * (vq ? 1 : 0), 1);
      if (rest && s === rs) k.w = 1 - smooth(2.6, 2.9, m.idle % 4.8 < 2.6 && m.idle > 4.8 ? 2.6 : Math.min(2.9, m.idle)) * (1 - smooth(4.5, 4.8, m.idle % 4.8));
      ik.push(k);
      if (free2) continue; // nothing for the feet out here
      const q = pos[ax] + s * right * 0.16 + (vq ? f * 0.3 * Math.sign(vq) : 0), d = far - 0.12 * fu * (vq ? 1 : 0);
      ik.push({ arm: false, side: s, x: m.nx ? pos.x - m.nx * d : q, y: pos.y + 0.42 - s * 0.07 + 0.08 * fu * (vq ? 1 : 0), z: m.nx ? q : pos.z - m.nz * d, w: 0.92 * (1 - Math.min(1, Math.abs(m.sw) * 4)), pole: true });
    }
    const letGo = rest && ik.some((o) => o.arm && o.w < 0.5);
    const clip = h.pipe ? (slide ? "pk_pipeslide" : "pk_pipe") : letGo ? (rs > 0 ? "pk_rest_r" : "pk_rest_l") : free2 ? "pk_dangle" : "pk_brace";
    this.drive(delta, { clip, time: clip === "pk_pipe" ? (((this.cphase % 1) + 1) % 1) : undefined, speed: clip === "pk_pipe" ? 0 : 1, hang: true,
      rotX: m.sw * (free2 ? 1.2 : 0.7), rotZ: m.sz + (vq ? -0.05 * Math.sign(vq * right) : 0) + (letGo ? rs * -0.05 : 0), rigX: vq ? 0.03 * Math.sin(this.cphase * Math.PI * 4) : 0, rigZ: h.pipe ? -0.16 : free2 ? -0.3 : -0.2, ik });
    return true;
  }

  // ------------------------------------------ WALL RUN ------------------------------------------
  /** Along the wall `w`, the way the camera looks (or the way he was going). */
  startWallrun(w, tx, tz, vy) {
    const rx = -tz, rz = tx; // right of the running direction
    this.m = { nx: w.nx, nz: w.nz, tx, tz, side: -(w.nx * rx + w.nz * rz) > 0 ? 1 : -1, vy: Math.max(2.8, Math.min(4.2, vy)), ph: 0.9, into: 0 };
    this.state = "wallrun";
    this.t = 0;
    this.p.isGrounded = false;
    this.p.isCrouching = false;
  }

  runWallrun(delta, input, cm, W, spaceJust) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const w = cm.rayBox(pos.x, pos.z, -m.nx, -m.nz, 1.2, pos.y);
    const gy = this.ground(pos.x, pos.z, pos.y), into = -(this.lookX * m.nx + this.lookZ * m.nz);
    this.prompt = "WALL RUN — look at the wall: climb it  •  Jump: leap off, to a wall you look at";
    if (spaceJust) {
      if (into < 0.55 && this.wallLeap(cm, this.lookX, this.lookZ, 9)) return this.runWallLeap(delta);
      const away = into < -0.2;
      p.vx = away ? this.lookX * 8 + m.nx * 1.5 : m.nx * 6.2 + m.tx * 5.2;
      p.vz = away ? this.lookZ * 8 + m.nz * 1.5 : m.nz * 6.2 + m.tz * 5.2;
      p.heading = Math.atan2(-p.vx, -p.vz);
      this.endMove(false);
      p.vy = 9.0;
      this.flipUsed = false;
      this.cool = 0.3;
      this.wrCool = 0.7;
      return false;
    }
    if (w && (w.nx || w.nz) && W) { // the camera turned to the wall: up it instead of along it
      m.into = into > 0.8 ? m.into + delta : 0;
      if (m.into > 0.1 && w.top - pos.y > 2.2) { this.startClimb(w); return true; }
    }
    if (!w || (!w.nx && !w.nz) || this.t > 1.5 || !W || (pos.y <= gy + 0.05 && this.t > 0.1)) {
      p.vx = m.tx * 7;
      p.vz = m.tz * 7;
      const vy = m.vy - 4.6 * this.t;
      this.endMove(false);
      p.vy = Math.min(0, vy);
      this.wrCool = 0.5;
      return false;
    }
    const sp = 7.9 - 0.9 * this.t, STEP = 3.5; // metres in one cycle of both legs
    const block = cm.rayBox(pos.x, pos.z, m.tx, m.tz, 0.8, pos.y); // round an inner corner: he turns up the wall in front
    if (block && (block.nx || block.nz) && block.top - pos.y > 2.2) { this.startClimb(block); return true; }
    pos.x += m.tx * sp * delta - m.nx * (w.dist - 0.62) * (1 - Math.exp(-16 * delta));
    pos.z += m.tz * sp * delta - m.nz * (w.dist - 0.62) * (1 - Math.exp(-16 * delta));
    pos.y = Math.max(gy, pos.y + (m.vy - 4.6 * this.t) * delta);
    p.vx = p.vz = p.vy = 0;
    p.heading = Math.atan2(-m.tx, -m.tz);
    m.ph += (sp * delta) / STEP;
    const dx = -m.nx, dz = -m.nz, HIT = 0.24, half = (STEP * HIT) / 2, wall = w.dist - 0.07, ik = [];
    for (const s of [-1, 1]) { // the foot that is on the wall stays on its spot while he passes over it
      const u = (((m.ph + (s === -m.side ? 0 : 0.5)) % 1) + 1) % 1;
      const w1 = u < HIT ? 1 : u < HIT + 0.1 ? 1 - (u - HIT) / 0.1 : u > 0.88 ? (u - 0.88) / 0.12 : 0;
      if (w1 <= 0) continue;
      const g = half - (u > 0.88 ? 0 : Math.min(u, HIT) / HIT) * 2 * half, off = u > 0.88 ? 0.14 * (1 - w1) : u > HIT ? 0.12 * (1 - w1) : 0;
      ik.push({ arm: false, side: s, x: pos.x + dx * (wall - off) + m.tx * g, y: pos.y + 0.3 + (s === m.side ? 0.03 : -0.05), z: pos.z + dz * (wall - off) + m.tz * g, w: 0.96 * smooth(0, 1, w1) });
    }
    // the inner hand touches the wall as he gets on to it
    const touch = bump(0.02, 0.12, 0.3, 0.5, this.t);
    if (touch > 0.01) ik.push({ arm: true, side: m.side, x: pos.x + dx * (wall + 0.02) + m.tx * 0.3, y: pos.y + 1.12, z: pos.z + dz * (wall + 0.02) + m.tz * 0.3, w: 0.85 * touch });
    const tip = m.side * (0.4 - 0.06 * Math.min(1, this.t)), bob = 0.03 * Math.cos((m.ph - 0.36) * Math.PI * 4);
    const clip = m.side > 0 ? "pk_wallrun_r" : "pk_wallrun_l";
    this.drive(delta, { clip, time: (((m.ph % 1) + 1) % 1) * 0.52, speed: 0, rotZ: tip, rigX: m.side * 0.46, rigY: bob, ik });
    return true;
  }

  // ------------------------------------------ WALL TO WALL ------------------------------------------
  /** Another wall in that direction, within reach of a leap: the leap starts if there is one. */
  wallLeap(cm, dx, dz, reach) {
    const m = this.m, pos = this.p.mesh.position, own = m && m.nx !== undefined ? pos.x * m.nx + pos.z * m.nz : null;
    let best = null, bs = 1e9;
    for (const a of [0, 0.14, -0.14, 0.28, -0.28, 0.45, -0.45, 0.65, -0.65]) {
      const c = Math.cos(a), s = Math.sin(a), rx = dx * c - dz * s, rz = dx * s + dz * c, h = cm.rayBox(pos.x, pos.z, rx, rz, reach, pos.y);
      if (!h || (!h.nx && !h.nz) || h.dist < 0.9 || h.top < pos.y + 1.4) continue;
      const face = -(rx * h.nx + rz * h.nz);
      if (face < 0.25) continue;
      const x = pos.x + rx * h.dist, z = pos.z + rz * h.dist;
      if (m && h.nx === m.nx && h.nz === m.nz && Math.abs(x * h.nx + z * h.nz - (own - 0.62)) < 0.4 && h.dist < 2.2) continue; // the one he is on
      let free = true;
      for (let k = 1; k < 6 && free; k++) { const q = (h.dist - GAP) * (k / 6); free = !cm.resolveCollision(pos.x + rx * q, pos.z + rz * q, 0.32, pos.y + 0.3).hit; }
      if (!free) continue; // something stands between
      const score = Math.abs(a) * 4 + h.dist * 0.12 + (1 - face);
      if (score < bs) { bs = score; best = { h, x, z }; }
    }
    if (!best) return false;
    const { h, x, z } = best, x1 = x + h.nx * 0.62, z1 = z + h.nz * 0.62, d = Math.hypot(x1 - pos.x, z1 - pos.z);
    const y1 = Math.max(this.ground(x1, z1, pos.y) + 0.25, Math.min(pos.y + 0.75 - 0.13 * d, h.top - 1.85));
    const on = m && m.nx !== undefined ? { nx: m.nx, nz: m.nz } : null, l = Math.hypot(x1 - pos.x, z1 - pos.z) || 1;
    this.m = { x0: pos.x, y0: pos.y, z0: pos.z, x1, y1, z1, on, nx: h.nx, nz: h.nz, dx: (x1 - pos.x) / l, dz: (z1 - pos.z) / l, h0: this.p.heading, d, dur: 0.44 + d * 0.052 };
    this.state = "wallleap";
    this.t = 0;
    this.p.isGrounded = false;
    this.p.vx = this.p.vz = this.p.vy = 0;
    return true;
  }

  runWallLeap(delta) {
    const p = this.p, m = this.m, pos = p.mesh.position;
    this.t += delta;
    const u = Math.min(1, this.t / m.dur), e = Math.max(0, Math.min(1, (u - 0.14) / 0.76)), arc = (0.3 + 0.07 * m.d) * 4 * e * (1 - e);
    pos.x = L(m.x0, m.x1, e); pos.z = L(m.z0, m.z1, e);
    pos.y = L(m.y0, m.y1, e) + arc - 0.09 * bump(0, 0.09, 0.1, 0.2, u) - 0.1 * bump(0.88, 0.95, 0.96, 1, u);
    const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k, fly = Math.atan2(-m.dx, -m.dz), end = Math.atan2(m.nx, m.nz);
    p.heading = turn(turn(m.h0, fly, smooth(0.06, 0.34, u)), end, smooth(0.6, 0.92, u));
    p.vx = p.vz = p.vy = 0;
    const ik = [];
    if (m.on && u < 0.24) for (const s of [-1, 1]) { // both feet push off the old wall
      const w = 0.9 * (1 - smooth(0.13, 0.23, u)), rx = m.on.nz, rz = -m.on.nx;
      ik.push({ arm: false, side: s, x: m.x0 - m.on.nx * 0.53 + rx * 0.17 * s, y: m.y0 + 0.4 + 0.08 * s, z: m.z0 - m.on.nz * 0.53 + rz * 0.17 * s, w });
    }
    if (u > 0.76) { // hands and feet meet the new one
      const w = smooth(0.78, 0.93, u), rx = m.nz, rz = -m.nx, X = m.x1 - m.nx * 0.55, Z = m.z1 - m.nz * 0.55;
      for (const s of [-1, 1]) {
        ik.push({ arm: true, side: s, x: X + rx * 0.25 * s, y: m.y1 + 1.77 + 0.02 * s, z: Z + rz * 0.25 * s, w });
        ik.push({ arm: false, side: s, x: X + m.nx * 0.05 + rx * 0.17 * s, y: m.y1 + 0.42 - 0.07 * s, z: Z + rz * 0.17 * s, w: w * 0.9, pole: true });
      }
    }
    const air = bump(0.14, 0.32, 0.6, 0.86, u), rotX = -0.5 * air;
    this.drive(delta, { clip: "pk_wallleap", time: u, speed: 0, rotX, rigY: COM * (1 - Math.cos(rotX)), rigZ: -COM * Math.sin(rotX) - 0.3 * (1 - air) * (u > 0.5 || m.on ? 1 : 0), ik });
    if (u >= 1) {
      this.cphase = 0;
      this.m = { nx: m.nx, nz: m.nz };
      this.state = "climb";
      this.t = 0;
      p.heading = end;
    }
    return true;
  }

  /** Jump while on a wall. The camera says where to: at the wall = up, along it = sideways, away from it = to another wall. */
  leapOff(cm, A, D) {
    const p = this.p, m = this.m, lx = this.lookX, lz = this.lookZ, into = -(lx * m.nx + lz * m.nz), rx = m.nz, rz = -m.nx, lat = (D ? 1 : 0) - (A ? 1 : 0);
    const side = lat && into > -0.2 ? lat : into < 0.6 && into >= -0.2 ? Math.sign(lx * rx + lz * rz) : 0;
    if (into >= 0.6 && !lat) return { up: true };
    if (side) {
      if (this.quick) { // Shift: off along the wall at a run
        const vy = 3.2; this.startWallrun({ nx: m.nx, nz: m.nz }, rx * side, rz * side, vy);
        return { gone: true };
      }
      return { side, go: lat ? [rx * lat, rz * lat] : [lx, lz] };
    }
    let dx = lx, dz = lz;
    if (lat) { const a = lat * 0.9, c = Math.cos(a), s = Math.sin(a); dx = lx * c - lz * s; dz = lx * s + lz * c; }
    if (this.wallLeap(cm, dx, dz, 9.5)) return { gone: true };
    // nothing there: a big push off, the way he looks
    this.endMove(false);
    p.vx = dx * 7.4; p.vz = dz * 7.4; p.vy = 8.4;
    p.heading = Math.atan2(-dx, -dz);
    p.airTime = 0.05;
    p.anim.setBase("jump", 1);
    this.flipUsed = false;
    this.cool = 0.3;
    return { off: true };
  }

  // ---- shared: crossfade to the clip, drive its time, offset the rig, then plant limbs with IK ----
  drive(delta, o) {
    const p = this.p, rg = p.rigGroup, a = p.anim;
    p.isGrounded = false;
    p.airTime = 0;
    p.mesh.rotation.y = p.heading;
    const base = a.layers.base;
    if (base.clipId !== o.clip) { a.setBase(o.clip, o.speed ?? 0); if (this.state === "vault") a.blendFrom(0.1); } // a vault is over in half a second: the legs must be up in time
    base.speed = o.speed ?? 0;
    base.playing = true;
    if (o.time !== undefined) base.time = o.time;
    a.update(delta);
    const k = 1 - Math.exp(-14 * delta);
    if (o.com) { const c = COM * (1 - Math.cos(o.rotX || 0)); o.rigY = c; o.rigZ = -COM * Math.sin(o.rotX || 0); } // pitch round the middle, not the soles
    if (o.hang) { o.rigZ -= HANG * Math.sin(o.rotX || 0); o.rigX += HANG * Math.sin(o.rotZ || 0); } // swings from the hands
    const fade = Math.exp(-11 * delta);
    this.sx *= fade; this.sz *= fade; this.sYaw *= fade;
    rg.position.x -= this.ax; rg.position.z -= this.az; rg.position.y += this.ay; this.ay = 0;
    rg.rotation.y = (o.rotY || 0) + this.sYaw;
    rg.position.x += ((o.rigX || 0) - rg.position.x) * k;
    rg.position.y += ((o.rigY || 0) - rg.position.y) * k;
    rg.position.z += ((o.rigZ || 0) - rg.position.z) * k;
    rg.rotation.x += ((o.rotX || 0) - rg.rotation.x) * k;
    rg.rotation.z += ((o.rotZ || 0) - rg.rotation.z) * k;
    this.place(delta, this.state === "vault" ? this.m.y0 + this.m.H : this.state === "mantle" && this.m.kind ? this.m.y1 : this.state === "stand" || this.state === "slide" || this.state === "wallrun" ? Infinity : -Infinity);
    p.gunSocket.visible = false;
    if (this.state === "vault") this.sink(o.ik);
    this.applyIK(o.ik, 1);
    if (this.state === "vault") this.clearFeet();
    this.ikTail = o.ik && o.ik.length ? o.ik : null;
    this.ikTailW = 1;
  }

  /** The rest of a glide, and whatever keeps head and trunk out of the walls, as an offset of the rig. */
  place(delta, over = -Infinity) {
    const p = this.p, rg = p.rigGroup, c = Math.cos(p.heading), s = Math.sin(p.heading), put = (x, z) => { this.ax = x * c - z * s; this.az = x * s + z * c; rg.position.x += this.ax; rg.position.z += this.az; };
    p.mesh.rotation.y = p.heading;
    put(this.sx + this.kx, this.sz + this.kz);
    const ax = this.ax, az = this.az, [ox, oz] = over === Infinity ? [0, 0] : this.keepOut(over), back = Math.exp(-7 * delta);
    // out at once, back in gently
    const nx = ox ? this.kx + ox : this.kx * back, nz = oz ? this.kz + oz : this.kz * back, l = Math.hypot(nx, nz), q = l > 0.9 ? 0.9 / l : 1;
    this.kx = nx * q; this.kz = nz * q;
    rg.position.x -= ax; rg.position.z -= az;
    put(this.sx + this.kx, this.sz + this.kz);
  }

  /** The palm on the wall with the fingers up, or (edge) the fingers over an edge. */
  handOnWall(elbow, side, w, edge) {
    const r = this.p.rig, h = r.hands || (r.hands = { v: new Float32Array(14), l: r.leftArm.position.clone(), r: r.rightArm.position.clone(), on: false });
    elbow.updateWorldMatrix(true, false);
    const i = side < 0 ? 6 : 9, g = side < 0 ? 12 : 13, c = Math.cos(this.p.heading), n = Math.sin(this.p.heading), own = this.hv || (this.hv = new Float32Array(14));
    // fingers, and the way the palm looks (body: right c,-n / to the wall -n,-c)
    const fu = edge ? 0.5 : 0.96, fi = edge ? 0.85 : 0.06, fo = edge ? 0 : 0.26 * side;
    _bu.set(fo * c - fi * n, fu, -fo * n - fi * c).normalize();
    _pl.set(-n * (edge ? 0.5 : 1), edge ? -0.85 : 0, -c * (edge ? 0.5 : 1)).addScaledVector(_bu, -_pl.dot(_bu)).normalize().multiplyScalar(-side);
    elbow.getWorldQuaternion(_qp).invert();
    _bu.negate().applyQuaternion(_qp); _pl.applyQuaternion(_qp); _cr.crossVectors(_pl, _bu);
    const grip = edge ? 0.5 : 0.22, q = 1 - 0.7 * grip, lim = (v, m) => Math.max(-m, Math.min(m, v)) / q;
    const want = [Math.atan2(-_pl.z, _pl.x), lim(Math.asin(Math.max(-1, Math.min(1, _pl.y))), 1.15), lim(Math.atan2(-_cr.y, _bu.y), 0.6), grip];
    for (let k = 0; k < 4; k++) { const a = k < 3 ? i + k : g, d = k ? want[k] - own[a] : Math.atan2(Math.sin(want[0] - own[a]), Math.cos(want[0] - own[a])); own[a] += d * 0.35; h.v[a] = own[a] * w; }
    h.on = true;
  }

  /** Feet flat against the wall, toes up and turned out. */
  footOnWall(ankle, side, w) {
    if (!ankle) return;
    ankle.parent.updateWorldMatrix(true, false);
    ankle.parent.getWorldQuaternion(_qp).invert();
    _qf.setFromEuler(_ef.set(0.62, this.p.heading - side * 0.28, 0, "YXZ"));
    ankle.quaternion.slerp(_qp.multiply(_qf), w);
  }

  /** The hand that carries him over has to reach the top: the body comes down to it, the hips stay clear. */
  sink(list) {
    const m = this.m, r = this.p.rig;
    let d = 0;
    for (const e of list || []) {
      if (!e.arm || e.w < 0.02) continue;
      const a = e.side < 0 ? r.leftArm : r.rightArm;
      a.updateWorldMatrix(true, false);
      _jp.setFromMatrixPosition(a.matrixWorld);
      const h = Math.hypot(_jp.x - e.x, _jp.z - e.z), v = _jp.y - e.y;
      if (h < 0.56) d = Math.max(d, (v - Math.sqrt(0.56 * 0.56 - h * h)) * e.w);
    }
    if (!(d > 0)) return;
    r.pelvis.updateWorldMatrix(true, false);
    this.ay = Math.max(0, Math.min(d, 0.3, _jp.setFromMatrixPosition(r.pelvis.matrixWorld).y - m.y0 - m.H - 0.27));
    this.p.rigGroup.position.y -= this.ay;
  }

  /** Over an obstacle: no foot goes through it, the knee folds until the foot is above the top. */
  clearFeet() {
    const m = this.m, r = this.p.rig, far = m.edge + m.depth;
    if (!(m.H > 0) || m.kind === "precision") return;
    for (const [hip, knee] of [[r.leftLeg, r.lKnee], [r.rightLeg, r.rKnee]]) {
      knee.updateWorldMatrix(true, false);
      _jp.set(0, -0.35, 0).applyMatrix4(knee.matrixWorld);
      const s = (_jp.x - m.x0) * m.fx + (_jp.z - m.z0) * m.fz;
      const up = smooth(m.edge - 0.5, m.edge - 0.08, s) * (Number.isFinite(far) ? 1 - smooth(far + 0.05, far + 0.5, s) : 1), y = L(m.y0, m.y0 + m.H + 0.1, up);
      if (up > 0 && (_jp.y < y || knee.matrixWorld.elements[13] < y - 0.04)) limbIK(hip, knee, _jp.x, Math.max(y, _jp.y), _jp.z, 0.39, 0.35, true, 1, _pole.set(m.fx * 0.35, 1, m.fz * 0.35));
    }
  }

  applyIK(list, scale) {
    if (!list || !list.length) return;
    const r = this.p.rig;
    this.p.mesh.updateWorldMatrix(true, true);
    for (const e of list) {
      const w = e.w * scale;
      let pole = null;
      const k = e.pole ? e.pk ?? 1 : 0; // how much of the pole: none of it in the run up a wall
      if (k > 0.01) { // on a wall the knees come up in front of him, a little open, and the elbows hang down and out
        const c = Math.cos(this.p.heading), n = Math.sin(this.p.heading), x = (e.arm ? 0.75 : 0.26) * e.side, z = e.arm ? 0.45 : -0.5;
        pole = _pole.set(x * c + z * n, e.arm ? -0.6 : 0.5, -x * n + z * c);
      }
      if (e.arm) {
        const el = e.side < 0 ? r.lElbow : r.rElbow;
        limbIK(e.side < 0 ? r.leftArm : r.rightArm, el, e.x, e.y, e.z, 0.285, L(0.3, 0.24, k), false, w, pole, k);
        if (pole && e.pole !== "pipe" && w * k > 0.3) this.handOnWall(el, e.side, Math.min(1, w * k * 1.2), e.pole === "edge");
      } else {
        limbIK(e.side < 0 ? r.leftLeg : r.rightLeg, e.side < 0 ? r.lKnee : r.rKnee, e.x, e.y, e.z, 0.39, L(0.4, 0.35, k), true, w, pole, k);
        if (pole) this.footOnWall(e.side < 0 ? r.lAnkle : r.rAnkle, e.side, w * k);
      }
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
      this.ax = this.az = 0; this.place(delta);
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
    rg.rotation.set(-this.flipDir * e, kd === "twist" ? Math.PI * 2 * smooth(0.12, 0.86, u) : 0, 0); // a full turn round his own length on the way over
    rg.position.copy(_d.set(0, -COM, 0).applyEuler(rg.rotation)); rg.position.y += COM;
    this.ax = this.az = 0; this.place(delta);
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
