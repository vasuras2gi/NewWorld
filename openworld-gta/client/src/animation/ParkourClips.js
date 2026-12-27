// =====================================================================================
//  ParkourClips — hand-keyed parkour set (vault, mantle, climb, hang, wall-run, flip).
//  Conventions of this rig:  arm/leg x>0 swings FORWARD,  knee flexion = NEGATIVE x,
//  elbow flexion = POSITIVE x,  spine x<0 leans forward,  pelvisY 0.84 = standing hip height.
//  The Parkour controller drives clip time from the real motion progress and layers
//  analytic hand / foot IK on top so hands and feet land on the actual ledge / wall.
// =====================================================================================
const NEUTRAL = {
  pelvisX: 0, pelvisY: 0.84, pelvisZ: 0,
  pelvis: [0, 0, 0], spine: [-0.03, 0, 0], head: [0, 0, 0],
  leftArm: [0.06, 0, -0.06], lElbow: [0.24, 0, 0], rightArm: [0.06, 0, 0.06], rElbow: [0.24, 0, 0],
  leftLeg: [0.05, 0, 0], lKnee: [-0.1, 0, 0], rightLeg: [-0.05, 0, 0], rKnee: [-0.1, 0, 0],
};
const P = (o) => ({ ...NEUTRAL, ...o });

// mirror a pose left <-> right (for wall-run on the other side)
function mirror(p) {
  const out = { ...p };
  const flip = (v) => [v[0], -v[1], -v[2]];
  out.pelvisX = -(p.pelvisX || 0);
  out.pelvis = flip(p.pelvis); out.spine = flip(p.spine); out.head = flip(p.head);
  out.leftArm = flip(p.rightArm); out.rightArm = flip(p.leftArm);
  out.lElbow = [...p.rElbow]; out.rElbow = [...p.lElbow];
  out.leftLeg = flip(p.rightLeg); out.rightLeg = flip(p.leftLeg);
  out.lKnee = [...p.rKnee]; out.rKnee = [...p.lKnee];
  return out;
}

