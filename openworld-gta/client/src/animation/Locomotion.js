// =====================================================================================
//  Locomotion: one phase-locked blend of recorded gaits for every speed and direction.
//   walk    forward / back / left / right takes, blended by the direction of travel
//   run     hips turn part of the way toward the travel direction, the feet swing the rest,
//           the chest stays on target; past ~100 degrees the backpedal takes over
//   sprint  its own take
//  Steps are lengthened and shortened by leg IK, so a planted foot moves back exactly as fast
//  as the ground does. The same IK sets feet on steps, kerbs and slopes.
// =====================================================================================
import { mocap, sampleDense } from "./Mocap";
import { BONE_LIST } from "./AnimationClips";

const TAU = Math.PI * 2, PI = Math.PI;
const HX = 0.082, HD = 0.04, TH = 0.39, SH = 0.335, SOFT = 0.703, HARD = 0.7225; // leg length where it starts to resist, and where it ends
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a) => { a = (a + PI) % TAU; return (a < 0 ? a + TAU : a) - PI; };

const BONES = ["pelvis", "spine", "head", "leftArm", "rightArm", "leftLeg", "rightLeg", "lAnkle", "rAnkle"];
const HINGE = ["lElbow", "rElbow", "lKnee", "rKnee"];
const mk = () => {
  const p = { pelvisX: 0, pelvisY: 0.84, pelvisZ: 0, footW: 1 };
  for (const b of [...BONES, ...HINGE]) p[b] = [0, 0, 0];
  return p;
};
function zero(o) { o.pelvisX = o.pelvisY = o.pelvisZ = 0; o.footW = 1; for (const b of BONES) { o[b][0] = o[b][1] = o[b][2] = 0; } for (const b of HINGE) { o[b][0] = o[b][1] = o[b][2] = 0; } }
function acc(o, p, w) {
  o.pelvisX += p.pelvisX * w; o.pelvisY += p.pelvisY * w; o.pelvisZ += p.pelvisZ * w;
  for (let i = 0; i < BONES.length; i++) { const a = o[BONES[i]], b = p[BONES[i]]; a[0] += b[0] * w; a[1] += b[1] * w; a[2] += b[2] * w; }
  for (let i = 0; i < HINGE.length; i++) o[HINGE[i]][0] += p[HINGE[i]][0] * w;
}

// ---- tiny 3x3 maths (row major), Euler order XYZ like three.js
const mE = (o, x, y, z) => {
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  o[0] = c * e; o[1] = -c * f; o[2] = d;
  o[3] = a * f + b * e * d; o[4] = a * e - b * f * d; o[5] = -b * c;
  o[6] = b * f - a * e * d; o[7] = b * e + a * f * d; o[8] = a * c;
  return o;
};
const mul = (o, A, B) => {
  for (let r = 0; r < 9; r += 3) for (let c = 0; c < 3; c++) o[r + c] = A[r] * B[c] + A[r + 1] * B[c + 3] + A[r + 2] * B[c + 6];
  return o;
};
const mulT = (o, A, B) => { // transpose(A) * B
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r] * B[c] + A[r + 3] * B[c + 3] + A[r + 6] * B[c + 6];
  return o;
};
const toE = (m, out) => { // nearest solution to what `out` holds
  const y = Math.asin(clamp(m[2], -1, 1)), x = Math.atan2(-m[5], m[8]), z = Math.atan2(-m[1], m[0]);
  const ax = out[0] + wrap(x - out[0]), az = out[2] + wrap(z - out[2]);
  const bx = out[0] + wrap(x + PI - out[0]), by = PI - y, bz = out[2] + wrap(z + PI - out[2]);
  const da = Math.abs(ax - out[0]) + Math.abs(y - out[1]) + Math.abs(az - out[2]), db = Math.abs(bx - out[0]) + Math.abs(by - out[1]) + Math.abs(bz - out[2]);
  if (da <= db) { out[0] = ax; out[1] = y; out[2] = az; } else { out[0] = bx; out[1] = by; out[2] = bz; }
};
const M = Array.from({ length: 9 }, () => new Float64Array(9));
const S = { l: { ax: 0, ay: 0, az: 0, pole: [0, 0, 0], foot: new Float64Array(9), hx: 0, hy: 0, hz: 0 }, r: { ax: 0, ay: 0, az: 0, pole: [0, 0, 0], foot: new Float64Array(9), hx: 0, hy: 0, hz: 0 } };

