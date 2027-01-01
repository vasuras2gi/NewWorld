import * as THREE from 'three';
import { BONE_LIST, BONE_MASKS, animLibrary, evalCubicBezier } from './AnimationClips';
import { mocap, sampleDense, rootAt } from './Mocap';
import { LocoState, setFeet } from './Locomotion';
import { strikeContact } from './Reach';
import { dizzyLayer, isDucking } from '../engine/MeleeBalance';
import { addTurn, gapOf, mixTurn, toE, toQ } from './Rot';

const TWO_PI = Math.PI * 2;
const wrapAngle = (a) => {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
};

const near = (a, b) => (Math.abs(b - a) > Math.PI ? a + TWO_PI * Math.round((b - a) / TWO_PI) : a);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const ZERO3 = [0, 0, 0];

// non-uniform Catmull-Rom (cubic Hermite) through 4 keys: velocity carries through each key,
// so looping cycles flow instead of easing to a stop at every key (the "robot" look)
function hermite(v0, v1, v2, v3, t0, t1, t2, t3, u) {
  const h = t2 - t1;
  const m1 = ((v2 - v0) / Math.max(1e-4, t2 - t0)) * h;
  const m2 = ((v3 - v1) / Math.max(1e-4, t3 - t1)) * h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * m2;
}

// ankle: keep the planted foot flat, toes up at heel strike, heel lifting at push-off
function ankleTarget(pelvisPitch, upright, hip, knee, still) {
  if (!upright) return -0.28; // airborne / lying: relaxed, slightly pointed
  const h = pelvisPitch + hip;
  const shin = h + knee; // world pitch of the shin (+ = foot ahead of knee)
  const flat = -shin;
  const t = still ? flat : shin > 0 ? flat * 0.72 : h < -0.05 ? flat * 0.64 : flat;
  return clamp(t, -0.75, still ? 0.7 : 0.42);
}
const _fa = new THREE.Quaternion(), _fb = new THREE.Quaternion(), _fe = new THREE.Euler(0, 0, 0, "YXZ");
/** Turns the ankle by `a`, and takes out the sideways tilt a splayed leg would give the sole. */
function setAnkle(r, leg, knee, ankle, a, upright) {
  ankle.rotation.set(a, 0, 0);
  if (!upright) return;
  _fa.copy(r.pelvis.quaternion).multiply(leg.quaternion).multiply(knee.quaternion);
  _fb.copy(_fa).multiply(ankle.quaternion);
  _fe.setFromQuaternion(_fb, "YXZ");
  if (Math.abs(_fe.z) > 0.6) return;
  _fe.z = 0;
  ankle.quaternion.copy(_fa.invert()).multiply(_fb.setFromEuler(_fe));
}

// the blade in the hand: a motion that knows nothing of it leaves it where it is
function blendBlade(to, from, w) {
  const ba = to.bw * (1 - w), bb = from.bw * w, bs = ba + bb;
  if (bs < 0.001) return;
  const A = to.bq, B = from.bq, sg = A[0] * B[0] + A[1] * B[1] + A[2] * B[2] + A[3] * B[3] < 0 ? -1 : 1;
  let l = 0;
  for (let n = 0; n < 4; n++) { A[n] = (A[n] * ba * sg + B[n] * bb) / bs; l += A[n] * A[n]; }
  l = Math.sqrt(l) || 1;
  for (let n = 0; n < 4; n++) A[n] /= l;
  to.g2 = (to.g2 * ba + from.g2 * bb) / bs;
  to.bw = Math.max(to.bw, bs);
}

// collar bones, wrists and fists: a motion that knows nothing of them lets them go back to rest
function blendHands(to, from, w) {
  const a = to.hw * (1 - w), b = from.hw * w, s = a + b;
  if (s > 0.001) for (let n = 0; n < NHX; n++) to.hx[n] = (to.hx[n] * a + from.hx[n] * b) / s;
  to.hw = s;
}

const LOCO_ANY = /^(loco|walk|run|jog|idle$|crouch)/;
const _r0 = [0, 0], _r1 = [0, 0];
const STAND = /^(idle|guard_|crouch$|cover_)/;
const GAIT = { walk: 1, jog: 1, run: 1 };

// everything that is walking, running, strafing or backing off goes through the recorded gait blend
const LOCO = { loco: 'loco', loco_crouch: 'loco_crouch' };
for (const id of ['walk', 'jog', 'run', 'strafe_left', 'strafe_right', 'walk_back', 'walk_fl', 'walk_fr', 'walk_bl', 'walk_br']) LOCO[id] = 'loco';
for (const id of ['crouch_walk', 'crouch_walk_f', 'crouch_walk_b', 'crouch_walk_l', 'crouch_walk_r', 'crouch_walk_fl', 'crouch_walk_fr', 'crouch_walk_bl', 'crouch_walk_br']) LOCO[id] = 'loco_crouch';
const _qa = new THREE.Quaternion(), _ea = new THREE.Euler(), _g3 = [0, 0, 0], _t3 = [0, 0, 0];

const NHX = 14;
/** Expression that a clip asks for at 0..1: the last of its [t, name] marks. */
const faceOf = (F, u) => { let f = ''; for (let i = 0; i < F.length; i++) if (u >= F[i][0]) f = F[i][1]; return f; };
export function createEmptyPose() {
  const p = { pelvisX: 0, pelvisY: 0.84, pelvisZ: 0, footW: 0, lAnkle: [0, 0, 0], rAnkle: [0, 0, 0], bw: 0, g2: 0, bq: [0, 0, 0, 1], hw: 0, hx: new Float32Array(NHX) }; // b..: blade in the hand, h..: shoulders, wrists, fists (see Mocap)
  for (let i = 0; i < BONE_LIST.length; i++) p[BONE_LIST[i]] = [0, 0, 0];
  return p;
}

// a pose as one flat row of numbers: 3 for the hips' place, 3 per joint
const NV = 3 + BONE_LIST.length * 3;
function vecOf(p, v) {
  v[0] = p.pelvisX; v[1] = p.pelvisY; v[2] = p.pelvisZ;
  for (let b = 0, i = 3; b < BONE_LIST.length; b++, i += 3) { const r = p[BONE_LIST[b]]; v[i] = r[0]; v[i + 1] = r[1]; v[i + 2] = r[2]; }
}
const NJ = BONE_LIST.length, NL = 3 + NHX; // turning joints; numbers that are plain distances: hips' place, shoulders, wrists, fists

