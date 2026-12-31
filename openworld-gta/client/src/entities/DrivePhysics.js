// =====================================================================================
//  DrivePhysics - how tyres turn the driver's hands and feet into a path.
//  On grip a car goes where it is steered: tyres only hold so much, so the faster it goes the
//  wider it turns, lifting off or braking tucks the nose in, and cornering hard costs speed.
//  A drift is always asked for: handbrake while turning throws the tail out, throttle and
//  steering into the turn hold it, letting go of the steering brings the car straight again.
//  Standing still with throttle and handbrake burns the rear tyres; steer for donuts.
//
//  car.slip = the angle between where the nose points and where the car is going
//  (+ sliding left). car.speed is the speed along that path, so a slide costs no control
//  of the pedals. car.yawR = turning (+ left). car.drifting = -1 / 0 / 1.
// =====================================================================================

// grip: cornering (m/s^2) on a dry road; angle: how far the tail hangs out in a drift;
// answer: how quickly it follows the wheel; tight: smallest turning radius (m); soft: body roll
export const TUNE = {
  sports:  { grip: 47, angle: 0.62, answer: 22,  tight: 3.4, soft: 0.75, brake: 32 },
  police:  { grip: 44, angle: 0.56, answer: 20,  tight: 3.5, soft: 0.9,  brake: 31 },
  auto:    { grip: 32, angle: 0.55, answer: 15, tight: 2.7, soft: 1.35, brake: 22 },
  taxi:    { grip: 39, angle: 0.52, answer: 18,  tight: 3.5, soft: 1.1,  brake: 28 },
  sedan:   { grip: 38, angle: 0.50, answer: 18, tight: 3.6, soft: 1.1,  brake: 28 },
  suv:     { grip: 34, angle: 0.42, answer: 15,   tight: 4.0, soft: 1.5,  brake: 26 },
  monster: { grip: 37, angle: 0.56, answer: 15,   tight: 3.8, soft: 1.6,  brake: 26 },
  truck:   { grip: 25, angle: 0.28, answer: 11, tight: 5.5, soft: 1.5,  brake: 21 },
  bike:    { grip: 76, angle: 0.40, answer: 18, tight: 2.6, soft: 1,    brake: 29 },
};
export const tuneOf = (car) => TUNE[car.vehicleType] || TUNE.sedan;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const toward = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

/** steer -1..1 (+ left), throttle / brake / handbrake / burn booleans, grip 1 = dry road */
export function stepTyres(car, dt, { steer, throttle, brake = false, handbrake, burn = false }, grip = 1) {
  const bike = car.vehicleType === "bike", T = tuneOf(car);
  const vf = car.speed, sp = Math.abs(vf);
  let r = car.yawR || 0, slip = car.slip || 0, d = car.drifting || 0;
  if (sp < 0.05 && !throttle) r = slip = d = 0; // stopped (or put somewhere new): nothing carries over

  if (handbrake && !burn && Math.abs(steer) > 0.2 && vf > 8) d = Math.sign(steer);
  else if (vf < 6 || (!handbrake && (!throttle || (steer * d < 0.15 && Math.abs(slip) < 0.12)))) d = 0;

  // weight on the front wheels helps them bite, on the back wheels the car runs a little wide
  const corner = T.grip * (0.35 + 0.65 * grip) * (sp > 9 ? (brake ? 1.12 : throttle ? 0.97 : 1.05) : 1);
  let want = steer * Math.min((car.specs?.handling ?? 2.7), sp / T.tight, corner / Math.max(1, sp)) * Math.sign(vf);
  let slipTo, settle, answer = T.answer;
  if (burn) {
    want = bike ? 0 : steer * 2.5;
    slipTo = 0; settle = 6; answer = 4;
  } else if (d) {
    const lean = steer * d, hold = Math.max(0, lean); // 1 = steering into the drift, 0 = hands off, < 0 = catching it
    want = d * clamp((corner * 0.9) / Math.max(1, sp), 0.8, 2) * (0.2 + 0.9 * hold + Math.min(0, lean) * 0.5);
    slipTo = -d * T.angle * Math.max(0, 0.08 + 0.92 * lean) * (handbrake ? 1.12 : 1);
    settle = hold > 0.2 ? (handbrake ? 5 : 3.4) : 4.2 - Math.min(0, lean) * 2.5;
    answer = 6;
  } else {
    // gripping: the faintest slide on a dry road, a real one on a wet or snowy one
    slipTo = -clamp((vf * r) / corner, -1, 1) * (0.025 + (1 - grip) * 0.35);
    settle = (Math.abs(slip) > 0.15 ? 5 : 9) * grip * grip;
  }
  r = toward(r, want, answer, dt);
  slip = toward(slip, slipTo, settle, dt);
  car.heading += r * dt;

  // rubber dragged sideways costs speed
  const scrub = (d ? Math.abs(Math.sin(slip)) * 9 : Math.max(0, Math.abs(vf * r) - (bike ? 45 : 14)) * 0.11) * dt; // a leaning bike carries its speed through
  if (!burn && sp > 4) car.speed -= Math.sign(vf) * Math.min(scrub, sp * 0.5);

  car.yawR = r;
  car.slip = slip;
  car.drifting = d;
  car.burning = burn;
  car.wheelDelta = d ? slip * 0.8 + steer * 0.06 : steer * (0.34 - 0.16 * Math.min(1, sp / 30)); // front wheels counter-steer in a drift
  car.isDrifting = burn || (sp > 6 && (Math.abs(slip) > 0.13 || handbrake));
  // holding a bike sideways on a wet road throws its rider
  car.driftT = d && handbrake ? (car.driftT || 0) + dt : 0;
  car.slidOut = bike && grip < 0.8 && sp > 22 && car.driftT > 0.9;

  const way = car.heading + slip;
  car.vx = -Math.sin(way) * car.speed;
  car.vz = -Math.cos(way) * car.speed;
}

/** after something else set vx / vz (a wall, a landing): take the slide angle back from it */
export function regrip(car, keep = 1) {
  const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
  const along = car.vx * fx + car.vz * fz, side = car.vx * fz - car.vz * fx;
  car.slip = Math.hypot(along, side) > 1 ? Math.atan2(side, Math.abs(along)) * keep : 0;
  car.yawR = (car.yawR || 0) * 0.3;
  car.drifting = 0;
}
