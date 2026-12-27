// =====================================================================================
//  StyleClips — martial-art styles: Kung Fu, Muay Thai, Boxing, Karate.
//  Each style has its own guard (stance) loop and signature strikes. Every strike is authored
//  as coil (weight shift / chamber) -> snap to impact with the hips leading -> follow-through ->
//  recovery back into that style's guard, so chains flow without pops.
//  Conventions (same as PremiumClips): pelvis yaw + = right side forward, - = left side forward;
//  limb pitch + = forward/up; knees bend negative; elbows bend positive; pelvisZ - = forward.
// =====================================================================================

export const STYLE_GUARDS = {
  kungfu: {
    pelvisX: 0, pelvisY: 0.72, pelvisZ: 0, pelvis: [0, -0.45, 0], spine: [-0.08, -0.18, 0], head: [0.02, 0.6, 0],
    leftLeg: [0.45, 0, -0.08], lKnee: [-0.6, 0, 0], rightLeg: [-0.35, 0, 0.1], rKnee: [-0.68, 0, 0],
    leftArm: [1.25, 0.12, -0.1], lElbow: [0.62, 0, 0], rightArm: [0.85, -0.35, 0.15], rElbow: [1.7, 0, 0],
  },
  muaythai: {
    pelvisX: 0, pelvisY: 0.8, pelvisZ: 0, pelvis: [0, -0.16, 0], spine: [-0.04, -0.08, 0], head: [0.08, 0.22, 0],
    leftLeg: [0.28, 0, -0.05], lKnee: [-0.32, 0, 0], rightLeg: [-0.22, 0, 0.08], rKnee: [-0.28, 0, 0],
    leftArm: [1.05, 0.3, -0.05], lElbow: [2.1, 0, 0], rightArm: [1.0, -0.32, 0.05], rElbow: [2.15, 0, 0],
  },
  boxing: {
    pelvisX: 0, pelvisY: 0.74, pelvisZ: 0, pelvis: [0, -0.42, 0], spine: [-0.2, -0.24, 0], head: [0.18, 0.6, 0],
    leftLeg: [0.4, 0, -0.05], lKnee: [-0.6, 0, 0], rightLeg: [-0.3, 0, 0.08], rKnee: [-0.55, 0, 0],
    leftArm: [0.95, 0.25, -0.1], lElbow: [1.95, 0, 0], rightArm: [0.75, -0.3, 0.1], rElbow: [2.1, 0, 0],
  },
  karate: {
    pelvisX: 0, pelvisY: 0.74, pelvisZ: 0, pelvis: [0, -0.5, 0], spine: [0, -0.28, 0], head: [0, 0.74, 0],
    leftLeg: [0.52, 0, -0.06], lKnee: [-0.5, 0, 0], rightLeg: [-0.42, 0, 0.1], rKnee: [-0.18, 0, 0],
    leftArm: [1.05, 0.15, -0.1], lElbow: [1.05, 0, 0], rightArm: [0.55, -0.2, 0.2], rElbow: [2.0, 0, 0],
  },
  taekwondo: {
    pelvisX: 0, pelvisY: 0.78, pelvisZ: 0, pelvis: [0, -0.85, 0], spine: [-0.02, -0.1, 0], head: [0.02, 0.88, 0],
    leftLeg: [0.3, 0, -0.06], lKnee: [-0.4, 0, 0], rightLeg: [-0.3, 0, 0.1], rKnee: [-0.3, 0, 0],
    leftArm: [0.55, 0.2, -0.22], lElbow: [0.85, 0, 0], rightArm: [0.95, -0.36, 0.1], rElbow: [1.75, 0, 0],
  },
  capoeira: {
    pelvisX: 0, pelvisY: 0.7, pelvisZ: 0, pelvis: [0, 0, 0], spine: [-0.2, 0, 0], head: [0.2, 0, 0],
    leftLeg: [0.45, 0, -0.2], lKnee: [-0.8, 0, 0], rightLeg: [0.45, 0, 0.2], rKnee: [-0.8, 0, 0],
    leftArm: [0.35, 0.15, -0.12], lElbow: [0.9, 0, 0], rightArm: [0.35, -0.15, 0.12], rElbow: [0.9, 0, 0],
  },
  kravmaga: {
    pelvisX: 0, pelvisY: 0.785, pelvisZ: 0, pelvis: [0, -0.3, 0], spine: [-0.12, -0.06, 0], head: [0.06, 0.32, 0],
    leftLeg: [0.35, 0, -0.08], lKnee: [-0.4, 0, 0], rightLeg: [-0.15, 0, 0.1], rKnee: [-0.4, 0, 0],
    leftArm: [1.1, 0.2, -0.08], lElbow: [1.4, 0, 0], rightArm: [1.02, -0.2, 0.08], rElbow: [1.6, 0, 0],
  },
};

// hip and knee angles that set a foot down at (x, z) under a pelvis at height y, turned by yaw (side -1 left, 1 right)
export function plant(side, y, yaw, x, z, px, pz, lift) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const wx = x - px - side * 0.082 * c, wz = z - pz + side * 0.082 * s, dy = 0.075 + lift - (y - 0.04);
  const dx = wx * c - wz * s, dz = wx * s + wz * c;
  const len = Math.min(0.72, Math.hypot(dx, dy, dz)), a1 = 0.39, a2 = 0.335;
  const al = Math.acos(Math.min(1, (a1 * a1 + len * len - a2 * a2) / (2 * a1 * len))), be = Math.acos(Math.max(-1, (a1 * a1 + a2 * a2 - len * len) / (2 * a1 * a2)));
  const hip = [Math.atan2(-dz, -dy) + al, 0, Math.asin(Math.max(-1, Math.min(1, dx / len)))], knee = [be - Math.PI, 0, 0];
  return side < 0 ? { leftLeg: hip, lKnee: knee } : { rightLeg: hip, rKnee: knee };
}