export class AnimationController {
  constructor(rig) {
    this.rig = rig;
    this.playbackRate = 1.0;

    this.layers = {
      base: { clipId: 'idle', time: 0, speed: 1, weight: 1, playing: true },
      action: { clipId: null, time: 0, speed: 1, weight: 0, fadeOut: 0.12, playing: false, hitN: 0, onHit: null },
      impact: { clipId: null, time: 0, speed: 1, weight: 0, fadeOut: 0.12, playing: false },
    };

    this.finalPose = createEmptyPose();
    this.prevPose = createEmptyPose();
    this.layerPose = createEmptyPose();
    this.manualPose = null;

    // Seamless Ragdoll -> Keyframe Animation Blend Buffer
    this.ragdollSnapPose = createEmptyPose();
    this.ragdollBlend = 0;
    this.ragdollBlendDur = 0.42;
    this.dizzy = null; // reeling from a blow, see MeleeBalance.startDizzy

    // measured ground speed (from the rig's world position) drives gait choice + stride match
    this.groundSpeed = 0;
    this._amp = 1;
    this._rate = 1;

    // recorded-motion state: gait blend, momentum lean, landing dip, inertial blend offsets
    this.loco = new LocoState();
    this.moveDir = 0;
    this.lean = [0, 0];
    this.dip = 0; this.dipV = 0;
    this.feet = null;      // set to {} to put the feet on the real ground (near characters)
    this.iv = { out: new Float32Array(NV), t: 0, T: 0.2, on: false, pend: false, // out: the shown pose as one row of numbers
      q: new Float64Array(NJ * 4), oq: new Float64Array(NJ * 4), fq: new Float64Array(NJ * 4), // joints: now, last shown, first of the new motion
      l: new Float32Array(NL), ol: new Float32Array(NL), fl: new Float32Array(NL),
      vel: new Float32Array(NJ * 3 + NL), x0: new Float32Array(NJ * 3 + NL), v0: new Float32Array(NJ * 3 + NL) };
    this.inertAsk = 0;
    this.fresh = false;
    this.lead = 0;         // fighting stance: 0 left foot in front, 1 right foot (moves and stances then play mirrored)
    this.foe = null;       // rig of the enemy the current strike is aimed at
    this.holds = [];       // what the arms carry over the legs' motion: { id, mask, max, w, t }
    this.blade = { q: new THREE.Quaternion(), goal: new THREE.Quaternion(), off: new THREE.Quaternion(), t: 1, T: 0.16, grip: 1, cut: 0, lost: 0, on: false };
  }

  /** next frame starts from the pose on screen and lets the difference die out (no crossfade, no pop) */
  blendFrom(dur = 0.16) { this.inertAsk = Math.max(this.inertAsk, dur); this.blade.cut = Math.max(this.blade.cut, dur); }

  /** arms (and blade) of a looping clip laid over walking and running; call every frame, null lets go */
  hold(id, mask = 'upper', max = 1) {
    let has = false;
    for (const h of this.holds) { h.want = h.id === id && h.mask === mask ? max : 0; if (h.want) has = true; }
    if (id && !has) this.holds.push({ id, mask, want: max, max, u: 0, w: 0, t: 0 });
  }

  /** fists up over walking legs, for as long as it is asked for (call it every frame of the fight) */
  guard(id) { this.hold(id, 'upper', 0.86); this.guardFor = 0.3; }

  _carry(dt) {
    if (this.guardFor > 0 && (this.guardFor -= dt) <= 0) this.hold(null);
    const H = this.holds;
    for (let i = 0; i < H.length; i++) {
      const h = H[i];
      h.u = clamp(h.u + (h.want ? dt : -dt) / 0.36, 0, 1);
      h.w = h.max * h.u * h.u * (3 - 2 * h.u);
      if (!h.want && h.u <= 0) { H.splice(i--, 1); continue; }
      const clip = animLibrary.getClip(this.side(h.id));
      if (!clip.dense) continue;
      h.t = (h.t + dt / clip.duration) % 1;
      this.sampleClip(clip, h.t, this.prevPose);
      if (clip.dense.hands && h.mask === 'upper') { // a bladed stance over legs that walk straight: the chest keeps most of its own turn, the eyes stay on him
        const pv = this.prevPose, y = wrapAngle(pv.pelvis[1] - this.finalPose.pelvis[1]) * 0.7;
        pv.spine[1] += y; pv.head[1] += wrapAngle(pv.pelvis[1] - this.finalPose.pelvis[1]) - y;
      }
      this.blendPose(this.finalPose, this.prevPose, h.mask, h.w);
    }
  }

  /** turns the blade in the hand the way the motion wants it; says how firmly the left hand holds the grip (-1: motion without a blade) */
  applyBlade(socket, dt) {
    const b = this.blade, f = this.finalPose;
    if (f.bw < 0.001) { // between two motions that know the blade: it stays as it was
      if (!b.on || (b.lost += dt) > 0.3) { b.on = false; return -1; }
      socket.quaternion.copy(b.q);
      return b.grip;
    }
    b.lost = 0;
    const ox = b.goal.x, oy = b.goal.y, oz = b.goal.z, ow = b.goal.w;
    b.goal.set(f.bq[0], f.bq[1], f.bq[2], f.bq[3]);
    if (!b.on) { b.on = true; b.t = b.T; b.grip = f.g2; }
    else if (b.cut || Math.abs(ox * b.goal.x + oy * b.goal.y + oz * b.goal.z + ow * b.goal.w) < 0.94) {
      b.off.copy(b.goal).invert().multiply(b.q); // from where it is now into the new motion, without a jump
      b.t = 0; b.T = b.cut ? clamp(b.cut * 1.1, 0.15, 0.44) : 0.16;
    }
    b.cut = 0;
    b.q.copy(b.goal);
    if (b.t < b.T) {
      b.t += dt;
      const u = Math.min(1, b.t / b.T);
      b.q.multiply(_qa.identity().slerp(b.off, 1 - u * u * u * (10 - 15 * u + 6 * u * u)));
    }
    b.grip += (f.g2 - b.grip) * (1 - Math.exp(-22 * dt));
    socket.quaternion.copy(b.q);
    return b.grip;
  }

