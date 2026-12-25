// =====================================================================================
//  GaitClips — walk / jog / sprint / idle built from human gait data instead of hand-set
//  poses. Hip and knee follow measured sagittal joint-angle curves (heel strike at phase 0,
//  left foot). Pelvis height comes from the leg geometry so the planted foot stays on the
//  ground; pelvis yaw/roll, thorax counter-rotation, arm swing and head stabilisation are
//  coupled to the same phase. Each clip carries `stride` (metres per cycle at speed 1) so
//  the controller can match playback to ground speed (no foot skating).
// =====================================================================================

// rig dimensions (CharacterFactory): hip 0.04 below pelvis, thigh 0.39, knee->ankle 0.335,
// ankle->sole 0.075. Standing: 0.04 + 0.39 + 0.335 + 0.075 = 0.84 = default pelvisY.
const HIP_DROP = 0.04, THIGH = 0.39, SHIN = 0.335, FOOT = 0.075, HIP_X = 0.082;
const D = Math.PI / 180;
const TAU = Math.PI * 2;

// periodic monotone-ish cubic through [phase, value] samples (non-uniform Catmull-Rom)
function periodic(table) {
  const n = table.length;
  return (p) => {
    p = ((p % 1) + 1) % 1;
    let i = n - 1;
    for (let k = 0; k < n; k++) if (table[k][0] <= p) i = k;
    const at = (j) => {
      const m = ((j % n) + n) % n;
      const wrap = Math.floor(j / n);
      return [table[m][0] + wrap, table[m][1]];
    };
    const [t0, v0] = at(i - 1), [t1, v1] = at(i), [t2, v2] = at(i + 1), [t3, v3] = at(i + 2);
    let pp = p;
    if (pp < t1) pp += 1;
    const h = t2 - t1;
    const u = Math.min(1, Math.max(0, (pp - t1) / h));
    const m1 = ((v2 - v0) / (t2 - t0)) * h;
    const m2 = ((v3 - v1) / (t3 - t1)) * h;
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * m2;
  };
}

// vertical distance pelvis-origin -> sole for one leg (foot kept flat by the ankle)
function reach(hWorld, flex, legZ, pelvisZ, side) {
  // push-off: heel lifts and the body rides up on the ball of the foot (matches the ankle rule)
  const shin = hWorld - flex;
  const onToes = hWorld < -0.05 && shin < 0 ? 0.15 * Math.sin(-shin * 0.36) : 0;
  const vert = (THIGH * Math.cos(hWorld) + SHIN * Math.cos(shin)) * Math.cos(legZ + pelvisZ) + FOOT + onToes;
  return HIP_DROP - side * HIP_X * Math.sin(pelvisZ) + vert;
}
const footFwd = (h, flex) => THIGH * Math.sin(h) + SHIN * Math.sin(h - flex);

const r3 = (v) => Math.round(v * 1000) / 1000;
const v3 = (a, b, c) => [r3(a), r3(b), r3(c)];