export function buildStyleClips(C) {
  const SNAP = C.fastOut.pts, WIND = C.fastIn.pts, OVER = C.overshoot.pts, SMOOTH = C.smooth.pts;
  const clips = {};
  const add = (c) => { clips[c.id] = { mask: "full", loop: false, category: "combat", reach: 3.0, ...c }; };
  const kit = (G) => ({ K: (t, curve, o) => ({ t, curve, pose: { ...G, ...(o || {}) } }), G });

  // ---------------------------------------------------------------- stance loops (no curve: spline-smoothed)
  const loop = (id, name, G, duration, frames) => {
    const keys = frames.map(([t, o]) => ({ t, pose: { ...G, ...o } }));
    keys.push({ t: 1, pose: { ...G, ...frames[0][1] } });
    clips[id] = { id, name, category: "locomotion", mask: "full", loop: true, duration, keys };
  };
  {
    const G = STYLE_GUARDS.kungfu;
    loop("idle_kungfu", "Kung Fu Stance (flowing hands)", G, 2.6, [
      [0, {}],
      [0.25, { pelvisY: 0.705, leftArm: [1.32, 0.02, -0.16], lElbow: [0.5, 0, 0], rightArm: [0.95, -0.3, 0.1], rElbow: [1.55, 0, 0], head: [0.0, 0.56, 0] }],
      [0.5, { pelvisY: 0.715, leftArm: [1.18, 0.2, -0.04], lElbow: [0.75, 0, 0], rightArm: [0.8, -0.42, 0.2], rElbow: [1.78, 0, 0], spine: [-0.06, -0.22, 0.02] }],
      [0.75, { pelvisY: 0.7, leftArm: [1.28, 0.08, -0.12], lElbow: [0.58, 0, 0], head: [0.03, 0.64, 0] }],
    ]);
  }
  {
    const G = STYLE_GUARDS.muaythai;
    // Thai rhythm: weight rocks onto the rear leg, the lead knee floats up ready to check / teep
    loop("idle_muaythai", "Muay Thai Stance (rhythm)", G, 1.5, [
      [0, {}],
      [0.25, { pelvisY: 0.79, pelvis: [0.04, -0.2, 0.02], leftLeg: [0.46, 0, -0.05], lKnee: [-0.75, 0, 0], spine: [-0.02, -0.06, -0.02], leftArm: [1.1, 0.3, -0.05], rightArm: [1.04, -0.32, 0.05] }],
      [0.5, { pelvisY: 0.805 }],
      [0.75, { pelvisY: 0.79, pelvis: [0.02, -0.12, -0.02], leftArm: [1.0, 0.28, -0.05], rightArm: [0.96, -0.3, 0.05], head: [0.1, 0.18, 0] }],
    ]);
  }
  {
    const G = STYLE_GUARDS.boxing;
    loop("idle_boxing", "Boxing Stance (bounce + head movement)", G, 0.9, [
      [0, {}],
      [0.25, { pelvisY: 0.785, pelvis: [0, -0.38, 0.03], spine: [-0.18, -0.2, 0.06], head: [0.16, 0.54, -0.05] }],
      [0.5, { pelvisY: 0.735, pelvisX: 0.02, spine: [-0.22, -0.26, -0.04] }],
      [0.75, { pelvisY: 0.785, pelvis: [0, -0.46, -0.03], spine: [-0.18, -0.26, -0.06], head: [0.16, 0.64, 0.05], leftArm: [1.0, 0.25, -0.1] }],
    ]);
  }
  {
    const G = STYLE_GUARDS.karate;
    loop("idle_karate", "Karate Kamae (light bounce)", G, 1.1, [
      [0, {}],
      [0.25, { pelvisY: 0.775, leftLeg: [0.46, 0, -0.06], lKnee: [-0.4, 0, 0], rKnee: [-0.12, 0, 0] }],
      [0.5, { pelvisY: 0.738 }],
      [0.75, { pelvisY: 0.775, leftLeg: [0.46, 0, -0.06], lKnee: [-0.4, 0, 0], rKnee: [-0.12, 0, 0], leftArm: [1.1, 0.15, -0.1] }],
    ]);
  }

  // ---------------------------------------------------------------- stances built from the feet up
  {
    const G = STYLE_GUARDS.taekwondo, yaw = G.pelvis[1];
    const f = (y, lift, o) => ({ pelvisY: y, ...plant(-1, y, yaw, -0.03, -0.25, 0, 0, lift), ...plant(1, y, yaw, 0.05, 0.25, 0, 0, lift), ...o });
    loop("idle_taekwondo", "Taekwondo Stance (bounce)", G, 0.86, [
      [0, f(0.775, 0)],
      [0.25, f(0.812, 0.012, { leftArm: [0.62, 0.2, -0.2], lElbow: [0.95, 0, 0] })],
      [0.5, f(0.83, 0.03)],
      [0.75, f(0.805, 0.008, { rightArm: [1.0, -0.36, 0.1], rElbow: [1.66, 0, 0] })],
    ]);
  }
  {
    const G = STYLE_GUARDS.kravmaga, yaw = G.pelvis[1];
    const f = (y, px, o) => ({ pelvisY: y, pelvisX: px, ...plant(-1, y, yaw, -0.13, -0.2, px, 0, 0), ...plant(1, y, yaw, 0.14, 0.2, px, 0, 0), ...o });
    loop("idle_krav", "Krav Maga Ready (open hands)", G, 2.4, [
      [0, f(0.785, 0)],
      [0.25, f(0.776, -0.015, { leftArm: [1.14, 0.2, -0.08], lElbow: [1.3, 0, 0], head: [0.05, 0.36, 0] })],
      [0.5, f(0.782, 0)],
      [0.75, f(0.775, 0.015, { rightArm: [1.06, -0.2, 0.08], rElbow: [1.5, 0, 0], head: [0.05, 0.24, 0] })],
    ]);
  }
  {
    // ginga: one foot stays planted while the other swings back behind the body, the arm on that side guards the face
    const G = STYLE_GUARDS.capoeira, W = 0.24;
    const back = (s) => (u) => {
      // s = side of the leg that goes back, u = 0 parallel .. 1 fully back
      const px = -s * 0.13 * u, y = 0.7 - 0.075 * u, yaw = s * 0.42 * u, lift = 0.05 * Math.sin(Math.PI * Math.min(1, u * 1.02));
      const arm = [0.35 + 1.15 * u, -s * (0.15 + 0.5 * u), s * 0.12], off = [0.35 - 0.75 * u, 0, -s * (0.2 + 0.35 * u)];
      const A = s > 0 ? { rightArm: arm, rElbow: [0.9 + 0.75 * u, 0, 0], leftArm: off, lElbow: [0.9 - 0.35 * u, 0, 0] } : { leftArm: arm, lElbow: [0.9 + 0.75 * u, 0, 0], rightArm: off, rElbow: [0.9 - 0.35 * u, 0, 0] };
      return {
        pelvisX: px, pelvisY: y, pelvis: [-0.1 * u, yaw, 0], spine: [-0.2 - 0.12 * u, yaw * 0.35, s * 0.1 * u], head: [0.2 + 0.1 * u, -yaw * 1.2, -s * 0.06 * u],
        ...plant(-s, y, yaw, -s * W, 0, px, 0, 0), ...plant(s, y, yaw, s * (W - 0.2 * u), 0.44 * u, px, 0, lift), ...A,
      };
    };
    const R = back(1), Lf = back(-1);
    loop("ginga", "Capoeira Ginga", G, 1.75, [[0, R(0)], [0.09, R(0.4)], [0.18, R(0.88)], [0.26, R(1)], [0.36, R(0.6)], [0.44, R(0.15)], [0.5, Lf(0)], [0.59, Lf(0.4)], [0.68, Lf(0.88)], [0.76, Lf(1)], [0.86, Lf(0.6)], [0.94, Lf(0.15)]]);
  }

  // ================================================================= KUNG FU
  {
    const { K, G } = kit(STYLE_GUARDS.kungfu);
    const bow = { pelvisY: 0.66, pelvisZ: -0.26, leftLeg: [0.74, 0, -0.06], lKnee: [-0.92, 0, 0], rightLeg: [-0.6, 0, 0.1], rKnee: [-0.08, 0, 0] };
    const L = { leftArm: [1.56, 0.24, 0.04], lElbow: [0.04, 0, 0] }, Lr = { leftArm: [1.1, 0.14, -0.04], lElbow: [1.25, 0, 0] };
    const R = { rightArm: [1.56, -0.24, -0.04], rElbow: [0.04, 0, 0] }, Rr = { rightArm: [1.1, -0.14, 0.04], rElbow: [1.25, 0, 0] };
    const sq = { pelvis: [0, -0.12, 0], spine: [-0.12, -0.04, 0], head: [0.04, 0.16, 0] }; // squared to the centreline
    add({
      id: "kf_chain_punch", name: "Wing Chun Chain Punches", duration: 0.66, damage: 34, knockback: 10, hitTime: 0.6, hitZone: "head", impactClip: "impact_head_snap", ragdollDelay: 0.24, reach: 2.7,
      keys: [
        K(0, WIND),
        K(0.12, SNAP, { ...sq, pelvisZ: -0.08, ...L, ...Rr }),
        K(0.26, SNAP, { ...sq, pelvisZ: -0.14, ...R, ...Lr }),
        K(0.4, SNAP, { ...sq, pelvisZ: -0.2, ...L, ...Rr }),
        K(0.54, SNAP, { ...sq, pelvisZ: -0.26, ...R, ...Lr, head: [0.06, 0.12, 0] }),
        K(0.75, SMOOTH, { ...sq, pelvisZ: -0.18, ...Lr, rightArm: [1.2, -0.2, 0.05], rElbow: [0.9, 0, 0] }),
        K(1),
      ],
    });
    add({
      id: "kf_tiger_claw", name: "Tiger Claw Strike", duration: 0.56, damage: 38, knockback: 14, hitTime: 0.46, hitZone: "head", impactClip: "impact_stagger_left", ragdollDelay: 0.2,
      keys: [
        K(0, WIND),
        K(0.24, C.anticipate.pts, { pelvisY: 0.69, pelvis: [0, -0.7, 0], spine: [-0.05, -0.35, 0.06], head: [0, 0.95, 0], rightArm: [0.15, -0.1, 0.35], rElbow: [1.85, 0, 0], leftArm: [1.45, 0.1, -0.1], lElbow: [0.35, 0, 0] }),
        K(0.46, OVER, { ...bow, pelvis: [0, 0.55, 0], spine: [-0.2, 0.35, 0.1], head: [0.1, -0.85, -0.05], rightArm: [1.5, -0.16, 0.12], rElbow: [0.38, 0, 0], leftArm: [1.95, 0.35, -0.25], lElbow: [1.6, 0, 0] }),
        K(0.7, SMOOTH, { ...bow, pelvisZ: -0.16, pelvis: [0, 0.3, 0], spine: [-0.14, 0.2, 0.05], head: [0.06, -0.45, 0], rightArm: [1.3, -0.2, 0.1], rElbow: [0.8, 0, 0], leftArm: [1.5, 0.25, -0.15], lElbow: [1.3, 0, 0] }),
        K(1),
      ],
    });
    add({
      id: "kf_crane_kick", name: "Crane Snap Kick", duration: 0.62, damage: 46, knockback: 18, hitTime: 0.5, hitZone: "head", impactClip: "impact_heavy_launch", ragdollDelay: 0.16, reach: 3.3,
      keys: [
        K(0, WIND),
        // crane: weight onto the left leg, right knee drawn to the chest, arms open like wings
        K(0.28, SNAP, { pelvisY: 0.82, pelvis: [0.05, -0.2, 0], spine: [0.04, -0.1, 0], head: [0, 0.3, 0], leftLeg: [0.06, 0, -0.04], lKnee: [-0.18, 0, 0], rightLeg: [1.62, 0, 0.06], rKnee: [-2.15, 0, 0], leftArm: [0.5, 0, -1.15], lElbow: [0.55, 0, 0], rightArm: [0.5, 0, 1.15], rElbow: [0.55, 0, 0] }),
        K(0.5, OVER, { pelvisY: 0.84, pelvisZ: -0.1, pelvis: [0.22, -0.12, 0], spine: [0.12, -0.06, 0], head: [-0.1, 0.18, 0], leftLeg: [0.02, 0, -0.04], lKnee: [-0.12, 0, 0], rightLeg: [1.62, 0, 0.04], rKnee: [-0.1, 0, 0], leftArm: [0.6, 0, -1.05], lElbow: [0.4, 0, 0], rightArm: [0.3, 0, 1.0], rElbow: [0.4, 0, 0] }),
        K(0.72, SMOOTH, { pelvisY: 0.8, pelvis: [0.08, -0.25, 0], spine: [0, -0.12, 0], head: [0, 0.35, 0], leftLeg: [0.1, 0, -0.05], lKnee: [-0.25, 0, 0], rightLeg: [1.3, 0, 0.06], rKnee: [-1.9, 0, 0], leftArm: [0.9, 0.1, -0.6], lElbow: [0.8, 0, 0], rightArm: [0.8, -0.2, 0.5], rElbow: [1.4, 0, 0] }),
        K(1),
      ],
    });
    add({
      id: "kf_dragon_palm", name: "Twin Dragon Palms", duration: 0.66, damage: 52, knockback: 27, hitTime: 0.52, hitZone: "torso", impactClip: "impact_heavy_launch", ragdollDelay: 0.12, knockdown: true,
      keys: [
        K(0, WIND),
        // sink and draw both palms back to the hips, coiled
        K(0.3, C.anticipate.pts, { pelvisY: 0.62, pelvisZ: 0.06, pelvis: [0, -0.2, 0], spine: [-0.02, -0.1, 0], head: [0.05, 0.3, 0], leftArm: [-0.25, 0.15, -0.2], lElbow: [2.15, 0, 0], rightArm: [-0.25, -0.15, 0.2], rElbow: [2.15, 0, 0], leftLeg: [0.55, 0, -0.3], lKnee: [-1.05, 0, 0], rightLeg: [-0.15, 0, 0.3], rKnee: [-0.95, 0, 0] }),
        K(0.52, OVER, { pelvisY: 0.6, pelvisZ: -0.42, pelvis: [0, -0.05, 0], spine: [-0.22, 0, 0], head: [0.12, 0.05, 0], leftArm: [1.5, 0.3, -0.04], lElbow: [0.1, 0, 0], rightArm: [1.5, -0.3, 0.04], rElbow: [0.1, 0, 0], leftLeg: [0.82, 0, -0.2], lKnee: [-1.0, 0, 0], rightLeg: [-0.55, 0, 0.2], rKnee: [-0.3, 0, 0] }),
        K(0.76, SMOOTH, { pelvisY: 0.64, pelvisZ: -0.3, pelvis: [0, -0.2, 0], spine: [-0.15, -0.08, 0], head: [0.08, 0.3, 0], leftArm: [1.35, 0.25, -0.06], lElbow: [0.5, 0, 0], rightArm: [1.25, -0.25, 0.06], rElbow: [0.7, 0, 0], leftLeg: [0.7, 0, -0.15], lKnee: [-0.9, 0, 0], rightLeg: [-0.5, 0, 0.15], rKnee: [-0.4, 0, 0] }),
        K(1),
      ],
    });
    // 360 jump spin into a crescent kick; ends a full turn round so the root unwinds cleanly
    const TAU = Math.PI * 2;
    add({
      id: "kf_tornado", name: "Tornado Kick", duration: 0.86, damage: 60, knockback: 26, hitTime: 0.68, hitZone: "head", impactClip: "impact_heavy_launch", ragdollDelay: 0.1, knockdown: true, reach: 3.3,
      keys: [
        K(0, WIND),
        K(0.16, SNAP, { pelvisY: 0.6, pelvis: [0, -0.95, 0], spine: [-0.15, -0.3, 0], head: [0.05, 0.9, 0], leftLeg: [0.55, 0, -0.1], lKnee: [-1.1, 0, 0], rightLeg: [0.1, 0, 0.1], rKnee: [-1.05, 0, 0], leftArm: [0.6, 0, -0.8], lElbow: [1.0, 0, 0], rightArm: [0.9, -0.3, 0.5], rElbow: [1.2, 0, 0] }),
        K(0.36, SMOOTH, { pelvisY: 1.0, pelvis: [0, 1.6, 0], spine: [0, 0.2, 0], head: [0, -1.2, 0], leftLeg: [1.45, 0, -0.1], lKnee: [-1.9, 0, 0], rightLeg: [0.3, 0, 0.2], rKnee: [-0.9, 0, 0], leftArm: [0.8, 0, -1.2], lElbow: [0.5, 0, 0], rightArm: [0.8, 0, 1.2], rElbow: [0.5, 0, 0] }),
        K(0.54, SMOOTH, { pelvisY: 1.12, pelvis: [0, 3.6, 0], spine: [0.1, 0, 0.1], head: [0, 1.2, 0], leftLeg: [0.9, 0, -0.2], lKnee: [-1.6, 0, 0], rightLeg: [1.1, 0, 0.6], rKnee: [-0.6, 0, 0], leftArm: [0.6, 0, -1.3], lElbow: [0.4, 0, 0], rightArm: [0.6, 0, 1.3], rElbow: [0.4, 0, 0] }),
        K(0.68, OVER, { pelvisY: 1.04, pelvis: [0, 5.0, 0], spine: [0.15, -0.2, 0.25], head: [0.05, 0.7, -0.2], leftLeg: [0.6, 0, -0.15], lKnee: [-1.3, 0, 0], rightLeg: [1.35, 0, 0.75], rKnee: [-0.08, 0, 0], leftArm: [0.9, 0.2, -0.9], lElbow: [1.0, 0, 0], rightArm: [0.2, 0, 1.2], rElbow: [0.3, 0, 0] }),
        K(0.84, SMOOTH, { pelvisY: 0.66, pelvis: [0, 5.65, 0], spine: [-0.15, -0.2, 0], head: [0.05, 0.6, 0], leftLeg: [0.6, 0, -0.08], lKnee: [-1.0, 0, 0], rightLeg: [-0.3, 0, 0.1], rKnee: [-0.9, 0, 0], leftArm: [1.1, 0.1, -0.2], lElbow: [0.8, 0, 0], rightArm: [0.8, -0.3, 0.2], rElbow: [1.6, 0, 0] }),
        K(1, null, { pelvis: [0, G.pelvis[1] + TAU, 0] }),
      ],
    });
  }

  // ================================================================= MUAY THAI
  {
    const { K, G } = kit(STYLE_GUARDS.muaythai);
    const TAU = Math.PI * 2;
    add({
      id: "mt_elbow", name: "Slashing Elbow (Sok Tad)", duration: 0.48, damage: 42, knockback: 13, hitTime: 0.42, hitZone: "head", impactClip: "impact_stagger_left", ragdollDelay: 0.2, reach: 2.4,
      keys: [
        K(0, WIND),
        K(0.2, C.anticipate.pts, { pelvis: [0, -0.4, 0], spine: [-0.06, -0.25, 0], head: [0.08, 0.55, 0], rightArm: [1.1, 0.05, 0.6], rElbow: [2.3, 0, 0] }),
        K(0.42, OVER, { pelvisY: 0.76, pelvisZ: -0.22, pelvis: [0, 0.78, 0], spine: [-0.18, 0.42, 0.12], head: [0.12, -1.0, -0.05], rightArm: [1.52, -0.85, 0.55], rElbow: [2.4, 0, 0], leftArm: [1.15, 0.32, -0.05], lElbow: [2.1, 0, 0], leftLeg: [0.48, 0, -0.05], lKnee: [-0.5, 0, 0], rightLeg: [-0.4, 0, 0.08], rKnee: [-0.15, 0, 0] }),
        K(0.66, SMOOTH, { pelvisZ: -0.12, pelvis: [0, 0.4, 0], spine: [-0.1, 0.2, 0.05], head: [0.1, -0.5, 0], rightArm: [1.3, -0.6, 0.4], rElbow: [2.3, 0, 0] }),
        K(1),
      ],
    });
    add({
      id: "mt_teep", name: "Teep (Push Kick)", duration: 0.56, damage: 30, knockback: 25, hitTime: 0.44, hitZone: "torso", impactClip: "impact_gut_fold", ragdollDelay: 0.18, reach: 3.4,
      keys: [
        K(0, WIND),
        K(0.24, SNAP, { pelvisY: 0.82, pelvis: [0.1, -0.22, 0], spine: [0.08, -0.08, 0], leftLeg: [1.45, 0, -0.04], lKnee: [-2.0, 0, 0], rightLeg: [-0.05, 0, 0.06], rKnee: [-0.12, 0, 0], leftArm: [0.6, 0.2, -0.3], lElbow: [1.2, 0, 0] }),
        K(0.44, OVER, { pelvisY: 0.83, pelvisZ: -0.16, pelvis: [0.26, -0.3, 0], spine: [0.24, -0.06, 0], head: [-0.15, 0.3, 0], leftLeg: [1.48, 0, -0.04], lKnee: [-0.05, 0, 0], rightLeg: [-0.08, 0, 0.06], rKnee: [-0.1, 0, 0], leftArm: [-0.35, 0.1, -0.35], lElbow: [0.4, 0, 0], rightArm: [1.15, -0.3, 0.05], rElbow: [2.15, 0, 0] }),
        K(0.68, SMOOTH, { pelvisY: 0.81, pelvis: [0.12, -0.22, 0], spine: [0.1, -0.06, 0], leftLeg: [1.2, 0, -0.04], lKnee: [-1.7, 0, 0], leftArm: [0.6, 0.2, -0.2], lElbow: [1.5, 0, 0] }),
        K(1),
      ],
    });
    add({
      id: "mt_round_kick", name: "Thai Round Kick (shin)", duration: 0.7, damage: 56, knockback: 22, hitTime: 0.5, hitZone: "torso", impactClip: "impact_heavy_launch", ragdollDelay: 0.14, knockdown: true, reach: 3.3,
      keys: [
        K(0, WIND),
        // step out on the lead foot, hips start to open
        K(0.22, SNAP, { pelvisY: 0.81, pelvisZ: -0.06, pelvis: [0, 0.55, 0], spine: [0, 0.1, 0.12], head: [0.05, -0.5, 0], leftLeg: [0.15, 0, -0.18], lKnee: [-0.2, 0, 0], rightLeg: [0.5, 0, 0.65], rKnee: [-1.0, 0, 0], rightArm: [0.3, 0, 0.5], rElbow: [0.7, 0, 0] }),
        // turn the hip over: near-straight leg swung through like a bat, arm whips down for torque
        K(0.5, OVER, { pelvisY: 0.84, pelvisZ: -0.2, pelvis: [0.08, 1.5, -0.1], spine: [-0.05, -0.32, 0.42], head: [0.08, -1.15, -0.25], leftLeg: [0.04, 0, -0.14], lKnee: [-0.12, 0, 0], rightLeg: [0.55, 0, 1.38], rKnee: [-0.28, 0, 0], rightArm: [-0.55, 0, 0.6], rElbow: [0.2, 0, 0], leftArm: [1.15, 0.35, -0.1], lElbow: [2.0, 0, 0] }),
        K(0.74, SMOOTH, { pelvisY: 0.8, pelvisZ: -0.1, pelvis: [0, 0.9, 0], spine: [0, -0.1, 0.2], head: [0.05, -0.7, 0], rightLeg: [0.3, 0, 0.7], rKnee: [-0.9, 0, 0], rightArm: [0.6, -0.2, 0.3], rElbow: [1.6, 0, 0] }),
        K(1),
      ],
    });
    add({
      id: "mt_clinch_knee", name: "Clinch Knee", duration: 0.64, damage: 48, knockback: 16, hitTime: 0.5, hitZone: "torso", impactClip: "impact_gut_fold", ragdollDelay: 0.18, reach: 2.4,
      keys: [
        K(0, WIND),
        // hands go behind his head (plum clinch)
        K(0.24, SNAP, { pelvisZ: -0.12, spine: [-0.25, -0.05, 0], head: [0.15, 0.1, 0], leftArm: [1.82, 0.45, -0.05], lElbow: [1.35, 0, 0], rightArm: [1.82, -0.45, 0.05], rElbow: [1.35, 0, 0], rightLeg: [-0.5, 0, 0.08], rKnee: [-0.5, 0, 0] }),
        // pull down, drive the hips through, knee up into the body
        K(0.5, OVER, { pelvisY: 0.82, pelvisZ: -0.28, pelvis: [0.24, 0.12, 0], spine: [-0.42, 0, 0], head: [0.25, 0, 0], leftArm: [1.55, 0.45, -0.05], lElbow: [1.65, 0, 0], rightArm: [1.55, -0.45, 0.05], rElbow: [1.65, 0, 0], leftLeg: [-0.12, 0, -0.04], lKnee: [-0.1, 0, 0], rightLeg: [1.78, 0, 0.04], rKnee: [-2.15, 0, 0] }),
        K(0.74, SMOOTH, { pelvisZ: -0.18, pelvis: [0.1, 0.05, 0], spine: [-0.25, 0, 0], leftArm: [1.6, 0.4, -0.05], lElbow: [1.6, 0, 0], rightArm: [1.6, -0.4, 0.05], rElbow: [1.6, 0, 0], rightLeg: [0.5, 0, 0.06], rKnee: [-1.4, 0, 0] }),
        K(1),
      ],
    });
    // spinning back elbow: turn the long way round, right elbow arrives first; ends one full turn on
    add({
      id: "mt_spin_elbow", name: "Spinning Back Elbow", duration: 0.68, damage: 58, knockback: 24, hitTime: 0.48, hitZone: "head", impactClip: "impact_heavy_launch", ragdollDelay: 0.1, knockdown: true, reach: 2.5,
      keys: [
        K(0, WIND),
        K(0.26, SNAP, { pelvisZ: -0.08, pelvis: [0, -2.4, 0], spine: [-0.08, -0.2, 0], head: [0.05, 1.3, 0], leftLeg: [0.1, 0, -0.1], lKnee: [-0.3, 0, 0], rightLeg: [0.35, 0, 0.1], rKnee: [-0.45, 0, 0], rightArm: [1.0, 0.4, 0.8], rElbow: [2.35, 0, 0], leftArm: [1.2, 0.3, -0.1], lElbow: [2.0, 0, 0] }),
        K(0.48, OVER, { pelvisY: 0.78, pelvisZ: -0.22, pelvis: [0, -4.55, 0], spine: [-0.12, -0.3, 0.15], head: [0.1, 0.2, 0], leftLeg: [0.3, 0, -0.08], lKnee: [-0.4, 0, 0], rightLeg: [-0.3, 0, 0.1], rKnee: [-0.25, 0, 0], rightArm: [0.15, 0.1, 1.45], rElbow: [2.4, 0, 0], leftArm: [1.2, 0.3, -0.05], lElbow: [2.1, 0, 0] }),
        K(0.72, SMOOTH, { pelvisZ: -0.12, pelvis: [0, -5.6, 0], spine: [-0.08, -0.2, 0.05], head: [0.08, 0.7, 0], rightArm: [0.8, -0.1, 0.5], rElbow: [2.2, 0, 0] }),
        K(1, null, { pelvis: [0, G.pelvis[1] - TAU, 0] }),
      ],
    });
  }

  // ================================================================= BOXING
  {
    const { K } = kit(STYLE_GUARDS.boxing);
    const jab = { pelvisY: 0.73, pelvisZ: -0.18, pelvis: [0, -0.5, 0], spine: [-0.22, -0.42, -0.06], head: [0.14, 0.85, 0.04], leftArm: [1.72, 0.2, 0.06], lElbow: [0.05, 0, 0], leftLeg: [0.52, 0, -0.05], lKnee: [-0.62, 0, 0], rightLeg: [-0.42, 0, 0.08], rKnee: [-0.35, 0, 0] };
    const cross = { pelvisY: 0.71, pelvisZ: -0.26, pelvis: [0, 0.55, 0], spine: [-0.28, 0.55, 0.1], head: [0.18, -1.0, -0.05], rightArm: [1.8, -0.2, -0.06], rElbow: [0.04, 0, 0], leftArm: [0.95, 0.3, -0.15], lElbow: [2.05, 0, 0], leftLeg: [0.62, 0, -0.05], lKnee: [-0.72, 0, 0], rightLeg: [-0.58, 0, 0.08], rKnee: [-0.22, 0, 0] };
    add({
      id: "bx_one_two", name: "One-Two (Jab-Cross)", duration: 0.56, damage: 38, knockback: 12, hitTime: 0.52, hitZone: "head", impactClip: "impact_head_snap", ragdollDelay: 0.22, reach: 2.9,
      keys: [K(0, WIND), K(0.16, SNAP, jab), K(0.3, SMOOTH, { pelvisZ: -0.08 }), K(0.5, OVER, cross), K(0.74, SMOOTH, { pelvisZ: -0.14, pelvis: [0, 0.2, 0], spine: [-0.24, 0.2, 0.04], head: [0.16, -0.2, 0] }), K(1)],
    });
    add({
      id: "bx_body_hook", name: "Liver Shot (Body Hook)", duration: 0.52, damage: 40, knockback: 12, hitTime: 0.46, hitZone: "torso", impactClip: "impact_gut_fold", ragdollDelay: 0.2, reach: 2.5,
      keys: [
        K(0, WIND),
        // level change: dip to the left, load the lead hip
        K(0.22, C.anticipate.pts, { pelvisY: 0.64, pelvisX: -0.06, pelvis: [0, -0.62, 0.06], spine: [-0.3, -0.45, 0.25], head: [0.2, 0.9, -0.15], leftLeg: [0.55, 0, -0.08], lKnee: [-0.95, 0, 0], rightLeg: [-0.3, 0, 0.08], rKnee: [-0.85, 0, 0] }),
        K(0.46, OVER, { pelvisY: 0.62, pelvisZ: -0.16, pelvis: [0, 0.3, -0.04], spine: [-0.35, 0.2, -0.15], head: [0.2, 0.0, 0.1], leftArm: [0.95, 0.8, -0.35], lElbow: [1.4, 0, 0], rightArm: [0.85, -0.3, 0.1], rElbow: [2.15, 0, 0], leftLeg: [0.5, 0, -0.08], lKnee: [-0.9, 0, 0], rightLeg: [-0.38, 0, 0.08], rKnee: [-0.7, 0, 0] }),
        K(0.7, SMOOTH, { pelvisY: 0.69, pelvis: [0, -0.1, 0], spine: [-0.26, -0.1, -0.05], leftArm: [0.95, 0.5, -0.2], lElbow: [1.7, 0, 0] }),
        K(1),
      ],
    });
  }

  // ================================================================= KARATE
  {
    const { K, G } = kit(STYLE_GUARDS.karate);
    const TAU = Math.PI * 2;
    const front = { pelvisY: 0.68, pelvisZ: -0.3, leftLeg: [0.78, 0, -0.06], lKnee: [-0.88, 0, 0], rightLeg: [-0.62, 0, 0.1], rKnee: [-0.04, 0, 0] };
    const hikiteL = { leftArm: [-0.25, 0.1, -0.15], lElbow: [2.05, 0, 0] };
    add({
      id: "kr_gyaku", name: "Reverse Punch (Gyaku-zuki)", duration: 0.48, damage: 38, knockback: 15, hitTime: 0.42, hitZone: "torso", impactClip: "impact_gut_fold", ragdollDelay: 0.2,
      keys: [
        K(0, WIND),
        K(0.2, C.anticipate.pts, { pelvis: [0, -0.7, 0], spine: [0, -0.35, 0], head: [0, 0.95, 0], rightArm: [-0.2, 0, 0.15], rElbow: [2.0, 0, 0], leftArm: [1.5, 0.15, 0], lElbow: [0.1, 0, 0] }),
        // hip snaps square, rear fist drives out, lead fist pulls back to the hip (hikite) - kime
        K(0.42, OVER, { ...front, pelvis: [0, 0.32, 0], spine: [-0.08, 0.12, 0], head: [0.04, -0.42, 0], rightArm: [1.6, -0.14, 0], rElbow: [0.03, 0, 0], ...hikiteL }),
        K(0.68, SMOOTH, { ...front, pelvisZ: -0.2, pelvis: [0, 0, 0], spine: [-0.04, 0, 0], head: [0, -0.05, 0], rightArm: [1.4, -0.14, 0.05], rElbow: [0.4, 0, 0], leftArm: [0.4, 0.1, -0.15], lElbow: [1.6, 0, 0] }),
        K(1),
      ],
    });
    add({
      id: "kr_shuto", name: "Knife-Hand Strike (Shuto)", duration: 0.5, damage: 36, knockback: 13, hitTime: 0.44, hitZone: "head", impactClip: "impact_stagger_left", ragdollDelay: 0.2,
      keys: [
        K(0, WIND),
        K(0.22, SNAP, { pelvis: [0, -0.65, 0], spine: [0, -0.35, -0.1], head: [0, 0.9, 0], rightArm: [2.55, 0.4, 0.75], rElbow: [1.6, 0, 0], leftArm: [1.45, 0.2, -0.05], lElbow: [0.2, 0, 0] }),
        K(0.44, OVER, { ...front, pelvis: [0, 0.4, 0], spine: [-0.1, 0.25, 0.1], head: [0.05, -0.6, 0], rightArm: [1.35, -0.4, 0.2], rElbow: [0.15, 0, 0], ...hikiteL }),
        K(0.7, SMOOTH, { ...front, pelvisZ: -0.18, pelvis: [0, 0.1, 0], spine: [-0.05, 0.1, 0], rightArm: [1.2, -0.3, 0.15], rElbow: [0.7, 0, 0] }),
        K(1),
      ],
    });
    add({
      id: "kr_mawashi", name: "Roundhouse to the Head (Mawashi-geri)", duration: 0.62, damage: 54, knockback: 20, hitTime: 0.48, hitZone: "head", impactClip: "impact_heavy_launch", ragdollDelay: 0.14, reach: 3.4,
      keys: [
        K(0, WIND),
        // knee chambered high and to the side, support heel turning
        K(0.26, SNAP, { pelvisY: 0.8, pelvis: [0, 1.1, 0], spine: [0, -0.1, 0.2], head: [0, -1.0, -0.1], leftLeg: [0.05, 0, -0.08], lKnee: [-0.22, 0, 0], rightLeg: [0.75, 0, 1.15], rKnee: [-1.95, 0, 0], rightArm: [0.6, -0.1, 0.45], rElbow: [1.3, 0, 0] }),
        // snap: instep to the temple, body leaning away for counterbalance
        K(0.48, OVER, { pelvisY: 0.82, pelvisZ: -0.14, pelvis: [0, 1.5, 0], spine: [-0.04, -0.28, 0.55], head: [0.06, -1.2, -0.35], leftLeg: [0.02, 0, -0.14], lKnee: [-0.1, 0, 0], rightLeg: [0.5, 0, 1.78], rKnee: [-0.08, 0, 0], rightArm: [0.1, 0, 0.8], rElbow: [0.5, 0, 0], leftArm: [1.0, 0.2, -0.25], lElbow: [1.4, 0, 0] }),
        K(0.72, SMOOTH, { pelvisY: 0.79, pelvis: [0, 0.95, 0], spine: [0, -0.1, 0.22], head: [0, -0.85, -0.1], rightLeg: [0.7, 0, 1.05], rKnee: [-1.8, 0, 0], rightArm: [0.6, -0.1, 0.4], rElbow: [1.4, 0, 0] }),
        K(1),
      ],
    });
    // spinning back kick: turn, look over the shoulder, heel driven straight back, finish the turn
    add({
      id: "kr_ushiro", name: "Spinning Back Kick (Ushiro-geri)", duration: 0.74, damage: 62, knockback: 28, hitTime: 0.5, hitZone: "torso", impactClip: "impact_heavy_launch", ragdollDelay: 0.1, knockdown: true, reach: 3.5,
      keys: [
        K(0, WIND),
        K(0.28, SNAP, { pelvisY: 0.76, pelvis: [0, 2.3, 0], spine: [-0.2, 0.2, 0], head: [0.05, -1.35, 0], leftLeg: [0.1, 0, -0.06], lKnee: [-0.35, 0, 0], rightLeg: [0.95, 0, 0.05], rKnee: [-2.0, 0, 0], leftArm: [1.0, 0.2, -0.3], lElbow: [1.5, 0, 0], rightArm: [0.6, -0.2, 0.3], rElbow: [1.8, 0, 0] }),
        K(0.5, OVER, { pelvisY: 0.78, pelvisZ: -0.12, pelvis: [0, 3.05, 0], spine: [-0.62, 0.1, 0], head: [-0.25, -1.3, 0.1], leftLeg: [0.32, 0, -0.06], lKnee: [-0.3, 0, 0], rightLeg: [-1.38, 0, 0.04], rKnee: [-0.06, 0, 0], leftArm: [0.9, 0.1, -0.5], lElbow: [1.3, 0, 0], rightArm: [0.4, -0.1, 0.6], rElbow: [1.2, 0, 0] }),
        K(0.74, SMOOTH, { pelvisY: 0.74, pelvis: [0, 4.6, 0], spine: [-0.2, -0.1, 0], head: [0.05, 0.6, 0], rightLeg: [0.3, 0, 0.1], rKnee: [-1.2, 0, 0] }),
        K(1, null, { pelvis: [0, G.pelvis[1] + TAU, 0] }),
      ],
    });
  }
  return clips;
}
