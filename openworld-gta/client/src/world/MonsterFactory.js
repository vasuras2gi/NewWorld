// =====================================================================================
//  MonsterFactory — the hell creatures: a skeleton of joints (animated by MonsterBrain) and one skinned body each,
//  modelled in MonsterSculpt.js. Bodies are built once per type and shared by every monster of that type.
//
//  Conventions: model faces -Z, feet at y = 0.  Positive rotation.x on a hanging limb
//  swings it FORWARD; negative rotation.x on a shin/forearm-pivot bends the knee back.
// =====================================================================================
import * as THREE from 'three';
import { chamferBox, turned } from '../utils/Shapes';
import { Sculpt, monsterMaterial, SKIN, HORN, STEEL, CLOTH, ROCK, GLOW } from './MonsterSculpt';

const PI = Math.PI, S2 = [-1, 1], LR = (s) => (s < 0 ? 'L' : 'R'), sin = Math.sin, cos = Math.cos;
const J = (n, k = 1) => { const x = sin(n * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); }; // repeatable random

// joints: where they sit and how the creature is measured. arm / leg: [x, y, upper length, lower length]
const RIG = {
  imp: { S: 0.62, hips: 1.15, torso: 0.12, lean: 0.4, head: [0, 0.68, -0.04], jaw: [0, 0.08, -0.14], arm: [0.4, 0.58, 0.5, 0.55], leg: [0.17, -0.1, 0.46, 0.5], tail: [4, 0.2, 0.26] },
  brute: { S: 1.1, hips: 1.3, torso: 0.2, lean: 0.25, head: [0, 1.14, -0.22], jaw: [0, 0, -0.18], arm: [0.92, 0.95, 0.85, 0.85], leg: [0.3, -0.12, 0.6, 0.55], weapon: [0, -1.1, 0] },
  demon: { S: 0.9, hips: 1.28, torso: 0.15, lean: 0, head: [0, 0.98, -0.02], jaw: [0, 0, -0.14], arm: [0.45, 0.78, 0.6, 0.62], leg: [0.17, -0.1, 0.55, 0.58], tail: [5, 0.2, 0.3], weapon: [0, -0.64, 0], wing: [0.2, 0.78, 0.22] },
  titan: { S: 2.0, hips: 1.5, torso: 0.25, lean: 0.18, head: [0, 1.5, -0.25], jaw: [0, 0, -0.2], arm: [1.15, 1.2, 1.0, 1.0], leg: [0.42, -0.2, 0.6, 0.6] },
  reaper: { S: 1.05, hips: 1.12, torso: 0.12, lean: 0.2, head: [0, 0.66, -0.02], jaw: [0, 0.05, -0.1], arm: [0.34, 0.6, 0.4, 0.45], leg: [0.13, -0.1, 0.46, 0.5] },
  warlord: { S: 1.1, hips: 1.3, torso: 0.2, lean: 0.12, head: [0, 1.1, -0.18], jaw: [0, 0, -0.18], arm: [0.85, 0.95, 0.72, 0.72], leg: [0.27, -0.12, 0.58, 0.55], weapon: [0, -0.85, 0] },
  warlock: { S: 0.95, hips: 1.5, torso: 0.12, lean: 0, head: [0, 0.72, -0.02], jaw: [0, 0.04, -0.1], arm: [0.4, 0.62, 0.46, 0.5], leg: null, weapon: [0, -0.55, 0] },
};

function buildRig(model, q) {
  const R = {}, B = {}, add = (name, parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); B[name] = g; return g; };
  R.hips = add('hips', model, 0, q.hips, 0); R.torso = add('torso', R.hips, 0, q.torso, 0); R.torso.rotation.x = q.lean; R.head = add('head', R.torso, ...q.head); R.jaw = add('jaw', R.head, ...q.jaw);
  for (const s of S2) {
    const l = LR(s), [ax, ay, au, al] = q.arm; R['arm' + l] = add('arm' + l, R.torso, s * ax, ay, 0); R['fore' + l] = add('fore' + l, R['arm' + l], 0, -au, 0); R['hand' + l] = add('hand' + l, R['fore' + l], 0, -al, 0);
    if (q.leg) { const [x, y, u, w] = q.leg; R['leg' + l] = add('leg' + l, R.hips, s * x, y, 0); R['shin' + l] = add('shin' + l, R['leg' + l], 0, -u, 0); R['foot' + l] = add('foot' + l, R['shin' + l], 0, -w, 0); }
    if (q.wing) { const [x, y, z] = q.wing, w = (R['wing' + l] = add('wing' + l, R.torso, s * x, y, z)); w.rotation.y = -s * 0.6; R['wingTip' + l] = add('wingTip' + l, w, s * 1.1, 0.16, 0); }
  }
  if (q.tail) { R.tail = []; let p = R.hips; for (let i = 0; i < q.tail[0]; i++) { p = add('tail' + i, p, 0, i ? 0 : -0.05, i ? q.tail[2] : q.tail[1]); R.tail.push(p); } }
  if (q.weapon) R.weapon = add('weapon', R.foreR, ...q.weapon);
  R.hips.userData.baseY = q.hips; return { R, B };
}