/** Reads where both ankles, knees and soles of a pose are (body space). */
export function readLegs(p) {
  const H = mE(M[0], p.pelvis[0], p.pelvis[1], p.pelvis[2]);
  for (const [k, s, leg, knee, ank] of LEGS) {
    const q = S[k];
    q.hx = p.pelvisX + H[0] * s * HX - H[1] * HD; q.hy = p.pelvisY + H[3] * s * HX - H[4] * HD; q.hz = p.pelvisZ + H[6] * s * HX - H[7] * HD;
    const A = mul(M[1], H, mE(M[2], p[leg][0], p[leg][1], p[leg][2]));
    const B = mul(M[3], A, mE(M[2], p[knee][0], 0, 0));
    q.ax = q.hx - A[1] * TH - B[1] * SH; q.ay = q.hy - A[4] * TH - B[4] * SH; q.az = q.hz - A[7] * TH - B[7] * SH;
    q.pole[0] = -A[2]; q.pole[1] = -A[5]; q.pole[2] = -A[8];
    mul(q.foot, B, mE(M[2], p[ank][0], p[ank][1], p[ank][2]));
  }
  return S;
}
const LEGS = [["l", -1, "leftLeg", "lKnee", "lAnkle"], ["r", 1, "rightLeg", "rKnee", "rAnkle"]];

