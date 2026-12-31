// Seated driving pose for the real character rigs (player + NPC drivers).
// hip height / scale per vehicle so the body fits under the roof.
import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { solveArm, IKOut } from './ArmIK';

/** Seats of the modelled vehicles: type -> { x, y, z, s, cab } (filled by RealVehicle.registerSeats). */
export const REAL_SEAT = {};
/** Riding positions of the modelled bikes: variant -> { seat, grip, gripDir, peg, lean, head, rake }. */
export const REAL_RIDE = {
  scooter: { seat: [.875,.17], grip: [.29,1.02,-.38], gripDir: [1,0,.28], head: [0,.93,-.46], rake: .2, lean: .19, peg: [.125,.345,-.21] },
};
/** Passenger place i of a modelled vehicle (0 = beside the driver, 1 = rear left, 2 = rear right), or null. */
export function passengerSeat(type, i) {
  const s = REAL_SEAT[type], c = s?.cab;
  if (!c || !c.x) return null;
  if (!i) return { x: c.x, y: s.y, z: s.z, s: s.s, lean: c.lean };
  return c.rear ? { x: (i === 1 ? -1 : 1) * c.x * 0.95, y: c.rear[0], z: c.rear[1], s: s.s * 0.97, lean: c.rear[2] } : null;
}
/** Leaning back in a seat, hands resting on the thighs. */
export function applyPassengerPose(r, lean = 0.36) {
  const back = lean * 0.72;
  r.pelvis.position.set(0, 0.46, 0);
  r.pelvis.rotation.set(0, 0, 0);
  r.spine.rotation.set(back, 0, 0);
  r.head.rotation.set(0.04 - back, 0, 0);
  for (const s of [-1, 1]) {
    const l = s < 0;
    (l ? r.leftLeg : r.rightLeg).rotation.set(1.66, s * -0.05, s * 0.08);
    (l ? r.lKnee : r.rKnee).rotation.set(-1.0, 0, 0);
    const ankle = l ? r.lAnkle : r.rAnkle;
    if (ankle) ankle.rotation.set(-0.35, 0, 0);
    (l ? r.leftArm : r.rightArm).rotation.set(0.42 - back, s * -0.12, s * 0.10);
    (l ? r.lElbow : r.rElbow).rotation.set(1.02, 0, 0);
  }
}
export const WHEEL_TURN = 2.4; // steering wheel angle per unit of road wheel angle

export function seatSpec(type, liftY = 0) {
  if (REAL_SEAT[type]) return REAL_SEAT[type];
  if (type === 'auto') return { x: 0, y: .8, z: -.19, s: .93 };
  if (type === 'sports') return { x: -0.45, y: 0.56, z: 0.45, s: 0.7 };
  if (type === 'suv') return { x: -0.45, y: 0.78, z: 0.4, s: 0.84 };
  if (type === 'monster') return { x: -0.45, y: 0.78 + liftY, z: 0.4, s: 0.84 };
  return { x: -0.45, y: 0.66, z: 0.45, s: 0.8 };
}