function buildGait(o) {
  const hip = periodic(o.hip.map(([p, d]) => [p, d * D]));
  const knee = periodic(o.knee.map(([p, d]) => [p, d * D]));
  const N = o.samples || 16;
  const tilt = o.pelvisTilt; // anterior pelvic tilt (negative = forward)

  const groundY = (p) => {
    const pz = -o.roll * Math.sin(TAU * (p + 0.1));
    const rl = reach(hip(p), knee(p), o.legZ, pz, -1);
    const rr = reach(hip(p + 0.5), knee(p + 0.5), -o.legZ, pz, 1);
    return Math.max(rl, rr);
  };
  const heightAt = (p) => {
    if (!o.flight) return groundY(p);
    // flight windows: [toeOff, 0.5) and [0.5 + toeOff, 1)
    const half = p % 0.5;
    if (half < o.toeOff) return groundY(p);
    const base = p - half;
    const s = (half - o.toeOff) / (0.5 - o.toeOff);
    const y0 = groundY(base + o.toeOff), y1 = groundY(base + 0.5);
    return y0 + (y1 - y0) * s + o.flight * Math.sin(Math.PI * s);
  };

  // stride: how fast the planted foot sweeps back under the body (left foot, stance only)
  let sweep = 0, stanceT = 0;
  const M = 400;
  for (let i = 0; i < M; i++) {
    const p = i / M, q = (i + 1) / M;
    const pz = -o.roll * Math.sin(TAU * (p + 0.1));
    const planted = o.flight
      ? p < o.toeOff
      : reach(hip(p), knee(p), o.legZ, pz, -1) >= reach(hip(p + 0.5), knee(p + 0.5), -o.legZ, pz, 1) - 1e-4;
    if (!planted) continue;
    sweep += footFwd(hip(p), knee(p)) - footFwd(hip(q), knee(q));
    stanceT += 1 / M;
  }
  const stride = stanceT > 0 ? sweep / stanceT : 1;

  const keys = [];
  for (let i = 0; i <= N; i++) {
    const p = i === N ? 0 : i / N;
    const c = Math.cos(TAU * p);
    const pelvisYaw = -o.yaw * c; // left hip forward with the left leg
    const pelvisRoll = -o.roll * Math.sin(TAU * (p + 0.1)); // swing-side hip drops
    const thoraxYaw = o.thorax * Math.cos(TAU * (p - 0.02)); // right shoulder forward with left leg
    const lean = o.lean + o.leanBob * Math.cos(2 * TAU * (p - 0.12));
    const spineRoll = -pelvisRoll * 0.85;
    const pelvisTilt = tilt + o.tiltBob * Math.cos(2 * TAU * p);
    const armL = o.armBias - o.arm * Math.cos(TAU * (p - o.armLag));
    const armR = o.armBias + o.arm * Math.cos(TAU * (p - o.armLag));
    const hL = hip(p), hR = hip(p + 0.5);
    const pose = {
      pelvisX: r3(-o.sway * Math.sin(TAU * (p + 0.15))),
      pelvisY: r3(heightAt(p)),
      pelvisZ: 0,
      pelvis: v3(pelvisTilt, pelvisYaw, pelvisRoll),
      spine: v3(lean, thoraxYaw - pelvisYaw, spineRoll),
      head: v3(-(lean + pelvisTilt) * 0.75 + o.headX, -thoraxYaw * 0.9, -(pelvisRoll + spineRoll) * 0.9),
      leftLeg: v3(hL - pelvisTilt, 0, o.legZ),
      lKnee: v3(-knee(p), 0, 0),
      rightLeg: v3(hR - pelvisTilt, 0, -o.legZ),
      rKnee: v3(-knee(p + 0.5), 0, 0),
      leftArm: v3(armL, o.armTwist, -o.armOut),
      lElbow: v3(o.elbow + o.elbowAmp * (armL - o.armBias) / Math.max(0.01, o.arm), 0, 0),
      rightArm: v3(armR, -o.armTwist, o.armOut),
      rElbow: v3(o.elbow + o.elbowAmp * (armR - o.armBias) / Math.max(0.01, o.arm), 0, 0),
    };
    keys.push({ t: i / N, pose });
  }
  const legMean = r3(keys.slice(0, N).reduce((a, k) => a + k.pose.leftLeg[0], 0) / N);
  const armMean = r3(o.armBias);
  return { id: o.id, name: o.name, category: "locomotion", mask: "full", duration: o.duration, loop: true, gait: true, stride: r3(stride), legMean, armMean, keys };
}