/** Solves both legs of `p` for the ankle targets in S (after the pelvis may have changed). */
export function writeLegs(p) {
  // a foot out of reach comes off the ground at the end of the step, as a real heel does. The hips never
  // drop to follow it: that was a hard jolt through the whole body on every stride.
  const H = mE(M[0], p.pelvis[0], p.pelvis[1], p.pelvis[2]);
  for (const [k, , leg, knee, ank] of LEGS) {
    const q = S[k];
    q.hx = p.pelvisX + H[0] * (k === "l" ? -HX : HX) - H[1] * HD; q.hy = p.pelvisY + H[3] * (k === "l" ? -HX : HX) - H[4] * HD; q.hz = p.pelvisZ + H[6] * (k === "l" ? -HX : HX) - H[7] * HD;
    let dx = q.ax - q.hx, dy = q.ay - q.hy, dz = q.az - q.hz;
    let L = Math.hypot(dx, dy, dz) || 1e-6;
    dx /= L; dy /= L; dz /= L; L = L < SOFT ? Math.max(0.12, L) : SOFT + (HARD - SOFT) * (1 - Math.exp((SOFT - L) / (HARD - SOFT)));
    let px = q.pole[0], py = q.pole[1], pz = q.pole[2];
    const d = px * dx + py * dy + pz * dz; px -= d * dx; py -= d * dy; pz -= d * dz;
    const pl = Math.hypot(px, py, pz) || 1e-6; px /= pl; py /= pl; pz /= pl;
    const ca = clamp((TH * TH + L * L - SH * SH) / (2 * TH * L), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const ux = dx * ca + px * sa, uy = dy * ca + py * sa, uz = dz * ca + pz * sa; // thigh direction
    let fx = dx * L - ux * TH, fy = dy * L - uy * TH, fz = dz * L - uz * TH; const fl = Math.hypot(fx, fy, fz) || 1e-6; fx /= fl; fy /= fl; fz /= fl;
    const flex = Math.acos(clamp(ux * fx + uy * fy + uz * fz, -1, 1));
    // axes: y = -thigh, z = away from the pole, x = y cross z
    let zx = -px, zy = -py, zz = -pz; const zd = zx * -ux + zy * -uy + zz * -uz; zx += zd * ux; zy += zd * uy; zz += zd * uz;
    const zl = Math.hypot(zx, zy, zz) || 1e-6; zx /= zl; zy /= zl; zz /= zl;
    const B = M[4]; B[1] = -ux; B[4] = -uy; B[7] = -uz; B[2] = zx; B[5] = zy; B[8] = zz;
    B[0] = B[4] * zz - B[7] * zy; B[3] = B[7] * zx - B[1] * zz; B[6] = B[1] * zy - B[4] * zx;
    toE(mulT(M[5], H, B), p[leg]);
    p[knee][0] = -flex;
    const C = mul(M[6], B, mE(M[2], -flex, 0, 0));
    toE(mulT(M[7], C, q.foot), p[ank]);
  }
}

const col = (b) => 3 + BONE_LIST.indexOf(b) * 3, LL = col("leftLeg"), RL = col("rightLeg"), LK = col("lKnee"), RK = col("rKnee");
const T1 = mk(), W1 = mk(), R1 = mk();
const smp = (id, ph, o) => sampleDense(mocap.clips[id], ph, o);

export class LocoState {
  constructor() { this.ph = Math.random(); this.back = 0; this.a = 1; this.hz = 1; this.out = mk(); this.dir = 0; this.style = null; this.mix = { w: 1, dw: 0, s: 0, ds: 0 }; }

  /** set off on the foot that fits how he stands now: the phase whose legs are nearest to the current pose (flat pose row) */
  stepOff(kind, v, th, row) {
    const g = this.mix; g.w = kind === "crouch" ? 1 : 1 - sm(1.7, 3.6, v); g.s = g.ds = g.dw = 0;
    // hip and knee angles in the row: see BONE_LIST in AnimationClips
    let best = 1e9, ph = this.ph;
    for (let k = 0; k < 16; k++) {
      this.ph = k / 16;
      const o = this.update(kind, v, th, 0, false);
      const d = (o.leftLeg[0] - row[LL]) ** 2 + (o.rightLeg[0] - row[RL]) ** 2 + 0.6 * ((o.lKnee[0] - row[LK]) ** 2 + (o.rKnee[0] - row[RK]) ** 2);
      if (d < best) { best = d; ph = this.ph; }
    }
    this.ph = ph;
  }

  /** four-way blend of one gait: returns natural stride and period */
  ring(set, th, ph, o) {
    const q = th / (PI / 2), i = Math.floor(q), u = q - i, id = ((i % 4) + 4) % 4, A = set[id], B = set[(id + 1) % 4];
    zero(o); let s = 0, t = 0;
    const c = mocap.clips;
    if (u < 0.999) { acc(o, smp(A, ph, T1), 1 - u); s += c[A].stride * (1 - u); t += c[A].duration * (1 - u); }
    if (u > 0.001) { acc(o, smp(B, ph, T1), u); s += c[B].stride * u; t += c[B].duration * u; }
    this.s = s; this.t = t;
  }

  /** v m/s, th = travel direction against the facing (0 ahead, + right) */
  update(kind, v, th, dt, advance = true) {
    const o = this.out, C = mocap.clips;
    if (advance) this.ph = (this.ph + dt * this.hz) % 1;
    const ph = this.ph;
    // which way the legs run: past ~100 degrees they backpedal, with a dead band so it never flickers
    const lim = this.isBack ? 1.62 : 1.9; this.isBack = Math.abs(th) > lim;
    this.back += ((this.isBack ? 1 : 0) - this.back) * (1 - Math.exp(-14 * dt));
    // the mix of gaits follows the speed with some inertia: a hard stop still takes a step or two through a walk
    const g = this.mix, fwd = Math.abs(th) < 1.2 ? 1 : 0;
    const tW = kind === "crouch" ? 1 : 1 - sm(1.7, 3.6, v), tS = kind === "crouch" ? 0 : sm(4.6, 8.4, v) * fwd;
    if (dt > 0) { // second-order: the change itself starts and ends softly
      const w = 13, h = Math.min(dt, 0.033);
      g.dw += (w * w * (tW - g.w) - 2 * w * g.dw) * h; g.w = clamp(g.w + g.dw * h, 0, 1);
      g.ds += (w * w * (tS - g.s) - 2 * w * g.ds) * h; g.s = clamp(g.s + g.ds * h, 0, 1);
    }
    const wW = g.w, wS = Math.min(g.s, 1 - wW), wJ = Math.max(0, 1 - wW - wS);
    zero(o);
    let vn = 0, hz = 0, sw = 0, turn = 0, foot = 0;
    if (wW > 0.002) {
      const w = this.style && C[this.style] && kind !== "crouch" ? this.style : "lw_f";
      this.ring(kind === "crouch" ? RING_C : [w, "lw_r", "lw_b", "lw_l"], th, ph, W1);
      acc(o, W1, wW); vn += (this.s / this.t) * wW; hz += wW / this.t; sw = wW;
    }
    if (wJ + wS > 0.002) {
      const b = this.back, w = wJ + wS;
      zero(R1); let s = 0, t = 0;
      const put = (id, k) => { if (k > 0.002) { acc(R1, smp(id, ph, T1), k); s += C[id].stride * k; t += C[id].duration * k; } };
      put("lj_f", (wJ / w) * (1 - b)); put("lj_b", (wJ / w) * b); put("ls_f", wS / w);
      const sum = (wJ / w) + (wS / w); s /= sum; t /= sum;
      acc(o, R1, w); vn += (s / t) * w; hz += w / t;
      const phi = this.isBack ? wrap(th + PI) : th;
      this.phi = (this.phi ?? phi) + (phi - (this.phi ?? phi)) * (1 - Math.exp(-13 * dt));
      turn = this.phi * w;
    } else this.phi = undefined;
    vn = Math.max(0.2, vn);
    const q = v / vn, amax = v > 7 ? 1.42 : 1.5;
    const a = clamp(Math.pow(q, 0.58), 0.35, amax);
    this.a += (a - this.a) * (1 - Math.exp(-12 * dt));
    this.hz = Math.min(hz * clamp(q / this.a, 0.3, 2.6), kind === "crouch" ? 2.3 : 2.75);

    // hips take 60% of the turn, the feet the rest, the chest turns back
    const yaw = -turn * 0.6, fy = -turn * 0.4;
    readLegs(o);
    const cx = Math.cos(yaw), sx = Math.sin(yaw);
    if (Math.abs(turn) > 0.01) {
      o.pelvis[1] += yaw; o.spine[1] -= yaw * 0.86; o.head[1] -= yaw * 0.14;
      const px = o.pelvisX, pz = o.pelvisZ; o.pelvisX = px * cx + pz * sx; o.pelvisZ = -px * sx + pz * cx;
    }
    const all = yaw + fy, ca = Math.cos(all), sa = Math.sin(all);
    const td = th, tx = Math.sin(td), tz = -Math.cos(td); // travel direction in body space
    const ch = Math.cos(yaw) * HX, shh = Math.sin(yaw) * HX;
    for (const [k, s] of LEGS) {
      const L = S[k];
      let x = L.ax - s * HX, z = L.az;
      if (Math.abs(all) > 0.005) {
        const nx = x * ca + z * sa, nz = -x * sa + z * ca; x = nx; z = nz;
        rotY(L.foot, ca, sa);
        const p = L.pole, p0 = p[0] * ca + p[2] * sa; p[2] = -p[0] * sa + p[2] * ca; p[0] = p0;
      }
      const along = x * tx + z * tz, more = along * (this.a - 1);
      x += tx * more; z += tz * more;
      L.ax = x + s * ch; L.az = z - s * shh;
      if (this.a > 1.05) L.ay += Math.max(0, L.ay - 0.12) * (this.a - 1) * 0.35; // longer steps swing higher
    }
    writeLegs(o);
    // arms work harder with longer steps
    const ar = 1 + (this.a - 1) * 0.55;
    if (kind !== "crouch") { o.leftArm[0] = 0.1 + (o.leftArm[0] - 0.1) * ar; o.rightArm[0] = 0.1 + (o.rightArm[0] - 0.1) * ar; }
    return o;
  }
}
const RING_C = ["lc_f", "lc_r", "lc_b", "lc_l"];
function rotY(m, c, s) {
  for (let i = 0; i < 3; i++) { const a = m[i], b = m[i + 6]; m[i] = a * c + b * s; m[i + 6] = -a * s + b * c; }
}

/**
 * The feet pass, once per frame after all blending:
 *  - standing, each sole is locked to its spot on the ground; when the body has turned or shifted too far
 *    from it that foot is lifted and set down in its new place, one foot at a time
 *  - walking, the lock lets go softly
 *  - both feet follow the real ground height (stairs, kerbs, slopes); the hips sink to the lower foot
 */
const FLOOR = 0.075; // height of the ankle joint over a flat sole
export function setFeet(p, st, dt, extraDrop, stand) {
  readLegs(p);
  const W = st.W, keyed = p.footW < 0.5;
  if (st.idle) { st.idle = false; st.F = null; }
  const F = st.F || (st.F = { l: foot(), r: foot(), on: false });
  let moved = false;
  if (stand) {
    for (const [n] of LEGS) {
      const q = S[n], f = F[n];
      if (keyed) { // hand-made stances have no ankle data: sole flat, turned the way the knee points
        const a = Math.atan2(-q.pole[0], -q.pole[2]), c = Math.cos(a), s = Math.sin(a), m = q.foot;
        m[0] = c; m[1] = 0; m[2] = s; m[3] = 0; m[4] = 1; m[5] = 0; m[6] = -s; m[7] = 0; m[8] = c;
        if (q.ay < FLOOR + 0.06) q.ay = FLOOR;
      }
      f.wx = W.x + (q.ax * W.c + q.az * W.s) * W.k; f.wz = W.z + (-q.ax * W.s + q.az * W.c) * W.k; // where the stance wants it
      if (!F.on) { // take over from wherever the foot is now
        const ax = q.ax + f.ox, az = q.az + f.oz;
        f.x = W.x + (ax * W.c + az * W.s) * W.k; f.z = W.z + (-ax * W.s + az * W.c) * W.k; f.yaw = W.yaw + f.oy; f.u = 1;
      }
      f.e = Math.hypot(f.wx - f.x, f.wz - f.z); f.ey = Math.abs(wrap(W.yaw - f.yaw));
      if (f.e > 0.9) { f.x = f.wx; f.z = f.wz; f.yaw = W.yaw; f.e = f.ey = 0; f.u = 1; }
    }
    F.on = true;
    if (F.l.u >= 1 && F.r.u >= 1) {
      const need = (f) => f.e / 0.075 + f.ey / 0.42, a = need(F.l), b = need(F.r), n = a > b ? F.l : F.r;
      const settle = Math.max(a, b) > (F.last && F.last !== n ? 0.55 : 1); // the second foot follows sooner, so the stance closes
      if (settle) { n.u = 0; n.fx = n.x; n.fz = n.z; n.fy = n.yaw; n.T = clamp(0.3 - n.e * 0.12 - n.ey * 0.05, 0.19, 0.3); F.last = n; F.rest = 0; }
      else if ((F.rest = (F.rest || 0) + dt) > 0.4) F.last = null;
    }
    for (const [n] of LEGS) {
      const q = S[n], f = F[n];
      let up = 0;
      if (f.u < 1) {
        f.u = Math.min(1, f.u + dt / f.T);
        const t = f.u, e = t * t * t * (t * (6 * t - 15) + 10);
        f.x = f.fx + (f.wx - f.fx) * e; f.z = f.fz + (f.wz - f.fz) * e; f.yaw = f.fy + wrap(W.yaw - f.fy) * e;
        const d = Math.hypot(f.wx - f.fx, f.wz - f.fz);
        up = 16 * t * t * (1 - t) * (1 - t) * Math.min(0.1, 0.03 + d * 0.16);
      }
      const dx = (f.x - W.x) / W.k, dz = (f.z - W.z) / W.k;
      f.ox = dx * W.c - dz * W.s - q.ax; f.oz = dx * W.s + dz * W.c - q.az; f.oy = wrap(f.yaw - W.yaw); f.up = up;
    }
    moved = true;
  } else {
    F.on = false; F.last = null;
    const k = Math.exp(-13 * dt);
    for (const [n] of LEGS) {
      const f = F[n]; f.ox *= k; f.oz *= k; f.oy *= k; f.up *= k; f.u = 1;
      if (Math.abs(f.ox) + Math.abs(f.oz) > 0.004 || Math.abs(f.oy) > 0.01) moved = true;
    }
    if (keyed) return; // a hand-keyed strike or jump keeps its own legs
  }
  if (moved) for (const [n] of LEGS) {
    const q = S[n], f = F[n];
    q.ax += f.ox; q.az += f.oz; q.ay += f.up;
    if (Math.abs(f.oy) > 0.005) {
      const y = clamp(f.oy, -0.9, 0.9), c = Math.cos(y), s = Math.sin(y), a = q.pole, x = a[0];
      rotY(q.foot, c, s);
      const h = y * 0.6, ch = Math.cos(h), sh = Math.sin(h); a[0] = x * ch + a[2] * sh; a[2] = -x * sh + a[2] * ch;
    }
  }
  // ---- ground height under each sole
  const k = 1 - Math.exp(-16 * dt), at = st.at;
  let lo = 0;
  for (const [n] of LEGS) {
    const L = S[n], g = at ? clamp(at(L.ax, L.az), -0.42, 0.42) : 0;
    st[n] = (st[n] || 0) + (g - (st[n] || 0)) * k;
    if (st[n] < lo) lo = st[n];
  }
  st.p = (st.p || 0) + (lo - extraDrop - (st.p || 0)) * k;
  const flat = Math.abs(st.l) < 0.003 && Math.abs(st.r) < 0.003 && Math.abs(st.p) < 0.003;
  const low = Math.min(S.l.ay, S.r.ay) < 0.058;
  if (flat && !moved && !low) return;
  if (low) for (const [n] of LEGS) if (S[n].ay < 0.058) S[n].ay = 0.058; // no sole goes through the floor
  if (!flat) { p.pelvisY += st.p; S.l.ay += st.l; S.r.ay += st.r; }
  writeLegs(p);
  if (stand) p.footW = 1;
}
const foot = () => ({ x: 0, z: 0, yaw: 0, wx: 0, wz: 0, fx: 0, fz: 0, fy: 0, ox: 0, oz: 0, oy: 0, up: 0, u: 1, T: 0.25, e: 0, ey: 0 });

/** Ground under a character for setFeet(): stairs, kerbs, slopes, crates. Call once per frame; null switches it off. */
export function feetOn(anim, mesh, cm, on = true) {
  if (!on) { if (anim.feet) { anim.feet.at = null; anim.feet.W = null; } return; }
  const st = anim.feet || (anim.feet = {}), P = mesh.position, Y = P.y, k = mesh.scale.y || 1;
  // the body stepped up or down in one frame: keep the picture where it was and let it glide there
  const dY = st.Y === undefined ? 0 : (Y - st.Y) / k;
  st.Y = Y;
  if (Math.abs(dY) > 0.015 && Math.abs(dY) < 0.6) { st.l = clamp((st.l || 0) - dY, -0.45, 0.45); st.r = clamp((st.r || 0) - dY, -0.45, 0.45); st.p = clamp((st.p || 0) - dY, -0.45, 0.45); }
  const c = Math.cos(mesh.rotation.y), s = Math.sin(mesh.rotation.y);
  const W = st.W || (st.W = {}); W.x = P.x; W.z = P.z; W.yaw = mesh.rotation.y; W.c = c; W.s = s; W.k = k;
  const sf = window.__SURFACE_HEIGHT__;
  st.at = (dx, dz) => {
    const x = P.x + (dx * c + dz * s) * k, z = P.z + (-dx * s + dz * c) * k;
    let h = sf ? sf(x, z, Y + 0.4) : Y;
    const sup = cm?.getSupportY ? cm.getSupportY(x, z, Y, 0.42, 0.05) : -Infinity;
    if (sup > h) h = sup;
    h = (h - Y) / k;
    return h < -0.45 || h > 0.45 ? 0 : h;
  };
}
