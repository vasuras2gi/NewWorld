// =====================================================================================
//  AirMoveClips — airborne unarmed moves: flying side kick, air dash, ground slam (dive + landing).
//  The Player drives the body through the air (Player.updateAirMove); these clips only pose it.
// =====================================================================================
export function buildAirMoveClips(C) {
  const S = C.smooth.pts, OUT = C.fastOut.pts, IN = C.fastIn.pts;
  const clips = {};
  const add = (c) => { clips[c.id] = { category: "action", mask: "full", loop: false, ...c }; };

  // chamber both knees, then snap the lead leg out and hold it like a spear through the flight
  const kickOut = {
    pelvisY: 0.86, pelvis: [0, 1.15, 0], spine: [0.32, -0.95, -0.12], head: [-0.12, -0.25, 0.1],
    rightLeg: [1.5, 0, 0.1], rKnee: [-0.04, 0, 0], leftLeg: [1.05, 0, -0.1], lKnee: [-2.05, 0, 0],
    leftArm: [0.95, 0.2, -0.35], lElbow: [1.85, 0, 0], rightArm: [-0.45, 0, 0.55], rElbow: [0.6, 0, 0],
  };
  add({
    id: "kick_flying", name: "Flying Side Kick", duration: 0.62, damage: 72, knockback: 28, hitZone: "torso",
    impactClip: "impact_heavy_launch", ragdollDelay: 0.12,
    keys: [
      { t: 0, curve: OUT, pose: { pelvisY: 0.84, pelvis: [0, 0.4, 0], spine: [0.05, -0.3, 0], leftLeg: [1.3, 0, 0], lKnee: [-2.2, 0, 0], rightLeg: [1.2, 0, 0], rKnee: [-2.1, 0, 0], leftArm: [0.9, 0.2, -0.3], lElbow: [1.9, 0, 0], rightArm: [0.9, -0.2, 0.3], rElbow: [1.9, 0, 0] } },
      { t: 0.22, curve: OUT, pose: { pelvisY: 0.86, pelvis: [0, 0.9, 0], spine: [0.2, -0.7, -0.08], head: [-0.06, -0.2, 0.06], leftLeg: [1.2, 0, -0.1], lKnee: [-2.15, 0, 0], rightLeg: [1.35, 0, 0.1], rKnee: [-1.9, 0, 0], leftArm: [0.95, 0.2, -0.35], lElbow: [1.9, 0, 0], rightArm: [0.2, 0, 0.4], rElbow: [1.2, 0, 0] } },
      { t: 0.36, curve: S, pose: kickOut },
      { t: 0.82, curve: S, pose: { ...kickOut, rKnee: [-0.1, 0, 0] } },
      { t: 1, pose: { pelvisY: 0.8, spine: [-0.1, 0, 0], leftLeg: [0.6, 0, 0], lKnee: [-0.9, 0, 0], rightLeg: [0.4, 0, 0], rKnee: [-0.7, 0, 0], leftArm: [0.5, 0, -0.3], lElbow: [1.2, 0, 0], rightArm: [0.5, 0, 0.3], rElbow: [1.2, 0, 0] } },
    ],
  });

  // streamlined burst: chest leads, legs trail, arms swept back
  const dash = {
    pelvisY: 0.84, pelvis: [-0.35, 0, 0], spine: [-0.45, 0, 0], head: [0.55, 0, 0],
    leftLeg: [-0.15, 0, -0.05], lKnee: [-1.1, 0, 0], rightLeg: [0.25, 0, 0.05], rKnee: [-0.5, 0, 0],
    leftArm: [-0.75, 0, -0.35], lElbow: [0.35, 0, 0], rightArm: [-0.75, 0, 0.35], rElbow: [0.35, 0, 0],
  };
  add({
    id: "air_dash", name: "Air Dash", duration: 0.34,
    keys: [
      { t: 0, curve: OUT, pose: { ...dash, pelvis: [0, 0, 0], spine: [0.1, 0, 0], head: [0, 0, 0] } },
      { t: 0.25, curve: S, pose: dash },
      { t: 0.8, curve: S, pose: dash },
      { t: 1, pose: { pelvisY: 0.82, spine: [-0.1, 0, 0], leftLeg: [0.5, 0, 0], lKnee: [-0.8, 0, 0], rightLeg: [0.3, 0, 0], rKnee: [-0.6, 0, 0], leftArm: [0.3, 0, -0.35], lElbow: [0.9, 0, 0], rightArm: [0.3, 0, 0.35], rElbow: [0.9, 0, 0] } },
    ],
  });

  // dive: tuck, right fist cocked overhead, then driving down
  const dive = {
    pelvisY: 0.9, spine: [-0.35, 0, 0], head: [0.35, 0, 0],
    leftLeg: [1.25, 0, -0.12], lKnee: [-2.0, 0, 0], rightLeg: [1.0, 0, 0.12], rKnee: [-1.9, 0, 0],
    leftArm: [0.6, 0, -0.5], lElbow: [1.4, 0, 0], rightArm: [2.6, 0, 0.2], rElbow: [0.9, 0, 0],
  };
  add({
    id: "slam_dive", name: "Ground Slam Dive", duration: 0.3,
    keys: [
      { t: 0, curve: OUT, pose: { ...dive, rightArm: [1.6, 0, 0.3], rElbow: [1.6, 0, 0] } },
      { t: 1, pose: dive },
    ],
  });
  // superhero landing: one knee down, fist punched into the ground, then rise
  const land = {
    pelvisY: 0.42, pelvis: [0, 0.15, 0], spine: [-0.75, 0.1, 0], head: [0.35, 0, 0],
    leftLeg: [1.35, 0, -0.18], lKnee: [-1.55, 0, 0], rightLeg: [-0.05, 0, 0.22], rKnee: [-2.2, 0, 0],
    leftArm: [0.2, 0, -0.75], lElbow: [0.5, 0, 0], rightArm: [0.65, 0, 0.12], rElbow: [0.15, 0, 0],
  };
  add({
    id: "slam_land", name: "Ground Slam Landing", duration: 0.95,
    keys: [
      { t: 0, curve: OUT, pose: { ...land, pelvisY: 0.55, rightArm: [1.8, 0, 0.2], rElbow: [0.6, 0, 0] } },
      { t: 0.12, curve: S, pose: land },
      { t: 0.55, curve: IN, pose: { ...land, spine: [-0.6, 0.1, 0], head: [0.15, 0, 0] } },
      { t: 1, pose: { pelvisY: 0.84, spine: [-0.03, 0, 0], leftLeg: [0.05, 0, 0], lKnee: [-0.1, 0, 0], rightLeg: [-0.05, 0, 0], rKnee: [-0.1, 0, 0], leftArm: [0.06, 0, -0.08], lElbow: [0.25, 0, 0], rightArm: [0.06, 0, 0.08], rElbow: [0.25, 0, 0] } },
    ],
  });
  return clips;
}
