// Seated driving pose for the real character rigs (player + NPC drivers).
// hip height / scale per vehicle so the body fits under the roof.
export function seatSpec(type, liftY = 0) {
  if (type === 'sports') return { x: -0.45, y: 0.46, z: 0.45, s: 0.7 };
  if (type === 'suv') return { x: -0.45, y: 0.72, z: 0.4, s: 0.84 };
  if (type === 'monster') return { x: -0.45, y: 0.72 + liftY, z: 0.4, s: 0.84 };
  return { x: -0.45, y: 0.6, z: 0.45, s: 0.8 };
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