// superbike riding pose: rig root at the bike's origin, hips on the seat, tucked over the tank,
// feet on the pegs, hands on the clip-on bars (same pose the player uses, so NPC riders match)
export function applyBikePose(r, spdRatio = 0.4, steer = 0, stop = 0) {
  const ride = r.ride || REAL_RIDE.sport;
  if (ride) { applyRidePose(r, ride, spdRatio, steer, stop); return; }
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

const _t = new Vector3(), _q = new Quaternion(), _X = new Vector3(), _Y = new Vector3(), _Z = new Vector3(), _p = new Vector3();
/**
 * Closes a hand around a bar: at = point on its axis, along = its direction (towards the thumb), into = from the palm to
 * the bar, all in the frame of the hips. HumanBatch keeps the hand there as long as the elbow angle is the one set here.
 */
function holdBar(r, side, at, along, into, flex, grip = 0.8, d = 0.030) {
  const h = r.hold || (r.hold = { m: new Float64Array(24), flex: [9, 9], grip }), i = side < 0 ? 0 : 12, m = h.m;
  _Z.copy(along).normalize().negate();
  _X.copy(into).addScaledVector(_Z, -into.dot(_Z)).normalize().multiplyScalar(-side); // the palm looks towards the body
  _Y.crossVectors(_Z, _X);
  _p.copy(at).addScaledVector(_Y, 0.088).addScaledVector(_X, side * d);
  m[i] = _X.x; m[i + 1] = _X.y; m[i + 2] = _X.z; m[i + 3] = _Y.x; m[i + 4] = _Y.y; m[i + 5] = _Y.z; m[i + 6] = _Z.x; m[i + 7] = _Z.y; m[i + 8] = _Z.z;
  m[i + 9] = _p.x; m[i + 10] = _p.y; m[i + 11] = _p.z;
  h.flex[side < 0 ? 0 : 1] = flex; h.grip = grip;
}
const _at = new Vector3(), _al = new Vector3(), _in = new Vector3();
// real seat: leaned back, legs stretched to the pedals, both hands on the rim and turning with it
function applyDrivePose(r, steer, lean, seat) {
  const c = seat.cab, turn = MathUtils.clamp(steer * WHEEL_TURN, -0.85, 0.85), back = (c.lean ?? 0.36) * 0.72 - lean;
  r.pelvis.position.set(0, 0.46, 0);
  r.pelvis.rotation.set(0, 0, 0);
  r.spine.rotation.set(back, steer * 0.1, 0);
  r.head.rotation.set(0.06 - back, steer * 0.35, 0);
  for (const s of [-1, 1]) {
    const leg = s < 0 ? r.leftLeg : r.rightLeg, knee = s < 0 ? r.lKnee : r.rKnee, ankle = s < 0 ? r.lAnkle : r.rAnkle;
    leg.rotation.set(1.70 + (s > 0 ? 0.03 : 0), s * -0.05, s * 0.10);
    knee.rotation.set(-0.62 - (s > 0 ? 0.06 : 0), 0, 0);
    if (ankle) ankle.rotation.set(-0.62, 0, 0);
  }
  const [wy, wz, tilt] = c.wheel, cs = Math.cos(tilt), sn = Math.sin(tilt), k = 1 / seat.s;
  _q.setFromEuler(r.spine.rotation).invert();
  for (const s of [-1, 1]) {
    const a = turn + (s < 0 ? Math.PI - 0.22 : 0.22), x = Math.cos(a) * c.r, y = Math.sin(a) * c.r;
    _at.set((-c.x + x - seat.x) * k, (wy + y * cs - seat.y) * k, (wz - y * sn - seat.z) * k); // the rim, from the hips
    _al.set(-Math.sin(a) * s, Math.cos(a) * s * cs, -Math.cos(a) * s * sn); // along the rim, upwards
    _in.set(-Math.cos(a), -Math.sin(a) * cs - 0.55 * sn, Math.sin(a) * sn - 0.55 * cs); // to the hub and away from the driver
    _t.copy(_at).sub(r.spine.position).applyQuaternion(_q);
    solveArm(r, s, _t);
    (s < 0 ? r.leftArm : r.rightArm).quaternion.copy(IKOut.q);
    (s < 0 ? r.lElbow : r.rElbow).rotation.set(IKOut.flex, 0, 0);
    holdBar(r, s, _at, _al, _in, (s < 0 ? r.lElbow : r.rElbow).rotation.x, 0.78, 0.03 * k);
  }
}

// ---- motorbikes: hips on the saddle, hands on the grips (they turn with the fork), feet on the pegs -------------------
const HIP = 0.081, THIGH = 0.35, SHIN = 0.335; // hip joint to knee, knee to ankle
const _h = new Vector3(), _e = new Vector3(), _f = new Vector3(), _k = new Vector3(), _m = new Matrix4(), _pi = new Quaternion(), _fq = new Quaternion(), _eu = new Euler();
/** Two-bone leg: ankle and knee direction in the frame of the hips. */
function solveLeg(r, s, ankle, pole, foot) {
  const leg = s < 0 ? r.leftLeg : r.rightLeg, knee = s < 0 ? r.lKnee : r.rKnee, foo = s < 0 ? r.lAnkle : r.rAnkle, a = Math.abs(knee.position.y) || THIGH, b = foo ? Math.abs(foo.position.y) || SHIN : SHIN;
  _h.copy(ankle).sub(leg.position);
  const full = _h.length(), d = Math.min(full, a + b - 0.003);
  _h.divideScalar(full || 1);
  const c = MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  _k.copy(pole).addScaledVector(_h, -pole.dot(_h)).normalize();
  _e.copy(_h).multiplyScalar(c).addScaledVector(_k, Math.sqrt(1 - c * c)); // thigh
  _f.copy(_h).multiplyScalar(d).addScaledVector(_e, -a).normalize(); // shin
  _X.crossVectors(_f, _e);
  if (_X.lengthSq() < 1e-8) _X.set(1, 0, 0);
  _X.normalize(); _Y.copy(_e).negate(); _Z.crossVectors(_X, _Y);
  leg.quaternion.setFromRotationMatrix(_m.makeBasis(_X, _Y, _Z));
  const bend = Math.acos(MathUtils.clamp(_e.dot(_f), -1, 1));
  knee.rotation.set(-bend, 0, 0);
  if (foo) foo.quaternion.copy(leg.quaternion).multiply(knee.quaternion).invert().multiply(foot);
}
export const rideLean = (ride, spd) => ride.lean + spd * 0.16 * Math.min(1, ride.lean * 2.2);
/** The rider's own eyes on a modelled bike. */
export function bikeEye(ride, car) {
  if (!ride) return null;
  const L = rideLean(ride, MathUtils.clamp(Math.abs(car.speed) / 48, 0, 1));
  const low = MathUtils.clamp(ride.lean / 0.8, 0, 1); // tucked behind the screen: lower and further back, over the dials
  return { x: 0, y: ride.seat[0] + 0.565 * Math.cos(L) + 0.03 - 0.03 * low, z: ride.seat[1] - 0.565 * Math.sin(L) - 0.03 + 0.06 * low };
}
/** stop 0..1: the left foot goes down to the road (waiting at a light). */
function applyRidePose(r, ride, spd, steer, stop) {
  const L = rideLean(ride, spd) - stop * 0.12, hip = L * 0.42;
  r.pelvis.position.set(-0.03 * stop, ride.seat[0] - spd * 0.02, ride.seat[1]);
  r.pelvis.rotation.set(-hip, 0, 0);
  r.spine.rotation.set(hip - L, steer * 0.12, 0);
  r.head.rotation.set(L * 0.86 - 0.04, steer * 0.45, 0);
  _pi.setFromEuler(r.pelvis.rotation).invert();
  _q.setFromEuler(r.spine.rotation).invert();
  const cr = Math.cos(ride.rake), sr = Math.sin(ride.rake), ct = Math.cos(steer), st = Math.sin(steer);
  const turn = (v, x, y, z) => { // about the leaning steering axis
    const Y = y * cr + z * sr, Z = z * cr - y * sr, X = x * ct + Z * st, W = Z * ct - x * st;
    return v.set(X, Y * cr - W * sr, W * cr + Y * sr);
  };
  for (const s of [-1, 1]) {
    const G = ride.grip, D = ride.gripDir;
    turn(_at, s * G[0], G[1] - ride.head[1], G[2] - ride.head[2]);
    _at.y += ride.head[1]; _at.z += ride.head[2];
    _at.sub(r.pelvis.position).applyQuaternion(_pi);
    turn(_al, -s * D[0], -D[1], -D[2]).applyQuaternion(_pi); // towards the thumb: inwards
    _in.set(0, -0.62, -0.78).applyQuaternion(_pi); // the palm lies on the grip from above and behind
    _t.copy(_at).sub(r.spine.position).applyQuaternion(_q);
    solveArm(r, s, _t, s < 0 ? ELBOW_L : ELBOW_R);
    (s < 0 ? r.leftArm : r.rightArm).quaternion.copy(IKOut.q);
    (s < 0 ? r.lElbow : r.rElbow).rotation.set(IKOut.flex, 0, 0);
    holdBar(r, s, _at, _al, _in, (s < 0 ? r.lElbow : r.rElbow).rotation.x, 0.86, 0.026);
    // ball of the foot on the peg, knees at the tank
    const P = ride.peg, w = s < 0 ? stop : 0, back = 0.095, up = 0.095;
    _p.set(s * (P[0] + (0.36 - P[0]) * w), MathUtils.lerp(P[1] + up, 0.085, w), MathUtils.lerp(P[2] + back, ride.seat[1] - 0.12, w));
    _p.sub(r.pelvis.position).applyQuaternion(_pi);
    _k.set(s * (0.30 + 0.12 * w), 0.25, -1).applyQuaternion(_pi);
    _fq.copy(_pi).multiply(_q2.setFromEuler(_eu.set(MathUtils.lerp(-0.12, 0.02, w), -s * 0.10, 0)));
    solveLeg(r, s, _p, _kp.copy(_k), _fq);
  }
}
const ELBOW_L = new Vector3(-0.85, -0.75, 0.25), ELBOW_R = new Vector3(0.85, -0.75, 0.25), _q2 = new Quaternion(), _kp = new Vector3();

export function applySeatPose(r, steer = 0, lean = 0, seat = null) {
  if (seat && seat.cab) { applyDrivePose(r, steer, lean, seat); return; }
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
