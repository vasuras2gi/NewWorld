// =====================================================================================
//  Rot: blending of joint turns. Poses are written as XYZ angles, but angles must not be mixed
//  number by number: an arm on its way from a guard to a punch would swing round the back and
//  come out twisted. Here two turns are mixed the short way round, like a real joint moves.
// =====================================================================================
const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);

/** XYZ angles r -> quaternion at o[i..i+3] */
export function toQ(r, o, i) {
  const a = r[0] * 0.5, b = r[1] * 0.5, c = r[2] * 0.5;
  const s1 = Math.sin(a), c1 = Math.cos(a), s2 = Math.sin(b), c2 = Math.cos(b), s3 = Math.sin(c), c3 = Math.cos(c);
  o[i] = s1 * c2 * c3 + c1 * s2 * s3;
  o[i + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  o[i + 2] = c1 * c2 * s3 + s1 * s2 * c3;
  o[i + 3] = c1 * c2 * c3 - s1 * s2 * s3;
}

/** quaternion at q[i..] -> XYZ angles in d, written the way that is closest to the angles in ref */
export function toE(q, i, d, ref) {
  const x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3];
  const m = 2 * (x * z + w * y);
  let a, b, c;
  if (m > 0.99999 || m < -0.99999) { b = m > 0 ? Math.PI / 2 : -Math.PI / 2; c = ref[2]; a = Math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + z * z)) + (m > 0 ? -c : c); }
  else {
    b = Math.asin(m);
    a = Math.atan2(-2 * (y * z - w * x), 1 - 2 * (x * x + y * y));
    c = Math.atan2(-2 * (x * y - w * z), 1 - 2 * (y * y + z * z));
  }
  const r0 = ref[0], r1 = ref[1], r2 = ref[2];
  // the same turn has a second spelling: half a turn on both outer angles
  const a1 = r0 + wrap(a - r0), b1 = r1 + wrap(b - r1), c1 = r2 + wrap(c - r2);
  const a2 = r0 + wrap(a + Math.PI - r0), b2 = r1 + wrap(Math.PI - b - r1), c2 = r2 + wrap(c + Math.PI - r2);
  if (Math.abs(a1 - r0) + Math.abs(b1 - r1) + Math.abs(c1 - r2) <= Math.abs(a2 - r0) + Math.abs(b2 - r1) + Math.abs(c2 - r2) + 1e-6) { d[0] = a1; d[1] = b1; d[2] = c1; }
  else { d[0] = a2; d[1] = b2; d[2] = c2; }
}

const _q = new Float64Array(8);
/** d = d moved toward s by w; angles are spelled near `ref` afterwards */
export function mixTurn(d, s, w, ref = d) {
  const e0 = wrap(s[0] - d[0]), e1 = wrap(s[1] - d[1]), e2 = wrap(s[2] - d[2]);
  // close together and far from the pole: number by number is the same thing
  if (Math.abs(e0) + Math.abs(e1) + Math.abs(e2) < 0.35 && Math.abs(d[1]) < 1) {
    d[0] += e0 * w; d[1] += e1 * w; d[2] += e2 * w;
    return;
  }
  toQ(d, _q, 0); toQ(s, _q, 4);
  let k = _q[0] * _q[4] + _q[1] * _q[5] + _q[2] * _q[6] + _q[3] * _q[7], g = 1;
  if (k < 0) { k = -k; g = -1; }
  let u = 1 - w, v = w * g;
  if (k < 0.9995) { const t = Math.acos(k), n = 1 / Math.sin(t); u = Math.sin((1 - w) * t) * n; v = Math.sin(w * t) * n * g; }
  let l = 0;
  for (let i = 0; i < 4; i++) { _q[i] = _q[i] * u + _q[i + 4] * v; l += _q[i] * _q[i]; }
  l = 1 / Math.sqrt(l);
  for (let i = 0; i < 4; i++) _q[i] *= l;
  toE(_q, 0, d, ref);
}

/** the turn that leads from b to a (a * b^-1) as an axis times its angle, into o[k..k+2] */
export function gapOf(a, i, b, j, o, k) {
  const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = -b[j], by = -b[j + 1], bz = -b[j + 2], bw = b[j + 3];
  let x = aw * bx + ax * bw + ay * bz - az * by, y = aw * by - ax * bz + ay * bw + az * bx, z = aw * bz + ax * by - ay * bx + az * bw, w = aw * bw - ax * bx - ay * by - az * bz;
  if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
  const s = Math.sqrt(x * x + y * y + z * z), f = s < 1e-5 ? 2 : (2 * Math.atan2(s, w)) / s;
  o[k] = x * f; o[k + 1] = y * f; o[k + 2] = z * f;
}

/** q[i..] = turn(v[k..]) * q[i..] */
export function addTurn(q, i, x, y, z) {
  const a = Math.sqrt(x * x + y * y + z * z);
  if (a < 1e-7) return;
  const s = Math.sin(a * 0.5) / a, bx = x * s, by = y * s, bz = z * s, bw = Math.cos(a * 0.5);
  const qx = q[i], qy = q[i + 1], qz = q[i + 2], qw = q[i + 3];
  q[i] = bw * qx + bx * qw + by * qz - bz * qy;
  q[i + 1] = bw * qy - bx * qz + by * qw + bz * qx;
  q[i + 2] = bw * qz + bx * qy - by * qx + bz * qw;
  q[i + 3] = bw * qw - bx * qx - by * qy - bz * qz;
}