  _inertia(dt) {
    const f = this.finalPose, n = this.iv, q = n.q, oq = n.oq, l = n.l, ol = n.ol, vel = n.vel, x0 = n.x0, v0 = n.v0, R = NJ * 3;
    for (let b = 0; b < NJ; b++) toQ(f[BONE_LIST[b]], q, b * 4);
    l[0] = f.pelvisX; l[1] = f.pelvisY; l[2] = f.pelvisZ;
    for (let i = 0; i < NHX; i++) l[3 + i] = f.hx[i] * f.hw;
    const fresh = this.fresh && dt > 1e-4;
    if (this.inertAsk && fresh) {
      // carry on exactly as the last frame was moving; the difference to the new motion is let go from there
      n.fq.set(q); n.fl.set(l); v0.set(vel);
      for (let b = 0; b < NJ; b++) { const k = b * 3, j = b * 4; addTurn(oq, j, vel[k] * dt, vel[k + 1] * dt, vel[k + 2] * dt); gapOf(oq, j, q, j, x0, k); }
      for (let i = 0; i < NL; i++) x0[R + i] = ol[i] + vel[R + i] * dt - l[i];
      n.pend = true; n.t = 0; n.T = this.inertAsk; n.on = true;
    } else if (n.on) {
      if (n.pend) { // second frame: now the speed of the new motion is known too
        n.pend = false;
        const cap = Math.min(14, 1.75 / n.T), d = Math.max(1e-3, dt);
        for (let b = 0; b < NJ; b++) {
          const k = b * 3;
          gapOf(q, b * 4, n.fq, b * 4, _g3, 0);
          for (let c = 0; c < 3; c++) v0[k + c] = clamp(v0[k + c] - _g3[c] / d, -cap, cap);
        }
        for (let i = 0; i < NL; i++) { const lim = i < 3 ? 1.6 : i < 9 ? 0.8 : cap; v0[R + i] = clamp(v0[R + i] - (l[i] - n.fl[i]) / d, -lim, lim); }
      }
      n.t += dt;
    }
    this.inertAsk = 0;
    if (n.on) {
      // minimum-jerk curves: gap and speed both leave and arrive without a corner
      const u = Math.min(1, n.t / n.T), u3 = u * u * u, X = 1 - u3 * (10 - 15 * u + 6 * u * u), V = n.pend ? 0 : n.T * (u - u3 * (6 - 8 * u + 3 * u * u));
      if (u >= 1) n.on = false;
      else {
        for (let b = 0; b < NJ; b++) {
          const k = b * 3, r = f[BONE_LIST[b]];
          addTurn(q, b * 4, x0[k] * X + v0[k] * V, x0[k + 1] * X + v0[k + 1] * V, x0[k + 2] * X + v0[k + 2] * V);
          toE(q, b * 4, r, r);
        }
        for (let i = 0; i < NL; i++) l[i] += x0[R + i] * X + v0[R + i] * V;
        f.pelvisX = l[0]; f.pelvisY = l[1]; f.pelvisZ = l[2];
        for (let i = 0; i < NHX; i++) f.hx[i] = l[3 + i];
        f.hw = 1;
      }
    }
    if (fresh) {
      for (let b = 0; b < NJ; b++) { const k = b * 3; gapOf(q, b * 4, oq, b * 4, vel, k); for (let c = 0; c < 3; c++) vel[k + c] = clamp(vel[k + c] / dt, -25, 25); }
      for (let i = 0; i < NL; i++) vel[R + i] = clamp((l[i] - ol[i]) / dt, -25, 25);
    } else vel.fill(0);
    oq.set(q); ol.set(l); vecOf(f, n.out);
    this.fresh = true;
  }

  /** the root just turned by -d in one frame: show the old facing and swing round from there */
  yawFrom(d) { d = wrapAngle(d); if (Math.abs(d) > 0.05) this.yawOff = clamp((this.yawOff || 0) + d, -2.8, 2.8); }

  /** knees give under a landing; v = downward speed m/s */
  land(v) { this.dipV += Math.min(2.6, v * 0.19); }

  _measureSpeed(delta) {
    const e = this.rig.group && this.rig.group.matrixWorld && this.rig.group.matrixWorld.elements;
    if (!e) return;
    const x = e[12], z = e[14];
    if (this._px !== undefined && delta > 1e-4) {
      const raw = Math.hypot(x - this._px, z - this._pz) / delta;
      if (raw < 30) {
        const k = 1 - Math.exp(-13 * delta), ovx = this._vx || 0, ovz = this._vz || 0;
        this._vx = ovx + ((x - this._px) / delta - ovx) * k;
        this._vz = ovz + ((z - this._pz) / delta - ovz) * k;
        this.groundSpeed = Math.hypot(this._vx, this._vz);
        const rv = this.rig._v || (this.rig._v = { x: 0, z: 0 }); rv.x = this._vx; rv.z = this._vz; // a ragdoll starts with it
        // body axes on the ground: forward = -Z
        const n = Math.hypot(e[8], e[10]) || 1, fx = -e[8] / n, fz = -e[10] / n;
        if (this.groundSpeed > 0.25) this.moveDir = Math.atan2(-this._vx * fz + this._vz * fx, this._vx * fx + this._vz * fz);
        const yaw = Math.atan2(fx, fz), dy = this._yaw === undefined ? 0 : wrapAngle(yaw - this._yaw) / delta;
        this._yaw = yaw;
        this.turnRate = (this.turnRate || 0) + (clamp(dy, -9, 9) - (this.turnRate || 0)) * (1 - Math.exp(-10 * delta));
        // momentum: lean into a start or a turn, sit back into a stop
        const ax = (this._vx - ovx) / delta, az = (this._vz - ovz) / delta, kl = 1 - Math.exp(-7 * delta);
        this.lean[0] += (clamp((ax * fx + az * fz) * 0.011, -0.2, 0.24) - this.lean[0]) * kl;
        this.lean[1] += (clamp((-ax * fz + az * fx) * 0.009, -0.17, 0.17) - this.lean[1]) * kl;
      }
      this._still = this.groundSpeed < 0.2 ? (this._still || 0) + delta : 0;
    }
    this._px = x;
    this._pz = z;
  }

