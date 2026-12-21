// =====================================================================================
//  SwordClips — premium right-handed sword combat set (katana / broadsword).
//  Two-handed grips, hip-driven cuts, anticipation -> snap -> follow-through -> recovery.
//  Extra clip fields used by Player.updateActiveStrike:  reach (metres), arc (min facing dot).
// =====================================================================================
export function buildSwordClips(C, GUARD) {
  // Tame torso twist: authored yaw values are scaled so the body never wrings itself round (full 360 spins are left alone)
  const tame = (o) => {
    if (!o) return o;
    const r = { ...o };
    for (const k of ["pelvis", "spine"]) if (r[k] && Math.abs(r[k][1]) < 2.5) r[k] = [r[k][0], r[k][1] * 0.5, r[k][2] * 0.6];
    if (r.head && Math.abs(r.head[1]) < 2.5) r.head = [r.head[0], r.head[1] * 0.6, r.head[2]];
    return r;
  };
  const pose = (o) => ({ ...GUARD, ...tame(o) });
  const K = (t, curve, o) => ({ t, curve: curve?.pts, pose: o ? pose(o) : GUARD });
  const SNAP = C.fastOut, WIND = C.fastIn, OVER = C.overshoot, SMOOTH = C.smooth, ANTI = C.anticipate;
  const clips = {};
  const add = (c) => {
    clips[c.id] = { mask: "full", loop: false, category: "combat", reach: 4.0, arc: -0.1, ...c };
  };
  // left hand supports the grip
  const LS = { leftArm: [1.0, -0.35, -0.1], lElbow: [1.5, 0, 0] };
  const STANCE = { pelvisY: 0.74, leftLeg: [0.4, 0, 0], lKnee: [-0.55, 0, 0], rightLeg: [-0.3, 0, 0], rKnee: [-0.5, 0, 0] };

  add({
    id: "sword_slash_r", name: "Sword Cut - Cross Slash", duration: 0.5, damage: 46, knockback: 13,
    hitTime: 0.46, hitZone: "torso", impactClip: "impact_stagger_left", ragdollDelay: 0.18, reach: 4.0,
    keys: [
      K(0.0, WIND),
      K(0.24, ANTI, { ...STANCE, pelvis: [0, -0.85, 0], spine: [-0.1, -0.8, 0.12], head: [0.05, 0.9, 0], rightArm: [1.25, 0.8, 1.35], rElbow: [0.95, 0, 0], leftArm: [0.9, 0.3, -0.5], lElbow: [1.6, 0, 0] }),
      K(0.46, OVER, { ...STANCE, pelvisZ: -0.3, pelvis: [0, 0.8, 0], spine: [-0.25, 0.85, 0.2], head: [0.08, -1.1, 0], rightArm: [1.55, -0.55, 0.1], rElbow: [0.15, 0, 0], leftArm: [1.2, -0.2, -0.3], lElbow: [1.0, 0, 0] }),
      K(0.7, SMOOTH, { ...STANCE, pelvisZ: -0.2, pelvis: [0, 0.55, 0], spine: [-0.18, 0.6, 0.1], head: [0.08, -0.8, 0], rightArm: [1.2, -0.4, 0.2], rElbow: [0.6, 0, 0], ...LS }),
      K(1.0),
    ],
  });

  add({
    id: "sword_slash_l", name: "Sword Cut - Reverse Backhand", duration: 0.5, damage: 46, knockback: 13,
    hitTime: 0.46, hitZone: "torso", impactClip: "impact_stagger_right", ragdollDelay: 0.18, reach: 4.0,
    keys: [
      K(0.0, WIND),
      K(0.24, ANTI, { ...STANCE, pelvis: [0, 0.8, 0], spine: [-0.1, 0.75, -0.1], head: [0.05, -0.9, 0], rightArm: [1.5, -0.7, -0.45], rElbow: [0.9, 0, 0], leftArm: [1.1, -0.5, -0.4], lElbow: [1.2, 0, 0] }),
      K(0.46, OVER, { ...STANCE, pelvisZ: -0.3, pelvis: [0, -0.9, 0], spine: [-0.25, -0.9, 0.1], head: [0.08, 1.1, 0], rightArm: [1.4, 0.8, 1.3], rElbow: [0.15, 0, 0], leftArm: [0.9, 0.3, -1.0], lElbow: [0.8, 0, 0] }),
      K(0.7, SMOOTH, { ...STANCE, pelvis: [0, -0.5, 0], spine: [-0.15, -0.5, 0.05], rightArm: [1.2, 0.5, 0.8], rElbow: [0.6, 0, 0], ...LS }),
      K(1.0),
    ],
  });

  add({
    id: "sword_thrust", name: "Lunging Thrust", duration: 0.52, damage: 60, knockback: 15,
    hitTime: 0.47, hitZone: "torso", impactClip: "impact_gut_fold", ragdollDelay: 0.16, reach: 4.8, arc: 0.2,
    keys: [
      K(0.0, WIND),
      K(0.24, ANTI, { ...STANCE, pelvisZ: 0.18, pelvis: [0, 0.55, 0], spine: [0.1, 0.5, 0], rightArm: [0.9, -0.3, 0.45], rElbow: [2.3, 0, 0], leftArm: [1.0, 0.1, -0.6], lElbow: [1.6, 0, 0] }),
      K(0.47, OVER, { pelvisY: 0.62, pelvisZ: -0.62, pelvis: [0, 0.25, 0], spine: [-0.3, 0.15, 0], head: [0.1, -0.3, 0], rightArm: [1.58, -0.05, 0.05], rElbow: [0.05, 0, 0], leftArm: [1.4, 0.1, -0.2], lElbow: [0.6, 0, 0], leftLeg: [1.0, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.7, 0, 0], rKnee: [-0.15, 0, 0] }),
      K(0.72, SMOOTH, { ...STANCE, pelvisZ: -0.3, spine: [-0.15, 0.1, 0], rightArm: [1.4, -0.1, 0.1], rElbow: [0.6, 0, 0], ...LS }),
      K(1.0),
    ],
  });

  add({
    id: "sword_rising", name: "Rising Launcher Slash", duration: 0.62, damage: 62, knockback: 26,
    hitTime: 0.48, hitZone: "torso", impactClip: "impact_heavy_launch", ragdollDelay: 0.1, reach: 4.0, arc: 0.0,
    keys: [
      K(0.0, WIND),
      K(0.24, ANTI, { pelvisY: 0.58, pelvisZ: 0.1, pelvis: [0, -0.5, 0], spine: [0.28, -0.4, 0.1], head: [-0.1, 0.5, 0], rightArm: [0.1, 0.3, 0.7], rElbow: [0.5, 0, 0], leftArm: [0.3, 0.1, -0.5], lElbow: [1.0, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.9, 0, 0], rightLeg: [-0.4, 0, 0], rKnee: [-0.8, 0, 0] }),
      K(0.48, OVER, { pelvisY: 0.98, pelvisZ: -0.3, pelvis: [0, 0.5, 0], spine: [-0.42, 0.3, 0], head: [-0.2, -0.4, 0], rightArm: [2.65, -0.2, 0.45], rElbow: [0.15, 0, 0], leftArm: [2.5, 0, -0.4], lElbow: [0.4, 0, 0], leftLeg: [0.2, 0, 0], lKnee: [-0.3, 0, 0], rightLeg: [-0.1, 0, 0], rKnee: [-0.2, 0, 0] }),
      K(0.75, SMOOTH, { ...STANCE, spine: [-0.2, 0.2, 0], rightArm: [1.9, -0.2, 0.3], rElbow: [0.6, 0, 0], ...LS }),
      K(1.0),
    ],
  });

  add({
    id: "sword_overhead", name: "Executioner Overhead Chop", duration: 0.78, damage: 96, knockback: 32,
    hitTime: 0.55, hitZone: "head", impactClip: "impact_heavy_launch", ragdollDelay: 0.1, reach: 4.2, arc: 0.1,
    keys: [
      K(0.0, WIND),
      K(0.34, ANTI, { pelvisY: 0.9, pelvisZ: 0.2, pelvis: [0, 0, 0], spine: [-0.5, 0, 0], head: [-0.25, 0, 0], rightArm: [3.0, 0, 0.3], rElbow: [1.3, 0, 0], leftArm: [3.0, 0, -0.3], lElbow: [1.3, 0, 0], leftLeg: [0.2, 0, 0], lKnee: [-0.3, 0, 0], rightLeg: [-0.2, 0, 0], rKnee: [-0.3, 0, 0] }),
      K(0.55, SNAP, { pelvisY: 0.62, pelvisZ: -0.4, spine: [0.36, 0, 0], head: [0.1, 0, 0], rightArm: [1.05, 0, 0.1], rElbow: [0.08, 0, 0], leftArm: [1.05, 0, -0.1], lElbow: [0.1, 0, 0], leftLeg: [1.0, 0, 0], lKnee: [-1.1, 0, 0], rightLeg: [-0.7, 0, 0], rKnee: [-0.2, 0, 0] }),
      K(0.8, SMOOTH, { pelvisY: 0.66, pelvisZ: -0.3, spine: [0.2, 0, 0], rightArm: [0.9, 0, 0.1], rElbow: [0.3, 0, 0], leftArm: [0.9, 0, -0.1], lElbow: [0.4, 0, 0], leftLeg: [0.8, 0, 0], lKnee: [-0.9, 0, 0], rightLeg: [-0.6, 0, 0], rKnee: [-0.3, 0, 0] }),
      K(1.0),
    ],
  });

  add({
    id: "sword_spin", name: "Whirlwind Slash (360)", duration: 0.82, damage: 68, knockback: 24,
    hitTime: 0.55, hitZone: "torso", impactClip: "impact_heavy_launch", ragdollDelay: 0.12, reach: 4.4, arc: -1,
    keys: [
      K(0.0, WIND),
      K(0.2, ANTI, { ...STANCE, pelvisY: 0.66, pelvis: [0, -0.8, 0], spine: [-0.05, -0.75, 0.1], head: [0, 0.9, 0], rightArm: [1.3, 0.6, 1.2], rElbow: [0.8, 0, 0], leftArm: [1.0, 0.3, -0.6], lElbow: [1.4, 0, 0] }),
      K(0.45, SMOOTH, { pelvisY: 0.8, pelvis: [0, -3.4, 0], spine: [0.1, -3.3, 0.1], head: [0, -0.3, 0], rightArm: [1.5, 0, 1.4], rElbow: [0.1, 0, 0], leftArm: [0.9, 0, -1.0], lElbow: [0.5, 0, 0], leftLeg: [0.2, 0, 0], lKnee: [-0.4, 0, 0], rightLeg: [0.3, 0, 0], rKnee: [-0.5, 0, 0] }),
      K(0.64, OVER, { pelvisY: 0.78, pelvis: [0, -6.1, 0], spine: [0.0, -6.0, 0.2], head: [0, -0.2, 0], rightArm: [1.55, -0.2, 1.1], rElbow: [0.1, 0, 0], leftArm: [1.0, 0.1, -0.7], lElbow: [0.6, 0, 0], ...{ leftLeg: [0.35, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [-0.2, 0, 0], rKnee: [-0.5, 0, 0] } }),
      K(0.84, SMOOTH, { ...STANCE, pelvis: [0, -6.45, 0], spine: [-0.15, -6.4, 0.1], rightArm: [1.0, -0.2, 0.3], rElbow: [1.2, 0, 0], ...LS }),
      K(1.0, SMOOTH, { ...GUARD, pelvis: [0, -0.26 - Math.PI * 2, 0], spine: [-0.12, -0.14 - Math.PI * 2, 0] }),
    ],
  });

  // ---- defence: sword parry (deflect) used by blade duelists
  add({
    id: "sword_parry", name: "Blade Parry", duration: 0.36, damage: 0, knockback: 0, hitTime: 0.3, category: "reaction", reach: 0,
    keys: [
      K(0.0),
      K(0.3, SNAP, { ...STANCE, pelvis: [0, -0.4, 0], spine: [-0.14, -0.3, 0], rightArm: [1.7, 0.2, 0.8], rElbow: [1.0, 0, 0], leftArm: [1.4, -0.1, -0.2], lElbow: [1.2, 0, 0] }),
      K(1.0),
    ],
  });

  add({
    id: "sword_dash", name: "Blade Dash (gap closer)", duration: 0.62, damage: 58, knockback: 18,
    hitTime: 0.5, hitZone: "torso", impactClip: "impact_gut_fold", ragdollDelay: 0.14, reach: 5.6, arc: 0.2,
    keys: [
      K(0.0, WIND),
      K(0.22, ANTI, { pelvisY: 0.6, pelvisZ: 0.25, pelvis: [0, 0.7, 0], spine: [0.18, 0.6, 0], head: [0, -0.3, 0], rightArm: [0.7, -0.4, 0.5], rElbow: [2.2, 0, 0], leftArm: [0.5, 0.2, -0.9], lElbow: [0.6, 0, 0], leftLeg: [-0.5, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [0.4, 0, 0], rKnee: [-0.9, 0, 0] }),
      K(0.48, OVER, { pelvisY: 0.52, pelvisZ: -0.8, pelvis: [0, 0.2, 0], spine: [-0.5, 0.1, 0], head: [0.15, -0.2, 0], rightArm: [1.55, 0, 0.05], rElbow: [0.05, 0, 0], leftArm: [0.4, 0.2, -1.3], lElbow: [0.3, 0, 0], leftLeg: [1.2, 0, 0], lKnee: [-1.0, 0, 0], rightLeg: [-1.0, 0, 0], rKnee: [-0.1, 0, 0] }),
      K(0.78, SMOOTH, { ...STANCE, pelvisZ: -0.4, spine: [-0.1, 0.1, 0], rightArm: [1.3, -0.1, 0.2], rElbow: [0.7, 0, 0], ...LS }),
      K(1.0),
    ],
  });

  // relaxed ready stance: blade low and forward, two-handed, slow breathing
  clips.idle_sword = {
    id: "idle_sword", name: "Sword Ready Stance", category: "locomotion", mask: "full", duration: 2.2, loop: true,
    keys: [
      K(0.0, SMOOTH, { ...STANCE, pelvis: [0, -0.35, 0], spine: [-0.08, -0.25, 0], head: [0.04, 0.4, 0], rightArm: [0.95, -0.15, 0.3], rElbow: [1.35, 0, 0], leftArm: [0.95, -0.3, -0.05], lElbow: [1.55, 0, 0] }),
      K(0.5, SMOOTH, { ...STANCE, pelvisY: 0.72, pelvis: [0, -0.33, 0], spine: [-0.1, -0.23, 0.01], head: [0.06, 0.38, 0], rightArm: [0.88, -0.15, 0.32], rElbow: [1.4, 0, 0], leftArm: [0.9, -0.3, -0.06], lElbow: [1.6, 0, 0] }),
      K(1.0, SMOOTH, { ...STANCE, pelvis: [0, -0.35, 0], spine: [-0.08, -0.25, 0], head: [0.04, 0.4, 0], rightArm: [0.95, -0.15, 0.3], rElbow: [1.35, 0, 0], leftArm: [0.95, -0.3, -0.05], lElbow: [1.55, 0, 0] }),
    ],
  };

  // impact "frame hold": duplicate the key nearest the hit a hair later so the blade bites
  for (const id in clips) {
    const c = clips[id];
    if (!c.damage || !c.hitTime) continue;
    let bi = 0;
    c.keys.forEach((k, i) => { if (Math.abs(k.t - c.hitTime) < Math.abs(c.keys[bi].t - c.hitTime)) bi = i; });
    const k = c.keys[bi];
    if (bi < c.keys.length - 1 && c.keys[bi + 1].t - k.t > 0.08) c.keys.splice(bi + 1, 0, { t: k.t + 0.04, curve: SMOOTH.pts, pose: k.pose });
  }
  return clips;
}
