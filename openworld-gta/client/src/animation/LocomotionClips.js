import { plant } from "./StyleClips";
// =====================================================================================
//  LocomotionClips — 8-direction locomotion set + crouch / cover clips.
//  Diagonals are built by sampling two authored clips at the same phase and blending the
//  poses, so the stride stays in step (walk + strafe -> forward-left, etc.).
// =====================================================================================
const lerpV = (a, b, t) => (typeof a === "number" ? a + (b - a) * t : a.map((v, i) => v + (b[i] - v) * t));

// pose of a looping clip at normalized time p (0..1)
function samplePose(clip, p) {
  const ks = clip.keys;
  let i = 0;
  while (i < ks.length - 2 && p > ks[i + 1].t) i++;
  const a = ks[i], b = ks[i + 1] || ks[i];
  const span = Math.max(1e-5, b.t - a.t);
  const u = Math.min(1, Math.max(0, (p - a.t) / span));
  const out = {};
  const keys = new Set([...Object.keys(a.pose || {}), ...Object.keys(b.pose || {})]);
  for (const k of keys) {
    const va = a.pose[k] ?? b.pose[k], vb = b.pose[k] ?? a.pose[k];
    out[k] = lerpV(va, vb, u);
  }
  return out;
}

function mixPose(pa, pb, w) {
  const out = {};
  const keys = new Set([...Object.keys(pa), ...Object.keys(pb)]);
  for (const k of keys) {
    const va = pa[k] ?? pb[k], vb = pb[k] ?? pa[k];
    out[k] = lerpV(va, vb, w);
  }
  return out;
}

function blendClip(id, name, A, B, w, speedDur) {
  const keys = [];
  for (let i = 0; i <= 8; i++) {
    const p = i / 8;
    keys.push({ t: p, pose: mixPose(samplePose(A, p), samplePose(B, p), w) });
  }
  const stride = A.stride && B.stride ? A.stride + (B.stride - A.stride) * w : undefined;
  return { id, name, category: "locomotion", mask: "full", duration: speedDur ?? (A.duration + B.duration) / 2, loop: true, stride, keys };
}

// lower a standing pose into a crouched one (deeper knees, pelvis down, torso hunched)
function crouchify(clip, id, name) {
  const keys = clip.keys.map((k) => {
    const p = { ...k.pose };
    p.pelvisY = (p.pelvisY ?? 0.8) - 0.23;
    if (p.spine) p.spine = [p.spine[0] - 0.2, p.spine[1], p.spine[2]];
    if (p.head) p.head = [p.head[0] + 0.16, p.head[1], p.head[2]];
    if (p.leftLeg) p.leftLeg = [p.leftLeg[0] * 0.8 + 0.42, p.leftLeg[1], p.leftLeg[2]];
    if (p.rightLeg) p.rightLeg = [p.rightLeg[0] * 0.8 + 0.42, p.rightLeg[1], p.rightLeg[2]];
    if (p.lKnee) p.lKnee = [p.lKnee[0] * 0.85 - 0.55, p.lKnee[1], p.lKnee[2]];
    if (p.rKnee) p.rKnee = [p.rKnee[0] * 0.85 - 0.55, p.rKnee[1], p.rKnee[2]];
    return { ...k, pose: p };
  });
  return { ...clip, id, name, keys, duration: clip.duration * 1.12, stride: clip.stride ? clip.stride * 0.8 : undefined };
}