  // walk / jog / sprint chosen from how fast the body really moves (with hysteresis)
  _gait(id) {
    if (mocap.ready && LOCO[id]) return this._still > 0.5 ? (LOCO[id] === 'loco' ? 'idle' : 'crouch') : LOCO[id];
    if (!GAIT[id]) return id;
    // asked to walk but the body hasn't moved for half a second: stand, don't moonwalk in place
    if (this._still > 0.5) return "idle";
    const v = this.groundSpeed;
    if (v < 0.6) {
      this._gaitCur = id;
      return id;
    }
    let g = this._gaitCur && GAIT[this._gaitCur] ? this._gaitCur : id;
    if (g === "walk") {
      if (v > 3.3) g = v > 7.4 ? "run" : "jog";
    } else if (g === "jog") {
      if (v < 2.7) g = "walk";
      else if (v > 7.4) g = "run";
    } else if (v < 6.6) g = v < 2.7 ? "walk" : "jog";
    this._gaitCur = g;
    return g;
  }

  // Directly drives the character's real rig (with hair/cap/outfit!) from live PBD physics
  applyRagdollPose(pose, delta = 0.016) {
    const r = this.rig;
    const k = 1 - Math.exp(-36 * Math.min(delta, 0.033));

    r.pelvis.position.x = THREE.MathUtils.lerp(r.pelvis.position.x, pose.pelvisX ?? 0, k);
    r.pelvis.position.y = THREE.MathUtils.lerp(r.pelvis.position.y, pose.pelvisY ?? 0.84, k);
    r.pelvis.position.z = THREE.MathUtils.lerp(r.pelvis.position.z, pose.pelvisZ ?? 0, k);

    for (let i = 0; i < BONE_LIST.length; i++) {
      const b = BONE_LIST[i];
      const joint = r[b];
      if (!joint) continue;
      const rot = pose[b] || [0, 0, 0];
      joint.quaternion.slerp(_qa.setFromEuler(_ea.set(rot[0], rot[1], rot[2])), k);
    }
    if (r.hands && r.hands.on) { this.finalPose.hw = 0; this.applyHands(this.finalPose, k); }
    if (r.lAnkle) {
      r.lAnkle.rotation.x += (-0.3 - r.lAnkle.rotation.x) * k * 0.5;
      r.rAnkle.rotation.x += (-0.3 - r.rAnkle.rotation.x) * k * 0.5;
    }
  }

  // Snapshots the exact resting ragdoll pose & smoothly blends into Get-Up or Downed animation!
  beginRagdollBlendOut(pose, duration = 0.42) {
    this.dizzy = null;
    this.ragdollSnapPose.pelvisX = pose.pelvisX ?? 0;
    this.ragdollSnapPose.pelvisY = pose.pelvisY ?? 0.2;
    this.ragdollSnapPose.pelvisZ = pose.pelvisZ ?? 0;
    for (let i = 0; i < BONE_LIST.length; i++) {
      const b = BONE_LIST[i];
      const src = pose[b] || [0, 0, 0];
      const dst = this.ragdollSnapPose[b];
      dst[0] = src[0];
      dst[1] = src[1];
      dst[2] = src[2];
    }
    this.ragdollBlend = 1.0;
    this.ragdollBlendDur = Math.max(0.12, duration);
    this.fresh = false; this.iv.on = false;
    // Snap rig immediately on transition frame so rootYaw change is 100% invisible!
    this.applyToRig(this.ragdollSnapPose, 0.016, true);
  }

  /** the version of a clip for the way he stands now */
  side(id) {
    if (!this.lead) return id;
    const t = id + '~m';
    return animLibrary.clips[t] ? t : id;
  }

  /** a move that steps through leaves him with the other foot in front */
  _stepped() {
    const a = this.layers.action, c = a.playing && a.clipId ? animLibrary.getClip(a.clipId) : null;
    if (c && c.swap && a.time > c.duration * (c.free ?? 0.6) * 0.85) this.lead ^= 1;
  }

  /** the steps of a recorded move carry the body (`mesh`) along; they are stretched or shortened a little so that
      the blow meets `foe` ({x, z}) at the right distance, and they never go through him */
  _walk(dt, clip, t0, t1) {
    const a = this.layers.action, m = a.mesh, D = clip.duration, k = m.scale.y || 1, p = m.position;
    rootAt(clip, t0 / D, _r0); rootAt(clip, t1 / D, _r1);
    let z = (_r1[0] - _r0[0]) * k; const x = (_r1[1] - _r0[1]) * k;
    if (a.foe) {
      const d = Math.hypot(a.foe.x - p.x, a.foe.z - p.z), h = clip.hits && clip.hits.find((q) => q.t * D > t0);
      if (h && d < 4) {
        rootAt(clip, h.t, _r1);
        const err = d - (h.gap || 0.9) * k - (_r1[0] - _r0[0]) * k, left = (h.t * D - t0) / a.speed;
        z += clamp((err * dt) / Math.max(dt, left * 0.62), -1.7 * dt, (clip.hop ? 7 : 4.6) * dt);
      }
      if (z > 0) z = Math.min(z, Math.max(0, d - 0.56));
    }
    const s = Math.sin(m.rotation.y), c = Math.cos(m.rotation.y);
    p.x += -s * z + c * x;
    p.z += -c * z - s * x;
  }

  /** from how far away a move can be started so that its own steps bring him to the enemy */
  reachOf(id) {
    const c = animLibrary.getClip(id), h = c.hits && c.hits[0];
    if (!h || !c.root) return 1.7;
    rootAt(c, h.t, _r1);
    return ((h.gap || 0.9) + Math.max(0, _r1[0])) * (this.rig.group?.scale.y || 1) + (c.hop ? 1.1 : 0.5);
  }

  /** nothing playing, or the move has let go: the next one of a string may start */
  isFree() {
    const a = this.layers.action;
    if (!a.playing || !a.clipId) return true;
    const c = animLibrary.getClip(a.clipId);
    return !!c.free && a.time >= c.free * c.duration;
  }

