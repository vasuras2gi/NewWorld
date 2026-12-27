import * as THREE from 'three';
import { BONE_LIST, BONE_MASKS, animLibrary, evalCubicBezier } from './AnimationClips';

const TWO_PI = Math.PI * 2;
const wrapAngle = (a) => {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
};

const lerpAngle = (a, b, t) => a + wrapAngle(b - a) * t;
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

const GAIT = { walk: 1, jog: 1, run: 1 };

export function createEmptyPose() {
  const p = { pelvisX: 0, pelvisY: 0.84, pelvisZ: 0 };
  for (let i = 0; i < BONE_LIST.length; i++) p[BONE_LIST[i]] = [0, 0, 0];
  return p;
}

export class AnimationController {
  constructor(rig) {
    this.rig = rig;
    this.playbackRate = 1.0;

    this.layers = {
      base: { clipId: 'idle', time: 0, speed: 1, weight: 1, playing: true },
      prevBase: { clipId: null, time: 0, speed: 1, fade: 0, fadeDur: 0.15 },
      action: { clipId: null, time: 0, speed: 1, weight: 0, fadeOut: 0.12, playing: false, hitFired: false, onHit: null },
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

    // measured ground speed (from the rig's world position) drives gait choice + stride match
    this.groundSpeed = 0;
    this._amp = 1;
    this._rate = 1;
  }

  _measureSpeed(delta) {
    const e = this.rig.group && this.rig.group.matrixWorld && this.rig.group.matrixWorld.elements;
    if (!e) return;
    const x = e[12], z = e[14];
    if (this._px !== undefined && delta > 1e-4) {
      const raw = Math.hypot(x - this._px, z - this._pz) / delta;
      if (raw < 30) this.groundSpeed += (raw - this.groundSpeed) * (1 - Math.exp(-9 * delta));
      this._still = this.groundSpeed < 0.2 ? (this._still || 0) + delta : 0;
    }
    this._px = x;
    this._pz = z;
  }

  // walk / jog / sprint chosen from how fast the body really moves (with hysteresis)
  _gait(id) {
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
      joint.rotation.x = lerpAngle(joint.rotation.x, rot[0], k);
      joint.rotation.y = lerpAngle(joint.rotation.y, rot[1], k);
      joint.rotation.z = lerpAngle(joint.rotation.z, rot[2], k);
    }
    if (r.lAnkle) {
      r.lAnkle.rotation.x += (-0.3 - r.lAnkle.rotation.x) * k * 0.5;
      r.rAnkle.rotation.x += (-0.3 - r.rAnkle.rotation.x) * k * 0.5;
    }
  }

  // Snapshots the exact resting ragdoll pose & smoothly blends into Get-Up or Downed animation!
  beginRagdollBlendOut(pose, duration = 0.42) {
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
    // Snap rig immediately on transition frame so rootYaw change is 100% invisible!
    this.applyToRig(this.ragdollSnapPose, 0.016, true);
  }

