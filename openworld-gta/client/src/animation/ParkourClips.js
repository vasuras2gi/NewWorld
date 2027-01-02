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
    pelvisY: 0.83, pelvisZ: 0.05, pelvisX: 0.025, pelvis: [0.05, 0.16, 0.09], spine: [0.02, -0.2, -0.1], head: [-0.42, 0.3, 0.05],
    leftArm: [2.95, 0, -0.22], lElbow: [0.2, 0, 0], rightArm: [2.0, 0, 0.3], rElbow: [1.5, 0, 0],
    leftLeg: [0.25, 0, -0.04], lKnee: [-0.3, 0, 0], rightLeg: [1.25, 0, 0.1], rKnee: [-1.5, 0, 0],
  });
  const climbM = P({
    pelvisY: 0.8, pelvisZ: 0.09, pelvis: [0.1, 0, 0], spine: [-0.08, 0, 0], head: [-0.24, 0, 0],
    leftArm: [2.6, 0, -0.26], lElbow: [0.55, 0, 0], rightArm: [2.6, 0, 0.26], rElbow: [0.55, 0, 0],
    leftLeg: [0.8, 0, -0.06], lKnee: [-0.9, 0, 0], rightLeg: [0.8, 0, 0.06], rKnee: [-0.9, 0, 0],
  });
  const climbB = P({
    pelvisY: 0.83, pelvisZ: 0.05, pelvisX: -0.025, pelvis: [0.05, -0.16, -0.09], spine: [0.02, 0.2, 0.1], head: [-0.42, -0.3, -0.05],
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

  const PK = (id, name, duration, keys, loop = false) => { clips[id] = { id, name: "Parkour " + name, category: "parkour", mask: "full", duration, loop, keys }; };
  const RUN0 = { pelvisY: 0.8, spine: [-0.28, 0, 0], head: [0.08, 0, 0], leftArm: [-0.5, 0, -0.1], lElbow: [1.2, 0, 0], rightArm: [0.9, 0, 0.1], rElbow: [1.3, 0, 0], leftLeg: [0.95, 0, 0], lKnee: [-1.15, 0, 0], rightLeg: [-0.45, 0, 0], rKnee: [-0.8, 0, 0] };
  const RUN1 = { pelvisY: 0.8, spine: [-0.28, 0, 0], head: [0.05, 0, 0], leftArm: [0.7, 0, -0.1], lElbow: [1.3, 0, 0], rightArm: [-0.45, 0, 0.1], rElbow: [1.2, 0, 0], leftLeg: [-0.42, 0, 0], lKnee: [-0.7, 0, 0], rightLeg: [0.92, 0, 0], rKnee: [-1.1, 0, 0] };

  // ---------------------------------------------------------------- KONG ----
  // a dive at the obstacle, both palms on it, the knees shoot through between the arms
  PK("pk_kong", "Kong Vault", 0.56, [
    K(0.0, P(RUN0), FO),
    K(0.2, P({ pelvisY: 0.86, spine: [-0.3, 0, 0], head: [0.5, 0, 0], leftArm: [2.3, 0, -0.16], lElbow: [0.25, 0, 0], rightArm: [2.3, 0, 0.16], rElbow: [0.25, 0, 0], leftLeg: [-0.5, 0, -0.08], lKnee: [-0.55, 0, 0], rightLeg: [-0.3, 0, 0.08], rKnee: [-0.75, 0, 0] })),
    K(0.42, P({ pelvisY: 0.9, spine: [-0.62, 0, 0], head: [0.45, 0, 0], leftArm: [1.3, 0, -0.24], lElbow: [0.2, 0, 0], rightArm: [1.3, 0, 0.24], rElbow: [0.2, 0, 0], leftLeg: [1.85, 0, -0.06], lKnee: [-2.25, 0, 0], rightLeg: [1.75, 0, 0.06], rKnee: [-2.3, 0, 0] })),
    K(0.62, P({ pelvisY: 0.88, spine: [-0.35, 0, 0], head: [0.2, 0, 0], leftArm: [-0.3, 0, -0.5], lElbow: [0.35, 0, 0], rightArm: [-0.3, 0, 0.5], rElbow: [0.35, 0, 0], leftLeg: [1.65, 0, -0.05], lKnee: [-1.35, 0, 0], rightLeg: [1.45, 0, 0.05], rKnee: [-1.75, 0, 0] })),
    K(0.82, P({ pelvisY: 0.84, spine: [-0.2, 0, 0], head: [0.1, 0, 0], leftArm: [0.1, 0, -0.55], lElbow: [0.7, 0, 0], rightArm: [-0.2, 0, 0.45], rElbow: [0.8, 0, 0], leftLeg: [0.55, 0, 0], lKnee: [-0.35, 0, 0], rightLeg: [1.1, 0, 0], rKnee: [-1.4, 0, 0] })),
    K(1.0, P(RUN1)),
  ]);

  // ---------------------------------------------------------------- DASH ----
  // feet first: he jumps into a seat in the air, the hands come down behind the hips and throw him on
  PK("pk_dash", "Dash Vault", 0.56, [
    K(0.0, P(RUN0), FO),
    K(0.24, P({ pelvisY: 0.9, spine: [0.06, 0, 0], head: [-0.25, 0, 0], leftArm: [0.7, 0, -0.6], lElbow: [0.7, 0, 0], rightArm: [0.7, 0, 0.6], rElbow: [0.7, 0, 0], leftLeg: [1.45, 0, -0.05], lKnee: [-0.55, 0, 0], rightLeg: [1.2, 0, 0.05], rKnee: [-1.25, 0, 0] })),
    K(0.46, P({ pelvisY: 0.92, spine: [-0.22, 0, 0], head: [-0.15, 0, 0], leftArm: [-0.75, 0, -0.22], lElbow: [0.12, 0, 0], rightArm: [-0.75, 0, 0.22], rElbow: [0.12, 0, 0], leftLeg: [1.6, 0, -0.06], lKnee: [-0.2, 0, 0], rightLeg: [1.55, 0, 0.06], rKnee: [-0.3, 0, 0] })),
    K(0.68, P({ pelvisY: 0.9, spine: [-0.3, 0, 0], head: [0.05, 0, 0], leftArm: [-1.0, 0, -0.35], lElbow: [0.2, 0, 0], rightArm: [-1.0, 0, 0.35], rElbow: [0.2, 0, 0], leftLeg: [1.05, 0, -0.04], lKnee: [-0.3, 0, 0], rightLeg: [1.35, 0, 0.04], rKnee: [-0.9, 0, 0] })),
    K(1.0, P(RUN1)),
  ]);

  // ---------------------------------------------------------------- REVERSE ----
  // back to the obstacle, a full turn over it (the controller turns the body)
  PK("pk_reverse", "Reverse Vault", 0.62, [
    K(0.0, P(RUN0), FO),
    K(0.25, P({ pelvisY: 0.9, pelvis: [0, 0, 0.18], spine: [-0.3, 0.25, 0.1], head: [0.1, 0.4, 0], leftArm: [1.0, 0, -0.6], lElbow: [0.5, 0, 0], rightArm: [0.5, 0, 0.7], rElbow: [0.3, 0, 0], leftLeg: [0.9, 0, -0.15], lKnee: [-1.3, 0, 0], rightLeg: [0.6, 0, 0.2], rKnee: [-1.5, 0, 0] })),
    K(0.5, P({ pelvisY: 0.93, pelvis: [0.05, 0, 0.3], spine: [-0.35, 0.2, 0.12], head: [0.1, 0.45, 0], leftArm: [-0.5, 0, -0.5], lElbow: [0.2, 0, 0], rightArm: [-0.55, 0, 0.5], rElbow: [0.2, 0, 0], leftLeg: [1.35, 0, -0.1], lKnee: [-0.95, 0, 0], rightLeg: [1.3, 0, 0.1], rKnee: [-1.05, 0, 0] })),
    K(0.75, P({ pelvisY: 0.87, spine: [-0.2, 0.1, 0], head: [0, 0.2, 0], leftArm: [0.5, 0, -0.8], lElbow: [0.6, 0, 0], rightArm: [0.2, 0, 0.7], rElbow: [0.6, 0, 0], leftLeg: [0.35, 0, -0.05], lKnee: [-0.4, 0, 0], rightLeg: [0.8, 0, 0.05], rKnee: [-1.2, 0, 0] })),
    K(1.0, P(RUN1)),
  ]);

  // ---------------------------------------------------------------- STEP ----
  // unhurried: a hand and the opposite foot on top, the other leg goes through behind it
  const stKeys = [
    K(0.0, P({ pelvisY: 0.82, spine: [-0.2, 0, 0], leftArm: [0.6, 0, -0.1], lElbow: [0.7, 0, 0], rightArm: [0.9, 0, 0.1], rElbow: [0.6, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-1.2, 0, 0], rightLeg: [-0.3, 0, 0], rKnee: [-0.3, 0, 0] })),
    K(0.28, P({ pelvisY: 0.86, pelvis: [0, -0.1, -0.08], spine: [-0.5, 0.1, 0], head: [0.25, 0, 0], leftArm: [0.5, 0, -0.5], lElbow: [0.7, 0, 0], rightArm: [1.4, 0, 0.2], rElbow: [0.2, 0, 0], leftLeg: [1.7, 0, -0.1], lKnee: [-1.8, 0, 0], rightLeg: [-0.2, 0, 0.05], rKnee: [-0.6, 0, 0] })),
    K(0.52, P({ pelvisY: 0.88, pelvis: [0, -0.15, -0.1], spine: [-0.45, 0.1, 0], head: [0.2, 0, 0], leftArm: [0.2, 0, -0.75], lElbow: [0.6, 0, 0], rightArm: [0.9, 0, 0.25], rElbow: [0.15, 0, 0], leftLeg: [1.0, 0, -0.12], lKnee: [-1.5, 0, 0], rightLeg: [1.35, 0, 0.02], rKnee: [-1.7, 0, 0] })),
    K(0.76, P({ pelvisY: 0.86, spine: [-0.2, 0, 0], head: [0.1, 0, 0], leftArm: [0.5, 0, -0.4], lElbow: [0.6, 0, 0], rightArm: [-0.1, 0, 0.4], rElbow: [0.5, 0, 0], leftLeg: [-0.15, 0, -0.05], lKnee: [-0.8, 0, 0], rightLeg: [0.75, 0, 0], rKnee: [-0.45, 0, 0] })),
    K(1.0, P({ pelvisY: 0.82, spine: [-0.12, 0, 0], leftArm: [0.4, 0, -0.08], lElbow: [0.6, 0, 0], rightArm: [-0.3, 0, 0.08], rElbow: [0.5, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.9, 0, 0], rightLeg: [-0.05, 0, 0], rKnee: [-0.2, 0, 0] })),
  ];
  PK("pk_step_r", "Step Vault (R)", 0.7, stKeys);
  PK("pk_step_l", "Step Vault (L)", 0.7, stKeys.map((k) => ({ ...k, pose: mirror(k.pose) })));

  // ---------------------------------------------------------------- PRECISION ----
  // both feet onto the edge, arms thrown forward, sinks into a squat and rises
  PK("pk_precision", "Precision Jump", 0.8, [
    K(0.0, P(RUN0), FO),
    K(0.2, P({ pelvisY: 0.86, spine: [-0.15, 0, 0], leftArm: [2.2, 0, -0.35], lElbow: [0.4, 0, 0], rightArm: [2.2, 0, 0.35], rElbow: [0.4, 0, 0], leftLeg: [0.5, 0, -0.05], lKnee: [-0.9, 0, 0], rightLeg: [-0.1, 0, 0.05], rKnee: [-0.7, 0, 0] })),
    K(0.45, P({ pelvisY: 0.9, spine: [-0.4, 0, 0], head: [0.25, 0, 0], leftArm: [1.6, 0, -0.45], lElbow: [0.4, 0, 0], rightArm: [1.6, 0, 0.45], rElbow: [0.4, 0, 0], leftLeg: [1.75, 0, -0.08], lKnee: [-1.8, 0, 0], rightLeg: [1.75, 0, 0.08], rKnee: [-1.8, 0, 0] })),
    K(0.68, P({ pelvisY: 0.52, pelvisZ: 0.12, spine: [-0.65, 0, 0], head: [0.4, 0, 0], leftArm: [1.35, 0, -0.5], lElbow: [0.35, 0, 0], rightArm: [1.35, 0, 0.5], rElbow: [0.35, 0, 0], leftLeg: [1.5, 0, -0.12], lKnee: [-1.95, 0, 0], rightLeg: [1.5, 0, 0.12], rKnee: [-1.95, 0, 0] })),
    K(1.0, P({ pelvisY: 0.82, spine: [-0.2, 0, 0], leftArm: [0.4, 0, -0.15], lElbow: [0.6, 0, 0], rightArm: [0.2, 0, 0.15], rElbow: [0.6, 0, 0], leftLeg: [0.4, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [-0.05, 0, 0], rKnee: [-0.25, 0, 0] })),
  ]);

  // ---------------------------------------------------------------- MANTLE, second way ----
  // a muscle-up: straight arms on top, both knees come up together, squat, stand
  PK("pk_mantle2", "Muscle-up", 1.0, [
    K(0.0, P({ pelvisY: 0.82, spine: [0.04, 0, 0], head: [-0.32, 0, 0], leftArm: [3.0, 0, -0.2], lElbow: [0.18, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.18, 0, 0], leftLeg: [-0.25, 0, -0.04], lKnee: [-0.45, 0, 0], rightLeg: [-0.25, 0, 0.04], rKnee: [-0.45, 0, 0] })),
    K(0.22, P({ pelvisY: 0.83, spine: [0.1, 0, 0], head: [-0.3, 0, 0], leftArm: [3.0, 0, -0.2], lElbow: [0.4, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.4, 0, 0], leftLeg: [0.75, 0, -0.05], lKnee: [-0.6, 0, 0], rightLeg: [0.75, 0, 0.05], rKnee: [-0.6, 0, 0] })),
    K(0.42, P({ pelvisY: 0.86, spine: [-0.35, 0, 0], head: [0.05, 0, 0], leftArm: [1.9, 0, -0.3], lElbow: [1.9, 0, 0], rightArm: [1.9, 0, 0.3], rElbow: [1.9, 0, 0], leftLeg: [0.2, 0, -0.05], lKnee: [-0.8, 0, 0], rightLeg: [0.2, 0, 0.05], rKnee: [-0.8, 0, 0] })),
    K(0.62, P({ pelvisY: 0.84, pelvisZ: -0.04, spine: [-0.55, 0, 0], head: [0.3, 0, 0], leftArm: [0.95, 0, -0.2], lElbow: [0.2, 0, 0], rightArm: [0.95, 0, 0.2], rElbow: [0.2, 0, 0], leftLeg: [1.95, 0, -0.14], lKnee: [-2.25, 0, 0], rightLeg: [1.95, 0, 0.14], rKnee: [-2.25, 0, 0] })),
    K(0.82, P({ pelvisY: 0.52, pelvisZ: 0.06, spine: [-0.55, 0, 0], head: [0.25, 0, 0], leftArm: [0.9, 0, -0.3], lElbow: [0.4, 0, 0], rightArm: [0.9, 0, 0.3], rElbow: [0.4, 0, 0], leftLeg: [1.5, 0, -0.14], lKnee: [-1.95, 0, 0], rightLeg: [1.5, 0, 0.14], rKnee: [-1.95, 0, 0] })),
    K(1.0, P({ pelvisY: 0.82, spine: [-0.12, 0, 0], leftArm: [0.1, 0, -0.08], lElbow: [0.35, 0, 0], rightArm: [0.1, 0, 0.08], rElbow: [0.35, 0, 0], leftLeg: [0.3, 0, 0], lKnee: [-0.4, 0, 0], rightLeg: [-0.05, 0, 0], rKnee: [-0.25, 0, 0] })),
  ]);

  // ---------------------------------------------------------------- UP ON A WALL, AND STAYING THERE ----
  // heel hook: pull up, one leg swings over sideways, he sits astride the wall, then gets his feet under him
  const hook = [
    K(0.0, P({ pelvisY: 0.82, spine: [0.04, 0, 0], head: [-0.32, 0, 0], leftArm: [3.0, 0, -0.2], lElbow: [0.18, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.18, 0, 0], leftLeg: [0.1, 0, -0.04], lKnee: [-0.35, 0, 0], rightLeg: [-0.1, 0, 0.04], rKnee: [-0.45, 0, 0] })),
    K(0.16, P({ pelvisY: 0.83, spine: [0.05, 0, -0.06], head: [-0.3, 0, 0], leftArm: [3.0, 0, -0.2], lElbow: [0.35, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.35, 0, 0], leftLeg: [0.35, 0, -0.06], lKnee: [-0.6, 0, 0], rightLeg: [0.45, 0, 0.35], rKnee: [-0.8, 0, 0] })),
    K(0.36, P({ pelvisY: 0.85, spine: [-0.15, 0, -0.18], head: [-0.05, 0, 0.1], leftArm: [2.3, 0, -0.22], lElbow: [1.7, 0, 0], rightArm: [2.3, 0, 0.22], rElbow: [1.7, 0, 0], leftLeg: [0.05, 0, -0.08], lKnee: [-0.35, 0, 0], rightLeg: [1.35, 0, 1.0], rKnee: [-0.8, 0, 0] })),
    K(0.52, P({ pelvisY: 0.84, spine: [-0.6, 0, -0.1], head: [0.2, 0, 0], leftArm: [1.3, 0, -0.2], lElbow: [0.9, 0, 0], rightArm: [1.3, 0, 0.2], rElbow: [0.9, 0, 0], leftLeg: [-0.1, 0, -0.25], lKnee: [-0.4, 0, 0], rightLeg: [0.9, 0, 0.85], rKnee: [-0.9, 0, 0] })),
    K(0.66, P({ pelvisY: 0.84, spine: [-0.3, 0, 0], head: [0.1, 0, 0], leftArm: [0.85, 0, 0.08], lElbow: [0.35, 0, 0], rightArm: [0.85, 0, -0.08], rElbow: [0.35, 0, 0], leftLeg: [0.35, 0, -0.42], lKnee: [-0.75, 0, 0], rightLeg: [0.35, 0, 0.42], rKnee: [-0.75, 0, 0] })),
    K(0.8, P({ pelvisY: 0.5, spine: [-0.6, 0, 0], head: [0.3, 0, 0], leftArm: [1.05, 0, 0.05], lElbow: [0.2, 0, 0], rightArm: [1.05, 0, -0.05], rElbow: [0.2, 0, 0], leftLeg: [1.75, 0, -0.2], lKnee: [-2.1, 0, 0], rightLeg: [1.35, 0, 0.2], rKnee: [-2.1, 0, 0] })),
    K(0.9, P({ pelvisY: 0.66, spine: [-0.4, 0, 0], head: [0.2, 0, 0], leftArm: [0.7, 0, -0.7], lElbow: [0.4, 0, 0], rightArm: [0.7, 0, 0.7], rElbow: [0.4, 0, 0], leftLeg: [1.05, 0, -0.03], lKnee: [-1.35, 0, 0], rightLeg: [0.5, 0, 0.03], rKnee: [-1.3, 0, 0] })),
    K(1.0, P({ pelvisY: 0.8, spine: [-0.08, 0, 0], leftArm: [0.25, 0, -1.15], lElbow: [0.35, 0, 0], rightArm: [0.25, 0, 1.15], rElbow: [0.35, 0, 0], leftLeg: [0.3, 0, 0.02], lKnee: [-0.3, 0, 0], rightLeg: [-0.2, 0, -0.02], rKnee: [-0.3, 0, 0] })),
  ];
  PK("pk_hook_r", "Heel Hook onto a Wall (R)", 1, hook);
  PK("pk_hook_l", "Heel Hook onto a Wall (L)", 1, hook.map((k) => ({ ...k, pose: mirror(k.pose) })));
  const SQUAT = { pelvisY: 0.5, spine: [-0.5, 0, 0], head: [0.25, 0, 0], leftArm: [1.0, 0, -0.6], lElbow: [0.3, 0, 0], rightArm: [1.0, 0, 0.6], rElbow: [0.3, 0, 0], leftLeg: [1.55, 0, -0.08], lKnee: [-2.0, 0, 0], rightLeg: [1.55, 0, 0.08], rKnee: [-2.0, 0, 0] };
  const SIDE = { pelvisY: 0.82, spine: [-0.06, 0, 0], leftArm: [0.2, 0, -0.95], lElbow: [0.35, 0, 0], rightArm: [0.2, 0, 0.95], rElbow: [0.35, 0, 0], leftLeg: [0.1, 0, -0.05], lKnee: [-0.2, 0, 0], rightLeg: [0.1, 0, 0.05], rKnee: [-0.2, 0, 0] };
  // cat: over the edge into a squat on the balls of his feet, looks about, stands
  PK("pk_catup", "Cat Up onto a Wall", 1, [...clips.pk_mantle2.keys.slice(0, 4), K(0.74, P(SQUAT)), K(0.86, P({ ...SQUAT, pelvisY: 0.53, head: [0.05, 0.35, 0] })), K(1.0, P(SIDE))]);
  // onto something low: both feet at once, or a hand down and one foot after the other
  PK("pk_hopon", "Hop onto a Wall", 0.6, [
    K(0.0, P({ pelvisY: 0.7, spine: [-0.35, 0, 0], leftArm: [-0.7, 0, -0.2], lElbow: [0.3, 0, 0], rightArm: [-0.7, 0, 0.2], rElbow: [0.3, 0, 0], leftLeg: [0.75, 0, 0], lKnee: [-1.2, 0, 0], rightLeg: [0.6, 0, 0], rKnee: [-1.1, 0, 0] })),
    K(0.38, P({ pelvisY: 0.86, spine: [-0.3, 0, 0], leftArm: [1.9, 0, -0.35], lElbow: [0.4, 0, 0], rightArm: [1.9, 0, 0.35], rElbow: [0.4, 0, 0], leftLeg: [1.75, 0, -0.06], lKnee: [-2.0, 0, 0], rightLeg: [1.7, 0, 0.06], rKnee: [-1.95, 0, 0] })),
    K(0.68, P(SQUAT)), K(1.0, P(SIDE)),
  ]);
  PK("pk_stepon", "Step onto a Wall", 0.62, [
    K(0.0, P(RUN0)),
    K(0.3, P({ pelvisY: 0.8, spine: [-0.55, 0.12, 0], head: [0.25, 0, 0], leftArm: [0.95, 0, -0.2], lElbow: [0.3, 0, 0], rightArm: [-0.4, 0, 0.35], rElbow: [0.7, 0, 0], leftLeg: [-0.35, 0, 0], lKnee: [-0.35, 0, 0], rightLeg: [1.75, 0, 0.08], rKnee: [-1.75, 0, 0] })),
    K(0.62, P({ pelvisY: 0.68, spine: [-0.5, 0, 0], head: [0.2, 0, 0], leftArm: [0.7, 0, -0.5], lElbow: [0.5, 0, 0], rightArm: [0.6, 0, 0.7], rElbow: [0.4, 0, 0], leftLeg: [1.3, 0, -0.06], lKnee: [-2.0, 0, 0], rightLeg: [0.95, 0, 0.05], rKnee: [-1.3, 0, 0] })),
    K(1.0, P(SIDE)),
  ]);
  // standing: across the wall with the toes over the edge, or along it one foot before the other
  PK("pk_balside", "Balance, facing across", 2.6, [K(0, P(SIDE)), K(0.5, P({ ...SIDE, pelvisY: 0.81, spine: [-0.1, 0, 0.03], leftArm: [0.3, 0, -0.75], rightArm: [0.12, 0, 1.1] })), K(1, P(SIDE))], true);
  const TAND = { pelvisY: 0.81, spine: [-0.05, 0, 0], leftArm: [0.15, 0, -1.2], lElbow: [0.3, 0, 0], rightArm: [0.15, 0, 1.2], rElbow: [0.3, 0, 0], leftLeg: [0.28, 0, 0.03], lKnee: [-0.25, 0, 0], rightLeg: [-0.2, 0, -0.03], rKnee: [-0.25, 0, 0] };
  PK("pk_balance", "Balance, facing along", 2.4, [K(0, P(TAND)), K(0.3, P({ ...TAND, spine: [-0.05, 0, 0.05], leftArm: [0.15, 0, -0.95], rightArm: [0.15, 0, 1.4] })), K(0.7, P({ ...TAND, spine: [-0.05, 0, -0.05], leftArm: [0.15, 0, -1.4], rightArm: [0.15, 0, 0.95] })), K(1, P(TAND))], true);
  const tight = (s) => P({ pelvisY: 0.82, pelvis: [0, 0.08 * s, 0], spine: [-0.08, -0.06 * s, 0.05 * s], head: [-0.12, 0, 0], leftArm: [0.1 - 0.15 * s, 0, -1.2 + 0.18 * s], lElbow: [0.35, 0, 0], rightArm: [0.1 + 0.15 * s, 0, 1.2 + 0.18 * s], rElbow: [0.35, 0, 0], leftLeg: [0.38 * s, 0, 0.04], lKnee: [-0.25, 0, 0], rightLeg: [-0.38 * s, 0, -0.04], rKnee: [-0.25, 0, 0] });
  const pass = (s) => P({ pelvisY: 0.84, spine: [-0.07, 0, -0.04 * s], head: [-0.12, 0, 0], leftArm: [0.12, 0, -1.25], lElbow: [0.35, 0, 0], rightArm: [0.12, 0, 1.25], rElbow: [0.35, 0, 0], leftLeg: s > 0 ? [0.02, 0, 0] : [0.45, 0, -0.16], lKnee: [s > 0 ? -0.12 : -0.85, 0, 0], rightLeg: s > 0 ? [0.45, 0, 0.16] : [0.02, 0, 0], rKnee: [s > 0 ? -0.85 : -0.12, 0, 0] });
  PK("pk_balwalk", "Balance Walk", 1, [K(0, tight(1), LIN), K(0.25, pass(1), LIN), K(0.5, tight(-1), LIN), K(0.75, pass(-1), LIN), K(1, tight(1), LIN)], true);
  // nearly over: the arms wheel, one leg comes off
  PK("pk_teeter", "Teeter", 0.8, [0, 0.25, 0.5, 0.75, 1].map((t) => { const a = Math.sin(t * Math.PI * 2), o = Math.cos(t * Math.PI * 2); return K(t, P({ pelvisY: 0.8, spine: [0.1 - 0.22 * o, 0, 0.1 * a], head: [0.05, 0, 0], leftArm: [1.1 + 1.1 * a, 0, -1.1], lElbow: [0.3, 0, 0], rightArm: [1.1 - 1.1 * a, 0, 1.1], rElbow: [0.3, 0, 0], leftLeg: [0.15, 0, -0.03], lKnee: [-0.35, 0, 0], rightLeg: [0.1 + 0.3 * Math.max(0, o), 0, 0.12 + 0.18 * Math.max(0, a)], rKnee: [-0.35 - 0.3 * Math.max(0, o), 0, 0] })); }), true);

  // ---------------------------------------------------------------- MORE WAYS UP AND DOWN A BARE WALL ----
  const both = (id, name, d, keys) => { PK(id + "_r", name + " (R)", d, keys); PK(id + "_l", name + " (L)", d, keys.map((k) => ({ ...k, pose: mirror(k.pose) }))); };
  const loop4 = (a, m) => [K(0, a), K(0.25, m), K(0.5, mirror(a)), K(0.75, m), K(1, a)];
  // Shift: he runs up the wall, hand and opposite foot together
  PK("pk_wallsprint", "Wall Climb, running", 1.1, loop4(
    P({ pelvisY: 0.83, pelvisZ: 0.05, pelvisX: 0.025, pelvis: [0.04, 0.12, 0.05], spine: [0.08, -0.14, -0.04], head: [-0.3, 0.1, 0], leftArm: [2.95, 0, -0.22], lElbow: [0.2, 0, 0], rightArm: [2.0, 0, 0.3], rElbow: [1.5, 0, 0], leftLeg: [0.25, 0, -0.04], lKnee: [-0.3, 0, 0], rightLeg: [1.25, 0, 0.1], rKnee: [-1.5, 0, 0] }),
    P({ pelvisY: 0.8, pelvisZ: 0.07, pelvis: [0.06, 0, 0], spine: [0.1, 0, 0], head: [-0.34, 0, 0], leftArm: [2.6, 0, -0.26], lElbow: [0.55, 0, 0], rightArm: [2.6, 0, 0.26], rElbow: [0.55, 0, 0], leftLeg: [0.8, 0, -0.06], lKnee: [-0.9, 0, 0], rightLeg: [0.8, 0, 0.06], rKnee: [-0.9, 0, 0] })), true);
  // down: he looks past his shoulder for the next foothold
  PK("pk_climbdown", "Wall Climb, down", 1.1, loop4(
    P({ ...climbA, pelvisY: 0.8, pelvisZ: 0.1, pelvis: [0.1, 0.2, 0.06], spine: [-0.04, 0.16, -0.06], head: [0.5, 0.62, 0.1] }),
    P({ ...climbM, pelvisY: 0.77, pelvisZ: 0.12, head: [0.42, 0, 0] })), true);
  // over the edge: a heel first, then he rolls up over that leg
  const EDGE = { spine: [0.04, 0, 0], head: [-0.32, 0, 0], leftArm: [3.0, 0, -0.2], lElbow: [0.25, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.25, 0, 0] };
  both("pk_legup", "Heel over the Edge", 1, [
    K(0.0, P({ ...EDGE, leftLeg: [0.2, 0, -0.05], lKnee: [-0.4, 0, 0], rightLeg: [0.3, 0, 0.1], rKnee: [-0.6, 0, 0] })),
    K(0.22, P({ ...EDGE, spine: [0.05, 0, -0.12], leftLeg: [0.3, 0, -0.08], lKnee: [-0.5, 0, 0], rightLeg: [0.9, 0, 0.55], rKnee: [-1.0, 0, 0] })),
    K(0.42, P({ pelvisY: 0.86, pelvis: [0, -0.15, 0.2], spine: [-0.25, -0.1, -0.2], head: [-0.05, 0, 0.1], leftArm: [2.1, 0, -0.25], lElbow: [1.8, 0, 0], rightArm: [1.9, 0, 0.3], rElbow: [1.6, 0, 0], leftLeg: [0.0, 0, -0.1], lKnee: [-0.35, 0, 0], rightLeg: [1.5, 0, 0.95], rKnee: [-1.1, 0, 0] })),
    K(0.62, P({ pelvisY: 0.74, pelvis: [-0.1, -0.2, 0.12], spine: [-0.6, -0.1, -0.1], head: [0.3, 0, 0], leftArm: [1.1, 0, -0.2], lElbow: [0.5, 0, 0], rightArm: [1.0, 0, 0.3], rElbow: [0.6, 0, 0], leftLeg: [0.15, 0, -0.3], lKnee: [-1.1, 0, 0], rightLeg: [1.7, 0, 0.5], rKnee: [-2.0, 0, 0] })),
    K(0.8, P({ pelvisY: 0.6, spine: [-0.45, 0, 0], head: [0.2, 0, 0], leftArm: [0.6, 0, -0.25], lElbow: [0.6, 0, 0], rightArm: [1.2, 0, 0.1], rElbow: [0.9, 0, 0], leftLeg: [0.35, 0, -0.08], lKnee: [-1.5, 0, 0], rightLeg: [1.35, 0, 0.12], rKnee: [-1.5, 0, 0] })),
    K(1.0, P({ pelvisY: 0.82, spine: [-0.14, 0, 0], leftArm: [0.1, 0, -0.1], lElbow: [0.35, 0, 0], rightArm: [0.2, 0, 0.1], rElbow: [0.4, 0, 0], leftLeg: [-0.1, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [0.25, 0, 0], rKnee: [-0.35, 0, 0] })),
  ]);
  // tired: chest on the edge, a wriggle, one knee, a hand on it to stand up
  PK("pk_bellyup", "Chest over the Edge", 1, [
    K(0.0, P({ ...EDGE, leftLeg: [0.1, 0, -0.05], lKnee: [-0.3, 0, 0], rightLeg: [0.0, 0, 0.05], rKnee: [-0.4, 0, 0] })),
    K(0.24, P({ ...EDGE, head: [-0.45, 0, 0], lElbow: [0.6, 0, 0], rElbow: [0.6, 0, 0], leftLeg: [0.6, 0, -0.1], lKnee: [-0.9, 0, 0], rightLeg: [0.1, 0, 0.08], rKnee: [-0.4, 0, 0] })),
    K(0.48, P({ pelvisY: 0.84, pelvis: [-0.2, 0.1, 0], spine: [-0.75, 0.08, 0], head: [0.55, 0.1, 0], leftArm: [1.9, 0, -0.5], lElbow: [1.9, 0, 0], rightArm: [2.1, 0, 0.5], rElbow: [1.7, 0, 0], leftLeg: [-0.1, 0, -0.1], lKnee: [-0.5, 0, 0], rightLeg: [-0.25, 0, 0.15], rKnee: [-0.9, 0, 0] })),
    K(0.64, P({ pelvisY: 0.66, pelvis: [-0.35, 0, 0.06], spine: [-0.8, 0, 0], head: [0.6, 0, 0], leftArm: [1.5, 0, -0.2], lElbow: [0.35, 0, 0], rightArm: [1.5, 0, 0.2], rElbow: [0.35, 0, 0], leftLeg: [0.1, 0, -0.1], lKnee: [-1.5, 0, 0], rightLeg: [1.8, 0, 0.35], rKnee: [-2.1, 0, 0] })),
    K(0.84, P({ pelvisY: 0.58, spine: [-0.45, 0, 0], head: [0.3, 0, 0], leftArm: [0.1, 0, -0.2], lElbow: [0.5, 0, 0], rightArm: [1.0, 0, -0.05], rElbow: [0.75, 0, 0], leftLeg: [0.2, 0, -0.05], lKnee: [-1.6, 0, 0], rightLeg: [1.45, 0, 0.08], rKnee: [-1.5, 0, 0] })),
    K(1.0, P({ pelvisY: 0.82, spine: [-0.18, 0, 0], head: [0.05, 0, 0], leftArm: [0.05, 0, -0.1], lElbow: [0.35, 0, 0], rightArm: [0.3, 0, 0.05], rElbow: [0.5, 0, 0], leftLeg: [-0.1, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [0.25, 0, 0], rKnee: [-0.35, 0, 0] })),
  ]);

  // ---------------------------------------------------------------- THREE MORE VAULTS ----
  // side on: the near hand down, the near leg over, the other after it
  both("pk_lazy", "Lazy Vault", 0.62, [
    K(0.0, P(RUN0), FO),
    K(0.22, P({ pelvisY: 0.88, spine: [-0.2, -0.1, -0.12], head: [0.1, 0, 0], leftArm: [0.7, 0, -0.6], lElbow: [0.8, 0, 0], rightArm: [0.9, 0, 0.3], rElbow: [0.2, 0, 0], leftLeg: [-0.3, 0, -0.1], lKnee: [-0.5, 0, 0], rightLeg: [1.5, 0, 0.1], rKnee: [-0.5, 0, 0] })),
    K(0.46, P({ pelvisY: 0.92, spine: [-0.1, -0.1, -0.16], head: [0.05, 0, 0], leftArm: [0.9, 0, -0.5], lElbow: [0.6, 0, 0], rightArm: [0.1, 0, 0.35], rElbow: [0.15, 0, 0], leftLeg: [1.45, 0, -0.1], lKnee: [-0.6, 0, 0], rightLeg: [1.25, 0, 0.1], rKnee: [-0.25, 0, 0] })),
    K(0.7, P({ pelvisY: 0.86, spine: [-0.2, 0, 0], leftArm: [0.1, 0, -0.3], lElbow: [0.3, 0, 0], rightArm: [0.5, 0, 0.6], rElbow: [0.8, 0, 0], leftLeg: [1.1, 0, -0.05], lKnee: [-0.9, 0, 0], rightLeg: [0.3, 0, 0], rKnee: [-0.2, 0, 0] })),
    K(1.0, P(RUN1)),
  ]);
  // one leg shoots over, the other follows, both hands throw him off behind
  both("pk_thief", "Thief Vault", 0.6, [
    K(0.0, P(RUN0), FO),
    K(0.24, P({ pelvisY: 0.9, spine: [-0.05, 0, 0], head: [-0.1, 0, 0], leftArm: [0.9, 0, -0.5], lElbow: [0.6, 0, 0], rightArm: [0.8, 0, 0.35], rElbow: [0.25, 0, 0], leftLeg: [1.6, 0, -0.1], lKnee: [-0.15, 0, 0], rightLeg: [0.2, 0, 0.1], rKnee: [-1.5, 0, 0] })),
    K(0.48, P({ pelvisY: 0.92, spine: [-0.15, 0, 0], head: [-0.05, 0, 0], leftArm: [-0.6, 0, -0.25], lElbow: [0.15, 0, 0], rightArm: [-0.6, 0, 0.25], rElbow: [0.15, 0, 0], leftLeg: [1.45, 0, -0.06], lKnee: [-0.15, 0, 0], rightLeg: [1.75, 0, 0.06], rKnee: [-1.9, 0, 0] })),
    K(0.72, P({ pelvisY: 0.88, spine: [-0.28, 0, 0], leftArm: [-0.5, 0, -0.5], lElbow: [0.5, 0, 0], rightArm: [-0.2, 0, 0.5], rElbow: [0.6, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.2, 0, 0], rightLeg: [1.35, 0, 0], rKnee: [-1.5, 0, 0] })),
    K(1.0, P(RUN1)),
  ]);
  // across something wide on one hip, legs out in front
  both("pk_hipslide", "Hip Slide", 0.7, [
    K(0.0, P(RUN0), FO),
    K(0.26, P({ pelvisY: 0.88, pelvis: [0.15, 0, 0], spine: [0.0, 0, -0.1], head: [-0.15, 0, 0], leftArm: [0.9, 0, -0.9], lElbow: [0.5, 0, 0], rightArm: [0.1, 0, 0.4], rElbow: [0.15, 0, 0], leftLeg: [1.4, 0, -0.1], lKnee: [-0.3, 0, 0], rightLeg: [1.25, 0, 0.05], rKnee: [-0.9, 0, 0] })),
    K(0.5, P({ pelvisY: 0.86, pelvis: [0.25, 0, 0], spine: [-0.05, 0, -0.14], head: [-0.15, 0, 0], leftArm: [0.7, 0, -1.2], lElbow: [0.4, 0, 0], rightArm: [-0.5, 0, 0.35], rElbow: [0.15, 0, 0], leftLeg: [1.35, 0, -0.1], lKnee: [-0.1, 0, 0], rightLeg: [1.3, 0, 0.05], rKnee: [-0.45, 0, 0] })),
    K(0.76, P({ pelvisY: 0.82, spine: [-0.35, 0, 0], leftArm: [0.3, 0, -0.7], lElbow: [0.7, 0, 0], rightArm: [-0.4, 0, 0.5], rElbow: [0.6, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.4, 0, 0], rightLeg: [1.0, 0, 0], rKnee: [-1.0, 0, 0] })),
    K(1.0, P(RUN1)),
  ]);

  // ---------------------------------------------------------------- TWO MORE SHAPES FOR A FLIP ----
  const FL0 = { pelvisY: 0.84, spine: [-0.1, 0, 0], leftArm: [2.6, 0, -0.3], lElbow: [0.3, 0, 0], rightArm: [2.6, 0, 0.3], rElbow: [0.3, 0, 0], leftLeg: [0.1, 0, 0], lKnee: [-0.3, 0, 0], rightLeg: [0.0, 0, 0], rKnee: [-0.3, 0, 0] };
  const FL1 = { pelvisY: 0.82, spine: [-0.15, 0, 0], leftArm: [0.7, 0, -0.8], lElbow: [0.4, 0, 0], rightArm: [0.7, 0, 0.8], rElbow: [0.4, 0, 0], leftLeg: [0.45, 0, -0.06], lKnee: [-0.6, 0, 0], rightLeg: [0.35, 0, 0.06], rKnee: [-0.6, 0, 0] };
  // straight as a plank, arms wrapped across the chest, a full turn round his own length
  const WRAP = { pelvisY: 0.84, spine: [0.05, 0, 0], head: [-0.05, 0.3, 0], leftArm: [0.95, 0, 0.45], lElbow: [1.9, 0, 0], rightArm: [0.85, 0, -0.45], rElbow: [2.0, 0, 0], leftLeg: [0.02, 0, 0.03], lKnee: [-0.08, 0, 0], rightLeg: [0.02, 0, -0.03], rKnee: [-0.08, 0, 0] };
  PK("pk_twist", "Full Twist", 0.72, [K(0, P(FL0)), K(0.24, P(WRAP)), K(0.72, P(WRAP)), K(1, P(FL1))]);
  // folded at the hips, legs straight, hands behind the knees
  const PIKE = { pelvisY: 0.86, spine: [-0.75, 0, 0], head: [0.1, 0, 0], leftArm: [1.75, 0, -0.1], lElbow: [0.35, 0, 0], rightArm: [1.75, 0, 0.1], rElbow: [0.35, 0, 0], leftLeg: [1.95, 0, -0.03], lKnee: [-0.1, 0, 0], rightLeg: [1.95, 0, 0.03], rKnee: [-0.1, 0, 0] };
  PK("pk_pike", "Pike Flip", 0.72, [K(0, P(FL0)), K(0.3, P(PIKE)), K(0.66, P(PIKE)), K(1, P(FL1))]);

  // ---------------------------------------------------------------- RUN UP A WALL ----
  PK("pk_wallup", "Wall Run Up", 0.46, [
    K(0.0, P({ pelvisY: 0.82, spine: [-0.1, 0, 0], head: [-0.3, 0, 0], leftArm: [-0.4, 0, -0.2], lElbow: [1.2, 0, 0], rightArm: [1.2, 0, 0.1], rElbow: [1.1, 0, 0], leftLeg: [1.5, 0, 0], lKnee: [-1.4, 0, 0], rightLeg: [-0.3, 0, 0], rKnee: [-0.4, 0, 0] }), FO),
    K(0.35, P({ pelvisY: 0.86, spine: [-0.05, 0, 0], head: [-0.4, 0, 0], leftArm: [1.5, 0, -0.2], lElbow: [1.0, 0, 0], rightArm: [-0.3, 0, 0.25], rElbow: [1.2, 0, 0], leftLeg: [0.35, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [1.6, 0, 0], rKnee: [-1.6, 0, 0] })),
    K(0.7, P({ pelvisY: 0.86, spine: [0.05, 0, 0], head: [-0.4, 0, 0], leftArm: [2.8, 0, -0.18], lElbow: [0.35, 0, 0], rightArm: [2.2, 0, 0.2], rElbow: [0.7, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-1.3, 0, 0], rightLeg: [0.55, 0, 0], rKnee: [-0.6, 0, 0] })),
    K(1.0, P({ pelvisY: 0.84, spine: [0.06, 0, 0], head: [-0.34, 0, 0], leftArm: [3.0, 0, -0.2], lElbow: [0.2, 0, 0], rightArm: [3.0, 0, 0.2], rElbow: [0.2, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [0.15, 0, 0], rKnee: [-0.35, 0, 0] })),
  ]);

  // ---------------------------------------------------------------- ON LEDGES AND PIPES ----
  // hands are planted by the controller; these give the trunk, the head and the legs their life
  const UP = { leftArm: [2.9, 0, -0.2], lElbow: [0.35, 0, 0], rightArm: [2.9, 0, 0.2], rElbow: [0.35, 0, 0] };
  const brace = (s) => P({ ...UP, pelvisY: 0.82, pelvisZ: 0.05, pelvis: [0.06, 0.03 * s, 0.02 * s], spine: [0.02, -0.03 * s, 0], head: [-0.3, 0.12 * s, 0], leftLeg: [1.15 + 0.03 * s, 0, -0.14], lKnee: [-1.15, 0, 0], rightLeg: [0.8 - 0.03 * s, 0, 0.14], rKnee: [-0.95, 0, 0] });
  PK("pk_brace", "Ledge Hang, feet on the wall", 2.6, [K(0, brace(1)), K(0.5, brace(-1)), K(1, brace(1))], true);
  const dangle = (s) => P({ ...UP, pelvisY: 0.84, pelvis: [0.03 * s, 0.05 * s, 0.02 * s], spine: [0.08, 0, 0], head: [-0.32, 0.06 * s, 0], leftLeg: [0.1 + 0.16 * s, 0, -0.06], lKnee: [-0.3 - 0.12 * s, 0, 0], rightLeg: [0.08 - 0.18 * s, 0, 0.06], rKnee: [-0.34 + 0.14 * s, 0, 0] });
  PK("pk_dangle", "Ledge Hang, legs free", 1.9, [K(0, dangle(1)), K(0.5, dangle(-1)), K(1, dangle(1))], true);
  // waiting: one hand lets go and is shaken out, he opens up and looks over the street
  const restKeys = [0, 0.2, 0.35, 0.5, 0.65, 0.8, 1].map((t, i) => K(t, P({
    ...UP, pelvisY: 0.82, pelvis: [0.05, -0.55, 0.06], spine: [0.02, -0.4, 0.05], head: [0.08 - 0.05 * (i % 2), -0.75 + 0.35 * Math.sin(t * Math.PI * 2), 0],
    rightArm: [-0.15 + (i % 2) * 0.16, 0, 0.35 + (i % 2) * 0.12], rElbow: [0.35 + (i % 2) * 0.35, 0, 0], leftLeg: [1.05, 0, -0.1], lKnee: [-1.1, 0, 0], rightLeg: [0.35, 0, 0.3], rKnee: [-0.6, 0, 0],
  })));
  PK("pk_rest_r", "Ledge Rest (R hand free)", 2.4, restKeys, true);
  PK("pk_rest_l", "Ledge Rest (L hand free)", 2.4, restKeys.map((k) => ({ ...k, pose: mirror(k.pose) })), true);
  // one hand up to the next edge: the hip opens, a knee drives, then he pulls himself after it
  const reachKeys = [
    K(0.0, brace(1)),
    K(0.3, P({ ...UP, pelvisY: 0.84, pelvis: [0.05, 0.28, 0.12], spine: [0.1, 0.22, 0.14], head: [-0.5, 0.1, 0], leftLeg: [0.55, 0, -0.1], lKnee: [-0.55, 0, 0], rightLeg: [1.55, 0, 0.18], rKnee: [-1.75, 0, 0] })),
    K(0.62, P({ ...UP, pelvisY: 0.86, pelvis: [0.02, 0.1, 0.04], spine: [-0.08, 0.1, 0.05], head: [-0.4, 0, 0], leftLeg: [1.5, 0, -0.16], lKnee: [-1.7, 0, 0], rightLeg: [0.45, 0, 0.1], rKnee: [-0.5, 0, 0] })),
    K(1.0, brace(-1)),
  ];
  PK("pk_reach_r", "Ledge Reach (R)", 0.55, reachKeys);
  PK("pk_reach_l", "Ledge Reach (L)", 0.55, reachKeys.map((k) => ({ ...k, pose: mirror(k.pose) })));
  // a jump from edge to edge: sink, spring with the legs stretched, catch, the legs swing in under him
  PK("pk_leapup", "Ledge Leap Up", 0.62, [
    K(0.0, brace(1)),
    K(0.2, P({ ...UP, pelvisY: 0.74, pelvisZ: 0.12, pelvis: [0.12, 0, 0], spine: [-0.18, 0, 0], head: [-0.55, 0, 0], leftLeg: [1.75, 0, -0.18], lKnee: [-2.05, 0, 0], rightLeg: [1.6, 0, 0.18], rKnee: [-1.95, 0, 0] })),
    K(0.48, P({ ...UP, pelvisY: 0.88, spine: [0.16, 0, 0], head: [-0.45, 0, 0], leftArm: [3.05, 0, -0.12], rightArm: [2.9, 0, 0.16], lElbow: [0.08, 0, 0], rElbow: [0.15, 0, 0], leftLeg: [-0.15, 0, -0.06], lKnee: [-0.15, 0, 0], rightLeg: [0.55, 0, 0.06], rKnee: [-1.1, 0, 0] })),
    K(0.78, P({ ...UP, pelvisY: 0.86, pelvis: [-0.14, 0, 0], spine: [0.12, 0, 0], head: [-0.35, 0, 0], leftLeg: [0.55, 0, -0.08], lKnee: [-0.3, 0, 0], rightLeg: [0.75, 0, 0.08], rKnee: [-0.45, 0, 0] })),
    K(1.0, brace(1)),
  ]);
  const sideKeys = [
    K(0.0, brace(1)),
    K(0.2, P({ ...UP, pelvisY: 0.76, pelvisX: -0.06, pelvis: [0.08, -0.15, -0.12], spine: [-0.06, -0.1, 0.1], head: [-0.2, -0.65, 0], leftLeg: [1.35, 0, -0.25], lKnee: [-1.75, 0, 0], rightLeg: [1.2, 0, 0.1], rKnee: [-1.7, 0, 0] })),
    K(0.48, P({ ...UP, pelvisY: 0.86, pelvis: [0, -0.2, -0.3], spine: [0.1, -0.2, -0.1], head: [-0.15, -0.6, 0], leftArm: [2.2, 0, -0.5], rightArm: [2.7, 0, 0.75], lElbow: [0.4, 0, 0], rElbow: [0.1, 0, 0], leftLeg: [-0.1, 0, -0.5], lKnee: [-0.25, 0, 0], rightLeg: [0.75, 0, 0.25], rKnee: [-1.15, 0, 0] })),
    K(0.78, P({ ...UP, pelvisY: 0.85, pelvis: [0, -0.05, 0.22], spine: [0.08, 0, 0.08], head: [-0.25, -0.1, 0], leftLeg: [0.3, 0, 0.12], lKnee: [-0.4, 0, 0], rightLeg: [0.45, 0, 0.32], rKnee: [-0.6, 0, 0] })),
    K(1.0, brace(1)),
  ];
  PK("pk_leapside_r", "Ledge Leap Across (R)", 0.62, sideKeys);
  PK("pk_leapside_l", "Ledge Leap Across (L)", 0.62, sideKeys.map((k) => ({ ...k, pose: mirror(k.pose) })));
  // let go, drop, catch the edge below
  PK("pk_dropgrab", "Ledge Drop and Catch", 0.55, [
    K(0.0, brace(1)),
    K(0.3, P({ ...UP, pelvisY: 0.84, spine: [-0.2, 0, 0], head: [0.35, 0, 0], leftArm: [2.2, 0, -0.35], rightArm: [2.2, 0, 0.35], lElbow: [0.9, 0, 0], rElbow: [0.9, 0, 0], leftLeg: [0.35, 0, -0.1], lKnee: [-0.6, 0, 0], rightLeg: [0.15, 0, 0.1], rKnee: [-0.4, 0, 0] })),
    K(0.72, P({ ...UP, pelvisY: 0.86, pelvis: [-0.12, 0, 0], spine: [0.14, 0, 0], head: [-0.3, 0, 0], leftLeg: [0.35, 0, -0.08], lKnee: [-0.25, 0, 0], rightLeg: [0.5, 0, 0.08], rKnee: [-0.4, 0, 0] })),
    K(1.0, brace(1)),
  ]);
  // up a drain pipe: hand over hand, the soles pressed flat on both sides of it
  const pipe = (s) => P({ pelvisY: 0.8, pelvisZ: 0.14, pelvis: [0.12, 0.08 * s, 0.06 * s], spine: [-0.1, -0.08 * s, -0.04 * s], head: [-0.35, 0, 0], leftArm: [2.3 + 0.35 * s, 0, 0.1], lElbow: [0.7 - 0.3 * s, 0, 0], rightArm: [2.3 - 0.35 * s, 0, -0.1], rElbow: [0.7 + 0.3 * s, 0, 0], leftLeg: [1.25 - 0.28 * s, 0, -0.22], lKnee: [-1.45 + 0.3 * s, 0, 0], rightLeg: [1.25 + 0.28 * s, 0, 0.22], rKnee: [-1.45 - 0.3 * s, 0, 0] });
  PK("pk_pipe", "Pipe Climb", 1, [K(0, pipe(1)), K(0.5, pipe(-1)), K(1, pipe(1))], true);
  PK("pk_pipeslide", "Pipe Slide", 1, [K(0, P({ pelvisY: 0.8, pelvisZ: 0.05, pelvis: [0.05, 0, 0], spine: [-0.12, 0.1, 0], head: [0.3, 0.45, 0], leftArm: [2.1, 0, 0.12], lElbow: [1.0, 0, 0], rightArm: [2.5, 0, -0.12], rElbow: [0.6, 0, 0], leftLeg: [0.95, 0, -0.12], lKnee: [-1.3, 0, 0], rightLeg: [0.6, 0, 0.12], rKnee: [-1.0, 0, 0] })), K(1, P({ pelvisY: 0.8, pelvisZ: 0.05, pelvis: [0.05, 0, 0], spine: [-0.12, 0.1, 0], head: [0.3, 0.35, 0], leftArm: [2.1, 0, 0.12], lElbow: [1.0, 0, 0], rightArm: [2.5, 0, -0.12], rElbow: [0.6, 0, 0], leftLeg: [0.95, 0, -0.12], lKnee: [-1.3, 0, 0], rightLeg: [0.6, 0, 0.12], rKnee: [-1.0, 0, 0] }))], true);

  // ---------------------------------------------------------------- IN THE AIR ----
  // long jump: one knee driven up in front, the other leg stretched behind
  PK("pk_leap", "Long Jump", 0.75, [
    K(0.0, P({ pelvisY: 0.86, spine: [-0.18, 0, 0], leftArm: [1.9, 0, -0.35], lElbow: [0.7, 0, 0], rightArm: [-0.7, 0, 0.35], rElbow: [0.8, 0, 0], leftLeg: [-0.55, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [1.5, 0, 0], rKnee: [-1.5, 0, 0] })),
    K(0.45, P({ pelvisY: 0.86, spine: [-0.12, 0, 0], leftArm: [1.4, 0, -0.9], lElbow: [0.4, 0, 0], rightArm: [-0.2, 0, 1.0], rElbow: [0.4, 0, 0], leftLeg: [-0.8, 0, 0], lKnee: [-0.55, 0, 0], rightLeg: [1.35, 0, 0], rKnee: [-0.6, 0, 0] })),
    K(1.0, P({ pelvisY: 0.84, spine: [-0.32, 0, 0], leftArm: [1.0, 0, -0.7], lElbow: [0.5, 0, 0], rightArm: [0.9, 0, 0.7], rElbow: [0.5, 0, 0], leftLeg: [0.75, 0, 0], lKnee: [-0.7, 0, 0], rightLeg: [0.95, 0, 0], rKnee: [-0.45, 0, 0] })),
  ]);
  // a long drop: arms wheel for balance, the legs run in the air
  PK("pk_fall", "Long Fall", 0.7, [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1].map((t) => {
    const a = t * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    return K(t, P({
      pelvisY: 0.86, spine: [-0.16 + 0.08 * s, 0.1 * c, 0], head: [0.22, 0, 0],
      leftArm: [1.2 + 0.75 * s, 0, -1.15 - 0.3 * c], lElbow: [0.35 + 0.15 * c, 0, 0], rightArm: [1.2 - 0.75 * s, 0, 1.15 - 0.3 * c], rElbow: [0.35 - 0.15 * c, 0, 0],
      leftLeg: [0.45 + 0.5 * s, 0, -0.1], lKnee: [-0.75 - 0.35 * c, 0, 0], rightLeg: [0.45 - 0.5 * s, 0, 0.1], rKnee: [-0.75 + 0.35 * c, 0, 0],
    }), LIN);
  }), true);
  const AIR0 = { spine: [-0.05, 0, 0], head: [-0.1, 0, 0], leftArm: [2.7, 0, -0.2], rightArm: [2.7, 0, 0.2], leftLeg: [0.1, 0, 0], lKnee: [-0.2, 0, 0], rightLeg: [0, 0, 0], rKnee: [-0.2, 0, 0] };
  const AIR1 = { pelvisY: 0.8, spine: [-0.18, 0, 0], leftArm: [0.6, 0, -0.7], lElbow: [0.4, 0, 0], rightArm: [0.6, 0, 0.7], rElbow: [0.4, 0, 0], leftLeg: [0.55, 0, -0.1], lKnee: [-0.8, 0, 0], rightLeg: [0.25, 0, 0.1], rKnee: [-0.6, 0, 0] };
  const air = (id, name, mid) => PK(id, name, 0.72, [K(0, P(AIR0)), K(0.24, P(mid)), K(0.68, P(mid)), K(1, P(AIR1))]);
  air("pk_layout", "Layout Flip", { pelvisY: 0.86, spine: [0.24, 0, 0], head: [-0.3, 0, 0], leftArm: [0.5, 0, -1.35], lElbow: [0.15, 0, 0], rightArm: [0.5, 0, 1.35], rElbow: [0.15, 0, 0], leftLeg: [-0.22, 0, -0.04], lKnee: [-0.12, 0, 0], rightLeg: [-0.22, 0, 0.04], rKnee: [-0.12, 0, 0] });
  // a langur's bound: gathers, throws itself out flat with the arms ahead, then hands down and feet up under the chest
  PK("pk_monkey", "Monkey Leap", 1, [
    K(0.0, P({ spine: [-0.3, 0, 0], head: [-0.1, 0, 0], leftArm: [-0.8, 0, -0.35], lElbow: [0.5, 0, 0], rightArm: [-0.8, 0, 0.35], rElbow: [0.5, 0, 0], leftLeg: [1.35, 0, -0.25], lKnee: [-1.9, 0, 0], rightLeg: [1.2, 0, 0.25], rKnee: [-1.8, 0, 0] })),
    K(0.3, P({ spine: [0.2, 0, 0], head: [0.5, 0, 0], leftArm: [2.75, 0, -0.32], lElbow: [0.15, 0, 0], rightArm: [2.6, 0, 0.32], rElbow: [0.25, 0, 0], leftLeg: [-0.4, 0, -0.22], lKnee: [-0.45, 0, 0], rightLeg: [-0.15, 0, 0.26], rKnee: [-0.8, 0, 0] })),
    K(0.55, P({ spine: [0.1, 0, 0], head: [0.5, 0, 0], leftArm: [2.45, 0, -0.3], lElbow: [0.3, 0, 0], rightArm: [2.55, 0, 0.3], rElbow: [0.2, 0, 0], leftLeg: [0.1, 0, -0.35], lKnee: [-1.0, 0, 0], rightLeg: [0.25, 0, 0.35], rKnee: [-1.25, 0, 0] })),
    K(0.85, P({ spine: [-0.35, 0, 0], head: [0.45, 0, 0], leftArm: [1.7, 0, -0.18], lElbow: [0.25, 0, 0], rightArm: [1.55, 0, 0.18], rElbow: [0.25, 0, 0], leftLeg: [1.75, 0, -0.45], lKnee: [-2.0, 0, 0], rightLeg: [1.65, 0, 0.45], rKnee: [-2.0, 0, 0] })),
    K(1.0, P({ spine: [-0.4, 0, 0], head: [0.45, 0, 0], leftArm: [1.4, 0, -0.16], lElbow: [0.2, 0, 0], rightArm: [1.3, 0, 0.16], rElbow: [0.2, 0, 0], leftLeg: [1.9, 0, -0.45], lKnee: [-2.1, 0, 0], rightLeg: [1.8, 0, 0.45], rKnee: [-2.1, 0, 0] })),
  ]);
  // down on the hands, the feet swing through outside them and he is running again
  PK("pk_monkeyland", "Monkey Landing", 0.46, [
    K(0.0, P({ spine: [-0.4, 0, 0], head: [0.45, 0, 0], leftArm: [1.4, 0, -0.16], lElbow: [0.2, 0, 0], rightArm: [1.3, 0, 0.16], rElbow: [0.2, 0, 0], leftLeg: [1.9, 0, -0.45], lKnee: [-2.1, 0, 0], rightLeg: [1.8, 0, 0.45], rKnee: [-2.1, 0, 0] })),
    K(0.38, P({ spine: [-0.55, 0, 0], head: [0.4, 0, 0], leftArm: [0.5, 0, -0.2], lElbow: [0.3, 0, 0], rightArm: [0.4, 0, 0.2], rElbow: [0.3, 0, 0], leftLeg: [2.05, 0, -0.35], lKnee: [-1.7, 0, 0], rightLeg: [1.9, 0, 0.35], rKnee: [-1.75, 0, 0] })),
    K(0.7, P({ spine: [-0.45, 0, 0], head: [0.2, 0, 0], leftArm: [-0.5, 0, -0.2], lElbow: [0.7, 0, 0], rightArm: [0.3, 0, 0.2], rElbow: [0.9, 0, 0], leftLeg: [1.2, 0, -0.12], lKnee: [-1.5, 0, 0], rightLeg: [0.5, 0, 0.12], rKnee: [-1.1, 0, 0] })),
    K(1.0, P(RUN0)),
  ]);

  // ---------------------------------------------------------------- FROM ONE WALL TO ANOTHER ----
  // gathers on the wall and looks round, throws himself off it, flies stretched out, meets the next wall hands and feet together
  PK("pk_wallleap", "Wall to Wall Leap", 1, [
    K(0.0, P({ pelvisY: 0.76, pelvisZ: 0.1, pelvis: [0.1, 0, 0], spine: [-0.15, 0, 0], head: [-0.1, 0.8, 0], leftArm: [2.6, 0, -0.25], lElbow: [0.8, 0, 0], rightArm: [2.6, 0, 0.25], rElbow: [0.8, 0, 0], leftLeg: [1.6, 0, -0.15], lKnee: [-1.9, 0, 0], rightLeg: [1.3, 0, 0.15], rKnee: [-1.75, 0, 0] })),
    K(0.2, P({ spine: [-0.2, -0.25, 0], head: [-0.05, 0, 0], leftArm: [1.9, 0, -0.5], lElbow: [0.4, 0, 0], rightArm: [0.6, 0, 0.6], rElbow: [0.7, 0, 0], leftLeg: [-0.75, 0, -0.05], lKnee: [-0.15, 0, 0], rightLeg: [0.9, 0, 0.05], rKnee: [-1.4, 0, 0] })),
    K(0.5, P({ spine: [-0.05, 0, 0], head: [-0.15, 0, 0], leftArm: [2.2, 0, -0.55], lElbow: [0.25, 0, 0], rightArm: [2.0, 0, 0.55], rElbow: [0.3, 0, 0], leftLeg: [-0.55, 0, -0.1], lKnee: [-0.85, 0, 0], rightLeg: [0.85, 0, 0.1], rKnee: [-1.0, 0, 0] })),
    K(0.8, P({ spine: [-0.1, 0, 0], head: [-0.3, 0, 0], leftArm: [2.65, 0, -0.25], lElbow: [0.3, 0, 0], rightArm: [2.65, 0, 0.25], rElbow: [0.3, 0, 0], leftLeg: [1.25, 0, -0.12], lKnee: [-1.2, 0, 0], rightLeg: [1.45, 0, 0.12], rKnee: [-1.4, 0, 0] })),
    K(1.0, P({ pelvisY: 0.74, pelvisZ: 0.08, spine: [-0.12, 0, 0], head: [-0.3, 0, 0], leftArm: [2.7, 0, -0.2], lElbow: [0.9, 0, 0], rightArm: [2.7, 0, 0.2], rElbow: [0.9, 0, 0], leftLeg: [1.4, 0, -0.12], lKnee: [-1.8, 0, 0], rightLeg: [1.6, 0, 0.12], rKnee: [-1.95, 0, 0] })),
  ]);

  // ---------------------------------------------------------------- WALL RUN (loop) ----
  // wall on the RIGHT. A real sprint cycle: short contact, heel to the seat, high knee. The controller tips the body out from
  // the wall and plants each foot during its contact (0 .. 0.24 of that leg's cycle). The left leg starts the cycle.
  const RUNLEG = [[0, 0.62, -0.5], [0.12, 0.05, -0.55], [0.24, -0.55, -0.2], [0.42, -0.45, -1.5], [0.6, 0.45, -2.05], [0.8, 1.25, -1.5], [0.92, 1.0, -0.75], [1, 0.62, -0.5]];
  const legAt = (t) => {
    const u = ((t % 1) + 1) % 1; let i = 0;
    while (u > RUNLEG[i + 1][0]) i++;
    const a = RUNLEG[i], b = RUNLEG[i + 1], k = (u - a[0]) / (b[0] - a[0]);
    return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  };
  const wr = (t) => {
    const l = legAt(t), r = legAt(t + 0.5), c = Math.cos((t - 0.82) * Math.PI * 2); // 1: left knee highest, right arm in front
    return P({
      pelvisY: 0.84 + 0.025 * Math.cos((t - 0.36) * Math.PI * 4), pelvis: [-0.06, 0.14 * c, 0.05 * c], spine: [-0.24, -0.26 * c, -0.2], head: [0.1, 0.12 * c, -0.18],
      leftArm: [0.1 - 0.95 * c, 0, -0.32], lElbow: [1.45 - 0.25 * c, 0, 0], rightArm: [0.2 + 0.7 * c, 0, 0.3], rElbow: [1.5 + 0.2 * c, 0, 0],
      leftLeg: [l[0], 0, 0.04], lKnee: [l[1], 0, 0], rightLeg: [r[0], 0, 0.1], rKnee: [r[1], 0, 0],
    });
  };
  const wrKeys = Array.from({ length: 21 }, (_, i) => K(i / 20, wr(i / 20), LIN));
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

  // ---------------------------------------------------------------- STANDING BACK FLIP (N) ----
  // seconds on the clock of Parkour.runBackflip: dip with the arms back, throw them up, tuck, open, land and give in the knees.
  // The controller turns the body; the joints run through these poses without stopping at any of them
  const TUCK = P({ pelvisY: 0.86, spine: [-0.58, 0, 0], head: [-0.1, 0, 0], leftArm: [1.05, 0, -0.14], lElbow: [0.85, 0, 0], rightArm: [1.05, 0, 0.14], rElbow: [0.85, 0, 0], leftLeg: [2.35, 0, -0.1], lKnee: [-2.35, 0, 0], rightLeg: [2.28, 0, 0.1], rKnee: [-2.3, 0, 0] });
  const flipKeys = [
    [0.0, P({})],
    [0.13, P({ pelvisY: 0.75, pelvisZ: 0.04, spine: [-0.22, 0, 0], head: [0.1, 0, 0], leftArm: [-0.55, 0, -0.12], lElbow: [0.2, 0, 0], rightArm: [-0.5, 0, 0.12], rElbow: [0.2, 0, 0], leftLeg: [0.6, 0, -0.05], lKnee: [-0.95, 0, 0], rightLeg: [0.6, 0, 0.05], rKnee: [-0.95, 0, 0] })],
    [0.28, P({ pelvisY: 0.6, pelvisZ: 0.1, spine: [-0.48, 0, 0], head: [0.28, 0, 0], leftArm: [-1.1, 0, -0.16], lElbow: [0.12, 0, 0], rightArm: [-1.05, 0, 0.16], rElbow: [0.12, 0, 0], leftLeg: [1.05, 0, -0.06], lKnee: [-1.5, 0, 0], rightLeg: [1.05, 0, 0.06], rKnee: [-1.5, 0, 0] })],
    [0.46, P({ pelvisY: 0.9, spine: [0.16, 0, 0], head: [0.06, 0, 0], leftArm: [2.85, 0, -0.16], lElbow: [0.15, 0, 0], rightArm: [2.8, 0, 0.16], rElbow: [0.15, 0, 0], leftLeg: [-0.12, 0, -0.03], lKnee: [-0.05, 0, 0], rightLeg: [-0.1, 0, 0.03], rKnee: [-0.06, 0, 0] })],
    [0.58, P({ pelvisY: 0.88, spine: [0.02, 0, 0], head: [0.08, 0, 0], leftArm: [2.1, 0, -0.18], lElbow: [0.4, 0, 0], rightArm: [2.05, 0, 0.18], rElbow: [0.4, 0, 0], leftLeg: [1.15, 0, -0.06], lKnee: [-1.5, 0, 0], rightLeg: [1.08, 0, 0.06], rKnee: [-1.45, 0, 0] })],
    [0.7, TUCK],
    [0.9, TUCK],
    [1.02, P({ pelvisY: 0.86, spine: [-0.22, 0, 0], head: [0.05, 0, 0], leftArm: [1.2, 0, -0.45], lElbow: [0.55, 0, 0], rightArm: [1.2, 0, 0.45], rElbow: [0.55, 0, 0], leftLeg: [0.95, 0, -0.07], lKnee: [-0.95, 0, 0], rightLeg: [0.85, 0, 0.07], rKnee: [-0.9, 0, 0] })],
    [1.16, P({ pelvisY: 0.82, spine: [-0.18, 0, 0], head: [0.12, 0, 0], leftArm: [1.15, 0, -0.55], lElbow: [0.4, 0, 0], rightArm: [1.1, 0, 0.55], rElbow: [0.4, 0, 0], leftLeg: [0.38, 0, -0.07], lKnee: [-0.45, 0, 0], rightLeg: [0.34, 0, 0.07], rKnee: [-0.42, 0, 0] })],
    [1.29, P({ pelvisY: 0.6, pelvisZ: 0.08, spine: [-0.42, 0, 0], head: [0.28, 0, 0], leftArm: [0.95, 0, -0.5], lElbow: [0.5, 0, 0], rightArm: [0.85, 0, 0.5], rElbow: [0.5, 0, 0], leftLeg: [1.05, 0, -0.07], lKnee: [-1.5, 0, 0], rightLeg: [1.05, 0, 0.07], rKnee: [-1.5, 0, 0] })],
    [1.48, P({ pelvisY: 0.77, pelvisZ: 0.03, spine: [-0.16, 0, 0], head: [0.1, 0, 0], leftArm: [0.4, 0, -0.22], lElbow: [0.4, 0, 0], rightArm: [0.35, 0, 0.22], rElbow: [0.4, 0, 0], leftLeg: [0.45, 0, -0.03], lKnee: [-0.7, 0, 0], rightLeg: [0.42, 0, 0.03], rKnee: [-0.7, 0, 0] })],
    [1.66, P({})],
  ];
  clips.pk_backflip = { id: "pk_backflip", name: "Standing Back Flip", category: "parkour", mask: "full", duration: 1.66, loop: false, keys: flow(flipKeys, 56).map(([t, pose]) => K(t / 1.66, pose, LIN)) };

  return clips;
}

/** Resamples [time, pose] keys along a curve through all of them that never overshoots: no halt at the keys. */
export function flow(keys, n) {
  const N = keys.length, T = keys.map((k) => k[0]), end = T[N - 1];
  const track = (get) => {
    const v = keys.map((k) => get(k[1])), d = v.slice(1).map((x, i) => (x - v[i]) / (T[i + 1] - T[i]));
    const m = v.map((_, i) => (i === 0 || i === N - 1 || d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
    return (t) => {
      let i = 0;
      while (i < N - 2 && t > T[i + 1]) i++;
      const h = T[i + 1] - T[i], u = (t - T[i]) / h, u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * v[i] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * v[i + 1] + (u3 - u2) * h * m[i + 1];
    };
  };
  const tracks = Object.keys(NEUTRAL).map((b) => [b, Array.isArray(NEUTRAL[b]) ? [0, 1, 2].map((a) => track((p) => p[b][a])) : track((p) => p[b])]);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (end * i) / n;
    return [t, Object.fromEntries(tracks.map(([b, f]) => [b, Array.isArray(f) ? f.map((g) => g(t)) : f(t)]))];
  });
}