export function buildLocomotionClips(C, GUARD, base) {
  const clips = {};
  const { walk, jog, walk_back, strafe_left, strafe_right, crouch_walk } = base;
  if (!walk || !walk_back || !strafe_left || !strafe_right) return clips;
  const dur = 0.58;
  const add = (c) => { clips[c.id] = c; };
  const fwd = jog || walk; // the player's default pace is a run

  // ---- 8-way standing set (fwd / back / left / right already exist) ----
  add(blendClip("walk_fl", "Run Forward-Left", fwd, strafe_left, 0.5, dur));
  add(blendClip("walk_fr", "Run Forward-Right", fwd, strafe_right, 0.5, dur));
  add(blendClip("walk_bl", "Backpedal Left", walk_back, strafe_left, 0.5, dur));
  add(blendClip("walk_br", "Backpedal Right", walk_back, strafe_right, 0.5, dur));

  // ---- 8-way crouch set (from the walking cycle, not the run) ----
  const cfl = blendClip("_cfl", "", walk, strafe_left, 0.5, dur), cfr = blendClip("_cfr", "", walk, strafe_right, 0.5, dur);
  const std = { f: walk, b: walk_back, l: strafe_left, r: strafe_right, fl: cfl, fr: cfr, bl: clips.walk_bl, br: clips.walk_br };
  for (const d of Object.keys(std)) {
    if (d === "f" && crouch_walk) continue; // keep the authored forward crouch walk
    add(crouchify(std[d], `crouch_walk_${d}`, `Crouch Walk ${d.toUpperCase()}`));
  }

  // ---- crouch idle: weapon-ready, breathing, head scanning ----
  const CR = { pelvisY: 0.56, leftLeg: [0.78, 0, -0.06], lKnee: [-1.3, 0, 0], rightLeg: [0.5, 0, 0.06], rKnee: [-1.2, 0, 0] };
  const ck = (t, y, sp, hd, extra) => ({ t, pose: { ...CR, pelvisY: CR.pelvisY + y, spine: [-0.3 + sp, -0.1, 0], head: [0.2, hd, 0], leftArm: [0.62, -0.2, -0.06], lElbow: [1.25, 0, 0], rightArm: [0.7, 0.12, 0.05], rElbow: [1.3, 0, 0], ...extra } });
  clips.crouch = {
    id: "crouch", name: "Tactical Crouch (breathing + scan)", category: "locomotion", mask: "full", duration: 3.2, loop: true,
    keys: [ck(0, 0, 0, 0), ck(0.22, 0.02, 0.02, 0.28), ck(0.45, 0.0, 0, 0.1), ck(0.7, 0.02, 0.02, -0.3), ck(1, 0, 0, 0)],
  };

  // ---- cover clips (character stands with the BACK to the wall; Player rotates the body) ----
  // legs are set from where the feet stand, so the soles stay flat on the floor through the breathing
  const set = (y, l, r) => ({ pelvisY: y, ...plant(-1, y, 0, l[0], l[1], 0, 0, 0), ...plant(1, y, 0, r[0], r[1], 0, 0, r[2] || 0) });
  const loopOf = (id, name, duration, keys) => { clips[id] = { id, name, category: "locomotion", mask: "full", duration, loop: true, keys: [...keys, { ...keys[0], t: 1 }] }; };
  const GUNL = { leftArm: [0.62, 0.1, -0.1], lElbow: [1.45, 0, 0], rightArm: [0.7, -0.2, 0.1], rElbow: [1.5, 0, 0] };
  const FREEL = { leftArm: [0.42, 0.05, -0.16], lElbow: [0.95, 0, 0], rightArm: [0.42, -0.05, 0.16], rElbow: [0.95, 0, 0] };
  const GUNH = { leftArm: [0.95, 0.15, -0.2], lElbow: [1.75, 0, 0], rightArm: [1.0, -0.3, 0.1], rElbow: [1.8, 0, 0] };
  const FREEH = { leftArm: [-0.06, 0, -0.2], lElbow: [0.3, 0, 0], rightArm: [-0.06, 0, 0.2], rElbow: [0.3, 0, 0] };
  // low: deep squat, lead foot flat, rear heel up, chest over the thigh
  const lk = (A) => (t, y, sp, hd) => ({ t, pose: { ...set(0.45 + y, [-0.13, -0.2], [0.14, 0.12, 0.07]), pelvis: [-0.12, 0, 0], spine: [-0.34 + sp, 0.06, 0], head: [0.34, hd, 0], ...A } });
  // high: shoulders on the wall, feet a step in front of it, knees soft
  const hk = (A) => (t, y, sp, hd) => ({ t, pose: { ...set(0.785 + y, [-0.13, -0.15], [0.12, -0.1]), pelvis: [0.05, 0, 0], spine: [0.03 + sp, 0.03, 0], head: [-0.05, hd, 0], ...A } });
  for (const [id, name, A] of [["cover_low", "Cover Low (gun)", GUNL], ["cover_low_free", "Cover Low", FREEL]]) {
    const K = lk(A);
    loopOf(id, name, 3.4, [K(0, 0, 0, 0.05), K(0.3, 0.012, 0.02, -0.18), K(0.6, 0.002, 0, 0.16), K(0.85, 0.012, 0.02, -0.06)]);
  }
  for (const [id, name, A] of [["cover_high", "Cover High (gun)", GUNH], ["cover_high_free", "Cover High", FREEH]]) {
    const K = hk(A);
    loopOf(id, name, 3.6, [K(0, 0, 0, 0.1), K(0.3, 0.008, 0.012, -0.1), K(0.6, 0, 0, 0.14), K(0.85, 0.008, 0.012, 0)]);
  }
  // cover shuffles: side steps with the gun kept tight, torso square to the wall
  const shuffle = (id, name, tmpl, dir) => {
    const keys = [];
    for (let i = 0; i <= 6; i++) {
      const p = i / 6;
      const ph = Math.sin(p * Math.PI * 2);
      const pose = { ...samplePose(tmpl, 0) };
      pose.pelvisY = tmpl.keys[0].pose.pelvisY + 0.03 * Math.abs(ph);
      pose.leftLeg = [tmpl.keys[0].pose.leftLeg[0], 0, -0.1 + 0.26 * dir * ph];
      pose.rightLeg = [tmpl.keys[0].pose.rightLeg[0], 0, 0.1 + 0.26 * dir * ph];
      pose.spine = [tmpl.keys[0].pose.spine[0], tmpl.keys[0].pose.spine[1], 0.06 * dir * ph];
      keys.push({ t: p, pose });
    }
    return { id, name, category: "locomotion", mask: "full", duration: 0.5, loop: true, keys };
  };
  add(shuffle("cover_low_shuffle", "Cover Low Shuffle", clips.cover_low, 1));
  add(shuffle("cover_high_shuffle", "Cover High Shuffle", clips.cover_high, 1));
  return clips;
}
