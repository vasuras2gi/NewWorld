import * as THREE from 'three';
import { BONE_LIST, BONE_MASKS, animLibrary, evalCubicBezier } from './AnimationClips';

const TWO_PI = Math.PI * 2;
const wrapAngle = (a) => {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
};

const lerpAngle = (a, b, t) => a + wrapAngle(b - a) * t;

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
    const base = this.layers.base;
    if (base.clipId !== clipId) {
      const prev = this.layers.prevBase;
      prev.clipId = base.clipId;
      prev.time = base.time;
      prev.speed = base.speed;
      prev.fade = 1.0;

      base.clipId = clipId;
      base.time = 0;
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
    const stiffness = this.layers.impact.playing || this.layers.action.playing ? 34 : 22;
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

    const dt = delta * this.playbackRate;

    const base = this.layers.base;
    const baseClip = animLibrary.getClip(base.clipId);
    base.time += dt * base.speed;
    if (baseClip.loop) base.time %= baseClip.duration;
    else base.time = Math.min(base.time, baseClip.duration);

    this.sampleClip(baseClip, base.time / Math.max(0.01, baseClip.duration), this.finalPose);

    const prev = this.layers.prevBase;
    if (prev.clipId && prev.fade > 0.001) {
      const prevClip = animLibrary.getClip(prev.clipId);
      prev.time += dt * prev.speed;
      if (prevClip.loop) prev.time %= prevClip.duration;
      else prev.time = Math.min(prev.time, prevClip.duration);

      this.sampleClip(prevClip, prev.time / Math.max(0.01, prevClip.duration), this.prevPose);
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
      const hasFullSpin = clip.keys.some((k) => Math.abs(k.pose.pelvis?.[0] || 0) > 3.1);
      const fadeWeight = !hasFullSpin && remaining < act.fadeOut ? Math.max(0, remaining / act.fadeOut) : 1;

      this.sampleClip(clip, norm, this.layerPose);
      this.blendPose(this.finalPose, this.layerPose, clip.mask || 'upper', act.weight * fadeWeight);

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