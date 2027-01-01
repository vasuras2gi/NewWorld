// =====================================================================================
//  PremiumClips — detailed, multi-key combat animation set.
//  Every clip has anticipation (weight shift / coil), a snap-to-impact with overshoot,
//  follow-through and a clean recovery — and drives hips, spine, head and both limbs.
//  Convention (matches the existing library): pelvis yaw NEGATIVE = left side forward,
//  POSITIVE = right side forward; arm pitch positive = raise forward.
// =====================================================================================

export function buildPremiumClips(C, GUARD) {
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
  const SNAP = C.fastOut;
  const WIND = C.fastIn;
  const OVER = C.overshoot;
  const SMOOTH = C.smooth;
  const ANTI = C.anticipate;

  const clips = {};
  const add = (c) => {
    clips[c.id] = { mask: "full", loop: false, category: "combat", ...c };
  };

  // ------------------------------------------------------------------ PUNCHES
  add({
    id: "punch_overhand",
    name: "Power Overhand Haymaker",
    duration: 0.52,
    damage: 46,
    knockback: 17,
    hitTime: 0.47,
    hitZone: "head",
    impactClip: "impact_stagger_left",
    ragdollDelay: 0.2,
    keys: [
      K(0.0, WIND),
      K(0.2, ANTI, { pelvisY: 0.7, pelvisZ: 0.1, pelvis: [0, -0.7, 0], spine: [-0.1, -0.7, 0.16], head: [0.06, 1.0, 0], leftArm: [0.95, 0.18, -0.22], lElbow: [1.4, 0, 0], rightArm: [0.35, 0.55, 1.0], rElbow: [2.05, 0, 0], leftLeg: [0.45, 0, 0], lKnee: [-0.65, 0, 0], rightLeg: [-0.38, 0, 0], rKnee: [-0.75, 0, 0] }),
      K(0.47, OVER, { pelvisY: 0.7, pelvisZ: -0.36, pelvis: [0, 0.82, 0], spine: [-0.34, 0.86, 0.22], head: [0.16, -1.3, -0.1], leftArm: [0.55, 0.3, -0.2], lElbow: [1.95, 0, 0], rightArm: [1.98, -0.32, 0.3], rElbow: [0.1, 0, 0], leftLeg: [0.72, 0, 0], lKnee: [-0.85, 0, 0], rightLeg: [-0.64, 0, 0], rKnee: [-0.22, 0, 0] }),
      K(0.68, SMOOTH, { pelvisY: 0.74, pelvisZ: -0.26, pelvis: [0, 0.6, 0], spine: [-0.26, 0.62, 0.12], head: [0.12, -1.0, 0], leftArm: [0.66, 0.24, -0.15], lElbow: [1.8, 0, 0], rightArm: [1.6, -0.2, 0.1], rElbow: [0.5, 0, 0], leftLeg: [0.55, 0, 0], lKnee: [-0.65, 0, 0], rightLeg: [-0.46, 0, 0], rKnee: [-0.3, 0, 0] }),
      K(1.0),
    ],
  });

  add({
    id: "palm_strike",
    name: "Double Palm Thrust",
    duration: 0.5,
    damage: 40,
    knockback: 19,
    hitTime: 0.45,
    hitZone: "torso",
    impactClip: "impact_gut_fold",
    ragdollDelay: 0.18,
    keys: [
      K(0.0, WIND),
      K(0.24, ANTI, { pelvisY: 0.66, pelvisZ: 0.1, pelvis: [0, 0, 0], spine: [0.08, 0, 0], head: [0.05, 0.1, 0], leftArm: [0.3, 0.45, -0.3], lElbow: [2.15, 0, 0], rightArm: [0.3, -0.45, 0.3], rElbow: [2.15, 0, 0], leftLeg: [0.5, 0, -0.25], lKnee: [-0.95, 0, 0], rightLeg: [-0.42, 0, 0.25], rKnee: [-0.95, 0, 0] }),
      K(0.45, OVER, { pelvisY: 0.7, pelvisZ: -0.34, pelvis: [0, 0, 0], spine: [-0.28, 0, 0], head: [0.06, 0, 0], leftArm: [1.62, 0.12, -0.12], lElbow: [0.1, 0, 0], rightArm: [1.62, -0.12, 0.12], rElbow: [0.1, 0, 0], leftLeg: [0.82, 0, -0.1], lKnee: [-1.0, 0, 0], rightLeg: [-0.62, 0, 0.1], rKnee: [-0.2, 0, 0] }),
      K(0.7, SMOOTH, { pelvisY: 0.72, pelvisZ: -0.26, spine: [-0.2, 0, 0], leftArm: [1.4, 0.1, -0.1], lElbow: [0.4, 0, 0], rightArm: [1.4, -0.1, 0.1], rElbow: [0.4, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-0.85, 0, 0], rightLeg: [-0.5, 0, 0], rKnee: [-0.3, 0, 0] }),
      K(1.0),
    ],
  });

  add({
    id: "superman_punch",
    name: "Leaping Superman Punch",
    duration: 0.58,
    damage: 58,
    knockback: 22,
    hitTime: 0.5,
    hitZone: "head",
    impactClip: "impact_heavy_launch",
    ragdollDelay: 0.16,
    keys: [
      K(0.0, WIND),
      K(0.22, ANTI, { pelvisY: 0.62, pelvisZ: 0.14, pelvis: [0, 0.5, 0], spine: [0.15, 0.5, 0], head: [0.1, -0.5, 0], leftArm: [-0.4, 0.2, -0.5], lElbow: [0.8, 0, 0], rightArm: [-0.5, -0.2, 0.5], rElbow: [0.6, 0, 0], leftLeg: [0.6, 0, 0], lKnee: [-1.1, 0, 0], rightLeg: [-0.5, 0, 0], rKnee: [-1.0, 0, 0] }),
      K(0.5, OVER, { pelvisY: 1.0, pelvisZ: -0.55, pelvis: [0, 0.55, 0], spine: [-0.5, 0.6, 0.1], head: [0.2, -1.05, 0], leftArm: [-0.5, 0.2, -0.6], lElbow: [0.6, 0, 0], rightArm: [2.1, -0.15, 0.1], rElbow: [0.05, 0, 0], leftLeg: [-0.6, 0, 0], lKnee: [-0.3, 0, 0], rightLeg: [-0.75, 0, 0], rKnee: [-0.15, 0, 0] }),
      K(0.78, SMOOTH, { pelvisY: 0.7, pelvisZ: -0.3, pelvis: [0, 0.4, 0], spine: [-0.2, 0.4, 0], head: [0.1, -0.7, 0], leftArm: [0.8, 0.2, -0.3], lElbow: [1.5, 0, 0], rightArm: [1.2, -0.2, 0.2], rElbow: [0.9, 0, 0], leftLeg: [0.6, 0, 0], lKnee: [-0.9, 0, 0], rightLeg: [-0.3, 0, 0], rKnee: [-0.5, 0, 0] }),
      K(1.0),
    ],
  });

  // ------------------------------------------------------------------ KICKS
  add({
    id: "kick_spin",
    name: "360° Spinning Heel Kick",
    duration: 0.76,
    damage: 62,
    knockback: 26,
    hitTime: 0.62,
    hitZone: "head",
    impactClip: "impact_heavy_launch",
    ragdollDelay: 0.14,
    keys: [
      K(0.0, WIND),
      K(0.2, ANTI, { pelvisY: 0.68, pelvis: [0, -0.9, 0], spine: [-0.08, -0.85, 0.1], head: [0, 1.0, 0], leftArm: [0.6, 0.2, -0.45], lElbow: [1.85, 0, 0], rightArm: [0.6, -0.2, 0.45], rElbow: [1.9, 0, 0], leftLeg: [0.38, 0, 0], lKnee: [-0.65, 0, 0], rightLeg: [-0.12, 0, 0], rKnee: [-0.55, 0, 0] }),
      K(0.44, SMOOTH, { pelvisY: 0.82, pelvis: [0, -3.4, 0], spine: [0.2, -3.2, 0.15], head: [0, -0.4, 0], leftArm: [0.3, 0.3, -1.25], lElbow: [0.3, 0, 0], rightArm: [0.3, -0.3, 1.25], rElbow: [0.3, 0, 0], leftLeg: [0.12, 0, 0], lKnee: [-0.3, 0, 0], rightLeg: [1.0, 0, 0.5], rKnee: [-1.3, 0, 0] }),
      K(0.62, OVER, { pelvisY: 0.82, pelvisZ: -0.2, pelvis: [0, -6.1, 0], spine: [-0.5, -6.0, 0.38], head: [0, -0.2, -0.1], leftArm: [0.5, 0.3, -1.05], lElbow: [0.3, 0, 0], rightArm: [0.4, -0.3, 1.05], rElbow: [0.3, 0, 0], leftLeg: [0.12, 0, 0], lKnee: [-0.45, 0, 0], rightLeg: [1.65, 0, 0.2], rKnee: [-0.04, 0, 0] }),
      K(0.82, SMOOTH, { pelvisY: 0.78, pelvis: [0, -6.45, 0], spine: [-0.15, -6.4, 0.1], head: [0.05, 0.3, 0], leftArm: [0.72, 0.15, -0.14], lElbow: [1.55, 0, 0], rightArm: [0.64, -0.18, 0.12], rElbow: [1.72, 0, 0], leftLeg: [0.3, 0, 0], lKnee: [-0.45, 0, 0], rightLeg: [-0.1, 0, 0], rKnee: [-0.5, 0, 0] }),
      K(1.0, SMOOTH, { ...GUARD, pelvis: [0, -0.26 - Math.PI * 2, 0], spine: [-0.12, -0.14 - Math.PI * 2, 0] }),
    ],
  });

  add({
    id: "kick_axe",
    name: "Axe Kick Crush",
    duration: 0.62,
    damage: 55,
    knockback: 15,
    hitTime: 0.52,
    hitZone: "head",
    impactClip: "impact_head_snap",
    ragdollDelay: 0.16,
    keys: [
      K(0.0, WIND),
      K(0.32, ANTI, { pelvisY: 0.86, pelvis: [0, -0.1, 0], spine: [-0.34, 0, 0.05], head: [0.2, 0.1, 0], leftArm: [0.3, 0.2, -0.95], lElbow: [0.6, 0, 0], rightArm: [0.3, -0.2, 0.95], rElbow: [0.6, 0, 0], leftLeg: [0.08, 0, 0], lKnee: [-0.15, 0, 0], rightLeg: [2.7, 0, 0.12], rKnee: [-0.08, 0, 0] }),
      K(0.52, SNAP, { pelvisY: 0.68, pelvisZ: -0.12, pelvis: [0, 0.1, 0], spine: [0.42, 0, 0], head: [0.4, 0, 0], leftArm: [0.9, 0.2, -0.7], lElbow: [1.2, 0, 0], rightArm: [0.9, -0.2, 0.7], rElbow: [1.2, 0, 0], leftLeg: [0.35, 0, 0], lKnee: [-0.55, 0, 0], rightLeg: [0.35, 0, 0], rKnee: [-0.1, 0, 0] }),
      K(0.74, SMOOTH, { pelvisY: 0.7, spine: [0.15, -0.1, 0], leftLeg: [0.3, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [-0.1, 0, 0], rKnee: [-0.4, 0, 0] }),
      K(1.0),
    ],
  });

  add({
    id: "knee_flying",
    name: "Flying Knee Strike",
    duration: 0.54,
    damage: 52,
    knockback: 20,
    hitTime: 0.46,
    hitZone: "head",
    impactClip: "impact_heavy_launch",
    ragdollDelay: 0.14,
    keys: [
      K(0.0, WIND),
      K(0.2, ANTI, { pelvisY: 0.58, pelvisZ: 0.14, spine: [0.22, 0, 0], head: [0.1, 0.1, 0], leftArm: [-0.3, 0.2, -0.4], lElbow: [1.0, 0, 0], rightArm: [-0.3, -0.2, 0.4], rElbow: [1.0, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-1.5, 0, 0], rightLeg: [0.4, 0, 0], rKnee: [-1.4, 0, 0] }),
      K(0.46, OVER, { pelvisY: 0.98, pelvisZ: -0.5, spine: [0.22, 0, 0], head: [0.05, 0, 0], leftArm: [1.2, 0.1, -0.5], lElbow: [1.9, 0, 0], rightArm: [1.5, -0.1, 0.4], rElbow: [1.9, 0, 0], leftLeg: [-0.35, 0, 0], lKnee: [-0.7, 0, 0], rightLeg: [1.95, 0, 0], rKnee: [-1.95, 0, 0] }),
      K(0.76, SMOOTH, { pelvisY: 0.64, pelvisZ: -0.2, spine: [0.1, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-1.1, 0, 0], rightLeg: [0.5, 0, 0], rKnee: [-1.0, 0, 0] }),
      K(1.0),
    ],
  });

  // ------------------------------------------------------------------ HEAVY / GOD-OF-WAR STYLE
  add({
    id: "heavy_slam",
    name: "Titan Ground Slam",
    duration: 0.86,
    damage: 95,
    knockback: 30,
    hitTime: 0.56,
    hitZone: "torso",
    impactClip: "impact_heavy_launch",
    ragdollDelay: 0.12,
    keys: [
      K(0.0, SMOOTH),
      K(0.14, ANTI, { pelvisY: 0.74, spine: [0.06, 0, 0], leftArm: [0.9, 0.1, -0.3], lElbow: [1.8, 0, 0], rightArm: [0.9, -0.1, 0.3], rElbow: [1.8, 0, 0], leftLeg: [0.2, 0, -0.1], lKnee: [-0.4, 0, 0], rightLeg: [-0.1, 0, 0.1], rKnee: [-0.4, 0, 0] }),
      K(0.34, SMOOTH, { pelvisY: 0.9, pelvis: [0, 0, 0], spine: [-0.55, 0, 0], head: [-0.35, 0, 0], leftArm: [2.95, 0.2, -0.28], lElbow: [0.35, 0, 0], rightArm: [2.95, -0.2, 0.28], rElbow: [0.35, 0, 0], leftLeg: [0.1, 0, -0.08], lKnee: [-0.18, 0, 0], rightLeg: [-0.1, 0, 0.08], rKnee: [-0.18, 0, 0] }),
      K(0.56, SNAP, { pelvisY: 0.52, pelvisZ: -0.3, pelvis: [0, 0, 0], spine: [1.0, 0, 0], head: [0.45, 0, 0], leftArm: [1.05, 0.1, -0.15], lElbow: [0.15, 0, 0], rightArm: [1.05, -0.1, 0.15], rElbow: [0.15, 0, 0], leftLeg: [0.95, 0, -0.1], lKnee: [-1.45, 0, 0], rightLeg: [-0.55, 0, 0.1], rKnee: [-1.05, 0, 0] }),
      K(0.74, SMOOTH, { pelvisY: 0.58, pelvisZ: -0.26, spine: [0.85, 0, 0], head: [0.4, 0, 0], leftArm: [1.0, 0.1, -0.15], lElbow: [0.2, 0, 0], rightArm: [1.0, -0.1, 0.15], rElbow: [0.2, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-1.4, 0, 0], rightLeg: [-0.5, 0, 0], rKnee: [-1.0, 0, 0] }),
      K(1.0),
    ],
  });

  add({
    id: "rage_roar",
    name: "Rage Roar",
    category: "action",
    duration: 1.15,
    keys: [
      K(0.0, SMOOTH),
      K(0.28, ANTI, { pelvisY: 0.58, spine: [0.45, 0, 0], head: [0.4, 0, 0], leftArm: [-0.2, 0.2, -0.25], lElbow: [0.5, 0, 0], rightArm: [-0.2, -0.2, 0.25], rElbow: [0.5, 0, 0], leftLeg: [0.6, 0, -0.1], lKnee: [-1.0, 0, 0], rightLeg: [-0.3, 0, 0.1], rKnee: [-0.9, 0, 0] }),
      K(0.55, OVER, { pelvisY: 0.9, spine: [-0.55, 0, 0], head: [-0.75, 0, 0], leftArm: [0.5, 0.25, -1.3], lElbow: [1.1, 0, 0], rightArm: [0.5, -0.25, 1.3], rElbow: [1.1, 0, 0], leftLeg: [0.12, 0, -0.18], lKnee: [-0.2, 0, 0], rightLeg: [-0.12, 0, 0.18], rKnee: [-0.2, 0, 0] }),
      K(0.82, SMOOTH, { pelvisY: 0.88, spine: [-0.5, 0, 0], head: [-0.7, 0, 0], leftArm: [0.55, 0.25, -1.3], lElbow: [1.15, 0, 0], rightArm: [0.55, -0.25, 1.3], rElbow: [1.15, 0, 0] }),
      K(1.0),
    ],
  });

  // ------------------------------------------------------------------ DEFENCE
  add({
    id: "parry",
    name: "Deflect Parry",
    category: "action",
    duration: 0.4,
    keys: [
      K(0.0, SNAP),
      K(0.3, SNAP, { pelvisY: 0.76, pelvis: [0, -0.5, 0], spine: [-0.1, -0.4, 0], head: [0.05, 0.7, 0], leftArm: [1.2, 0.6, -0.5], lElbow: [1.3, 0, 0], rightArm: [1.35, -0.3, 0.95], rElbow: [0.85, 0, 0] }),
      K(0.65, SMOOTH, { pelvisY: 0.78, pelvis: [0, -0.35, 0], spine: [-0.1, -0.3, 0], leftArm: [1.0, 0.4, -0.3], lElbow: [1.4, 0, 0], rightArm: [1.1, -0.2, 0.6], rElbow: [1.1, 0, 0] }),
      K(1.0),
    ],
  });

  const lean = (s) => ({ pelvisY: 0.68, pelvisX: 0.22 * s, pelvis: [0, -0.26, 0.28 * s], spine: [0.1, -0.1, 0.78 * s], head: [0.1, 0.36, -0.55 * s], leftArm: [0.9, 0.15, -0.35], lElbow: [1.7, 0, 0], rightArm: [0.85, -0.18, 0.3], rElbow: [1.85, 0, 0], leftLeg: [0.35, 0, -0.2 * s], lKnee: [-0.6, 0, 0], rightLeg: [-0.3, 0, 0.2 * s], rKnee: [-0.55, 0, 0] });
  add({ id: "dodge_slip_l", name: "Slip Left", category: "action", duration: 0.44, keys: [K(0, SNAP), K(0.3, SNAP, lean(-1)), K(0.62, SMOOTH, lean(-0.6)), K(1.0)] });
  add({ id: "dodge_slip_r", name: "Slip Right", category: "action", duration: 0.44, keys: [K(0, SNAP), K(0.3, SNAP, lean(1)), K(0.62, SMOOTH, lean(0.6)), K(1.0)] });
  add({
    id: "dodge_duck",
    name: "Duck Under",
    category: "action",
    authored: true, // timed to MeleeBalance.duckDepth, so the recording must not replace it
    duration: 0.46,
    keys: [
      K(0, SNAP),
      K(0.30, SMOOTH, { pelvisY: 0.49, pelvisZ: 0.17, pelvisX: -0.065,
        spine: [-0.74, -0.34, 0.21], head: [0.52, 0.3, -0.12],
        leftArm: [1.54, 0.22, -0.22], lElbow: [2.04, 0, 0], rightArm: [1.4, -0.24, 0.2], rElbow: [2.14, 0, 0],
        leftLeg: [1.38, 0.12, -0.18], lKnee: [-1.93, 0, 0], rightLeg: [0.96, -0.24, 0.22], rKnee: [-2.04, 0, 0] }),
      K(0.66, SMOOTH, { pelvisY: 0.51, pelvisZ: 0.14, pelvisX: 0.055,
        spine: [-0.68, 0.28, -0.2], head: [0.44, -0.22, 0.14],
        leftArm: [1.38, 0.24, -0.2], lElbow: [2.09, 0, 0], rightArm: [1.5, -0.18, 0.22], rElbow: [2.04, 0, 0],
        leftLeg: [1.28, 0.12, -0.18], lKnee: [-1.96, 0, 0], rightLeg: [0.93, -0.18, 0.22], rKnee: [-1.92, 0, 0] }),
      K(1.0),
    ],
  });
  add({
    id: "dodge_back",
    name: "Back Hop",
    category: "action",
    duration: 0.44,
    keys: [
      K(0, SNAP),
      K(0.35, SNAP, { pelvisY: 0.9, pelvisZ: 0.4, spine: [-0.4, -0.1, 0], head: [-0.15, 0.3, 0], leftArm: [0.8, 0.2, -0.4], lElbow: [1.6, 0, 0], rightArm: [0.75, -0.2, 0.4], rElbow: [1.7, 0, 0], leftLeg: [-0.35, 0, 0], lKnee: [-0.9, 0, 0], rightLeg: [-0.45, 0, 0], rKnee: [-0.8, 0, 0] }),
      K(0.7, SMOOTH, { pelvisY: 0.74, pelvisZ: 0.15, spine: [-0.2, -0.1, 0] }),
      K(1.0),
    ],
  });
  add({
    id: "block_hit",
    name: "Guard Recoil",
    category: "action",
    mask: "full",
    duration: 0.32,
    keys: [
      K(0, SNAP),
      K(0.25, SNAP, { pelvisY: 0.74, pelvisZ: 0.14, spine: [-0.32, -0.1, 0.05], head: [-0.1, 0.3, 0], leftArm: [1.2, 0.35, -0.2], lElbow: [1.9, 0, 0], rightArm: [1.2, -0.35, 0.2], rElbow: [1.9, 0, 0], leftLeg: [0.25, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [-0.4, 0, 0], rKnee: [-0.5, 0, 0] }),
      K(1.0),
    ],
  });

  // ------------------------------------------------------------------ LOOPS: stance, shadow-boxing, kata
  const bounce = (y) => ({ pelvisY: y });
  add({
    id: "idle_fight",
    name: "Fighter Stance (Bounce & Shift)",
    category: "locomotion",
    loop: true,
    duration: 1.0,
    keys: [
      K(0.0, SMOOTH, { ...bounce(0.77), pelvis: [0, -0.3, 0.04], spine: [-0.13, -0.16, 0.04], head: [0.05, 0.38, -0.03], leftArm: [0.78, 0.17, -0.14], rightArm: [0.7, -0.2, 0.12] }),
      K(0.25, SMOOTH, { ...bounce(0.83), pelvis: [0, -0.22, -0.02], spine: [-0.1, -0.1, -0.03], head: [0.03, 0.32, 0.02], leftArm: [0.7, 0.14, -0.1], lElbow: [1.62, 0, 0], rightArm: [0.62, -0.16, 0.1], leftLeg: [0.34, 0, 0], rightLeg: [-0.28, 0, 0] }),
      K(0.5, SMOOTH, { ...bounce(0.77), pelvis: [0, -0.3, -0.04], spine: [-0.13, -0.18, -0.04], head: [0.05, 0.4, 0.03], leftArm: [0.8, 0.18, -0.16], rightArm: [0.72, -0.22, 0.14] }),
      K(0.75, SMOOTH, { ...bounce(0.83), pelvis: [0, -0.22, 0.02], spine: [-0.1, -0.1, 0.03], head: [0.03, 0.32, -0.02], leftArm: [0.7, 0.14, -0.1], rightArm: [0.62, -0.16, 0.1], leftLeg: [0.34, 0, 0], rightLeg: [-0.28, 0, 0] }),
      K(1.0, SMOOTH, { ...bounce(0.77), pelvis: [0, -0.3, 0.04], spine: [-0.13, -0.16, 0.04], head: [0.05, 0.38, -0.03], leftArm: [0.78, 0.17, -0.14], rightArm: [0.7, -0.2, 0.12] }),
    ],
  });

  const jabPose = { pelvisY: 0.75, pelvisZ: -0.2, pelvis: [0, -0.34, 0], spine: [-0.22, -0.46, -0.08], head: [0.1, 0.74, 0.05], leftArm: [1.72, 0.18, 0.08], lElbow: [0.06, 0, 0], rightArm: [0.82, -0.28, 0.08], rElbow: [1.85, 0, 0], leftLeg: [0.54, 0, 0], lKnee: [-0.62, 0, 0], rightLeg: [-0.48, 0, 0], rKnee: [-0.26, 0, 0] };
  const crossPose = { pelvisY: 0.72, pelvisZ: -0.26, pelvis: [0, 0.56, 0], spine: [-0.28, 0.62, 0.12], head: [0.16, -1.1, -0.06], leftArm: [0.65, 0.28, -0.15], lElbow: [1.82, 0, 0], rightArm: [1.82, -0.18, -0.08], rElbow: [0.05, 0, 0], leftLeg: [0.62, 0, 0], lKnee: [-0.72, 0, 0], rightLeg: [-0.56, 0, 0], rKnee: [-0.28, 0, 0] };
  const hookPose = { pelvisY: 0.74, pelvisZ: -0.2, pelvis: [0, -0.62, 0], spine: [-0.12, -0.7, 0.1], head: [0.1, 1.0, 0], leftArm: [1.46, 0.58, -0.22], lElbow: [1.1, 0, 0], rightArm: [0.74, -0.22, 0.16], rElbow: [1.78, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.6, 0, 0], rightLeg: [-0.42, 0, 0], rKnee: [-0.3, 0, 0] };
  const weave = (s) => ({ pelvisY: 0.66, pelvisX: 0.2 * s, pelvis: [0, -0.26, 0.2 * s], spine: [0.15, -0.1, 0.7 * s], head: [0.15, 0.36, -0.5 * s], leftArm: [0.85, 0.15, -0.2], lElbow: [1.75, 0, 0], rightArm: [0.8, -0.18, 0.15], rElbow: [1.85, 0, 0], leftLeg: [0.34, 0, 0], lKnee: [-0.6, 0, 0], rightLeg: [-0.26, 0, 0], rKnee: [-0.55, 0, 0] });
  add({
    id: "shadow_box",
    name: "Shadow Boxing Combo Loop",
    category: "locomotion",
    loop: true,
    duration: 3.2,
    keys: [
      K(0.0, SMOOTH),
      K(0.06, SMOOTH, { pelvisY: 0.82 }),
      K(0.12, SNAP, jabPose),
      K(0.17, SMOOTH),
      K(0.22, SNAP, jabPose),
      K(0.27, SMOOTH, { pelvisY: 0.82 }),
      K(0.33, SNAP, crossPose),
      K(0.39, SMOOTH, { pelvisY: 0.8 }),
      K(0.46, SMOOTH, weave(-1)),
      K(0.54, SMOOTH, weave(1)),
      K(0.6, SMOOTH, { pelvisY: 0.82 }),
      K(0.66, SNAP, hookPose),
      K(0.72, SNAP, crossPose),
      K(0.78, SMOOTH, { pelvisY: 0.8 }),
      K(0.86, SMOOTH, weave(1)),
      K(0.93, SMOOTH, { pelvisY: 0.82 }),
      K(1.0, SMOOTH),
    ],
  });

  const horse = { pelvisY: 0.52, pelvis: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], leftLeg: [0.25, 0, -0.55], lKnee: [-0.95, 0, 0], rightLeg: [0.25, 0, 0.55], rKnee: [-0.95, 0, 0], leftArm: [0.5, 0.2, -0.3], lElbow: [2.0, 0, 0], rightArm: [0.5, -0.2, 0.3], rElbow: [2.0, 0, 0] };
  add({
    id: "kata_flow",
    name: "Martial Arts Kata Loop",
    category: "locomotion",
    loop: true,
    duration: 4.2,
    keys: [
      K(0.0, SMOOTH),
      K(0.1, SMOOTH, horse),
      K(0.2, SNAP, { ...horse, pelvis: [0, -0.4, 0], spine: [0, -0.4, 0], head: [0, 0.4, 0], leftArm: [1.62, 0.1, -0.1], lElbow: [0.1, 0, 0] }),
      K(0.3, SMOOTH, horse),
      K(0.4, SNAP, { ...horse, pelvis: [0, 0.4, 0], spine: [0, 0.4, 0], head: [0, -0.4, 0], rightArm: [1.62, -0.1, 0.1], rElbow: [0.1, 0, 0] }),
      K(0.5, SMOOTH, { pelvisY: 0.76, pelvis: [0, -0.3, 0], spine: [-0.1, -0.2, 0.05], leftArm: [2.4, 0.3, -0.4], lElbow: [1.0, 0, 0], rightArm: [0.6, -0.3, 0.4], rElbow: [1.9, 0, 0], leftLeg: [0.3, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [-0.2, 0, 0], rKnee: [-0.4, 0, 0] }),
      // crane stance
      K(0.62, SMOOTH, { pelvisY: 0.86, pelvis: [0, -0.2, 0], spine: [-0.1, 0, 0], head: [0, 0.2, 0], leftArm: [0.4, 0.2, -1.15], lElbow: [0.7, 0, 0], rightArm: [0.4, -0.2, 1.15], rElbow: [0.7, 0, 0], leftLeg: [0.05, 0, 0], lKnee: [-0.15, 0, 0], rightLeg: [1.5, 0, 0.1], rKnee: [-1.6, 0, 0] }),
      // side kick
      K(0.74, SNAP, { pelvisY: 0.8, pelvis: [0, 1.3, 0], spine: [0, 0.2, 0.45], head: [0, -1.2, -0.2], leftArm: [0.8, 0, -0.2], lElbow: [1.5, 0, 0], rightArm: [0.5, -0.2, 0.4], rElbow: [1.4, 0, 0], leftLeg: [0, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [0.15, 0, 1.55], rKnee: [-0.05, 0, 0] }),
      K(0.85, SMOOTH, { ...horse, pelvis: [0, 0.3, 0] }),
      K(1.0, SMOOTH),
    ],
  });

  return clips;
}

// -------------------------------------------------------------------------------------
//  Hand-to-hand upgrades: richer multi-key versions of the core free-flow moves.
//  Only `keys` (+ optional timing) are replaced; damage / knockback / impact stay as authored.
// -------------------------------------------------------------------------------------
export function buildHandUpgrades(C, GUARD) {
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
  const LEGS = { leftLeg: [0.45, 0, 0], lKnee: [-0.6, 0, 0], rightLeg: [-0.38, 0, 0], rKnee: [-0.55, 0, 0] };
  const U = {};

  // Lead jab: quick step-in, shoulder-led, snaps back to guard
  U.punch_jab = { hitTime: 0.44, duration: 0.36, keys: [
    K(0.0, WIND),
    K(0.16, ANTI, { pelvisY: 0.74, pelvisZ: 0.06, pelvis: [0, -0.1, 0], spine: [-0.1, -0.05, 0.04], head: [0.06, 0.2, 0], leftArm: [0.9, 0.2, -0.2], lElbow: [1.9, 0, 0], rightArm: [0.7, -0.2, 0.12], rElbow: [1.8, 0, 0], ...LEGS }),
    K(0.42, OVER, { pelvisY: 0.72, pelvisZ: -0.3, pelvis: [0, -0.42, 0], spine: [-0.2, -0.38, 0.06], head: [0.12, 0.55, 0], leftArm: [1.58, 0.1, -0.1], lElbow: [0.08, 0, 0], rightArm: [0.8, -0.2, 0.14], rElbow: [1.9, 0, 0], leftLeg: [0.8, 0, 0], lKnee: [-0.85, 0, 0], rightLeg: [-0.55, 0, 0], rKnee: [-0.3, 0, 0] }),
    K(0.52, SMOOTH, { pelvisY: 0.72, pelvisZ: -0.3, pelvis: [0, -0.42, 0], spine: [-0.2, -0.38, 0.06], head: [0.12, 0.55, 0], leftArm: [1.58, 0.1, -0.1], lElbow: [0.1, 0, 0], rightArm: [0.8, -0.2, 0.14], rElbow: [1.9, 0, 0], leftLeg: [0.8, 0, 0], lKnee: [-0.85, 0, 0], rightLeg: [-0.55, 0, 0], rKnee: [-0.3, 0, 0] }),
    K(0.78, SMOOTH, { pelvisY: 0.76, pelvisZ: -0.1, pelvis: [0, -0.28, 0], spine: [-0.14, -0.2, 0], leftArm: [0.95, 0.15, -0.15], lElbow: [1.7, 0, 0], ...LEGS }),
    K(1.0),
  ] };

  // Rear cross: hip + shoulder rotation, rear heel pivots
  U.punch_cross = { hitTime: 0.48, duration: 0.42, keys: [
    K(0.0, WIND),
    K(0.2, ANTI, { pelvisY: 0.72, pelvisZ: 0.1, pelvis: [0, -0.55, 0], spine: [-0.08, -0.5, 0.1], head: [0.06, 0.8, 0], leftArm: [0.95, 0.15, -0.2], lElbow: [1.6, 0, 0], rightArm: [0.5, -0.3, 0.2], rElbow: [2.1, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.6, 0, 0], rightLeg: [-0.4, 0, 0], rKnee: [-0.8, 0, 0] }),
    K(0.46, OVER, { pelvisY: 0.7, pelvisZ: -0.36, pelvis: [0, 0.62, 0], spine: [-0.3, 0.7, 0.14], head: [0.12, -1.0, 0], leftArm: [0.9, 0.35, -0.25], lElbow: [1.9, 0, 0], rightArm: [1.62, -0.15, 0.08], rElbow: [0.06, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.6, 0, 0], rKnee: [-0.25, 0, 0] }),
    K(0.56, SMOOTH, { pelvisY: 0.7, pelvisZ: -0.36, pelvis: [0, 0.62, 0], spine: [-0.3, 0.7, 0.14], head: [0.12, -1.0, 0], leftArm: [0.9, 0.35, -0.25], lElbow: [1.9, 0, 0], rightArm: [1.62, -0.15, 0.08], rElbow: [0.08, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.6, 0, 0], rKnee: [-0.25, 0, 0] }),
    K(0.8, SMOOTH, { pelvisY: 0.74, pelvisZ: -0.18, pelvis: [0, 0.3, 0], spine: [-0.18, 0.3, 0.05], rightArm: [1.1, -0.1, 0.12], rElbow: [1.3, 0, 0], ...LEGS }),
    K(1.0),
  ] };

  // Hook: wide horizontal arc, whole torso whips round
  U.punch_hook = { hitTime: 0.5, duration: 0.46, keys: [
    K(0.0, WIND),
    K(0.22, ANTI, { pelvisY: 0.68, pelvisZ: 0.08, pelvis: [0, -0.8, 0], spine: [-0.06, -0.75, 0.18], head: [0.05, 0.95, 0], leftArm: [0.9, 0.2, -0.25], lElbow: [1.7, 0, 0], rightArm: [0.7, 0.2, 1.1], rElbow: [1.7, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.7, 0, 0], rightLeg: [-0.4, 0, 0], rKnee: [-0.8, 0, 0] }),
    K(0.48, OVER, { pelvisY: 0.7, pelvisZ: -0.28, pelvis: [0, 0.95, 0], spine: [-0.22, 0.95, 0.2], head: [0.1, -1.2, 0], leftArm: [0.85, 0.3, -0.3], lElbow: [1.9, 0, 0], rightArm: [1.45, -0.7, 1.35], rElbow: [1.55, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.6, 0, 0], rKnee: [-0.3, 0, 0] }),
    K(0.58, SMOOTH, { pelvisY: 0.7, pelvisZ: -0.28, pelvis: [0, 0.95, 0], spine: [-0.22, 0.95, 0.2], head: [0.1, -1.2, 0], leftArm: [0.85, 0.3, -0.3], lElbow: [1.9, 0, 0], rightArm: [1.45, -0.7, 1.35], rElbow: [1.55, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.6, 0, 0], rKnee: [-0.3, 0, 0] }),
    K(0.82, SMOOTH, { pelvisY: 0.74, pelvis: [0, 0.45, 0], spine: [-0.15, 0.45, 0.05], rightArm: [1.0, -0.2, 0.4], rElbow: [1.6, 0, 0], ...LEGS }),
    K(1.0),
  ] };

  // Uppercut: sink low, explode up through the legs
  U.punch_uppercut = { hitTime: 0.52, duration: 0.5, keys: [
    K(0.0, WIND),
    K(0.24, ANTI, { pelvisY: 0.52, pelvisZ: 0.1, pelvis: [0, -0.3, 0], spine: [0.3, -0.35, 0.12], head: [-0.1, 0.6, 0], leftArm: [0.8, 0.2, -0.2], lElbow: [1.7, 0, 0], rightArm: [-0.1, -0.2, 0.25], rElbow: [1.2, 0, 0], leftLeg: [0.65, 0, 0], lKnee: [-1.0, 0, 0], rightLeg: [-0.5, 0, 0], rKnee: [-1.0, 0, 0] }),
    K(0.5, OVER, { pelvisY: 0.92, pelvisZ: -0.3, pelvis: [0, 0.55, 0], spine: [-0.14, 0.5, 0.1], head: [0.0, -0.7, 0], leftArm: [0.9, 0.3, -0.3], lElbow: [1.9, 0, 0], rightArm: [2.35, -0.2, 0.2], rElbow: [0.9, 0, 0], leftLeg: [0.2, 0, 0], lKnee: [-0.3, 0, 0], rightLeg: [-0.1, 0, 0], rKnee: [-0.2, 0, 0] }),
    K(0.6, SMOOTH, { pelvisY: 0.92, pelvisZ: -0.3, pelvis: [0, 0.55, 0], spine: [-0.14, 0.5, 0.1], head: [0.0, -0.7, 0], leftArm: [0.9, 0.3, -0.3], lElbow: [1.9, 0, 0], rightArm: [2.35, -0.2, 0.2], rElbow: [0.9, 0, 0], leftLeg: [0.2, 0, 0], lKnee: [-0.3, 0, 0], rightLeg: [-0.1, 0, 0], rKnee: [-0.2, 0, 0] }),
    K(0.85, SMOOTH, { pelvisY: 0.76, spine: [-0.2, 0.2, 0], rightArm: [1.3, -0.1, 0.2], rElbow: [1.5, 0, 0], ...LEGS }),
    K(1.0),
  ] };

  // Front kick (push): knee chamber -> snap -> recoil
  U.kick_front = { hitTime: 0.52, duration: 0.52, keys: [
    K(0.0, WIND),
    K(0.26, ANTI, { pelvisY: 0.8, pelvisZ: 0.08, spine: [0.05, 0, 0], head: [0.05, 0.2, 0], leftArm: [0.5, 0.3, -0.5], lElbow: [1.5, 0, 0], rightArm: [0.4, -0.3, 0.5], rElbow: [1.5, 0, 0], leftLeg: [0.1, 0, 0], lKnee: [-0.2, 0, 0], rightLeg: [1.3, 0, 0], rKnee: [-1.9, 0, 0] }),
    K(0.5, OVER, { pelvisY: 0.8, pelvisZ: -0.2, spine: [-0.28, 0, 0], head: [0.1, 0, 0], leftArm: [0.9, 0.3, -0.6], lElbow: [1.4, 0, 0], rightArm: [0.3, -0.2, 0.8], rElbow: [1.3, 0, 0], leftLeg: [0.12, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [1.75, 0, 0.05], rKnee: [-0.08, 0, 0] }),
    K(0.6, SMOOTH, { pelvisY: 0.8, pelvisZ: -0.2, spine: [-0.28, 0, 0], head: [0.1, 0, 0], leftArm: [0.9, 0.3, -0.6], lElbow: [1.4, 0, 0], rightArm: [0.3, -0.2, 0.8], rElbow: [1.3, 0, 0], leftLeg: [0.12, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [1.75, 0, 0.05], rKnee: [-0.1, 0, 0] }),
    K(0.8, SMOOTH, { pelvisY: 0.78, rightLeg: [0.6, 0, 0], rKnee: [-1.2, 0, 0], leftLeg: [0.25, 0, 0], lKnee: [-0.4, 0, 0] }),
    K(1.0),
  ] };

  // Roundhouse: pivot on the standing foot, leg whips in a flat arc
  U.kick_roundhouse = { hitTime: 0.52, duration: 0.62, keys: [
    K(0.0, WIND),
    K(0.24, ANTI, { pelvisY: 0.74, pelvis: [0, -0.7, 0], spine: [0, -0.6, -0.15], head: [0.04, 0.9, 0], leftArm: [0.7, 0.2, -0.6], lElbow: [1.6, 0, 0], rightArm: [0.5, -0.3, 0.9], rElbow: [1.4, 0, 0], leftLeg: [0.2, 0, 0], lKnee: [-0.35, 0, 0], rightLeg: [0.9, 0, 0.5], rKnee: [-1.7, 0, 0] }),
    K(0.5, OVER, { pelvisY: 0.8, pelvis: [0, 0.95, 0], spine: [0.1, 0.85, -0.45], head: [0.05, -1.2, 0], leftArm: [0.6, 0.3, -1.1], lElbow: [1.2, 0, 0], rightArm: [0.4, -0.3, 1.0], rElbow: [1.2, 0, 0], leftLeg: [0.1, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [1.5, 0, 0.95], rKnee: [-0.12, 0, 0] }),
    K(0.6, SMOOTH, { pelvisY: 0.8, pelvis: [0, 0.95, 0], spine: [0.1, 0.85, -0.45], head: [0.05, -1.2, 0], leftArm: [0.6, 0.3, -1.1], lElbow: [1.2, 0, 0], rightArm: [0.4, -0.3, 1.0], rElbow: [1.2, 0, 0], leftLeg: [0.1, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [1.5, 0, 0.95], rKnee: [-0.14, 0, 0] }),
    K(0.82, SMOOTH, { pelvisY: 0.76, pelvis: [0, 0.4, 0], spine: [0, 0.35, -0.1], rightLeg: [0.3, 0, 0.3], rKnee: [-0.9, 0, 0] }),
    K(1.0),
  ] };

  // Knee strike: clinch pull-down then drive the knee up
  U.knee_strike = { hitTime: 0.52, duration: 0.5, keys: [
    K(0.0, WIND),
    K(0.22, ANTI, { pelvisY: 0.78, pelvisZ: 0.1, spine: [-0.15, 0, 0], head: [-0.05, 0.1, 0], leftArm: [1.2, 0.1, -0.3], lElbow: [1.0, 0, 0], rightArm: [1.2, -0.1, 0.3], rElbow: [1.0, 0, 0], leftLeg: [0.2, 0, 0], lKnee: [-0.3, 0, 0], rightLeg: [-0.2, 0, 0], rKnee: [-0.4, 0, 0] }),
    K(0.5, OVER, { pelvisY: 0.9, pelvisZ: -0.3, spine: [0.42, 0, 0], head: [0.3, 0, 0], leftArm: [0.5, 0.1, -0.4], lElbow: [1.6, 0, 0], rightArm: [0.5, -0.1, 0.4], rElbow: [1.6, 0, 0], leftLeg: [-0.1, 0, 0], lKnee: [-0.15, 0, 0], rightLeg: [1.85, 0, 0], rKnee: [-1.95, 0, 0] }),
    K(0.6, SMOOTH, { pelvisY: 0.9, pelvisZ: -0.3, spine: [0.42, 0, 0], head: [0.3, 0, 0], leftArm: [0.5, 0.1, -0.4], lElbow: [1.6, 0, 0], rightArm: [0.5, -0.1, 0.4], rElbow: [1.6, 0, 0], leftLeg: [-0.1, 0, 0], lKnee: [-0.15, 0, 0], rightLeg: [1.85, 0, 0], rKnee: [-1.95, 0, 0] }),
    K(0.82, SMOOTH, { pelvisY: 0.78, spine: [0.1, 0, 0], rightLeg: [0.5, 0, 0], rKnee: [-1.1, 0, 0] }),
    K(1.0),
  ] };

  // Elbow smash: short step, elbow drives across at head height
  U.elbow_smash = { hitTime: 0.48, duration: 0.44, keys: [
    K(0.0, WIND),
    K(0.2, ANTI, { pelvisY: 0.72, pelvis: [0, -0.5, 0], spine: [-0.05, -0.5, 0.1], head: [0.05, 0.7, 0], rightArm: [0.9, -0.3, 1.0], rElbow: [2.4, 0, 0], leftArm: [0.9, 0.2, -0.25], lElbow: [1.7, 0, 0], ...LEGS }),
    K(0.46, OVER, { pelvisY: 0.7, pelvisZ: -0.3, pelvis: [0, 0.8, 0], spine: [-0.25, 0.85, 0.12], head: [0.1, -1.0, 0], rightArm: [1.4, 0.3, 1.0], rElbow: [2.45, 0, 0], leftArm: [0.9, 0.3, -0.3], lElbow: [1.9, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.6, 0, 0], rKnee: [-0.3, 0, 0] }),
    K(0.56, SMOOTH, { pelvisY: 0.7, pelvisZ: -0.3, pelvis: [0, 0.8, 0], spine: [-0.25, 0.85, 0.12], head: [0.1, -1.0, 0], rightArm: [1.4, 0.3, 1.0], rElbow: [2.45, 0, 0], leftArm: [0.9, 0.3, -0.3], lElbow: [1.9, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.6, 0, 0], rKnee: [-0.3, 0, 0] }),
    K(0.82, SMOOTH, { pelvisY: 0.74, pelvis: [0, 0.4, 0], spine: [-0.15, 0.4, 0], rightArm: [0.9, -0.1, 0.4], rElbow: [1.8, 0, 0], ...LEGS }),
    K(1.0),
  ] };

  // ---- Proximal-to-distal sequencing (how real strikes work): the legs/hips fire first, the torso
  // follows, the limb itself arrives last; after contact the limb snaps back to guard BEFORE the body.
  const ARM = {
    punch_jab: ["leftArm", "lElbow"],
    punch_cross: ["rightArm", "rElbow"],
    punch_hook: ["rightArm", "rElbow"],
    punch_uppercut: ["rightArm", "rElbow"],
    elbow_smash: ["rightArm", "rElbow"],
    kick_front: ["rightLeg", "rKnee"],
    kick_roundhouse: ["rightLeg", "rKnee"],
    knee_strike: ["rightLeg", "rKnee"],
  };
  const mixPose = (a, b, t) => {
    const r = {};
    for (const k in a) {
      const av = a[k], bv = b[k] === undefined ? a[k] : b[k];
      r[k] = Array.isArray(av) ? av.map((v, n) => v + (bv[n] - v) * t) : av + (bv - av) * t;
    }
    return r;
  };
  for (const id in ARM) {
    const u = U[id];
    if (!u) continue;
    const load = u.keys[1].pose;
    const impact = u.keys[2].pose;
    const rec = u.keys[4].pose;
    const take = (base, from) => {
      const o = { ...base };
      for (const k of ARM[id]) o[k] = from[k];
      return o;
    };
    const kick = id.startsWith("kick") || id === "knee_strike";
    u.hitTime = 0.48;
    u.keys = [
      { t: 0.0, curve: WIND.pts, pose: GUARD },
      { t: 0.17, curve: ANTI.pts, pose: load },
      // hips + torso launch first, the limb is still coiled
      { t: 0.33, curve: SMOOTH.pts, pose: take(impact, load) },
      // limb whips out last: arrival = impact
      { t: 0.46, curve: SNAP.pts, pose: impact },
      { t: 0.53, curve: SMOOTH.pts, pose: impact },
      // limb retracts to chamber/guard first while the body is still turned
      { t: 0.66, curve: SMOOTH.pts, pose: take(mixPose(impact, rec, kick ? 0.3 : 0.4), kick ? load : mixPose(load, GUARD, 0.5)) },
      { t: 0.84, curve: SMOOTH.pts, pose: rec },
      { t: 1.0, curve: SMOOTH.pts, pose: GUARD },
    ];
  }
  return U;
}
