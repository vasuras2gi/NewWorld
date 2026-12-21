// =====================================================================================
//  ComboMoves — extra martial-arts vocabulary so combos never repeat the same two moves:
//  side thrust kick, push kick, low sweep, spinning backfist, hammer fist and the AIR set
//  (flying side kick, aerial tornado kick, leaping cross).
//  Same proximal-to-distal sequencing as the core strikes: hips -> torso -> limb, then the
//  limb snaps back before the body.
// =====================================================================================
export function buildComboMoves(C, GUARD) {
  const P = (o) => ({ ...GUARD, ...o });
  const SNAP = C.fastOut, WIND = C.fastIn, SMOOTH = C.smooth, ANTI = C.anticipate;
  const mix = (a, b, t) => {
    const r = {};
    for (const k in a) {
      const av = a[k], bv = b[k] === undefined ? a[k] : b[k];
      r[k] = Array.isArray(av) ? av.map((v, n) => v + (bv[n] - v) * t) : av + (bv - av) * t;
    }
    return r;
  };
  const clips = {};
  const strike = (def, load, impact, armKeys, kick, rec) => {
    const take = (base, from) => {
      const o = { ...base };
      for (const k of armKeys) o[k] = from[k];
      return o;
    };
    const recover = rec || mix(impact, GUARD, 0.8);
    clips[def.id] = {
      mask: "full", loop: false, category: "combat", hitTime: 0.48, reach: 3.4, arc: 0.0, ...def,
      keys: [
        { t: 0.0, curve: WIND.pts, pose: GUARD },
        { t: 0.17, curve: ANTI.pts, pose: load },
        { t: 0.33, curve: SMOOTH.pts, pose: take(impact, load) },
        { t: 0.46, curve: SNAP.pts, pose: impact },
        { t: 0.53, curve: SMOOTH.pts, pose: impact },
        { t: 0.66, curve: SMOOTH.pts, pose: take(mix(impact, recover, kick ? 0.3 : 0.4), kick ? load : mix(load, GUARD, 0.5)) },
        { t: 0.84, curve: SMOOTH.pts, pose: recover },
        { t: 1.0, curve: SMOOTH.pts, pose: GUARD },
      ],
    };
  };
  const STAND = { leftLeg: [0.35, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [-0.3, 0, 0], rKnee: [-0.45, 0, 0] };

  // ---------------------------------------------------------------- KICKS
  strike(
    { id: "kick_side", name: "Side Thrust Kick", duration: 0.6, damage: 54, knockback: 22, hitZone: "torso", impactClip: "impact_heavy_launch", ragdollDelay: 0.14, reach: 3.5 },
    P({ pelvisY: 0.8, pelvis: [0, 0.65, 0], spine: [0.05, 0.4, -0.2], head: [0.05, -0.5, 0], leftArm: [0.5, 0.2, -0.7], lElbow: [1.4, 0, 0], rightArm: [0.6, -0.2, 0.7], rElbow: [1.5, 0, 0], leftLeg: [0.12, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [1.65, 0, 0.18], rKnee: [-2.0, 0, 0] }),
    P({ pelvisY: 0.8, pelvis: [0, 0.75, 0], spine: [-0.12, 0.5, -0.5], head: [0.05, -0.55, 0], leftArm: [0.4, 0.1, -1.15], lElbow: [0.5, 0, 0], rightArm: [0.5, -0.2, 0.9], rElbow: [0.8, 0, 0], leftLeg: [0.1, 0, 0], lKnee: [-0.2, 0, 0], rightLeg: [1.4, 0, 0.3], rKnee: [-0.06, 0, 0] }),
    ["rightLeg", "rKnee"], true
  );
  strike(
    { id: "kick_push", name: "Push Kick (stomp-back)", duration: 0.56, damage: 34, knockback: 30, hitZone: "torso", impactClip: "impact_gut_fold", ragdollDelay: 0.12, reach: 3.2 },
    P({ pelvisY: 0.8, pelvisZ: 0.08, spine: [0.05, 0, 0], head: [0.05, 0.15, 0], leftArm: [0.9, 0.2, -0.4], lElbow: [1.4, 0, 0], rightArm: [0.9, -0.2, 0.4], rElbow: [1.4, 0, 0], leftLeg: [0.1, 0, 0], lKnee: [-0.2, 0, 0], rightLeg: [1.45, 0, 0], rKnee: [-1.9, 0, 0] }),
    P({ pelvisY: 0.8, pelvisZ: -0.22, spine: [-0.42, 0, 0], head: [0.15, 0, 0], leftArm: [1.1, 0.3, -0.7], lElbow: [0.9, 0, 0], rightArm: [0.8, -0.2, 0.6], rElbow: [0.9, 0, 0], leftLeg: [0.12, 0, 0], lKnee: [-0.25, 0, 0], rightLeg: [1.62, 0, 0], rKnee: [-0.04, 0, 0] }),
    ["rightLeg", "rKnee"], true
  );
  strike(
    { id: "kick_sweep", name: "Low Leg Sweep", duration: 0.62, damage: 30, knockback: 14, hitZone: "torso", impactClip: "impact_heavy_launch", ragdollDelay: 0.08, reach: 3.0, arc: -0.2 },
    P({ pelvisY: 0.52, pelvis: [0, -0.4, 0], spine: [0.38, -0.4, 0.1], head: [-0.1, 0.5, 0], leftArm: [0.8, 0.2, -0.7], lElbow: [1.0, 0, 0], rightArm: [0.9, -0.2, 0.7], rElbow: [1.0, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-1.7, 0, 0], rightLeg: [-0.35, 0, 0.1], rKnee: [-0.6, 0, 0] }),
    P({ pelvisY: 0.45, pelvis: [0, 0.8, 0], spine: [0.42, 0.7, 0.15], head: [0, -0.8, 0], leftArm: [1.0, 0.3, -0.5], lElbow: [0.8, 0, 0], rightArm: [0.6, -0.2, 1.1], rElbow: [0.6, 0, 0], leftLeg: [0.95, 0, 0], lKnee: [-1.9, 0, 0], rightLeg: [0.95, 0, 0.95], rKnee: [-0.05, 0, 0] }),
    ["rightLeg", "rKnee"], true
  );

  // ---------------------------------------------------------------- PUNCHES / STRIKES
  strike(
    { id: "punch_backfist", name: "Spinning Backfist", duration: 0.56, damage: 48, knockback: 18, hitZone: "head", impactClip: "impact_stagger_left", ragdollDelay: 0.16, reach: 3.2, arc: -0.3 },
    P({ pelvisY: 0.74, pelvis: [0, -0.9, 0], spine: [0, -0.8, 0.1], head: [0.05, 1.0, 0], leftArm: [0.9, 0.2, -0.4], lElbow: [1.7, 0, 0], rightArm: [0.5, 0.4, 0.9], rElbow: [1.9, 0, 0], leftLeg: [0.45, 0, 0], lKnee: [-0.6, 0, 0], rightLeg: [-0.4, 0, 0], rKnee: [-0.7, 0, 0] }),
    P({ pelvisY: 0.72, pelvisZ: -0.2, pelvis: [0, 0.75, 0], spine: [-0.15, 0.8, 0.15], head: [0.08, -1.1, 0], leftArm: [0.8, 0.3, -0.3], lElbow: [1.8, 0, 0], rightArm: [1.5, -0.5, 1.3], rElbow: [0.15, 0, 0], leftLeg: [0.6, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [-0.5, 0, 0], rKnee: [-0.3, 0, 0] }),
    ["rightArm", "rElbow"], false
  );
  strike(
    { id: "punch_hammer", name: "Hammer Fist Smash", duration: 0.55, damage: 44, knockback: 12, hitZone: "head", impactClip: "impact_head_snap", ragdollDelay: 0.18, reach: 3.0, arc: 0.1 },
    P({ pelvisY: 0.84, pelvisZ: 0.08, spine: [-0.28, 0, 0], head: [-0.15, 0, 0], leftArm: [1.1, 0.2, -0.3], lElbow: [1.6, 0, 0], rightArm: [2.75, 0, 0.3], rElbow: [1.2, 0, 0], leftLeg: [0.4, 0, 0], lKnee: [-0.5, 0, 0], rightLeg: [-0.3, 0, 0], rKnee: [-0.4, 0, 0] }),
    P({ pelvisY: 0.64, pelvisZ: -0.26, spine: [0.42, 0.1, 0], head: [0.3, 0, 0], leftArm: [0.8, 0.3, -0.5], lElbow: [1.8, 0, 0], rightArm: [0.95, 0, 0.1], rElbow: [0.45, 0, 0], leftLeg: [0.7, 0, 0], lKnee: [-0.85, 0, 0], rightLeg: [-0.55, 0, 0], rKnee: [-0.3, 0, 0] }),
    ["rightArm", "rElbow"], false
  );

  // ---------------------------------------------------------------- AIR SET (blend with jumps)
  strike(
    { id: "kick_jump", name: "Flying Side Kick", duration: 0.58, damage: 58, knockback: 24, hitZone: "head", impactClip: "impact_heavy_launch", ragdollDelay: 0.12, reach: 3.8 },
    P({ pelvisY: 0.9, spine: [0.15, 0.2, 0], head: [0.05, 0, 0], leftArm: [0.6, 0.2, -0.8], lElbow: [1.2, 0, 0], rightArm: [0.6, -0.2, 0.8], rElbow: [1.2, 0, 0], leftLeg: [1.35, 0, 0], lKnee: [-1.8, 0, 0], rightLeg: [1.4, 0, 0], rKnee: [-1.9, 0, 0] }),
    P({ pelvisY: 0.98, pelvis: [0, 0.6, 0], spine: [-0.4, 0.45, -0.35], head: [0.05, -0.5, 0], leftArm: [0.4, 0.1, -1.25], lElbow: [0.4, 0, 0], rightArm: [0.5, -0.2, 1.1], rElbow: [0.5, 0, 0], leftLeg: [0.45, 0, 0], lKnee: [-1.5, 0, 0], rightLeg: [1.5, 0, 0.35], rKnee: [-0.04, 0, 0] }),
    ["rightLeg", "rKnee"], true
  );
  strike(
    { id: "punch_air_cross", name: "Leaping Cross", duration: 0.5, damage: 42, knockback: 16, hitZone: "head", impactClip: "impact_head_snap", ragdollDelay: 0.16, reach: 3.6 },
    P({ pelvisY: 0.86, pelvis: [0, -0.5, 0], spine: [0.1, -0.45, 0.1], head: [0.05, 0.7, 0], leftArm: [0.9, 0.2, -0.3], lElbow: [1.6, 0, 0], rightArm: [0.4, -0.3, 0.3], rElbow: [2.1, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-1.3, 0, 0], rightLeg: [0.6, 0, 0], rKnee: [-1.2, 0, 0] }),
    P({ pelvisY: 0.88, pelvisZ: -0.3, pelvis: [0, 0.55, 0], spine: [0.3, 0.55, 0.1], head: [0.1, -0.9, 0], leftArm: [0.9, 0.35, -0.25], lElbow: [1.9, 0, 0], rightArm: [1.6, -0.15, 0.08], rElbow: [0.06, 0, 0], leftLeg: [0.6, 0, 0], lKnee: [-1.0, 0, 0], rightLeg: [-0.6, 0, 0], rKnee: [-0.5, 0, 0] }),
    ["rightArm", "rElbow"], false
  );
  // Aerial tornado kick: a full 360 in the air, leg extends at the apex of the turn
  clips.kick_air_spin = {
    id: "kick_air_spin", name: "Aerial Tornado Kick", mask: "full", loop: false, category: "combat",
    duration: 0.74, damage: 66, knockback: 26, hitTime: 0.6, hitZone: "head", impactClip: "impact_heavy_launch", ragdollDelay: 0.12, reach: 4.0, arc: -1,
    keys: [
      { t: 0.0, curve: WIND.pts, pose: GUARD },
      { t: 0.18, curve: ANTI.pts, pose: P({ pelvisY: 0.92, pelvis: [0, -0.8, 0], spine: [0, -0.7, 0], head: [0, 0.9, 0], leftArm: [0.7, 0.2, -0.6], lElbow: [1.5, 0, 0], rightArm: [0.7, -0.2, 0.6], rElbow: [1.5, 0, 0], leftLeg: [1.0, 0, 0], lKnee: [-1.6, 0, 0], rightLeg: [0.9, 0, 0], rKnee: [-1.6, 0, 0] }) },
      { t: 0.42, curve: SMOOTH.pts, pose: P({ pelvisY: 0.95, pelvis: [0, -3.4, 0], spine: [0.1, -3.3, 0], head: [0, -0.3, 0], leftArm: [0.4, 0.2, -1.3], lElbow: [0.4, 0, 0], rightArm: [0.4, -0.2, 1.3], rElbow: [0.4, 0, 0], leftLeg: [1.1, 0, 0], lKnee: [-1.7, 0, 0], rightLeg: [1.0, 0, 0.2], rKnee: [-1.4, 0, 0] }) },
      { t: 0.6, curve: SNAP.pts, pose: P({ pelvisY: 0.95, pelvis: [0, -6.1, 0], spine: [-0.2, -6.0, 0.3], head: [0, -0.2, 0], leftArm: [0.4, 0.2, -1.2], lElbow: [0.4, 0, 0], rightArm: [0.4, -0.2, 1.2], rElbow: [0.4, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-1.5, 0, 0], rightLeg: [1.55, 0, 0.5], rKnee: [-0.05, 0, 0] }) },
      { t: 0.68, curve: SMOOTH.pts, pose: P({ pelvisY: 0.95, pelvis: [0, -6.1, 0], spine: [-0.2, -6.0, 0.3], head: [0, -0.2, 0], leftArm: [0.4, 0.2, -1.2], lElbow: [0.4, 0, 0], rightArm: [0.4, -0.2, 1.2], rElbow: [0.4, 0, 0], leftLeg: [0.9, 0, 0], lKnee: [-1.5, 0, 0], rightLeg: [1.55, 0, 0.5], rKnee: [-0.08, 0, 0] }) },
      { t: 0.86, curve: SMOOTH.pts, pose: P({ pelvisY: 0.85, pelvis: [0, -6.45, 0], spine: [0, -6.4, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [0.2, 0, 0], rKnee: [-0.7, 0, 0] }) },
      { t: 1.0, curve: SMOOTH.pts, pose: { ...GUARD, pelvis: [0, -0.26 - Math.PI * 2, 0], spine: [-0.12, -0.14 - Math.PI * 2, 0] } },
    ],
  };
  void STAND;
  return clips;
}