// ------------------------------------------------------------------ anatomy shared by the fleshy ones
/** Trunk: ribcage, chest, belly, lats, trapezius, spine and pelvis. w, d = chest width and depth, h = hip to neck. */
function trunk(K, q, { w, d, col, belly = col, m = 1, gut = 0, neck = 0.1 }) {
  const h = q.head[1], [ax, ay] = q.arm, t = 'torso';
  K.ell(t, [0, h * 0.6, 0.02], [w * 0.44, h * 0.4, d * 0.46], col); K.ell(t, [0, h * 0.2, -0.01 - gut * 0.3], [w * (0.32 + gut * 0.3), h * 0.32, d * (0.38 + gut * 0.35)], belly);
  for (const s of S2) {
    K.ell(t, [s * w * 0.21, h * 0.72, -d * 0.36], [w * 0.215 * m, h * 0.15, d * 0.17 * m], col, [0.2, s * 0.35, s * 0.18]);
    K.cap(t, [s * w * 0.42, h * 0.72, d * 0.08], [s * w * 0.24, h * 0.2, d * 0.1], w * 0.1 * m, w * 0.05, col); K.cap(t, [s * ax * 0.82, ay + 0.02, d * 0.04], [s * neck * 0.7, h * 1.02, d * 0.1], w * 0.075 * m, neck * 0.8, col);
    K.cap(t, [s * w * 0.09, h * 0.9, d * 0.36], [s * w * 0.07, h * 0.05, d * 0.27], w * 0.06 * m, w * 0.045, col); K.ell(t, [s * w * 0.24, h * 0.74, d * 0.3], [w * 0.16, h * 0.17, d * 0.13], col, [0, 0, s * 0.4]);
    K.cap(t, [s * 0.04, h * 0.9, -d * 0.24], [s * ax * 0.85, ay + 0.03, -d * 0.12], w * 0.032, w * 0.04, col); if (!gut) for (let i = 0; i < 3; i++) K.ell(t, [s * w * 0.09, h * (0.12 + i * 0.14), -d * 0.36], [w * 0.085, h * 0.06, d * 0.07], belly);
    for (let i = 0; i < 3; i++) K.cap(t, [s * w * 0.4, h * (0.5 - i * 0.08), -d * 0.08], [s * w * 0.3, h * (0.42 - i * 0.08), -d * 0.32], Math.max(w * 0.03, 0.03), Math.max(w * 0.02, 0.026), col);
    if (q.leg) K.ell('hips', [s * q.leg[0] * 0.85, -0.04, d * 0.22], [w * 0.17, 0.15 + w * 0.08, d * 0.22], col);
  }
  K.cap(t, [0, h * 0.85, 0.03], [0, h * 1.08, q.head[2] * 0.6], neck * 1.05, neck, col); K.ell('hips', [0, 0.02, 0], [w * 0.33, 0.16 + w * 0.06, d * 0.36], col);
}
function arm(K, q, s, w, col, { hand = col, m = 1 } = {}) {
  const l = LR(s), [, , u, f] = q.arm, A = 'arm' + l, F = 'fore' + l;
  K.ell(A, [s * w * 0.12, -w * 0.12, 0], [w * 0.66 * m, w * 0.82, w * 0.66 * m], col); K.cap(A, [0, 0, 0], [0, -u, 0], w * 0.46, w * 0.36, col); K.ell(A, [0, -u * 0.48, -w * 0.26], [w * 0.36 * m, u * 0.27, w * 0.34 * m], col); K.ell(A, [s * w * 0.06, -u * 0.45, w * 0.28], [w * 0.37 * m, u * 0.32, w * 0.3 * m], col);
  K.ell(F, [0, 0, w * 0.12], [w * 0.36, w * 0.38, w * 0.36], col); K.cap(F, [0, 0, 0], [0, -f, 0], w * 0.38, w * 0.24, col); K.ell(F, [s * w * 0.16, -f * 0.26, -w * 0.06], [w * 0.34 * m, f * 0.27, w * 0.36 * m], col); K.ell(F, [-s * w * 0.14, -f * 0.3, w * 0.08], [w * 0.28 * m, f * 0.25, w * 0.3 * m], col);
  K.cap(F, [0, -f * 0.9, 0], [0, -f, 0], w * 0.25, w * 0.27, hand);
}
/** Palm and bent fingers with claws; size = palm width. The hand hangs down, its inside looks to the body. */
function hand(K, s, z, col, claw, { n = 4, len = 1, nail = 0.6, curl = 0.5, fat = 1 } = {}) {
  const b = 'hand' + LR(s); K.ell(b, [0, -z * 0.45, 0], [z * 0.3, z * 0.62, z * 0.52], col);
  for (let i = 0; i < n; i++) {
    const o = ((i / (n - 1)) * 2 - 1) * z * 0.42, L = z * 0.95 * len * (1 - 0.16 * Math.abs(i - (n - 1) / 2)), r = z * 0.115 * fat, y0 = -z * 0.85, c = -s * curl * L, e = [c * 0.75, y0 - L * 0.9, o * 1.35];
    K.tube(b, [[0, y0 + z * 0.25, o * 0.9], [-c * 0.1, y0 - L * 0.32, o * 1.15], [c * 0.2, y0 - L * 0.62, o * 1.28], e], (t) => r * (1.12 - 0.3 * t + 0.16 * Math.abs(cos(t * 3 * PI)) ** 3), { col, kind: SKIN, n: 9, s: 7 });
    if (nail) K.tube(b, [[c * 0.6, y0 - L * 0.8, o * 1.33], [c * 0.95, y0 - L * (0.95 + nail * 0.3), o * 1.38], [c * 1.5, y0 - L * (0.95 + nail * 0.62), o * 1.4]], [r * 0.95, 0.002], { col: claw, col2: 0x1a1512, n: 5, s: 6, pow: 1.3 });
  }
  const r = z * 0.13 * fat; K.tube(b, [[0, -z * 0.25, -z * 0.35], [-s * z * 0.18, -z * 0.6, -z * 0.68], [-s * z * 0.4, -z * 0.98, -z * 0.72]], (t) => r * (1.15 - 0.3 * t), { col, kind: SKIN, n: 6, s: 7 }); if (nail) K.tube(b, [[-s * z * 0.36, -z * 0.92, -z * 0.72], [-s * z * 0.55, -z * (1.1 + nail * 0.3), -z * 0.7]], [r * 0.85, 0.002], { col: claw, col2: 0x1a1512, n: 3, s: 6 });
}
function leg(K, q, s, w, col, { foot = col, m = 1, toes = 3, claw = 0xe8dcc0, hoof = 0, size = 1 } = {}) {
  const l = LR(s), [, , u, f] = q.leg, A = 'leg' + l, B = 'shin' + l, C = 'foot' + l;
  K.cap(A, [0, 0.02, 0], [0, -u, 0], w * 0.56, w * 0.36, col); K.ell(A, [s * w * 0.1, -u * 0.42, -w * 0.22], [w * 0.42 * m, u * 0.4, w * 0.36 * m], col); K.ell(A, [0, -u * 0.45, w * 0.24], [w * 0.38 * m, u * 0.38, w * 0.32 * m], col); K.ell(A, [-s * w * 0.18, -u * 0.72, -w * 0.18], [w * 0.2 * m, u * 0.16, w * 0.2 * m], col);
  K.ell(B, [0, 0, -w * 0.14], [w * 0.3, w * 0.34, w * 0.3], col); K.cap(B, [0, 0, 0], [0, -f, w * 0.05], w * 0.34, w * 0.2, col); K.ell(B, [0, -f * 0.3, w * 0.22], [w * 0.32 * m, f * 0.3, w * 0.3 * m], col); K.cap(B, [0, -f * 0.05, -w * 0.14], [0, -f * 0.9, -w * 0.06], w * 0.16, w * 0.12, col);
  if (hoof) { K.cap(B, [0, -f * 0.8, 0], [0, -f, -w * 0.05], w * 0.25, w * 0.27, foot); for (const t of S2) K.geo(C, new THREE.SphereGeometry(1, 10, 7), { col: hoof, kind: HORN, pos: [t * w * 0.15, -0.01, -w * 0.3], s: [w * 0.17, w * 0.24, w * 0.46], rot: [0.15, -t * 0.12, 0] }); return; }
  const z = w * size; K.ell(C, [0, 0.0, z * 0.12], [z * 0.27, z * 0.25, z * 0.3], foot); K.ell(C, [0, -0.01, -z * 0.35], [z * 0.36, z * 0.17, z * 0.52], foot);
  for (let i = 0; i < toes; i++) { const o = (i / (toes - 1)) * 2 - 1, x = o * z * 0.27, e = -z * (1.02 - 0.12 * Math.abs(o)); K.cap(C, [x * 0.9, -0.01, -z * 0.55], [x * 1.25, -0.03, e], z * 0.13, z * 0.11, foot); K.tube(C, [[x * 1.25, 0, e], [x * 1.35, 0.01, e - z * 0.2], [x * 1.4, -0.05, e - z * 0.38]], [z * 0.085, 0.003], { col: claw, col2: 0x1c1613, n: 4, s: 6 }); }
}
/** Teeth along the curve of a jaw: dir 1 = upwards (lower jaw). */
function teeth(K, b, n, w, y, z, depth, len, dir, col = 0xe9dfc6, fang = 1.7) { for (let i = 0; i < n; i++) { const o = (i / (n - 1)) * 2 - 1, L = len * (Math.abs(Math.abs(o) - 0.55) < 0.14 ? fang : 0.75 + 0.35 * J(i, n)), x = o * w, zz = z + depth * o * o; K.tube(b, [[x, y - dir * len * 0.3, zz], [x * 1.02, y + dir * L * 0.5, zz - len * 0.12], [x * 0.98, y + dir * L, zz + len * 0.05]], [len * 0.19, 0.002], { col: 0xb09a72, col2: col, n: 3, s: 5, fine: i % 2 === 1 }); } }
function eyes(K, x, y, z, r, col, pupil = true) { r *= 0.84; for (const s of S2) { K.ball('head', [s * x, y, z + r * 0.35], r, { col, seg: 12 }); if (pupil) K.ball('head', [s * x, y, z - r * 0.4], [r * 0.2, r * 0.75, r * 0.36], { col: 0x050404, kind: HORN, seg: 8, fine: true }); } }
/** A dry skull with its jaw: z = half height. */
function skull(K, z, c = [0, 0.2, 0], col = 0xd9ceb2) {
  const dk = 0x120d0b, [X, Y, Z] = c, p = (x, y, q) => [X + x * z, Y + y * z, Z + q * z]; K.group(z * 0.1, z * 0.12, HORN);
  K.ell('head', p(0, 0.3, 0.2), [z * 0.72, z * 0.7, z * 0.86], col); K.ell('head', p(0, 0.25, -0.45), [z * 0.55, z * 0.42, z * 0.35], col); K.ell('head', p(0, -0.42, -0.5), [z * 0.36, z * 0.3, z * 0.36], col);
  for (const s of S2) { K.cap('head', p(s * 0.14, 0.12, -0.76), p(s * 0.58, 0.14, -0.52), z * 0.13, z * 0.1, col); K.cap('head', p(s * 0.3, -0.26, -0.68), p(s * 0.66, -0.18, -0.1), z * 0.13, z * 0.08, col); K.cut('head', p(s * 0.29, -0.07, -0.8), [z * 0.21, z * 0.2, z * 0.34], dk, [0, 0, s * 0.25]); K.cut('head', p(s * 0.62, 0.02, -0.15), [z * 0.1, z * 0.24, z * 0.26], dk); }
  K.cut('head', p(0, -0.32, -0.88), [z * 0.1, z * 0.17, z * 0.2], dk); teeth(K, 'head', 8, z * 0.3, Y - z * 0.66, Z - z * 0.72, z * 0.24, z * 0.17, -1, 0xe9dfc6, 1.15);
  const j = K.at.jaw.m.clone().invert().multiply(K.at.head.m), g = (x, y, q) => new THREE.Vector3(...p(x, y, q)).applyMatrix4(j).toArray(); K.group(z * 0.07, z * 0.12, HORN);
  K.cap('jaw', g(-0.3, -1.0, -0.58), g(0.3, -1.0, -0.58), z * 0.14, z * 0.14, col); for (const s of S2) { K.cap('jaw', g(s * 0.3, -1.0, -0.56), g(s * 0.52, -0.82, 0.05), z * 0.14, z * 0.12, col); K.cap('jaw', g(s * 0.52, -0.82, 0.05), g(s * 0.55, -0.25, 0.08), z * 0.12, z * 0.08, col); } const t = g(0, -0.93, -0.7); teeth(K, 'jaw', 8, z * 0.28, t[1], t[2], z * 0.22, z * 0.16, 1, 0xe9dfc6, 1.1);
}
/** Torn cloth hanging round the body: a = [from, to] azimuth (0 front, PI back), top / bottom = [radius x, radius z, y]. */
function cloak(K, b, a, top, bot, { col, col2 = col, folds = 9, deep = 0.05, torn = 0.18, nu = 40, nv = 14, w = null, seed = 1, open = 0 }) {
  K.sheet(b, (u, v) => { const an = a[0] + (a[1] - a[0]) * u, cut = 1 - torn * (0.5 + 0.5 * sin(u * 37 + seed)) * (0.4 + 0.6 * J(Math.round(u * nu), seed)), t = v * cut, f = 1 + deep * (0.25 + t) * (sin(an * folds + seed) + 0.5 * sin(an * folds * 2.3 + 2)), e = t ** 0.8, ro = open * t; return [sin(an + ro) * (top[0] + (bot[0] - top[0]) * e) * f, top[2] + (bot[2] - top[2]) * t, -cos(an + ro) * (top[1] + (bot[1] - top[1]) * e) * f]; }, nu, nv, { col, col2, w, sway: (u, v) => v * v });
}
const box = (K, b, col, pos, s, o = {}) => K.geo(b, chamferBox(...s, o.c ?? 0.02), { col, pos, ...o });
const cyl = (K, b, col, pos, r1, r0, h, o = {}) => K.geo(b, turned(r1, r0, h, o.seg ?? 14), { col, pos, ...o });