  setBase(clipId, speed = 1) {
    clipId = this._gait(clipId);
    if (this.lead) {
      // walking off ends the stance; standing on guard keeps it
      if (LOCO_ANY.test(clipId) && !this.layers.action.playing) { if ((this._off = (this._off || 0) + 1) > 24) { this.lead = 0; if (this.holds.length) this.blendFrom(0.3); } } else this._off = 0;
      clipId = this.side(clipId);
    }
    const base = this.layers.base;
    if (base.clipId !== clipId) {
      const oldClip = base.clipId ? animLibrary.getClip(base.clipId) : null;
      const newClip = animLibrary.getClip(clipId);
      const gaitToGait = !!(oldClip && oldClip.loop && newClip.loop && oldClip.stride && newClip.stride);
      // one motion flows into the next: no crossfade, the old movement keeps its speed and dies out
      const walks = !!oldClip && (!!oldClip.loco || !!newClip.loco);
      this.blendFrom(!newClip.loop ? 0.2 : oldClip && oldClip.loco && !newClip.loco ? 0.5 : walks || gaitToGait ? 0.4 : 0.42);
      if (newClip.loco && oldClip && !oldClip.loco && this.groundSpeed < 2.5) this._setOff = true;

      base.clipId = clipId;
      // keep the feet in step across walk/run/strafe (every gait starts on left heel strike);
      // idle-type loops start at a random phase so crowds don't breathe in unison
      base.time = gaitToGait
        ? ((base.time / Math.max(0.01, oldClip.duration)) % 1) * newClip.duration
        : newClip.loop && !newClip.stride
          ? Math.random() * newClip.duration
          : 0;
    }
    base.speed = speed;
    base.playing = true;
    base.weight = 1;
  }

  playAction(clipId, { speed = 1, onHit = null, mesh = null, foe = null } = {}) {
    const a = this.layers.action;
    this._stepped();
    a.id = clipId;
    clipId = this.side(clipId);
    const c = animLibrary.getClip(clipId), real = c.dense && c.dense.hands;
    // recorded moves start from a guard: the last one flows into the wind-up and is gone well before the blow
    this.blendFrom(real ? clamp((c.hits ? (c.hits[0].t * c.duration) / speed : 0.36) * 0.66, 0.15, 0.3) : c.category === 'combat' ? 0.11 : 0.18);
    a.mesh = mesh; a.foe = foe; // the body its steps move, and who it is aimed at
    a.clipId = clipId;
    a.time = 0;
    a.speed = speed;
    a.weight = 1;
    a.playing = true;
    a.hitN = 0;
    a.onHit = onHit;
    a.cancel = 0;
  }

  // ease the action layer out instead of cutting it (a gesture interrupted by walking away)
  cancelAction(dur = 0.2) {
    const a = this.layers.action;
    if (!a.playing) return;
    a.cancel = a.cancelMax = Math.max(0.05, dur);
  }

  playImpact(clipId, speed = 1) {
    const imp = this.layers.impact;
    this.blendFrom(0.07);
    imp.clipId = clipId;
    imp.time = 0;
    imp.speed = speed;
    imp.weight = 1;
    imp.playing = true;
  }

  stopOverlays() {
    if (this.layers.action.playing || this.layers.impact.playing) this.blendFrom(0.2);
    this.layers.action.playing = false;
    this.layers.action.clipId = null;
    this.layers.impact.playing = false;
    this.layers.impact.clipId = null;
  }

  isActionPlaying() {
    return this.layers.action.playing;
  }

  isImpactPlaying() {
    return this.layers.impact.playing;
  }

  getActionProgress() {
    const a = this.layers.action;
    if (!a.playing || !a.clipId) return 0;
    const clip = animLibrary.getClip(a.clipId);
    return Math.min(1, a.time / Math.max(0.01, clip.duration));
  }

  sampleClip(clip, normT, outPose) {
    if (clip.dense) { sampleDense(clip.dense, normT, outPose); return; }
    outPose.footW = 0; outPose.bw = 0; outPose.hw = 0;
    const keys = clip.keys;
    if (!keys || keys.length === 0) return;
    if (clip.loop && keys.length >= 3 && !keys[0].curve) {
      this.sampleLoop(clip, normT, outPose);
      return;
    }

    let k0 = keys[0];
    let k1 = keys[keys.length - 1];
    for (let i = 0; i < keys.length - 1; i++) {
      if (normT >= keys[i].t && normT <= keys[i + 1].t) {
        k0 = keys[i];
        k1 = keys[i + 1];
        break;
      }
    }

    const span = Math.max(0.0001, k1.t - k0.t);
    const linearT = THREE.MathUtils.clamp((normT - k0.t) / span, 0, 1);
    const alpha = evalCubicBezier(linearT, k0.curve);

    outPose.pelvisX = (k0.pose.pelvisX ?? 0) + ((k1.pose.pelvisX ?? 0) - (k0.pose.pelvisX ?? 0)) * alpha;
    outPose.pelvisY = (k0.pose.pelvisY ?? 0.84) + ((k1.pose.pelvisY ?? 0.84) - (k0.pose.pelvisY ?? 0.84)) * alpha;
    outPose.pelvisZ = (k0.pose.pelvisZ ?? 0) + ((k1.pose.pelvisZ ?? 0) - (k0.pose.pelvisZ ?? 0)) * alpha;

    for (let i = 0; i < BONE_LIST.length; i++) {
      const b = BONE_LIST[i];
      const a0 = k0.pose[b] || [0, 0, 0];
      const a1 = k1.pose[b] || [0, 0, 0];
      const dst = outPose[b];
      dst[0] = a0[0] + (a1[0] - a0[0]) * alpha;
      dst[1] = a0[1] + (a1[1] - a0[1]) * alpha;
      dst[2] = a0[2] + (a1[2] - a0[2]) * alpha;
    }
  }

  sampleLoop(clip, normT, outPose) {
    const keys = clip.keys;
    const n = keys[keys.length - 1].t >= 0.9999 ? keys.length - 1 : keys.length; // last key repeats the first
    const p = ((normT % 1) + 1) % 1;
    let i = n - 1;
    for (let k = 0; k < n; k++) if (keys[k].t <= p) i = k;
    const K = (j) => keys[((j % n) + n) % n];
    const T = (j) => keys[((j % n) + n) % n].t + Math.floor(j / n);
    const k0 = K(i - 1), k1 = K(i), k2 = K(i + 1), k3 = K(i + 2);
    const t0 = T(i - 1), t1 = T(i), t2 = T(i + 1), t3 = T(i + 2);
    const pp = p < t1 ? p + 1 : p;
    const u = clamp((pp - t1) / Math.max(1e-4, t2 - t1), 0, 1);
    const a = k0.pose, b = k1.pose, c = k2.pose, d = k3.pose;
    outPose.pelvisX = hermite(a.pelvisX ?? 0, b.pelvisX ?? 0, c.pelvisX ?? 0, d.pelvisX ?? 0, t0, t1, t2, t3, u);
    outPose.pelvisY = hermite(a.pelvisY ?? 0.84, b.pelvisY ?? 0.84, c.pelvisY ?? 0.84, d.pelvisY ?? 0.84, t0, t1, t2, t3, u);
    outPose.pelvisZ = hermite(a.pelvisZ ?? 0, b.pelvisZ ?? 0, c.pelvisZ ?? 0, d.pelvisZ ?? 0, t0, t1, t2, t3, u);
    for (let bi = 0; bi < BONE_LIST.length; bi++) {
      const bn = BONE_LIST[bi];
      const A = a[bn] || ZERO3, B = b[bn] || ZERO3, C = c[bn] || ZERO3, Dd = d[bn] || ZERO3;
      const dst = outPose[bn];
      dst[0] = hermite(A[0], B[0], C[0], Dd[0], t0, t1, t2, t3, u);
      dst[1] = hermite(A[1], B[1], C[1], Dd[1], t0, t1, t2, t3, u);
      dst[2] = hermite(A[2], B[2], C[2], Dd[2], t0, t1, t2, t3, u);
    }
  }

