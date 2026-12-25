// Seated driving pose for the real character rigs (player + NPC drivers).
// hip height / scale per vehicle so the body fits under the roof.
export function seatSpec(type, liftY = 0) {
  if (type === 'sports') return { x: -0.45, y: 0.56, z: 0.45, s: 0.7 };
  if (type === 'suv') return { x: -0.45, y: 0.78, z: 0.4, s: 0.84 };
  if (type === 'monster') return { x: -0.45, y: 0.78 + liftY, z: 0.4, s: 0.84 };
  return { x: -0.45, y: 0.66, z: 0.45, s: 0.8 };
}

// superbike riding pose: rig root at the bike's origin, hips on the seat, tucked over the tank,
// feet on the pegs, hands on the clip-on bars (same pose the player uses, so NPC riders match)
export function applyBikePose(r, spdRatio = 0.4, steer = 0) {
  r.pelvis.position.set(0, 0.98 - spdRatio * 0.05, 0.28);
  r.pelvis.rotation.set(-0.2 - spdRatio * 0.14, 0, 0);
  r.spine.rotation.set(-0.42 - spdRatio * 0.26, steer * 0.15, 0);
  r.head.rotation.set(0.46 + spdRatio * 0.24, steer * 0.45, 0);
  r.leftLeg.rotation.set(1.06, 0.24, -0.34);
  r.lKnee.rotation.set(-1.68, 0, 0);
  r.rightLeg.rotation.set(1.06, -0.24, 0.34);
  r.rKnee.rotation.set(-1.68, 0, 0);
  r.leftArm.rotation.set(1.24 - steer * 0.32, -0.14, -0.22);
  r.lElbow.rotation.set(0.56 + steer * 0.18, 0, 0);
  r.rightArm.rotation.set(1.24 + steer * 0.32, 0.14, 0.22);
  r.rElbow.rotation.set(0.56 - steer * 0.18, 0, 0);
}

export function applySeatPose(r, steer = 0, lean = 0) {
  r.pelvis.position.set(0, 0.46, 0);
  r.pelvis.rotation.set(0, 0, 0);
  r.spine.rotation.set(-0.06 - lean, steer * 0.18, 0);
  r.head.rotation.set(0.04, steer * 0.3, 0);
  r.leftLeg.rotation.set(1.45, 0.06, -0.05);
  r.lKnee.rotation.set(-1.35, 0, 0);
  r.rightLeg.rotation.set(1.45, -0.06, 0.05);
  r.rKnee.rotation.set(-1.35, 0, 0);
  r.leftArm.rotation.set(1.2 - steer * 0.25, -0.1, -0.12);
  r.lElbow.rotation.set(0.5 + steer * 0.15, 0, 0);
  r.rightArm.rotation.set(1.2 + steer * 0.25, 0.1, 0.12);
  r.rElbow.rotation.set(0.5 - steer * 0.15, 0, 0);
}