// ------------------------------------------------------------------ the seven
const BODY = {
  // wiry, hunched, big-eared, with a whip tail
  imp(K, q) {
    const skin = 0x8f2a20, dark = 0x4a1512, belly = 0xb8683c, bone = 0xd9c9a4, h = 'head';
    K.group(0.022, 0.03); trunk(K, q, { w: 0.68, d: 0.44, col: skin, belly, neck: 0.085 }); for (const s of S2) { arm(K, q, s, 0.155, skin, { hand: dark, m: 1.05 }); hand(K, s, 0.17, dark, bone, { n: 3, len: 1.25, nail: 1.1 }); leg(K, q, s, 0.2, skin, { foot: dark, toes: 3, claw: bone }); }
    for (let i = 0; i < 4; i++) K.cap('tail' + i, [0, 0, -0.02], [0, 0, 0.27], 0.075 - i * 0.014, 0.061 - i * 0.014, skin); for (let i = 0; i < 6; i++) K.tube('torso', [[0, 0.02 + i * 0.12, 0.2], [0, 0.08 + i * 0.12, 0.31], [0, 0.05 + i * 0.12, 0.4]], [0.035, 0.003], { col: dark, col2: bone, n: 5, s: 6, fine: i % 2 === 1 });
    K.ell(h, [0, 0.26, 0.02], [0.25, 0.235, 0.28], skin); K.ell(h, [0, 0.12, -0.17], [0.17, 0.12, 0.18], skin); K.cap(h, [0, 0.2, -0.26], [0, 0.1, -0.43], 0.055, 0.042, skin);
    for (const s of S2) {
      K.cap(h, [s * 0.04, 0.27, -0.27], [s * 0.22, 0.35, -0.14], 0.05, 0.045, dark); K.cap(h, [s * 0.09, 0.13, -0.28], [s * 0.22, 0.17, -0.08], 0.05, 0.04, skin); K.cut(h, [s * 0.115, 0.215, -0.31], [0.062, 0.045, 0.08], 0x1a0505, [0, 0, s * 0.35]); K.ell(h, [s * 0.035, 0.1, -0.42], [0.03, 0.026, 0.04], skin);
      K.sheet(h, (u, v) => { const L = 0.56 * v, wd = 0.13 * sin(PI * Math.min(1, v * 0.85 + 0.15)) * (1 - v * 0.55); return [s * (0.2 + L * 0.9), 0.3 + L * 0.45 + (u - 0.5) * wd * 2.2, 0.04 + v * 0.14 - 0.06 * sin(u * PI) * (1 - v)]; }, 7, 8, { col: skin, col2: dark, kind: SKIN });
      K.tube(h, [[s * 0.12, 0.42, -0.08], [s * 0.2, 0.56, -0.1], [s * 0.21, 0.7, 0.0]], [0.05, 0.004], { col: 0x3a2a22, col2: bone, ring: 7, n: 9 });
    }
    K.cut(h, [0, 0.035, -0.27], [0.15, 0.03, 0.18], 0x240607); teeth(K, h, 9, 0.12, 0.05, -0.33, 0.12, 0.06, -1); eyes(K, 0.112, 0.215, -0.262, 0.036, 0xffb52a);
    K.group(0.018, 0.026); K.cap('jaw', [-0.09, -0.05, -0.1], [0.09, -0.05, -0.1], 0.045, 0.045, skin); K.cap('jaw', [0, -0.07, -0.16], [0, -0.06, -0.2], 0.045, 0.03, skin); for (const s of S2) K.cap('jaw', [s * 0.1, -0.05, -0.09], [s * 0.17, 0.02, 0.12], 0.045, 0.04, skin); K.ell('jaw', [0, -0.015, -0.08], [0.06, 0.018, 0.12], 0x7a1f22); teeth(K, 'jaw', 7, 0.1, -0.015, -0.19, 0.11, 0.06, 1);
    K.geo('tail3', new THREE.ConeGeometry(0.12, 0.3, 4), { col: dark, kind: HORN, pos: [0, 0, 0.38], rot: [PI / 2, 0, 0], s: [1, 1, 0.3] }); K.geo('tail3', new THREE.ConeGeometry(0.06, 0.2, 4), { col: 0xff6a1f, kind: GLOW, pos: [0, 0.0, 0.36], rot: [PI / 2, 0, 0], s: [1, 1, 0.75] });
    cloak(K, 'hips', [-0.6, 0.6], [0.2, 0.19, 0.02], [0.2, 0.26, -0.42], { col: 0x3b2a1c, nu: 12, nv: 7, folds: 11, torn: 0.35 }); cloak(K, 'hips', [PI - 0.55, PI + 0.55], [0.21, 0.24, 0.0], [0.2, 0.3, -0.36], { col: 0x33241a, nu: 12, nv: 7, folds: 11, torn: 0.35, seed: 3 });
  },
  // a mountain of meat with a gut, ram horns, a broken jaw and a bone club
  brute(K, q) {
    const skin = 0x6d3a33, dark = 0x3c1f1d, belly = 0x85503f, bone = 0xd3c5a2, stone = 0x57524b, h = 'head', L = 0x3a2a1e;
    K.group(0.045, 0.062); trunk(K, q, { w: 1.55, d: 1.0, col: skin, belly, gut: 0.6, neck: 0.26, m: 1.1 }); for (const s of S2) { arm(K, q, s, 0.46, skin, { m: 1.12, hand: dark }); hand(K, s, 0.42, dark, bone, { n: 4, len: 0.72, nail: 0.35, fat: 1.45, curl: 0.75 }); leg(K, q, s, 0.52, skin, { foot: dark, hoof: 0x2a2420, m: 1.05 }); }
    K.ell(h, [0, 0.2, 0.04], [0.27, 0.27, 0.3], skin); K.ell(h, [0, 0.08, -0.16], [0.21, 0.14, 0.18], skin); K.cap(h, [0, 0.2, -0.24], [0, 0.11, -0.32], 0.06, 0.075, skin);
    for (const s of S2) {
      K.cap(h, [s * 0.05, 0.28, -0.25], [s * 0.25, 0.3, -0.13], 0.07, 0.06, dark); K.cap(h, [s * 0.14, 0.08, -0.24], [s * 0.25, 0.14, -0.02], 0.065, 0.06, skin); K.cut(h, [s * 0.125, 0.2, -0.3], [0.06, 0.042, 0.08], 0x140606); K.ell(h, [s * 0.05, 0.08, -0.34], [0.04, 0.034, 0.05], skin);
      K.tube(h, [[s * 0.2, 0.36, 0.02], [s * 0.42, 0.5, 0.1], [s * 0.62, 0.36, 0.14], [s * 0.62, 0.08, 0.0], [s * 0.5, 0.02, -0.2], [s * 0.42, 0.14, -0.34]], [0.115, 0.012], { col: 0x4a3b2e, col2: bone, n: 24, s: 10, ring: 15, amp: 0.07 });
      const a = 'arm' + LR(s), f = 'fore' + LR(s); K.shell(a, [s * 0.06, -0.12, 0], [0.46, 0.42, 0.48], [s > 0 ? 0.25 : -PI - 0.0, s > 0 ? PI : -0.25], [0.12, 1.45], 0.1, { col: stone, nu: 16, nv: 9 }); for (let i = 0; i < 3; i++) K.tube(a, [[s * (0.2 + i * 0.02), 0.22, (i - 1) * 0.2], [s * 0.34, 0.42, (i - 1) * 0.25], [s * 0.36, 0.62, (i - 1) * 0.24]], [0.075, 0.005], { col: 0x5a4636, col2: bone, n: 7, ring: 5 });
      for (let i = 0; i < 2; i++) cyl(K, f, i ? 0x4b4640 : L, [0, -0.5 - i * 0.2, 0], 0.235 - i * 0.015, 0.25 - i * 0.02, 0.18, { kind: i ? STEEL : CLOTH, seg: 18, c: 0.02 }); for (let i = 0; i < 6; i++) { const an = i * 1.047; K.tube(f, [[cos(an) * 0.2, -0.7, sin(an) * 0.2], [cos(an) * 0.36, -0.72, sin(an) * 0.36]], [0.035, 0.003], { col: 0x8b8a86, kind: STEEL, n: 2, s: 6, fine: i % 2 === 1 }); }
    }
    eyes(K, 0.122, 0.205, -0.262, 0.036, 0xffc93a, false); K.cut(h, [0, -0.02, -0.22], [0.19, 0.035, 0.2], 0x1f0606); teeth(K, h, 8, 0.15, 0.0, -0.27, 0.12, 0.075, -1);
    K.group(0.03, 0.045); K.cap('jaw', [-0.15, -0.08, -0.1], [0.15, -0.08, -0.1], 0.09, 0.09, skin); for (const s of S2) { K.cap('jaw', [s * 0.17, -0.07, -0.08], [s * 0.24, 0.04, 0.16], 0.085, 0.07, skin); K.tube('jaw', [[s * 0.17, -0.04, -0.18], [s * 0.21, 0.12, -0.24], [s * 0.18, 0.28, -0.2]], [0.045, 0.004], { col: 0xa08a62, col2: bone, n: 7 }); } teeth(K, 'jaw', 7, 0.13, -0.0, -0.19, 0.1, 0.07, 1, 0xd9c9a4, 1);
    // chest plate of riveted iron on straps, belt with a skull, hide apron
    K.shell('torso', [0, 0.72, 0.0], [0.74, 0.62, 0.62], [-0.85, 0.85], [1.0, 1.95], 0.05, { col: stone, nu: 22, nv: 10, warp: (u, v) => 1 + 0.03 * sin(u * PI * 3) }); for (const s of S2) { K.tube('torso', [[s * 0.42, 0.98, -0.42], [s * 0.42, 1.18, -0.02], [s * 0.4, 0.98, 0.44], [s * 0.3, 0.5, 0.54]], [0.05, 0.05], { col: L, kind: CLOTH, n: 10, s: 6, sx: 0.4 }); for (let i = 0; i < 4; i++) K.ball('torso', [s * (0.14 + i * 0.12), 0.98 - i * 0.02, -0.6 + i * i * 0.022], 0.025, { col: 0x9a958a, kind: STEEL, seg: 7, fine: true }); }
    cyl(K, 'hips', L, [0, 0.1, 0], 0.6, 0.58, 0.16, { kind: CLOTH, seg: 24, s: [1, 1, 0.82] }); trophy(K, 'hips', [0, 0.1, -0.56], 0.13);
    cloak(K, 'hips', [-0.7, 0.7], [0.56, 0.5, 0.06], [0.5, 0.62, -0.78], { col: 0x4a3524, col2: 0x2c2018, nu: 18, nv: 9, torn: 0.3 }); cloak(K, 'hips', [PI - 0.8, PI + 0.8], [0.57, 0.5, 0.06], [0.5, 0.6, -0.7], { col: 0x42301f, col2: 0x2c2018, nu: 18, nv: 9, torn: 0.3, seed: 4 });
    // the club: a thigh bone bound with hide, a stone head, spikes
    K.tube('weapon', [[0, 0.25, 0], [0, -0.5, 0.01], [0, -1.35, 0]], (t) => 0.085 + 0.035 * t * t + 0.02 * (1 - t) ** 6, { col: 0xb9a77f, kind: HORN, n: 12, s: 10 }); for (let i = 0; i < 5; i++) K.geo('weapon', new THREE.TorusGeometry(0.098, 0.022, 5, 12), { col: L, kind: CLOTH, pos: [0, 0.1 - i * 0.055, 0], rot: [PI / 2, 0.1, 0], fine: true });
    K.group(0.03, 0.055, ROCK); for (let i = 0; i < 7; i++) K.box('weapon', [(J(i, 1) - 0.5) * 0.2, -1.5 + (J(i, 2) - 0.5) * 0.36, (J(i, 3) - 0.5) * 0.2], [0.17, 0.17, 0.17], 0.03, 0x55504a, [J(i, 4) * 3, J(i, 5) * 3, 0]); for (let i = 0; i < 9; i++) { const a = i * 2.4, y = -1.34 - (i % 3) * 0.16; K.tube('weapon', [[cos(a) * 0.18, y, sin(a) * 0.18], [cos(a) * 0.34, y, sin(a) * 0.34], [cos(a) * 0.48, y - 0.04, sin(a) * 0.48]], [0.06, 0.004], { col: 0x5a4a38, col2: bone, n: 4, s: 6 }); }
  },
  // lean, tall, armoured in its own hide; real bat wings
  demon(K, q) {
    const skin = 0x3a2338, dark = 0x1c111f, belly = 0x54334a, bone = 0xb9aa98, glow = 0x6be7ff, fire = 0xff6a14, h = 'head';
    K.group(0.026, 0.036); trunk(K, q, { w: 0.86, d: 0.5, col: skin, belly, neck: 0.1, m: 1.05 }); for (const s of S2) { arm(K, q, s, 0.2, skin, { hand: dark, m: 1.08 }); hand(K, s, 0.19, dark, 0x8b7f78, { n: 4, len: 1.15, nail: 0.95 }); leg(K, q, s, 0.25, skin, { foot: dark, hoof: 0x17110f }); }
    for (let i = 0; i < 5; i++) K.cap('tail' + i, [0, 0, -0.02], [0, 0, 0.31], 0.085 - i * 0.012, 0.073 - i * 0.012, skin); for (let i = 0; i < 6; i++) K.tube('torso', [[0, 0.1 + i * 0.13, 0.22], [0, 0.17 + i * 0.13, 0.33], [0, 0.13 + i * 0.13, 0.42]], [0.04, 0.003], { col: dark, col2: bone, n: 5, s: 6, fine: i % 2 === 1 });
    K.ell(h, [0, 0.27, 0.03], [0.19, 0.21, 0.24], skin); K.ell(h, [0, 0.13, -0.16], [0.13, 0.11, 0.17], skin); K.cap(h, [0, 0.27, -0.2], [0, 0.12, -0.31], 0.045, 0.042, skin); K.cap(h, [0, 0.46, 0.12], [0, 0.4, -0.12], 0.04, 0.03, dark);
    for (const s of S2) {
      K.cap(h, [s * 0.035, 0.27, -0.21], [s * 0.18, 0.34, -0.09], 0.045, 0.04, dark); K.cap(h, [s * 0.09, 0.14, -0.22], [s * 0.19, 0.2, -0.02], 0.045, 0.035, skin); K.cut(h, [s * 0.095, 0.225, -0.25], [0.055, 0.032, 0.07], 0x050308, [0, 0, s * 0.35]); K.cap(h, [s * 0.1, 0.0, -0.1], [s * 0.17, 0.12, 0.06], 0.05, 0.04, skin);
      K.tube(h, [[s * 0.13, 0.4, -0.04], [s * 0.3, 0.56, 0.02], [s * 0.46, 0.68, 0.2], [s * 0.5, 0.86, 0.42], [s * 0.42, 1.06, 0.5]], [0.075, 0.005], { col: 0x241b1c, col2: bone, n: 22, s: 10, ring: 14, amp: 0.07 }); K.tube(h, [[s * 0.18, 0.24, 0.02], [s * 0.28, 0.28, 0.08], [s * 0.38, 0.38, 0.16]], [0.05, 0.004], { col: skin, col2: dark, kind: SKIN, n: 6, s: 7, sx: 0.45 });
      K.tube('arm' + LR(s), [[s * 0.05, 0.05, 0], [s * 0.14, 0.2, 0.02], [s * 0.16, 0.36, 0.06]], [0.06, 0.004], { col: 0x2a1f22, col2: bone, n: 7, ring: 5 }); K.tube('fore' + LR(s), [[0, -0.02, 0.05], [0, 0.06, 0.18], [0, 0.18, 0.25]], [0.04, 0.003], { col: 0x2a1f22, col2: bone, n: 5 });
    }
    eyes(K, 0.094, 0.225, -0.212, 0.027, glow); K.cut(h, [0, 0.03, -0.2], [0.11, 0.022, 0.16], 0x10040c); teeth(K, h, 9, 0.085, 0.045, -0.27, 0.11, 0.055, -1); K.group(0.02, 0.028); K.cap('jaw', [-0.05, -0.05, -0.11], [0.05, -0.05, -0.11], 0.04, 0.04, skin); K.tube('jaw', [[0, -0.08, -0.12], [0, -0.17, -0.17], [0, -0.23, -0.14]], [0.03, 0.003], { col: dark, col2: bone, n: 4, s: 6 }); for (const s of S2) K.cap('jaw', [s * 0.06, -0.05, -0.09], [s * 0.13, 0.03, 0.12], 0.04, 0.035, skin); teeth(K, 'jaw', 7, 0.07, -0.02, -0.14, 0.09, 0.05, 1);
    // burning runes cut into the chest
    for (const [a, b] of [[[0, 0.78, -0.262], [0, 0.4, -0.25]], [[-0.17, 0.66, -0.268], [0, 0.56, -0.262]], [[0.17, 0.66, -0.268], [0, 0.56, -0.262]], [[-0.12, 0.46, -0.25], [0.12, 0.46, -0.25]]]) K.tube('torso', [a, a.map((v, i) => (v + b[i]) / 2 - (i === 2 ? 0.012 : 0)), b], (t) => 0.013 * sin(PI * (0.12 + t * 0.76)), { col: glow, kind: GLOW, n: 4, s: 5 });
    // wings: arm, wrist with a thumb claw, four fingers, membrane sagging between them
    for (const s of S2) {
      const w = 'wing' + LR(s), t = 'wingTip' + LR(s), W = [1.1, 0.16], T = [[2.05, 1.0], [2.25, 0.05], [1.9, -1.0], [1.2, -1.6]], blend = (x) => { const k = Math.min(1, Math.max(0, (x - 0.9) / 0.4)); return { [w]: 1 - k, [t]: k }; };
      K.tube(w, [[0, 0, 0], [s * 0.42, -0.14, 0.03], [s * W[0], W[1], 0]], (v) => 0.062 - 0.02 * v + 0.018 * Math.abs(cos(v * PI * 1.4)) ** 4, { col: skin, kind: SKIN, n: 10, s: 8, w: (u, v) => blend(v * W[0]) }); K.tube(w, [[s * 1.1, 0.2, 0], [s * 1.16, 0.38, -0.03], [s * 1.08, 0.5, -0.1]], [0.035, 0.003], { col: 0x2a1f22, col2: bone, n: 5, w: () => ({ [t]: 1 }) });
      const rib = T.map(([x, y], i) => { const mx = (W[0] + x) / 2 + (y - W[1]) * 0.1, my = (W[1] + y) / 2 + 0.12 * (1 + i * 0.3), c = new THREE.CatmullRomCurve3([[W[0], W[1]], [mx, my], [x, y]].map(([a, b]) => new THREE.Vector3(s * a, b, 0))); K.tube(w, [[s * W[0], W[1], 0], [s * mx, my, 0], [s * x, y, 0]], [0.03, 0.007], { col: skin, col2: dark, kind: SKIN, n: 10, s: 6, w: (u, v) => blend(c.getPoint(v).x * s) }); return (v) => c.getPoint(v); });
      const body = (v) => new THREE.Vector3(s * (0.02 + 0.05 * v), 0.0 - 0.75 * v, 0.02 - 0.1 * v), armC = (v) => new THREE.Vector3(s * W[0] * v, W[1] * v * v - 0.16 * sin(PI * v) * 0.8, 0.02), pane = (A, B, nu) => K.sheet(w, (u, v) => { const k = v * (1 - 0.2 * sin(PI * u)), p = A(k).lerp(B(k), u); p.z += 0.12 * sin(PI * u) * v; return p.toArray(); }, nu, 9, { col: 0x4a1f38, col2: 0x2a0f22, kind: SKIN, w: (u, v) => { const k = v * (1 - 0.2 * sin(PI * u)); return blend(A(k).lerp(B(k), u).x * s); } });
      for (let i = 0; i < 3; i++) pane(rib[i], rib[i + 1], 7); K.sheet(w, (u, v) => { const top = armC(u), low = body(1).lerp(rib[3](1), u); low.y += 0.3 * sin(PI * u); const p = top.lerp(low, v); if (u > 0.98) p.copy(rib[3](v)); p.z += 0.13 * sin(PI * u) * sin(PI * v * 0.7); return p.toArray(); }, 12, 10, { col: 0x4a1f38, col2: 0x2a0f22, kind: SKIN, w: (u, v) => blend(armC(u).lerp(body(1).lerp(rib[3](1), u), v).x * s) });
    }
    K.geo('tail4', new THREE.ConeGeometry(0.13, 0.36, 4), { col: 0x2a1f22, kind: HORN, pos: [0, 0, 0.42], rot: [PI / 2, 0, 0], s: [1, 1, 0.28] });
    // sword: black fullered blade with fire inside, horn guard
    K.tube('weapon', [[0, 0.17, 0], [0, 0, 0], [0, -0.17, 0]], [0.034, 0.03], { col: 0x2a1c16, kind: CLOTH, n: 8, s: 8, ring: 6, amp: 0.1 }); K.ball('weapon', [0, 0.2, 0], 0.05, { col: 0x54505a, kind: STEEL }); K.tube('weapon', [[0, -0.1, -0.26], [0, -0.2, -0.1], [0, -0.21, 0], [0, -0.2, 0.1], [0, -0.1, 0.26]], (t) => 0.012 + 0.034 * sin(PI * t), { col: 0x3b3640, kind: STEEL, n: 12, s: 7 });
    for (const s of S2) K.sheet('weapon', (u, v) => { const y = -0.2 - v * 2.25, wd = v > 0.86 ? 0.088 * (1 - (v - 0.86) / 0.14) : 0.088 - 0.012 * sin(v * 24) * v, x = Math.abs(u * 2 - 1); return [s * (0.024 * (1 - x) - (x < 0.3 ? 0.012 : 0)) * (v > 0.95 ? 0.4 : 1), y, (u * 2 - 1) * wd]; }, 8, 26, { col: 0x26222c, kind: STEEL, edge: (u) => (Math.abs(u * 2 - 1) > 0.8 ? 1 : 0) });
    for (const s of S2) K.tube('weapon', [[s * 0.012, -0.3, 0], [s * 0.012, -1.2, 0], [s * 0.012, -2.05, 0]], [0.017, 0.004], { col: fire, kind: GLOW, n: 6, s: 5 }); cloak(K, 'hips', [-0.5, 0.5], [0.24, 0.22, 0.03], [0.22, 0.32, -0.68], { col: 0x2a1224, nu: 12, nv: 9, torn: 0.35 }); cloak(K, 'hips', [PI - 0.6, PI + 0.6], [0.26, 0.24, 0.0], [0.24, 0.36, -0.62], { col: 0x2a1224, nu: 12, nv: 9, torn: 0.35, seed: 5 }); cyl(K, 'hips', 0x3a2a22, [0, 0.05, 0], 0.27, 0.275, 0.09, { kind: CLOTH, seg: 20, s: [1.04, 1, 0.9] });
  },
  // living rock around a furnace
  titan(K, q) {
    const a = 0x4b453f, b = 0x322e2b, c = 0x635b52, bone = 0x8b8172, h = 'head'; K.group(0.03, 0.085, ROCK);
    const pile = (bn, n, ctr, sp, r, seed, col = a) => { for (let i = 0; i < n; i++) { const p = ctr.map((v, k) => v + (J(i + seed, k + 1) * 2 - 1) * sp[k]), s = r * (0.7 + 0.6 * J(i + seed, 7)); K.box(bn, p, [s, s * (0.75 + 0.4 * J(i + seed, 8)), s * (0.8 + 0.3 * J(i + seed, 9))], s * 0.2, [a, b, c, col][Math.floor(J(i + seed, 6) * 4)], [J(i + seed, 3) * 3, J(i + seed, 4) * 3, J(i + seed, 5) * 3]); } };
    K.ell('torso', [0, 0.75, 0.05], [0.85, 0.72, 0.6], b); K.ell('hips', [0, 0.05, 0], [0.52, 0.38, 0.42], b); K.ell('torso', [0, 0.15, 0], [0.55, 0.4, 0.42], b); pile('torso', 9, [0, 0.95, -0.2], [0.55, 0.3, 0.25], 0.3, 1); pile('torso', 8, [0, 0.95, 0.42], [0.65, 0.45, 0.12], 0.3, 20, b); pile('torso', 6, [0, 0.35, -0.2], [0.35, 0.2, 0.15], 0.2, 40, c); pile('hips', 6, [0, 0, 0], [0.45, 0.12, 0.3], 0.24, 50);
    for (const s of S2) {
      const l = LR(s), sd = s > 0 ? 100 : 200; K.ell('arm' + l, [0, 0, 0], [0.5, 0.45, 0.48], b); pile('arm' + l, 6, [s * 0.12, 0.12, 0], [0.22, 0.18, 0.26], 0.27, sd); K.cap('arm' + l, [0, 0, 0], [0, -1.0, 0], 0.32, 0.25, a); pile('arm' + l, 5, [0, -0.55, 0], [0.12, 0.3, 0.12], 0.22, sd + 10); K.cap('fore' + l, [0, 0, 0], [0, -0.95, 0], 0.28, 0.33, a); pile('fore' + l, 7, [0, -0.6, 0], [0.16, 0.32, 0.16], 0.26, sd + 20);
      K.box('hand' + l, [0, -0.32, 0], [0.34, 0.36, 0.38], 0.1, a, [0.1, 0.2, 0.05]); for (let i = 0; i < 4; i++) { K.box('hand' + l, [-s * 0.08, -0.66, (i - 1.5) * 0.2], [0.13, 0.17, 0.09], 0.04, c, [0, 0.1, s * 0.3]); K.box('hand' + l, [-s * 0.26, -0.72, (i - 1.5) * 0.19], [0.1, 0.13, 0.085], 0.03, b, [0, 0, s * 0.9]); } K.box('hand' + l, [-s * 0.2, -0.36, -0.42], [0.13, 0.2, 0.12], 0.04, c, [0.4, 0, s * 0.5]);
      K.cap('leg' + l, [0, 0, 0], [0, -0.6, 0], 0.38, 0.3, a); pile('leg' + l, 5, [0, -0.3, -0.05], [0.16, 0.22, 0.16], 0.24, sd + 30); K.cap('shin' + l, [0, 0, 0], [0, -0.55, 0], 0.3, 0.32, a); pile('shin' + l, 5, [0, -0.25, 0], [0.14, 0.2, 0.14], 0.24, sd + 40); K.box('foot' + l, [0, 0.02, -0.16], [0.36, 0.16, 0.5], 0.07, b, [0, s * -0.1, 0]); for (let i = 0; i < 3; i++) K.box('foot' + l, [(i - 1) * 0.24, -0.02, -0.66], [0.11, 0.12, 0.17], 0.04, c, [0.1, (1 - i) * 0.12, 0]);
      for (let i = 0; i < 4; i++) K.tube('arm' + l, [[s * (0.1 + i * 0.1), 0.3, (i - 1.5) * 0.2], [s * (0.2 + i * 0.13), 0.62 + J(i, sd) * 0.2, (i - 1.5) * 0.24], [s * (0.18 + i * 0.14), 0.95 + J(i, sd) * 0.35, (i - 1.5) * 0.24 + 0.1]], [0.13, 0.01], { col: b, col2: c, kind: ROCK, n: 6, s: 5 });
      K.tube(h, [[s * 0.24, 0.4, 0], [s * 0.55, 0.52, 0.02], [s * 0.72, 0.8, -0.1], [s * 0.6, 1.1, -0.28]], [0.14, 0.012], { col: b, col2: bone, kind: HORN, n: 14, s: 8, ring: 9, amp: 0.08 });
    }
    for (let i = 0; i < 6; i++) K.tube('torso', [[(i % 2 ? 1 : -1) * 0.16, 0.35 + i * 0.2, 0.55], [(i % 2 ? 1 : -1) * 0.2, 0.55 + i * 0.22, 0.95], [(i % 2 ? 1 : -1) * 0.18, 0.95 + i * 0.22, 1.15]], [0.16, 0.012], { col: b, col2: c, kind: ROCK, n: 5, s: 5 });
    K.ell(h, [0, 0.22, 0], [0.34, 0.32, 0.34], a); K.box(h, [0, 0.4, -0.22], [0.38, 0.09, 0.16], 0.03, b, [0.25, 0, 0]); K.box(h, [0, 0.13, -0.28], [0.1, 0.16, 0.12], 0.03, c, [0.2, 0, 0]); for (const s of S2) { K.box(h, [s * 0.26, 0.08, -0.18], [0.1, 0.14, 0.18], 0.03, c, [0, s * 0.3, s * 0.2]); K.cut(h, [s * 0.17, 0.25, -0.36], [0.11, 0.06, 0.14], 0x2a0a02, [0, 0, s * 0.3]); } K.cut('torso', [0, 0.78, -0.82], [0.3, 0.34, 0.24], 0x5a1402);
    eyes(K, 0.165, 0.25, -0.29, 0.06, 0xffb52e, false); K.ball('torso', [0, 0.78, -0.6], [0.27, 0.3, 0.1], { col: 0xff5210, seg: 14 }); K.ball('torso', [0, 0.78, -0.65], [0.14, 0.17, 0.08], { col: 0xffd070, seg: 10 }); for (let i = 0; i < 7; i++) { const an = i * 0.9; K.tube('torso', [[cos(an) * 0.34, 0.78 + sin(an) * 0.38, -0.7], [cos(an) * 0.2, 0.78 + sin(an) * 0.22, -0.82], [cos(an) * 0.08, 0.78 + sin(an) * 0.1, -0.78]], [0.06, 0.008], { col: b, col2: c, kind: ROCK, n: 4, s: 5 }); }
    K.group(0.025, 0.07, ROCK); K.box('jaw', [0, -0.08, -0.12], [0.26, 0.09, 0.2], 0.03, b); for (const s of S2) K.box('jaw', [s * 0.24, -0.02, 0.05], [0.08, 0.13, 0.2], 0.03, a); teeth(K, 'jaw', 6, 0.2, 0.0, -0.27, 0.12, 0.15, 1, 0x9a8f7e, 1.2); K.ball('jaw', [0, 0.02, -0.06], [0.2, 0.03, 0.18], { col: 0xff4a0c }); teeth(K, h, 6, 0.2, 0.0, -0.3, 0.12, 0.12, -1, 0x9a8f7e, 1.2);
  },
  // a skull in a hood, wrapped bones, scythe blades on the arms
  reaper(K, q) {
    const robe = 0x24202b, robe2 = 0x3a3143, bone = 0xc9bd9f, wrap = 0x4b443b, glow = 0x5dffb0, steel = 0x6d7480; K.group(0.018, 0.027); trunk(K, q, { w: 0.5, d: 0.3, col: 0x2a2526, neck: 0.055, m: 0.85 });
    for (const s of S2) {
      const l = LR(s), f = 'fore' + l; arm(K, q, s, 0.115, wrap, { hand: bone, m: 0.9 }); hand(K, s, 0.12, 0xa89c80, 0x2a2422, { n: 4, len: 1.5, nail: 0.8, fat: 0.8 }); leg(K, q, s, 0.16, 0x25212a, { foot: 0x17141a, toes: 2, claw: 0x6d7480, size: 0.95 });
      K.shell('arm' + l, [s * 0.02, -0.03, 0], [0.13, 0.13, 0.14], [s > 0 ? 0.1 : -PI, s > 0 ? PI : -0.1], [0.1, 1.5], 0.12, { col: 0x3a3a42, nu: 12, nv: 7 }); K.tube('arm' + l, [[s * 0.06, 0.07, 0], [s * 0.14, 0.17, 0.03], [s * 0.15, 0.3, 0.07]], [0.035, 0.003], { col: 0x3a3a42, kind: STEEL, n: 5 }); cyl(K, f, 0x34343c, [0, -0.27, 0], 0.062, 0.052, 0.24, { seg: 12 }); for (let i = 0; i < 3; i++) K.geo(f, new THREE.TorusGeometry(0.058, 0.009, 5, 12), { col: 0x5c4a34, kind: CLOTH, pos: [0, -0.18 - i * 0.08, 0], rot: [PI / 2, 0, 0], fine: true });
      // the blade: a crescent running forward under the arm
      const arc = (t) => { const an = -0.35 + t * 1.75; return [-0.12 - 0.95 * sin(an) * 0.62 - 0.1, -0.05 - 0.98 * sin(an * 0.92)]; };
      for (const d of S2) K.sheet(f, (u, v) => { const [y, z] = arc(v), [y2, z2] = arc(Math.min(1, v + 0.01)), ty = y2 - y, tz = z2 - z, n = Math.hypot(ty, tz) || 1, wd = 0.15 * (1 - v ** 2.2) + 0.002, k = u - 0.35; return [s * 0.075 + d * 0.011 * (u < 0.5 ? 1 : (1 - u) * 2) * (1 - v * 0.7), y - (tz / n) * k * wd * -1, z + (ty / n) * k * wd * -1]; }, 5, 18, { col: steel, kind: STEEL, edge: (u) => (u > 0.75 ? 1 : 0) });
      K.tube(f, [0.12, 0.4, 0.7].map((t) => [s * 0.09, arc(t)[0], arc(t)[1]]), [0.009, 0.003], { col: glow, kind: GLOW, n: 6, s: 5 });
    }
    skull(K, 0.17, [0, 0.19, -0.02], bone); eyes(K, 0.05, 0.178, -0.115, 0.018, glow, false);
    // hood, collar, cloak, chains
    K.sheet('head', (u, v) => { const a = 0.55 + (2 * PI - 1.1) * u, p = 0.05 + v * 2.15, k = 1 + 0.03 * sin(u * 40) * v, fr = cos(a) > 0 ? 1.18 : 1; return [sin(a) * sin(p) * 0.25 * k, 0.21 + cos(p) * 0.3 + (cos(a) > 0 ? 0.03 : 0) + 0.05 * (1 - v), 0.02 - cos(a) * sin(p) * 0.27 * fr * k + (1 - v) ** 3 * 0.12]; }, 30, 14, { col: robe2, col2: robe });
    K.sheet('torso', (u, v) => { const a = 0.35 + (2 * PI - 0.7) * u, r = 0.15 + v * 0.17; return [sin(a) * (r + 0.05 * v) * (1 + 0.04 * sin(u * 50)), 0.72 - v * 0.17 - 0.03 * sin(v * PI), -cos(a) * r * 0.85 + 0.01]; }, 30, 5, { col: robe2, col2: robe });
    cloak(K, 'torso', [0.95, 2 * PI - 0.95], [0.27, 0.17, 0.66], [0.52, 0.55, -1.0], { col: robe2, col2: 0x18141f, nu: 54, nv: 18, folds: 10, deep: 0.07, torn: 0.3, w: (u, v) => { const k = Math.min(1, Math.max(0, v * 2.2 - 0.6)); return { torso: 1 - k, hips: k }; } });
    cloak(K, 'hips', [-0.55, 0.55], [0.19, 0.16, 0.05], [0.2, 0.24, -0.75], { col: robe, nu: 14, nv: 10, torn: 0.4 }); for (let i = 0; i < 4; i++) for (const s of S2) K.tube('torso', [[s * 0.21, 0.5 - i * 0.075, 0.02], [s * 0.17, 0.47 - i * 0.075, -0.12], [s * 0.02, 0.45 - i * 0.075, -0.175]], [0.018, 0.013], { col: bone, n: 7, s: 6 }); K.tube('torso', [[0, 0.56, -0.17], [0, 0.4, -0.182], [0, 0.22, -0.17]], [0.02, 0.012], { col: bone, n: 5, s: 6 }); K.ball('torso', [0, 0.36, -0.13], 0.045, { col: glow }); cyl(K, 'hips', 0x3a2c20, [0, 0.08, 0], 0.185, 0.19, 0.06, { kind: CLOTH, seg: 18, s: [1, 1, 0.8] }); box(K, 'hips', 0x7d7460, [0, 0.08, -0.155], [0.07, 0.07, 0.02], { c: 0.008 });
  },
  // full plate, sword and tower shield
  warlord(K, q) {
    const st = 0x4a4c55, sl = 0x676a75, sd = 0x2a2b32, red = 0x5e141a, bone = 0xc9b88f, lava = 0xff5a14, gold = 0x8a6a32, h = 'head', L = 0x2c211a; K.group(0.035, 0.055, CLOTH); trunk(K, q, { w: 1.2, d: 0.78, col: 0x1f1d20, neck: 0.17 }); for (const s of S2) { arm(K, q, s, 0.33, 0x1f1d20); leg(K, q, s, 0.4, 0x1f1d20, { hoof: sd }); }
    // cuirass: breastplate with a keel, backplate, gorget, faulds
    const keel = (u, v) => 1 + 0.07 * Math.exp(-(((u - 0.5) * 9) ** 2)) * (1 - v * 0.5); K.shell('torso', [0, 0.6, 0.0], [0.62, 0.62, 0.46], [-1.35, 1.35], [0.62, 2.35], 0.06, { col: st, nu: 30, nv: 14, warp: keel }); K.shell('torso', [0, 0.6, 0.02], [0.63, 0.63, 0.47], [PI - 1.4, PI + 1.4], [0.55, 2.35], 0.06, { col: sd, nu: 24, nv: 12 }); K.shell('torso', [0, 1.02, -0.04], [0.33, 0.2, 0.32], [-PI, PI], [0.95, 1.75], 0.09, { col: sl, nu: 26, nv: 6 });
    for (let i = 0; i < 3; i++) K.shell('hips', [0, 0.26 - i * 0.12, 0], [0.56 + i * 0.035, 0.22, 0.44 + i * 0.035], [-PI, PI], [1.35, 1.95], 0.06, { col: i % 2 ? sd : st, nu: 30, nv: 5 }); cyl(K, 'hips', L, [0, 0.16, 0], 0.55, 0.55, 0.08, { kind: CLOTH, seg: 26, s: [1, 1, 0.8] }); box(K, 'hips', gold, [0, 0.16, -0.45], [0.2, 0.15, 0.05]);
    for (const s of S2) {
      const l = LR(s), A = 'arm' + l, F = 'fore' + l, G = 'leg' + l, N = 'shin' + l, side = s > 0 ? [-0.5, PI + 0.5] : [-PI - 0.5, 0.5];
      for (let i = 0; i < 3; i++) K.shell(A, [s * (0.04 + i * 0.01), 0.02 - i * 0.12, 0], [0.4 - i * 0.045, 0.3, 0.42 - i * 0.045], side, [i ? 0.9 : 0.1, 1.62], 0.09, { col: i ? st : sl, nu: 18, nv: i ? 5 : 10 }); for (let i = 0; i < 3; i++) K.tube(A, [[s * 0.12, 0.26, (i - 1) * 0.2], [s * 0.24, 0.46, (i - 1) * 0.24], [s * 0.24, 0.66 + (i === 1 ? 0.12 : 0), (i - 1) * 0.25 + 0.03]], [0.06, 0.004], { col: 0x4a3b2e, col2: bone, n: 6, ring: 5 });
      cyl(K, A, st, [0, -0.45, 0], 0.18, 0.165, 0.3, { seg: 18 }); K.shell(F, [0, 0, 0.03], [0.2, 0.2, 0.2], [PI - 1.5, PI + 1.5], [0.5, 2.6], 0.12, { col: sl, nu: 12, nv: 8 }); K.tube(F, [[0, 0, 0.2], [0, 0.04, 0.36]], [0.05, 0.003], { col: sl, kind: STEEL, n: 3 }); cyl(K, F, st, [0, -0.4, 0], 0.185, 0.135, 0.44, { seg: 18 }); for (const y of [-0.2, -0.6]) K.geo(F, new THREE.TorusGeometry(y > -0.4 ? 0.186 : 0.14, 0.018, 6, 20), { col: gold, pos: [0, y, 0], rot: [PI / 2, 0, 0], edge: () => 0.4 });
      K.group(0.016, 0.035, STEEL); K.box('hand' + l, [0, -0.1, 0], [0.09, 0.13, 0.13], 0.04, sd); for (let i = 0; i < 4; i++) { const z = (i - 1.5) * 0.068; K.cap('hand' + l, [s * 0.05, -0.2, z], [-s * 0.03, -0.29, z], 0.036, 0.034, st); K.cap('hand' + l, [-s * 0.03, -0.29, z], [-s * 0.11, -0.22, z], 0.034, 0.03, sd); } K.cap('hand' + l, [0, -0.08, -0.12], [-s * 0.09, -0.2, -0.13], 0.04, 0.034, st);
      K.shell(G, [0, -0.3, 0], [0.265, 0.42, 0.28], side.map((x) => x * 1.0 - s * 0.35), [0.75, 2.2], 0.07, { col: st, nu: 16, nv: 9 }); K.shell(N, [0, 0, -0.04], [0.2, 0.19, 0.21], [-1.4, 1.4], [0.45, 2.7], 0.1, { col: sl, nu: 14, nv: 9, warp: keel }); K.tube(N, [[0, 0.03, -0.24], [0, 0.1, -0.38]], [0.04, 0.003], { col: sl, kind: STEEL, n: 3 }); cyl(K, N, st, [0, -0.32, 0.01], 0.19, 0.145, 0.42, { seg: 18 }); for (let i = 0; i < 4; i++) K.shell('foot' + l, [0, -0.05, 0.02 - i * 0.12], [0.18 - i * 0.012, 0.2 - i * 0.028, 0.2], [-1.6, 1.6], [0.2, 1.75], 0.1, { col: i % 2 ? sd : st, nu: 12, nv: 6 });
    }
    // helmet: closed, with a burning eye slit, breaths, a crest and horns
    K.group(0.014, 0.03, STEEL); K.ell(h, [0, 0.24, 0.02], [0.25, 0.27, 0.29], st); K.ell(h, [0, 0.1, -0.1], [0.19, 0.2, 0.22], st); K.cap(h, [0, 0.5, -0.12], [0, 0.42, 0.26], 0.035, 0.03, sl); K.cap(h, [0, 0.42, -0.24], [0, 0.04, -0.3], 0.024, 0.022, sl); for (const s of S2) { K.cap(h, [s * 0.03, 0.29, -0.28], [s * 0.24, 0.33, -0.08], 0.035, 0.03, sl); K.cap(h, [s * 0.06, 0.13, -0.29], [s * 0.23, 0.19, -0.08], 0.03, 0.03, sl); K.cut(h, [s * 0.115, 0.225, -0.27], [0.095, 0.022, 0.1], 0x120302, [0, 0, s * 0.12]); for (let i = 0; i < 3; i++) K.cut(h, [s * (0.08 + i * 0.045), 0.04 + i * 0.012, -0.26], [0.012, 0.045, 0.08], 0x050505); K.ball(h, [s * 0.1, 0.225, -0.215], [0.06, 0.016, 0.02], { col: lava }); K.tube(h, [[s * 0.21, 0.34, 0.03], [s * 0.42, 0.42, 0.06], [s * 0.58, 0.62, 0.02], [s * 0.6, 0.88, -0.1]], [0.085, 0.006], { col: 0x3a2d24, col2: bone, n: 18, s: 9, ring: 11, amp: 0.07 }); }
    K.sheet(h, (u, v) => { const a = -0.3 + v * 2.6; return [(u - 0.5) * 0.05 + 0.02 * sin(v * 9) * u, 0.26 + cos(a) * (0.3 + 0.16 * Math.min(1, v * 4) * (u > 0.5 ? 1 : 1)), 0.02 + sin(a) * (0.3 + 0.18 * v)]; }, 3, 14, { col: red, col2: 0x2e0a0d, sway: (u, v) => v * 0.5 }); K.group(0.014, 0.03, STEEL); K.box('jaw', [0, -0.06, -0.03], [0.13, 0.055, 0.1], 0.02, sd, [0.15, 0, 0]); K.box('jaw', [0, -0.07, -0.1], [0.05, 0.07, 0.05], 0.015, st, [0.3, 0, 0]); for (const s of S2) K.cap('jaw', [s * 0.12, -0.06, -0.03], [s * 0.2, 0.03, 0.17], 0.05, 0.04, sd);
    K.ball('torso', [0, 0.76, -0.49], [0.075, 0.095, 0.045], { col: lava }); K.geo('torso', new THREE.TorusGeometry(0.1, 0.022, 6, 18), { col: gold, pos: [0, 0.76, -0.485], s: [0.9, 1.15, 1], edge: () => 0.4 });
    cloak(K, 'torso', [PI - 1.25, PI + 1.25], [0.62, 0.52, 1.0], [0.8, 0.82, -1.1], { col: red, col2: 0x2e0a0d, nu: 40, nv: 18, folds: 11, deep: 0.05, torn: 0.2, w: (u, v) => { const k = Math.min(1, Math.max(0, v * 1.8 - 0.5)); return { torso: 1 - k, hips: k }; } }); cloak(K, 'hips', [-0.5, 0.5], [0.56, 0.48, 0.08], [0.52, 0.6, -0.92], { col: red, col2: 0x2e0a0d, nu: 16, nv: 10, torn: 0.25 });
    // tower shield on the left arm: bowed, rimmed, with a spiked boss
    const S = 'foreL', sh = (d) => (u, v) => { const y = 0.3 - v * 1.75, x = u * 2 - 1, wd = 0.5 * (v < 0.65 ? 1 : 1 - ((v - 0.65) / 0.35) ** 2 * 0.95), z = x * wd; return [-0.24 + 0.16 * x * x + d, y + 0.08 * (1 - x * x) * (v < 0.1 ? 1 : 0), -0.18 + z]; }; K.sheet(S, sh(-0.03), 16, 20, { col: st, kind: STEEL, edge: (u, v) => (u < 0.07 || u > 0.93 || v < 0.04 || v > 0.95 ? 1 : 0) }); K.sheet(S, sh(0.02), 12, 14, { col: 0x3a2a1c, kind: CLOTH }); K.sheet(S, (u, v) => { const p = sh(-0.045)(0.14 + u * 0.72, 0.09 + v * 0.74); return p; }, 14, 16, { col: red, kind: STEEL });
    const rim = [...Array(9)].map((_, i) => sh(-0.005)(0, i / 8)).concat([...Array(8)].map((_, i) => sh(-0.005)(1, 1 - i / 8)), [sh(-0.005)(1, 0), sh(-0.005)(0.5, 0), sh(-0.005)(0, 0)]); K.tube(S, rim, [0.035, 0.035], { col: gold, kind: STEEL, n: 46, s: 6 }); K.ball(S, [-0.29, -0.5, -0.18], [0.08, 0.17, 0.17], { col: sl, kind: STEEL, seg: 16 }); K.tube(S, [[-0.34, -0.5, -0.18], [-0.62, -0.5, -0.18]], [0.06, 0.004], { col: sl, kind: STEEL, n: 4 }); for (let i = 0; i < 8; i++) { const p = sh(-0.05)(i % 2 ? 0.9 : 0.1, 0.08 + Math.floor(i / 2) * 0.17); K.ball(S, p, 0.026, { col: gold, kind: STEEL, seg: 7, fine: true }); }
    // greatsword
    K.tube('weapon', [[0, 0.3, 0], [0, 0, 0], [0, -0.3, 0]], [0.045, 0.05], { col: L, kind: CLOTH, n: 16, s: 9, ring: 11, amp: 0.1 }); K.ball('weapon', [0, 0.34, 0], 0.075, { col: gold, kind: STEEL }); K.tube('weapon', [[0, -0.42, -0.46], [0, -0.32, -0.22], [0, -0.31, 0], [0, -0.32, 0.22], [0, -0.42, 0.46]], (t) => 0.035 + 0.03 * sin(PI * t), { col: gold, kind: STEEL, n: 14, s: 8 });
    for (const s of S2) { K.sheet('weapon', (u, v) => { const y = -0.32 - v * 2.75, wd = (0.135 - 0.03 * v) * (v > 0.88 ? 1 - ((v - 0.88) / 0.12) * 0.98 : 1), x = Math.abs(u * 2 - 1); return [s * (0.035 * (1 - x) - (x < 0.25 && v < 0.75 ? 0.014 : 0)) * (v > 0.95 ? 0.5 : 1), y, (u * 2 - 1) * wd]; }, 8, 22, { col: 0x8b9099, kind: STEEL, edge: (u) => (Math.abs(u * 2 - 1) > 0.8 ? 1 : 0) }); K.tube('weapon', [[s * 0.02, -0.42, 0], [s * 0.02, -1.4, 0], [s * 0.02, -2.3, 0]], [0.015, 0.006], { col: lava, kind: GLOW, n: 5, s: 5 }); }
  },
  // hovering robe, skull, crown and staff
  warlock(K, q) {
    const robe = 0x33264f, robe2 = 0x4c3870, bone = 0xc6bca4, glow = 0xb86bff, gold = 0x9a7a38, h = 'head'; K.group(0.024, 0.036, CLOTH); trunk(K, q, { w: 0.56, d: 0.36, col: robe, neck: 0.06, m: 0.9 }); K.group(0.018, 0.026); for (const s of S2) { arm(K, q, s, 0.1, 0x5a5048, { hand: bone, m: 0.8 }); hand(K, s, 0.13, 0xa3987f, 0x2a2422, { n: 4, len: 1.6, nail: 0.9, fat: 0.8 }); }
    cloak(K, 'hips', [-PI, PI], [0.27, 0.2, 0.12], [0.66, 0.62, -1.5], { col: robe2, col2: 0x1d1530, nu: 72, nv: 22, folds: 12, deep: 0.08, torn: 0.24 }); cloak(K, 'hips', [0.5, 2 * PI - 0.5], [0.3, 0.23, 0.16], [0.82, 0.8, -1.2], { col: robe, col2: 0x181128, nu: 60, nv: 16, folds: 9, deep: 0.08, torn: 0.35, seed: 6 }); cloak(K, 'hips', [-0.32, 0.32], [0.26, 0.25, 0.1], [0.5, 0.66, -1.15], { col: 0x4b3a22, col2: 0x2a2014, nu: 10, nv: 12, folds: 3, deep: 0.02, torn: 0.12 });
    for (const s of S2) { // hanging sleeves, shoulder mantle
      const A = 'arm' + LR(s), F = 'fore' + LR(s); K.sheet(A, (u, v) => { const a = u * 2 * PI, r = 0.1 + v * 0.05; return [sin(a) * r, 0.08 - v * 0.56, -cos(a) * r]; }, 18, 7, { col: robe2, col2: robe, w: (u, v) => { const k = Math.max(0, v * 2.2 - 1.2); return { [A]: 1 - k, [F]: k }; } }); K.sheet(F, (u, v) => { const a = u * 2 * PI, r = 0.12 + v * 0.12, dr = cos(a) < 0 ? -cos(a) * v * v * 0.32 : 0; return [sin(a) * r * 0.8, 0.02 - v * 0.38 - dr * 0.9 + 0.01 * sin(a * 9), -cos(a) * r + dr * 0.15]; }, 22, 8, { col: robe2, col2: 0x140e22, sway: (u, v) => v * v * 0.5 });
      K.shell(A, [s * 0.0, 0.03, 0], [0.2, 0.15, 0.22], s > 0 ? [-0.4, PI + 0.4] : [-PI - 0.4, 0.4], [0.1, 1.6], 0.1, { col: gold, nu: 14, nv: 7 }); K.tube(A, [[s * 0.08, 0.13, 0], [s * 0.2, 0.26, 0.0], [s * 0.2, 0.44, 0.05]], [0.035, 0.003], { col: gold, kind: STEEL, n: 6 });
    }
    skull(K, 0.165, [0, 0.2, -0.02], bone); eyes(K, 0.049, 0.188, -0.112, 0.019, 0x7dffd4, false);
    K.sheet(h, (u, v) => { const a = 0.6 + (2 * PI - 1.2) * u, p = 0.05 + v * 2.2; return [sin(a) * sin(p) * 0.245 * (1 + 0.03 * sin(u * 44) * v), 0.23 + cos(p) * 0.3 + 0.1 * (1 - v) ** 2, 0.03 - cos(a) * sin(p) * 0.26 + (1 - v) ** 3 * 0.2]; }, 28, 14, { col: robe2, col2: robe }); for (let i = 0; i < 9; i++) { const a = (i / 9) * 2 * PI, r = 0.265, L = i === 0 ? 0.36 : 0.2 + 0.07 * (i % 2); K.tube(h, [[sin(a) * r, 0.34, -cos(a) * r + 0.02], [sin(a) * r * 1.16, 0.34 + L * 0.5, -cos(a) * r * 1.16 + 0.02], [sin(a) * r * 1.05, 0.34 + L, -cos(a) * r * 1.05 + 0.02]], [0.026, 0.002], { col: gold, kind: STEEL, n: 4, s: 6 }); } K.geo(h, new THREE.TorusGeometry(0.262, 0.02, 6, 26), { col: gold, pos: [0, 0.35, 0.02], rot: [PI / 2, 0, 0], edge: () => 0.3 });
    K.sheet('torso', (u, v) => { const a = u * 2 * PI, r = 0.14 + v * 0.2; return [sin(a) * (r + 0.05 * v) * (1 + 0.03 * sin(u * 57)), 0.75 - v * 0.24 - 0.03 * sin(v * PI), -cos(a) * r * 0.8]; }, 32, 6, { col: 0x4b3a22, col2: robe2 }); K.ball('torso', [0, 0.5, -0.24], 0.045, { col: glow }); K.geo('torso', new THREE.TorusGeometry(0.06, 0.014, 6, 16), { col: gold, pos: [0, 0.5, -0.24], edge: () => 0.4 }); for (const s of S2) K.tube('torso', [[s * 0.17, 0.66, -0.12], [s * 0.12, 0.56, -0.22], [s * 0.05, 0.51, -0.24]], [0.01, 0.01], { col: gold, kind: STEEL, n: 6, s: 5 });
    cyl(K, 'hips', gold, [0, 0.1, 0], 0.275, 0.285, 0.05, { seg: 24, s: [1, 1, 0.78] }); for (let i = 0; i < 3; i++) { box(K, 'hips', [0x4a2a1c, 0x2a3a2c, 0x4a3a1c][i], [-0.2 + i * 0.2, -0.06, -0.24 - (i === 1 ? 0.05 : 0)], [0.1, 0.14, 0.05], { kind: CLOTH, c: 0.01 }); }
    // staff: twisted root, claws of brass round a burning orb
    for (let i = 0; i < 2; i++) K.tube('weapon', [...Array(9)].map((_, j) => { const t = j / 8, a = t * 9 + i * PI; return [cos(a) * 0.022, 1.7 - t * 2.45, sin(a) * 0.022]; }), [0.026, 0.036], { col: 0x2f2318, col2: 0x4a3826, n: 28, s: 6 }); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + 0.4; K.tube('weapon', [[cos(a) * 0.03, -0.7, sin(a) * 0.03], [cos(a) * 0.17, -0.84, sin(a) * 0.17], [cos(a) * 0.2, -1.02, sin(a) * 0.2], [cos(a) * 0.08, -1.24, sin(a) * 0.08]], [0.026, 0.004], { col: gold, kind: STEEL, n: 9, s: 6 }); } K.ball('weapon', [0, -1.0, 0], 0.115, { col: glow, seg: 14 }); K.ball('weapon', [0, -1.0, 0], [0.13, 0.02, 0.13], { col: 0xe6c8ff, seg: 12, fine: true });
  },
};
/** A skull hung on a bone. */
function trophy(K, b, pos, z) { const at = K.at, m = at[b].m.clone().multiply(new THREE.Matrix4().makeTranslation(...pos)), f = { m, i: at[b].i }; K.at = { ...at, head: f, jaw: f }; skull(K, z, [0, 0, 0]); K.at = at; }

