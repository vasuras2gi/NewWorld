import { buildHandUpgrades, buildPremiumClips } from "./PremiumClips";
import { buildSwordClips } from "./SwordClips";
import { buildLocomotionClips } from "./LocomotionClips";
import { buildComboMoves } from "./ComboMoves";
import { buildParkourClips } from "./ParkourClips";
export const CURVE_PRESETS = {
  linear: { label: "Linear", pts: [0.25, 0.25, 0.75, 0.75] },
  smooth: { label: "Smooth", pts: [0.42, 0.0, 0.58, 1.0] },
  fastOut: { label: "Punch Snap", pts: [0.08, 0.94, 0.2, 1.0] },
  fastIn: { label: "Wind-Up", pts: [0.72, 0.0, 0.9, 0.35] },
  overshoot: { label: "Overshoot", pts: [0.28, 1.38, 0.6, 1.0] },
  anticipate: { label: "Anticipate", pts: [0.55, -0.32, 0.35, 1.0] },
};

export function evalCubicBezier(t, pts) {
  if (!pts || pts.length !== 4) return t * t * (3 - 2 * t);
  const [x1, y1, x2, y2] = pts;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  let u = t;
  for (let i = 0; i < 6; i++) {
    const x = ((ax * u + bx) * u + cx) * u - t;
    if (Math.abs(x) < 1e-4) break;
    const dx = (3 * ax * u + 2 * bx) * u + cx;
    if (Math.abs(dx) < 1e-5) break;
    u = Math.min(1, Math.max(0, u - x / dx));
  }
  return ((ay * u + by) * u + cy) * u;
}

export const BONE_LIST = [
  "pelvis",
  "spine",
  "head",
  "leftArm",
  "lElbow",
  "rightArm",
  "rElbow",
  "leftLeg",
  "lKnee",
  "rightLeg",
  "rKnee",
];

export const BONE_MASKS = {
  full: ["pelvisY", ...BONE_LIST],
  upper: ["spine", "head", "leftArm", "lElbow", "rightArm", "rElbow"],
  lower: ["pelvisY", "pelvis", "leftLeg", "lKnee", "rightLeg", "rKnee"],
  rightArm: ["rightArm", "rElbow"],
};

export const POSE_TEMPLATES = {
  neutral: {
    label: "Neutral",
    pose: {
      pelvisX: 0,
      pelvisY: 0.84,
      pelvisZ: 0,
      pelvis: [0, 0, 0],
      spine: [0, 0, 0],
      head: [0, 0, 0],
      leftArm: [0, 0, 0],
      lElbow: [0.2, 0, 0],
      rightArm: [0, 0, 0],
      rElbow: [0.2, 0, 0],
      leftLeg: [0, 0, 0],
      lKnee: [0, 0, 0],
      rightLeg: [0, 0, 0],
      rKnee: [0, 0, 0],
    },
  },
  guard: {
    label: "Guard",
    pose: {
      pelvisX: 0,
      pelvisY: 0.79,
      pelvisZ: 0,
      pelvis: [0, -0.26, 0],
      spine: [-0.12, -0.14, 0],
      head: [0.06, 0.36, 0],
      leftArm: [0.72, 0.15, -0.14],
      lElbow: [1.55, 0, 0],
      rightArm: [0.64, -0.18, 0.12],
      rElbow: [1.72, 0, 0],
      leftLeg: [0.3, 0, 0],
      lKnee: [-0.42, 0, 0],
      rightLeg: [-0.24, 0, 0],
      rKnee: [-0.36, 0, 0],
    },
  },
  tuck: {
    label: "Flip Tuck",
    pose: {
      pelvisX: 0,
      pelvisY: 1.05,
      pelvisZ: 0,
      pelvis: [3.14, 0, 0],
      spine: [-0.65, 0, 0],
      head: [-0.4, 0, 0],
      leftArm: [1.1, 0, 0.2],
      lElbow: [1.7, 0, 0],
      rightArm: [1.1, 0, -0.2],
      rElbow: [1.7, 0, 0],
      leftLeg: [1.45, 0, 0],
      lKnee: [-2.1, 0, 0],
      rightLeg: [1.45, 0, 0],
      rKnee: [-2.1, 0, 0],
    },
  },
  crouch: {
    label: "Crouch",
    pose: {
      pelvisX: 0,
      pelvisY: 0.56,
      pelvisZ: 0,
      pelvis: [0, 0, 0],
      spine: [-0.28, 0, 0],
      head: [0.15, 0, 0],
      leftArm: [0.5, 0, 0],
      lElbow: [1.1, 0, 0],
      rightArm: [0.5, 0, 0],
      rElbow: [1.1, 0, 0],
      leftLeg: [0.78, 0, 0],
      lKnee: [-1.3, 0, 0],
      rightLeg: [0.62, 0, 0],
      rKnee: [-1.18, 0, 0],
    },
  },
  hitBack: {
    label: "Hit Recoil",
    pose: {
      pelvisX: 0,
      pelvisY: 0.76,
      pelvisZ: 0.22,
      pelvis: [0.15, -0.22, 0],
      spine: [0.58, -0.35, 0.14],
      head: [0.85, 0.3, -0.18],
      leftArm: [1.25, 0, -0.6],
      lElbow: [0.65, 0, 0],
      rightArm: [1.15, 0, 0.6],
      rElbow: [0.65, 0, 0],
      leftLeg: [0.35, 0, 0],
      lKnee: [-0.5, 0, 0],
      rightLeg: [-0.28, 0, 0],
      rKnee: [-0.4, 0, 0],
    },
  },
  gutFold: {
    label: "Gut Fold",
    pose: {
      pelvisX: 0,
      pelvisY: 0.62,
      pelvisZ: 0.22,
      pelvis: [-0.14, 0, 0],
      spine: [-1.02, 0, 0],
      head: [-0.42, 0, 0],
      leftArm: [0.68, 0.35, 0.24],
      lElbow: [1.55, 0, 0],
      rightArm: [0.68, -0.35, -0.24],
      rElbow: [1.55, 0, 0],
      leftLeg: [0.52, 0, 0],
      lKnee: [-0.88, 0, 0],
      rightLeg: [0.42, 0, 0],
      rKnee: [-0.78, 0, 0],
    },
  },
};

const GUARD_POSE = POSE_TEMPLATES.guard.pose;