// relaxed standing: weight settles on one leg (contrapposto), shifts across, breathing, glances
function buildIdle() {
  const N = 24, keys = [];
  const T3 = Math.tanh(2.6);
  for (let i = 0; i <= N; i++) {
    const p = i === N ? 0 : i / N;
    const w = Math.tanh(2.6 * Math.cos(TAU * p)) / T3; // +1 weight on right leg, -1 on left
    const b = Math.sin(TAU * p * 2); // breathing
    const relaxL = Math.max(0, w), relaxR = Math.max(0, -w);
    const pz = 0.04 * w;
    const lLeg = [0.03 + 0.06 * relaxL, 0, -pz * 0.8 - 0.03 * relaxL];
    const rLeg = [0.03 + 0.06 * relaxR, 0, -pz * 0.8 + 0.03 * relaxR];
    const lK = 0.04 + 0.2 * relaxL, rK = 0.04 + 0.2 * relaxR;
    const y = Math.max(reach(lLeg[0], lK, lLeg[2], pz, -1), reach(rLeg[0], rK, rLeg[2], pz, 1));
    const spineZ = -pz * 0.9;
    keys.push({
      t: i / N,
      pose: {
        pelvisX: r3(0.02 * w), pelvisY: r3(y), pelvisZ: 0,
        pelvis: v3(0, 0.03 * w, pz),
        spine: v3(-0.03 + 0.012 * b, -0.02 * w, spineZ),
        head: v3(0.03 + 0.025 * Math.sin(2 * TAU * p + 1) - 0.008 * b, 0.13 * Math.sin(TAU * (p + 0.08)) + 0.05 * Math.sin(3 * TAU * p), -(pz + spineZ) * 0.7),
        leftLeg: v3(...lLeg), lKnee: v3(-lK, 0, 0),
        rightLeg: v3(...rLeg), rKnee: v3(-rK, 0, 0),
        leftArm: v3(0.05 + 0.015 * Math.sin(TAU * p), 0.05, -0.075 - 0.012 * b - 0.02 * relaxR),
        lElbow: v3(0.22 + 0.04 * relaxL, 0, 0),
        rightArm: v3(0.05 - 0.015 * Math.sin(TAU * p), -0.05, 0.075 + 0.012 * b + 0.02 * relaxL),
        rElbow: v3(0.22 + 0.04 * relaxR, 0, 0),
      },
    });
  }
  return { id: "idle", name: "Idle (Relaxed, weight shift + breathing)", category: "locomotion", mask: "full", duration: 9.0, loop: true, keys };
}

export function buildGaitClips() {
  const walk = buildGait({
    id: "walk", name: "Walk (gait data)", duration: 1.06,
    hip: [[0, 27], [0.15, 21], [0.3, 4], [0.45, -12], [0.53, -17], [0.62, -8], [0.72, 12], [0.85, 27], [0.93, 29]],
    knee: [[0, 4], [0.08, 13], [0.15, 18], [0.27, 11], [0.4, 5], [0.5, 12], [0.58, 30], [0.66, 52], [0.74, 62], [0.84, 40], [0.93, 10]],
    yaw: 0.075, roll: 0.05, thorax: 0.07, lean: -0.05, leanBob: 0.012, pelvisTilt: -0.04, tiltBob: 0.015, headX: 0.02,
    sway: 0.022, legZ: 0, arm: 0.3, armBias: 0.04, armLag: 0.04, armOut: 0.07, armTwist: 0.04, elbow: 0.3, elbowAmp: 0.14,
  });
  const jog = buildGait({
    id: "jog", name: "Run (gait data)", duration: 0.74, flight: 0.055, toeOff: 0.25,
    hip: [[0, 28], [0.06, 20], [0.13, 4], [0.2, -14], [0.25, -24], [0.32, -20], [0.42, 0], [0.54, 26], [0.66, 38], [0.78, 38], [0.9, 32]],
    knee: [[0, 10], [0.06, 22], [0.13, 20], [0.2, 12], [0.25, 12], [0.32, 40], [0.42, 82], [0.54, 100], [0.66, 78], [0.78, 40], [0.9, 18]],
    yaw: 0.09, roll: 0.045, thorax: 0.12, lean: -0.12, leanBob: 0.02, pelvisTilt: -0.07, tiltBob: 0.02, headX: 0.04,
    sway: 0.012, legZ: 0.015, arm: 0.55, armBias: 0.12, armLag: 0.03, armOut: 0.11, armTwist: 0.1, elbow: 1.35, elbowAmp: 0.22,
  });
  const run = buildGait({
    id: "run", name: "Sprint (gait data)", duration: 0.56, flight: 0.09, toeOff: 0.17,
    hip: [[0, 24], [0.05, 11], [0.11, -8], [0.17, -28], [0.25, -20], [0.36, 10], [0.46, 34], [0.55, 45], [0.64, 46], [0.74, 41], [0.84, 35], [0.93, 29]],
    knee: [[0, 10], [0.05, 20], [0.11, 17], [0.17, 10], [0.25, 62], [0.36, 112], [0.48, 122], [0.59, 98], [0.7, 60], [0.81, 30], [0.92, 16]],
    yaw: 0.1, roll: 0.04, thorax: 0.16, lean: -0.34, leanBob: 0.025, pelvisTilt: -0.07, tiltBob: 0.025, headX: 0.2,
    sway: 0.008, legZ: 0.02, arm: 0.9, armBias: 0.18, armLag: 0.02, armOut: 0.12, armTwist: 0.12, elbow: 1.42, elbowAmp: 0.32,
  });
  return { walk, jog, run, idle: buildIdle() };
}
