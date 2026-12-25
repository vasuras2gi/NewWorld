// =====================================================================================
//  PoseGround — keeps authored poses out of the floor. From the rig's leg geometry (hip 0.04 below
//  the pelvis, thigh 0.39, shin 0.335, ankle->sole 0.075) it works out how high the pelvis must be
//  for the lowest foot to touch the ground, and raises any key that would sink a foot.
//  Airborne keys are already higher and stay as authored.
// =====================================================================================
const THIGH = 0.39, SHIN = 0.335, FOOT = 0.075, HIP_DROP = 0.04, HIP_X = 0.082;

function legReach(pose, leg, knee, side) {
  const p = pose.pelvis || [0, 0, 0];
  const L = pose[leg] || [0, 0, 0];
  const h = p[0] + L[0];
  const shin = h + ((pose[knee] || [0, 0, 0])[0]);
  const onToes = h < -0.05 && shin < 0 ? 0.15 * Math.sin(-shin * 0.36) : 0;
  const vert = (THIGH * Math.cos(h) + SHIN * Math.cos(shin)) * Math.cos(L[2] + p[2]) + FOOT + onToes;
  return HIP_DROP - side * HIP_X * Math.sin(p[2]) + vert;
}

export function groundPose(pose) {
  const p = pose.pelvis || [0, 0, 0];
  if (Math.abs(p[0]) > 0.6 || (pose.pelvisY ?? 0.84) < 0.5) return; // flips, rolls, kneeling, lying: leave alone
  const need = Math.max(legReach(pose, "leftLeg", "lKnee", -1), legReach(pose, "rightLeg", "rKnee", 1)) + 0.005;
  if ((pose.pelvisY ?? 0.84) < need) pose.pelvisY = Math.round(need * 1000) / 1000;
}

export function groundClip(clip) {
  if (!clip || !clip.keys || clip.gait) return;
  const seen = new Set();
  for (const k of clip.keys) {
    if (!k.pose || seen.has(k.pose)) continue;
    seen.add(k.pose);
    // poses are often shared objects (GUARD): copy before editing
    const before = k.pose.pelvisY;
    const copy = { ...k.pose };
    groundPose(copy);
    if (copy.pelvisY !== before) k.pose = copy;
  }
}