export function buildParkourClips(C) {
  const SM = C.smooth.pts, OS = C.overshoot.pts, FO = C.fastOut.pts, LIN = C.linear.pts;
  const K = (t, pose, curve = SM) => ({ t, pose, curve });
  const clips = {};

  // ---------------------------------------------------------------- CLIMB (loop) ----
  // limbs are IK-planted on the wall; the clip supplies the torso / hip sway and a fallback limb cycle
  const climbA = P({
    pelvisY: 0.83, pelvisZ: 0.05, pelvisX: 0.025, pelvis: [0.04, 0.12, 0.05], spine: [0.08, -0.14, -0.04], head: [-0.3, 0.1, 0],
    leftArm: [2.95, 0, -0.22], lElbow: [0.2, 0, 0], rightArm: [2.0, 0, 0.3], rElbow: [1.5, 0, 0],
    leftLeg: [0.25, 0, -0.04], lKnee: [-0.3, 0, 0], rightLeg: [1.25, 0, 0.1], rKnee: [-1.5, 0, 0],
  });
  const climbM = P({
    pelvisY: 0.8, pelvisZ: 0.07, pelvis: [0.06, 0, 0], spine: [0.1, 0, 0], head: [-0.34, 0, 0],
    leftArm: [2.6, 0, -0.26], lElbow: [0.55, 0, 0], rightArm: [2.6, 0, 0.26], rElbow: [0.55, 0, 0],
    leftLeg: [0.8, 0, -0.06], lKnee: [-0.9, 0, 0], rightLeg: [0.8, 0, 0.06], rKnee: [-0.9, 0, 0],
  });
  const climbB = P({
    pelvisY: 0.83, pelvisZ: 0.05, pelvisX: -0.025, pelvis: [0.04, -0.12, -0.05], spine: [0.08, 0.14, 0.04], head: [-0.3, -0.1, 0],
    leftArm: [2.0, 0, -0.3], lElbow: [1.5, 0, 0], rightArm: [2.95, 0, 0.22], rElbow: [0.2, 0, 0],
    leftLeg: [1.25, 0, -0.1], lKnee: [-1.5, 0, 0], rightLeg: [0.25, 0, 0.04], rKnee: [-0.3, 0, 0],
  });
  clips.pk_climb = {
    id: "pk_climb", name: "Parkour Wall Climb", category: "parkour", mask: "full", duration: 1.1, loop: true,
    keys: [K(0, climbA), K(0.25, climbM), K(0.5, climbB), K(0.75, climbM), K(1, climbA)],
  };

  // ---------------------------------------------------------------- HANG (loop) ----
  const hangA = P({
    pelvisY: 0.82, pelvis: [0.02, 0.03, 0.02], spine: [0.04, 0, 0], head: [-0.32, 0, 0],
    leftArm: [3.0, 0, -0.2], lElbow: [0.18, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.18, 0, 0],
    leftLeg: [0.18, 0, -0.05], lKnee: [-0.32, 0, 0], rightLeg: [-0.1, 0, 0.05], rKnee: [-0.22, 0, 0],
  });
  const hangB = P({
    pelvisY: 0.82, pelvis: [0.02, -0.03, -0.02], spine: [0.05, 0, 0], head: [-0.3, 0, 0],
    leftArm: [3.0, 0, -0.2], lElbow: [0.18, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.18, 0, 0],
    leftLeg: [0.06, 0, -0.05], lKnee: [-0.22, 0, 0], rightLeg: [0.2, 0, 0.05], rKnee: [-0.34, 0, 0],
  });
  clips.pk_hang = {
    id: "pk_hang", name: "Parkour Ledge Hang", category: "parkour", mask: "full", duration: 2.2, loop: true,
    keys: [K(0, hangA), K(0.5, hangB), K(1, hangA)],
  };

  // ---------------------------------------------------------------- MANTLE (non-loop) ----
  // 0-0.2 grab & settle, 0.2-0.6 pull-up (knee drives onto the ledge), 0.6-1 rise and step out
  clips.pk_mantle = {
    id: "pk_mantle", name: "Parkour Ledge Mantle", category: "parkour", mask: "full", duration: 1.0, loop: false,
    keys: [
      K(0.0, P({ pelvisY: 0.82, spine: [0.04, 0, 0], head: [-0.32, 0, 0], leftArm: [3.0, 0, -0.2], lElbow: [0.18, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.18, 0, 0], leftLeg: [0.3, 0, -0.04], lKnee: [-0.5, 0, 0], rightLeg: [0.0, 0, 0.04], rKnee: [-0.3, 0, 0] })),
      K(0.2, P({ pelvisY: 0.83, spine: [0.02, 0, 0], head: [-0.3, 0, 0], leftArm: [3.0, 0, -0.2], lElbow: [0.3, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.3, 0, 0], leftLeg: [0.55, 0, -0.05], lKnee: [-0.8, 0, 0], rightLeg: [0.1, 0, 0.05], rKnee: [-0.3, 0, 0] })),
      K(0.38, P({ pelvisY: 0.86, pelvisZ: -0.03, spine: [-0.18, 0, 0], head: [-0.05, 0, 0], leftArm: [2.3, 0, -0.22], lElbow: [1.9, 0, 0], rightArm: [2.3, 0, 0.22], rElbow: [1.9, 0, 0], leftLeg: [1.65, 0, -0.1], lKnee: [-1.75, 0, 0], rightLeg: [0.35, 0, 0.04], rKnee: [-0.55, 0, 0] })),
      K(0.6, P({ pelvisY: 0.8, pelvisZ: -0.1, spine: [-0.62, 0, 0], head: [0.28, 0, 0], leftArm: [1.2, 0, -0.18], lElbow: [1.05, 0, 0], rightArm: [1.2, 0, 0.18], rElbow: [1.05, 0, 0], leftLeg: [1.45, 0, -0.08], lKnee: [-1.9, 0, 0], rightLeg: [-0.25, 0, 0.04], rKnee: [-0.95, 0, 0] })),
      K(0.8, P({ pelvisY: 0.78, pelvisZ: -0.04, spine: [-0.32, 0, 0], head: [0.1, 0, 0], leftArm: [0.55, 0, -0.14], lElbow: [0.6, 0, 0], rightArm: [0.2, 0, 0.14], rElbow: [0.45, 0, 0], leftLeg: [0.55, 0, 0], lKnee: [-0.75, 0, 0], rightLeg: [-0.05, 0, 0], rKnee: [-0.5, 0, 0] })),
      K(1.0, P({ pelvisY: 0.84, spine: [-0.1, 0, 0], head: [0, 0, 0], leftArm: [0.1, 0, -0.08], lElbow: [0.3, 0, 0], rightArm: [0.1, 0, 0.08], rElbow: [0.3, 0, 0], leftLeg: [0.12, 0, 0], lKnee: [-0.2, 0, 0], rightLeg: [-0.1, 0, 0], rKnee: [-0.2, 0, 0] })),
    ],
  };

  // ---------------------------------------------------------------- VAULT (non-loop) ----
  // speed vault: plant both hands, throw the hips over sideways, legs clear the obstacle, run out
  clips.pk_vault = {
    id: "pk_vault", name: "Parkour Speed Vault", category: "parkour", mask: "full", duration: 0.56, loop: false,
    keys: [
      K(0.0, P({ pelvisY: 0.8, spine: [-0.3, 0, 0], head: [0.1, 0, 0], leftArm: [-0.5, 0, -0.1], lElbow: [1.2, 0, 0], rightArm: [0.9, 0, 0.1], rElbow: [1.3, 0, 0], leftLeg: [0.95, 0, 0], lKnee: [-1.15, 0, 0], rightLeg: [-0.45, 0, 0], rKnee: [-0.95, 0, 0] }), FO),
      K(0.2, P({ pelvisY: 0.9, pelvisZ: -0.05, pelvis: [-0.05, 0.25, 0.1], spine: [-0.55, -0.12, 0.06], head: [0.25, 0, 0], leftArm: [1.55, 0, -0.18], lElbow: [0.25, 0, 0], rightArm: [1.55, 0, 0.18], rElbow: [0.25, 0, 0], leftLeg: [1.25, 0, -0.2], lKnee: [-1.7, 0, 0], rightLeg: [1.05, 0, 0.15], rKnee: [-1.9, 0, 0] })),
      K(0.45, P({ pelvisY: 0.95, pelvisZ: -0.02, pelvis: [-0.08, 0.5, 0.3], spine: [-0.5, -0.3, 0.12], head: [0.2, -0.2, 0], leftArm: [1.3, 0, -0.2], lElbow: [0.3, 0, 0], rightArm: [1.55, 0, 0.18], rElbow: [0.25, 0, 0], leftLeg: [1.35, 0, -0.55], lKnee: [-1.15, 0, 0], rightLeg: [0.85, 0, 0.25], rKnee: [-1.7, 0, 0] })),
      K(0.7, P({ pelvisY: 0.85, pelvis: [-0.04, 0.2, 0.05], spine: [-0.32, -0.1, 0], head: [0.08, 0, 0], leftArm: [-0.1, 0, -0.3], lElbow: [0.9, 0, 0], rightArm: [0.5, 0, 0.3], rElbow: [0.9, 0, 0], leftLeg: [0.5, 0, -0.05], lKnee: [-0.55, 0, 0], rightLeg: [0.55, 0, 0.05], rKnee: [-0.9, 0, 0] })),
      K(1.0, P({ pelvisY: 0.8, spine: [-0.3, 0, 0], head: [0.05, 0, 0], leftArm: [0.7, 0, -0.1], lElbow: [1.3, 0, 0], rightArm: [-0.4, 0, 0.1], rElbow: [1.2, 0, 0], leftLeg: [-0.45, 0, 0], lKnee: [-0.95, 0, 0], rightLeg: [0.9, 0, 0], rKnee: [-1.1, 0, 0] })),
    ],
  };

  // one hand (right) on top, chest turned to it, both legs swing past on the other side, outer leg lands first
  const svKeys = [
    K(0.0, P({ pelvisY: 0.8, spine: [-0.28, 0.1, 0], head: [0.1, 0, 0], leftArm: [0.8, 0, -0.15], lElbow: [1.2, 0, 0], rightArm: [0.7, 0, 0.15], rElbow: [1.0, 0, 0], leftLeg: [1.05, 0, 0], lKnee: [-1.2, 0, 0], rightLeg: [-0.55, 0, 0], rKnee: [-0.5, 0, 0] }), FO),
    K(0.22, P({ pelvisY: 0.9, pelvis: [0.05, -0.15, 0.1], spine: [-0.42, -0.1, -0.1], head: [0.22, 0.05, 0], leftArm: [0.9, 0, -0.7], lElbow: [0.9, 0, 0], rightArm: [1.4, 0, 0.25], rElbow: [0.2, 0, 0], leftLeg: [1.35, 0, -0.35], lKnee: [-0.9, 0, 0], rightLeg: [0.2, 0, -0.1], rKnee: [-1.5, 0, 0] })),
    K(0.48, P({ pelvisY: 0.94, pelvis: [0.12, -0.3, 0.16], spine: [-0.38, -0.1, -0.12], head: [0.18, 0.2, 0], leftArm: [0.6, 0, -1.15], lElbow: [0.6, 0, 0], rightArm: [0.9, 0, 0.35], rElbow: [0.15, 0, 0], leftLeg: [1.4, 0, -0.4], lKnee: [-0.35, 0, 0], rightLeg: [1.45, 0, -0.3], rKnee: [-1.0, 0, 0] })),
    K(0.72, P({ pelvisY: 0.88, pelvis: [0.02, -0.15, 0.05], spine: [-0.3, 0, 0], head: [0.1, 0.05, 0], leftArm: [0.1, 0, -0.7], lElbow: [0.8, 0, 0], rightArm: [-0.2, 0, 0.35], rElbow: [0.5, 0, 0], leftLeg: [0.6, 0, -0.1], lKnee: [-0.25, 0, 0], rightLeg: [1.2, 0, -0.05], rKnee: [-1.3, 0, 0] })),
    K(1.0, P({ pelvisY: 0.79, spine: [-0.26, 0, 0], head: [0.05, 0, 0], leftArm: [0.7, 0, -0.12], lElbow: [1.3, 0, 0], rightArm: [-0.5, 0, 0.12], rElbow: [1.1, 0, 0], leftLeg: [-0.4, 0, 0], lKnee: [-0.45, 0, 0], rightLeg: [0.95, 0, 0], rKnee: [-1.15, 0, 0] })),
  ];
  clips.pk_svault_r = { id: "pk_svault_r", name: "Parkour One-hand Vault (R)", category: "parkour", mask: "full", duration: 0.56, loop: false, keys: svKeys };
  clips.pk_svault_l = { id: "pk_svault_l", name: "Parkour One-hand Vault (L)", category: "parkour", mask: "full", duration: 0.56, loop: false, keys: svKeys.map((k) => ({ ...k, pose: mirror(k.pose) })) };

  // ---------------------------------------------------------------- WALL RUN (loop) ----
  // wall on the RIGHT: torso leans into the wall, inner arm reaches it, strides are long and light
  const wr = (t, s) => {
    const k = Math.sin(t * Math.PI * 2), c = Math.cos(t * Math.PI * 2);
    return P({
      pelvisY: 0.8 + 0.03 * Math.abs(c), pelvis: [0.02, -0.12 * k, -0.18], spine: [-0.34, 0.14 * k, -0.12], head: [-0.05, 0.05, 0.1],
      leftArm: [0.9 * k + 0.5, 0, -0.35], lElbow: [1.1 + 0.4 * Math.max(0, -k), 0, 0],
      rightArm: [0.5 - 0.5 * k, 0, 1.15], rElbow: [0.35, 0, 0],
      leftLeg: [-1.05 * k + 0.2, 0, -0.05], lKnee: [-0.45 - 1.15 * Math.max(0, k), 0, 0],
      rightLeg: [1.05 * k + 0.2, 0, 0.1], rKnee: [-0.45 - 1.15 * Math.max(0, -k), 0, 0],
      ...s,
    });
  };
  const wrKeys = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1].map((t) => K(t, wr(t), LIN));
  clips.pk_wallrun_r = { id: "pk_wallrun_r", name: "Parkour Wall Run (R)", category: "parkour", mask: "full", duration: 0.52, loop: true, keys: wrKeys };
  clips.pk_wallrun_l = {
    id: "pk_wallrun_l", name: "Parkour Wall Run (L)", category: "parkour", mask: "full", duration: 0.52, loop: true,
    keys: wrKeys.map((k) => ({ ...k, pose: mirror(k.pose) })),
  };

  // ---------------------------------------------------------------- SLIDE (loop-held) ----
  const slideP = P({
    pelvisY: 0.34, pelvisZ: 0.1, pelvis: [0.95, 0, 0.0], spine: [-0.15, 0, 0], head: [-0.35, 0, 0],
    leftArm: [-0.7, 0, -0.5], lElbow: [0.5, 0, 0], rightArm: [-0.2, 0, 0.9], rElbow: [0.4, 0, 0],
    leftLeg: [0.55, 0, -0.05], lKnee: [-0.1, 0, 0], rightLeg: [0.95, 0, 0.1], rKnee: [-2.0, 0, 0],
  });
  clips.pk_slide = {
    id: "pk_slide", name: "Parkour Slide", category: "parkour", mask: "full", duration: 0.85, loop: false,
    keys: [
      K(0, P({ pelvisY: 0.62, pelvis: [0.4, 0, 0], spine: [-0.3, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.4, 0, 0], rKnee: [-0.9, 0, 0] }), FO),
      K(0.2, slideP),
      K(0.78, slideP),
      K(1, P({ pelvisY: 0.7, pelvis: [0.3, 0, 0], spine: [-0.25, 0, 0], leftLeg: [0.8, 0, 0], lKnee: [-1.2, 0, 0], rightLeg: [0.3, 0, 0], rKnee: [-1.4, 0, 0] })),
    ],
  };

  // ---------------------------------------------------------------- FLIP (non-loop) ----
  // the whole-body rotation is applied by the controller about the centre of mass; this is the tuck
  clips.pk_flip = {
    id: "pk_flip", name: "Parkour Tuck Flip", category: "parkour", mask: "full", duration: 0.72, loop: false,
    keys: [
      K(0.0, P({ pelvisY: 0.84, spine: [-0.05, 0, 0], head: [-0.1, 0, 0], leftArm: [2.7, 0, -0.2], lElbow: [0.2, 0, 0], rightArm: [2.7, 0, 0.2], rElbow: [0.2, 0, 0], leftLeg: [0.1, 0, 0], lKnee: [-0.2, 0, 0], rightLeg: [0.0, 0, 0], rKnee: [-0.2, 0, 0] })),
      K(0.25, P({ pelvisY: 0.88, spine: [-0.5, 0, 0], head: [0.15, 0, 0], leftArm: [1.15, 0, -0.1], lElbow: [1.7, 0, 0], rightArm: [1.15, 0, 0.1], rElbow: [1.7, 0, 0], leftLeg: [1.85, 0, -0.06], lKnee: [-2.2, 0, 0], rightLeg: [1.85, 0, 0.06], rKnee: [-2.2, 0, 0] })),
      K(0.6, P({ pelvisY: 0.88, spine: [-0.5, 0, 0], head: [0.15, 0, 0], leftArm: [1.2, 0, -0.1], lElbow: [1.7, 0, 0], rightArm: [1.2, 0, 0.1], rElbow: [1.7, 0, 0], leftLeg: [1.8, 0, -0.06], lKnee: [-2.15, 0, 0], rightLeg: [1.8, 0, 0.06], rKnee: [-2.15, 0, 0] })),
      K(0.85, P({ pelvisY: 0.84, spine: [-0.12, 0, 0], head: [-0.05, 0, 0], leftArm: [0.9, 0, -1.0], lElbow: [0.35, 0, 0], rightArm: [0.9, 0, 1.0], rElbow: [0.35, 0, 0], leftLeg: [0.65, 0, -0.1], lKnee: [-0.7, 0, 0], rightLeg: [0.2, 0, 0.1], rKnee: [-0.45, 0, 0] })),
      K(1.0, P({ pelvisY: 0.8, spine: [-0.18, 0, 0], head: [0, 0, 0], leftArm: [0.6, 0, -0.7], lElbow: [0.4, 0, 0], rightArm: [0.6, 0, 0.7], rElbow: [0.4, 0, 0], leftLeg: [0.55, 0, -0.1], lKnee: [-0.8, 0, 0], rightLeg: [0.25, 0, 0.1], rKnee: [-0.6, 0, 0] })),
    ],
  };

  return clips;
}