  // faster movement = longer AND quicker strides (like real people), not just a faster loop
  scaleGait(pose, amp, clip) {
    if (Math.abs(amp - 1) < 0.01) return;
    const lm = clip.legMean ?? 0, am = clip.armMean ?? 0;
    const kneeAmp = 1 + (amp - 1) * 0.6;
    // widen the swing around the cycle's mean: back leg extends further, not just thighs forward
    pose.leftLeg[0] = lm + (pose.leftLeg[0] - lm) * amp;
    pose.rightLeg[0] = lm + (pose.rightLeg[0] - lm) * amp;
    pose.lKnee[0] *= kneeAmp;
    pose.rKnee[0] *= kneeAmp;
    pose.leftArm[0] = am + (pose.leftArm[0] - am) * amp;
    pose.rightArm[0] = am + (pose.rightArm[0] - am) * amp;
    pose.pelvis[1] *= amp;
    pose.spine[1] *= amp;
  }

  applyScrub(clip, normT) {
    this.sampleClip(clip, THREE.MathUtils.clamp(normT, 0, 1), this.finalPose);
    this.applyToRig(this.finalPose, 0.016, true);
  }

  blendPose(targetPose, srcPose, maskName, weight, shortestAngle = false) {
    if (weight <= 0.001) return;
    const mask = BONE_MASKS[maskName] || BONE_MASKS.full;
    if (maskName !== 'lower') {
      if (srcPose.bw > 0) blendBlade(targetPose, srcPose, weight);
      if (targetPose.hw > 0 || srcPose.hw > 0) blendHands(targetPose, srcPose, weight);
    }

    for (let i = 0; i < mask.length; i++) {
      const key = mask[i];
      if (key === 'pelvisY') {
        targetPose.pelvisX = THREE.MathUtils.lerp(targetPose.pelvisX, srcPose.pelvisX, weight);
        targetPose.pelvisY = THREE.MathUtils.lerp(targetPose.pelvisY, srcPose.pelvisY, weight);
        targetPose.pelvisZ = THREE.MathUtils.lerp(targetPose.pelvisZ, srcPose.pelvisZ, weight);
        const fa = targetPose.footW * (1 - weight), fb = srcPose.footW * weight, fs = fa + fb;
        if (fs > 0.001) for (let n = 0; n < 3; n++) {
          targetPose.lAnkle[n] = (targetPose.lAnkle[n] * fa + srcPose.lAnkle[n] * fb) / fs;
          targetPose.rAnkle[n] = (targetPose.rAnkle[n] * fa + srcPose.rAnkle[n] * fb) / fs;
        }
        targetPose.footW = fs;
      } else {
        const dst = targetPose[key], src = srcPose[key];
        if (weight > 0.999 && !shortestAngle) { dst[0] = src[0]; dst[1] = src[1]; dst[2] = src[2]; }
        else mixTurn(dst, src, weight, weight > 0.5 && !shortestAngle ? src : dst); // joints turn the short way, they are not mixed angle by angle
      }
    }
  }

  wrapRootRotations() {
    ['pelvis', 'spine'].forEach((b) => {
      const j = this.rig[b];
      if (!j) return;
      j.rotation.x = wrapAngle(j.rotation.x);
      j.rotation.y = wrapAngle(j.rotation.y);
      j.rotation.z = wrapAngle(j.rotation.z);
    });
  }

  _copyPose(a, b) {
    b.pelvisX = a.pelvisX; b.pelvisY = a.pelvisY; b.pelvisZ = a.pelvisZ; b.footW = a.footW; b.bw = 0; b.hw = 0;
    for (let i = 0; i < BONE_LIST.length; i++) { const p = a[BONE_LIST[i]], q = b[BONE_LIST[i]]; q[0] = p[0]; q[1] = p[1]; q[2] = p[2]; }
    for (let n = 0; n < 3; n++) { b.lAnkle[n] = a.lAnkle[n]; b.rAnkle[n] = a.rAnkle[n]; }
  }

  // turning on the spot: small real steps instead of a statue on a turntable
  _turnSteps(baseClip, dt) {
    const want = mocap.ready && !(this.feet && this.feet.W) && !baseClip.loco && baseClip.loop && baseClip.dense && this.groundSpeed < 0.5 ? clamp((Math.abs(this.turnRate || 0) - 0.7) / 2.2, 0, 0.85) : 0;
    this._ts = (this._ts || 0) + (want - (this._ts || 0)) * (1 - Math.exp(-(want > (this._ts || 0) ? 14 : 6) * dt));
    if (this._ts < 0.02) return;
    this._copyPose(this.loco.update(baseClip.id === 'crouch' ? 'crouch' : 'stand', 0.55 + this._ts * 0.5, this.turnRate > 0 ? -1.57 : 1.57, dt), this.prevPose);
    this.blendPose(this.finalPose, this.prevPose, 'lower', this._ts);
  }