// ------------------------------------------------------------------------------------
const cache = new Map();
let shared = null, waiting = null;
/** Models all bodies in a worker while the game loads; without one they are built when first needed. */
export function prepareMonsterBodies() {
  return (waiting ??= new Promise((done) => {
    let w; const end = () => { w?.terminate(); done(); }; setTimeout(end, 15000);
    try {
      w = new Worker(new URL('./MonsterWorker.js', import.meta.url), { type: 'module' }); w.onerror = end;
      w.onmessage = ({ data: d }) => { if (d.done) return end(); if (!cache.has(d.type)) cache.set(d.type, { geo: d.geo.map(({ index, attrs }) => { const g = new THREE.BufferGeometry(); for (const k in attrs) g.setAttribute(k, new THREE.BufferAttribute(attrs[k][0], attrs[k][1])); g.setIndex(new THREE.BufferAttribute(index, 1)); return g; }), inv: d.inv.map((e) => new THREE.Matrix4().fromArray(e)) }); };
    } catch { end(); }
  }));
}
export function bodyOf(type) {
  let c = cache.get(type); if (c) return c; const q = RIG[type], root = new THREE.Group(), { B } = buildRig(root, q);
  // the pose the body is modelled in: arms and legs a little apart so they do not melt into the trunk
  for (const s of S2) { B['arm' + LR(s)].rotation.z = s * (type === 'titan' || type === 'brute' ? 0.42 : 0.5); if (q.leg) B['leg' + LR(s)].rotation.z = s * 0.12; } B.torso.rotation.x = 0; root.updateMatrixWorld(true);
  const geo = [0, 1].map((lod) => { const K = new Sculpt(B, lod); BODY[type](K, q); return K.build(); }), inv = Object.values(B).map((b) => b.matrixWorld.clone().invert()); c = { geo, inv }; cache.set(type, c); return c;
}

