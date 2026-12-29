// =====================================================================================
//  DrivePhysics - arcade handling: a car or bike goes where it is steered. It drifts only
//  when asked to (handbrake while turning), and rain and snow let it slide a little.
//
//  car.slip = the angle between where the nose points and where the car is going
//  (+ sliding left). car.speed is the speed along that path, so a slide costs no control
//  of the pedals. car.yawR = turning (+ left). car.drifting = -1 / 0 / 1.
// =====================================================================================

const CORNER = 58; // how hard a dry road lets you corner (m/s^2)
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const toward = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

/** steer -1..1 (+ left), throttle / handbrake booleans, grip 1 = dry road */
export function stepTyres(car, dt, { steer, throttle, handbrake }, grip = 1) {
  const bike = car.vehicleType === "bike";
  const vf = car.speed, sp = Math.abs(vf);
  let r = car.yawR || 0, slip = car.slip || 0, d = car.drifting || 0;
  if (sp < 0.05 && !throttle) r = slip = d = 0; // stopped (or put somewhere new): nothing carries over

  // a drift starts with the handbrake in a turn; after that it is held by throttle and the same steering
  if (handbrake && Math.abs(steer) > 0.2 && vf > 9) d = Math.sign(steer);
  else if (vf < 7 || (!handbrake && !(throttle && steer * d > 0.2))) d = 0;

  const corner = CORNER * (0.35 + 0.65 * grip);
  let want = steer * Math.min((car.specs?.handling ?? 2.7) * Math.min(1, sp / 6.5), corner / Math.max(1, sp)) * Math.sign(vf);
  let slipTo, settle;
  if (d) {
    // the tail hangs out at a set angle: steering into the drift tightens it, away from it opens it up
    const lean = steer * d;
    want = d * clamp((corner * 0.8) / Math.max(1, sp), 0.8, 1.9) * (0.85 + 0.3 * lean);
    slipTo = -d * (bike ? 0.3 : 0.5) * (0.8 + 0.2 * lean);
    settle = 5;
  } else {
    // gripping: the faintest slide on a dry road, a real one on a wet or snowy one
    slipTo = -clamp((vf * r) / corner, -1, 1) * (0.02 + (1 - grip) * 0.35);
    settle = 9 * grip * grip;
  }
  r = toward(r, want, d ? 6 : 14, dt);
  slip = toward(slip, slipTo, settle, dt);
  car.heading += r * dt;

  car.yawR = r;
  car.slip = slip;
  car.drifting = d;
  car.wheelDelta = d ? slip * 0.7 : steer * 0.28; // front wheels counter-steer in a drift
  car.isDrifting = sp > 6 && (Math.abs(slip) > 0.13 || (handbrake && Math.abs(steer) > 0.2));
  // holding a bike sideways on a wet road throws its rider
  car.driftT = d && handbrake ? (car.driftT || 0) + dt : 0;
  car.slidOut = bike && grip < 0.8 && sp > 22 && car.driftT > 0.9;

  const way = car.heading + slip;
  car.vx = -Math.sin(way) * vf;
  car.vz = -Math.cos(way) * vf;
}

/** after something else set vx / vz (a wall, a landing): take the slide angle back from it */
export function regrip(car, keep = 1) {
  const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
  const along = car.vx * fx + car.vz * fz, side = car.vx * fz - car.vz * fx;
  car.slip = Math.hypot(along, side) > 1 ? Math.atan2(side, Math.abs(along)) * keep : 0;
  car.yawR = (car.yawR || 0) * 0.3;
  car.drifting = 0;
}