  /** collar bones move the shoulder joints; wrists and fists go to the skin (HumanBatch reads rig.hands) */
  applyHands(pose, k) {
    const r = this.rig, h = r.hands || (r.hands = { v: new Float32Array(NHX), l: r.leftArm.position.clone(), r: r.rightArm.position.clone(), on: false });
    if (!pose.hw && !h.on) return;
    let any = 0;
    for (let i = 0; i < NHX; i++) { const g = pose.hw ? pose.hx[i] * pose.hw : 0; h.v[i] += (g - h.v[i]) * k; any = Math.max(any, Math.abs(h.v[i])); }
    h.on = any > 0.001;
    if (!h.on) h.v.fill(0);
    const v = h.v;
    r.leftArm.position.set(h.l.x + v[0], h.l.y + v[1], h.l.z + v[2]);
    r.rightArm.position.set(h.r.x + v[3], h.r.y + v[4], h.r.z + v[5]);
  }

  applyToRig(pose, delta, instant = false) {
    const r = this.rig;
    const stiffness = this.layers.impact.playing || this.layers.action.playing ? 34 : 28;
    const fw = pose.footW || 0; // recorded motion is smooth already: follow it closely
    const k = instant ? 1 : 1 - Math.exp(-(stiffness + (110 - stiffness) * fw) * delta);
    if (r.leftArm.rotation.order !== 'XYZ') { r.leftArm.rotation.order = 'XYZ'; r.rightArm.rotation.order = 'XYZ'; }

    r.pelvis.position.x = THREE.MathUtils.lerp(r.pelvis.position.x, pose.pelvisX ?? 0, k);
    r.pelvis.position.y = THREE.MathUtils.lerp(r.pelvis.position.y, pose.pelvisY ?? 0.84, k);
    r.pelvis.position.z = THREE.MathUtils.lerp(r.pelvis.position.z, pose.pelvisZ ?? 0, k);

    for (let i = 0; i < BONE_LIST.length; i++) {
      const b = BONE_LIST[i];
      const joint = r[b];
      if (!joint) continue;
      const rot = pose[b] || ZERO3, jr = joint.rotation;
      // the short way round: a cartwheel or spin may be written a full turn away
      if (k > 0.999) { jr.set(rot[0], rot[1], rot[2]); continue; }
      _t3[0] = near(jr.x, rot[0]); _t3[1] = near(jr.y, rot[1]); _t3[2] = near(jr.z, rot[2]);
      mixTurn(_t3, rot, k, rot);
      jr.set(_t3[0], _t3[1], _t3[2]);
    }
    this.applyHands(pose, k);

    // anatomical limits: knees and elbows are hinges and never bend backwards
    r.lKnee.rotation.x = clamp(r.lKnee.rotation.x, -2.45, 0.02);
    r.rKnee.rotation.x = clamp(r.rKnee.rotation.x, -2.45, 0.02);
    r.lElbow.rotation.x = clamp(r.lElbow.rotation.x, -0.05, 2.6);
    r.rElbow.rotation.x = clamp(r.rElbow.rotation.x, -0.05, 2.6);

    if (r.lAnkle) {
      const pp = r.pelvis.rotation.x;
      const upright = Math.abs(pp) < 0.9 && r.pelvis.position.y > 0.42;
      const ka = instant ? 1 : 1 - Math.exp(-30 * delta);
      const still = this.groundSpeed < 0.35;
      const tl = ankleTarget(pp, upright, r.leftLeg.rotation.x, r.lKnee.rotation.x, still);
      const tr = ankleTarget(pp, upright, r.rightLeg.rotation.x, r.rKnee.rotation.x, still);
      this._al = (this._al ?? tl) + (tl - (this._al ?? tl)) * ka;
      this._ar = (this._ar ?? tr) + (tr - (this._ar ?? tr)) * ka;
      setAnkle(r, r.leftLeg, r.lKnee, r.lAnkle, this._al, upright);
      setAnkle(r, r.rightLeg, r.rKnee, r.rAnkle, this._ar, upright);
      if (fw > 0.001) {
        r.lAnkle.quaternion.slerp(_qa.setFromEuler(_ea.set(pose.lAnkle[0], pose.lAnkle[1], pose.lAnkle[2])), fw);
        r.rAnkle.quaternion.slerp(_qa.setFromEuler(_ea.set(pose.rAnkle[0], pose.rAnkle[1], pose.rAnkle[2])), fw);
      }
    }
  }