const DEFAULT_CLIPS = {
  // ==================== LOCOMOTION ====================
  idle: {
    id: "idle",
    name: "Idle (Relaxed)",
    category: "locomotion",
    mask: "full",
    duration: 2.0,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.84,
          spine: [-0.03, 0, 0],
          leftArm: [0.06, 0, -0.06],
          lElbow: [0.24, 0, 0],
          rightArm: [0.06, 0, 0.06],
          rElbow: [0.24, 0, 0],
          leftLeg: [0.05, 0, 0],
          lKnee: [-0.1, 0, 0],
          rightLeg: [-0.05, 0, 0],
          rKnee: [-0.1, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.858,
          spine: [0.01, 0, 0],
          leftArm: [0.09, 0, -0.08],
          lElbow: [0.28, 0, 0],
          rightArm: [0.09, 0, 0.08],
          rElbow: [0.28, 0, 0],
          leftLeg: [0.04, 0, 0],
          lKnee: [-0.07, 0, 0],
          rightLeg: [-0.04, 0, 0],
          rKnee: [-0.07, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.84,
          spine: [-0.03, 0, 0],
          leftArm: [0.06, 0, -0.06],
          lElbow: [0.24, 0, 0],
          rightArm: [0.06, 0, 0.06],
          rElbow: [0.24, 0, 0],
          leftLeg: [0.05, 0, 0],
          lKnee: [-0.1, 0, 0],
          rightLeg: [-0.05, 0, 0],
          rKnee: [-0.1, 0, 0],
        },
      },
    ],
  },
  idle_guard: {
    id: "idle_guard",
    name: "Combat Guard Stance",
    category: "locomotion",
    mask: "full",
    duration: 1.1,
    loop: true,
    keys: [
      { t: 0.0, pose: GUARD_POSE },
      {
        t: 0.5,
        pose: {
          pelvisX: 0,
          pelvisY: 0.82,
          pelvisZ: -0.02,
          pelvis: [0, -0.24, 0],
          spine: [-0.08, -0.12, 0],
          head: [0.04, 0.34, 0],
          leftArm: [0.78, 0.16, -0.14],
          lElbow: [1.58, 0, 0],
          rightArm: [0.7, -0.18, 0.12],
          rElbow: [1.76, 0, 0],
          leftLeg: [0.25, 0, 0],
          lKnee: [-0.34, 0, 0],
          rightLeg: [-0.2, 0, 0],
          rKnee: [-0.28, 0, 0],
        },
      },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  walk: {
    id: "walk",
    name: "Walk Cycle",
    category: "locomotion",
    mask: "full",
    duration: 0.72,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.83,
          pelvis: [0, 0.08, 0],
          spine: [-0.07, -0.12, 0],
          leftLeg: [0.48, 0, 0],
          lKnee: [-0.16, 0, 0],
          rightLeg: [-0.44, 0, 0],
          rKnee: [-0.3, 0, 0],
          leftArm: [-0.38, 0, -0.05],
          lElbow: [0.26, 0, 0],
          rightArm: [0.4, 0, 0.05],
          rElbow: [0.52, 0, 0],
        },
      },
      {
        t: 0.25,
        pose: {
          pelvisY: 0.87,
          pelvis: [0, 0, 0.03],
          spine: [-0.05, 0, -0.03],
          leftLeg: [0.05, 0, 0],
          lKnee: [-0.08, 0, 0],
          rightLeg: [0.16, 0, 0],
          rKnee: [-0.76, 0, 0],
          leftArm: [0, 0, -0.05],
          lElbow: [0.32, 0, 0],
          rightArm: [0, 0, 0.05],
          rElbow: [0.32, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.83,
          pelvis: [0, -0.08, 0],
          spine: [-0.07, 0.12, 0],
          leftLeg: [-0.44, 0, 0],
          lKnee: [-0.3, 0, 0],
          rightLeg: [0.48, 0, 0],
          rKnee: [-0.16, 0, 0],
          leftArm: [0.4, 0, -0.05],
          lElbow: [0.52, 0, 0],
          rightArm: [-0.38, 0, 0.05],
          rElbow: [0.26, 0, 0],
        },
      },
      {
        t: 0.75,
        pose: {
          pelvisY: 0.87,
          pelvis: [0, 0, -0.03],
          spine: [-0.05, 0, 0.03],
          leftLeg: [0.16, 0, 0],
          lKnee: [-0.76, 0, 0],
          rightLeg: [0.05, 0, 0],
          rKnee: [-0.08, 0, 0],
          leftArm: [0, 0, -0.05],
          lElbow: [0.32, 0, 0],
          rightArm: [0, 0, 0.05],
          rElbow: [0.32, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.83,
          pelvis: [0, 0.08, 0],
          spine: [-0.07, -0.12, 0],
          leftLeg: [0.48, 0, 0],
          lKnee: [-0.16, 0, 0],
          rightLeg: [-0.44, 0, 0],
          rKnee: [-0.3, 0, 0],
          leftArm: [-0.38, 0, -0.05],
          lElbow: [0.26, 0, 0],
          rightArm: [0.4, 0, 0.05],
          rElbow: [0.52, 0, 0],
        },
      },
    ],
  },
  run: {
    id: "run",
    name: "Sprint Run",
    category: "locomotion",
    mask: "full",
    duration: 0.5,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.8,
          pelvis: [0, 0.14, 0],
          spine: [-0.26, -0.2, 0],
          leftLeg: [0.88, 0, 0],
          lKnee: [-0.3, 0, 0],
          rightLeg: [-0.74, 0, 0],
          rKnee: [-0.68, 0, 0],
          leftArm: [-0.78, 0, -0.08],
          lElbow: [1.18, 0, 0],
          rightArm: [0.86, 0, 0.08],
          rElbow: [1.32, 0, 0],
        },
      },
      {
        t: 0.25,
        pose: {
          pelvisY: 0.89,
          pelvis: [0, 0, 0.05],
          spine: [-0.22, 0, -0.05],
          leftLeg: [0.04, 0, 0],
          lKnee: [-0.18, 0, 0],
          rightLeg: [0.42, 0, 0],
          rKnee: [-1.32, 0, 0],
          leftArm: [0, 0, -0.08],
          lElbow: [1.12, 0, 0],
          rightArm: [0, 0, 0.08],
          rElbow: [1.12, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.8,
          pelvis: [0, -0.14, 0],
          spine: [-0.26, 0.2, 0],
          leftLeg: [-0.74, 0, 0],
          lKnee: [-0.68, 0, 0],
          rightLeg: [0.88, 0, 0],
          rKnee: [-0.3, 0, 0],
          leftArm: [0.86, 0, -0.08],
          lElbow: [1.32, 0, 0],
          rightArm: [-0.78, 0, 0.08],
          rElbow: [1.18, 0, 0],
        },
      },
      {
        t: 0.75,
        pose: {
          pelvisY: 0.89,
          pelvis: [0, 0, -0.05],
          spine: [-0.22, 0, 0.05],
          leftLeg: [0.42, 0, 0],
          lKnee: [-1.32, 0, 0],
          rightLeg: [0.04, 0, 0],
          rKnee: [-0.18, 0, 0],
          leftArm: [0, 0, -0.08],
          lElbow: [1.12, 0, 0],
          rightArm: [0, 0, 0.08],
          rElbow: [1.12, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.8,
          pelvis: [0, 0.14, 0],
          spine: [-0.26, -0.2, 0],
          leftLeg: [0.88, 0, 0],
          lKnee: [-0.3, 0, 0],
          rightLeg: [-0.74, 0, 0],
          rKnee: [-0.68, 0, 0],
          leftArm: [-0.78, 0, -0.08],
          lElbow: [1.18, 0, 0],
          rightArm: [0.86, 0, 0.08],
          rElbow: [1.32, 0, 0],
        },
      },
    ],
  },
  jump: {
    id: 'jump', name: 'Parkour Athletic Jump', category: 'locomotion', mask: 'full', duration: 0.72, loop: false,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.64, spine: [-0.28, 0, 0], head: [0.16, 0, 0], leftLeg: [0.78, 0, 0], lKnee: [-1.32, 0, 0], rightLeg: [0.52, 0, 0], rKnee: [-1.05, 0, 0], leftArm: [-0.45, 0, -0.22], lElbow: [0.65, 0, 0], rightArm: [-0.45, 0, 0.22], rElbow: [0.65, 0, 0] } },
      { t: 0.22, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.90, spine: [-0.14, -0.10, 0], head: [0.06, 0, 0], leftLeg: [1.12, 0, -0.06], lKnee: [-1.62, 0, 0], rightLeg: [-0.42, 0, 0.06], rKnee: [-0.36, 0, 0], leftArm: [1.45, 0, -0.32], lElbow: [0.52, 0, 0], rightArm: [0.65, 0, 0.38], rElbow: [0.95, 0, 0] } },
      { t: 0.60, curve: CURVE_PRESETS.smooth.pts, pose: { pelvisY: 0.88, spine: [-0.18, 0.08, 0], head: [-0.08, 0, 0], leftLeg: [0.92, 0, -0.08], lKnee: [-1.35, 0, 0], rightLeg: [0.22, 0, 0.08], rKnee: [-0.95, 0, 0], leftArm: [1.05, 0, -0.45], lElbow: [0.78, 0, 0], rightArm: [0.95, 0, 0.45], rElbow: [0.78, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.78, spine: [-0.22, 0, 0], head: [0.10, 0, 0], leftLeg: [0.46, 0, 0], lKnee: [-0.62, 0, 0], rightLeg: [0.32, 0, 0], rKnee: [-0.55, 0, 0], leftArm: [0.48, 0, -0.28], lElbow: [0.85, 0, 0], rightArm: [0.48, 0, 0.28], rElbow: [0.85, 0, 0] } },
    ],
  },
  jump_land: {
    id: 'jump_land', name: 'Parkour Land Absorb', category: 'action', mask: 'full', duration: 0.28, loop: false,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.62, spine: [-0.36, 0, 0], head: [0.18, 0, 0], leftLeg: [0.92, 0, -0.08], lKnee: [-1.42, 0, 0], rightLeg: [0.72, 0, 0.08], rKnee: [-1.32, 0, 0], leftArm: [0.55, 0, -0.42], lElbow: [0.92, 0, 0], rightArm: [0.55, 0, 0.42], rElbow: [0.92, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.84, spine: [-0.06, 0, 0], head: [0, 0, 0], leftLeg: [0.08, 0, 0], lKnee: [-0.14, 0, 0], rightLeg: [-0.06, 0, 0], rKnee: [-0.14, 0, 0], leftArm: [0.15, 0, -0.08], lElbow: [0.35, 0, 0], rightArm: [0.15, 0, 0.08], rElbow: [0.35, 0, 0] } },
    ],
  },
  crouch: {
    id: "crouch",
    name: "Tactical Crouch",
    category: "locomotion",
    mask: "full",
    duration: 1.2,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.58,
          spine: [-0.26, 0, 0],
          leftLeg: [0.72, 0, 0],
          lKnee: [-1.22, 0, 0],
          rightLeg: [0.58, 0, 0],
          rKnee: [-1.12, 0, 0],
          leftArm: [0.45, 0, 0],
          lElbow: [1.0, 0, 0],
          rightArm: [0.55, 0, 0],
          rElbow: [1.1, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.6,
          spine: [-0.24, 0, 0],
          leftLeg: [0.7, 0, 0],
          lKnee: [-1.18, 0, 0],
          rightLeg: [0.56, 0, 0],
          rKnee: [-1.08, 0, 0],
          leftArm: [0.48, 0, 0],
          lElbow: [1.05, 0, 0],
          rightArm: [0.58, 0, 0],
          rElbow: [1.12, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.58,
          spine: [-0.26, 0, 0],
          leftLeg: [0.72, 0, 0],
          lKnee: [-1.22, 0, 0],
          rightLeg: [0.58, 0, 0],
          rKnee: [-1.12, 0, 0],
          leftArm: [0.45, 0, 0],
          lElbow: [1.0, 0, 0],
          rightArm: [0.55, 0, 0],
          rElbow: [1.1, 0, 0],
        },
      },
    ],
  },

  strafe_left: {
    id: 'strafe_left', name: 'Tactical Strafe Left', category: 'locomotion', mask: 'full', duration: 0.56, loop: true,
    keys: [
      { t: 0.0,  pose: { pelvisY: 0.78, pelvis: [0, 0.54, 0.04],  spine: [-0.14, -0.54, -0.04], head: [0.06, 0, 0], leftLeg: [0.58, 0, -0.26], lKnee: [-0.26, 0, 0], rightLeg: [-0.36, 0, 0.14], rKnee: [-0.46, 0, 0], leftArm: [0.55, 0, -0.12], lElbow: [1.3, 0, 0], rightArm: [0.55, 0, 0.12], rElbow: [1.3, 0, 0] } },
      { t: 0.25, pose: { pelvisY: 0.85, pelvis: [0, 0.48, -0.03], spine: [-0.10, -0.48, 0.03],  head: [0.04, 0, 0], leftLeg: [0.12, 0, -0.06], lKnee: [-0.18, 0, 0], rightLeg: [0.34, 0, 0.08],  rKnee: [-1.18, 0, 0], leftArm: [0.60, 0, -0.14], lElbow: [1.35, 0, 0], rightArm: [0.60, 0, 0.14], rElbow: [1.35, 0, 0] } },
      { t: 0.5,  pose: { pelvisY: 0.78, pelvis: [0, 0.54, 0.04],  spine: [-0.14, -0.54, -0.04], head: [0.06, 0, 0], leftLeg: [-0.36, 0, -0.14], lKnee: [-0.46, 0, 0], rightLeg: [0.58, 0, 0.26],  rKnee: [-0.26, 0, 0], leftArm: [0.55, 0, -0.12], lElbow: [1.3, 0, 0], rightArm: [0.55, 0, 0.12], rElbow: [1.3, 0, 0] } },
      { t: 0.75, pose: { pelvisY: 0.85, pelvis: [0, 0.48, -0.03], spine: [-0.10, -0.48, 0.03],  head: [0.04, 0, 0], leftLeg: [0.34, 0, -0.08], lKnee: [-1.18, 0, 0], rightLeg: [0.12, 0, 0.06],  rKnee: [-0.18, 0, 0], leftArm: [0.60, 0, -0.14], lElbow: [1.35, 0, 0], rightArm: [0.60, 0, 0.14], rElbow: [1.35, 0, 0] } },
      { t: 1.0,  pose: { pelvisY: 0.78, pelvis: [0, 0.54, 0.04],  spine: [-0.14, -0.54, -0.04], head: [0.06, 0, 0], leftLeg: [0.58, 0, -0.26], lKnee: [-0.26, 0, 0], rightLeg: [-0.36, 0, 0.14], rKnee: [-0.46, 0, 0], leftArm: [0.55, 0, -0.12], lElbow: [1.3, 0, 0], rightArm: [0.55, 0, 0.12], rElbow: [1.3, 0, 0] } },
    ],
  },
  strafe_right: {
    id: 'strafe_right', name: 'Tactical Strafe Right', category: 'locomotion', mask: 'full', duration: 0.56, loop: true,
    keys: [
      { t: 0.0,  pose: { pelvisY: 0.78, pelvis: [0, -0.54, -0.04], spine: [-0.14, 0.54, 0.04],  head: [0.06, 0, 0], leftLeg: [-0.36, 0, -0.14], lKnee: [-0.46, 0, 0], rightLeg: [0.58, 0, 0.26],  rKnee: [-0.26, 0, 0], leftArm: [0.55, 0, -0.12], lElbow: [1.3, 0, 0], rightArm: [0.55, 0, 0.12], rElbow: [1.3, 0, 0] } },
      { t: 0.25, pose: { pelvisY: 0.85, pelvis: [0, -0.48, 0.03],  spine: [-0.10, 0.48, -0.03], head: [0.04, 0, 0], leftLeg: [0.34, 0, -0.08],  lKnee: [-1.18, 0, 0], rightLeg: [0.12, 0, 0.06],  rKnee: [-0.18, 0, 0], leftArm: [0.60, 0, -0.14], lElbow: [1.35, 0, 0], rightArm: [0.60, 0, 0.14], rElbow: [1.35, 0, 0] } },
      { t: 0.5,  pose: { pelvisY: 0.78, pelvis: [0, -0.54, -0.04], spine: [-0.14, 0.54, 0.04],  head: [0.06, 0, 0], leftLeg: [0.58, 0, -0.26],  lKnee: [-0.26, 0, 0], rightLeg: [-0.36, 0, 0.14], rKnee: [-0.46, 0, 0], leftArm: [0.55, 0, -0.12], lElbow: [1.3, 0, 0], rightArm: [0.55, 0, 0.12], rElbow: [1.3, 0, 0] } },
      { t: 0.75, pose: { pelvisY: 0.85, pelvis: [0, -0.48, 0.03],  spine: [-0.10, 0.48, -0.03], head: [0.04, 0, 0], leftLeg: [0.12, 0, -0.06],  lKnee: [-0.18, 0, 0], rightLeg: [0.34, 0, 0.08],  rKnee: [-1.18, 0, 0], leftArm: [0.60, 0, -0.14], lElbow: [1.35, 0, 0], rightArm: [0.60, 0, 0.14], rElbow: [1.35, 0, 0] } },
      { t: 1.0,  pose: { pelvisY: 0.78, pelvis: [0, -0.54, -0.04], spine: [-0.14, 0.54, 0.04],  head: [0.06, 0, 0], leftLeg: [-0.36, 0, -0.14], lKnee: [-0.46, 0, 0], rightLeg: [0.58, 0, 0.26],  rKnee: [-0.26, 0, 0], leftArm: [0.55, 0, -0.12], lElbow: [1.3, 0, 0], rightArm: [0.55, 0, 0.12], rElbow: [1.3, 0, 0] } },
    ],
  },
  walk_back: {
    id: 'walk_back', name: 'Tactical Backpedal', category: 'locomotion', mask: 'full', duration: 0.62, loop: true,
    keys: [
      { t: 0.0,  pose: { pelvisY: 0.79, pelvis: [0, -0.10, 0], spine: [-0.14, 0.10, 0],  leftLeg: [-0.52, 0, 0], lKnee: [-0.18, 0, 0], rightLeg: [0.46, 0, 0],  rKnee: [-0.48, 0, 0], leftArm: [0.45, 0, -0.1], lElbow: [1.1, 0, 0], rightArm: [0.45, 0, 0.1], rElbow: [1.1, 0, 0] } },
      { t: 0.25, pose: { pelvisY: 0.85, pelvis: [0, 0, 0.03],  spine: [-0.12, 0, -0.03], leftLeg: [0.24, 0, 0],  lKnee: [-1.05, 0, 0], rightLeg: [-0.08, 0, 0], rKnee: [-0.16, 0, 0], leftArm: [0.48, 0, -0.1], lElbow: [1.15, 0, 0], rightArm: [0.48, 0, 0.1], rElbow: [1.15, 0, 0] } },
      { t: 0.5,  pose: { pelvisY: 0.79, pelvis: [0, 0.10, 0],  spine: [-0.14, -0.10, 0], leftLeg: [0.46, 0, 0],  lKnee: [-0.48, 0, 0], rightLeg: [-0.52, 0, 0], rKnee: [-0.18, 0, 0], leftArm: [0.45, 0, -0.1], lElbow: [1.1, 0, 0], rightArm: [0.45, 0, 0.1], rElbow: [1.1, 0, 0] } },
      { t: 0.75, pose: { pelvisY: 0.85, pelvis: [0, 0, -0.03], spine: [-0.12, 0, 0.03],  leftLeg: [-0.08, 0, 0], lKnee: [-0.16, 0, 0], rightLeg: [0.24, 0, 0],  rKnee: [-1.05, 0, 0], leftArm: [0.48, 0, -0.1], lElbow: [1.15, 0, 0], rightArm: [0.48, 0, 0.1], rElbow: [1.15, 0, 0] } },
      { t: 1.0,  pose: { pelvisY: 0.79, pelvis: [0, -0.10, 0], spine: [-0.14, 0.10, 0],  leftLeg: [-0.52, 0, 0], lKnee: [-0.18, 0, 0], rightLeg: [0.46, 0, 0],  rKnee: [-0.48, 0, 0], leftArm: [0.45, 0, -0.1], lElbow: [1.1, 0, 0], rightArm: [0.45, 0, 0.1], rElbow: [1.1, 0, 0] } },
    ],
  },
  crouch_walk: {
    id: 'crouch_walk', name: 'Tactical Crouch Walk', category: 'locomotion', mask: 'full', duration: 0.64, loop: true,
    keys: [
      { t: 0.0,  pose: { pelvisY: 0.55, pelvis: [0, 0.10, 0],  spine: [-0.34, -0.12, 0], leftLeg: [1.05, 0, 0], lKnee: [-1.10, 0, 0], rightLeg: [0.24, 0, 0], rKnee: [-1.32, 0, 0], leftArm: [0.45, 0, -0.08], lElbow: [1.15, 0, 0], rightArm: [0.55, 0, 0.08], rElbow: [1.15, 0, 0] } },
      { t: 0.25, pose: { pelvisY: 0.60, pelvis: [0, 0, 0],     spine: [-0.30, 0, 0],     leftLeg: [0.58, 0, 0], lKnee: [-1.15, 0, 0], rightLeg: [0.85, 0, 0], rKnee: [-1.65, 0, 0], leftArm: [0.50, 0, -0.08], lElbow: [1.15, 0, 0], rightArm: [0.50, 0, 0.08], rElbow: [1.15, 0, 0] } },
      { t: 0.5,  pose: { pelvisY: 0.55, pelvis: [0, -0.10, 0], spine: [-0.34, 0.12, 0],  leftLeg: [0.24, 0, 0], lKnee: [-1.32, 0, 0], rightLeg: [1.05, 0, 0], rKnee: [-1.10, 0, 0], leftArm: [0.55, 0, -0.08], lElbow: [1.15, 0, 0], rightArm: [0.45, 0, 0.08], rElbow: [1.15, 0, 0] } },
      { t: 0.75, pose: { pelvisY: 0.60, pelvis: [0, 0, 0],     spine: [-0.30, 0, 0],     leftLeg: [0.85, 0, 0], lKnee: [-1.65, 0, 0], rightLeg: [0.58, 0, 0], rKnee: [-1.15, 0, 0], leftArm: [0.50, 0, -0.08], lElbow: [1.15, 0, 0], rightArm: [0.50, 0, 0.08], rElbow: [1.15, 0, 0] } },
      { t: 1.0,  pose: { pelvisY: 0.55, pelvis: [0, 0.10, 0],  spine: [-0.34, -0.12, 0], leftLeg: [1.05, 0, 0], lKnee: [-1.10, 0, 0], rightLeg: [0.24, 0, 0], rKnee: [-1.32, 0, 0], leftArm: [0.45, 0, -0.08], lElbow: [1.15, 0, 0], rightArm: [0.55, 0, 0.08], rElbow: [1.15, 0, 0] } },
    ],
  },
  combat_roll: {
    id: 'combat_roll', name: 'GTA Combat Dodge Roll', category: 'action', mask: 'full', duration: 0.54, loop: false,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.62, pelvis: [-0.45, 0, 0.15], spine: [-0.55, 0, 0], head: [-0.35, 0, 0], leftLeg: [0.85, 0, 0], lKnee: [-1.4, 0, 0], rightLeg: [0.65, 0, 0], rKnee: [-1.3, 0, 0], leftArm: [1.2, 0.25, -0.2], lElbow: [1.35, 0, 0], rightArm: [1.2, -0.25, 0.2], rElbow: [1.35, 0, 0] } },
      { t: 0.45, curve: CURVE_PRESETS.linear.pts, pose: { pelvisY: 0.36, pelvis: [-3.14, 0, 0.22], spine: [-0.75, 0, 0], head: [-0.55, 0, 0], leftLeg: [1.55, 0, 0], lKnee: [-2.15, 0, 0], rightLeg: [1.55, 0, 0], rKnee: [-2.15, 0, 0], leftArm: [1.35, 0.35, 0], lElbow: [1.85, 0, 0], rightArm: [1.35, -0.35, 0], rElbow: [1.85, 0, 0] } },
      { t: 0.82, curve: CURVE_PRESETS.smooth.pts, pose: { pelvisY: 0.56, pelvis: [-6.10, 0, 0], spine: [-0.35, 0, 0], head: [0.15, 0, 0], leftLeg: [0.85, 0, 0], lKnee: [-1.35, 0, 0], rightLeg: [0.45, 0, 0], rKnee: [-1.15, 0, 0], leftArm: [0.65, 0, -0.15], lElbow: [1.25, 0, 0], rightArm: [0.65, 0, 0.15], rElbow: [1.25, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.80, pelvis: [-6.28, 0, 0], spine: [-0.1, 0, 0], head: [0, 0, 0], leftLeg: [0.22, 0, 0], lKnee: [-0.34, 0, 0], rightLeg: [-0.18, 0, 0], rKnee: [-0.28, 0, 0], leftArm: [0.55, 0, -0.12], lElbow: [1.2, 0, 0], rightArm: [0.55, 0, 0.12], rElbow: [1.2, 0, 0] } },
    ],
  },

  limp_walk: {
    id: "limp_walk",
    name: "Injured Limp Walk",
    category: "locomotion",
    mask: "full",
    duration: 0.95,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.73,
          spine: [-0.24, 0, -0.26],
          leftLeg: [-0.14, 0, 0],
          lKnee: [-0.6, 0, 0],
          rightLeg: [0.5, 0, 0],
          rKnee: [-0.22, 0, 0],
          leftArm: [0.48, 0, -0.14],
          lElbow: [0.98, 0, 0],
          rightArm: [0.25, 0, 0.16],
          rElbow: [0.68, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.81,
          spine: [-0.16, 0, -0.12],
          leftLeg: [0.06, 0, 0],
          lKnee: [-0.52, 0, 0],
          rightLeg: [-0.24, 0, 0],
          rKnee: [-0.68, 0, 0],
          leftArm: [0.54, 0, -0.16],
          lElbow: [1.08, 0, 0],
          rightArm: [0.35, 0, 0.12],
          rElbow: [0.74, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.73,
          spine: [-0.24, 0, -0.26],
          leftLeg: [-0.14, 0, 0],
          lKnee: [-0.6, 0, 0],
          rightLeg: [0.5, 0, 0],
          rKnee: [-0.22, 0, 0],
          leftArm: [0.48, 0, -0.14],
          lElbow: [0.98, 0, 0],
          rightArm: [0.25, 0, 0.16],
          rElbow: [0.68, 0, 0],
        },
      },
    ],
  },
  // ==================== GTA-STYLE VARIED DOWNED & COLLAPSE CLIPS ====================
  // 1. Flat on Back (Classic GTA V: lying back on asphalt, one knee raised, propped on left arm)
  downed_back_shoot: {
    id: "downed_back_shoot",
    name: "Downed: Back Shoot",
    category: "locomotion",
    mask: "full",
    duration: 1.8,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.17,
          pelvis: [1.4, 0, 0.06],
          spine: [-0.46, 0, -0.06],
          head: [-0.44, 0, 0],
          leftLeg: [0.74, 0, -0.1],
          lKnee: [-1.18, 0, 0],
          rightLeg: [0.22, 0, 0.12],
          rKnee: [-0.2, 0, 0],
          leftArm: [-1.25, 0, -0.36],
          lElbow: [0.24, 0, 0],
          rightArm: [0.76, 0, 0.04],
          rElbow: [0.16, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.17,
          pelvis: [1.42, 0, 0.07],
          spine: [-0.42, 0, -0.06],
          head: [-0.46, 0, 0],
          leftLeg: [0.76, 0, -0.1],
          lKnee: [-1.2, 0, 0],
          rightLeg: [0.24, 0, 0.13],
          rKnee: [-0.22, 0, 0],
          leftArm: [-1.28, 0, -0.36],
          lElbow: [0.26, 0, 0],
          rightArm: [0.74, 0, 0.04],
          rElbow: [0.18, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.17,
          pelvis: [1.4, 0, 0.06],
          spine: [-0.46, 0, -0.06],
          head: [-0.44, 0, 0],
          leftLeg: [0.74, 0, -0.1],
          lKnee: [-1.18, 0, 0],
          rightLeg: [0.22, 0, 0.12],
          rKnee: [-0.2, 0, 0],
          leftArm: [-1.25, 0, -0.36],
          lElbow: [0.24, 0, 0],
          rightArm: [0.76, 0, 0.04],
          rElbow: [0.16, 0, 0],
        },
      },
    ],
  },

  // 2. Rolled on Left Hip/Side (Sprawled sideways on road, firing across chest)
  downed_side_shoot: {
    id: "downed_side_shoot",
    name: "Downed: Side Hip Shoot",
    category: "locomotion",
    mask: "full",
    duration: 1.8,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.19,
          pelvis: [1.2, 0.24, 0.72],
          spine: [-0.3, -0.32, -0.44],
          head: [-0.34, 0.18, -0.16],
          leftLeg: [0.36, 0, -0.08],
          lKnee: [-0.72, 0, 0],
          rightLeg: [0.88, 0, 0.14],
          rKnee: [-1.22, 0, 0],
          leftArm: [-0.78, 0, -0.78],
          lElbow: [0.68, 0, 0],
          rightArm: [0.96, -0.16, 0.14],
          rElbow: [0.2, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.19,
          pelvis: [1.22, 0.24, 0.74],
          spine: [-0.27, -0.3, -0.42],
          head: [-0.36, 0.18, -0.16],
          leftLeg: [0.38, 0, -0.08],
          lKnee: [-0.74, 0, 0],
          rightLeg: [0.9, 0, 0.15],
          rKnee: [-1.25, 0, 0],
          leftArm: [-0.8, 0, -0.78],
          lElbow: [0.7, 0, 0],
          rightArm: [0.94, -0.15, 0.14],
          rElbow: [0.22, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.19,
          pelvis: [1.2, 0.24, 0.72],
          spine: [-0.3, -0.32, -0.44],
          head: [-0.34, 0.18, -0.16],
          leftLeg: [0.36, 0, -0.08],
          lKnee: [-0.72, 0, 0],
          rightLeg: [0.88, 0, 0.14],
          rKnee: [-1.22, 0, 0],
          leftArm: [-0.78, 0, -0.78],
          lElbow: [0.68, 0, 0],
          rightArm: [0.96, -0.16, 0.14],
          rElbow: [0.2, 0, 0],
        },
      },
    ],
  },

  // 3. Dropped onto One Knee (Leg/Gut wounded last stand — left hand clutches wound)
  downed_kneel_shoot: {
    id: "downed_kneel_shoot",
    name: "Downed: One-Knee Shoot",
    category: "locomotion",
    mask: "full",
    duration: 1.6,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.45,
          pelvis: [0.06, -0.18, 0.08],
          spine: [-0.26, 0.16, -0.1],
          head: [0.2, 0.04, 0.06],
          leftLeg: [1.34, 0, -0.06],
          lKnee: [-1.42, 0, 0],
          rightLeg: [-0.08, 0, 0.06],
          rKnee: [-1.52, 0, 0],
          leftArm: [0.46, 0.36, 0.18],
          lElbow: [1.55, 0, 0],
          rightArm: [1.66, -0.08, 0],
          rElbow: [0.2, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.47,
          pelvis: [0.05, -0.18, 0.07],
          spine: [-0.22, 0.15, -0.09],
          head: [0.18, 0.04, 0.05],
          leftLeg: [1.32, 0, -0.06],
          lKnee: [-1.4, 0, 0],
          rightLeg: [-0.08, 0, 0.06],
          rKnee: [-1.5, 0, 0],
          leftArm: [0.48, 0.38, 0.18],
          lElbow: [1.58, 0, 0],
          rightArm: [1.64, -0.08, 0],
          rElbow: [0.22, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.45,
          pelvis: [0.06, -0.18, 0.08],
          spine: [-0.26, 0.16, -0.1],
          head: [0.2, 0.04, 0.06],
          leftLeg: [1.34, 0, -0.06],
          lKnee: [-1.42, 0, 0],
          rightLeg: [-0.08, 0, 0.06],
          rKnee: [-1.52, 0, 0],
          leftArm: [0.46, 0.36, 0.18],
          lElbow: [1.55, 0, 0],
          rightArm: [1.66, -0.08, 0],
          rElbow: [0.2, 0, 0],
        },
      },
    ],
  },

  // 4. Unarmed Wounded Writhe (Lying flat on road clutching ribs/shielding face — no fake gun pose!)
  downed_writhe: {
    id: "downed_writhe",
    name: "Downed: Unarmed Pain Writhe",
    category: "locomotion",
    mask: "full",
    duration: 2.2,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.16,
          pelvis: [1.52, 0, 0.16],
          spine: [-0.14, 0.12, -0.1],
          head: [-0.18, -0.22, 0.12],
          leftLeg: [0.58, 0, -0.14],
          lKnee: [-1.02, 0, 0],
          rightLeg: [0.24, 0, 0.14],
          rKnee: [-0.46, 0, 0],
          leftArm: [0.62, 0.34, -0.18],
          lElbow: [1.45, 0, 0],
          rightArm: [0.58, -0.36, 0.22],
          rElbow: [1.38, 0, 0],
        },
      },
      {
        t: 0.5,
        pose: {
          pelvisY: 0.16,
          pelvis: [1.48, 0, 0.24],
          spine: [-0.24, -0.1, -0.14],
          head: [-0.28, 0.18, -0.08],
          leftLeg: [0.74, 0, -0.16],
          lKnee: [-1.24, 0, 0],
          rightLeg: [0.36, 0, 0.16],
          rKnee: [-0.68, 0, 0],
          leftArm: [0.78, 0.4, -0.1],
          lElbow: [1.55, 0, 0],
          rightArm: [0.74, -0.28, 0.16],
          rElbow: [1.48, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.16,
          pelvis: [1.52, 0, 0.16],
          spine: [-0.14, 0.12, -0.1],
          head: [-0.18, -0.22, 0.12],
          leftLeg: [0.58, 0, -0.14],
          lKnee: [-1.02, 0, 0],
          rightLeg: [0.24, 0, 0.14],
          rKnee: [-0.46, 0, 0],
          leftArm: [0.62, 0.34, -0.18],
          lElbow: [1.45, 0, 0],
          rightArm: [0.58, -0.36, 0.22],
          rElbow: [1.38, 0, 0],
        },
      },
    ],
  },

  // Alias so older Studio references still work cleanly
  downed_sit: {
    id: "downed_sit",
    name: "Downed: Back Shoot (Alias)",
    category: "locomotion",
    mask: "full",
    duration: 1.8,
    loop: true,
    keys: [
      {
        t: 0.0,
        pose: {
          pelvisY: 0.17,
          pelvis: [1.4, 0, 0.06],
          spine: [-0.46, 0, -0.06],
          head: [-0.44, 0, 0],
          leftLeg: [0.74, 0, -0.1],
          lKnee: [-1.18, 0, 0],
          rightLeg: [0.22, 0, 0.12],
          rKnee: [-0.2, 0, 0],
          leftArm: [-1.25, 0, -0.36],
          lElbow: [0.24, 0, 0],
          rightArm: [0.76, 0, 0.04],
          rElbow: [0.16, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.17,
          pelvis: [1.4, 0, 0.06],
          spine: [-0.46, 0, -0.06],
          head: [-0.44, 0, 0],
          leftLeg: [0.74, 0, -0.1],
          lKnee: [-1.18, 0, 0],
          rightLeg: [0.22, 0, 0.12],
          rKnee: [-0.2, 0, 0],
          leftArm: [-1.25, 0, -0.36],
          lElbow: [0.24, 0, 0],
          rightArm: [0.76, 0, 0.04],
          rElbow: [0.16, 0, 0],
        },
      },
    ],
  },

  // Dynamic Collapse Impact Transitions (stumble -> drop -> heavy thud onto asphalt)
  collapse_back: {
    id: "collapse_back",
    name: "Collapse: Fall to Back",
    category: "impact",
    mask: "full",
    duration: 0.56,
    loop: false,
    keys: [
      {
        t: 0.0,
        curve: CURVE_PRESETS.fastIn.pts,
        pose: {
          pelvisY: 0.78,
          pelvisZ: 0.08,
          pelvis: [0.22, 0, 0],
          spine: [0.42, -0.15, 0],
          head: [0.45, 0, 0],
          leftArm: [1.15, 0, -0.55],
          lElbow: [0.55, 0, 0],
          rightArm: [1.05, 0, 0.55],
          rElbow: [0.55, 0, 0],
          leftLeg: [0.4, 0, 0],
          lKnee: [-0.65, 0, 0],
          rightLeg: [0.15, 0, 0],
          rKnee: [-0.45, 0, 0],
        },
      },
      {
        t: 0.55,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.15,
          pelvisZ: 0.34,
          pelvis: [1.54, 0, 0.08],
          spine: [-0.08, 0, 0],
          head: [0.15, 0, 0],
          leftArm: [-0.45, 0, -0.75],
          lElbow: [0.35, 0, 0],
          rightArm: [0.25, 0, 0.75],
          rElbow: [0.35, 0, 0],
          leftLeg: [0.55, 0, -0.12],
          lKnee: [-0.85, 0, 0],
          rightLeg: [0.35, 0, 0.15],
          rKnee: [-0.3, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.17,
          pelvisZ: 0.34,
          pelvis: [1.4, 0, 0.06],
          spine: [-0.46, 0, -0.06],
          head: [-0.44, 0, 0],
          leftLeg: [0.74, 0, -0.1],
          lKnee: [-1.18, 0, 0],
          rightLeg: [0.22, 0, 0.12],
          rKnee: [-0.2, 0, 0],
          leftArm: [-1.25, 0, -0.36],
          lElbow: [0.24, 0, 0],
          rightArm: [0.76, 0, 0.04],
          rElbow: [0.16, 0, 0],
        },
      },
    ],
  },

  collapse_side: {
    id: "collapse_side",
    name: "Collapse: Fall to Side",
    category: "impact",
    mask: "full",
    duration: 0.56,
    loop: false,
    keys: [
      {
        t: 0.0,
        curve: CURVE_PRESETS.fastIn.pts,
        pose: {
          pelvisY: 0.74,
          pelvisX: -0.1,
          pelvis: [0.15, 0.32, 0.32],
          spine: [0.22, 0.25, 0.25],
          head: [0.22, -0.15, 0.18],
          leftArm: [0.65, 0, -0.82],
          lElbow: [0.45, 0, 0],
          rightArm: [0.95, 0, 0.45],
          rElbow: [0.75, 0, 0],
          leftLeg: [0.35, 0, -0.2],
          lKnee: [-0.72, 0, 0],
          rightLeg: [-0.15, 0, 0.22],
          rKnee: [-0.45, 0, 0],
        },
      },
      {
        t: 0.55,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.17,
          pelvisX: -0.22,
          pelvisZ: 0.24,
          pelvis: [1.28, 0.28, 0.92],
          spine: [-0.08, -0.15, -0.12],
          head: [0.05, 0, 0],
          leftArm: [-0.55, 0, -0.92],
          lElbow: [0.55, 0, 0],
          rightArm: [0.45, 0, 0.55],
          rElbow: [0.65, 0, 0],
          leftLeg: [0.32, 0, -0.1],
          lKnee: [-0.65, 0, 0],
          rightLeg: [0.78, 0, 0.18],
          rKnee: [-1.05, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.19,
          pelvisX: -0.22,
          pelvisZ: 0.24,
          pelvis: [1.2, 0.24, 0.72],
          spine: [-0.3, -0.32, -0.44],
          head: [-0.34, 0.18, -0.16],
          leftLeg: [0.36, 0, -0.08],
          lKnee: [-0.72, 0, 0],
          rightLeg: [0.88, 0, 0.14],
          rKnee: [-1.22, 0, 0],
          leftArm: [-0.78, 0, -0.78],
          lElbow: [0.68, 0, 0],
          rightArm: [0.96, -0.16, 0.14],
          rElbow: [0.2, 0, 0],
        },
      },
    ],
  },

  // ==================== REALISTIC 5-KEY BIOMECHANICAL COMBAT ====================
  // Note: +rotY drives Right shoulder forward (-Z); -rotY drives Left shoulder forward (-Z)
  punch_jab: {
    id: "punch_jab",
    name: "Step-In Left Jab",
    category: "combat",
    mask: "full",
    duration: 0.34,
    loop: false,
    damage: 25,
    knockback: 8,
    hitTime: 0.38,
    hitZone: "head",
    impactClip: "impact_head_snap",
    ragdollDelay: 0.2,
    keys: [
      // 0% Guard base
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      // 18% Coil & weight drop onto back leg
      {
        t: 0.18,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.75,
          pelvisZ: 0.05,
          pelvis: [0, 0.12, 0],
          spine: [-0.14, 0.18, 0.04],
          head: [0.06, -0.26, 0],
          leftArm: [0.55, 0, -0.18],
          lElbow: [1.62, 0, 0],
          rightArm: [0.76, -0.22, 0.1],
          rElbow: [1.78, 0, 0],
          leftLeg: [0.22, 0, 0],
          lKnee: [-0.38, 0, 0],
          rightLeg: [-0.12, 0, 0],
          rKnee: [-0.45, 0, 0],
        },
      },
      // 38% Explosive Step-In & Piston Left Jab (Left shoulder drives forward via -rotY!)
      {
        t: 0.38,
        curve: CURVE_PRESETS.overshoot.pts,
        pose: {
          pelvisY: 0.74,
          pelvisZ: -0.22,
          pelvis: [0, -0.34, 0],
          spine: [-0.22, -0.46, -0.08],
          head: [0.1, 0.74, 0.05],
          leftArm: [1.72, 0.18, 0.08],
          lElbow: [0.06, 0, 0],
          rightArm: [0.82, -0.28, 0.08],
          rElbow: [1.85, 0, 0],
          leftLeg: [0.54, 0, 0],
          lKnee: [-0.62, 0, 0],
          rightLeg: [-0.48, 0, 0],
          rKnee: [-0.26, 0, 0],
        },
      },
      // 56% Brief snap hold + shoulder follow-through
      {
        t: 0.56,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.76,
          pelvisZ: -0.18,
          pelvis: [0, -0.3, 0],
          spine: [-0.18, -0.38, -0.05],
          head: [0.08, 0.64, 0],
          leftArm: [1.55, 0.14, 0.05],
          lElbow: [0.35, 0, 0],
          rightArm: [0.78, -0.24, 0.1],
          rElbow: [1.8, 0, 0],
          leftLeg: [0.46, 0, 0],
          lKnee: [-0.54, 0, 0],
          rightLeg: [-0.38, 0, 0],
          rKnee: [-0.3, 0, 0],
        },
      },
      // 100% Crisp guard recovery
      { t: 1.0, pose: GUARD_POSE },
    ],
  },

  punch_cross: {
    id: "punch_cross",
    name: "Power Right Cross",
    category: "combat",
    mask: "full",
    duration: 0.42,
    loop: false,
    damage: 34,
    knockback: 12,
    hitTime: 0.42,
    hitZone: "head",
    impactClip: "impact_stagger_left",
    ragdollDelay: 0.22,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      // 20% Deep Load: Pull right shoulder back (-rotY), drop knees
      {
        t: 0.2,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.73,
          pelvisZ: 0.08,
          pelvis: [0, -0.45, 0],
          spine: [-0.14, -0.38, -0.08],
          head: [0.08, 0.78, 0],
          leftArm: [0.95, 0.12, -0.18],
          lElbow: [1.15, 0, 0],
          rightArm: [0.22, 0, 0.26],
          rElbow: [1.72, 0, 0],
          leftLeg: [0.35, 0, 0],
          lKnee: [-0.52, 0, 0],
          rightLeg: [-0.28, 0, 0],
          rKnee: [-0.54, 0, 0],
        },
      },
      // 42% Kinetic Chain Explosion: Hips & Spine whip +rotY, Right arm launches straight!
      {
        t: 0.42,
        curve: CURVE_PRESETS.overshoot.pts,
        pose: {
          pelvisY: 0.72,
          pelvisZ: -0.28,
          pelvis: [0, 0.56, 0],
          spine: [-0.28, 0.62, 0.12],
          head: [0.16, -1.1, -0.06],
          leftArm: [0.65, 0.28, -0.15],
          lElbow: [1.82, 0, 0],
          rightArm: [1.82, -0.18, -0.08],
          rElbow: [0.05, 0, 0],
          leftLeg: [0.62, 0, 0],
          lKnee: [-0.72, 0, 0],
          rightLeg: [-0.56, 0, 0],
          rKnee: [-0.28, 0, 0],
        },
      },
      // 62% Heavy Follow-Through
      {
        t: 0.62,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.75,
          pelvisZ: -0.22,
          pelvis: [0, 0.48, 0],
          spine: [-0.24, 0.5, 0.08],
          head: [0.12, -0.92, 0],
          leftArm: [0.68, 0.22, -0.14],
          lElbow: [1.75, 0, 0],
          rightArm: [1.58, -0.14, -0.04],
          rElbow: [0.42, 0, 0],
          leftLeg: [0.5, 0, 0],
          lKnee: [-0.58, 0, 0],
          rightLeg: [-0.42, 0, 0],
          rKnee: [-0.34, 0, 0],
        },
      },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },

  punch_hook: {
    id: "punch_hook",
    name: "Arkham Left Hook",
    category: "combat",
    mask: "full",
    duration: 0.44,
    loop: false,
    damage: 38,
    knockback: 15,
    hitTime: 0.46,
    hitZone: "head",
    impactClip: "impact_stagger_left",
    ragdollDelay: 0.22,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      // 22% Slip left & wind-up (+rotY pulls left shoulder back, arm flares out)
      {
        t: 0.22,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisX: -0.08,
          pelvisY: 0.72,
          pelvisZ: 0.04,
          pelvis: [0, 0.44, 0],
          spine: [-0.18, 0.42, 0.14],
          head: [0.08, -0.78, -0.08],
          leftArm: [0.92, -0.25, -0.95],
          lElbow: [1.32, 0, 0],
          rightArm: [0.78, -0.26, 0.1],
          rElbow: [1.82, 0, 0],
          leftLeg: [0.44, 0, 0],
          lKnee: [-0.66, 0, 0],
          rightLeg: [-0.22, 0, 0],
          rKnee: [-0.48, 0, 0],
        },
      },
      // 46% Whip hips & torso sharply (-rotY) sweeping left hook across the jaw!
      {
        t: 0.46,
        curve: CURVE_PRESETS.overshoot.pts,
        pose: {
          pelvisX: 0.06,
          pelvisY: 0.75,
          pelvisZ: -0.24,
          pelvis: [0, -0.62, 0],
          spine: [-0.22, -0.66, -0.14],
          head: [0.1, 1.18, 0.08],
          leftArm: [1.46, 0.58, -0.22],
          lElbow: [1.28, 0, 0],
          rightArm: [0.74, -0.22, 0.16],
          rElbow: [1.78, 0, 0],
          leftLeg: [0.5, 0, 0],
          lKnee: [-0.52, 0, 0],
          rightLeg: [-0.46, 0, 0],
          rKnee: [-0.4, 0, 0],
        },
      },
      // 68% Momentum follow-through past centerline
      {
        t: 0.68,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisX: 0.04,
          pelvisY: 0.77,
          pelvisZ: -0.16,
          pelvis: [0, -0.52, 0],
          spine: [-0.16, -0.52, -0.08],
          head: [0.08, 0.96, 0],
          leftArm: [1.22, 0.68, 0.15],
          lElbow: [1.45, 0, 0],
          rightArm: [0.7, -0.2, 0.14],
          rElbow: [1.72, 0, 0],
          leftLeg: [0.38, 0, 0],
          lKnee: [-0.45, 0, 0],
          rightLeg: [-0.34, 0, 0],
          rKnee: [-0.38, 0, 0],
        },
      },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },

  punch_uppercut: {
    id: "punch_uppercut",
    name: "Sky Rising Uppercut",
    category: "combat",
    mask: "full",
    duration: 0.48,
    loop: false,
    damage: 45,
    knockback: 16,
    hitTime: 0.48,
    hitZone: "head",
    impactClip: "impact_heavy_launch",
    ragdollDelay: 0.18,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      // 24% Deep crouch coil (drop pelvis to 0.62, load right fist down by hip)
      {
        t: 0.24,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisX: 0.06,
          pelvisY: 0.62,
          pelvisZ: -0.04,
          pelvis: [0, -0.46, 0],
          spine: [-0.38, -0.36, -0.18],
          head: [0.22, 0.74, 0.12],
          leftArm: [0.85, 0.25, -0.16],
          lElbow: [1.65, 0, 0],
          rightArm: [-0.38, 0.15, 0.34],
          rElbow: [1.48, 0, 0],
          leftLeg: [0.68, 0, 0],
          lKnee: [-1.05, 0, 0],
          rightLeg: [0.26, 0, 0],
          rKnee: [-0.95, 0, 0],
        },
      },
      // 48% Explosive leg drive upward (pelvis rockets to 0.91, torso whips +rotY, right fist skies!)
      {
        t: 0.48,
        curve: CURVE_PRESETS.overshoot.pts,
        pose: {
          pelvisX: -0.04,
          pelvisY: 0.91,
          pelvisZ: -0.28,
          pelvis: [0.06, 0.54, 0],
          spine: [0.18, 0.56, 0.14],
          head: [-0.14, -1.0, -0.08],
          leftArm: [0.55, 0.22, -0.28],
          lElbow: [1.62, 0, 0],
          rightArm: [2.35, -0.18, -0.12],
          rElbow: [0.92, 0, 0],
          leftLeg: [0.16, 0, 0],
          lKnee: [-0.12, 0, 0],
          rightLeg: [-0.32, 0, 0],
          rKnee: [-0.18, 0, 0],
        },
      },
      // 70% Peak apex hang + controlled drop
      {
        t: 0.7,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.84,
          pelvisZ: -0.18,
          pelvis: [0, 0.36, 0],
          spine: [0.06, 0.38, 0.08],
          head: [-0.04, -0.68, 0],
          leftArm: [0.62, 0.18, -0.18],
          lElbow: [1.58, 0, 0],
          rightArm: [1.85, -0.14, -0.06],
          rElbow: [1.35, 0, 0],
          leftLeg: [0.24, 0, 0],
          lKnee: [-0.34, 0, 0],
          rightLeg: [-0.24, 0, 0],
          rKnee: [-0.32, 0, 0],
        },
      },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },

  kick_front: {
    id: "kick_front",
    name: "Muay Thai Push Kick",
    category: "combat",
    mask: "full",
    duration: 0.48,
    loop: false,
    damage: 40,
    knockback: 18,
    hitTime: 0.44,
    hitZone: "torso",
    impactClip: "impact_gut_fold",
    ragdollDelay: 0.22,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      // 22% High tight knee chamber (weight planted on left leg)
      {
        t: 0.22,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.8,
          pelvisZ: 0.04,
          pelvis: [0, 0.16, 0],
          spine: [0.12, -0.18, 0.06],
          head: [-0.08, 0.02, 0],
          leftLeg: [-0.08, 0, 0],
          lKnee: [-0.24, 0, 0],
          rightLeg: [1.52, 0, 0.08],
          rKnee: [-1.78, 0, 0],
          leftArm: [0.75, 0.15, -0.18],
          lElbow: [1.45, 0, 0],
          rightArm: [0.55, 0, 0.22],
          rElbow: [1.35, 0, 0],
        },
      },
      // 44% Hip Thrust Extension (hips drive forward -0.24, torso leans back +0.38, arm whips down for power!)
      {
        t: 0.44,
        curve: CURVE_PRESETS.overshoot.pts,
        pose: {
          pelvisY: 0.82,
          pelvisZ: -0.24,
          pelvis: [0.14, 0.24, 0],
          spine: [0.38, -0.26, 0.1],
          head: [-0.32, 0.04, 0],
          leftLeg: [-0.22, 0, 0],
          lKnee: [-0.14, 0, 0],
          rightLeg: [1.66, 0, 0.06],
          rKnee: [-0.06, 0, 0],
          leftArm: [0.45, 0.15, -0.35],
          lElbow: [1.25, 0, 0],
          rightArm: [-0.62, 0, 0.36],
          rElbow: [0.55, 0, 0],
        },
      },
      // 68% Crisp Re-chamber (real martial artists retract the knee before setting foot down!)
      {
        t: 0.68,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.8,
          pelvisZ: -0.12,
          pelvis: [0, 0.1, 0],
          spine: [0.12, -0.12, 0.04],
          head: [-0.1, 0, 0],
          leftLeg: [-0.08, 0, 0],
          lKnee: [-0.24, 0, 0],
          rightLeg: [1.22, 0, 0.04],
          rKnee: [-1.52, 0, 0],
          leftArm: [0.68, 0.12, -0.16],
          lElbow: [1.48, 0, 0],
          rightArm: [0.35, 0, 0.18],
          rElbow: [1.28, 0, 0],
        },
      },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },

  knee_strike: {
    id: "knee_strike",
    name: "Flying Muay Thai Knee",
    category: "combat",
    mask: "full",
    duration: 0.46,
    loop: false,
    damage: 44,
    knockback: 16,
    hitTime: 0.44,
    hitZone: "torso",
    impactClip: "impact_gut_fold",
    ragdollDelay: 0.2,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      // 20% Explosive crouch load
      {
        t: 0.2,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.64,
          pelvisZ: 0.06,
          pelvis: [0, -0.22, 0],
          spine: [-0.34, 0.12, 0],
          head: [0.2, 0.1, 0],
          leftLeg: [0.62, 0, 0],
          lKnee: [-1.05, 0, 0],
          rightLeg: [0.45, 0, 0],
          rKnee: [-0.95, 0, 0],
          leftArm: [1.22, 0.2, -0.22],
          lElbow: [0.75, 0, 0],
          rightArm: [1.22, -0.2, 0.22],
          rElbow: [0.75, 0, 0],
        },
      },
      // 44% Airborne Knee Spear (pelvis leaps to 1.06, hands pull down clinch, right knee spears chest!)
      {
        t: 0.44,
        curve: CURVE_PRESETS.overshoot.pts,
        pose: {
          pelvisY: 1.06,
          pelvisZ: -0.34,
          pelvis: [0.22, 0.2, 0],
          spine: [0.26, -0.22, 0.08],
          head: [-0.22, 0.05, 0],
          leftLeg: [-0.45, 0, 0],
          lKnee: [-1.15, 0, 0],
          rightLeg: [1.85, 0, 0.05],
          rKnee: [-2.05, 0, 0],
          leftArm: [-0.38, 0, -0.35],
          lElbow: [1.15, 0, 0],
          rightArm: [-0.48, 0, 0.35],
          rElbow: [1.15, 0, 0],
        },
      },
      // 72% Athletic cushioned landing
      {
        t: 0.72,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.68,
          pelvisZ: -0.18,
          pelvis: [0, -0.15, 0],
          spine: [-0.22, -0.08, 0],
          head: [0.14, 0.2, 0],
          leftLeg: [0.48, 0, 0],
          lKnee: [-0.82, 0, 0],
          rightLeg: [0.22, 0, 0],
          rKnee: [-0.72, 0, 0],
          leftArm: [0.62, 0.12, -0.16],
          lElbow: [1.45, 0, 0],
          rightArm: [0.62, -0.12, 0.16],
          rElbow: [1.45, 0, 0],
        },
      },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },

  kick_roundhouse: {
    id: "kick_roundhouse",
    name: "90° Tactical Side Kick",
    category: "combat",
    mask: "full",
    duration: 0.52,
    loop: false,
    damage: 48,
    knockback: 21,
    hitTime: 0.46,
    hitZone: "torso",
    impactClip: "impact_heavy_launch",
    ragdollDelay: 0.18,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      // 24% Pivot hip 80° (+1.32) & chamber right knee tight to chest
      {
        t: 0.24,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.8,
          pelvisZ: 0.02,
          pelvis: [0, 1.28, 0],
          spine: [0, 0, 0.22],
          head: [0, -1.2, -0.14],
          leftLeg: [0, 0, 0],
          lKnee: [-0.26, 0, 0],
          rightLeg: [0.42, 0, 1.08],
          rKnee: [-1.72, 0, 0],
          leftArm: [0.82, 0, -0.15],
          lElbow: [1.55, 0, 0],
          rightArm: [0.58, 0, 0.35],
          rElbow: [1.42, 0, 0],
        },
      },
      // 46% Full Blade Side Kick! (+0.48 spine lean AWAY for real Bruce Lee counterbalance!)
      {
        t: 0.46,
        curve: CURVE_PRESETS.overshoot.pts,
        pose: {
          pelvisY: 0.81,
          pelvisZ: -0.26,
          pelvis: [0, 1.42, 0],
          spine: [-0.08, -0.1, 0.48],
          head: [0.06, -1.3, -0.34],
          leftLeg: [0, 0, -0.14],
          lKnee: [-0.14, 0, 0],
          rightLeg: [0.16, 0, 1.56],
          rKnee: [-0.05, 0, 0],
          leftArm: [0.85, 0, -0.22],
          lElbow: [1.58, 0, 0],
          rightArm: [0.15, 0, 0.72],
          rElbow: [0.65, 0, 0],
        },
      },
      // 72% Snap re-chamber before stepping down
      {
        t: 0.72,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.79,
          pelvisZ: -0.12,
          pelvis: [0, 0.92, 0],
          spine: [-0.04, 0, 0.18],
          head: [0, -0.86, -0.1],
          leftLeg: [0, 0, 0],
          lKnee: [-0.26, 0, 0],
          rightLeg: [0.35, 0, 0.88],
          rKnee: [-1.45, 0, 0],
          leftArm: [0.75, 0, -0.14],
          lElbow: [1.52, 0, 0],
          rightArm: [0.52, 0, 0.25],
          rElbow: [1.48, 0, 0],
        },
      },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },

  jump_punch: {
    id: "jump_punch",
    name: "Superman Jump Punch",
    category: "combat",
    mask: "upper",
    duration: 0.44,
    loop: false,
    damage: 46,
    knockback: 18,
    hitTime: 0.44,
    hitZone: "head",
    impactClip: "impact_heavy_launch",
    ragdollDelay: 0.18,
    keys: [
      {
        t: 0.0,
        curve: CURVE_PRESETS.fastIn.pts,
        pose: {
          spine: [0.18, -0.45, -0.1],
          head: [-0.12, 0.42, 0],
          leftArm: [1.25, 0, -0.25],
          lElbow: [0.85, 0, 0],
          rightArm: [-0.45, 0, 0.42],
          rElbow: [1.55, 0, 0],
        },
      },
      // 44% Explosive Superman Right Smash (+rotY drives right arm forward!)
      {
        t: 0.44,
        curve: CURVE_PRESETS.overshoot.pts,
        pose: {
          spine: [-0.42, 0.78, 0.14],
          head: [0.28, -0.68, 0],
          leftArm: [-0.68, 0, -0.35],
          lElbow: [0.75, 0, 0],
          rightArm: [2.12, -0.12, -0.05],
          rElbow: [0.05, 0, 0],
        },
      },
      {
        t: 0.68,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          spine: [-0.32, 0.58, 0.08],
          head: [0.18, -0.5, 0],
          leftArm: [-0.35, 0, -0.25],
          lElbow: [0.95, 0, 0],
          rightArm: [1.75, -0.08, 0],
          rElbow: [0.35, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          spine: [-0.1, 0, 0],
          head: [0, 0, 0],
          leftArm: [0.55, 0, -0.15],
          lElbow: [1.2, 0, 0],
          rightArm: [0.65, 0, 0.15],
          rElbow: [1.2, 0, 0],
        },
      },
    ],
  },

  backflip: {
    id: "backflip",
    name: "360° Acrobatic Backflip",
    category: "action",
    mask: "full",
    duration: 0.68,
    loop: false,
    addJumpHop: true,
    keys: [
      {
        t: 0.0,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.6,
          pelvis: [0, 0, 0],
          spine: [-0.28, 0, 0],
          leftLeg: [0.68, 0, 0],
          lKnee: [-1.2, 0, 0],
          rightLeg: [0.68, 0, 0],
          rKnee: [-1.2, 0, 0],
          leftArm: [-0.65, 0, 0],
          lElbow: [0.4, 0, 0],
          rightArm: [-0.65, 0, 0],
          rElbow: [0.4, 0, 0],
        },
      },
      {
        t: 0.45,
        curve: CURVE_PRESETS.linear.pts,
        pose: {
          pelvisY: 1.18,
          pelvis: [3.14, 0, 0],
          spine: [-0.58, 0, 0],
          head: [-0.35, 0, 0],
          leftLeg: [1.45, 0, 0],
          lKnee: [-2.08, 0, 0],
          rightLeg: [1.45, 0, 0],
          rKnee: [-2.08, 0, 0],
          leftArm: [1.25, 0, 0],
          lElbow: [1.65, 0, 0],
          rightArm: [1.25, 0, 0],
          rElbow: [1.65, 0, 0],
        },
      },
      {
        t: 0.84,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.72,
          pelvis: [6.28, 0, 0],
          spine: [-0.22, 0, 0],
          leftLeg: [0.54, 0, 0],
          lKnee: [-0.88, 0, 0],
          rightLeg: [0.54, 0, 0],
          rKnee: [-0.88, 0, 0],
          leftArm: [0.55, 0, -0.28],
          lElbow: [0.65, 0, 0],
          rightArm: [0.55, 0, 0.28],
          rElbow: [0.65, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.84,
          pelvis: [6.28, 0, 0],
          spine: [0, 0, 0],
          leftLeg: [0.05, 0, 0],
          lKnee: [-0.1, 0, 0],
          rightLeg: [-0.05, 0, 0],
          rKnee: [-0.1, 0, 0],
          leftArm: [0.2, 0, 0],
          lElbow: [0.3, 0, 0],
          rightArm: [0.2, 0, 0],
          rElbow: [0.3, 0, 0],
        },
      },
    ],
  },

  pickup_crouch: {
    id: "pickup_crouch",
    name: "Pickup Weapon",
    category: "action",
    mask: "full",
    duration: 0.42,
    loop: false,
    keys: [
      { t: 0.0, pose: { pelvisY: 0.84, spine: [-0.1, 0, 0] } },
      {
        t: 0.48,
        pose: {
          pelvisY: 0.48,
          spine: [-0.68, 0, 0],
          leftLeg: [0.95, 0, 0],
          lKnee: [-1.45, 0, 0],
          rightLeg: [0.65, 0, 0],
          rKnee: [-1.2, 0, 0],
          rightArm: [1.35, 0, 0],
          rElbow: [0.15, 0, 0],
        },
      },
      { t: 1.0, pose: { pelvisY: 0.84, spine: [0, 0, 0] } },
    ],
  },

  // ==================== REALISTIC 5-KEY WHIPLASH IMPACT REACTIONS ====================
  impact_head_snap: {
    id: "impact_head_snap",
    name: "Impact: Whiplash Head Snap",
    category: "impact",
    mask: "full",
    duration: 0.5,
    loop: false,
    keys: [
      {
        t: 0.0,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: { pelvisY: 0.84, pelvisZ: 0, spine: [0, 0, 0], head: [0, 0, 0] },
      },
      // 16% Instant Head Whiplash FIRST (before torso even finishes reacting!)
      {
        t: 0.16,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.81,
          pelvisZ: 0.12,
          pelvis: [0.08, -0.12, 0],
          spine: [0.28, -0.18, 0.08],
          head: [0.92, 0.52, -0.26],
          leftArm: [0.45, 0, -0.32],
          lElbow: [0.85, 0, 0],
          rightArm: [0.35, 0, 0.35],
          rElbow: [0.75, 0, 0],
          leftLeg: [0.18, 0, 0],
          lKnee: [-0.32, 0, 0],
          rightLeg: [-0.12, 0, 0],
          rKnee: [-0.25, 0, 0],
        },
      },
      // 36% Torso arch back + reactive hands flail + stumble step back
      {
        t: 0.36,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.74,
          pelvisZ: 0.28,
          pelvis: [0.16, -0.22, 0],
          spine: [0.52, -0.3, 0.16],
          head: [0.68, 0.35, -0.18],
          leftArm: [1.18, 0.2, -0.58],
          lElbow: [1.15, 0, 0],
          rightArm: [1.08, -0.2, 0.58],
          rElbow: [1.05, 0, 0],
          leftLeg: [0.44, 0, 0],
          lKnee: [-0.62, 0, 0],
          rightLeg: [-0.36, 0, 0],
          rKnee: [-0.48, 0, 0],
        },
      },
      // 66% Catch balance, head shakes down
      {
        t: 0.66,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.78,
          pelvisZ: 0.14,
          pelvis: [0.04, -0.08, 0],
          spine: [-0.14, -0.1, 0.04],
          head: [-0.22, 0.12, 0],
          leftArm: [0.62, 0, -0.22],
          lElbow: [1.28, 0, 0],
          rightArm: [0.58, 0, 0.22],
          rElbow: [1.22, 0, 0],
          leftLeg: [0.24, 0, 0],
          lKnee: [-0.36, 0, 0],
          rightLeg: [-0.18, 0, 0],
          rKnee: [-0.32, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.84,
          pelvisZ: 0,
          pelvis: [0, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          leftArm: [0.15, 0, 0],
          lElbow: [0.35, 0, 0],
          rightArm: [0.15, 0, 0],
          rElbow: [0.35, 0, 0],
          leftLeg: [0, 0, 0],
          lKnee: [-0.1, 0, 0],
          rightLeg: [0, 0, 0],
          rKnee: [-0.1, 0, 0],
        },
      },
    ],
  },

  impact_gut_fold: {
    id: "impact_gut_fold",
    name: "Impact: Solar Plexus Fold",
    category: "impact",
    mask: "full",
    duration: 0.58,
    loop: false,
    keys: [
      {
        t: 0.0,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: { pelvisY: 0.84, pelvisZ: 0, spine: [0, 0, 0] },
      },
      // 18% Midsection caves backward immediately, head & shoulders snap forward!
      {
        t: 0.18,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.72,
          pelvisZ: 0.26,
          pelvis: [-0.16, 0, 0],
          spine: [-0.88, 0, 0],
          head: [-0.28, 0, 0],
          leftArm: [0.52, 0.28, -0.35],
          lElbow: [1.1, 0, 0],
          rightArm: [0.52, -0.28, 0.35],
          rElbow: [1.1, 0, 0],
          leftLeg: [0.42, 0, 0],
          lKnee: [-0.72, 0, 0],
          rightLeg: [0.36, 0, 0],
          rKnee: [-0.68, 0, 0],
        },
      },
      // 40% Deep breathless fold clutching ribs, knees buckle low
      {
        t: 0.4,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.58,
          pelvisZ: 0.34,
          pelvis: [-0.12, 0.08, 0],
          spine: [-1.08, 0.08, 0],
          head: [-0.45, 0, 0],
          leftArm: [0.74, 0.44, 0.26],
          lElbow: [1.62, 0, 0],
          rightArm: [0.74, -0.44, -0.26],
          rElbow: [1.62, 0, 0],
          leftLeg: [0.62, 0, 0],
          lKnee: [-1.04, 0, 0],
          rightLeg: [0.48, 0, 0],
          rKnee: [-0.92, 0, 0],
        },
      },
      // 72% Painful stagger push-up
      {
        t: 0.72,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.72,
          pelvisZ: 0.18,
          pelvis: [-0.04, 0, 0],
          spine: [-0.48, 0, 0],
          head: [-0.18, 0, 0],
          leftArm: [0.48, 0.2, 0.1],
          lElbow: [1.22, 0, 0],
          rightArm: [0.48, -0.2, -0.1],
          rElbow: [1.22, 0, 0],
          leftLeg: [0.34, 0, 0],
          lKnee: [-0.56, 0, 0],
          rightLeg: [0.22, 0, 0],
          rKnee: [-0.45, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.84,
          pelvisZ: 0,
          pelvis: [0, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          leftArm: [0.15, 0, 0],
          lElbow: [0.35, 0, 0],
          rightArm: [0.15, 0, 0],
          rElbow: [0.35, 0, 0],
          leftLeg: [0, 0, 0],
          lKnee: [-0.1, 0, 0],
          rightLeg: [0, 0, 0],
          rKnee: [-0.1, 0, 0],
        },
      },
    ],
  },

  impact_stagger_left: {
    id: "impact_stagger_left",
    name: "Impact: Hook Spin Stagger",
    category: "impact",
    mask: "full",
    duration: 0.52,
    loop: false,
    keys: [
      {
        t: 0.0,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: { pelvisX: 0, pelvisY: 0.84, pelvisZ: 0, spine: [0, 0, 0] },
      },
      // 18% Jaw whips sharply sideways!
      {
        t: 0.18,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisX: -0.12,
          pelvisY: 0.79,
          pelvisZ: 0.14,
          pelvis: [0.06, 0.38, 0.08],
          spine: [0.18, 0.68, 0.24],
          head: [0.25, 0.85, 0.28],
          leftArm: [0.35, 0, -0.68],
          lElbow: [0.52, 0, 0],
          rightArm: [0.85, 0, 0.28],
          rElbow: [1.15, 0, 0],
          leftLeg: [0.22, 0, -0.18],
          lKnee: [-0.42, 0, 0],
          rightLeg: [-0.18, 0, 0.12],
          rKnee: [-0.32, 0, 0],
        },
      },
      // 40% Off-balance wide catch step
      {
        t: 0.4,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisX: -0.22,
          pelvisY: 0.7,
          pelvisZ: 0.28,
          pelvis: [0.1, 0.62, 0.14],
          spine: [0.24, 0.82, 0.36],
          head: [0.22, 0.62, 0.24],
          leftArm: [0.48, 0, -0.92],
          lElbow: [0.45, 0, 0],
          rightArm: [1.12, 0.25, 0.42],
          rElbow: [1.32, 0, 0],
          leftLeg: [0.46, 0, -0.34],
          lKnee: [-0.74, 0, 0],
          rightLeg: [-0.32, 0, 0.22],
          rKnee: [-0.48, 0, 0],
        },
      },
      // 70% Plant foot & twist back to face attacker
      {
        t: 0.7,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisX: -0.1,
          pelvisY: 0.78,
          pelvisZ: 0.12,
          pelvis: [0, 0.24, 0.05],
          spine: [-0.08, 0.28, 0.12],
          head: [0, 0.15, 0.06],
          leftArm: [0.35, 0, -0.35],
          lElbow: [0.85, 0, 0],
          rightArm: [0.55, 0, 0.2],
          rElbow: [1.1, 0, 0],
          leftLeg: [0.22, 0, -0.12],
          lKnee: [-0.35, 0, 0],
          rightLeg: [-0.14, 0, 0.08],
          rKnee: [-0.26, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisX: 0,
          pelvisY: 0.84,
          pelvisZ: 0,
          pelvis: [0, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          leftArm: [0.15, 0, 0],
          lElbow: [0.35, 0, 0],
          rightArm: [0.15, 0, 0],
          rElbow: [0.35, 0, 0],
          leftLeg: [0, 0, 0],
          lKnee: [-0.1, 0, 0],
          rightLeg: [0, 0, 0],
          rKnee: [-0.1, 0, 0],
        },
      },
    ],
  },

  impact_heavy_launch: {
    id: "impact_heavy_launch",
    name: "Impact: Heavy Airborne Launch",
    category: "impact",
    mask: "full",
    duration: 0.62,
    loop: false,
    keys: [
      {
        t: 0.0,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: { pelvisY: 0.84, pelvisZ: 0, spine: [0, 0, 0] },
      },
      // 20% Brutal lift off heels + backward arch
      {
        t: 0.2,
        curve: CURVE_PRESETS.fastOut.pts,
        pose: {
          pelvisY: 0.96,
          pelvisZ: 0.28,
          pelvis: [0.34, -0.22, 0],
          spine: [0.68, -0.32, 0.12],
          head: [0.78, 0.22, -0.14],
          leftArm: [1.48, 0, -0.78],
          lElbow: [0.35, 0, 0],
          rightArm: [1.42, 0, 0.78],
          rElbow: [0.35, 0, 0],
          leftLeg: [0.58, 0, 0],
          lKnee: [-0.62, 0, 0],
          rightLeg: [0.32, 0, 0],
          rKnee: [-0.55, 0, 0],
        },
      },
      // 46% Hard stumble drop
      {
        t: 0.46,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.64,
          pelvisZ: 0.42,
          pelvis: [0.22, -0.32, 0],
          spine: [0.46, -0.26, 0.08],
          head: [0.32, 0.12, 0],
          leftArm: [1.12, 0, -0.68],
          lElbow: [0.68, 0, 0],
          rightArm: [0.95, 0, 0.68],
          rElbow: [0.72, 0, 0],
          leftLeg: [0.64, 0, 0],
          lKnee: [-0.96, 0, 0],
          rightLeg: [-0.46, 0, 0],
          rKnee: [-0.58, 0, 0],
        },
      },
      // 76% Struggle to regain footing
      {
        t: 0.76,
        curve: CURVE_PRESETS.smooth.pts,
        pose: {
          pelvisY: 0.74,
          pelvisZ: 0.2,
          pelvis: [0.05, -0.1, 0],
          spine: [-0.22, -0.1, 0],
          head: [-0.15, 0, 0],
          leftArm: [0.48, 0, -0.26],
          lElbow: [1.05, 0, 0],
          rightArm: [0.48, 0, 0.26],
          rElbow: [1.05, 0, 0],
          leftLeg: [0.34, 0, 0],
          lKnee: [-0.52, 0, 0],
          rightLeg: [-0.22, 0, 0],
          rKnee: [-0.36, 0, 0],
        },
      },
      {
        t: 1.0,
        pose: {
          pelvisY: 0.84,
          pelvisZ: 0,
          pelvis: [0, 0, 0],
          spine: [0, 0, 0],
          head: [0, 0, 0],
          leftArm: [0.15, 0, 0],
          lElbow: [0.35, 0, 0],
          rightArm: [0.15, 0, 0],
          rElbow: [0.35, 0, 0],
          leftLeg: [0, 0, 0],
          lKnee: [-0.1, 0, 0],
          rightLeg: [0, 0, 0],
          rKnee: [-0.1, 0, 0],
        },
      },
    ],
  },
  // ==================== KNOCKDOWN, GET-UP & DESPERATION GROUND ATTACK ====================
  getup_back: {
    id: 'getup_back', name: 'Get Up From Ground', category: 'action', mask: 'full', duration: 1.05, loop: false,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.smooth.pts, pose: { pelvisY: 0.17, pelvis: [1.45, 0, 0.05], spine: [-0.25, 0, 0], head: [-0.35, 0, 0], leftLeg: [0.55, 0, -0.10], lKnee: [-0.95, 0, 0], rightLeg: [0.30, 0, 0.10], rKnee: [-0.45, 0, 0], leftArm: [-1.15, 0, -0.35], lElbow: [0.35, 0, 0], rightArm: [-1.15, 0, 0.35], rElbow: [0.35, 0, 0] } },
      { t: 0.38, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.36, pelvis: [0.55, 0.15, 0], spine: [-0.62, -0.12, 0], head: [0.22, 0, 0], leftLeg: [1.35, 0, -0.08], lKnee: [-1.75, 0, 0], rightLeg: [0.95, 0, 0.08], rKnee: [-1.45, 0, 0], leftArm: [0.95, 0, -0.25], lElbow: [0.25, 0, 0], rightArm: [0.75, 0, 0.35], rElbow: [0.65, 0, 0] } },
      { t: 0.72, curve: CURVE_PRESETS.smooth.pts, pose: { pelvisY: 0.62, pelvis: [0.05, -0.10, 0], spine: [-0.38, 0.06, 0], head: [0.20, 0, 0], leftLeg: [0.92, 0, 0], lKnee: [-1.22, 0, 0], rightLeg: [0.45, 0, 0], rKnee: [-0.95, 0, 0], leftArm: [0.68, 0.15, -0.15], lElbow: [1.35, 0, 0], rightArm: [0.62, -0.15, 0.15], rElbow: [1.45, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  getup_front: {
    id: 'getup_front', name: 'Get Up From Stomach', category: 'action', mask: 'full', duration: 1.10, loop: false,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.smooth.pts, pose: { pelvisY: 0.17, pelvis: [-1.45, 0, 0], spine: [0.18, 0, 0], head: [0.42, 0.25, 0], leftLeg: [-0.12, 0, -0.08], lKnee: [-0.22, 0, 0], rightLeg: [-0.15, 0, 0.08], rKnee: [-0.30, 0, 0], leftArm: [1.65, 0.15, -0.45], lElbow: [1.45, 0, 0], rightArm: [1.65, -0.15, 0.45], rElbow: [1.45, 0, 0] } },
      { t: 0.36, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.44, pelvis: [-0.88, 0, 0], spine: [0.32, 0, 0], head: [0.35, 0, 0], leftLeg: [0.65, 0, -0.10], lKnee: [-1.45, 0, 0], rightLeg: [0.95, 0, 0.10], rKnee: [-1.62, 0, 0], leftArm: [1.32, 0, -0.18], lElbow: [0.18, 0, 0], rightArm: [1.32, 0, 0.18], rElbow: [0.18, 0, 0] } },
      { t: 0.72, curve: CURVE_PRESETS.smooth.pts, pose: { pelvisY: 0.64, pelvis: [-0.12, -0.12, 0], spine: [-0.32, 0.08, 0], head: [0.22, 0, 0], leftLeg: [0.85, 0, 0], lKnee: [-1.18, 0, 0], rightLeg: [0.36, 0, 0], rKnee: [-0.82, 0, 0], leftArm: [0.65, 0.14, -0.14], lElbow: [1.35, 0, 0], rightArm: [0.60, -0.14, 0.14], rElbow: [1.45, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  downed_kick: {
    id: 'downed_kick', name: 'Downed: Desperation Ground Kick', category: 'combat', mask: 'full', duration: 0.52, loop: false,
    damage: 11, knockback: 6, hitTime: 0.45,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.18, pelvis: [1.38, 0, 0.05], spine: [-0.45, 0, 0], head: [-0.42, 0, 0], leftLeg: [0.70, 0, -0.10], lKnee: [-1.25, 0, 0], rightLeg: [1.25, 0, 0.10], rKnee: [-1.65, 0, 0], leftArm: [-1.25, 0, -0.35], lElbow: [0.25, 0, 0], rightArm: [-1.20, 0, 0.35], rElbow: [0.35, 0, 0] } },
      { t: 0.45, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.22, pelvis: [1.46, 0.18, 0.06], spine: [-0.36, -0.18, 0], head: [-0.35, 0, 0], leftLeg: [0.65, 0, -0.12], lKnee: [-1.18, 0, 0], rightLeg: [1.72, 0, 0.08], rKnee: [-0.08, 0, 0], leftArm: [-1.32, 0, -0.40], lElbow: [0.20, 0, 0], rightArm: [-1.25, 0, 0.40], rElbow: [0.25, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.17, pelvis: [1.42, 0, 0.08], spine: [-0.28, 0, 0], head: [-0.28, 0, 0], leftLeg: [0.64, 0, -0.12], lKnee: [-1.12, 0, 0], rightLeg: [0.32, 0, 0.14], rKnee: [-0.52, 0, 0], leftArm: [0.65, 0.35, -0.18], lElbow: [1.45, 0, 0], rightArm: [0.65, -0.35, 0.18], rElbow: [1.45, 0, 0] } },
    ],
  },
  elbow_smash: {
    id: 'elbow_smash', name: 'Free-Flow Spin Elbow', category: 'combat', mask: 'full', duration: 0.40, loop: false,
    damage: 36, knockback: 14, hitTime: 0.44, hitZone: 'head', impactClip: 'impact_stagger_left', ragdollDelay: 0.18,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      { t: 0.20, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.74, pelvisZ: 0.04, pelvis: [0, -0.58, 0], spine: [-0.16, -0.52, -0.12], head: [0.06, 0.95, 0], leftArm: [0.82, 0.22, -0.25], lElbow: [1.45, 0, 0], rightArm: [1.35, -0.35, 0.95], rElbow: [2.15, 0, 0], leftLeg: [0.42, 0, 0], lKnee: [-0.58, 0, 0], rightLeg: [-0.22, 0, 0], rKnee: [-0.45, 0, 0] } },
      { t: 0.44, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.76, pelvisZ: -0.28, pelvis: [0, 0.72, 0], spine: [-0.24, 0.78, 0.16], head: [0.10, -1.35, -0.08], leftArm: [0.55, 0.25, -0.35], lElbow: [1.65, 0, 0], rightArm: [1.58, -0.68, 0.28], rElbow: [2.25, 0, 0], leftLeg: [0.58, 0, 0], lKnee: [-0.62, 0, 0], rightLeg: [-0.52, 0, 0], rKnee: [-0.32, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },

  // ==================== 3 BRUTAL PAIRED FINISHER MOVES (ATTACKER + VICTIM) ====================
  // FINISHER 1: CURB HEAD STOMP (Used on Downed / Knocked-Down enemies -> Crushes Skull!)
  finisher_head_stomp: {
    id: 'finisher_head_stomp', name: 'Finisher: Brutal Head Stomp', category: 'combat', mask: 'full', duration: 0.95, loop: false,
    hitTime: 0.56,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      { t: 0.36, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.98, pelvisZ: -0.10, pelvis: [0.12, 0.22, 0], spine: [0.22, -0.20, 0.08], head: [-0.35, 0, 0], leftLeg: [-0.15, 0, -0.08], lKnee: [-0.32, 0, 0], rightLeg: [1.78, 0, 0.14], rKnee: [-1.85, 0, 0], leftArm: [0.95, 0, -0.58], lElbow: [0.85, 0, 0], rightArm: [0.85, 0, 0.62], rElbow: [0.85, 0, 0] } },
      { t: 0.56, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.72, pelvisZ: -0.24, pelvis: [-0.16, 0.12, 0], spine: [-0.46, 0.18, -0.06], head: [-0.30, 0, 0], leftLeg: [0.42, 0, -0.10], lKnee: [-0.78, 0, 0], rightLeg: [0.62, 0, 0.06], rKnee: [-0.14, 0, 0], leftArm: [-0.35, 0, -0.45], lElbow: [0.75, 0, 0], rightArm: [-0.45, 0, 0.45], rElbow: [0.75, 0, 0] } },
      { t: 0.78, curve: CURVE_PRESETS.smooth.pts, pose: { pelvisY: 0.76, pelvisZ: -0.18, pelvis: [-0.08, 0.06, 0], spine: [-0.32, 0.08, 0], head: [-0.25, 0, 0], leftLeg: [0.32, 0, -0.08], lKnee: [-0.55, 0, 0], rightLeg: [0.42, 0, 0.06], rKnee: [-0.32, 0, 0], leftArm: [0.25, 0, -0.22], lElbow: [0.85, 0, 0], rightArm: [0.25, 0, 0.22], rElbow: [0.85, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  victim_head_stomp: {
    id: 'victim_head_stomp', name: 'Victim: Head Stomp Crunch', category: 'impact', mask: 'full', duration: 0.95, loop: false,
    keys: [
      { t: 0.0, pose: { pelvisY: 0.17, pelvis: [1.46, 0, 0.05], spine: [-0.26, 0, 0], head: [-0.38, 0, 0], leftLeg: [0.58, 0, -0.12], lKnee: [-0.95, 0, 0], rightLeg: [0.35, 0, 0.12], rKnee: [-0.55, 0, 0], leftArm: [1.15, 0.35, -0.25], lElbow: [1.25, 0, 0], rightArm: [1.15, -0.35, 0.25], rElbow: [1.25, 0, 0] } },
      { t: 0.50, pose: { pelvisY: 0.17, pelvis: [1.48, 0, 0.06], spine: [-0.32, 0, 0], head: [-0.45, 0, 0], leftLeg: [0.68, 0, -0.14], lKnee: [-1.10, 0, 0], rightLeg: [0.42, 0, 0.14], rKnee: [-0.68, 0, 0], leftArm: [1.35, 0.25, -0.35], lElbow: [0.95, 0, 0], rightArm: [1.35, -0.25, 0.35], rElbow: [0.95, 0, 0] } },
      { t: 0.62, pose: { pelvisY: 0.14, pelvis: [1.58, 0, 0], spine: [0.18, 0, 0], head: [0.55, 0.35, 0], leftLeg: [0.22, 0, -0.22], lKnee: [-0.35, 0, 0], rightLeg: [0.15, 0, 0.22], rKnee: [-0.25, 0, 0], leftArm: [-0.35, 0, -0.95], lElbow: [0.25, 0, 0], rightArm: [-0.35, 0, 0.95], rElbow: [0.25, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.14, pelvis: [1.58, 0, 0], spine: [0.10, 0, 0], head: [0.45, 0.35, 0], leftLeg: [0.15, 0, -0.22], lKnee: [-0.20, 0, 0], rightLeg: [0.10, 0, 0.22], rKnee: [-0.15, 0, 0], leftArm: [-0.45, 0, -1.05], lElbow: [0.20, 0, 0], rightArm: [-0.45, 0, 1.05], rElbow: [0.20, 0, 0] } },
    ],
  },

  // FINISHER 2: BRUTAL KNEE-TO-NECK RIP (Standing Grab -> Knee -> Violent Decapitation Snap!)
  finisher_neck_rip: {
    id: 'finisher_neck_rip', name: 'Finisher: Knee & Neck Rip', category: 'combat', mask: 'full', duration: 1.08, loop: false,
    hitTime: 0.68,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastOut.pts, pose: GUARD_POSE },
      // 24% Clinch grab & brutal knee into ribs
      { t: 0.28, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.86, pelvisZ: -0.22, pelvis: [0.12, 0.16, 0], spine: [0.14, -0.14, 0], head: [-0.08, 0, 0], leftLeg: [-0.12, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [1.72, 0, 0.04], rKnee: [-1.95, 0, 0], leftArm: [1.55, 0.22, -0.15], lElbow: [0.45, 0, 0], rightArm: [1.55, -0.22, 0.15], rElbow: [0.45, 0, 0] } },
      // 50% Lock both hands firmly around victim's head
      { t: 0.50, curve: CURVE_PRESETS.fastIn.pts, pose: { pelvisY: 0.78, pelvisZ: -0.24, pelvis: [0, -0.35, 0], spine: [-0.22, -0.38, -0.10], head: [0.12, 0.55, 0], leftArm: [1.62, 0.35, -0.12], lElbow: [0.52, 0, 0], rightArm: [1.62, -0.35, 0.12], rElbow: [0.52, 0, 0], leftLeg: [0.38, 0, 0], lKnee: [-0.52, 0, 0], rightLeg: [-0.28, 0, 0], rKnee: [-0.42, 0, 0] } },
      // 68% EXPLOSIVE TORQUE SNAP (Decapitation triggers!)
      { t: 0.68, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.82, pelvisZ: -0.28, pelvis: [0, 0.78, 0], spine: [-0.14, 0.82, 0.18], head: [0.06, -1.25, 0], leftArm: [1.85, 0.65, -0.35], lElbow: [0.25, 0, 0], rightArm: [1.45, -0.78, 0.52], rElbow: [0.65, 0, 0], leftLeg: [0.52, 0, 0], lKnee: [-0.55, 0, 0], rightLeg: [-0.46, 0, 0], rKnee: [-0.30, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  victim_neck_rip: {
    id: 'victim_neck_rip', name: 'Victim: Knee & Neck Rip', category: 'impact', mask: 'full', duration: 1.08, loop: false,
    keys: [
      { t: 0.0, pose: { pelvisY: 0.80, spine: [-0.10, 0, 0], head: [0, 0, 0] } },
      { t: 0.28, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.66, pelvisZ: 0.14, pelvis: [-0.12, 0, 0], spine: [-0.88, 0, 0], head: [-0.35, 0, 0], leftArm: [0.75, 0.35, 0.18], lElbow: [1.55, 0, 0], rightArm: [0.75, -0.35, -0.18], rElbow: [1.55, 0, 0], leftLeg: [0.48, 0, 0], lKnee: [-0.88, 0, 0], rightLeg: [0.40, 0, 0], rKnee: [-0.82, 0, 0] } },
      { t: 0.50, pose: { pelvisY: 0.72, pelvisZ: 0.08, pelvis: [-0.06, 0.15, 0], spine: [-0.42, 0.22, 0.08], head: [-0.12, 0.45, 0.15], leftArm: [1.22, 0.28, -0.18], lElbow: [1.35, 0, 0], rightArm: [1.22, -0.28, 0.18], rElbow: [1.35, 0, 0], leftLeg: [0.35, 0, 0], lKnee: [-0.62, 0, 0], rightLeg: [0.22, 0, 0], rKnee: [-0.52, 0, 0] } },
      { t: 0.68, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.82, pelvisZ: 0.24, pelvis: [0.22, -0.58, -0.15], spine: [0.55, -0.78, -0.28], head: [0.75, -1.55, -0.55], leftArm: [1.35, 0, -0.82], lElbow: [0.35, 0, 0], rightArm: [1.35, 0, 0.82], rElbow: [0.35, 0, 0], leftLeg: [0.42, 0, 0], lKnee: [-0.55, 0, 0], rightLeg: [-0.32, 0, 0], rKnee: [-0.42, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.64, pelvisZ: 0.36, pelvis: [0.35, -0.68, -0.18], spine: [0.65, -0.82, -0.28], head: [0.85, -1.55, -0.55], leftArm: [1.15, 0, -0.85], lElbow: [0.45, 0, 0], rightArm: [1.15, 0, 0.85], rElbow: [0.45, 0, 0] } },
    ],
  },

  // FINISHER 3: GUT RIPPER (Heavy Solar-Plexus Drive -> Brutal Rip -> Torso Bisection + Intestines!)
  finisher_gut_rip: {
    id: 'finisher_gut_rip', name: 'Finisher: Brutal Gut Ripper', category: 'combat', mask: 'full', duration: 1.05, loop: false,
    hitTime: 0.54,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastIn.pts, pose: GUARD_POSE },
      { t: 0.24, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.64, pelvisZ: 0.08, pelvis: [0, -0.55, 0], spine: [-0.34, -0.45, -0.14], head: [0.18, 0.88, 0], leftArm: [0.85, 0.22, -0.15], lElbow: [1.55, 0, 0], rightArm: [-0.45, 0.12, 0.38], rElbow: [1.35, 0, 0], leftLeg: [0.68, 0, 0], lKnee: [-1.05, 0, 0], rightLeg: [0.28, 0, 0], rKnee: [-0.92, 0, 0] } },
      // 46% Deep punch impale into gut
      { t: 0.46, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.72, pelvisZ: -0.34, pelvis: [0, 0.56, 0], spine: [-0.34, 0.62, 0.12], head: [0.18, -1.05, 0], leftArm: [0.65, 0.25, -0.22], lElbow: [1.65, 0, 0], rightArm: [1.62, -0.15, -0.06], rElbow: [0.06, 0, 0], leftLeg: [0.66, 0, 0], lKnee: [-0.78, 0, 0], rightLeg: [-0.58, 0, 0], rKnee: [-0.28, 0, 0] } },
      // 66% Violent upward rip-out (spills intestines & bisects torso!)
      { t: 0.66, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.88, pelvisZ: -0.18, pelvis: [0.08, -0.48, 0], spine: [0.22, -0.54, -0.16], head: [-0.14, 0.92, 0], leftArm: [0.45, 0.15, -0.38], lElbow: [1.35, 0, 0], rightArm: [2.25, 0.28, 0.62], rElbow: [1.22, 0, 0], leftLeg: [0.22, 0, 0], lKnee: [-0.24, 0, 0], rightLeg: [-0.28, 0, 0], rKnee: [-0.22, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  victim_gut_rip: {
    id: 'victim_gut_rip', name: 'Victim: Gut Rip Rupture', category: 'impact', mask: 'full', duration: 1.05, loop: false,
    keys: [
      { t: 0.0, pose: { pelvisY: 0.82, spine: [-0.08, 0, 0], head: [0, 0, 0] } },
      { t: 0.44, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.66, pelvisZ: 0.22, pelvis: [-0.18, 0, 0], spine: [-1.05, 0, 0], head: [-0.42, 0, 0], leftArm: [0.75, 0.42, 0.22], lElbow: [1.58, 0, 0], rightArm: [0.75, -0.42, -0.22], rElbow: [1.58, 0, 0], leftLeg: [0.56, 0, 0], lKnee: [-0.95, 0, 0], rightLeg: [0.46, 0, 0], rKnee: [-0.88, 0, 0] } },
      { t: 0.66, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.96, pelvisZ: 0.40, pelvis: [0.38, -0.25, 0], spine: [0.78, -0.32, 0.15], head: [0.85, 0.25, -0.18], leftArm: [1.55, 0, -0.88], lElbow: [0.30, 0, 0], rightArm: [1.55, 0, 0.88], rElbow: [0.30, 0, 0], leftLeg: [0.55, 0, 0], lKnee: [-0.55, 0, 0], rightLeg: [0.25, 0, 0], rKnee: [-0.45, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.72, pelvisZ: 0.48, pelvis: [0.42, -0.30, 0], spine: [0.82, -0.35, 0.15], head: [0.85, 0.25, -0.18], leftArm: [1.45, 0, -0.92], lElbow: [0.30, 0, 0], rightArm: [1.45, 0, 0.92], rElbow: [0.30, 0, 0] } },
    ],
  },
  // FINISHER 4: MARTIAL ARTS ARM JOINT SNAP (Dislocates & snaps elbow bone!)
  finisher_arm_snap: {
    id: 'finisher_arm_snap', name: 'Finisher: Arm Joint Snap', category: 'combat', mask: 'full', duration: 1.0, loop: false,
    hitTime: 0.62,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastOut.pts, pose: GUARD_POSE },
      { t: 0.30, curve: CURVE_PRESETS.fastIn.pts, pose: { pelvisY: 0.78, pelvisZ: -0.20, pelvis: [0, 0.35, 0], spine: [-0.18, 0.40, 0.08], head: [0.08, -0.65, 0], leftArm: [1.45, 0.22, -0.18], lElbow: [0.65, 0, 0], rightArm: [1.35, -0.25, 0.25], rElbow: [0.95, 0, 0], leftLeg: [0.42, 0, 0], lKnee: [-0.52, 0, 0], rightLeg: [-0.30, 0, 0], rKnee: [-0.35, 0, 0] } },
      { t: 0.62, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.72, pelvisZ: -0.28, pelvis: [0, -0.68, 0], spine: [-0.26, -0.72, -0.16], head: [0.10, 1.15, 0], leftArm: [1.65, 0.55, -0.25], lElbow: [0.35, 0, 0], rightArm: [1.55, -0.65, 0.45], rElbow: [1.85, 0, 0], leftLeg: [0.58, 0, 0], lKnee: [-0.68, 0, 0], rightLeg: [-0.46, 0, 0], rKnee: [-0.30, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  victim_arm_snap: {
    id: 'victim_arm_snap', name: 'Victim: Arm Joint Snap', category: 'impact', mask: 'full', duration: 1.0, loop: false,
    keys: [
      { t: 0.0, pose: { pelvisY: 0.82, spine: [-0.08, 0, 0] } },
      { t: 0.30, pose: { pelvisY: 0.78, pelvisZ: 0.05, pelvis: [0, -0.35, 0], spine: [-0.22, -0.45, -0.14], head: [0.12, 0.55, 0], rightArm: [1.45, -0.35, 0.35], rElbow: [0.12, 0, 0], leftArm: [0.65, 0.22, -0.25], lElbow: [1.25, 0, 0] } },
      { t: 0.62, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.64, pelvisZ: 0.24, pelvis: [0.16, 0.68, 0.22], spine: [0.38, 0.72, 0.42], head: [0.55, 0.45, 0.35], rightArm: [1.95, 0.45, 1.35], rElbow: [-0.45, 0, 0], leftArm: [1.15, 0, -0.65], lElbow: [0.65, 0, 0], leftLeg: [0.52, 0, 0], lKnee: [-0.85, 0, 0], rightLeg: [-0.28, 0, 0], rKnee: [-0.55, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.54, pelvisZ: 0.35, pelvis: [0.25, 0.75, 0.28], spine: [0.42, 0.75, 0.45], head: [0.55, 0.45, 0.35], rightArm: [1.85, 0.45, 1.35], rElbow: [-0.45, 0, 0] } },
    ],
  },

  // FINISHER 5: SPINE BREAKER KNEE SLAM (Lifts & slams victim onto raised knee -> Rib/Spine Crunch!)
  finisher_spine_breaker: {
    id: 'finisher_spine_breaker', name: 'Finisher: Knee Spine Breaker', category: 'combat', mask: 'full', duration: 1.12, loop: false,
    hitTime: 0.64,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastOut.pts, pose: GUARD_POSE },
      { t: 0.34, curve: CURVE_PRESETS.fastIn.pts, pose: { pelvisY: 0.68, pelvisZ: -0.22, pelvis: [-0.14, 0, 0], spine: [-0.28, 0, 0], head: [0.18, 0, 0], leftArm: [1.95, 0.15, -0.28], lElbow: [0.45, 0, 0], rightArm: [1.95, -0.15, 0.28], rElbow: [0.45, 0, 0], leftLeg: [0.58, 0, 0], lKnee: [-0.95, 0, 0], rightLeg: [0.48, 0, 0], rKnee: [-0.85, 0, 0] } },
      { t: 0.64, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.74, pelvisZ: -0.26, pelvis: [0.12, 0.10, 0], spine: [-0.24, -0.08, 0], head: [-0.12, 0, 0], leftArm: [0.75, 0.22, -0.32], lElbow: [1.25, 0, 0], rightArm: [0.75, -0.22, 0.32], rElbow: [1.25, 0, 0], leftLeg: [-0.15, 0, -0.08], lKnee: [-0.35, 0, 0], rightLeg: [1.68, 0, 0.06], rKnee: [-1.72, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  victim_spine_breaker: {
    id: 'victim_spine_breaker', name: 'Victim: Spine Breaker Crunch', category: 'impact', mask: 'full', duration: 1.12, loop: false,
    keys: [
      { t: 0.0, pose: { pelvisY: 0.82, spine: [-0.08, 0, 0] } },
      { t: 0.34, curve: CURVE_PRESETS.smooth.pts, pose: { pelvisY: 1.38, pelvisZ: -0.06, pelvis: [1.32, 0, 0], spine: [0.22, 0, 0], head: [0.35, 0, 0], leftArm: [1.45, 0, -0.82], lElbow: [0.45, 0, 0], rightArm: [1.45, 0, 0.82], rElbow: [0.45, 0, 0], leftLeg: [0.45, 0, -0.15], lKnee: [-0.75, 0, 0], rightLeg: [0.35, 0, 0.15], rKnee: [-0.65, 0, 0] } },
      { t: 0.64, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.76, pelvisZ: 0.04, pelvis: [1.52, 0, 0], spine: [0.95, 0, 0], head: [0.85, 0, 0], leftArm: [1.65, 0, -1.05], lElbow: [0.22, 0, 0], rightArm: [1.65, 0, 1.05], rElbow: [0.22, 0, 0], leftLeg: [-0.45, 0, -0.20], lKnee: [-0.25, 0, 0], rightLeg: [-0.45, 0, 0.20], rKnee: [-0.25, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.22, pelvisZ: 0.18, pelvis: [1.56, 0, 0], spine: [0.75, 0, 0], head: [0.65, 0, 0], leftArm: [0.45, 0, -1.0], lElbow: [0.3, 0, 0], rightArm: [0.45, 0, 1.0], rElbow: [0.3, 0, 0] } },
    ],
  },

  // FINISHER 6: GROUND-AND-POUND PUMMEL (Downed Enemy -> 3 Brutal Hammer Fists!)
  finisher_ground_pummel: {
    id: 'finisher_ground_pummel', name: 'Finisher: Ground & Pound', category: 'combat', mask: 'full', duration: 1.05, loop: false,
    hitTime: 0.72,
    keys: [
      { t: 0.0, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.48, pelvisZ: -0.14, spine: [-0.55, 0, 0], head: [-0.25, 0, 0], leftLeg: [1.15, 0, -0.18], lKnee: [-1.62, 0, 0], rightLeg: [1.15, 0, 0.18], rKnee: [-1.62, 0, 0], leftArm: [1.45, 0, -0.35], lElbow: [1.45, 0, 0], rightArm: [2.25, -0.15, 0.35], rElbow: [1.15, 0, 0] } },
      { t: 0.26, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.44, pelvisZ: -0.22, spine: [-0.78, 0.38, 0], head: [-0.22, -0.25, 0], leftLeg: [1.20, 0, -0.18], lKnee: [-1.68, 0, 0], rightLeg: [1.20, 0, 0.18], rKnee: [-1.68, 0, 0], leftArm: [2.15, 0.15, -0.32], lElbow: [1.15, 0, 0], rightArm: [0.85, -0.22, 0.08], rElbow: [0.22, 0, 0] } },
      { t: 0.48, curve: CURVE_PRESETS.fastOut.pts, pose: { pelvisY: 0.44, pelvisZ: -0.22, spine: [-0.78, -0.38, 0], head: [-0.22, 0.25, 0], leftLeg: [1.20, 0, -0.18], lKnee: [-1.68, 0, 0], rightLeg: [1.20, 0, 0.18], rKnee: [-1.68, 0, 0], leftArm: [0.85, 0.22, -0.08], lElbow: [0.22, 0, 0], rightArm: [2.35, -0.15, 0.38], rElbow: [1.05, 0, 0] } },
      { t: 0.72, curve: CURVE_PRESETS.overshoot.pts, pose: { pelvisY: 0.42, pelvisZ: -0.26, spine: [-0.88, 0.46, 0], head: [-0.24, -0.32, 0], leftLeg: [1.24, 0, -0.20], lKnee: [-1.72, 0, 0], rightLeg: [1.24, 0, 0.20], rKnee: [-1.72, 0, 0], leftArm: [0.55, 0.28, -0.35], lElbow: [1.45, 0, 0], rightArm: [0.78, -0.25, 0.05], rElbow: [0.10, 0, 0] } },
      { t: 1.0, pose: GUARD_POSE },
    ],
  },
  victim_ground_pummel: {
    id: 'victim_ground_pummel', name: 'Victim: Ground & Pound', category: 'impact', mask: 'full', duration: 1.05, loop: false,
    keys: [
      { t: 0.0, pose: { pelvisY: 0.17, pelvis: [1.48, 0, 0.04], spine: [-0.15, 0, 0], head: [-0.20, 0, 0], leftArm: [1.25, 0.35, -0.22], lElbow: [1.35, 0, 0], rightArm: [1.25, -0.35, 0.22], rElbow: [1.35, 0, 0], leftLeg: [0.55, 0, -0.15], lKnee: [-0.85, 0, 0], rightLeg: [0.45, 0, 0.15], rKnee: [-0.75, 0, 0] } },
      { t: 0.28, pose: { pelvisY: 0.15, pelvis: [1.54, 0, 0], spine: [0.06, 0, 0], head: [0.42, -0.55, 0], leftArm: [0.65, 0, -0.82], lElbow: [0.55, 0, 0], rightArm: [0.85, 0, 0.65], rElbow: [0.75, 0, 0] } },
      { t: 0.50, pose: { pelvisY: 0.15, pelvis: [1.54, 0, 0], spine: [0.08, 0, 0], head: [0.45, 0.55, 0], leftArm: [0.85, 0, -0.65], lElbow: [0.75, 0, 0], rightArm: [0.45, 0, 0.88], rElbow: [0.45, 0, 0] } },
      { t: 0.74, pose: { pelvisY: 0.14, pelvis: [1.58, 0, 0], spine: [0.16, 0, 0], head: [0.62, -0.42, 0], leftArm: [-0.35, 0, -1.05], lElbow: [0.22, 0, 0], rightArm: [-0.35, 0, 1.05], rElbow: [0.22, 0, 0] } },
      { t: 1.0, pose: { pelvisY: 0.14, pelvis: [1.58, 0, 0], spine: [0.12, 0, 0], head: [0.58, -0.42, 0], leftArm: [-0.45, 0, -1.08], lElbow: [0.20, 0, 0], rightArm: [-0.45, 0, 1.08], rElbow: [0.20, 0, 0] } },
    ],
  },
};


// const LEGACY_STORAGE_KEY = "openworld_custom_anims_v2";

Object.assign(DEFAULT_CLIPS, buildPremiumClips(CURVE_PRESETS, GUARD_POSE));
{
  const up = buildHandUpgrades(CURVE_PRESETS, GUARD_POSE);
  for (const id in up) if (DEFAULT_CLIPS[id]) DEFAULT_CLIPS[id] = { ...DEFAULT_CLIPS[id], ...up[id] };
}
Object.assign(DEFAULT_CLIPS, buildSwordClips(CURVE_PRESETS, GUARD_POSE));
Object.assign(DEFAULT_CLIPS, buildComboMoves(CURVE_PRESETS, GUARD_POSE));
Object.assign(DEFAULT_CLIPS, buildLocomotionClips(CURVE_PRESETS, GUARD_POSE, DEFAULT_CLIPS));
Object.assign(DEFAULT_CLIPS, buildParkourClips(CURVE_PRESETS));

const STORAGE_KEY = "openworld_custom_anims_v8";
const LEGACY_KEYS = [
  "openworld_custom_anims_v7",
  "openworld_custom_anims_v6",
  "openworld_custom_anims_v5",
  "openworld_custom_anims_v4",
  "openworld_custom_anims_v3",
  "openworld_custom_anims_v2",
];
const BINDINGS_KEY = "openworld_anim_bindings_v4";
const LEGACY_BINDINGS_KEY = "openworld_anim_bindings_v3";

class AnimationLibrary {
  constructor() {
    this.clips = {};
    Object.entries(DEFAULT_CLIPS).forEach(([k, v]) => {
      this.clips[k] = structuredClone(v);
    });

    this.bindings = {
      lmb: ["punch_jab", "punch_cross", "punch_hook", "punch_uppercut", "palm_strike", "elbow_smash", "punch_overhand", "knee_flying"],
      rmb: ["kick_front", "knee_strike", "kick_roundhouse", "kick_axe", "kick_spin"],
      air: "superman_punch",
      keys: {
        KeyN: "backflip",
      },
      events: {
        onJump: "",
        onLand: "",
      },
    };
    this.loadFromStorage();
  }

  get combos() {
    return this.bindings;
  }

  loadFromStorage() {
    try {
      // Preserve user's custom_* clips from older versions while loading upgraded v5 defaults cleanly
      for (const lk of LEGACY_KEYS) {
        const legacy = JSON.parse(localStorage.getItem(lk) || "{}");
        Object.entries(legacy).forEach(([id, clip]) => {
          if (id.startsWith("custom_")) this.clips[id] = clip;
        });
      }

      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      Object.entries(saved).forEach(([id, clip]) => {
        this.clips[id] = clip;
      });

      const savedB = JSON.parse(
        localStorage.getItem(BINDINGS_KEY) ||
          localStorage.getItem(LEGACY_BINDINGS_KEY) ||
          "null"
      );
      if (savedB) {
        const isV4 = !!localStorage.getItem(BINDINGS_KEY);
        const keys = { ...(savedB.keys || this.bindings.keys) };
        if (keys.KeyZ === "backflip") {
          delete keys.KeyZ; // Z is now Guard
          keys.KeyN = "backflip";
        }
        this.bindings = {
          lmb: isV4 && savedB.lmb ? savedB.lmb : this.bindings.lmb,
          rmb: isV4 && savedB.rmb ? savedB.rmb : this.bindings.rmb,
          air: isV4 && savedB.air !== undefined ? savedB.air : this.bindings.air,
          keys,
          events: { onJump: "", onLand: "", ...(savedB.events || {}) },
        };
      }
    } catch {
      /* ignore */
    }
  }

  persistBindings() {
    try {
      localStorage.setItem(BINDINGS_KEY, JSON.stringify(this.bindings));
    } catch {
      /* ignore */
    }
  }

  saveClip(clip) {
    this.clips[clip.id] = structuredClone(clip);
    try {
      const custom = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      custom[clip.id] = this.clips[clip.id];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
    } catch {
      /* ignore */
    }
  }

  createClip(name, category = "combat") {
    const id =
      "custom_" +
      name.toLowerCase().replace(/[^a-z0-9]+/g, "_") +
      "_" +
      Date.now().toString(36).slice(-3);
    const isImpact = category === "impact";
    const isAction = category === "action";

    const clip = {
      id,
      name,
      category,
      mask: "full",
      duration: isAction ? 0.65 : 0.42,
      loop: category === "locomotion",
      addJumpHop: isAction,
      damage: isImpact || isAction ? 0 : 34,
      knockback: isImpact || isAction ? 0 : 12,
      hitTime: 0.45,
      hitZone: "head",
      impactClip: "impact_head_snap",
      ragdollDelay: 0.22,
      keys: isImpact
        ? [
            {
              t: 0.0,
              curve: CURVE_PRESETS.fastOut.pts,
              pose: structuredClone(POSE_TEMPLATES.neutral.pose),
            },
            {
              t: 0.3,
              curve: CURVE_PRESETS.smooth.pts,
              pose: structuredClone(POSE_TEMPLATES.hitBack.pose),
            },
            { t: 1.0, pose: structuredClone(POSE_TEMPLATES.neutral.pose) },
          ]
        : isAction
          ? [
              {
                t: 0.0,
                curve: CURVE_PRESETS.fastOut.pts,
                pose: structuredClone(POSE_TEMPLATES.crouch.pose),
              },
              {
                t: 0.45,
                curve: CURVE_PRESETS.linear.pts,
                pose: structuredClone(POSE_TEMPLATES.tuck.pose),
              },
              {
                t: 1.0,
                pose: {
                  ...structuredClone(POSE_TEMPLATES.neutral.pose),
                  pelvis: [6.28, 0, 0],
                },
              },
            ]
          : [
              {
                t: 0.0,
                curve: CURVE_PRESETS.fastOut.pts,
                pose: structuredClone(GUARD_POSE),
              },
              {
                t: 0.45,
                curve: CURVE_PRESETS.smooth.pts,
                pose: {
                  ...structuredClone(GUARD_POSE),
                  pelvisZ: -0.22,
                  pelvis: [0, 0.45, 0],
                  spine: [-0.22, 0.5, 0],
                  rightArm: [1.78, 0, 0],
                  rElbow: [0.08, 0, 0],
                },
              },
              { t: 1.0, pose: structuredClone(GUARD_POSE) },
            ],
    };

    this.saveClip(clip);
    return clip;
  }

  addToCombo(slot, clipId) {
    if (slot === "air") this.bindings.air = clipId;
    else if (slot === "lmb" || slot === "rmb") {
      this.bindings[slot] = [
        clipId,
        ...this.bindings[slot].filter((c) => c !== clipId),
      ];
    }
    this.persistBindings();
  }

  removeFromCombo(slot, clipId) {
    if (slot === "air") this.bindings.air = "";
    else if (slot === "lmb" || slot === "rmb") {
      this.bindings[slot] = this.bindings[slot].filter((c) => c !== clipId);
    }
    this.persistBindings();
  }

  bindKey(keyCode, clipId) {
    if (!keyCode) return;
    if (!clipId) delete this.bindings.keys[keyCode];
    else this.bindings.keys[keyCode] = clipId;
    this.persistBindings();
  }

  unbindKey(keyCode) {
    delete this.bindings.keys[keyCode];
    this.persistBindings();
  }

  bindEvent(eventName, clipId) {
    this.bindings.events[eventName] = clipId || "";
    this.persistBindings();
  }

  getClip(id) {
    return this.clips[id] || this.clips.idle;
  }

  listClips() {
    return Object.values(this.clips);
  }
}

export const animLibrary = new AnimationLibrary();