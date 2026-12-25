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
  // low cover: squat tight behind the wall, weapon held to the chest, head slightly down
  const LOW = { pelvisY: 0.5, leftLeg: [0.95, 0, -0.1], lKnee: [-1.5, 0, 0], rightLeg: [0.62, 0, 0.1], rKnee: [-1.38, 0, 0] };
  const lk = (t, y, sp, hd, shoulder) => ({ t, pose: { ...LOW, pelvisY: LOW.pelvisY + y, spine: [-0.4 + sp, 0.18, 0], head: [0.1, hd, 0], leftArm: [0.62, 0.1, -0.1 + shoulder], lElbow: [1.45, 0, 0], rightArm: [0.7, -0.2, 0.1], rElbow: [1.5, 0, 0] } });
  clips.cover_low = {
    id: "cover_low", name: "Cover Low (back to wall)", category: "locomotion", mask: "full", duration: 3.0, loop: true,
    keys: [lk(0, 0, 0, 0.1, 0), lk(0.3, 0.02, 0.02, -0.25, 0.02), lk(0.6, 0, 0, 0.3, 0), lk(0.85, 0.02, 0.02, -0.1, 0.02), lk(1, 0, 0, 0.1, 0)],
  };
  // high cover: flat against the wall, gun up by the chin, head turned along the wall
  const HI = { pelvisY: 0.8, leftLeg: [0.14, 0, -0.1], lKnee: [-0.22, 0, 0], rightLeg: [-0.05, 0, 0.1], rKnee: [-0.2, 0, 0] };
  const hk = (t, y, sp, hd) => ({ t, pose: { ...HI, pelvisY: HI.pelvisY + y, spine: [-0.06 + sp, 0.2, 0], head: [-0.04, hd, 0], leftArm: [0.95, 0.15, -0.2], lElbow: [1.75, 0, 0], rightArm: [1.0, -0.3, 0.1], rElbow: [1.8, 0, 0] } });
  clips.cover_high = {
    id: "cover_high", name: "Cover High (flat on wall)", category: "locomotion", mask: "full", duration: 3.2, loop: true,
    keys: [hk(0, 0, 0, 0.4), hk(0.3, 0.015, 0.01, 0.1), hk(0.6, 0, 0, 0.5), hk(0.85, 0.015, 0.01, 0.2), hk(1, 0, 0, 0.4)],
  };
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