  update(delta) {
    if (this.stride > 1) {
      this._acc = (this._acc || 0) + delta;
      this._tick = ((this._tick || 0) + 1) % this.stride;
      if (this._tick !== 0) return;
      delta = this._acc;
      this._acc = 0;
    } else if (this._acc) {
      delta += this._acc;
      this._acc = 0;
    }
    if (this.manualPose) {
      this.applyToRig(this.manualPose, delta, true);
      return;
    }

    this._measureSpeed(delta);
    const dt = delta * this.playbackRate;

    const base = this.layers.base;
    const baseClip = animLibrary.getClip(base.clipId);
    // stride matching: playback follows the real ground speed so feet don't skate
    let rate = base.speed, amp = 1;
    if (baseClip.stride && this.groundSpeed > 0.5) {
      const need = (this.groundSpeed * baseClip.duration) / baseClip.stride;
      if (baseClip.gait) amp = clamp(Math.pow(need, 0.45), 0.82, 1.28);
      rate = clamp(need / amp, 0.55, 1.9);
    }
    const ks = 1 - Math.exp(-8 * delta);
    if (baseClip.stride) this._rate += (rate - this._rate) * ks;
    else this._rate = rate; // scrubbed clips (speed 0) must stay exact
    this._amp += (amp - this._amp) * ks;
    base.time += dt * this._rate;
    if (baseClip.loop) base.time %= baseClip.duration;
    else base.time = Math.min(base.time, baseClip.duration);

    if (this._setOff) { this._setOff = false; if (baseClip.loco) this.loco.stepOff(baseClip.loco, Math.max(0.8, this.groundSpeed), this.moveDir, this.iv.out); }
    if (baseClip.loco) this._copyPose(this.loco.update(baseClip.loco, this.groundSpeed, this.moveDir, dt), this.finalPose);
    else this.sampleClip(baseClip, base.time / Math.max(0.01, baseClip.duration), this.finalPose);
    this._turnSteps(baseClip, dt);
    if (baseClip.gait) this.scaleGait(this.finalPose, this._amp, baseClip);
    if (this.holds.length) this._carry(dt);

    const act = this.layers.action;
    if (act.playing && act.clipId) {
      const clip = animLibrary.getClip(act.clipId), was = act.time;
      act.time += dt * act.speed;
      const norm = Math.min(1, act.time / Math.max(0.01, clip.duration));
      if (clip.root && act.mesh) this._walk(dt, clip, was, Math.min(act.time, clip.duration));

      const hits = clip.hits, hitT = hits ? hits[act.hitN]?.t ?? 2 : act.hitN ? 2 : clip.hitTime ?? 0.42;
      if (act.onHit && norm >= hitT) act.onHit(clip, act.hitN++); // a string reports every blow

      const remaining = clip.duration - act.time;
      // flips (pitch) and spinning strikes (yaw) end a full turn round: no fade, the root is unwound at the end
      const hasFullSpin = clip._spin ?? (clip._spin = clip.keys.some((k) => Math.abs(k.pose.pelvis?.[0] || 0) > 3.1 || Math.abs(k.pose.pelvis?.[1] || 0) > 3.1));
      const real = clip.dense && clip.dense.hands, outDur = clip.fadeOutDur ?? (clip.dense ? Math.min(0.22, clip.duration * 0.34) : act.fadeOut);
      let fadeWeight = !hasFullSpin && !real && remaining < outDur ? Math.max(0, remaining / outDur) : 1;
      if (clip.fadeIn && act.time < clip.fadeIn) {
        const u = act.time / clip.fadeIn;
        fadeWeight *= u * u * (3 - 2 * u); // smoothstep in: gestures grow out of the current stance
      }
      if (act.cancel > 0) {
        act.cancel -= dt;
        const u = Math.max(0, act.cancel / (act.cancelMax || 0.2));
        fadeWeight *= u * u * (3 - 2 * u);
        if (act.cancel <= 0) { act.playing = false; act.clipId = null; act.onHit = null; }
      }

      this.sampleClip(clip, norm, this.layerPose);
      if (fadeWeight > 0.001) this.blendPose(this.finalPose, this.layerPose, clip.mask || 'upper', act.weight * fadeWeight);

      if (act.playing && act.time >= clip.duration) {
        this._stepped();
        act.playing = false;
        act.clipId = null;
        act.onHit = null;
        this.wrapRootRotations();
        this.blendFrom(real ? 0.34 : 0.18);
      }
    }

    const imp = this.layers.impact;
    if (imp.playing && imp.clipId) {
      const clip = animLibrary.getClip(imp.clipId);
      imp.time += dt * imp.speed;
      const norm = Math.min(1, imp.time / Math.max(0.01, clip.duration));
      const remaining = clip.duration - imp.time;
      const fadeWeight = remaining < imp.fadeOut ? Math.max(0, remaining / imp.fadeOut) : 1;

      this.sampleClip(clip, norm, this.layerPose);
      this.blendPose(this.finalPose, this.layerPose, clip.mask || 'upper', imp.weight * fadeWeight);

      if (imp.time >= clip.duration) {
        imp.playing = false;
        imp.clipId = null;
      }
    }

    // shoved by a blow: the legs step to catch the body instead of sliding along
    if (imp.playing && mocap.ready && !baseClip.loco && this.groundSpeed > 0.5 && this.finalPose.pelvisY > 0.55) {
      this._copyPose(this.loco.update('stand', this.groundSpeed, this.moveDir, dt), this.prevPose);
      this.blendPose(this.finalPose, this.prevPose, 'lower', clamp((this.groundSpeed - 0.5) / 1.1, 0, 0.9));
    }

    // momentum lean, landing dip, then blend out whatever the last frame showed
    const fp = this.finalPose, up = fp.pelvisY > 0.45 && Math.abs(fp.pelvis[0]) < 0.8 ? 1 : 0;
    if (up && mocap.ready) {
      const q = baseClip.loco ? 1 : 0.5;
      fp.pelvis[0] -= this.lean[0] * q * 0.55; fp.spine[0] -= this.lean[0] * q * 0.45;
      fp.pelvis[2] -= this.lean[1] * q * 0.7; fp.spine[2] -= this.lean[1] * q * 0.2;
      fp.leftLeg[0] += this.lean[0] * q * 0.55; fp.rightLeg[0] += this.lean[0] * q * 0.55;
    }
    const hd = Math.min(delta, 0.033);
    this.dipV += (-210 * this.dip - 21 * this.dipV) * hd; this.dip += this.dipV * hd;
    // A slow transition to the guard stance must not swallow the duck.
    this.rig.ducking = isDucking(this);
    if (this.rig.ducking) this.inertAsk = Math.min(0.065, this.inertAsk);
    // Nor may the legs, changing from standing to stepping under a shove, smooth the blow itself away.
    if (imp.playing) this.inertAsk = Math.min(0.07, this.inertAsk);
    const yaw = this._yaw || 0;
    dizzyLayer(fp, this, delta, Math.sin(yaw), Math.cos(yaw));
    this._inertia(delta);
    if (this.yawOff) {
      this.yawOff *= Math.exp(-15 * delta);
      if (Math.abs(this.yawOff) < 0.01) this.yawOff = 0;
      fp.pelvis[1] += this.yawOff;
    }
    if (this.feet && this.feet.W && up) {
      if (Math.abs(this.dip) > 0.004) { fp.spine[0] -= this.dip * 0.9; fp.head[0] += this.dip * 0.7; }
      // standing: both soles stay where they are on the ground and follow with real steps
      const stand = !act.playing && !imp.playing && this.groundSpeed < 0.7 && baseClip.loop && STAND.test(baseClip.id) && this.ragdollBlend <= 0.001;
      setFeet(fp, this.feet, delta, Math.max(0, this.dip), stand);
    } else if (this.feet) this.feet.idle = true;

    // Smooth Ease-Out Blend from Resting Physics Ragdoll Pose into Get-Up / Downed!
    if (this.ragdollBlend > 0.001) {
      const eased = this.ragdollBlend * this.ragdollBlend * (3 - 2 * this.ragdollBlend);
      this.blendPose(this.finalPose, this.ragdollSnapPose, 'full', eased, true);
      this.ragdollBlend = Math.max(0, this.ragdollBlend - dt / this.ragdollBlendDur);
    }

    this.applyToRig(this.finalPose, delta, false);
    if (this.rig.human) { const c = act.playing && animLibrary.getClip(act.clipId); this.rig.human.clipFace = c?.faces ? faceOf(c.faces, act.time / Math.max(0.01, c.duration)) : ''; }
    // the blow lands on the enemy, not beside him
    if (act.playing && this.foe) strikeContact(this.rig, this.foe, animLibrary.getClip(act.clipId), act.time);
  }
}