  setBase(clipId, speed = 1) {
    clipId = this._gait(clipId);
    const base = this.layers.base;
    if (base.clipId !== clipId) {
      const prev = this.layers.prevBase;
      const oldClip = base.clipId ? animLibrary.getClip(base.clipId) : null;
      const newClip = animLibrary.getClip(clipId);
      prev.clipId = base.clipId;
      prev.time = base.time;
      prev.speed = this._rate || base.speed;
      prev.fade = 1.0;

      const gaitToGait = !!(oldClip && oldClip.loop && newClip.loop && oldClip.stride && newClip.stride);
      const loco = oldClip && oldClip.category === "locomotion" && newClip.category === "locomotion";
      prev.fadeDur = gaitToGait ? 0.3 : loco ? 0.26 : 0.16;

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

  playAction(clipId, { speed = 1, onHit = null } = {}) {
    const a = this.layers.action;
    a.clipId = clipId;
    a.time = 0;
    a.speed = speed;
    a.weight = 1;
    a.playing = true;
    a.hitFired = false;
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
    imp.clipId = clipId;
    imp.time = 0;
    imp.speed = speed;
    imp.weight = 1;
    imp.playing = true;
  }

  stopOverlays() {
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

    for (let i = 0; i < mask.length; i++) {
      const key = mask[i];
      if (key === 'pelvisY') {
        targetPose.pelvisX = THREE.MathUtils.lerp(targetPose.pelvisX, srcPose.pelvisX, weight);
        targetPose.pelvisY = THREE.MathUtils.lerp(targetPose.pelvisY, srcPose.pelvisY, weight);
        targetPose.pelvisZ = THREE.MathUtils.lerp(targetPose.pelvisZ, srcPose.pelvisZ, weight);
      } else {
        const dst = targetPose[key];
        const src = srcPose[key];
        if (shortestAngle) {
          dst[0] = lerpAngle(dst[0], src[0], weight);
          dst[1] = lerpAngle(dst[1], src[1], weight);
          dst[2] = lerpAngle(dst[2], src[2], weight);
        } else {
          dst[0] = THREE.MathUtils.lerp(dst[0], src[0], weight);
          dst[1] = THREE.MathUtils.lerp(dst[1], src[1], weight);
          dst[2] = THREE.MathUtils.lerp(dst[2], src[2], weight);
        }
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

  applyToRig(pose, delta, instant = false) {
    const r = this.rig;
    const stiffness = this.layers.impact.playing || this.layers.action.playing ? 34 : 28;
    const k = instant ? 1 : 1 - Math.exp(-stiffness * delta);

    r.pelvis.position.x = THREE.MathUtils.lerp(r.pelvis.position.x, pose.pelvisX ?? 0, k);
    r.pelvis.position.y = THREE.MathUtils.lerp(r.pelvis.position.y, pose.pelvisY ?? 0.84, k);
    r.pelvis.position.z = THREE.MathUtils.lerp(r.pelvis.position.z, pose.pelvisZ ?? 0, k);

    for (let i = 0; i < BONE_LIST.length; i++) {
      const b = BONE_LIST[i];
      const joint = r[b];
      if (!joint) continue;
      const rot = pose[b] || [0, 0, 0];
      joint.rotation.x = THREE.MathUtils.lerp(joint.rotation.x, rot[0], k);
      joint.rotation.y = THREE.MathUtils.lerp(joint.rotation.y, rot[1], k);
      joint.rotation.z = THREE.MathUtils.lerp(joint.rotation.z, rot[2], k);
    }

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

    this.sampleClip(baseClip, base.time / Math.max(0.01, baseClip.duration), this.finalPose);
    if (baseClip.gait) this.scaleGait(this.finalPose, this._amp, baseClip);

    const prev = this.layers.prevBase;
    if (prev.clipId && prev.fade > 0.001) {
      const prevClip = animLibrary.getClip(prev.clipId);
      prev.time += dt * prev.speed;
      if (prevClip.loop) prev.time %= prevClip.duration;
      else prev.time = Math.min(prev.time, prevClip.duration);

      this.sampleClip(prevClip, prev.time / Math.max(0.01, prevClip.duration), this.prevPose);
      if (prevClip.gait) this.scaleGait(this.prevPose, this._amp, prevClip);
      this.blendPose(this.finalPose, this.prevPose, 'full', prev.fade);

      prev.fade = Math.max(0, prev.fade - dt / prev.fadeDur);
      if (prev.fade <= 0) prev.clipId = null;
    }

    const act = this.layers.action;
    if (act.playing && act.clipId) {
      const clip = animLibrary.getClip(act.clipId);
      act.time += dt * act.speed;
      const norm = Math.min(1, act.time / Math.max(0.01, clip.duration));

      const hitT = clip.hitTime ?? 0.42;
      if (!act.hitFired && act.onHit && norm >= hitT) {
        act.hitFired = true;
        act.onHit(clip);
      }

      const remaining = clip.duration - act.time;
      // flips (pitch) and spinning strikes (yaw) end a full turn round: no fade, the root is unwound at the end
      const hasFullSpin = clip._spin ?? (clip._spin = clip.keys.some((k) => Math.abs(k.pose.pelvis?.[0] || 0) > 3.1 || Math.abs(k.pose.pelvis?.[1] || 0) > 3.1));
      const outDur = clip.fadeOutDur ?? act.fadeOut;
      let fadeWeight = !hasFullSpin && remaining < outDur ? Math.max(0, remaining / outDur) : 1;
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

      if (act.time >= clip.duration) {
        act.playing = false;
        act.clipId = null;
        act.onHit = null;
        this.wrapRootRotations();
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

    // Smooth Ease-Out Blend from Resting Physics Ragdoll Pose into Get-Up / Downed!
    if (this.ragdollBlend > 0.001) {
      const eased = this.ragdollBlend * this.ragdollBlend * (3 - 2 * this.ragdollBlend);
      this.blendPose(this.finalPose, this.ragdollSnapPose, 'full', eased, true);
      this.ragdollBlend = Math.max(0, this.ragdollBlend - dt / this.ragdollBlendDur);
    }

    this.applyToRig(this.finalPose, delta, false);
  }
}