export function buildMonster(type) {
  const q = RIG[type], root = new THREE.Group(), model = new THREE.Group(), { R, B } = buildRig(model, q), { geo, inv } = bodyOf(type), mat = (shared ??= monsterMaterial()).clone(); { mat.onBeforeCompile = shared.onBeforeCompile; mat.customProgramCacheKey = shared.customProgramCacheKey; }
  const body = new THREE.SkinnedMesh(geo[0], mat); body.bind(new THREE.Skeleton(Object.values(B), inv), new THREE.Matrix4()); body.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, q.hips, 0), q.hips * 3); body.castShadow = body.receiveShadow = true;
  model.add(body); model.scale.setScalar(q.S); root.add(model); root.rotation.order = 'YXZ'; const mats = { body: mat }; R.mats = mats;
  return { group: root, model, parts: R, scale: q.S, mats, body, setFar: (far) => { const g = geo[far ? 1 : 0]; if (body.geometry !== g) body.geometry = g; } };
}
/** A one-triangle body: compiles the skinned shaders (colour and shadow) before any real one exists. */
export function warmMonsterMesh() {
  const g = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['normal', 3], ['color', 3], ['aK', 2], ['skinWeight', 4]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(3 * n), n)); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(12), 4));
  const b = new THREE.Bone(), m = new THREE.SkinnedMesh(g, (shared ??= monsterMaterial())); m.add(b); m.bind(new THREE.Skeleton([b])); m.boundingSphere = new THREE.Sphere(); m.castShadow = m.receiveShadow = true; m.visible = false; return m;
}
export const MONSTER_BODIES = Object.keys(RIG);
