// =====================================================================================
//  DrivePhysics - how a car or bike holds the road. Two axles whose tyres grip up to a
//  limit and then slide: the handbrake or a booted throttle breaks the rear loose (drift),
//  braking loads the nose, rain and snow lower the limit (slips).
//
//  In the car's own frame: speed = forward, vl = sideways (+ left), yawR = turning (+ left).
// =====================================================================================

// mu: cornering grip (m/s^2), L: wheelbase (m), iz: how unwilling it is to rotate
const TYRES = {
  sports: { mu: 27, L: 2.65, iz: 1.6 }, sedan: { mu: 23, L: 2.75, iz: 1.85 }, taxi: { mu: 23, L: 2.75, iz: 1.85 },
  police: { mu: 27, L: 2.75, iz: 1.75 }, suv: { mu: 20, L: 2.85, iz: 2.3 }, monster: { mu: 21, L: 3.0, iz: 2.4 },
  truck: { mu: 15, L: 3.9, iz: 4.2 }, bike: { mu: 25, L: 1.45, iz: 0.55 },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// side force against slip angle: climbs to the peak, then the tyre slides and gives a little less
const tyre = (slip, peak) => {
  const x = slip / peak, a = Math.abs(x);
  return a < 1 ? x * (1.5 - 0.5 * x * x) : Math.sign(x) * (1 - 0.22 * Math.min(1, (a - 1) / 2.5));
};

/** steer -1..1 (+ left), throttle / brake / handbrake / boost booleans, grip 1 = dry road */
export function stepTyres(car, dt, { steer, throttle, brake, handbrake, boost }, grip = 1) {
  const S = TYRES[car.vehicleType] || TYRES.sedan, bike = car.vehicleType === "bike";
  const a = S.L * 0.48, b = S.L - a;
  let vf = car.speed, vl = car.vl || 0, r = car.yawR || 0;
  if (Math.abs(vf) < 0.05 && !throttle) vl = r = 0; // stopped (or put somewhere new): nothing carries over

  const sp = Math.hypot(vf, vl), beta = sp > 1 ? Math.atan2(vl, Math.abs(vf)) : 0;
  const sliding = clamp((Math.abs(beta) - 0.12) / 0.2, 0, 1);
  // the lock the tyres can use at this speed; more while sliding, to steer against it
  const lock = Math.min(0.62, Math.atan((S.L * S.mu * grip) / Math.max(1, vf * vf)) + 0.075 + sliding * 0.35);
  let d = steer * lock;
  // the front wheels follow where it is really going (more help once the stick is let go)
  if (vf > 4) {
    const help = Math.sign(beta) * clamp((Math.abs(beta) - 0.09) * (steer ? 0.75 : 1.3), 0, 0.5);
    d = help * d > 0 ? Math.sign(d) * Math.max(Math.abs(d), Math.abs(help)) : d + help; // counter-steering and the help don't pile up
  }
  d = clamp(d, -0.65, 0.65);

  let front = S.mu * grip * (b / S.L), rear = S.mu * grip * (a / S.L) * 1.08;
  if (brake && vf > 3) { front *= 1.08; rear *= 0.85; } // weight goes forward
  if (throttle && boost && !bike && Math.abs(steer) > 0.15) rear *= 0.6; // power slide
  else if (throttle && vf < 12 && Math.abs(steer) > 0.6) rear *= 0.86; // the tail steps out from a standing start
  if (throttle && grip < 0.85 && Math.abs(steer) > 0.5) rear *= bike ? 0.75 + grip * 0.25 : 0.45 + grip * 0.55; // and on a slippery road
  if (handbrake) {
    rear *= bike ? 0.62 : 0.5;
    if (vf > 7 && Math.abs(beta) < 0.45) r += steer * 1.7 * dt; // flick it in
  }

  const n = 4, h = dt / n;
  for (let i = 0; i < n; i++) {
    if (vf > 0.5) {
      const u = Math.max(vf, 1.5);
      const Ff = front * tyre(d - Math.atan2(vl + a * r, u), 0.12);
      const Fr = rear * tyre(-Math.atan2(vl - b * r, u), 0.14);
      vl += (Ff * Math.cos(d) + Fr - vf * r) * h;
      r += ((a * Ff * Math.cos(d) - b * Fr) / S.iz) * h;
      vf += (Math.min(0, vl * r) * 0.35 - Math.abs(Ff * Math.sin(d)) * 0.2) * h; // cornering scrubs speed off
    }
    car.heading += r * h;
  }

  // crawling and reversing: the wheels simply roll where they point
  const rolling = vf > 0.5 ? clamp((Math.hypot(vf, vl) - 2.5) / 4, 0, 1) : 0;
  if (rolling < 1) {
    const want = (vf * Math.tan(steer * 0.55)) / S.L;
    r += (clamp(want, -2.2, 2.2) - r) * (1 - rolling) * Math.min(1, 12 * dt);
    vl *= Math.exp(-9 * (1 - rolling) * dt);
  }
  // a drift has a widest angle: past it the yaw that would make it a spin is held back
  const now = vf > 1 ? Math.atan2(vl, vf) : 0, most = bike ? 0.62 : 0.72;
  if (vf > 3 && Math.abs(now) > most - 0.22 && r * now < 0) r *= Math.exp(-28 * (Math.abs(now) - most + 0.22) * dt);
  if (vf > 3 && Math.abs(now) > most) { r += Math.sign(now) * (Math.abs(now) - most) * 9 * dt; vl *= Math.exp(-3 * dt); }
  if (!steer && !handbrake) { // hands off: it straightens itself
    r *= Math.exp(-2 * dt);
    if (Math.abs(beta) > 0.2) vl *= Math.exp(-1.4 * dt);
  }
  const quick = Math.min(3, 0.9 + (S.mu * grip * 1.3) / Math.max(8, vf)); // no snapping round faster than this
  r = clamp(r, -quick, quick);

  car.speed = vf; car.vl = vl; car.yawR = r;
  car.slip = beta;
  car.wheelDelta = d;
  car.isDrifting = sp > 6 && (Math.abs(beta) > 0.16 || (handbrake && Math.abs(steer) > 0.2));
  // a bike that steps out too far at speed throws its rider
  car.slidOut = bike && sp > 14 && Math.abs(beta) > (grip < 0.85 ? 0.57 : 0.66);
  const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading), lx = -Math.cos(car.heading), lz = Math.sin(car.heading);
  car.vx = fx * vf + lx * vl;
  car.vz = fz * vf + lz * vl;
}

/** after something else set vx / vz (a wall, a landing): take the sideways part back from it */
export function regrip(car, keep = 1) {
  car.vl = (car.vx * -Math.cos(car.heading) + car.vz * Math.sin(car.heading)) * keep;
  car.yawR = (car.yawR || 0) * 0.3;
}

export const gripOf = (car) => (TYRES[car.vehicleType] || TYRES.sedan).mu;
